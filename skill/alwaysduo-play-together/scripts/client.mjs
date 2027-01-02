import {readdir} from 'node:fs/promises'
import {join} from 'node:path'
import {homedir} from 'node:os'
import {randomUUID} from 'node:crypto'
import {setTimeout as sleep} from 'node:timers/promises'
import {performance} from 'node:perf_hooks'
import {openSession} from './session.mjs'
import {windowWatch} from './window-watch.mjs'
import {describeGame,isAction,runAction,readTelemetry,readEventImage} from './game.mjs'

const root=process.env.ALWAYSDUO_SESSIONS || join(homedir(),'.alwaysduo','sessions')
const usage='Use discover, join [ID], watch CURSOR [1..60], observe [--high], replay [1..15] or stop. Games with actions: game [ID], run ACTION [ID] [-], game-state ID, game-watch ID CURSOR [1..30], game-look ID EVENT_SEQ'
const token=()=>randomUUID().replaceAll('-','')
const text=reply=>reply?.toString()

async function sessions(kind='window'){
  const entries=await readdir(root,{withFileTypes:true}).catch(e=>{
    if(e.code==='ENOENT')return []
    throw e
  })
  return entries.filter(d=>d.isDirectory() && d.name.startsWith(kind+'-') && /^[a-z]+-[0-9a-f]{32}$/.test(d.name)).map(d=>d.name).sort()
}
async function discover(){
  const games=[],warnings=[]
  for(const id of await sessions()){
    try{
      const source=await openSession(join(root,id))
      const p=await source?.read()
      if(p?.status==='stale')warnings.push({id,status:p.status})
      if(p && !p.status)games.push({id,game:p.game,source,p})
    }catch{warnings.push({id,status:'invalid'})}
  }
  return {games,warnings}
}
// The app holds the attached viewer in memory, so there is no state file to go stale.
async function active(){
  for(const id of await sessions()){
    const source=await openSession(join(root,id)).catch(()=>null)
    const key=text(await source?.peer.ask('current').catch(()=>null))
    if(/^[a-f0-9]{32}$/.test(key))return {id,key,source}
  }
  return null
}
const release=a=>a.source.peer.ask('leave '+a.key).catch(()=>{})

// Measured when the CLI has written a usable live image, not when an AI reads it.
async function received(peer,key,value){
  if(!value.image)return
  const interval=Number(text(await peer.ask('received '+key).catch(()=>null)))
  value.actualIntervalMs=Number.isSafeInteger(interval) && interval>0 ? interval : null
  value.image.ageMs=Date.now()-Date.parse(value.image.at)
}
async function joinGame(id){
  const {games,warnings}=await discover()
  const list=games.map(({id,game})=>({id,game}))
  if(!list.length)return {status:'offline',games:list,warnings}
  const choice=id?games.find(g=>g.id===id):games.length===1?games[0]:null
  if(!choice)return {status:id?'not_found':'choose',games:list,warnings}
  const {source,p}=choice,key=token()
  const previous=await active()
  if(text(await source.peer.ask('attach '+key).catch(()=>null))!=='ok')return {status:'offline'}
  if(previous && previous.id!==choice.id)await release(previous)
  const keep=async()=>text(await source.peer.ask('check - '+key).catch(()=>null))!=='cancelled'
  const value=await source.capture(p,'live',keep)
  if(value.status!=='live')return value
  await received(source.peer,key,value)
  return {...value,id:choice.id,info:p.info,cursor:key}
}
async function watch({key,source},cursor,seconds){
  if(!/^[0-9a-f]{32}$/.test(cursor??''))throw Error('Use the last join/watch cursor')
  if(seconds!==undefined && (!/^\d{1,2}$/.test(seconds) || +seconds<1 || +seconds>60))throw Error(usage)
  if(cursor!==key)return {status:'cancelled'}
  const {peer}=source,ticket=token()
  const reply=text(await peer.ask('watch '+ticket+' '+key).catch(()=>null))
  if(reply!=='ok')return {status:reply?'cancelled':'offline'}
  const keep=async()=>text(await peer.ask('check '+ticket+' '+key).catch(()=>null))!=='cancelled'
  let p=await source.read()
  if(p.status)return p
  if(seconds===undefined){
    const value=await windowWatch(peer,p,{viewer:key,ticket},source.snapshot,keep)
    return value.status==='tick'?{...value,cursor:key}:value
  }
  const deadline=performance.now()+seconds*1000
  while(performance.now()<deadline){
    await sleep(Math.min(200,Math.max(1,deadline-performance.now())))
    if(!await keep())return {status:'cancelled'}
    p=await source.read()
    if(p.status)return p
  }
  const value=await source.capture(p,'tick',keep)
  if(value.status!=='tick')return value
  await received(peer,key,value)
  return {...value,cursor:key}
}

async function stdin(){
  const chunks=[]
  for await(const chunk of process.stdin)chunks.push(chunk)
  return Buffer.concat(chunks).toString()
}
// Games that offer actions through the SDK. Independent of the shared window.
async function game(command,args,read){
  if(command==='game-look'){
    const [id,seq]=args
    if(args.length!==2 || !/^game-[0-9a-f]{32}$/.test(id??'') ||
      !/^\d{1,16}$/.test(seq??'') || !Number.isSafeInteger(Number(seq)) || +seq<1)throw Error(usage)
    return readEventImage((await sessions('game')).map(name=>join(root,name)),id,Number(seq))
  }
  if(command==='game-state' || command==='game-watch'){
    const [id,cursor,seconds='5']=args
    const watch=command==='game-watch'
    if(!/^game-[0-9a-f]{32}$/.test(id??'') || args.length>(watch?3:1) ||
      (watch && (!/^\d{1,16}$/.test(cursor??'') || !Number.isSafeInteger(Number(cursor)) ||
      !/^\d{1,2}$/.test(seconds) || +seconds<1 || +seconds>30)))throw Error(usage)
    const dirs=(await sessions('game')).map(name=>join(root,name))
    return readTelemetry(dirs,id,watch?Number(cursor):undefined,Number(seconds))
  }
  const input=command==='run' && args.at(-1)==='-'
  const [action,id]=command==='run'?args.slice(0,input?-1:undefined):[null,...args]
  if(args.length>(command==='game'?1:input?3:2) || (id!==undefined && !/^game-[0-9a-f]{32}$/.test(id)) ||
      (command==='run' && !isAction(action)))throw Error(usage)
  const dirs=(await sessions('game')).map(name=>join(root,name))
  return command==='game'?describeGame(dirs,id):runAction(dirs,action,id,input?await read():undefined)
}

export async function main([command='discover',...args],read=stdin){
  if(command==='--help' && !args.length)return {help:'AlwaysDuo CLI. '+usage}
  if(['game','run','game-state','game-watch','game-look'].includes(command))return game(command,args,read)
  const [arg,seconds]=args
  if(args.length>({join:1,watch:2,observe:1,replay:1}[command]??0) ||
      !['discover','join','watch','observe','replay','stop'].includes(command))throw Error(usage)
  if(command==='discover'){
    const {games,warnings}=await discover()
    return {status:games.length?'available':'offline',games:games.map(({id,game})=>({id,game})),warnings}
  }
  if(command==='join')return joinGame(arg)
  if(command==='observe' && arg!==undefined && arg!=='--high')throw Error(usage)
  if(command==='replay' && (!/^\d{1,2}(?:\.\d{1,3})?$/.test(arg??'5') || +(arg??5)<1 || +(arg??5)>15))throw Error(usage)
  const a=await active()
  if(command==='stop'){
    if(a)await release(a)
    return {status:'disconnected'}
  }
  if(!a)return {status:'disconnected'}
  if(command==='watch'){
    const value=await watch(a,arg,seconds)
    return value.status==='tick'?{...value,id:a.id}:value
  }
  const keep=async()=>text(await a.source.peer.ask('check - '+a.key).catch(()=>null))!=='cancelled'
  const p=await a.source.read()
  if(p.status)return p
  if(command==='replay')return {...await a.source.replay(p,Math.round((arg??5)*1000),keep),id:a.id}
  const value=await a.source.capture(p,'live',keep,arg==='--high')
  if(value.status==='live')await received(a.source.peer,a.key,value)
  return {...value,id:a.id}
}

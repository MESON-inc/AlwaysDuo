// Games that let the AI act through the AlwaysDuo SDK. The game decides what is
// offered. Its texts are for the AI to read, never a reason to leave the game.
import {basename} from 'node:path'
import {setTimeout as sleep} from 'node:timers/promises'
import {performance} from 'node:perf_hooks'
import {localPeer} from './ipc.mjs'

const maxArgs=262144
const busyMs=15000
const replyMs=30000

// The AI writes the ID into a shell command, so a game must not choose freely.
export const isAction=id=>typeof id==='string' && /^[a-z0-9][a-z0-9._-]{0,63}$/.test(id)

// A 64-bit ID does not fit a JavaScript number. Keep its digits.
const parse=text=>JSON.parse(text,(_key,value,context)=>
  typeof value==='number' && !Number.isSafeInteger(value) && /^-?\d+$/.test(context?.source)?JSON.rawJSON(context.source):value)

async function open(dir){
  const peer=await localPeer(dir)
  if(!peer)return null
  const p=parse(await peer.once('state'))
  if(p?.protocol!=='alwaysduo.game/1' || p.session!==peer.session || typeof p.game!=='string' || !Array.isArray(p.actions) ||
      !p.actions.every(a=>isAction(a?.id)))
    throw Error('Invalid game')
  return {id:basename(dir),peer,game:p.game,about:p.about,actions:p.actions}
}
async function choose(dirs,id){
  const games=[],warnings=[]
  await Promise.all(dirs.map(async dir=>{
    try{
      const found=await open(dir)
      if(found)games.push(found)
    }catch{warnings.push({id:basename(dir),status:'invalid'})}
  }))
  games.sort((a,b)=>a.id<b.id?-1:1)
  const choice=id?games.find(g=>g.id===id):games.length===1?games[0]:null
  if(choice)return {choice}
  const list=games.map(({id,game})=>({id,game}))
  return {value:{status:!list.length?'offline':id?'not_found':'choose',games:list,warnings}}
}

export async function describeGame(dirs,id){
  const {choice,value}=await choose(dirs,id)
  if(!choice)return value
  return {status:'available',id:choice.id,game:choice.game,about:choice.about,actions:choice.actions}
}
export async function runAction(dirs,action,id,input){
  // PowerShell adds a byte order mark.
  const json=input?.replace(/^\uFEFF/,'').trim()
  // Empty input is an error too: the command before the pipe has probably failed.
  if(json!==undefined){
    let args
    try{args=JSON.parse(json)}catch(e){return {status:'invalid_args',action,message:e.message}}
    if(!args || typeof args!=='object' || Array.isArray(args))
      return {status:'invalid_args',action,message:'Pass one JSON object'}
  }
  const body=Buffer.from(json??'')
  if(body.length>maxArgs)return {status:'invalid_args',action,message:'Too long'}
  const {choice,value}=await choose(dirs,id)
  if(!choice)return value
  const until=performance.now()+busyMs
  while(true){
    let reply
    try{reply=parse(await choice.peer.once('run '+action+' '+body.length,{body,timeout:replyMs}))}
    catch(e){
      if(e.sent===false)return {status:'offline',games:[],warnings:[]}
      return {status:'unknown',id:choice.id,action,message:'No answer. The action may have run: check the game before you try again.'}
    }
    // Busy means that nothing was run, so asking again is safe.
    if(reply.status!=='busy' || performance.now()>=until)
      return {status:reply.status,id:choice.id,action,message:reply.message,result:reply.result}
    await sleep(100)
  }
}

// Reads one shared window over the local IPC. Text here is for the AI, so it is
// kept in one language; SKILL.md tells the AI to answer in the player's language.
import {localPeer} from './ipc.mjs'
import {randomUUID} from 'node:crypto'
import {setTimeout as sleep} from 'node:timers/promises'
import {performance} from 'node:perf_hooks'

const natural=n=>Number.isSafeInteger(n) && n>=0
const validTime=n=>natural(n) && n<=8640000000000000
const unavailable=imageError=>({status:'unavailable',image:null,imageError})

// Returns null when the folder has no live endpoint.
export async function openSession(dir) {
  const peer=await localPeer(dir)
  return peer ? sessionReader(peer) : null
}

export function sessionReader(peer) {
  let imageFailure

  function snapshot(p,status){
    return {status,game:p.game,ageMs:Date.now()-p.at,capture:p.info.capture,
      ...(p.captureError?{captureError:p.captureError}:{}),state:p.state}
  }
  async function read(){
    const data=await peer.ask('state').catch(()=>null)
    if(!data?.length)return {status:'offline'}
    const p=JSON.parse(data)
    if(p?.protocol!=='alwaysduo.play/1' || p.session!==peer.session || !validTime(p.at) || !p.info?.capture ||
        typeof p.game!=='string' || !p.game.trim() || !natural(p.state?.frame) || !Array.isArray(p.shots))
      throw Error('Invalid session')
    const age=Date.now()-p.at
    if(Math.abs(age)>3500)return {status:'stale',ageMs:age}
    // A publisher cannot set the transport status.
    delete p.status
    return p
  }
  async function localImage(suffix){
    try{return await peer.image(suffix)}
    catch{
      imageFailure='image_io_failed'
      await peer.ask('image_error').catch(()=>{})
      return null
    }
  }
  // Ask for a new capture. An older one is never returned in its place.
  async function capture(initial,status,keep,high=false){
    const start=Date.now()
    const until=performance.now()+2600
    const asked=await peer.ask(high?'detail':'look').catch(()=>null)
    let p=asked?initial:await read()
    while(true){
      if(!await keep())return {status:'cancelled'}
      if(p.status)return p
      const shot=p.shots.findLast(s=>s.high===high && validTime(s.at) && s.at>=start &&
        natural(s.frame) && s.frame>initial.state.frame && s.state?.frame===s.frame)
      const path=shot && await localImage(shot.frame)
      if(imageFailure){
        const now=await read()
        if(now.status)return now
      }
      if(path || imageFailure || !asked || performance.now()>=until){
        const value=snapshot(p,status)
        if(path)return {...value,imageState:shot.state,image:{path,frame:shot.frame,width:shot.width,height:shot.height,
          at:new Date(shot.at).toISOString(),ageMs:Date.now()-shot.at,
          instruction:'Open this JPEG as an image and use only what you can see in it.'}}
        return {...value,image:null,
          imageError:imageFailure || p.captureError || 'Check the preview and the sharing status in AlwaysDuo'}
      }
      await sleep(28)
      p=await read()
    }
  }
  async function replay(initial,ms,keep){
    const id=randomUUID().replaceAll('-','')
    const reply=await peer.ask('replay '+id+' '+ms).catch(()=>null)
    if(reply?.toString()!=='ok')return {status:reply?.length?'busy':'unavailable',image:null}
    const until=performance.now()+2500
    do{
      if(!await keep())return {status:'cancelled'}
      const p=await read()
      if(p.status)return p
      const sheet=p.replay
      if(sheet?.id===id){
        const {start,end,width,height,cells}=sheet
        if(!Array.isArray(cells) || cells.length<2)return unavailable('Too few frames in replay history')
        if(!validTime(start) || !validTime(end) || end-start!==ms || Math.abs(Date.now()-end)>3500 ||
          !natural(width) || !natural(height) || !width || !height || width>1152 || height>1152 ||
          cells.length>9)return unavailable('Invalid replay window')
        const frames=[]
        let lastCell=0, lastTime=start, lastFrame=-1
        for(const item of cells){
          if(!item || !natural(item.cell) || item.cell<=lastCell || item.cell>9 ||
            !natural(item.frame) || item.frame<=lastFrame || !validTime(item.at) ||
            item.at<lastTime || item.at>end)return unavailable('Invalid replay frames')
          if(Math.abs(item.at-(start+Math.round(ms*(item.cell-1)/8)))>Math.min(250,Math.ceil(ms/16)))
            return unavailable('Replay frame outside its time slot')
          frames.push({cell:item.cell,frame:item.frame,at:new Date(item.at).toISOString(),offsetMs:item.at-end})
          lastCell=item.cell
          lastTime=item.at
          lastFrame=item.frame
        }
        const path=await localImage('replay-'+id)
        if(!path)return unavailable(imageFailure || 'Missing replay sheet')
        return {...snapshot(p,'replay'),frames,partial:frames.length<9,
          start:new Date(start).toISOString(),end:new Date(end).toISOString(),
          image:{path,width,height,columns:3,rows:3,
            instruction:'Time runs left to right, top to bottom. "cell" in frames starts at 1. Missing cells are black: do not guess what happened there.'}}
      }
      await sleep(40)
    }while(performance.now()<until)
    return {status:'timeout',image:null}
  }
  return {peer,read,snapshot,capture,replay}
}

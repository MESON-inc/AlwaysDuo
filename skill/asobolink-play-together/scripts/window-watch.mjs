// Automatic watch. Waits for the recommended interval, then captures the newest
// screen. A capture that is too old when it arrives is retried once, never reused.
import {randomUUID} from 'node:crypto'
import {setTimeout as sleep} from 'node:timers/promises'
import {performance} from 'node:perf_hooks'

const time=n=>Number.isSafeInteger(n) && n>0 && n<=8640000000000000
const cancelled={status:'cancelled'}
const offline={status:'offline'}
const ageLimit=profile=>Math.min(500,profile.recommendedIntervalMs)
const fresh=(at,limit,now=Date.now())=>now>=at && now-at<=limit

function decode(data,session) {
  if(data.length<8)throw Error('Invalid capture reply')
  const size=data.readUInt32BE()
  if(size>65536 || size+8>data.length)throw Error('Invalid capture header')
  const meta=JSON.parse(data.subarray(4,4+size))
  const {state,capture,at,sentAt,timeline}=meta
  if(meta.session!==session || !time(at) || !time(sentAt) || state?.source!=='window' ||
      !Number.isSafeInteger(state.frame) || state.frame<1 ||
      ![state.width,state.height].every(n=>Number.isInteger(n) && n>0 && n<=1280) ||
      !Number.isInteger(capture?.recommendedIntervalMs) || capture.recommendedIntervalMs<1000 ||
      capture.recommendedIntervalMs>30000)throw Error('Invalid capture metadata')
  if(timeline && (capture.contextSeconds!==5 || timeline.stripHeight!==Math.floor(state.height/3) ||
      !Array.isArray(timeline.cells) || timeline.cells.length>3 ||
      timeline.cells.some(c=>!Number.isInteger(c.cell) || c.cell<1 || c.cell>3 ||
        !Number.isInteger(c.frame) || c.frame<0 || c.frame>=state.frame ||
        !Number.isInteger(c.offsetMs) || c.offsetMs>=0 || c.offsetMs< -5000)))
    throw Error('Invalid capture timeline')
  return {meta,bytes:data.subarray(size+4)}
}

// Run again immediately before stdout. Never expose an expired file as live,
// even if the host suspended the CLI during the final acknowledgement.
export function finalizeWatch(value) {
  if(value.status!=='tick' || !value.watchTiming)return value
  const now=value.watchTiming.returnedAt=Date.now()
  if(value.image) {
    const at=Date.parse(value.image.at)
    if(!fresh(at,ageLimit(value.capture),now)){
      value.image=null
      value.imageError='stale_capture'
      delete value.imageState
      delete value.state
      delete value.ageMs
      delete value.actualIntervalMs
    }else{
      value.ageMs=value.image.ageMs=now-at
      value.state=value.imageState
    }
  }
  return value
}

export async function windowWatch(peer,initial,{viewer,ticket},snapshot,keep) {
  const auth=viewer+' '+ticket
  const timing={startedAt:Date.now(),attempts:[]}
  const tick=snapshot(initial,'tick')
  // Do not reuse state from before the wait, including on failure.
  delete tick.state
  delete tick.ageMs
  delete tick.captureError
  const unavailable=imageError=>finalizeWatch({...tick,image:null,imageError,watchTiming:timing})
  const deadline=performance.now()+33000
  while(true){
    const data=await peer.ask('next '+auth).catch(()=>null)
    timing.nextReceivedAt=Date.now()
    if(!data?.length)return offline
    if(data.toString()==='cancelled')return cancelled
    const {sentAt,dueAt}=JSON.parse(data)
    if(!time(sentAt) || !time(dueAt))return unavailable('invalid_schedule')
    timing.nextSentAt=sentAt
    if(performance.now()>=deadline)return unavailable('schedule_timeout')
    if(dueAt<=Date.now())break
    // Short, cancellable waits. No image is captured or queued during pacing.
    await sleep(Math.min(250,Math.max(1,dueAt-Date.now())))
  }

  // One initial pull and at most one fresh pull, each with its own identity.
  // A tool paused after pacing starts its capture budget on resumption.
  for(let i=0;i<2;i++){
    if(!await keep())return cancelled
    const attempt={requestedAt:Date.now()}
    timing.attempts.push(attempt)
    const nonce=randomUUID().replaceAll('-','')
    const command='latest '+auth+' '+nonce
    const until=performance.now()+2600
    let data
    do {
      data=await peer.ask(command).catch(()=>null)
      if(!data?.length)return offline
      if(data[0]===0)break // length-prefixed metadata, followed by the JPEG
      if(data.toString()==='cancelled')return cancelled
      if(data.toString()!=='pending')break
      await sleep(25)
    }while(performance.now()<until)
    if(data[0]!==0){
      // A suspended client can miss the entire validity window, including
      // the first pending reply. A normally exhausted wait stays bounded.
      if(i===0 && (data.toString()==='expired' || performance.now()>until+250)){
        attempt.rejected='expired'
        continue
      }
      return unavailable('capture_timeout')
    }
    attempt.imageReceivedAt=Date.now()
    const {meta,bytes}=decode(data,peer.session)
    const {at,state,timeline,capture,sentAt}=meta
    attempt.capturedAt=at
    attempt.encodedAt=sentAt
    const usable=()=>performance.now()<=until && at>=attempt.requestedAt && fresh(at,ageLimit(capture))
    if(!usable()){attempt.rejected='receive';continue}
    const path=await peer.saveImage(bytes).catch(()=>null)
    attempt.writtenAt=Date.now()
    if(!path){
      await peer.ask('image_error').catch(()=>{})
      return unavailable('image_io_failed')
    }
    if(!usable()){attempt.rejected='write';continue}
    // The publisher validates the viewer, ticket and exact attempt once more.
    const receipt=await peer.ask('received '+auth+' '+nonce).catch(()=>null)
    attempt.ackAt=Date.now()
    if(!receipt?.length)return offline
    if(receipt.toString()==='cancelled')return cancelled
    if(receipt.toString()==='expired' || !usable()){attempt.rejected='ack';continue}
    const interval=Number(receipt.toString())
    const image={path,frame:state.frame,width:state.width,height:state.height+(timeline?.stripHeight??0),
      at:new Date(at).toISOString(),...(timeline?{timeline}:{}),
      instruction:timeline?'Open this JPEG. The large picture at the bottom is now. The strip on top shows the last 5 seconds, oldest on the left. Black cells are missing.':
        'Open this JPEG as an image and use only what you can see in it.'}
    return finalizeWatch({...tick,capture,state,imageState:state,image,watchTiming:timing,
      actualIntervalMs:Number.isSafeInteger(interval) && interval>0?interval:null})
  }
  return unavailable('stale_capture')
}

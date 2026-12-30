import WebSocket from "ws";
import {Viewer} from "./viewer.mjs";
import {result} from "./result.mjs";
const validProvider=value=>typeof value==="string" && /^[A-Za-z0-9][A-Za-z0-9 ._+/-]{0,47}$/.test(value);
const maxRegistrations=8;
const deadline=(now,until)=>Math.min(now+600000,until);
function valid(name,args){
  if(!args || typeof args!=="object" || Array.isArray(args))return false;
  const keys=Object.keys(args);
  if(!keys.length)return ["join","watch","observe","replay"].includes(name);
  if(keys.length!==1)return false;
  if(name==="observe")return keys[0]==="high" && typeof args.high==="boolean";
  return (name==="watch" || name==="replay") && keys[0]==="seconds" &&
    Number.isInteger(args.seconds) && args.seconds>=1 && args.seconds<=(name==="watch"?30:15);
}
const validId=id=>typeof id==="string" && /^[a-f0-9-]{36}$/.test(id);
function checkOrigin(origin){
  const url=new URL(origin);
  if(url.origin!==origin || url.protocol!=="https:")throw Error("Invalid relay origin");
}
function checkHost(origin,key){
  checkOrigin(origin);
  if(!/^[\w-]{43}$/.test(key))throw Error("Invalid device key");
}
export async function catalog(origin){
  checkOrigin(origin);
  const response=await fetch(origin+"/play/providers",{redirect:"error",signal:AbortSignal.timeout(5000)});
  if(!response.ok)throw Error("Unavailable");
  const data=await response.json();
  if(!Array.isArray(data.clients) || !data.clients.length || !data.clients.every(validProvider) ||
     data.maxRegistrations!==maxRegistrations)throw Error("Invalid catalog");
  return {clients:data.clients,maxRegistrations};
}
export async function enroll({key,origin}){
  checkHost(origin,key);
  const response=await fetch(origin+"/devices",{method:"POST",redirect:"error",
    signal:AbortSignal.timeout(8000),headers:{Authorization:"Bearer "+key}});
  if(response.status===429)throw Object.assign(Error("Enrollment limited"),{code:"registration_limited"});
  if(!response.ok || (await response.json()).registered!==true)throw Error("Device unavailable");
}
export async function managePairing({key,origin,action,id}){
  checkHost(origin,key);
  if(action!=="inspect" && !(action==="forget" && validId(id)))throw Error("Invalid action");
  const response=await fetch(origin+"/pairing",{method:"POST",redirect:"error",signal:AbortSignal.timeout(8000),
    headers:{"X-AlwaysDuo-Contacts":"1",Authorization:"Bearer "+key,"Content-Type":"application/json"},
    body:JSON.stringify({action,id:action==="inspect"?undefined:id})});
  if(!response.ok)throw Error("Pairing management unavailable");
  const data=await response.json();
  const saved=validateSaved(data.saved);
  if(!Array.isArray(data.registrations) || data.registrations.length>maxRegistrations)throw Error("Invalid registrations");
  const registrations=data.registrations.map(validateSaved);
  if(registrations.some(item=>!item) || registrations[0]?.id!==saved?.id ||
     new Set(registrations.map(item=>item.id)).size!==registrations.length)throw Error("Invalid registrations");
  return {saved,registrations};
}
// Keys stay in the desktop main process. Never accept an arbitrary endpoint
// or relay arbitrary JSON (in particular, credentials) across renderer IPC.
export async function pcRequest({origin,key,action,id,proof,name,code}){
  checkHost(origin,key);
  const path=action==="claim"?"/pc-claim":action==="member"?"/pc-member":"/pc-owner";
  if(!["claim","member","list","invite","approve","cancel","remove"].includes(action))throw Error("Invalid PC action");
  const response=await fetch(origin+path,{method:"POST",redirect:"error",signal:AbortSignal.timeout(8000),
    headers:{"X-AlwaysDuo-Contacts":"1",Authorization:"Bearer "+key,"Content-Type":"application/json"},
    body:JSON.stringify({action,id,proof,name,code})});
  if(!response.ok)throw Object.assign(Error("Device unavailable"),{status:response.status});
  const data=await response.json();
  if(action==="claim" || action==="invite"){
    const field=action==="claim"?"proof":"code";
    if(!(field==="proof"?/^[A-F0-9]{8}$/:/^[A-F0-9]{12}$/).test(data[field]) ||
       !Number.isSafeInteger(data.until) || data.until<=Date.now())throw Error("Invalid invitation");
    return {[field]:data[field],until:data.until};
  }
  function pc(row){
    if(!validId(row.id) || typeof row.name!=="string" || !Number.isSafeInteger(row.until))throw Error("Invalid PC");
    const {id,name,until,lastUse,absoluteUntil}=row;
    return {id,name,until,lastUse,absoluteUntil};
  }
  if(action==="member"){
    if(!Array.isArray(data.registrations) || data.registrations.length>maxRegistrations)throw Error("Invalid grants");
    const registrations=data.registrations.map(validateSaved);
    if(registrations.some(row=>!row))throw Error("Invalid grant");
    return {member:pc(data.member),registrations,saved:registrations[0]??null};
  }
  return {members:data.members.map(pc),pending:data.pending?pc(data.pending):null};
}
function validateSaved(saved){
  if(saved===null)return null;
  if(!validId(saved.id) || !validProvider(saved.client) ||
     !Number.isSafeInteger(saved.until))throw Error("Invalid pairing");
  const {id,client,until,absoluteUntil}=saved;
  if(absoluteUntil===undefined)return {id,client,until};
  if(!Number.isSafeInteger(absoluteUntil) || absoluteUntil<until)throw Error("Invalid deadline");
  return {id,client,until,absoluteUntil};
}
export function publish({window,registrationOnly=false,key,origin,mode,pairId,onEvent=()=>{},Socket=WebSocket}){
  checkHost(origin,key);
  const resume=mode==="resume" || mode==="member";
  if(registrationOnly ? mode!=="remember" || window || !validProvider(pairId)
    : !window?.packet.active || !resume || !validId(pairId))throw Error("Invalid connection");
  const path="/publish/"+mode;
  const headers={Authorization:"Bearer "+key,"X-AlwaysDuo-Idle":"1","X-AlwaysDuo-Diagnostics":"1","X-AlwaysDuo-Receipts":"1"};
  if(registrationOnly)headers["X-AlwaysDuo-Registration"]="1";
  if(mode==="remember")headers["X-AlwaysDuo-Pairing"]="30-90";
  if(mode==="remember" && pairId!=null){
    if(!validProvider(pairId))throw Error("Invalid provider");
    headers["X-AlwaysDuo-Add-Client"]=pairId;
  }
  if(resume)headers["X-Pairing-Id"]=pairId;
  // Pairing on the management screen cannot discover or attach to any window.
  const viewer=registrationOnly ? {stop(){},request:async()=>({status:"disconnected"})}
    : new Viewer({window});
  const ws=new Socket(origin.replace(/^http/,"ws")+path,{
    headers,followRedirects:false,perMessageDeflate:false,
    handshakeTimeout:10000,maxPayload:4096
  });
  let state={status:"opening"}, current, limit, pong=Date.now(), last=0;
  let authenticated=false;
  function event(code){
    try{onEvent(code)}catch{ /* Diagnostics must never interrupt sharing. */ }
  }
  function authenticatedRequest(){
    if(!authenticated)event("mcp_authenticated");
    authenticated=true;
  }
  function stop(status="closed",reason=status){
    if(["closed","error","idle"].includes(state.status))return;
    state={status,reason,...(state.warning?{warning:state.warning}:{})};
    event(reason);
    clearInterval(timer);
    current?.controller.abort();
    void viewer.stop();
    if(ws.readyState===Socket.OPEN)ws.close(1000);
    else if(ws.readyState===Socket.CONNECTING)ws.terminate();
  }
  limit=Date.now()+15000;
  const timer=setInterval(()=>{
    if(Date.now()>=limit)return state.status==="paired"?stop("idle"):stop("error",state.status==="pending"?"code_expired":"connect_timeout");
    if(Date.now()-pong>45000)return stop("error","heartbeat_timeout");
    if(ws.readyState===Socket.OPEN && Date.now()-pong>=15000)ws.send("ping");
  },1000);
  ws.on("unexpected-response",(_req,res)=>{
    res.resume();
    stop("error",res.statusCode===409?"connection_conflict":res.statusCode===403?"host_rejected":"network_error");
  });
  ws.on("error",()=>stop("error","network_error"));
  ws.on("close",(code,reason)=>{
    const value=reason?.toString();
    if(value==="idle")return stop("idle");
    const known=["daily_limit","remote_stop","revoked","pairing_expired","code_expired","pin_limit","legacy_limit"];
    stop(code===1000?"closed":"error",known.includes(value)?value:code===1000?"remote_closed":"network_error");
  });
  ws.on("message",async bytes=>{
    try{
      const msg=bytes.toString();
      if(msg==="pong"){pong=Date.now();return}
      const {type,id,name,args,pin,until,client,code,receipts,registrationId}=JSON.parse(msg);
      if(type==="receipt" && state.status==="paired" && state.receipts){
        if(["join","watch","observe","replay"].includes(name)){
          state={...state,lastImageAt:Date.now(),replay:name==="replay"};
          event("image_received");
        }
        return;
      }
      if(type==="diagnostic" && state.status==="paired"){
        if(code==="mcp_authenticated")authenticatedRequest();
        else if(["auth_failures","capture_limited","refresh_reuse"].includes(code)){
          state={...state,warning:code};
          event(code);
        }
        else if(["auth_rejected","registration_mismatch","token_refreshed"].includes(code))event(code);
        return;
      }
      if(type==="pair" && !resume && state.status==="opening" && /^(?:[0-9]{8}|[0-9A-F]{12})$/.test(pin)){
        limit=Date.now()+360000;
        state={status:"pending",pin,until};
        event("pin_ready");
        return;
      }
      if(type==="paired" && state.status===(resume?"opening":"pending") && Number.isSafeInteger(until) && until>Date.now() && validProvider(client)){
        if(resume ? registrationId!==pairId : client!==pairId)return stop("error","registration_mismatch");
        limit=deadline(Date.now(),until);
        state={status:"paired",client,...(validId(registrationId)?{registrationId}:{}),until:limit,receipts:receipts===true};
        event(resume?"share_approved":"oauth_success");
        return;
      }
      if(state.status!=="paired" || registrationOnly)return stop("error");
      if(type==="cancel"){
        if(current && current.id===id)current.controller.abort();
        return;
      }
      if(type!=="request" || !valid(name,args) || typeof id!=="string" || !/^[a-f0-9-]{36}$/.test(id))return stop("error");
      if(Date.now()>=limit)return stop("idle");
      if(Number.isSafeInteger(until) && until>Date.now()){
        limit=deadline(Date.now(),until);
        state={...state,until:limit};
      }
      authenticatedRequest();
      if(!state.firstRequestAt)state={...state,firstRequestAt:Date.now()};
      event("request_"+name);
      const send=value=>{
        if(state.status!=="paired" || ws.readyState!==Socket.OPEN || Date.now()>=limit)return;
        const reply=result(value);
        const data=JSON.stringify({id,result:reply});
        if(Buffer.byteLength(data)>4000000){
          event("image_too_large");
          return ws.send(JSON.stringify({id,result:result({status:"image_too_large"})}));
        }
        const sent=reply.content.some(item=>item.type==="image");
        const failures=["viewer_busy","busy","offline","ipc_unavailable","cancelled","disconnected"];
        const outcome=sent?"image_sent":failures.includes(value.status)?value.status:"no_image";
        ws.send(data,error=>{
          if(state.status!=="paired")return;
          if(!error && sent && !state.receipts)state={...state,lastImageAt:Date.now(),replay:name==="replay"};
          event(error?"send_error":outcome);
        });
      };
      if(current || (name!=="watch" && Date.now()-last<250) || ws.bufferedAmount>0)return send({status:"busy"});
      const controller=new AbortController();
      current={id,controller};
      const requestedAt=Date.now(),previous=last;
      last=requestedAt;
      const value=await viewer.request(name,args,controller.signal);
      current=null;
      if(controller.signal.aborted){if(state.status==="paired")event("cancelled");return}
      if(value.autoJoined)event("auto_join");
      const response={...value};
      delete response.id;
      response.relayTiming={requestedAt,preparedAt:Date.now(),requestIntervalMs:previous?requestedAt-previous:null};
      send(response);
    }catch{stop("error")}
  });
  return {state:()=>state,stop:reason=>stop("closed",reason==="share_ended"?"share_ended":"local_stop")};
}

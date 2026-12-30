import {AuthError,requestError} from "./auth-errors.js";
import {resetDevGuest} from "./debug.js";
import {join} from "node:path";
import {anonymousDevice,linkedDevice} from "./device.js";
import {googleLogin} from "./google-login.js";
import {profiles} from "./profiles.js";
import * as relay from "./mcp/publisher.mjs";

// Before enrollment the app has no device key. Do not create a device just
// to display the initial balance. Once enrolled, use the server's snapshot.
const guestLimitMs=30*60000;
const guestLimit=value=>value===guestLimitMs || value===15*60000;

export function relayOrigin(value){
  if(!value)return "";
  const url=new URL(value);
  if(url.protocol!=="https:" || url.origin!==value)throw Error("Expected an HTTPS origin without a path");
  return value;
}

// Only the main process reads the OS vault. The renderer can select IDs,
// never specify a server, supply credentials, or obtain a device secret.
export function connections({folder,storage,clipboard,focused,origin,environment,openGoogle,confirmDebug,transport=relay}){
  const book=profiles(folder,origin||"local",storage,join(import.meta.dirname,"mcp","server.mjs"));
  const makeGuest=()=>anonymousDevice(folder,origin,storage,transport.enroll);
  let guest=makeGuest();
  const google=googleLogin({folder,storage,origin,environment,open:openGoogle,hasGuestData});
  const owner=async create=>(await google?.key())??guest(create);
  const member=linkedDevice(folder,origin,storage,transport.pcRequest);
  let remote,registering=false,revision=0,busy=false,providers=[];
  const valid=rows=>rows.filter(row=>row.until>Date.now());
  function stop(){
    revision++;
    const previous=remote;
    remote=null;
    registering=false;
    previous?.stop("share_ended");
  }
  async function inspect(){
    const linked=await member.inspect();
    if(linked)return linked;
    const key=await owner();
    return key?{...await transport.managePairing({origin,key,action:"inspect"}),owner:true}:{registrations:[]};
  }
  function copy(text,secret=false){
    if(!focused())throw Error("Inactive");
    clipboard.writeText(text);
    if(secret)setTimeout(()=>{if(clipboard.readText()===text)clipboard.clear()},60000).unref();
    return true;
  }
  async function readUsage(key,session){
    const response=await fetch(origin+"/usage",{method:"POST",redirect:"error",
      headers:{authorization:"Bearer "+key,"x-ad-usage-version":"2"},signal:AbortSignal.timeout(6000)});
    // The cloud router uses an empty denial with these headers. A proxy's
    // block page, timeout, rate limit or service failure is not a logout.
    if(session && [401,403].includes(response.status) &&
       response.headers.get("x-frame-options")==="DENY" &&
       response.headers.get("cache-control")==="no-store" &&
       await response.text()==="" && await google.rejectSession(key))return {expired:true};
    if(!response.ok)return null;
    const {limitMs,remainingMs,resetAt}=await response.json();
    if((!guestLimit(limitMs) && limitMs!==3600000) || !Number.isSafeInteger(remainingMs) ||
       remainingMs<0 || remainingMs>limitMs || !Number.isSafeInteger(resetAt))return null;
    return {limitMs,remainingMs,resetAt};
  }
  // Only the guest room is adopted. Local MCP profiles and pending PC invites stay out of this check.
  async function hasGuestData(key){
    const [{registrations},usage]=await Promise.all([
      transport.managePairing({origin,key,action:"inspect"}),
      readUsage(key)
    ]);
    if(valid(registrations).length)return true;
    if(!guestLimit(usage?.limitMs))throw Error("Guest usage unavailable");
    if(usage.remainingMs<usage.limitMs)return true;
    const {members}=await transport.pcRequest({origin,key,action:"list"});
    return valid(members).length>0;
  }
  async function loginDevice(){
    try{return await guest(true)}
    catch(error){throw requestError(error,"loginDevice")}
  }
  async function manage(action,data={}){
    if(action==="info")return {url:origin?origin+"/play/mcp":"",...await book.change("list")};
    // Reading the account panel must not create a guest device, start a
    // session, or block sign-in while the response is in flight.
    if(action==="usage" && google){
      if(await member.key())return null;
      const session=await google.session();
      if(session?.expired)return {expired:true};
      const key=session?.secret??await guest();
      if(!key)return {limitMs:guestLimitMs,remainingMs:guestLimitMs};
      return readUsage(key,session);
    }
    if(action==="cancel"){google?.cancel();if(registering || busy)stop();return true}
    if(action==="status"){
      if(!registering || !remote)return {status:"closed"};
      const state=remote.state();
      if(!["pending","opening"].includes(state.status))stop();
      return state;
    }
    if(busy || remote)throw new AuthError("loginBusy","Busy");
    busy=true;
    const rev=revision;
    try{
      if(action==="create")return await book.change("create",null,data.name);
      if(action==="copyConfig")return copy(await book.config(data.id),true);
      if(action==="removeLocal"){
        await book.secret(data.id);
        return await book.change("remove",data.id);
      }
      if(!origin)throw Error("Relay unavailable");
      if(action==="copyUrl")return copy(origin+"/play/mcp");
      if(action==="inspect"){
        const info=await inspect();
        providers=info.linked?[]:(await transport.catalog(origin)).clients;
        return {...info,registrations:valid(info.registrations),providers};
      }
      if(action==="clear")return await member.clear().then(()=>true);
      if(await member.key())throw Error("Owner required");
      if(action==="debugGuest" || action==="debugUsage"){
        if(!google || !confirmDebug || !["ja","en"].includes(data) || !(await google.status()).guest)
          return {error:"debugGuestOnly"};
        const result=await resetDevGuest({origin,folder,action,guest,focused,confirm:a=>confirmDebug(a,data)});
        if(result.ok){google.cancel();providers=[]}
        return result;
      }
      if(action.startsWith("google") && google){
        if(action==="googleStatus")return google.status();
        if(!focused())throw new AuthError("loginInactive","Inactive");
        if(action==="googleDeleteAccount"){
          if(Object.keys(data).length)throw Error("Unexpected arguments");
          return await google.openDeletion();
        }
        if(action==="googleStart")return await google.start();
        if(action==="googleCancel"){google.cancel();return true}
        if(action==="googleLogout")return await google.logout();
        if(action==="googlePreview")return await google.preview(await loginDevice(),data.code);
        if(action==="googleComplete"){
          try{return await google.complete(await loginDevice())}
          finally{guest=makeGuest();providers=[]}
        }
      }
      if(action==="register"){
        if(!providers.includes(data.client))throw Error("Unknown provider");
        if(rev!==revision)throw Error("Cancelled");
        registering=true;
        const key=await owner(true);
        if(rev!==revision || !registering)throw Error("Cancelled");
        remote=transport.publish({origin,key,mode:"remember",registrationOnly:true,pairId:data.client});
        return remote.state();
      }
      const key=await owner();
      if(action==="claim"){
        if(await google?.key())throw Error("Sign out before joining another PC");
        if(key && (await transport.managePairing({origin,key,action:"inspect"})).saved)throw Error("Already linked");
        return await member.claim({name:data.name,code:data.code});
      }
      if(!key)throw Error("Missing device");
      if(action==="forget")return await transport.managePairing({origin,key,action,id:data.id});
      if(["list","approve","invite","cancelInvite","remove"].includes(action))
        return await transport.pcRequest({origin,key,action:action==="cancelInvite"?"cancel":action,id:data.id,proof:data.proof});
      throw Error("Unknown action");
    }catch(error){
      if(action==="register")stop();
      throw error;
    }finally{busy=false}
  }
  async function start(live,{kind,id}){
    if(busy || remote || registering)throw Error("Busy");
    const rev=revision;
    const check=()=>{if(rev!==revision || !live.packet.active)throw Error("Cancelled")};
    busy=true;
    try{
      if(kind==="cli" && id==="cli")await live.start();
      else if(kind==="local"){
        const profileKey=await book.secret(id);
        check();
        await live.start({profileKey});
      }else if(kind==="cloud" && origin){
        const info=await inspect();
        const row=valid(info.registrations).find(item=>item.id===id);
        if(!row)throw Error("Registration unavailable");
        const key=info.linked?await member.key():await owner();
        check();
        await live.start({cloud:true});
        check();
        remote=transport.publish({window:live,origin,key,mode:info.linked?"member":"resume",pairId:id});
      }else throw Error("Invalid route");
      check();
      await book.change("last",id).catch(()=>{});
    }finally{busy=false}
  }
  return {manage,start,stop,state:()=>remote?.state()};
}

// Main process only. Neither key nor a caller-supplied URL crosses renderer IPC.
import {readFile,lstat} from "node:fs/promises";
import {join} from "node:path";

const dev="https://alwaysduo-server-dev.alwaysduo-server.workers.dev";
export async function resetDevGuest({origin,folder,action,guest,confirm,focused}){
  if(origin!==dev || !focused() || !["debugGuest","debugUsage"].includes(action))throw Error("Invalid debug request");
  const path=join(folder,"dev-debug.key");
  let proof;
  try{
    const file=await lstat(path);
    if(!file.isFile() || (process.platform!=="win32" && file.mode&0o077))return {error:"debugKey"};
    proof=(await readFile(path,"utf8")).trim();
    if(!/^[\w-]{43}$/.test(proof))return {error:"debugKey"};
  }catch{return {error:"debugKey"}}
  const full=action==="debugGuest";
  if(!await confirm(action))return {cancelled:true};
  if(!focused())return {cancelled:true};
  const key=await guest();
  if(!key)return {empty:true};
  const url=dev+(full?"/debug/guest/reset":"/debug/guest/usage/reset");
  const res=await fetch(url,{method:"POST",redirect:"error",signal:AbortSignal.timeout(15000),
    headers:{"content-type":"application/json",authorization:"Bearer "+key,"x-alwaysduo-debug-key":proof},
    body:JSON.stringify({confirm:full?"RESET_GUEST":"RESET_USAGE"})});
  if(res.status===403 || res.status===404)return {error:"debugKey"};
  if(res.status===409)return {error:"debugBusy"};
  if(res.status===429)return {error:"debugWait"};
  if(!res.ok || (await res.json()).reset!==(full?"guest":"usage"))return {error:"debugFailed"};
  return {ok:true};
}

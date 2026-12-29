// Main process only. The renderer sees an email and a confirmation mode, never
// a Google token, the verifier, the device key or an AlwaysDuo session secret.
import {productionOrigin} from "./environment.js";
import {AuthError,requestError} from "./auth-errors.js";
import {createHash,randomBytes} from "node:crypto";
import {readFile,writeFile,unlink} from "node:fs/promises";
import {join} from "node:path";

const dev="https://alwaysduo-server-dev.alwaysduo-server.workers.dev";
const valid=s=>typeof s==="string" && /^[\w-]{43}$/.test(s);
const email=s=>typeof s==="string" && s.length<=254 && /^[^\s@]+@[^\s@]+$/.test(s);
export function googleLogin({folder,origin,environment="dev",storage,open,hasGuestData,request=fetch}){
  if(!open || !(environment==="dev" && origin===dev || environment==="prod" && productionOrigin(origin)))return null;
  const file=join(folder,"google-"+environment+"-"+createHash("sha256").update(origin).digest("hex").slice(0,24)+".bin");
  let pending,rejected;
  const fingerprint=secret=>createHash("sha256").update(secret).digest("hex");
  const expired=p=>p.expires<=Date.now() || (rejected!==undefined && rejected===fingerprint(p.secret));
  async function vault(fn){
    try{return await fn()}catch{throw new AuthError("loginStorage")}
  }
  const load=()=>vault(async()=>{
    let bytes;
    try{bytes=await readFile(file)}catch(e){if(e.code==="ENOENT")return null;throw e}
    const {result}=await storage.decryptStringAsync(bytes);
    const profile=JSON.parse(result);
    if(!valid(profile.secret) || !email(profile.email) || !Number.isSafeInteger(profile.expires))
      throw Error("Invalid session");
    return profile;
  });
  async function send(url,options){
    let response;
    try{response=await request(url,options)}
    catch(error){throw requestError(error,"loginNetwork")}
    if(response.status===429)throw new AuthError("loginLimited");
    if(response.status>=500)throw new AuthError("loginService");
    return response;
  }
  async function post(path,key,data){
    const response=await send(origin+"/account/"+path,{method:"POST",redirect:"error",
      headers:{authorization:"Bearer "+key,"content-type":"application/json"},
      body:JSON.stringify(data),signal:AbortSignal.timeout(10000)});
    let result;
    try{result=await response.json()}
    catch(error){throw requestError(error,"loginService")}
    if(!response.ok){
      // The API deliberately combines bad, expired and already used proofs.
      if(result?.error==="login_failed"){
        if(path==="preview" && response.status===403)throw new AuthError("wrongCode");
        if(path==="complete" && response.status===403)throw new AuthError("loginRestart");
        if(path==="complete" && response.status===409)throw new AuthError("loginChanged");
      }
      throw new AuthError("loginService");
    }
    if(!result || typeof result!=="object")throw new AuthError("loginService");
    return result;
  }
  async function start(){
    pending=null;
    if(await load())throw new AuthError("loginChanged");
    if(!await vault(()=>storage.isAsyncEncryptionAvailable()))throw new AuthError("loginStorage");
    const page=origin+"/account/google";
    const check=await send(page,{redirect:"error",signal:AbortSignal.timeout(8000)});
    await check.body?.cancel();
    if(check.status===404)return {unavailable:true};
    if(!check.ok)throw new AuthError("loginService");
    const verifier=randomBytes(32).toString("base64url");
    const nonce=createHash("sha256").update(verifier).digest("base64url");
    try{await open(page+"#"+nonce)}catch{throw new AuthError("loginBrowser")}
    pending={verifier,until:Date.now()+10*60000};
    return {opened:true};
  }
  async function preview(key,code){
    const p=pending;
    if(!p)throw new AuthError("loginRestart");
    delete p.confirmed;
    if(p.until<=Date.now())throw new AuthError("loginTimeout");
    if(typeof code!=="string" || !/^[A-F0-9]{12}$/.test(code))throw new AuthError("codeFormat");
    const {mode,email:address}=await post("preview",key,{verifier:p.verifier,code});
    if(pending!==p)throw new AuthError("loginRestart");
    if(!["link","resume"].includes(mode) || !email(address))throw new AuthError("loginService");
    // The server adopts the guest room in both cases. Only the confirmation copy differs.
    let displayMode=mode;
    if(mode==="link"){
      try{
        if(!await hasGuestData(key))displayMode="create";
      }catch(error){
        const failure=requestError(error,"guestCheckFailed");
        if(failure.key!=="guestCheckFailed")throw failure;
        return {guestCheckFailed:true};
      }
      if(pending!==p)throw new AuthError("loginRestart");
    }
    p.confirmed={mode,email:address,code};
    return {mode:displayMode,email:address};
  }
  async function complete(key){
    const p=pending;
    pending=null;
    if(!p?.confirmed)throw new AuthError("loginRestart","Confirmation required");
    if(p.until<=Date.now())throw new AuthError("loginTimeout");
    if(await load())throw new AuthError("loginChanged");
    const {mode,code}=p.confirmed;
    const {secret,expires,email:address}=await post("complete",key,{mode,code,verifier:p.verifier});
    if(!valid(secret) || address!==p.confirmed.email || !Number.isSafeInteger(expires) || expires<=Date.now())
      throw new AuthError("loginService");
    try{
      const bytes=await storage.encryptStringAsync(JSON.stringify({secret,expires,email:address}));
      await writeFile(file,bytes,{flag:"wx",mode:0o600});
    }catch{
      await post("logout",secret,{}).catch(()=>{});
      throw new AuthError("loginStorage");
    }
    return true;
  }
  async function logout(){
    pending=null;
    const profile=await load();
    if(profile){
      if(!expired(profile) && !(await post("logout",profile.secret,{})).ok)throw Error("Logout failed");
      await vault(()=>unlink(file));
      rejected=undefined;
    }
    return true;
  }
  async function status(){
    const p=await load();
    return p?{email:p.email,expired:expired(p)}:{guest:true};
  }
  async function key(){
    const p=await session();
    if(p?.expired)throw Error("Expired session");
    return p?.secret;
  }
  // Never accept a URL or add account data. Verification and confirmation
  // happen exclusively in the user's browser.
  async function openDeletion(){
    if(environment!=="dev" || !await key())throw Error("DEV sign-in required");
    await open(dev+"/account/delete");
    return {opened:true};
  }
  async function rejectSession(secret){
    // A delayed response must not invalidate a newer login.
    if((await load())?.secret!==secret)return false;
    rejected=fingerprint(secret);
    return true;
  }
  async function session(){
    const p=await load();
    return p && {secret:p.secret,expired:expired(p)};
  }
  return {start,preview,complete,logout,status,key,openDeletion,session,rejectSession,cancel(){pending=null}};
}

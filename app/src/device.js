import {randomBytes,createHash} from "node:crypto";
import {readFile,writeFile,unlink} from "node:fs/promises";
import {join} from "node:path";

// Main process only. Never return this credential through Electron IPC. An
// unreadable existing identity must not be silently replaced or sent elsewhere.
export function anonymousDevice(folder,origin,safeStorage,enroll){
  const suffix=createHash("sha256").update(origin).digest("hex").slice(0,24);
  const path=join(folder,"device-"+suffix+".bin");
  let cached,pending,enrolled=false;
  async function load(create){
    let bytes;
    try{bytes=await readFile(path)}
    catch(error){if(error.code!=="ENOENT")throw error}
    if(!bytes && !create)return null;
    if(!await safeStorage.isAsyncEncryptionAvailable())throw Error("Device protection unavailable");
    if(bytes){
      const {result}=await safeStorage.decryptStringAsync(bytes);
      if(typeof result!=="string" || !/^[\w-]{43}$/.test(result))throw Error("Invalid device");
      return result;
    }
    const key=randomBytes(32).toString("base64url");
    const encrypted=await safeStorage.encryptStringAsync(key);
    await writeFile(path,encrypted,{flag:"wx",mode:0o600});
    return key;
  }
  return async (create=false)=>{
    // Serialize first use across concurrent inspect/pair actions.
    while(pending)await pending;
    pending=(async()=>{
      cached??=await load(create);
      if(cached && !enrolled){
        await enroll({key:cached,origin});
        enrolled=true;
      }
      return cached;
    })();
    try{return await pending}finally{pending=null}
  };
}

// A PC joining another Room uses a separate, origin-specific publisher
// credential. It is never enrolled as an owner or sent to the renderer.
export function linkedDevice(folder,origin,safeStorage,request){
  const suffix=createHash("sha256").update(origin).digest("hex").slice(0,24);
  const file=join(folder,"publisher-"+suffix+".bin");
  let pending, busy=false;
  async function key(){
    let bytes;
    try{bytes=await readFile(file)}catch(e){if(e.code==="ENOENT")return null;throw e}
    if(!await safeStorage.isAsyncEncryptionAvailable())throw Error("Protection unavailable");
    const {result}=await safeStorage.decryptStringAsync(bytes);
    if(typeof result!=="string" || !/^[\w-]{43}$/.test(result))throw Error("Invalid credential");
    return result;
  }
  async function claim({name,code}){
    if(busy)throw Error("Busy");
    busy=true;
    try{
      if(!await safeStorage.isAsyncEncryptionAvailable())throw Error("Protection unavailable");
      const secret=randomBytes(32).toString("base64url");
      const bytes=await safeStorage.encryptStringAsync(secret);
      await writeFile(file,bytes,{mode:0o600,flag:"wx"});
      try{
        pending=await request({origin,key:secret,action:"claim",name,code});
        return pending;
      }catch(error){
        await unlink(file);
        throw error;
      }
    }finally{busy=false}
  }
  async function inspect(){
    const secret=await key();
    if(!secret)return null;
    try{
      const data=await request({origin,key:secret,action:"member"});
      pending=null;
      return {...data,linked:true};
    }catch(e){
      return {linked:true,unavailable:e.status!==403,
        pending:pending?.until>Date.now()?pending:null,registrations:[],saved:null};
    }
  }
  async function clear(){
    if(busy)throw Error("Busy");
    busy=true;
    try{await unlink(file);pending=null}finally{busy=false}
  }
  return {key,claim,inspect,clear};
}

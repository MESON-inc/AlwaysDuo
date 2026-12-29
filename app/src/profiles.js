// Per-installation labels. A label never participates in authorization.
// Only the local stdio client's own credential is exported, on explicit copy.
import {randomBytes, randomUUID, createHash} from "node:crypto";
import {readFileSync, writeFileSync, renameSync, rmSync} from "node:fs";
import {join} from "node:path";

export function cleanName(value){
  if(typeof value!=="string")throw Error("Invalid nickname");
  const text=value.trim().normalize("NFC");
  if(!text || text.length>24 || /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(text))throw Error("Invalid nickname");
  return text;
}
const uuid=/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/;
export function profiles(folder,origin,storage,entry,exe=process.execPath){
  const path=join(folder,"contacts-"+createHash("sha256").update(origin).digest("hex").slice(0,24)+".json");
  function read(){
    let data;
    try{data=JSON.parse(readFileSync(path,"utf8"))}catch(e){
      if(e.code==="ENOENT")return {rows:[],last:""};
      throw e;
    }
    if(!Array.isArray(data.rows) || !data.rows.every(row=>uuid.test(row.id) &&
      cleanName(row.name)===row.name && (row.local===false || (row.local===true && typeof row.box==="string"))))
      throw Error("Invalid contacts");
    return data;
  }
  function write(data){
    const tmp=path+"."+randomUUID();
    try{
      writeFileSync(tmp,JSON.stringify(data),{flag:"wx",mode:0o600});
      renameSync(tmp,path);
    }finally{rmSync(tmp,{force:true})}
  }
  const summary=({last,rows})=>({last,rows:rows.map(({id,name,local})=>({id,name,local}))});
  async function secret(id){
    const row=read().rows.find(r=>r.local && r.id===id);
    if(!row || !await storage.isAsyncEncryptionAvailable())throw Error("Profile unavailable");
    const {result}=await storage.decryptStringAsync(Buffer.from(row.box,"base64"));
    if(!/^[a-f0-9]{64}$/.test(result) || !read().rows.some(r=>r.box===row.box))throw Error("Profile unavailable");
    return result;
  }
  async function change(action,id,value){
    let box;
    if(action==="create"){
      if(!await storage.isAsyncEncryptionAvailable())throw Error("Protection unavailable");
      box=(await storage.encryptStringAsync(randomBytes(32).toString("hex"))).toString("base64");
      id=randomUUID();
    }
    const data=read();
    if(action==="list")return summary(data);
    if(action==="last" && id==="cli"){data.last=id;write(data);return summary(data)}
    if(typeof id!=="string" || !uuid.test(id))throw Error("Invalid ID");
    const row=data.rows.find(r=>r.id===id);
    if(action==="last")data.last=id;
    else if(action==="remove"){
      data.rows=data.rows.filter(r=>r.id!==id);
      if(data.last===id)data.last="";
    }else if(action==="rename" || action==="create"){
      const name=cleanName(value);
      if(row)row.name=name;
      else data.rows.push({id,name,local:!!box,...(box?{box}:{})});
    }else throw Error("Invalid action");
    write(data);
    return {...summary(data),changed:id};
  }
  async function config(id){
    const key=await secret(id);
    return JSON.stringify({mcpServers:{["alwaysduo-"+id]:{
      command:exe,args:[entry,"--profile"],env:{ELECTRON_RUN_AS_NODE:"1",ALWAYSDUO_PROFILE_KEY:key}
    }}},null,2);
  }
  return {change,secret,config};
}

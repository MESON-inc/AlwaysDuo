import {chmodSync,existsSync,lstatSync,mkdirSync,readFileSync,readdirSync,renameSync,unlinkSync,writeFileSync} from "node:fs";
import {randomUUID} from "node:crypto";
import {homedir} from "node:os";
import {basename,join} from "node:path";
import {windowsPath,shellPath} from "./cli-path.js";

const stat=path=>lstatSync(path,{throwIfNoEntry:false});
const conflict=()=>{throw Error("Unmanaged file",{cause:"conflict"})};
function safe(info){
  if(info.isSymbolicLink() || (process.getuid && (info.uid!==process.getuid() || (info.mode&0o022))))conflict();
}
function read(path){
  const info=stat(path);
  if(!info)return null;
  safe(info);
  if(!info.isFile() || info.nlink!==1 || info.size>1024*1024)conflict();
  const bytes=readFileSync(path);
  const text=bytes.toString("utf8");
  if(!bytes.equals(Buffer.from(text)))conflict();
  return text;
}
// Never overwrite an unrecognized file or an edit made while settings were open.
function replace(path,expected,next,mode=0o600){
  if(read(path)!==expected)conflict();
  if(next===null){unlinkSync(path);return}
  if(expected===null){writeFileSync(path,next,{flag:"wx",mode});return}
  const temp=path+"."+randomUUID();
  writeFileSync(temp,next,{mode,flag:"wx"});
  try{
    chmodSync(temp,mode===0o700?mode:stat(path).mode&0o777);
    if(read(path)!==expected)conflict();
    renameSync(temp,path);
  }finally{if(stat(temp))unlinkSync(temp)}
}

const quote=s=>"'"+s.replaceAll("'","'\\''")+"'";
const batch=s=>'"'+s.replaceAll("%","%%")+'"';
function launcher(win,record){
  const {exe,entry}=record;
  if([exe,entry].some(s=>typeof s!=="string" || /[\r\n\0]/.test(s) || (win && s.includes('"'))))conflict();
  const tag="AlwaysDuo-CLI-v1 "+Buffer.from(JSON.stringify(record)).toString("base64");
  return win?["@echo off","rem "+tag,"setlocal DisableDelayedExpansion","chcp 65001 >nul",
    'set "ELECTRON_RUN_AS_NODE=1"',batch(exe)+" "+batch(entry)+" %*","exit /b %errorlevel%",""].join("\r\n"):
    ["#!/bin/sh","# "+tag,"export ELECTRON_RUN_AS_NODE=1",'exec '+quote(exe)+' '+quote(entry)+' "$@"',""].join("\n");
}
const profiles=[".zshrc",".bash_profile",".bash_login",".profile"];
function owner(win,text){
  if(text===null)return null;
  const tag=/^(?:rem |# )AlwaysDuo-CLI-v1 ([A-Za-z0-9+/=]+)$/m.exec(text);
  if(!tag)conflict();
  let record;
  try{record=JSON.parse(Buffer.from(tag[1],"base64").toString("utf8"))}catch{conflict()}
  if(!record || !(win?record.profile==="win32":profiles.includes(record.profile)) ||
     typeof record.created!=="boolean" || typeof record.owned!=="boolean" || text!==launcher(win,record))conflict();
  return record;
}

export function cliInstaller({home=homedir(),exe=process.execPath,folder,platform=process.platform,
  shell=process.env.SHELL,search=process.env.PATH??"",registry}){
  const win=platform==="win32";
  const base=join(home,".alwaysduo"),bin=join(base,"cli-bin");
  const name=win?"alwaysduo.cmd":"alwaysduo",file=join(bin,name);
  const entry=join(folder,"scripts","alwaysduo.mjs");
  const defaultProfile=()=>win?"win32":basename(shell||"")==="bash"?
    profiles.slice(1).find(p=>stat(join(home,p)))??".bash_profile":".zshrc";
  function checkDirectories(){
    for(const path of [base,bin]){
      const info=stat(path);
      if(!info)continue;
      safe(info);
      if(!info.isDirectory())conflict();
    }
    if(stat(bin) && readdirSync(bin).some(n=>n!==name))conflict();
  }
  function otherCommand(){
    const names=win?["alwaysduo.exe","alwaysduo.com","alwaysduo.bat","alwaysduo.cmd","alwaysduo.ps1"]:[name];
    return search.split(win?";":":").some(part=>{
      const dir=part.replace(/^"|"$/g,"");
      if(!dir || (win?dir.toLowerCase()===bin.toLowerCase():dir===bin))return false;
      return names.some(n=>existsSync(join(dir,n)));
    });
  }
  async function snapshot(){
    if(!["win32","darwin"].includes(platform))return {state:"unsupported"};
    checkDirectories();
    const old=read(file),record=owner(win,old);
    const profile=record?.profile??defaultProfile();
    const path=win?await windowsPath(bin,registry):shellPath(join(home,profile),read,replace);
    const next=launcher(win,{exe,entry,profile,created:path.present?(record?.created??false):path.created,
      owned:!path.present || (record?.owned??false)});
    let state;
    if(path.conflict)state="conflict";
    else if(!existsSync(exe) || !["alwaysduo","client","game","session","ipc","window-watch"].every(m=>existsSync(join(folder,"scripts",m+".mjs"))))state="incomplete";
    else if(!record)state=otherCommand()?"collision":"missing";
    else if(record.exe!==exe || record.entry!==entry)state="previous";
    else if(!path.present || (!win && !(stat(file).mode&0o100)))state="repair";
    else state="ready";
    return {state,old,next,record,path,profile};
  }
  async function request(action="check",expected){
    try{
      let s=await snapshot();
      if(action!=="check"){
        if(expected!==s.state)conflict();
        if(action==="install" && ["missing","previous","repair"].includes(s.state)){
          mkdirSync(bin,{recursive:true,mode:0o700});
          checkDirectories();
          replace(file,s.old,s.next,0o700);
          try{await s.path.apply(true)}
          catch(err){replace(file,s.next,s.old,0o700);throw err}
        }else if(action==="remove" && s.record && ["ready","previous","repair","incomplete"].includes(s.state)){
          if(read(file)!==s.old)conflict();
          if(s.record.owned)await s.path.apply(false,s.record.created);
          replace(file,s.old,null);
        }else conflict();
        s=await snapshot();
      }
      return {state:s.state,profile:win?"Windows PATH":"~/"+s.profile,
        file,shadowed:s.state==="ready" && otherCommand()};
    }catch(err){return {state:err.cause==="conflict"?"conflict":"error"}}
  }
  return {file,request};
}

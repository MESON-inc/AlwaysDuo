// Build-time only. Keep the installed app at a stable path for the OS and local MCP.
import {execFileSync} from "node:child_process";
import {cpSync, lstatSync, mkdirSync, readFileSync, renameSync, rmSync, rmdirSync} from "node:fs";
import {dirname, join, win32} from "node:path";
import {setTimeout as sleep} from "node:timers/promises";
import {relayTarget} from "../src/environment.js";

const name="AlwaysDuo DEV";
const stat=path=>lstatSync(path,{throwIfNoEntry:false});

export function devDestination(channel,platform,host=process.platform,local=process.env.LOCALAPPDATA){
  if(channel!=="dev" || platform!==host)return null;
  if(platform==="darwin")return "/Applications/"+name+".app";
  if(platform!=="win32")return null;
  if(!local || !/^[a-z]:[\\/]/i.test(local))throw Error("Expected a local absolute LOCALAPPDATA path");
  return win32.join(local,"Programs",name);
}

function checkDev(root,mac){
  if(!stat(root)?.isDirectory())throw Error("Refusing non-directory or linked destination: "+root);
  const exe=mac?join(root,"Contents","MacOS",name):join(root,name+".exe");
  const app=mac?join(root,"Contents","Resources","app"):join(root,"resources","app");
  const pkg=JSON.parse(readFileSync(join(app,"package.json"),"utf8"));
  const config=readFileSync(join(app,"app","src","relay-config.js"),"utf8");
  const match=/^export const \{origin, environment\} = (\{.*\});\s*$/.exec(config);
  const target=match && JSON.parse(match[1]);
  if(pkg.name!=="alwaysduo-dev" || pkg.productName!==name || !stat(exe)?.isFile() ||
     !stat(join(app,"app","src","main.js"))?.isFile() || target?.environment!=="dev" ||
     relayTarget("dev",target.origin).environment!=="dev")throw Error("Not an AlwaysDuo DEV build: "+root);
  return exe;
}

function running(exe,mac){
  if(mac)return execFileSync("/bin/ps",["-axww","-o","comm="],{encoding:"utf8"})
    .split("\n").some(line=>line.trim()===exe);
  const list=execFileSync(join(process.env.SystemRoot,"System32","tasklist.exe"),
    ["/FI","IMAGENAME eq "+name+".exe","/FO","CSV","/NH"],{windowsHide:true,encoding:"utf8"});
  return /^"AlwaysDuo DEV\.exe",/im.test(list);
}

// Stage on the destination volume. The old copy is only moved after the new
// build passes validation. Keep the backup if even the rollback fails.
export async function installDev(source,destination,mac,{isRunning=running,move=renameSync,waitMs=120000}={}){
  checkDev(source,mac);
  const parent=dirname(destination);
  mkdirSync(parent,{recursive:true});
  const lock=join(parent,".alwaysduo-dev-install");
  mkdirSync(lock,{mode:0o700});
  const next=join(lock,mac?"next.app":"next");
  const previous=join(lock,"previous");
  try{
    const old=stat(destination) && checkDev(destination,mac);
    cpSync(source,next,{recursive:true,verbatimSymlinks:true});
    checkDev(next,mac);
    if(mac)execFileSync("/usr/bin/codesign",["--verify","--deep","--strict",next]);
    if(old && isRunning(old,mac)){
      console.log("Quit AlwaysDuo DEV to finish updating. Waiting for up to 2 minutes…");
      const deadline=Date.now()+waitMs;
      while(isRunning(old,mac)){
        if(Date.now()>=deadline)throw Error("AlwaysDuo DEV is still running. Quit it and rebuild.");
        await sleep(1000);
      }
    }
    if(old)move(destination,previous);
    try{
      move(next,destination);
    }catch(error){
      if(old)move(previous,destination);
      throw error;
    }
    if(old)rmSync(previous,{recursive:true,maxRetries:3});
    console.log("Installed AlwaysDuo DEV:",destination);
  }finally{
    rmSync(next,{recursive:true,force:true,maxRetries:3});
    if(stat(previous))console.error("Previous DEV installation preserved at",previous);
    else rmdirSync(lock);
  }
}

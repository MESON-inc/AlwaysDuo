import { test } from "node:test";
import assert from "node:assert/strict";
import { execFile, spawn } from "node:child_process";
import { once } from "node:events";
import { connect } from "node:net";
import { promisify } from "node:util";
import { existsSync, mkdtempSync, readdirSync, rmSync, readFileSync, openSync, closeSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { WindowSession, removeLeftovers } from "../src/session.js";
import { WindowHistory, fit } from "../src/grid.js";

const run = promisify(execFile);
const script = fileURLToPath(new URL("../../skill/asobolink-play-together/scripts/asobolink.mjs", import.meta.url));
const photo = Uint8Array.from([255,216,255,217]);

test("IPC survives different TEMP, held files, disconnects and repeated watch", async t => {
  const home = mkdtempSync(join(tmpdir(), "al share-"));
  const root = join(home, "games");
  const env = { ...process.env, ASOBOLINK_SESSIONS:root, HOME:home,
    TMPDIR:home, TMP:home, TEMP:home };
  const cli = async (...args) => JSON.parse((await run(process.execPath, [script, ...args], {env, timeout: 9500})).stdout);
  const publisher = new WindowSession("Orbit 画面", root);
  let unlock=async()=>{};
  t.after(async () => { publisher.close(); await unlock(); rmSync(home,{recursive:true,force:true,maxRetries:3}); });
  await publisher.start();
  const history = new WindowHistory();
  const sample = () => {
    const {look,grid} = publisher.poll();
    const at = Date.now();
    history.frames.push({at, frame:++history.counter});
    const sheet = grid ? {cells:history.select(at,grid.ms), width:1152,height:720,photo} : undefined;
    publisher.submit({at,width:800,height:500,photo:look ? photo : null,sheet});
  };
  assert.equal((await cli("discover")).status,"offline");
  sample();
  assert.deepEqual(readdirSync(publisher.dir).sort(),["access.key","ipc-v1"]);
  publisher.poll();
  assert.throws(()=>publisher.submit({at:Date.now()-4000,width:100,height:40}),/sample_stale/);
  publisher.fail("sample_stale");
  sample();
  const timer = setInterval(sample,100);
  t.after(() => clearInterval(timer));
  const live = await cli("join");
  assert.equal(live.game,"Orbit 画面");
  assert.equal(live.info.source,"window");
  assert.ok(existsSync(live.image.path));
  assert.equal(live.imageState.frame,live.image.frame);
  const old=join(publisher.dir,"unrelated.txt");
  writeFileSync(old,"held");
  if(process.platform==="win32"){
    // Reproduce the Windows FileShare.Read lock, which denies delete and rename.
    const lock=spawn("powershell.exe",["-NoProfile","-NonInteractive","-Command",
      "$ErrorActionPreference='Stop'; $a=[IO.File]::Open($env:AL_IMAGE,'Open','Read','Read'); $b=[IO.File]::Open($env:AL_OLD,'Open','Read','Read'); [Console]::WriteLine('LOCKED'); [Console]::ReadLine() | Out-Null; $a.Dispose(); $b.Dispose()"],
      {env:{...env,AL_IMAGE:live.image.path,AL_OLD:old},windowsHide:true});
    const done=once(lock,"exit");
    unlock=async()=>{lock.stdin.end("done\n");await done};
    const ready=await Promise.race([once(lock.stdout,"data"),done.then(()=>[Buffer.from("failed")])]);
    assert.match(ready[0].toString(),/LOCKED/);
  }else{
    const locks=[openSync(live.image.path,"r"),openSync(old,"r")];
    unlock=async()=>locks.forEach(fd=>closeSync(fd));
  }
  const other = join(home,"different");
  mkdirSync(other);
  env.TEMP=env.TMP=env.TMPDIR=other;
  const waiting = cli("watch", live.cursor,"3");
  for(let i=0;i<3;i++)assert.ok((await cli("observe")).image);
  const tick = await waiting;
  assert.equal(tick.status,"tick");
  assert.ok(tick.image.frame > live.image.frame);
  assert.equal(publisher.packet.shots.length,3);
  assert.equal((await cli("watch",tick.cursor,"3")).status,"tick");
  assert.ok(existsSync(live.image.path));
  const first = await cli("replay","2");
  assert.equal(first.frames.length,9);
  assert.ok(existsSync(first.image.path));
  const second = await cli("replay","15");
  assert.equal(second.partial,true);
  assert.ok(existsSync(first.image.path));
  assert.notEqual(first.image.path,second.image.path);
  assert.equal(publisher.photos.size,4);
  const lastTicket=publisher.ticket;
  const pending=cli("watch",tick.cursor,"3");
  for(let i=0; i<100 && publisher.ticket===lastTicket; i++)await new Promise(r=>setTimeout(r,20));
  assert.equal((await cli("stop")).status,"disconnected");
  assert.equal((await pending).status,"cancelled");
  assert.equal((await cli("discover")).status,"available");
  assert.ok((await cli("join")).image);
  clearInterval(timer);
  publisher.close();
  assert.ok(existsSync(second.image.path));
  assert.equal(publisher.photos.size,0);
  const log=readFileSync(publisher.log,"utf8");
  assert.ok(log.includes("sample_stale") && !log.includes("Orbit"));
  assert.equal((await cli("observe")).status,"disconnected");
  assert.equal((await cli("discover")).status,"offline");
  assert.equal(readFileSync(old,"utf8"),"held");
  assert.deepEqual(readdirSync(join(root,".client")),["images"]);
  assert.deepEqual(readFileSync(live.image.path),Buffer.from(photo));
});

test("untrusted and interrupted local requests never expose pixels or stop sharing",async t=>{
  const root=mkdtempSync(join(tmpdir(),"al-ipc-"));
  const pub=new WindowSession("private",root);
  t.after(()=>{pub.close();rmSync(root,{recursive:true,force:true})});
  await pub.start();
  pub.poll();
  pub.submit({at:Date.now(),width:100,height:50});
  for(const req of ["AL1 "+"0".repeat(64)+" state\n","X".repeat(201),"AL1 partial"]){
    const socket=connect(pub.server.address().port,"127.0.0.1");
    let size=0;
    socket.on("data",b=>size+=b.length);
    const closed=new Promise(resolve=>socket.once("close",resolve));
    socket.on("error",()=>{});
    socket.end(req);
    await closed;
    assert.equal(size,0);
    assert.ok(pub.packet.active);
  }
});

test("an unwritable CLI image cache cannot end a publisher",async t=>{
  const root=mkdtempSync(join(tmpdir(),"al-cache-"));
  const pub=new WindowSession("private",root);
  const env={...process.env,ASOBOLINK_SESSIONS:root};
  const cli=async cmd=>JSON.parse((await run(process.execPath,[script,cmd],{env,timeout:8000})).stdout);
  const cache=join(root,".client","images");
  mkdirSync(join(root,".client"),{mode:0o700});
  writeFileSync(cache,"blocked");
  await pub.start();
  const sample=()=>{pub.poll();pub.submit({at:Date.now(),width:10,height:10,photo})};
  sample();
  const timer=setInterval(sample,80);
  t.after(()=>{clearInterval(timer);pub.close();rmSync(root,{recursive:true,force:true})});
  const value=await cli("join");
  assert.equal(value.imageError,"image_io_failed");
  assert.equal(value.status,"live");
  rmSync(cache);
  assert.ok((await cli("observe")).image);
  assert.match(readFileSync(pub.log,"utf8"),/image_io_failed/);
});

test("replay respects timestamps and bounds across portrait and landscape", () => {
  assert.deepEqual(fit(3840,2160,1280),[1280,720]);
  assert.deepEqual(fit(1080,1920,384),[216,384]);
  const h=new WindowHistory();
  h.frames = Array.from({length:76},(_,i)=>({frame:i+1,at:1000+200*i}));
  const full = h.select(16000,15000);
  assert.equal(full.length,9);
  assert.equal(full[0].frame,1);
  assert.equal(full[8].frame,76);
  h.frames=h.frames.slice(-6);
  assert.deepEqual(h.select(16000,5000).map(x=>x.cell),[7,8,9]);
});

test("stop cannot be undone by late capture completion", t => {
  const root=mkdtempSync(join(tmpdir(),"al-stop-"));
  t.after(()=>rmSync(root,{recursive:true,force:true}));
  const pub=new WindowSession("game",root);
  pub.poll();
  pub.close();
  pub.submit({at:Date.now(),width:100,height:50,photo});
  assert.equal(existsSync(pub.dir),false);
  assert.equal(pub.poll(),null);
});

test("automatic watch uses a single latest-frame request, live presets and one-off high detail",async t=>{
  const root=mkdtempSync(join(tmpdir(),"al-pace-"));
  const pub=new WindowSession("synthetic",root);
  const env={...process.env,ASOBOLINK_SESSIONS:root};
  const cli=async (...args)=>JSON.parse((await run(process.execPath,[script,...args],{env,timeout:12000})).stdout);
  const sleep=ms=>new Promise(r=>setTimeout(r,ms));
  await pub.start();
  let count=0;
  const sample=()=>{
    const {look,longEdge,context}=pub.poll();
    const [width,height]=fit(1920,1080,longEdge);
    if(look)count++;
    pub.submit({at:Date.now(),width,height,photo:look?photo:null,
      timeline:context?{stripHeight:Math.floor(height/3),cells:[{cell:3,frame:1,offsetMs:-1667}]}:undefined});
  };
  sample();
  const timer=setInterval(sample,50);
  t.after(()=>{clearInterval(timer);pub.close();rmSync(root,{recursive:true,force:true})});
  const live=await cli("join");
  assert.equal(live.info.capture.preset,"balanced");
  assert.equal(live.actualIntervalMs,null);
  assert.equal(live.image.width,960);
  const next=cli("watch",live.cursor);
  await sleep(400);
  pub.configure({longEdge:640,fps:8,recommendedIntervalMs:2000});
  const tick=await next;
  assert.equal(tick.status,"tick");
  assert.equal(tick.capture.preset,"speed");
  assert.equal(tick.image.width,640);
  assert.equal(tick.image.height,480);
  assert.ok(tick.actualIntervalMs>=1900 && tick.actualIntervalMs<4100);
  assert.equal(tick.image.frame,tick.state.frame);
  assert.equal(tick.image.ageMs,tick.watchTiming.returnedAt-Date.parse(tick.image.at));
  assert.ok(tick.image.ageMs<=500);
  assert.equal(count,2);
  assert.equal((await cli("observe","--high")).image.width,1280);
  assert.equal((await cli("observe")).image.width,640);
  pub.configure({longEdge:800,fps:4,recommendedIntervalMs:1000,contextSeconds:0});
  await sleep(1250);
  assert.equal(count,4); // no queued background JPEGs
  const start=Date.now();
  const custom=await cli("watch",tick.cursor);
  assert.equal(custom.image.width,800);
  assert.equal(custom.image.timeline,undefined);
  assert.equal(custom.capture.preset,"custom");
  assert.ok(custom.actualIntervalMs>=1200);
  assert.ok(Date.now()-start<950);
  assert.ok(custom.image.frame>tick.image.frame);
  pub.configure({longEdge:1280,fps:3,recommendedIntervalMs:8000});
  const fixed=await cli("watch",custom.cursor,"1");
  assert.equal(fixed.image.width,1280);
  assert.equal(fixed.capture.preset,"quality");
  assert.equal(fixed.capture.recommendedIntervalMs,8000);
  assert.ok(fixed.actualIntervalMs>=950 && fixed.actualIntervalMs<4000);
  const oldTicket=pub.ticket;
  const pending=cli("watch",fixed.cursor);
  for(let i=0;pub.ticket===oldTicket && i<100;i++)await sleep(20);
  assert.notEqual(pub.ticket,oldTicket);
  await cli("stop");
  assert.equal((await pending).status,"cancelled");
  assert.equal(pub.latest,null);
});

test("context strip keeps the current panel at full size and uses only available past slots",async t=>{
  const before=globalThis.document;
  t.after(()=>{if(before)globalThis.document=before;else delete globalThis.document});
  const draws=[];
  const canvas={getContext:()=>({fillRect(){},drawImage(...args){draws.push(args)}}),
    toBlob(cb){cb(new Blob([photo]))}};
  globalThis.document={createElement:()=>canvas};
  const history=new WindowHistory();
  const source={width:384,height:216};
  history.frames=[14999,15000,16667,18333,20000].map((at,frame)=>({at,frame,canvas:source}));
  const video={};
  const view=await history.context(video,20000,960,540);
  assert.equal(canvas.width,960);
  assert.equal(canvas.height,720);
  assert.deepEqual(draws.at(-1),[video,0,180,960,540]);
  assert.deepEqual(view.timeline.cells.map(c=>c.offsetMs),[-5000,-3333,-1667]);
  history.frames=history.frames.slice(-2);
  const partial=await history.context(video,20000,960,540);
  assert.deepEqual(partial.timeline.cells.map(c=>c.cell),[3]);
  history.frames=[];
  assert.equal((await history.context(video,20000,640,360)).timeline,undefined);
  assert.equal(canvas.height,360);
  const input={videoWidth:1280,videoHeight:720};
  for(let i=0;i<600;i++)history.sample(input,100*i);
  assert.equal(history.frames.length,151);
  assert.equal(history.frames[0].at,44900);
});

test("only the documented commands are accepted, and a choice is required between several windows",async t=>{
  const root=mkdtempSync(join(tmpdir(),"al-cli-"));
  const env={...process.env,ASOBOLINK_SESSIONS:root};
  const cli=async(...args)=>{
    const {stdout}=await run(process.execPath,[script,...args],{env,timeout:8000}).catch(e=>e);
    return JSON.parse(stdout);
  };
  const pubs=[new WindowSession("one",root),new WindowSession("two",root)];
  const sample=()=>{for(const pub of pubs){pub.poll();pub.submit({at:Date.now(),width:10,height:10,photo})}};
  await Promise.all(pubs.map(pub=>pub.start()));
  sample();
  const timer=setInterval(sample,80);
  t.after(()=>{clearInterval(timer);for(const pub of pubs)pub.close();rmSync(root,{recursive:true,force:true})});
  const bad=[["history"],["look","1"],["state"],["join","x","y"],["observe","--low"],["replay","16"],["replay","0"],["watch","nope"]];
  const [choose,missing,...rejected]=await Promise.all([cli("join"),cli("join","../one"),
    ...bad.slice(0,-1).map(args=>cli(...args))]);
  assert.equal(choose.status,"choose");
  assert.equal(choose.games.length,2);
  assert.equal(missing.status,"not_found");
  for(const [i,value] of rejected.entries())assert.equal(value.status,"error",bad[i].join(" "));
  const first=await cli("join","window-"+pubs[0].id);
  assert.equal(first.game,"one");
  assert.equal((await cli(...bad.at(-1))).status,"error");
  // Joining another window releases the first one.
  const second=await cli("join","window-"+pubs[1].id);
  assert.equal(second.game,"two");
  assert.equal(pubs[0].viewer,null);
  assert.equal((await cli("watch",first.cursor,"1")).status,"cancelled");
  // The same answer when the other AI joins after the CLI has checked its cursor.
  assert.equal(String(pubs[1].request("watch","a".repeat(32),pubs[0].id)),"cancelled");
});

test("the next start removes sessions left by a crash and nothing else",t=>{
  const root=mkdtempSync(join(tmpdir(),"al-left-"));
  t.after(()=>rmSync(root,{recursive:true,force:true}));
  const dead="window-"+"a".repeat(32), unknown="window-"+"b".repeat(32);
  for(const name of [dead,unknown,"window-notes",".client"]){
    mkdirSync(join(root,name));
    for(const file of ["ipc-v1","access.key"])writeFileSync(join(root,name,file),"left");
  }
  writeFileSync(join(root,unknown,"mine.txt"),"keep");
  removeLeftovers(root);
  assert.deepEqual(readdirSync(root).sort(),[".client",unknown,"window-notes"]);
  assert.deepEqual(readdirSync(join(root,unknown)),["mine.txt"]);
  removeLeftovers(join(root,"missing"));
});

test("an app that closes during a request is reported as offline",async t=>{
  const root=mkdtempSync(join(tmpdir(),"al-close-"));
  t.after(()=>rmSync(root,{recursive:true,force:true}));
  for(const op of ["look","image"]){
    const pub=new WindowSession("game",root);
    t.after(()=>pub.close()); // An open session would keep a failed run from ending.
    await pub.start();
    pub.poll();
    pub.submit({at:Date.now(),width:20,height:20,photo});
    const request=pub.request.bind(pub);
    pub.request=(name,...args)=>{
      if(name==="look" && op==="image"){
        const reply=request(name,...args);
        pub.poll();
        pub.submit({at:Date.now(),width:20,height:20,photo});
        return reply;
      }
      if(name!==op)return request(name,...args);
      pub.close(); // Drops the connection before any reply.
      return null;
    };
    const {stdout}=await run(process.execPath,[script,"join"],{env:{...process.env,ASOBOLINK_SESSIONS:root},timeout:9500});
    pub.close();
    assert.equal(JSON.parse(stdout).status,"offline",op);
  }
});

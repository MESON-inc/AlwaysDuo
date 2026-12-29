import {test} from "node:test";
import assert from "node:assert/strict";
import {EventEmitter} from "node:events";
import {mkdtempSync,existsSync,readdirSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {randomUUID,randomBytes} from "node:crypto";
import {setTimeout as sleep} from "node:timers/promises";
import {fileURLToPath} from "node:url";
import {Client} from "@modelcontextprotocol/sdk/client/index.js";
import {StdioClientTransport} from "@modelcontextprotocol/sdk/client/stdio.js";
import {connections,relayOrigin} from "../src/connections.js";
import {Viewer} from "../src/mcp/viewer.mjs";
import {publish} from "../src/mcp/publisher.mjs";
import {result} from "../src/mcp/result.mjs";
import {WindowSession} from "../src/session.js";
import {destinations} from "../src/hub.js";

const origin="https://dev.example.test";
const jpeg=Buffer.from([255,216,1,2,3,255,217]);
function folder(t){
  const dir=mkdtempSync(join(tmpdir(),"ad-mcp-"));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  return dir;
}
async function synthetic(t){
  const live=new WindowSession("synthetic",folder(t));
  await live.start({cloud:true});
  let frame=1;
  const tick=()=>{
    const q=live.poll();
    if(!q)return;
    const at=Date.now();
    // Electron IPC clones renderer JPEGs into Uint8Arrays, including replay sheets.
    live.submit(structuredClone({at,width:q.longEdge,height:400,frame:++frame,photo:q.look?jpeg:null,
      sheet:q.grid?{photo:jpeg,width:900,height:600,cells:[
        {cell:1,at:at-q.grid.ms,frame:1},{cell:9,at,frame}
      ]}:null}));
  };
  tick();
  const timer=setInterval(tick,10);
  t.after(()=>{clearInterval(timer);live.close()});
  return live;
}

test("MCP sends only in-memory images and cannot read current or replay after stop",async t=>{
  const window=await synthetic(t);
  const viewer=new Viewer({window});
  assert.equal(existsSync(window.dir),false);
  assert.equal(window.photos.size,0);
  for(const [command,args] of [["join",{}],["observe",{high:true}],["replay",{seconds:3}],["watch",{}]]){
    if(command==="watch")window.lastReceived=Date.now()-30000;
    const answer=result(await viewer.request(command,args));
    const meta=JSON.parse(answer.content[0].text);
    assert.equal(answer.content[1]?.data,jpeg.toString("base64"),answer.content[0].text);
    assert.ok(!("path" in meta.image));
    if(command==="observe")assert.equal(meta.image.width,1280);
    if(command==="watch")assert.ok(meta.image.ageMs<=500 && meta.watchTiming);
    if(command==="replay")assert.equal(meta.frames.length,2);
  }
  const pending=viewer.request("watch",{seconds:2});
  await sleep(20);
  window.close();
  assert.ok(!(await pending).image);
  assert.ok(!(await viewer.request("replay")).image);
  assert.ok(!(await viewer.request("observe")).image);
  assert.equal(window.photos.size,0);
});

class Socket extends EventEmitter {
  static OPEN=1;
  readyState=1;
  bufferedAmount=0;
  constructor(url,{headers}){super();this.url=url;this.headers=headers;Socket.last=this}
  close(){this.readyState=3}
  receive(packet){this.emit("message",Buffer.from(JSON.stringify(packet)))}
  send(payload,ack){this.outgoing=JSON.parse(payload);ack?.()}
}
const storage={async isAsyncEncryptionAvailable(){return true},async encryptStringAsync(s){return Buffer.from(s).reverse()},
  async decryptStringAsync(b){return {result:Buffer.from(b).reverse().toString()}}};

test("registration does not share, survives restart, requires manual start and never falls back", async t=>{
  const dir=folder(t),row={id:randomUUID(),client:"Claude",until:Date.now()+60000};
  let enrolled=0;
  const transport={
    catalog:async()=>({clients:["Claude"]}),enroll:async()=>{enrolled++},
    managePairing:async()=>({saved:row,registrations:[row]}),
    publish:opts=>publish({...opts,Socket})
  };
  const open=()=>connections({folder:dir,origin,storage,transport});
  let links=open();
  t.after(()=>links.stop());
  assert.equal((await links.manage("info")).url,origin+"/play/mcp");
  await links.manage("inspect");
  assert.equal(enrolled,0);
  await links.manage("register",{client:"Claude"});
  const auth=Socket.last;
  assert.equal(auth.headers["X-AlwaysDuo-Registration"],"1");
  auth.receive({type:"pair",pin:"012345678ABC",until:row.until});
  assert.equal((await links.manage("status")).status,"pending");
  auth.receive({type:"paired",registrationId:row.id,client:row.client,until:row.until});
  assert.equal((await links.manage("status")).status,"paired");
  assert.equal(auth.readyState,3);
  assert.equal(auth.outgoing,undefined);
  assert.equal(readdirSync(dir).length,1);
  links=open();
  const info=await links.manage("inspect");
  const [target]=destinations(await links.manage("info"),info);
  assert.equal(target.id,row.id);
  assert.equal(links.state(),undefined);
  const live=new WindowSession("test",dir);
  t.after(()=>live.close());
  await assert.rejects(links.start(live,{kind:"cloud",id:randomUUID()}));
  assert.equal(live.server,undefined);
  await links.start(live,target);
  const ws=Socket.last;
  assert.equal(ws.headers["X-Pairing-Id"],row.id);
  assert.equal(ws.headers.Authorization,auth.headers.Authorization);
  ws.receive({type:"paired",registrationId:randomUUID(),client:row.client,until:row.until});
  assert.equal(links.state().status,"error");
  assert.equal(ws.outgoing,undefined);
  links.stop();
  assert.equal((await links.manage("inspect")).registrations[0].id,row.id);
});

test("approved relay sends on request only and drops pending responses on stop",async t=>{
  const window=await synthetic(t),pairId=randomUUID();
  const p=publish({window,origin,mode:"resume",key:randomBytes(32).toString("base64url"),pairId,Socket});
  t.after(()=>p.stop());
  const ws=Socket.last;
  ws.receive({type:"paired",registrationId:pairId,client:"Claude",until:Date.now()+60000,receipts:true});
  assert.equal(ws.outgoing,undefined);
  const id=randomUUID();
  assert.equal(p.state().firstRequestAt,undefined);
  ws.receive({type:"request",name:"join",args:{},id});
  const started=p.state().firstRequestAt;
  assert.ok(started);
  for(let i=0;i<50 && !ws.outgoing;i++)await sleep(10);
  assert.equal(ws.outgoing?.id,id);
  assert.equal(ws.outgoing.result.content[1].data,jpeg.toString("base64"));
  assert.equal(p.state().lastImageAt,undefined);
  ws.receive({type:"receipt",name:"join"});
  assert.ok(p.state().lastImageAt);
  ws.receive({type:"request",name:"watch",args:{},id:randomUUID()});
  assert.equal(p.state().firstRequestAt,started);
  p.stop();
  await sleep(60);
  assert.equal(ws.outgoing.id,id);
  assert.equal(p.state().status,"closed");
});

test("stdio probe twice without opening any session",async t=>{
  const client=new Client({name:"test",version:"1"});
  t.after(()=>client.close());
  const server=fileURLToPath(new URL("../src/mcp/server.mjs",import.meta.url));
  await client.connect(new StdioClientTransport({command:process.execPath,args:[server,"--probe-only"],
    env:{ELECTRON_RUN_AS_NODE:"1",ALWAYSDUO_SESSIONS:folder(t)}}));
  assert.deepEqual((await client.listTools()).tools.map(t=>t.name),["alwaysduo_probe"]);
  const probe=async()=>JSON.parse((await client.callTool({name:"alwaysduo_probe",arguments:{}})).content[0].text).code;
  const a=await probe(),b=await probe();
  assert.match(a,/^[0-9a-f]{12}$/);
  assert.notEqual(a,b);
});

test("invalid origins and missing credentials fail closed",()=>{
  assert.throws(()=>new Viewer({}));
  assert.throws(()=>new Viewer({profileKey:""}));
  assert.equal(relayOrigin(undefined),"");
  for(const url of ["http://host","https://host/path","https://user@host","https://host?test"])assert.throws(()=>relayOrigin(url));
});

test("a dedicated AD1 endpoint never exposes a CLI credential and rejects other profiles",async t=>{
  // Exercise the exact server parser and files without binding a port.
  const {Server}=await import("node:net");
  const {createHmac}=await import("node:crypto");
  const {localPeer}=await import("../../skill/alwaysduo-play-together/scripts/ipc.mjs");
  t.mock.method(Server.prototype,"listen",function(_port,_host,ready){ready();return this});
  t.mock.method(Server.prototype,"address",()=>({port:12345}));
  const live=new WindowSession("private",folder(t));
  t.after(()=>live.close());
  const profileKey=randomBytes(32).toString("hex");
  await live.start({profileKey});
  assert.deepEqual(readdirSync(live.dir),["ipc-v1"]);
  assert.equal(await localPeer(live.dir),null);
  const key=(id,secret=profileKey)=>createHmac("sha256",Buffer.from(secret,"hex")).update("AD1 window-"+id).digest("hex");
  live.poll();live.submit({at:Date.now(),width:640,height:360});
  function ask(secret){
    let response;
    const socket=Object.assign(new EventEmitter(),{setTimeout(){},write(){},end(data){response=data;this.destroy()},destroy(){this.emit("close")}});
    live.serve(socket);
    socket.emit("data",Buffer.from("AD1 "+secret+" state\n"));
    return response;
  }
  assert.equal(JSON.parse(ask(key(live.id))).game,"private");
  assert.equal(ask(key(live.id,randomBytes(32).toString("hex"))),undefined);
  assert.equal(ask(key("f".repeat(32))),undefined);
  live.close();
  assert.equal(existsSync(live.dir),false);
});

test("cancelling an in-flight device registration cannot open a socket later",async t=>{
  let release,started,opened=false;
  const waiting=new Promise(done=>{started=done});
  const links=connections({folder:folder(t),origin,storage,transport:{
    catalog:async()=>({clients:["Claude"]}),
    enroll:()=>new Promise(resolve=>{release=resolve;started()}),
    publish(){opened=true}
  }});
  await links.manage("inspect");
  const pending=links.manage("register",{client:"Claude"});
  await waiting;
  await links.manage("cancel");
  release();
  await assert.rejects(pending,/Cancelled/);
  assert.equal(opened,false);
  assert.equal(links.state(),undefined);
});

test("local MCP creation and CLI selection require no cloud requests",async t=>{
  const dir=folder(t);
  const links=connections({folder:dir,origin,storage,transport:new Proxy({},{
    get(_,name){if(name==="enroll" || name==="pcRequest")return ()=>assert.fail("unexpected relay");assert.fail(name)}
  })});
  const {changed}=await links.manage("create",{name:"local"});
  const [row]=destinations(await links.manage("info"),null);
  assert.equal(row.id,changed);
  const calls=[];
  const live={packet:{active:true},start:async options=>calls.push(options)};
  await links.start(live,row);
  assert.match(calls[0].profileKey,/^[a-f0-9]{64}$/);
  links.stop();
  await links.manage("removeLocal",{id:changed});
  await assert.rejects(links.start(live,row));
  await links.start(live,{kind:"cli",id:"cli"});
  assert.deepEqual(calls.slice(1),[undefined]);
});

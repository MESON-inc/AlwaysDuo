import {test} from "node:test";
import assert from "node:assert/strict";
import {mkdtemp,readFile,readdir,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {createHash,randomBytes} from "node:crypto";
import {googleLogin} from "../src/google-login.js";

const dev="https://alwaysduo-server-dev.alwaysduo-server.workers.dev";
test("DEV opens the fixed browser URL and only a confirmed profile reaches the vault",async t=>{
  const folder=await mkdtemp(join(tmpdir(),"ad-google-"));
  t.after(()=>rm(folder,{recursive:true,force:true}));
  const vault=new Map(),secret=randomBytes(32).toString("base64url"),address="guest@example.org";
  const storage={isAsyncEncryptionAvailable:async()=>true,
    encryptStringAsync:async value=>{const id=crypto.randomUUID();vault.set(id,value);return Buffer.from(id)},
    decryptStringAsync:async bytes=>({result:vault.get(bytes.toString())})};
  let opened,logouts=0;
  async function request(url,options){
    assert.equal(options.redirect,"error");
    if(url===dev+"/account/google")return new Response("test");
    const data=JSON.parse(options.body);
    if(url===dev+"/account/logout"){
      assert.equal(options.headers.authorization,"Bearer "+secret);
      logouts++;
      return Response.json({ok:true});
    }
    assert.equal(options.headers.authorization,"Bearer guest");
    assert.equal(data.code,"AABB11223344");
    assert.equal(opened,dev+"/account/google#"+createHash("sha256").update(data.verifier).digest("base64url"));
    if(url===dev+"/account/preview")return Response.json({mode:"link",email:address});
    assert.equal(url,dev+"/account/complete");
    assert.equal(data.mode,"link");
    return Response.json({expires:Date.now()+30000,secret,email:address});
  }
  const create=(origin=dev)=>googleLogin({folder,origin,request,storage,hasGuestData:async()=>true,open:url=>{opened=url}});
  assert.equal(create("https://alwaysduo-server-prod.example.org"),null);
  const login=create();
  assert.deepEqual(await login.status(),{guest:true});
  await login.start();
  await assert.rejects(login.complete("guest"));
  await login.start();
  await assert.rejects(login.preview("guest","x"));
  assert.deepEqual(await login.preview("guest","AABB11223344"),{mode:"link",email:address});
  login.cancel();
  await assert.rejects(login.complete("guest"));
  await login.start();
  await login.preview("guest","AABB11223344");
  assert.equal(await login.complete("guest"),true);
  const contents=await readFile(join(folder,(await readdir(folder))[0]),"utf8");
  assert.ok(!contents.includes(secret) && !contents.includes(address));
  const next=create();
  assert.equal(await next.key(),secret);
  assert.deepEqual(await next.status(),{email:address,expired:false});
  await assert.rejects(next.start());
  await next.logout();
  assert.equal(logouts,1);
  assert.equal(await login.key(),undefined);
  assert.deepEqual(await readdir(folder),[]);
});

test("DEV deletion opens only the fixed URL, with no API calls, secrets or sign-out",async t=>{
  const {connections}=await import("../src/connections.js");
  const folder=await mkdtemp(join(tmpdir(),"ad-page-"));
  t.after(()=>rm(folder,{recursive:true,force:true}));
  const file=join(folder,"google-dev-"+createHash("sha256").update(dev).digest("hex").slice(0,24)+".bin");
  const {writeFile}=await import("node:fs/promises");
  const profile={email:"test@example.org",expires:Date.now()+60000,secret:randomBytes(32).toString("base64url")};
  const storage={decryptStringAsync:async()=>({result:JSON.stringify(profile)})};
  let active=true;
  const opened=[],openGoogle=url=>opened.push(url);
  const load=(origin,open)=>connections({folder,storage,origin,openGoogle:open,focused:()=>active});
  const links=load(dev,openGoogle);
  let calls=0;
  t.mock.method(globalThis,"fetch",async()=>{++calls;throw Error("no requests expected")});
  await assert.rejects(links.manage("googleDeleteAccount"));
  await writeFile(file,"mock");
  await assert.rejects(load("https://alwaysduo-server-prod.example.org",openGoogle).manage("googleDeleteAccount"));
  await assert.rejects(load(dev,undefined).manage("googleDeleteAccount"));
  await assert.rejects(links.manage("googleDeleteAccount",{url:"https://example.org/"}));
  active=false;
  await assert.rejects(links.manage("googleDeleteAccount"));
  active=true;
  const expires=profile.expires;
  profile.expires=0;
  await assert.rejects(links.manage("googleDeleteAccount"));
  profile.expires=expires;
  assert.deepEqual(opened,[]);
  assert.deepEqual(await links.manage("googleDeleteAccount"),{opened:true});
  assert.deepEqual(opened,[dev+"/account/delete"]);
  assert.deepEqual(await links.manage("googleStatus"),{email:profile.email,expired:false});
  assert.equal(calls,0);
  assert.equal(await readFile(file,"utf8"),"mock");
});

test("usage distinguishes an invalid DEV session from a transport failure, proxy or stale response",async t=>{
  const {connections}=await import("../src/connections.js");
  const folder=await mkdtemp(join(tmpdir(),"ad-session-"));
  t.after(()=>rm(folder,{recursive:true,force:true}));
  const file=join(folder,"google-dev-"+createHash("sha256").update(dev).digest("hex").slice(0,24)+".bin");
  const {writeFile}=await import("node:fs/promises");
  await writeFile(file,"mock");
  const profile={email:"test@example.org",expires:Date.now()+60000,secret:randomBytes(32).toString("base64url")};
  const storage={decryptStringAsync:async()=>({result:JSON.stringify(profile)})};
  const links=connections({folder,storage,origin:dev,openGoogle:()=>{},focused:()=>true});
  const headers={"x-frame-options":"DENY","cache-control":"no-store"};
  let reply;
  t.mock.method(globalThis,"fetch",async(url,options)=>{
    assert.equal(url,dev+"/usage");
    assert.equal(options.redirect,"error");
    return reply();
  });
  for(const response of [new Response(null,{status:503,headers}),new Response(null,{status:429,headers}),
      new Response("Access blocked",{status:403,headers}),new Response(null,{status:403})]){
    reply=()=>response;
    assert.equal(await links.manage("usage"),null);
    assert.equal((await links.manage("googleStatus")).expired,false);
  }
  reply=()=>{throw Error("offline")};
  await assert.rejects(links.manage("usage"),/offline/);
  assert.equal((await links.manage("googleStatus")).expired,false);
  reply=()=>{
    profile.secret=randomBytes(32).toString("base64url");
    return new Response(null,{status:403,headers});
  };
  assert.equal(await links.manage("usage"),null);
  assert.equal((await links.manage("googleStatus")).expired,false);
  reply=()=>new Response(null,{status:403,headers});
  assert.deepEqual(await links.manage("usage"),{expired:true});
  assert.equal((await links.manage("googleStatus")).expired,true);
  await assert.rejects(links.manage("googleDeleteAccount"));
  assert.equal(await links.manage("googleLogout"),true);
  assert.deepEqual(await links.manage("googleStatus"),{guest:true});
});

test("DEV preview inspects only new accounts and never sends the UI-only create mode",async t=>{
  const {connections}=await import("../src/connections.js");
  const folder=await mkdtemp(join(tmpdir(),"ad-preview-"));
  t.after(()=>rm(folder,{recursive:true,force:true}));
  const storage={isAsyncEncryptionAvailable:async()=>true,encryptStringAsync:async s=>Buffer.from(s),decryptStringAsync:async b=>({result:b.toString()})};
  const email="test@example.org",code="AABB11223344",live={until:Date.now()+60000},expired={until:1};
  let mode="link",registrations=[],members=[],limitMs=1800000,used=0,checks=0,completed;
  const transport={
    enroll:async()=>{},
    managePairing:async({action})=>{assert.equal(action,"inspect");checks++;return {registrations}},
    pcRequest:async({action})=>{assert.equal(action,"list");checks++;return {members,pending:live}}
  };
  t.mock.method(globalThis,"fetch",async(url,opts)=>{
    if(url===dev+"/account/google")return new Response();
    if(url===dev+"/account/preview")return Response.json({email,mode});
    if(url===dev+"/usage"){
      checks++;
      if(used===null)return new Response(null,{status:503});
      assert.equal(opts.headers["x-ad-usage-version"],"2");
      return Response.json({limitMs,remainingMs:limitMs-used,resetAt:Date.now()+60000});
    }
    assert.equal(url,dev+"/account/complete");
    completed=JSON.parse(opts.body).mode;
    return Response.json({secret:randomBytes(32).toString("base64url"),email,expires:Date.now()+60000});
  });
  const {manage}=connections({folder,origin:dev,transport,storage,openGoogle:()=>{},focused:()=>true});
  assert.deepEqual(await manage("usage"),{limitMs,remainingMs:limitMs});
  await manage("googleStart");
  const check=async expected=>assert.deepEqual(await manage("googlePreview",{code}),{email,mode:expected});
  await check("create");
  registrations=[live];
  await check("link");
  registrations=[expired];
  members=[live];
  await check("link");
  members=[expired];
  used=1;
  await check("link");
  limitMs=900000; // Rolling deployment or server rollback.
  await check("link");
  used=0;
  await check("create");
  limitMs=1800000;
  used=null;
  mode="resume";
  checks=0;
  await check("resume");
  assert.equal(checks,0);
  mode="link";
  assert.deepEqual(await manage("googlePreview",{code}),{guestCheckFailed:true});
  await assert.rejects(manage("googleComplete"),/Confirmation required/);
  assert.equal(completed,undefined);
  await manage("googleStart");
  used=0;
  await check("create");
  assert.equal(completed,undefined);
  assert.equal(await manage("googleComplete"),true);
  assert.equal(completed,"link");
});

test("production login uses the built-in PROD host and a separate session, never a DEV URL",async t=>{
  const folder=await mkdtemp(join(tmpdir(),"ad-prod-"));
  t.after(()=>rm(folder,{recursive:true,force:true}));
  const origin="https://api.sample.workers.dev";
  const secret=randomBytes(32).toString("base64url"),email="test@example.org",opened=[];
  const storage={isAsyncEncryptionAvailable:async()=>true,
    encryptStringAsync:async v=>Buffer.from(v),decryptStringAsync:async v=>({result:v.toString()})};
  const opts={folder,origin,environment:"prod",storage,open:url=>opened.push(url),hasGuestData:async()=>false,
    request:async(url,options)=>{
      assert.equal(options.redirect,"error");
      assert.equal(new URL(url).origin,origin);
      if(url===origin+"/account/google")return new Response("ok");
      if(url===origin+"/account/preview")return Response.json({mode:"link",email});
      assert.equal(url,origin+"/account/complete");
      return Response.json({email,secret,expires:Date.now()+60000});
    }};
  for(const host of [dev,origin+"/x",origin+".example.org",origin.replace("sample","alwaysduo-server")])
    assert.equal(googleLogin({...opts,origin:host}),null);
  assert.equal(googleLogin({...opts,environment:"dev"}),null);
  const login=googleLogin(opts);
  await login.start();
  assert.ok(opened[0].startsWith(origin+"/account/google#"));
  assert.equal((await login.preview("guest","AABB11223344")).mode,"create");
  await login.complete("guest");
  assert.equal(await googleLogin(opts).key(),secret);
  assert.deepEqual(await googleLogin({...opts,origin:dev,environment:"dev"}).status(),{guest:true});
  await assert.rejects(login.openDeletion());
  assert.equal(opened.length,1);
});

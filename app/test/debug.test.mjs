import {test} from "node:test";
import assert from "node:assert/strict";
import {randomBytes,createHash} from "node:crypto";
import {mkdtemp,writeFile,rm} from "node:fs/promises";
import {join} from "node:path";
import {tmpdir} from "node:os";
import {connections} from "../src/connections.js";
import {resetDevGuest} from "../src/debug.js";

const dev="https://alwaysduo-server-dev.alwaysduo-server.workers.dev";
const random=()=>randomBytes(32).toString("base64url");
async function fixture(t){
  const folder=await mkdtemp(join(tmpdir(),"alwaysduo-debug-"));
  t.after(()=>rm(folder,{recursive:true,force:true}));
  const proof=random(),key=random();
  const suffix=createHash("sha256").update(dev).digest("hex").slice(0,24);
  const save=name=>writeFile(join(folder,name+"-"+suffix+".bin"),"fake");
  const enable=()=>writeFile(join(folder,"dev-debug.key"),proof,{mode:0o600});
  let confirmed=false,active=true;
  const calls=[];
  const storage={isAsyncEncryptionAvailable:async()=>true,decryptStringAsync:async()=>({result:key})};
  const {manage}=connections({folder,origin:dev,openGoogle:()=>{},focused:()=>active,
    confirmDebug:async()=>confirmed,storage,transport:{enroll:async()=>{}}});
  t.mock.method(globalThis,"fetch",async(url,opts)=>{
    calls.push({url,opts});
    return Response.json({reset:url.endsWith("/usage/reset")?"usage":"guest"});
  });
  return {folder,proof,key,manage,save,enable,calls,confirm:()=>{confirmed=true},blur:()=>{active=false}};
}

test("only confirmed DEV operations use both credentials and the fixed guest path",async t=>{
  const f=await fixture(t);
  assert.deepEqual(await f.manage("debugGuest","ja"),{error:"debugKey"});
  await f.enable();
  assert.deepEqual(await f.manage("debugGuest","ja"),{cancelled:true});
  f.confirm();
  assert.deepEqual(await f.manage("debugGuest","ja"),{empty:true});
  await f.save("device");
  assert.deepEqual(await f.manage("debugGuest",{room:"other"}),{error:"debugGuestOnly"});
  assert.equal(f.calls.length,0);
  for(const [action,path,confirm] of [["debugUsage","/usage/reset","RESET_USAGE"],["debugGuest","/reset","RESET_GUEST"]]){
    assert.deepEqual(await f.manage(action,"ja"),{ok:true});
    const {url,opts}=f.calls.pop();
    assert.equal(url,dev+"/debug/guest"+path);
    assert.equal(opts.method,"POST");
    assert.equal(opts.redirect,"error");
    assert.equal(opts.headers.authorization,"Bearer "+f.key);
    assert.equal(opts.headers["x-alwaysduo-debug-key"],f.proof);
    assert.deepEqual(JSON.parse(opts.body),{confirm});
  }
  f.blur();
  await assert.rejects(f.manage("debugGuest","ja"));
  await assert.rejects(resetDevGuest({origin:"https://alwaysduo-server-prod.example.org",action:"debugUsage"}));
  assert.equal(f.calls.length,0);
});

test("Google sessions and publisher PCs cannot invoke guest resets",async t=>{
  const f=await fixture(t);
  await f.enable();
  f.confirm();
  const folder=f.folder,storage={decryptStringAsync:async()=>({result:JSON.stringify({
    secret:random(),expires:Date.now()+60000,email:"test@example.org"})})};
  await f.save("google-dev");
  const {manage}=connections({folder,storage,origin:dev,focused:()=>true,openGoogle:()=>{},confirmDebug:()=>true});
  assert.deepEqual(await manage("debugGuest","en"),{error:"debugGuestOnly"});
  await f.save("publisher");
  await assert.rejects(f.manage("debugUsage","ja"),/Owner required/);
  assert.equal(f.calls.length,0);
});

test("onboarding is local, and only confirmed resets refresh the UI",async t=>{
  const {debugMenu}=await import("../src/debug-window.js");
  const ids="debugMenu debugScreen debugGuide screenGuide buildLabel debugGuest debugUsage debugWelcome closeDebug guestOptions accountButton debugIntro debugStatus language";
  const ui=Object.fromEntries(ids.split(" ").map(k=>[k,{addEventListener(){},setAttribute(){},
    showModal(){this.open=true},close(){this.open=false}}]));
  globalThis.document={body:{dataset:{phase:"pick"}},documentElement:{lang:"ja"},querySelector:()=>null};
  globalThis.window={addEventListener(){},alert(){}};
  t.after(()=>{delete globalThis.document;delete globalThis.window});
  const actions=[],updates=[];
  let result={cancelled:true},screen="granted";
  debugMenu(ui,{connection:async a=>{if(a==="screenAccess" || a==="guideStatus")return screen;actions.push(a);return result}},a=>updates.push(a));
  ui.buildLabel.onclick();
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(ui.debugScreen.hidden,false);
  assert.match(ui.debugScreen.textContent,/Allowed/);
  assert.equal(ui.debugGuide.hidden,false);
  let opened=0;
  ui.screenGuide.onclick=()=>opened++;
  ui.debugGuide.onclick();
  assert.equal(opened,1);
  assert.equal(ui.debugMenu.open,false);
  ui.buildLabel.onclick();
  screen=null;
  ui.debugWelcome.onclick();
  assert.deepEqual(actions,[]);
  assert.deepEqual(updates,["debugWelcome"]);
  ui.guestOptions.hidden=true;
  ui.buildLabel.onclick();
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(ui.debugScreen.hidden,true);
  assert.equal(ui.debugGuide.hidden,true);
  assert.ok(ui.debugUsage.disabled && ui.debugGuest.disabled);
  await ui.debugGuest.onclick();
  assert.deepEqual(actions,[]);
  ui.guestOptions.hidden=false;
  ui.buildLabel.onclick();
  await ui.debugGuest.onclick();
  assert.ok(ui.debugMenu.open);
  assert.deepEqual(updates,["debugWelcome"]);
  result={ok:true};
  await ui.debugUsage.onclick();
  assert.ok(!ui.debugMenu.open);
  ui.buildLabel.onclick();
  await ui.debugGuest.onclick();
  assert.deepEqual(updates,["debugWelcome","debugUsage","debugGuest"]);
});

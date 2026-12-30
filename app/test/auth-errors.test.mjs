import test from "node:test";
import assert from "node:assert/strict";
import {mkdtemp,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {authCodes,authFailure,AuthError} from "../src/auth-errors.js";
import {strings} from "../src/i18n.js";
import {googleLogin} from "../src/google-login.js";
import {connections} from "../src/connections.js";

const origin="https://alwaysduo-server-dev.alwaysduo-server.workers.dev";
const rejected=status=>Response.json({error:"login_failed"},{status});
const storage={isAsyncEncryptionAvailable:async()=>true,encryptStringAsync:async s=>Buffer.from(s)};
async function temporary(t){
  const folder=await mkdtemp(join(tmpdir(),"ad-auth-"));
  t.after(()=>rm(folder,{recursive:true,force:true}));
  return folder;
}
test("each cause has a unique localized support code, only safe categories cross IPC",()=>{
  assert.equal(new Set(Object.values(authCodes)).size,Object.keys(authCodes).length);
  for(const [key,code] of Object.entries(authCodes)){
    assert.match(code,/^[1-9]\d{3}$/);
    for(const locale of [strings.ja,strings.en]){
      assert.ok(locale[key] && !locale[key].includes(code));
      assert.ok(locale.errorCode(code).endsWith(" "+code));
      assert.doesNotMatch(locale[key],/undefined/);
    }
  }
  for(const e of [Error("private data"),new AuthError("private data")])
    assert.deepEqual(authFailure("googlePreview",e),{authError:"googleFailed"});
  for(const action of ["googleStatus","googleDeleteAccount","inspect","usage"])
    assert.equal(authFailure(action,new AuthError("loginStorage")),null);
});
test("only a rejected login proof marks a code invalid, rate limits and network errors are distinct",async t=>{
  const folder=await temporary(t);
  let reply;
  const login=googleLogin({folder,origin,storage,open:async()=>{},
    request:async url=>url.endsWith("/google")?new Response():reply()});
  await login.start();
  for(const [response,authError] of [
    [()=>rejected(403),"wrongCode"],[()=>new Response("blocked",{status:403}),"loginService"],
    [()=>rejected(429),"loginLimited"],[()=>rejected(503),"loginService"],
    [()=>{throw new TypeError("network failure")},"loginNetwork"],
    [()=>{throw new DOMException("private data","TimeoutError")},"loginSlow"],
    [()=>Response.json({email:"invalid"}),"loginService"]
  ]){
    reply=response;
    assert.deepEqual(await login.preview("guest","0123456789AB").catch(e=>authFailure("googlePreview",e)),{authError});
  }
  const now=Date.now();
  t.mock.method(Date,"now",()=>now+600001);
  await assert.rejects(login.preview("guest","0123456789AB"),{key:"loginTimeout"});
  login.cancel();
  await assert.rejects(login.preview("guest","0123456789AB"),{key:"loginRestart"});
});
test("rejected completion requires a new login, a storage failure revokes the issued session",async t=>{
  const folder=await temporary(t);
  const email="example@example.org";
  let revoked=0;
  for(const [status,key] of [[403,"loginRestart"],[409,"loginChanged"],[200,"loginStorage"]]){
    const login=googleLogin({folder,origin,open:async()=>{},
      storage:{...storage,encryptStringAsync:async()=>{throw Error("sensitive")}},
      request:async url=>{
        if(url.endsWith("/google"))return new Response();
        if(url.endsWith("/preview"))return Response.json({mode:"resume",email});
        if(url.endsWith("/logout")){revoked++;return Response.json({ok:true})}
        return status===200?Response.json({email,secret:"X".repeat(43),expires:Date.now()+30000}):rejected(status);
      }});
    await login.start();
    await login.preview("guest","0123456789AB");
    await assert.rejects(login.complete("guest"),{key});
    assert.deepEqual(await login.status(),{guest:true});
    await assert.rejects(login.complete("guest"),{key:"loginRestart"});
  }
  assert.equal(revoked,1);
});
test("browser and enrollment failures do not look like rejected codes",async t=>{
  const folder=await temporary(t);
  t.mock.method(globalThis,"fetch",async()=>new Response());
  const {manage}=connections({folder,origin,focused:()=>true,storage,openGoogle:()=>{throw Error("private")},
    transport:{enroll:async()=>{throw Object.assign(Error(),{code:"registration_limited"})}}});
  await assert.rejects(manage("googleStart"),{key:"loginBrowser"});
  await assert.rejects(manage("googlePreview",{code:"0123456789AB"}),{key:"loginEnrollment"});
});

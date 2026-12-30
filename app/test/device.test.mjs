import {test} from "node:test";
import assert from "node:assert/strict";
import {mkdtemp,rm,readdir,readFile} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {anonymousDevice} from "../src/device.js";

test("device is opt-in, encrypted, stable across restarts and isolated by relay origin",async t=>{
  const folder=await mkdtemp(join(tmpdir(),"ad-device-"));
  t.after(()=>rm(folder,{recursive:true,force:true}));
  const mockedVault=new Map(), enrollments=[];
  const storage={
    isAsyncEncryptionAvailable:async()=>true,
    async encryptStringAsync(plain){const handle=crypto.randomUUID();mockedVault.set(handle,plain);return Buffer.from(handle)},
    async decryptStringAsync(bytes){return {result:mockedVault.get(bytes.toString())}}
  };
  const device=origin=>anonymousDevice(folder,origin,storage,async data=>enrollments.push(data));
  const a=device("https://first.test");
  assert.equal(await a(),null);
  assert.equal(enrollments.length,0);
  const [x,y]=await Promise.all([a(true),a(true)]);
  assert.equal(x,y);
  assert.equal(enrollments.length,1);
  const [file]=await readdir(folder);
  assert.ok(!(await readFile(join(folder,file))).includes(x));
  assert.equal(await device("https://first.test")(),x);
  assert.notEqual(await device("https://second.test")(true),x);
  mockedVault.clear();
  await assert.rejects(device("https://first.test")(true),/Invalid device/);
  assert.equal(mockedVault.size,0);
});

test("unavailable OS protection cannot fall back to a plaintext key",async t=>{
  const folder=await mkdtemp(join(tmpdir(),"ad-device-"));
  t.after(()=>rm(folder,{recursive:true,force:true}));
  const device=anonymousDevice(folder,"https://example.test",{isAsyncEncryptionAvailable:async()=>false},assert.fail);
  await assert.rejects(device(true),/unavailable/);
  assert.deepEqual(await readdir(folder),[]);
});

test("linked key stays encrypted, separate from the owner, never auto-replaced or returned to the UI",async t=>{
  const {linkedDevice}=await import("../src/device.js");
  const folder=await mkdtemp(join(tmpdir(),"ad-linked-"));
  t.after(()=>rm(folder,{recursive:true,force:true}));
  const vault=new Map();
  const storage={
    isAsyncEncryptionAvailable:async()=>true,
    async encryptStringAsync(secret){const id=crypto.randomUUID();vault.set(id,secret);return Buffer.from(id)},
    async decryptStringAsync(bytes){return {result:vault.get(bytes.toString())}}
  };
  const origin="https://fixture.test",own=anonymousDevice(folder,origin,storage,async()=>{});
  const owner=await own(true);
  const boot=()=>linkedDevice(folder,origin,storage,async({key,action})=>{
    assert.notEqual(owner,key);
    return action==="claim"?{proof:"A1234567",until:Date.now()+300000}:{member:{name:"Freya"},saved:null};
  });
  await boot().claim({name:"Freya",code:"001122334455"});
  const secret=await boot().key();
  assert.notEqual(secret,owner);
  assert.ok(!JSON.stringify(await boot().inspect()).includes(secret));
  for(const file of await readdir(folder))assert.ok(!(await readFile(join(folder,file))).includes(secret));
  await assert.rejects(boot().claim({name:"Other",code:"111122223333"}));
  assert.equal(await boot().key(),secret);
  vault.clear();
  await assert.rejects(boot().inspect(),/Invalid credential/);
  await boot().clear();
  storage.isAsyncEncryptionAvailable=async()=>false;
  await assert.rejects(boot().claim({}),/unavailable/);
  assert.equal((await readdir(folder)).length,1);
});

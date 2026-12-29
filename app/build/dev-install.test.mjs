import {test} from "node:test";
import assert from "node:assert/strict";
import {existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, symlinkSync, writeFileSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {devDestination,installDev} from "./dev-install.mjs";

test("only native DEV packages install to a fixed location",()=>{
  assert.equal(devDestination("dev","darwin","darwin"),"/Applications/AlwaysDuo DEV.app");
  assert.equal(devDestination("dev","win32","win32","C:\\Users\\A B\\AppData\\Local"),
    "C:\\Users\\A B\\AppData\\Local\\Programs\\AlwaysDuo DEV");
  assert.throws(()=>devDestination("dev","win32","win32",""),/LOCALAPPDATA/);
  for(const os of ["darwin","win32"]){
    assert.equal(devDestination("prod",os,os),null);
    assert.equal(devDestination("dev",os,"linux"),null);
  }
  assert.equal(devDestination("dev","win32","darwin"),null);
  assert.equal(devDestination("dev","darwin","win32"),null);
});

function fixture(t){
  const dir=mkdtempSync(join(tmpdir(),"dev-update-"));
  t.after(()=>rmSync(dir,{force:true,recursive:true}));
  const src=join(dir,"package"), dest=join(dir,"Programs","AlwaysDuo DEV");
  function make(root,value,environment="dev"){
    const app=join(root,"resources","app");
    mkdirSync(join(app,"app","src"),{recursive:true});
    writeFileSync(join(root,"AlwaysDuo DEV.exe"),value);
    writeFileSync(join(app,"package.json"),JSON.stringify({name:"alwaysduo-dev",productName:"AlwaysDuo DEV"}));
    writeFileSync(join(app,"app","src","main.js"),value);
    writeFileSync(join(app,"app","src","relay-config.js"),
      'export const {origin, environment} = '+JSON.stringify({environment,origin:"https://dev.example.org"})+';\n');
  }
  make(src,"new");
  const install=options=>installDev(src,dest,false,{isRunning:()=>false,...options});
  return {src,dest,make,install,version:()=>readFileSync(join(dest,"AlwaysDuo DEV.exe"),"utf8")};
}

test("install then replace the entire Windows tree without leaving old files",async t=>{
  const {src,dest,make,install,version}=fixture(t);
  await install();
  assert.equal(version(),"new");
  writeFileSync(join(dest,"stale.dll"),"old");
  make(src,"newer");
  await install();
  assert.equal(version(),"newer");
  assert.equal(existsSync(join(dest,"stale.dll")),false);
});
test("a running DEV app is never killed or replaced",async t=>{
  const {dest,make,install,version}=fixture(t);
  make(dest,"old");
  await assert.rejects(install({isRunning:()=>true,waitMs:0}),/still running/);
  assert.equal(version(),"old");
  let running=true;
  await install({isRunning:()=>{const was=running;running=false;return was}});
  assert.equal(version(),"new");
});
test("a failed swap restores the old package and permits retry",async t=>{
  const {dest,make,install,version}=fixture(t);
  make(dest,"old");
  let steps=0;
  await assert.rejects(install({move:(a,b)=>{
    if(++steps===2)throw Error("locked file");
    renameSync(a,b);
  }}),/locked file/);
  assert.equal(version(),"old");
  await install();
  assert.equal(version(),"new");
});
test("reject production contents on either side and unrecognized destinations",async t=>{
  const {src,dest,make,install,version}=fixture(t);
  make(dest,"old","prod");
  await assert.rejects(install(),/Not an AlwaysDuo DEV/);
  assert.equal(version(),"old");
  make(dest,"old");
  make(src,"new","prod");
  await assert.rejects(install(),/Not an AlwaysDuo DEV/);
  assert.equal(version(),"old");
  make(src,"new");
  rmSync(join(dest,"resources","app","package.json"));
  await assert.rejects(install(),/ENOENT/);
  assert.equal(version(),"old");
});
test("do not overwrite a symlink or a directory junction",async t=>{
  const {src,dest,install}=fixture(t);
  mkdirSync(join(dest,".."),{recursive:true});
  symlinkSync(src,dest,process.platform==="win32"?"junction":"dir");
  await assert.rejects(install(),/linked destination/);
});

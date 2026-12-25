import {test} from "node:test";
import assert from "node:assert/strict";
import {join} from "node:path";
import {tmpdir} from "node:os";
import {spawnSync} from "node:child_process";
import {fileURLToPath} from "node:url";
import {cpSync,existsSync,mkdirSync,mkdtempSync,readFileSync,readdirSync,realpathSync,rmSync,symlinkSync,writeFileSync} from "node:fs";
import {registration,source,name} from "../../skill/registration.mjs";

function fixture(t) {
  const home=mkdtempSync(join(tmpdir(),"al 連携-"));
  t.after(()=>rmSync(home,{recursive:true,force:true,maxRetries:3}));
  const root=join(home,"Game 100%");
  const folder=join(root,"resources","app","skill",name);
  cpSync(source,folder,{recursive:true});
  const exe=join(root,"AsoboLink.exe");
  const wrapper=join(folder,"scripts","asobolink.cmd");
  const api=registration({home,folder,exe});
  return {api,home,folder,exe,wrapper};
}

test("first-run setup is opt-in, repeatable and removal preserves the application", t=>{
  const {api,folder,wrapper}=fixture(t);
  assert.equal(api.inspect(),"missing");
  assert.equal(existsSync(api.dest),false);
  assert.equal(api.install(),"ready");
  assert.equal(api.install(),"ready");
  assert.equal(realpathSync(api.dest),realpathSync(folder));
  assert.match(readFileSync(wrapper,"utf8"),/Game 100%%/);
  assert.doesNotMatch(readFileSync(join(api.dest,"SKILL.md"),"utf8"),/subscribe/);
  assert.equal(api.remove(),"missing");
  assert.equal(existsSync(join(folder,"SKILL.md")),true);
});

test("repair detects a missing or outdated Windows launcher without replacing unrelated files",t=>{
  const {api,wrapper}=fixture(t);
  api.install();
  rmSync(wrapper);
  assert.equal(api.inspect(),"repair");
  api.install("repair");
  writeFileSync(wrapper,"old location");
  assert.equal(api.inspect(),"repair");
  api.install("repair");
  assert.equal(api.inspect(),"ready");
});

test("an explicit switch between portable builds keeps the previous files intact",t=>{
  const {api,home,folder,exe}=fixture(t);
  const previous=join(home,"old","resources","app","skill",name);
  cpSync(folder,previous,{recursive:true});
  registration({home,folder:previous,exe}).install();
  assert.equal(api.inspect(),"previous");
  assert.throws(()=>api.install());
  assert.throws(()=>api.remove());
  assert.equal(api.install("previous"),"ready");
  assert.equal(existsSync(join(previous,"SKILL.md")),true);
});

test("conflicting folders and unrelated links cannot be replaced or removed",t=>{
  const {api,home}=fixture(t);
  mkdirSync(api.dest,{recursive:true});
  assert.equal(api.inspect(),"conflict");
  assert.throws(()=>api.install("previous"));
  assert.throws(()=>api.remove());
  rmSync(api.dest,{recursive:true});
  const other=join(home,"other");
  mkdirSync(other);
  symlinkSync(other,api.dest,process.platform==="win32"?"junction":"dir");
  assert.equal(api.inspect(),"conflict");
  assert.throws(()=>api.install("previous"));
  assert.throws(()=>api.remove());
  assert.equal(realpathSync(api.dest),realpathSync(other));
});

test("the command line installer registers once and protects an unrelated folder",t=>{
  const home=mkdtempSync(join(tmpdir(),"al-reg-"));
  t.after(()=>rmSync(home,{recursive:true,force:true,maxRetries:3}));
  const script=fileURLToPath(new URL("../../skill/register.mjs",import.meta.url));
  const register=()=>spawnSync(process.execPath,[script],{env:{...process.env,HOME:home,USERPROFILE:home},encoding:"utf8"}).status;
  const dest=join(home,".agents","skills",name);
  assert.equal(register(),0);
  assert.equal(register(),0);
  assert.equal(realpathSync(dest),realpathSync(source));
  rmSync(dest);
  mkdirSync(dest);
  assert.equal(register(),1);
  assert.deepEqual(readdirSync(dest),[]);
});

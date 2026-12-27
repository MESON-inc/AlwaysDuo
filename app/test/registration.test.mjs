import {test} from "node:test";
import assert from "node:assert/strict";
import {dirname,join} from "node:path";
import {tmpdir} from "node:os";
import {spawnSync} from "node:child_process";
import {existsSync,mkdirSync,mkdtempSync,readFileSync,readdirSync,realpathSync,rmSync,symlinkSync,unlinkSync,writeFileSync} from "node:fs";
import {registration,source,name} from "../../skill/registration.mjs";
import {copyFolder,removeFolder} from "./files.mjs";

function fixture(t) {
  const home=mkdtempSync(join(tmpdir(),"al 連携-"));
  t.after(()=>removeFolder(home));
  const root=join(home,"Game 100%");
  const folder=join(root,"resources","app","skill",name);
  copyFolder(source,folder);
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
  copyFolder(folder,previous);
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
  removeFolder(api.dest);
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
  t.after(()=>removeFolder(home));
  // Register a copy, so that no test holds a link to the installed skill.
  const skill=join(home,"skill");
  copyFolder(dirname(source),skill);
  const script=join(skill,"register.mjs");
  const register=()=>spawnSync(process.execPath,[script],{env:{...process.env,HOME:home,USERPROFILE:home},encoding:"utf8"}).status;
  const dest=join(home,".agents","skills",name);
  assert.equal(register(),0);
  assert.equal(register(),0);
  assert.equal(realpathSync(dest),realpathSync(join(skill,name)));
  unlinkSync(dest);
  mkdirSync(dest);
  assert.equal(register(),1);
  assert.deepEqual(readdirSync(dest),[]);
});

test("removing a test folder never deletes files behind a link",t=>{
  const root=mkdtempSync(join(tmpdir(),"al 掃除-"));
  t.after(()=>removeFolder(root));
  const installed=join(root,"installed"),home=join(root,"home");
  mkdirSync(join(installed,"scripts"),{recursive:true});
  writeFileSync(join(installed,"scripts","keep.mjs"),"keep");
  mkdirSync(join(home,"skills"),{recursive:true});
  const link=join(home,"skills",name);
  const create=()=>symlinkSync(installed,link,process.platform==="win32"?"junction":"dir");
  create();
  removeFolder(link);
  assert.equal(existsSync(link),false);
  create();
  removeFolder(home);
  assert.equal(existsSync(home),false);
  assert.equal(readFileSync(join(installed,"scripts","keep.mjs"),"utf8"),"keep");
});

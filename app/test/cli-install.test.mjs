import {test} from "node:test";
import assert from "node:assert/strict";
import {execFileSync} from "node:child_process";
import {join,dirname} from "node:path";
import {tmpdir} from "node:os";
import {mkdtempSync,existsSync,readFileSync,writeFileSync,rmSync,appendFileSync,cpSync,
  chmodSync,symlinkSync,mkdirSync} from "node:fs";
import {removeFolder} from "./files.mjs";
import {cliInstaller} from "../src/cli-install.js";
import {windowsPath} from "../src/cli-path.js";
import {registration,source} from "../../skill/registration.mjs";

function fixture(t){
  const home=mkdtempSync(join(tmpdir(),"gb CLI 起動's 100%!-"));
  t.after(()=>removeFolder(home));
  const folder=join(home,"old","companion","alwaysduo-play-together");
  cpSync(source,folder,{recursive:true,filter:()=>true});
  const options={home,folder,platform:"darwin",shell:"/bin/zsh",search:""};
  const env={PATH:"/usr/bin:/bin",HOME:home,ZDOTDIR:home,ALWAYSDUO_SESSIONS:join(home,"empty")};
  return {options,home,profile:join(home,".zshrc"),env,...cliInstaller(options)};
}
const mac={skip:process.platform!=="darwin"};
test("macOS: install, use from any directory, repair, update, remove, preserve skill and shell edits",mac,async t=>{
  const {options,home,profile,env,file,request}=fixture(t);
  const fileText="export SAMPLE='one'"; // no trailing newline
  writeFileSync(profile,fileText);
  assert.equal((await request()).state,"missing");
  assert.ok(!existsSync(file));
  assert.equal((await request("install","missing")).state,"ready");
  const run=cmd=>execFileSync("/bin/zsh",["-ic",cmd],{env,cwd:tmpdir(),encoding:"utf8"});
  assert.match(run("alwaysduo --help"),/AlwaysDuo CLI/);
  assert.equal(JSON.parse(run("alwaysduo discover")).status,"offline");
  assert.equal(run('source ~/.zshrc; print -rn -- "$PATH"').split(dirname(file)).length,2);
  chmodSync(file,0o600);
  assert.equal((await request()).state,"repair");
  assert.equal((await request("install","repair")).state,"ready");
  const skill=registration({home,folder:options.folder,exe:null});
  skill.install();
  appendFileSync(profile,"# added later\n");
  const folder=join(home,"new CLI");
  cpSync(options.folder,folder,{recursive:true,filter:()=>true});
  const updated=cliInstaller({...options,folder});
  assert.equal((await updated.request()).state,"previous");
  assert.equal((await updated.request("install","missing")).state,"conflict");
  assert.equal((await updated.request("install","previous")).state,"ready");
  assert.match(readFileSync(file,"utf8"),/new CLI/);
  assert.equal((await updated.request("remove","ready")).state,"missing");
  assert.equal(readFileSync(profile,"utf8"),fileText+"\n# added later\n");
  assert.ok(!existsSync(file));
  assert.equal(skill.inspect(),"ready");
});
test("bash login and absent profiles are reversible",mac,async t=>{
  const {options,env,home}=fixture(t);
  const {request}=cliInstaller({...options,shell:"/bin/bash"});
  const profile=join(home,".bash_profile");
  assert.equal((await request("install","missing")).state,"ready");
  assert.match(execFileSync("/bin/bash",["--noprofile","-c","source ~/.bash_profile; alwaysduo --help"],{env,encoding:"utf8"}),/AlwaysDuo CLI/);
  await request("remove","ready");
  assert.ok(!existsSync(profile));
});
test("never follow profile symlinks or replace other commands, edited launchers or modified blocks",mac,async t=>{
  const {options,profile,home,file,request}=fixture(t);
  const other=join(home,"alwaysduo");
  writeFileSync(other,"untouched");
  symlinkSync(other,profile);
  assert.equal((await request("install","missing")).state,"conflict");
  assert.equal(readFileSync(other,"utf8"),"untouched");
  rmSync(profile);
  assert.equal((await cliInstaller({...options,search:home}).request()).state,"collision");
  assert.equal((await request("install","missing")).state,"ready");
  const block=readFileSync(profile,"utf8");
  writeFileSync(profile,block.replace("esac","esac # edited"));
  assert.equal((await request("remove","ready")).state,"conflict");
  writeFileSync(profile,block);
  appendFileSync(file,"# other\n");
  assert.equal((await request("remove","ready")).state,"conflict");
  assert.ok(existsSync(file));
  assert.equal(readFileSync(profile,"utf8"),block);
});
function memoryRegistry(value,kind="ExpandString"){
  return async edit=>{
    const snapshot=kind+":"+Buffer.from(value).toString("base64");
    if(!edit)return snapshot;
    assert.equal(edit.before,snapshot);
    value=edit.after;
    if(edit.remove)kind="Missing";
    else if(kind==="Missing")kind="ExpandString";
  };
}
test("Windows user PATH preserves unexpanded variables, kind, other edits and preexisting entries",async()=>{
  const dir="C:\\Users\\test user\\.alwaysduo\\cli-bin";
  for(const kind of ["String","ExpandString","Missing"]){
    const registry=memoryRegistry(kind==="Missing"?"":"%FOO%;D:\\日本語;;",kind);
    const before=await registry();
    const path=await windowsPath(dir,registry);
    await path.apply(true);
    const next=await windowsPath(dir,registry);
    assert.equal(next.present,true);
    await next.apply(false,path.created);
    assert.equal(await registry(),before);
  }
  const registry=memoryRegistry("one;"+dir.toUpperCase()+"\\;two");
  assert.ok((await windowsPath(dir,registry)).present);
  const old=await windowsPath(dir,registry);
  await registry({before:await registry(),after:"new-edit"});
  await assert.rejects(old.apply(false,false));
});
test("Windows launcher escapes percent, tracks ownership and rolls back on registry failure",async t=>{
  const {options,home}=fixture(t);
  const registry=memoryRegistry("%APPDATA%;C:\\Tools");
  const win={...options,platform:"win32",registry};
  // The app path may include '%' even if the user's PATH folder cannot.
  win.home=join(tmpdir(),"ad-win-"+Date.now());
  mkdirSync(win.home);
  t.after(()=>rmSync(win.home,{recursive:true,force:true}));
  const {file,request}=cliInstaller(win);
  const before=await registry();
  const failed=cliInstaller({...win,registry:async edit=>{if(edit)throw Error("denied");return registry()}});
  assert.equal((await failed.request("install","missing")).state,"error");
  assert.ok(!existsSync(file));
  assert.equal((await request("install","missing")).state,"ready");
  assert.match(readFileSync(file,"utf8"),/100%%!/);
  assert.match(readFileSync(file,"utf8"),/DisableDelayedExpansion/);
  assert.equal((await request("remove","ready")).state,"missing");
  assert.equal(await registry(),before);
  const pre=memoryRegistry(dirname(file));
  const existing=cliInstaller({...win,registry:pre});
  const original=await pre();
  await existing.request("install","missing");
  await existing.request("remove","ready");
  assert.equal(await pre(),original);
  assert.ok(existsSync(home));
});
test("Windows bundled command runs in isolated home without registry writes", {skip:process.platform!=="win32"},async t=>{
  const {options,home}=fixture(t);
  const user=mkdtempSync(join(tmpdir(),"ad-win-"));
  t.after(()=>rmSync(user,{recursive:true,force:true}));
  const {request,file}=cliInstaller({...options,platform:"win32",home:user,registry:memoryRegistry("")});
  assert.equal((await request("install","missing")).state,"ready");
  const env={...process.env,USERPROFILE:home,PATH:dirname(file)+";"+process.env.PATH,ALWAYSDUO_SESSIONS:join(home,"empty")};
  const run=cmd=>execFileSync(process.env.ComSpec,["/d","/c",cmd],{env,cwd:user,encoding:"utf8"});
  assert.match(run("alwaysduo --help"),/AlwaysDuo CLI/);
  assert.equal(JSON.parse(run("alwaysduo discover")).status,"offline");
  assert.equal((await request("remove","ready")).state,"missing");
});

test("Windows reads the actual user registry snapshot without writing", {skip:process.platform!=="win32"},async ()=>{
  const path=await windowsPath("C:\\AlwaysDuoCheckOnly");
  assert.equal(typeof path.present,"boolean");
});

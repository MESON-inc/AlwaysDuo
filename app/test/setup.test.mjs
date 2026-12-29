import {test} from "node:test";
import assert from "node:assert/strict";
import {setup} from "../src/setup.js";
import {registration,source,name} from "../../skill/registration.mjs";
import {copyFolder,removeFolder} from "./files.mjs";
import {mkdtempSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";

function fixture(t) {
  const home=mkdtempSync(join(tmpdir(),"ad-ui-"));
  const folder=join(home,"app",name);
  copyFolder(source,folder);
  const installer=registration({home,folder,exe:null});
  const ui={};
  for (const id of "version linkLabel connectionStatus setupHint connectionHint change installText install manage openSkill recheck skip closeConnection connection".split(" "))
    ui[id]={classList:{toggle(){}},showModal(){},close(){}};
  globalThis.document={body:{classList:{remove(){}}}};
  t.after(()=>{delete globalThis.document;removeFolder(home)});
  let deferred=false;
  const log=[];
  const bridge={
    skill:async(action,state)=>{
      log.push(action);
      if(action==="install"){installer.install(state);deferred=false}
      if(action==="skip")deferred=true;
      if(action==="remove")installer.remove();
      return {state:installer.inspect(),deferred};
    }
  };
  const run=()=>setup(ui,bridge,()=>log.push("enter"));
  return {ui,installer,log,run};
}

test("initial setup starts with a read only check, register once, skip registration next launch",async t=>{
  const {ui,installer,log,run}=fixture(t);
  await run();
  assert.deepEqual(log,["check"]);
  await ui.openSkill.onclick();
  await ui.change.onclick();
  assert.equal(installer.inspect(),"ready");
  assert.equal(ui.linkLabel.textContent,"Connect AI");
  await run();
  assert.deepEqual(log,["check","check","install","check","enter"]);
  await ui.openSkill.onclick();
  await ui.change.onclick();
  assert.equal(installer.inspect(),"ready");
  await ui.change.onclick();
  assert.equal(installer.inspect(),"missing");
});

test("deferring does not install anything and setup stays available from the header",async t=>{
  const {ui,installer,log,run}=fixture(t);
  await run();
  await ui.skip.onclick();
  await run();
  assert.deepEqual(log,["check","skip","enter","check","enter"]);
  assert.equal(installer.inspect(),"missing");
  await ui.openSkill.onclick();
  await ui.change.onclick();
  assert.equal(installer.inspect(),"ready");
});

import {test} from "node:test";
import assert from "node:assert/strict";
import {mkdtempSync,readFileSync,writeFileSync} from "node:fs";
import {removeFolder} from "./files.mjs";
import {tmpdir} from "node:os";
import {join,basename} from "node:path";
import {consent} from "../src/consent.js";
import {documents,legalAccess,revision} from "../src/legal.js";

test("consent is versioned, isolated and fails closed on invalid or unwritable storage",t=>{
  const dir=mkdtempSync(join(tmpdir(),"alwaysduo-legal-"));
  t.after(()=>removeFolder(dir));
  const load=(channel="prod")=>legalAccess("",dir,channel);
  assert.equal(load().accepted(),false);
  assert.equal(load().accept("old"),false);
  assert.equal(load().accept(revision),true);
  assert.equal(load().accepted(),true);
  assert.equal(load("dev").accepted(),false);
  const file=join(dir,"consent-prod.json");
  for(const input of ["broken",JSON.stringify({revision:"2026-12-29",acceptedAt:123}),JSON.stringify({revision})]){
    writeFileSync(file,input);
    assert.equal(load().accepted(),false);
  }
  const blocked=legalAccess("",file,"prod");
  assert.equal(blocked.accept(revision),false);
  assert.equal(blocked.accepted(),false);
});

test("only the four bundled documents can be opened before consent",async()=>{
  const opened=[];
  const legal=legalAccess(join(import.meta.dirname,"../src"),tmpdir(),"test",async path=>{
    const html=readFileSync(path,"utf8");
    assert.match(html,/<h1>/);
    for(const [,target] of html.matchAll(/href="(alwaysduo-[^"]+)"/g))
      assert.ok(documents.includes(target),target);
    assert.doesNotMatch(html,/<script|<iframe|<form/i);
    opened.push(basename(path));
    return "";
  });
  for(const key of ["terms","privacy"])for(const lang of ["ja","en"])
    assert.equal(await legal.open(key,lang),true);
  for(const key of ["../terms","https://example.org","constructor",["terms"],null])
    assert.equal(await legal.open(key,"ja"),false);
  assert.equal(await legal.open("terms","../en"),false);
  assert.deepEqual(opened,documents);
});

test("explicit opt-in gates setup, document clicks and failed saves do not grant access",async t=>{
  const error={},button={dataset:{document:"terms"},closest:()=>({querySelector:()=>error})};
  globalThis.document={querySelectorAll:()=>[button],documentElement:{lang:"ja"}};
  t.after(()=>{delete globalThis.document});
  const ui={legalPage:{hidden:true},welcomePage:{hidden:true},agree:{checked:true},agreeNext:{},agreeError:{}};
  let saved=0;
  const gate=consent(ui,{
    legalStatus:async()=>({revision,accepted:false}),
    legalOpen:async(doc,lang)=>doc==="terms" && lang==="ja",
    legalAccept:async version=>version===revision && ++saved===2
  });
  await Promise.resolve();
  assert.equal(ui.agree.checked,false);
  assert.equal(ui.agreeNext.disabled,true);
  await button.onclick();
  assert.equal(error.hidden,true);
  await ui.agreeNext.onclick();
  assert.equal(saved,0);
  ui.agree.checked=true;ui.agree.onchange();
  await ui.agreeNext.onclick();
  assert.equal(ui.agreeError.hidden,false);
  assert.equal(ui.welcomePage.hidden,true);
  await ui.agreeNext.onclick();
  assert.equal(await gate,true);
  assert.equal(ui.legalPage.hidden,true);
  assert.equal(ui.welcomePage.hidden,false);
});

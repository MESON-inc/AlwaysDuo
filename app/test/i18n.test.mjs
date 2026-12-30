import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {strings} from "../src/i18n.js";

const read=name=>readFileSync(new URL("../src/"+name,import.meta.url),"utf8");

test("both languages define the same texts, and every key in use exists",()=>{
  assert.deepEqual(Object.keys(strings.en).sort(),Object.keys(strings.ja).sort());
  const used=[...read("index.html").matchAll(/data-i18n(?:-\w+)?="(\w+)"/g)].map(m=>m[1]);
  for(const m of (read("renderer.js")+read("setup.js")+read("hub.js")).matchAll(/(?:notice|reset)\("(\w+)"|put\([\w.]+,\s*"(\w+)"/g))used.push(m[1]??m[2]);
  for(const state of ["missing","previous","repair","ready","conflict","incomplete","error"])used.push(state,state+"Hint");
  assert.ok(used.length>60);
  for(const state of ["missing","previous","repair","ready"])used.push(state+"Action");
  used.push("registered","configure","resumedPreview");
  for(const key of used)assert.ok(strings.en[key],key);
  for(const key of Object.keys(strings.en))assert.equal(typeof strings.en[key],typeof strings.ja[key],key);
  assert.deepEqual(Object.keys(strings.en).filter(key=>typeof strings.en[key]==="function").sort(),
    ["errorCode","guideFallback","guideRestart","lastCapture","measured","profile","retrying","secondsLeft","usageDaily","usageRemaining"]);
});

test("no visible Japanese is left outside the table",()=>{
  for(const name of ["index.html","hub.js","renderer.js","setup.js","window.js","session.js"])
    assert.doesNotMatch(read(name),/[\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Han}]/u,name);
});

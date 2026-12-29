import test from "node:test";
import assert from "node:assert/strict";
import {firstConnection} from "../src/first-connection.js";

function mount(t,{rows=[],cloud=null}={}){
  const names="firstConnection welcomePage methodChoices localChoices cloudChoices choiceHeading savedChoices providerChoices providerTitle choiceRetry choiceStatus pickCloud pickLocal pickMcp pickSkill choiceBack choiceSkip skip guestOptions install startGuest language";
  const ui=Object.fromEntries(names.split(" ").map(name=>[name,{
    addEventListener(){},focus(){},classList:{toggle(){}},replaceChildren(...items){this.items=items}
  }]));
  globalThis.document={createElement:()=>({})};
  t.after(()=>{delete globalThis.document});
  const calls=[];
  ui.skip.onclick=()=>calls.push("skip");
  const picker=firstConnection(ui,{
    available:()=>({rows,cloud}),
    catalog:async()=>{calls.push("inspect");cloud??={providers:["ChatGPT / Dots","Meta Muse"]}},
    choose:id=>calls.push(["select",id]),
    configure:(...args)=>calls.push(args)
  });
  return {ui,calls,picker};
}
test("first run stays offline until a cloud connection is requested",async t=>{
  const {ui,calls,picker}=mount(t);
  picker.start("https://dev.test");
  assert.equal(ui.methodChoices.hidden,false);
  ui.pickLocal.onclick();
  ui.pickMcp.onclick();
  ui.pickSkill.onclick();
  ui.choiceBack.onclick();
  assert.equal(ui.methodChoices.hidden,false);
  assert.deepEqual(calls,[["mcp"],["skill"]]);
  await ui.pickCloud.onclick();
  assert.equal(ui.cloudChoices.hidden,false);
  ui.providerChoices.items[1].onclick();
  assert.deepEqual(calls.slice(-2),["inspect",["cloud","Meta Muse"]]);
});
test("saved AI comes first, expired registrations are omitted, back and later remain available",t=>{
  const {ui,calls,picker}=mount(t,{rows:[
    {kind:"cli",id:"cli"},{kind:"cloud",label:"Old",id:"old",until:1},
    {kind:"cloud",label:"Meta Muse",id:"mine",until:Date.now()+60000}
  ]});
  picker.start("https://dev.test");
  assert.equal(ui.savedChoices.items.length,1);
  ui.savedChoices.items[0].onclick();
  assert.deepEqual(calls,[["select","mine"]]);
  ui.choiceBack.onclick();
  assert.equal(ui.welcomePage.hidden,false);
  picker.start("");
  assert.equal(ui.methodChoices.hidden,true);
  assert.equal(ui.localChoices.hidden,false);
  assert.equal(ui.savedChoices.hidden,true);
  ui.choiceSkip.onclick();
  assert.equal(calls.at(-1),"skip");
});

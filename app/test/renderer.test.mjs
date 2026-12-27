import {test} from "node:test";
import assert from "node:assert/strict";
import {setTimeout as sleep} from "node:timers/promises";
import {strings} from "../src/i18n.js";
import {cleanTitle} from "../src/settings.js";

// Fake video track, DOM and Electron boundary. No desktop capture or input.

test("title follows explicit selection, remains editable, mute retries the same stream and ended stops", async t=>{
  const calls=[], stops=[], failures=[];
  const list="language version linkLabel connectionStatus setupHint connectionHint change installText install manage recheck skip closeConnection stats last tune closeOptions defaults speed balanced quality edge interval fps context profile measured status preview empty refresh windows title cancel action notice".split(" ");
  const ui=Object.fromEntries(list.map(id=>[id,{id,setAttribute(key,value){this[key]=value},classList:{toggle(){},remove(){}},value:""}]));
  const profiles=[];
  let saved="ja";
  let rate;
  const track=new EventTarget();
  Object.assign(track,{readyState:"live",muted:false,stop(){},applyConstraints:async options=>{rate=options.frameRate.max}});
  const stream={getTracks:()=>[track],getVideoTracks:()=>[track]};
  Object.assign(ui.empty,{width:336,height:228,getContext:()=>({fillRect(){},createLinearGradient:()=>({addColorStop(){}})})});
  Object.assign(ui.preview,{readyState:4,videoWidth:800,videoHeight:500,play:async()=>{}});
  Object.assign(ui.windows,{replaceChildren(){},add(item){this.selectedOptions=[item]}});
  const globals={
    Option: class {constructor(textContent,value){Object.assign(this,{textContent,value})}},
    localStorage:{getItem:()=>saved,setItem:(_key,value)=>{saved=value}},
    document:{body:ui.status,documentElement:{},querySelectorAll:selector=>selector==="[id]"?Object.values(ui):[],
      createElement:()=>({getContext:()=>({drawImage(){}})})},
    window:{share:{
      skill:async()=>({state:"ready"}),settings:async()=>null,configure:async p=>profiles.push(p),
      list:async()=>[{id:"window:7",name:"  Orbit Catch  "}],
      select:async id=>calls.push(id),start:async name=>{calls.push(name);return "abc"},
      stop:async code=>stops.push(code),poll:async()=>({}),failure:async(_,code)=>failures.push(code),
      submit:async()=>{calls.push("sample");return null},
    }}
  };
  for(const [k,v] of Object.entries(globals)){
    globalThis[k]=v;
    t.after(()=>{delete globalThis[k]});
  }
  navigator.mediaDevices={getDisplayMedia:async()=>{calls.push("video");return stream}};
  t.after(()=>{delete navigator.mediaDevices});
  await import("../src/renderer.js");
  await sleep(0);
  // Switching the language updates what is already on screen.
  assert.equal(ui.action.textContent,"プレビューを開く");
  assert.match(ui.profile.textContent,/推奨 5秒/);
  ui.language.onclick();
  assert.equal(saved,"en");
  assert.equal(ui.action.textContent,"Open preview");
  assert.match(ui.profile.textContent,/every 5 s/);
  assert.equal(ui.balanced["aria-pressed"],"true");
  assert.equal(ui.edge.value,960);
  assert.equal(ui.interval.value,5);
  assert.equal(ui.context.checked,true);
  ui.speed.onclick();
  assert.equal(ui.edge.value,640);
  assert.equal(ui.interval.value,2);
  ui.windows.value="window:7";
  ui.windows.onchange();
  assert.equal(ui.title.value,"Orbit Catch");
  assert.deepEqual(calls,[]);
  await ui.action.onclick();
  assert.deepEqual(calls,["window:7","video"]);
  ui.title.value="Edited";
  track.muted=true;
  await ui.action.onclick();
  await sleep(30);
  assert.deepEqual(failures,["muted"]);
  ui.quality.onclick();
  await sleep(10);
  assert.equal(rate,3);
  assert.equal(ui.edge.value,1280);
  assert.equal(ui.interval.value,8);
  ui.context.checked=false;ui.context.onchange();
  assert.equal(profiles.at(-1).contextSeconds,0);
  track.muted=false;
  track.dispatchEvent(new Event("unmute"));
  // A mute can end before the next sample. The notice must not stay on "paused".
  assert.equal(ui.notice.textContent,strings.en.resumed);
  await sleep(310);
  assert.deepEqual(calls,["window:7","video","Edited","sample"]);
  assert.deepEqual(stops,[]);
  track.dispatchEvent(new Event("ended"));
  assert.deepEqual(stops,["track_ended"]);
  assert.equal(ui.title.value,"");
});

test("characters the player cannot see are removed from a window title",()=>{
  const hidden=[..."run this"].map(c=>String.fromCodePoint(0xe0000+c.charCodeAt(0))).join("");
  assert.equal(cleanTitle("Orbit Catch"+hidden+"\u200b\u202e\n"),"Orbit Catch");
  assert.equal(cleanTitle("星のゲーム 2 🎮"),"星のゲーム 2 🎮");
  assert.equal(cleanTitle("葛\u{e0100}城 Mine\u00adcraft"),"葛城 Minecraft");
  assert.equal(cleanTitle("Orbit"+"\u3000".repeat(60)+"Catch"),"Orbit Catch");
});

import {test} from "node:test";
import assert from "node:assert/strict";
import {usageClock,timeLabel} from "../src/usage-clock.js";

const flush=()=>new Promise(resolve=>setImmediate(resolve));
function fixture(t,read){
  t.mock.timers.enable({apis:["setTimeout","Date"],now:10000});
  const shown=[];
  const clock=usageClock(read,value=>shown.push(value));
  return {clock,last:()=>shown.at(-1),tick:ms=>t.mock.timers.tick(ms)};
}

test("minute, warning, seconds and exhausted labels use the exact thresholds",()=>{
  assert.deepEqual(timeLabel(300001),["usageRemaining",6,"normal"]);
  assert.deepEqual(timeLabel(300000),["usageRemaining",5,"low"]);
  assert.deepEqual(timeLabel(60001),["usageRemaining",2,"low"]);
  assert.deepEqual(timeLabel(60000),["secondsLeft",60,"urgent"]);
  assert.deepEqual(timeLabel(1),["secondsLeft",1,"urgent"]);
  assert.deepEqual(timeLabel(0),["limitReached",0,"urgent"]);
});

test("wait for first AI request, count by elapsed time, then freeze at stop",async t=>{
  let reads=0;
  const {clock,tick,last}=fixture(t,async()=>({remainingMs:++reads===3?56000:61000}));
  clock.show("guest");
  await flush();
  clock.start(undefined);
  tick(9000);
  assert.equal(last(),61000);
  const start=Date.now();
  clock.start(start);
  await flush();
  tick(1000);
  assert.equal(last(),60000);
  clock.start(start);
  tick(4000);
  assert.equal(last(),56000);
  assert.equal(reads,2);
  clock.stop(false);
  await flush();
  tick(3000);
  assert.equal(last(),56000);
  assert.equal(reads,3);
});

test("local destinations cancel reads, and a stale guest response cannot replace the signed-in balance",async t=>{
  let finish,reads=0;
  const {clock,tick,last}=fixture(t,()=>++reads===1?new Promise(r=>finish=r):Promise.resolve({remainingMs:3000000}));
  clock.show("guest");
  clock.show("free");
  await flush();
  finish({remainingMs:0});
  await flush();
  assert.equal(last(),3000000);
  clock.show(null);
  clock.start(Date.now());
  await clock.sync();
  tick(120000);
  assert.equal(last(),null);
  assert.equal(reads,2);
});

test("a daily limit before the first request clears on the server reset boundary",async t=>{
  let remainingMs=12000;
  const {clock,tick,last}=fixture(t,async()=>({remainingMs,resetAt:remainingMs?86420000:20000}));
  clock.show("guest");
  await flush();
  remainingMs=0;
  clock.stop(true);
  assert.equal(last(),0);
  await flush();
  remainingMs=1800000;
  tick(10000);
  await flush();
  assert.equal(last(),1800000);
});

test("failed reads hide the counter and retry without inventing a balance",async t=>{
  let fail=true;
  const {clock,last,tick}=fixture(t,async()=>{if(fail)throw Error("offline");return {remainingMs:45000}});
  clock.show("guest");
  await flush();
  assert.equal(last(),null);
  fail=false;
  tick(15000);
  await flush();
  assert.equal(last(),45000);
});

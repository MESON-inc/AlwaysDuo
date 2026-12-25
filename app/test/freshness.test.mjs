import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { WindowSession } from "../src/session.js";
import { openSession } from "../../skill/asobolink-play-together/scripts/session.mjs";
import { finalizeWatch, windowWatch } from "../../skill/asobolink-play-together/scripts/window-watch.mjs";

// Pause only this consumer. The publisher, its sample clock and authentication
// remain live. No production IPC command or environment flag injects latency.
const delay = ms => new Promise(resolve=>setTimeout(resolve,ms));
async function simulate(contextSeconds, exercise) {
  const root = mkdtempSync(join(tmpdir(),"al-fresh-"));
  const pub = new WindowSession("synthetic",root);
  const viewer="a".repeat(32), ticket="b".repeat(32);
  pub.configure({longEdge:640,fps:8,recommendedIntervalMs:2000,contextSeconds});
  let timer, frame=0;
  try {
    await pub.start();
    const sample=()=>{
      const request=pub.poll();
      if(!request)return;
      ++frame;
      pub.submit({frame,at:Date.now(),width:640,height:360,
        photo:request.look ? Uint8Array.from([255,216,frame%256,255,217]) : null,
        timeline:request.context && frame>13 ?
          {stripHeight:120,cells:[{cell:3,frame:frame-13,offsetMs:-1625}]} : undefined});
    };
    sample();
    timer=setInterval(sample,125);
    const source=await openSession(pub.dir);
    const {peer}=source;
    const {ask,saveImage}=peer;
    await ask("attach "+viewer);
    pub.lastReceived=Date.now()-5000;
    await ask("watch "+ticket+" "+viewer);
    const watch=async (keep=async()=>true)=>windowWatch(peer,await source.read(),{viewer,ticket},source.snapshot,keep);
    await exercise({watch,peer,pub,ask,saveImage,viewer,ticket,freeze:()=>clearInterval(timer)});
  } finally {
    clearInterval(timer);
    pub.close();
    rmSync(root,{recursive:true,force:true,maxRetries:3});
  }
}

test("auto watch pulls after next even when the consumer pauses with and without history",async t=>{
  const long=process.env.AL_LONG_PAUSE_TEST==="1";
  await Promise.all([[5,long?10000:1800],[0,long?30000:300]].map(([context,ms])=>
    simulate(context,async({peer,pub,ask,watch})=>{
      let resumed,started;
      peer.ask=async command=>{
        if(command.startsWith("next "))started=pub.packet.state.frame;
        return ask(command);
      };
      // The cancellation check runs after next was consumed and before
      // issuing the capture. Suspend just this consumer at that boundary.
      const result=await watch(async()=>{
        if(started && !resumed){
          await delay(ms);
          resumed=pub.packet.state.frame;
          assert.ok(resumed>started);
          assert.equal(pub.latest,null);
          assert.equal(pub.photos.size,0);
        }
        return true;
      });
      const {image,state,imageState,watchTiming:timing}=result;
      assert.equal(result.status,"tick");
      assert.equal(timing.attempts.length,1);
      assert.ok(image.frame>resumed);
      assert.equal(image.frame,state.frame);
      assert.equal(imageState.frame,state.frame);
      assert.equal(readFileSync(image.path)[2],image.frame%256);
      assert.equal(image.height,context?480:360);
      if(context)assert.equal(image.timeline.cells[0].frame,image.frame-13);
      else assert.equal(image.timeline,undefined);
      const [attempt]=timing.attempts;
      const times=[timing.startedAt,timing.nextSentAt,timing.nextReceivedAt,attempt.requestedAt,
        attempt.capturedAt,attempt.encodedAt,attempt.imageReceivedAt,attempt.writtenAt,attempt.ackAt,timing.returnedAt];
      assert.ok(times.every((v,i)=>Number.isInteger(v) && (!i || v>=times[i-1])));
      assert.ok(attempt.capturedAt-timing.nextReceivedAt>=ms-5);
      assert.equal(image.ageMs,timing.returnedAt-attempt.capturedAt);
      assert.ok(image.ageMs<=500);
      assert.equal(JSON.stringify(timing).includes("synthetic"),false);
      t.diagnostic(JSON.stringify({context,ms,resumed,returned:state.frame,ageMs:image.ageMs}));
    })
  ));
});

test("stale receive, write or acknowledgement each cause one fresh pull, never an endless retry",async()=>{
  for(const stage of ["receive","write","ack","both"]){
    await simulate(0,async({peer,ask,saveImage,watch})=>{
      let blocked=0;
      peer.ask=async command=>{
        const data=await ask(command);
        if((stage==="receive" && command.startsWith("latest ") && data[0]===0 ||
            stage==="ack" && command.startsWith("received ")) && blocked++===0)await delay(600);
        return data;
      };
      peer.saveImage=async data=>{
        const file=await saveImage(data);
        if(stage==="both" || stage==="write" && blocked++===0)await delay(600);
        return file;
      };
      const result=await watch();
      const attempts=result.watchTiming.attempts;
      assert.equal(attempts.length,2);
      assert.equal(attempts[0].rejected,stage==="both"?"write":stage);
      assert.ok(attempts[1].capturedAt>attempts[0].capturedAt);
      if(stage==="both"){
        assert.equal(result.image,null);
        assert.equal(result.imageError,"stale_capture");
        assert.equal(result.state,undefined);
      } else {
        assert.equal(result.state.frame,result.image.frame);
        assert.equal(Date.parse(result.image.at),attempts[1].capturedAt);
        assert.ok(result.image.ageMs<=500);
        assert.ok(result.actualIntervalMs>=5000);
      }
    });
  }
});

test("latest captures respect ticket replacement, leave, concurrent look, stop and expiry",async()=>{
  for(const mode of ["replace","leave","look","stop","timeout"]){
    await simulate(0,async({pub,watch,ask,viewer,peer,freeze})=>{
      let once=true;
      peer.ask=async command=>{
        if(once && command.startsWith("latest ")){
          once=false;
          if(mode==="look")await ask("look");
          if(mode==="timeout")freeze();
          const data=await ask(command);
          if(mode==="replace")await ask("watch "+"c".repeat(32)+" "+viewer);
          if(mode==="leave")await ask("leave "+viewer);
          if(mode==="stop")pub.close();
          return data;
        }
        return ask(command);
      };
      const result=await watch();
      if(mode==="look"){
        assert.equal(pub.packet.shots.length,1);
        assert.ok(result.image.frame>pub.packet.shots[0].frame);
      } else if(mode==="timeout"){
        assert.equal(result.imageError,"capture_timeout");
        assert.equal(result.image,null);
        assert.equal(result.watchTiming.attempts.length,1);
      } else {
        assert.equal(result.status,mode==="stop"?"offline":"cancelled");
        assert.ok(!result.image);
      }
    });
  }
});

test("a consumer suspended during its first pending request can recover once",async()=>{
  await Promise.all([2700,3000].map(pause=>simulate(0,async({peer,ask,watch})=>{
    let first=true;
    peer.ask=async command=>{
      const data=await ask(command);
      if(first && command.startsWith("latest ")){
        first=false;
        await delay(pause);
      }
      return data;
    };
    const result=await watch();
    assert.equal(result.watchTiming.attempts[0].rejected,"expired");
    assert.equal(result.watchTiming.attempts.length,2);
    assert.equal(result.state.frame,result.image.frame);
    assert.ok(result.image.ageMs<=500);
  })));
});

test("last output guard drops expired ticks but leaves replies without a freshness limit",()=>{
  const image={at:new Date(Date.now()-30000).toISOString(),frame:27};
  assert.equal(finalizeWatch({status:"replay",image}).image,image);
  const tick=finalizeWatch({status:"tick",image,state:{frame:28},imageState:{frame:27},
    watchTiming:{attempts:[]},capture:{recommendedIntervalMs:2000}});
  assert.equal(tick.image,null);
  assert.equal(tick.imageError,"stale_capture");
  assert.equal(tick.state,undefined);
  assert.equal(tick.imageState,undefined);
});

import {test} from "node:test";
import assert from "node:assert/strict";
import {displayTitle, environmentBadge, relayTarget, sharingAction} from "../src/environment.js";
import {strings} from "../src/i18n.js";

test("cloud labels and sharing actions agree with the configured environment",()=>{
  for(const channel of ["dev","prod"]){
    const url=channel==="dev"?"https://alwaysduo-server-dev.alwaysduo-server.workers.dev"
      :"https://api.alwaysduo.workers.dev";
    assert.deepEqual(relayTarget(channel,url),{environment:channel,origin:url});
    assert.throws(()=>relayTarget(channel==="dev"?"prod":"dev",url));
    assert.throws(()=>relayTarget(channel,url+"/play/mcp"));
    assert.throws(()=>relayTarget(channel,"http://example.org"));
    const action=sharingAction(channel,"cloud");
    assert.equal(strings.en[action],channel==="dev"?"Share on DEV":"Start sharing");
    assert.equal(strings.ja[action],channel==="dev"?"DEV で共有を開始":"共有を開始");
    for(const kind of ["cli","local"])assert.equal(sharingAction(channel,kind),"startSharing");
  }
});
test("only DEV and local builds show environment labels",()=>{
  assert.equal(displayTitle("prod"),"AlwaysDuo");
  assert.equal(environmentBadge("prod"),null);
  for(const env of ["dev","local"]){
    assert.equal(displayTitle(env),"AlwaysDuo "+env.toUpperCase());
    assert.equal(strings.en[environmentBadge(env)],env.toUpperCase());
    assert.ok(strings.ja[environmentBadge(env)]);
  }
});

test("an unset URL is local, and unknown channels cannot become production",()=>{
  for(const channel of ["dev","prod"])assert.deepEqual(relayTarget(channel,""),{environment:"local",origin:""});
  assert.throws(()=>relayTarget("typo","https://example.org"));
  assert.throws(()=>sharingAction("local","cloud"));
});

test("production URLs omit the environment label and stay separate from DEV",()=>{
  for(const host of ["alwaysduo-server-prod.alwaysduo.workers.dev","api.alwaysduo-prod.workers.dev",
    "api.alwaysduo-server.workers.dev","api.alwaysduo.workers.dev.example.org"])
    assert.throws(()=>relayTarget("prod","https://"+host));
  assert.equal(relayTarget("prod","https://api.alwaysduo-app.workers.dev").environment,"prod");
});

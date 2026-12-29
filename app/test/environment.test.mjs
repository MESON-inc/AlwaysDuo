import {test} from "node:test";
import assert from "node:assert/strict";
import {relayTarget, sharingAction} from "../src/environment.js";
import {strings} from "../src/i18n.js";

test("cloud labels and sharing actions agree with the configured environment",()=>{
  for(const channel of ["dev","prod"]){
    const url="https://alwaysduo-server-"+channel+".example.workers.dev";
    assert.deepEqual(relayTarget(channel,url),{environment:channel,origin:url});
    assert.throws(()=>relayTarget(channel==="dev"?"prod":"dev",url));
    assert.throws(()=>relayTarget(channel,url+"/play/mcp"));
    assert.throws(()=>relayTarget(channel,"http://example.org"));
    const action=sharingAction(channel,"cloud");
    assert.match(strings.en[action],channel==="dev"?/DEV/:/PROD/);
    assert.match(strings.ja[action],channel==="dev"?/DEV/:/本番/);
    for(const kind of ["cli","local"])assert.equal(sharingAction(channel,kind),"startSharing");
  }
});
test("an unset URL is local, and unknown channels cannot become production",()=>{
  for(const channel of ["dev","prod"])assert.deepEqual(relayTarget(channel,""),{environment:"local",origin:""});
  assert.throws(()=>relayTarget("typo","https://example.org"));
  assert.throws(()=>sharingAction("local","cloud"));
});

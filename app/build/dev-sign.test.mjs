import test from "node:test";
import assert from "node:assert/strict";
import {chooseIdentity,devSigning} from "./dev-sign.mjs";

const a="A".repeat(40),b="B".repeat(40);
const identity=(id,kind="Apple Development")=>'  1) '+id+' "'+kind+': Test"';
const cert=(id,team="9WD5876MRD")=>({
  subject:"CN=Test\nOU="+team+"\nO=MESON",fingerprint:id.match(/../g).join(":")
});
const list=[identity(a),identity(b)].join("\n");

test("only macOS DEV requires an Apple Development identity by default",()=>{
  assert.equal(devSigning("prod","darwin"),undefined);
  assert.equal(devSigning("prod","win32",true),undefined);
  assert.equal(devSigning("unknown","darwin",true),undefined);
  assert.equal(devSigning("dev","win32"),undefined);
});
test("only usable identities from the configured team qualify",()=>{
  const certs=[cert(a),cert(a),cert(b,"OTHERTEAM1")];
  assert.equal(chooseIdentity(list,certs),a);
  assert.throws(()=>chooseIdentity(list,certs,b),/No valid/);
  assert.throws(()=>chooseIdentity(identity(a,"Developer ID Application"),certs),/No valid/);
  assert.throws(()=>chooseIdentity("",certs),/No valid/);
});
test("ambiguous identities require a full matching fingerprint",()=>{
  const certs=[cert(a),cert(b)];
  assert.throws(()=>chooseIdentity(list,certs),/Multiple/);
  assert.throws(()=>chooseIdentity(list,certs,a.slice(1)),/No valid/);
  assert.equal(chooseIdentity(list,certs,b.toLowerCase()),b);
});

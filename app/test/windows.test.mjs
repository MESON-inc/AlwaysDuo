import {test} from "node:test";
import assert from "node:assert/strict";
import {findWindows} from "../src/windows.js";

const slow={id:"window:1:0",name:"Slow game"}, quick={id:"window:2:0",name:"Quick game"};
const reader=lists=>{
  const read=async()=>lists[Math.min(read.calls++,lists.length-1)];
  read.calls=0;
  return read;
};

test("a window missing from some lists is still offered once, with its latest title",async()=>{
  const read=reader([[quick],[quick,slow],[{...quick,name:"Quick game 2"}]]);
  assert.deepEqual(await findWindows(read),[{...quick,name:"Quick game 2"},slow]);
  assert.equal(read.calls,5);
});

test("looking for one window retries until it appears, then stops",async()=>{
  const read=reader([[quick],[quick],[quick,slow]]);
  assert.equal(await findWindows(read,slow.id),slow);
  assert.equal(read.calls,3);
});

test("a closed window is reported missing after a bounded number of lists",async()=>{
  const read=reader([[quick]]);
  assert.equal(await findWindows(read,slow.id),undefined);
  assert.equal(read.calls,5);
});

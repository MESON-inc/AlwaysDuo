import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { announceWindow, forgetWindow } from "../src/shared-window.js";

test("the shared window is announced by number only, and forgotten when sharing stops", t => {
  const root = mkdtempSync(join(tmpdir(), "ad-shared-"));
  t.after(() => rmSync(root, {recursive:true, force:true}));
  announceWindow("window:1234:0", "a".repeat(32), root);
  assert.equal(readFileSync(join(root, "shared-window"), "utf8"), "1234 "+"a".repeat(32));
  forgetWindow(root);
  forgetWindow(root);
  announceWindow("screen:0:0", "b".repeat(32), root);
  assert.deepEqual(readdirSync(root), []);
  announceWindow("window:1:0", "c".repeat(32), join(root, "missing")); // Must not end sharing
  assert.equal(existsSync(join(root, "missing")), false);
});

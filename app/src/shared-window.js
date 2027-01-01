// Tells AlwaysDuo Room on this PC which window is shared, so that the player does not
// choose it twice. Only the number of the window, never its title or picture.
import { rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { sessionsRoot } from "./session.js";

const file = root => join(root, "shared-window");

// "window:HWND:0" from Electron. The session makes every start of sharing a new one.
export function announceWindow(source, session, root = sessionsRoot()) {
  const handle = /^window:(\d+):/.exec(source)?.[1];
  if (!handle) return;
  try { writeFileSync(file(root), handle+" "+session, {mode:0o600}); }
  catch (err) { console.error("AlwaysDuo shared window:", err.message); } // Sharing goes on without it
}

export function forgetWindow(root = sessionsRoot()) {
  try { rmSync(file(root), {force:true}); }
  catch (err) { console.error("AlwaysDuo shared window:", err.message); }
}

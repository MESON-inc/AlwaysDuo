// The built app and the real CLI: node --test vr-room/Tests/room.test.mjs
// Nothing here takes the focus or starts a VR session. OpenXR still asks its runtime for a headset.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFile, execFileSync, spawn } from "node:child_process";
import { once } from "node:events";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { announceWindow, forgetWindow } from "../../app/src/shared-window.js";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";

const path = name => fileURLToPath(new URL("../../" + name, import.meta.url));
const exe = path("vr-room/Build/AlwaysDuoRoom.exe"), script = path("skill/alwaysduo-play-together/scripts/alwaysduo.mjs");
const skip = !existsSync(exe) && "build the app first";
const powershell = (file, ...args) => ["powershell.exe", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", path("vr-room/Tests/" + file), ...args]];

function start(t, ...options) {
  const dir = mkdtempSync(join(tmpdir(), "ad-room-")), env = {...process.env, ALWAYSDUO_SESSIONS:join(dir, "sessions")};
  const app = spawn(exe, ["-batchmode", "-novr", "-logFile", join(dir, "log.txt"), ...options.map(o => o === "DIR" ? dir : o)], {env});
  const closed = once(app, "close");
  t.after(async () => { app.kill(); await closed; rmSync(dir, {recursive:true, force:true, maxRetries:5}); });
  const cli = (args, input) => new Promise(resolve => execFile(process.execPath, [script, ...args], {env},
    (_e, out) => resolve(JSON.parse(out))).stdin.end(input && JSON.stringify(input)));
  return {dir, cli, log:() => readFileSync(join(dir, "log.txt"), "utf8")};
}

async function find(cli) {
  while (true) {
    const game = await cli(["game"]);
    if (game.status === "available") return game;
    await sleep(200);
  }
}

test("the AI moves the robot with the CLI", {skip, timeout:60000}, async t => {
  const {cli, log} = start(t, "-connect");
  const game = await find(cli);
  assert.equal(game.game, "AlwaysDuo Room");
  assert.deepEqual(game.actions.map(a => a.id).sort(), ["robot.react", "robot.state"]);
  const react = input => cli(["run", "robot.react", game.id, "-"], input);
  const state = async () => (await cli(["run", "robot.state", game.id])).result;
  assert.equal((await state()).emotion, "neutral");

  const before = performance.now();
  assert.equal((await react({emotion:"excited", intensity:0.9, gesture:"cheer", look:"player"})).status, "ok");
  const ms = performance.now() - before;
  t.diagnostic(`a reaction takes ${Math.round(ms)} ms, with starting the CLI`);
  assert.ok(ms < 1500, "it must not wait for the movement");
  const now = await state();
  assert.deepEqual([now.emotion, now.gesture, now.playerIsInVr], ["excited", "cheer", false]);
  assert.ok(now.intensity > 0.8);

  for (const wrong of [{}, {emotion:"joy"}, {emotion:1}, {emotion:"sad", intensity:2}, {emotion:"sad", intensity:"1"}, {intensity:0.5}, {gesture:"Nod"}, {look:null}, {dance:true}]) {
    const reply = await react(wrong);
    assert.equal(reply.status, "failed", JSON.stringify(wrong));
    assert.ok(reply.message.length > 10);
  }
  assert.equal((await state()).emotion, "excited", "a refused call changes nothing");
  assert.doesNotMatch(log(), /^\w*(Exception|Error): /m);
});

test("the big screen shows the chosen window", {skip, timeout:60000}, async t => {
  const title = "AlwaysDuo test picture " + process.pid;
  const [command, args] = powershell("window.ps1", title);
  const open = () => {
    const window = spawn(command, args, {stdio:"inherit", windowsHide:true});
    t.after(() => window.kill());
    return window;
  };
  const window = open();
  const {dir, cli, log} = start(t, "-connect", "-snapshot", "DIR", title);
  while (!existsSync(join(dir, "done.txt"))) await sleep(100);
  const colors = JSON.parse(execFileSync(...powershell("pixels.ps1", join(dir, "view.png"))));
  const fps = Number(readFileSync(join(dir, "done.txt"), "utf8"));
  t.diagnostic(`${fps} pictures per second, colors ${JSON.stringify(colors)}`);
  if (process.env.KEEP) execFileSync("cmd", ["/c", "copy", "/y", join(dir, "*.png"), process.env.KEEP]);
  // Upright, not mirrored, and in the colors of the window
  const expected = [[200, 40, 40], [40, 200, 40], [40, 40, 200], [128, 128, 128]];
  colors.forEach((color, i) => color.forEach((value, j) => assert.ok(Math.abs(value - expected[i][j]) <= 6, `${color} is not ${expected[i]}`)));
  assert.ok(fps > 55, "too few pictures: " + fps);

  const game = await find(cli), shows = async () => (await cli(["run", "robot.state", game.id])).result.screenShowsGame;
  assert.equal(await shows(), true);
  window.kill();
  while (await shows()) await sleep(100); // Goes dark when the game ends
  open();
  while (!await shows()) await sleep(100); // And comes back with its next window
  assert.doesNotMatch(log(), /^\w*(Exception|Error): |Could not capture/m);
});

test("the big screen follows the window shared in AlwaysDuo", {skip, timeout:60000}, async t => {
  const open = async () => {
    const [command, args] = powershell("window.ps1", "AlwaysDuo shared picture " + Math.random());
    const window = spawn(command, args, {stdio:["ignore", "pipe", "inherit"], windowsHide:true});
    t.after(() => window.kill());
    let text = "";
    while (!/handle \d+\s/.test(text)) text += (await once(window.stdout, "data"))[0];
    return {window, id:"window:" + text.match(/handle (\d+)/)[1] + ":0"};
  };
  const {dir, cli, log} = start(t, "-connect"), root = join(dir, "sessions");
  const game = await find(cli), shows = async () => (await cli(["run", "robot.state", game.id])).result.screenShowsGame;
  assert.equal(await shows(), false);
  const first = await open(), second = await open();
  announceWindow(first.id, "1".repeat(32), root);
  while (!await shows()) await sleep(100);
  announceWindow(second.id, "2".repeat(32), root); // Another game is shared
  while ((log().match(/window chosen/g) ?? []).length < 2 || !await shows()) await sleep(100);
  first.window.kill();
  forgetWindow(root); // Sharing ends, the player plays on
  await sleep(1500);
  assert.equal(await shows(), true);
  second.window.kill();
  while (await shows()) await sleep(100);
});

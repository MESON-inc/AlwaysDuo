import { test } from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { randomBytes } from "node:crypto";
import { createServer } from "node:net";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";

const script = fileURLToPath(new URL("../../skill/alwaysduo-play-together/scripts/alwaysduo.mjs", import.meta.url));

function setup(t) {
  const root = mkdtempSync(join(tmpdir(), "ad game-"));
  t.after(() => rmSync(root, {recursive:true,force:true,maxRetries:3}));
  const cli = (args, input) => new Promise(resolve => {
    const child = execFile(process.execPath, [script, ...args],
      {env:{...process.env, ALWAYSDUO_SESSIONS:root}, timeout:9500}, (_e, out) => resolve(JSON.parse(out)));
    if (input !== undefined) child.stdin.end(input);
  });
  return {root, cli};
}

// Stands in for the SDK. answer(action, body) returns the reply, or null to drop the connection.
async function startGame(t, root, game, answer, actions = [{id:"look", description:"State"}]) {
  const session = randomBytes(16).toString("hex"), key = randomBytes(32).toString("hex");
  const calls = [];
  const server = createServer(socket => {
    let data = Buffer.alloc(0);
    socket.on("error", () => {});
    socket.on("data", chunk => {
      data = Buffer.concat([data, chunk]);
      const end = data.indexOf("\n");
      if (end < 0) return;
      const [version, given, op, action, size] = data.subarray(0, end).toString().split(" ");
      if (version !== "AD1" || given !== key) return socket.destroy();
      let reply = {protocol:"alwaysduo.game/1", session, game, about:"Start with look.", actions};
      if (op === "run") {
        const body = data.subarray(end + 1);
        if (body.length < Number(size)) return;
        calls.push([action, body.toString()]);
        reply = answer(action, body.toString());
        if (!reply) return socket.destroy();
      }
      const payload = Buffer.from(JSON.stringify(reply)), header = Buffer.alloc(4);
      header.writeUInt32BE(payload.length);
      socket.end(Buffer.concat([header, payload]));
    });
  });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  t.after(() => server.close());
  const id = "game-" + session, dir = join(root, id);
  mkdirSync(dir, {mode:0o700});
  writeFileSync(join(dir, "access.key"), key, {mode:0o600});
  writeFileSync(join(dir, "ipc-v1"), String(server.address().port), {mode:0o600});
  return {id, calls};
}

test("a game with the SDK is described and acted in, apart from shared windows", async t => {
  const {root, cli} = setup(t);
  assert.deepEqual(await cli(["game"]), {status:"offline", games:[], warnings:[]});
  const game = await startGame(t, root, "ルール", () => ({status:"ok", message:"了解", result:{score:3}}));
  const described = await cli(["game"]);
  assert.equal(described.status, "available");
  assert.equal(described.game, "ルール");
  assert.equal(described.about, "Start with look.");
  assert.deepEqual(described.actions, [{id:"look", description:"State"}]);
  assert.deepEqual(await cli(["discover"]), {status:"offline", games:[], warnings:[]});
  const long = JSON.stringify({text:"あ".repeat(5000)});
  assert.deepEqual(await cli(["run", "draft", "-"], "\uFEFF" + long + "\r\n"),
    {status:"ok", id:game.id, action:"draft", message:"了解", result:{score:3}});
  await cli(["run", "look"]); // Does not wait for standard input
  assert.deepEqual(game.calls, [["draft", long], ["look", ""]]);
});

test("a game cannot put a shell command into an action ID", async t => {
  const {root, cli} = setup(t);
  for (const id of ["look&calc.exe", "$(id)", "look\n", 5, undefined]) {
    const game = await startGame(t, root, "A", () => ({status:"ok"}), [{id:"look"}, {id}]);
    const described = await cli(["game", game.id]);
    assert.equal(described.status, "offline");
    assert.ok(described.warnings.some(w => w.id === game.id && w.status === "invalid"));
  }
});

test("busy is asked again, but an action without an answer never runs twice", async t => {
  const {root, cli} = setup(t);
  let busy = 2;
  const game = await startGame(t, root, "A", action =>
    action === "lost" ? null : busy-- > 0 ? {status:"busy"} : {status:"failed", message:"Not now"});
  const refused = await cli(["run", "move"]);
  assert.equal(refused.status, "failed");
  assert.equal(refused.message, "Not now");
  assert.equal(game.calls.length, 3);
  assert.equal((await cli(["run", "lost"])).status, "unknown");
  assert.equal(game.calls.length, 4);
});

test("several games need an ID, dead ones are reported, bad input never reaches a game", async t => {
  const {root, cli} = setup(t);
  const a = await startGame(t, root, "A", () => ({status:"ok"}));
  const b = await startGame(t, root, "B", () => ({status:"ok"}));
  const dead = "game-" + "0".repeat(32);
  mkdirSync(join(root, dead), {mode:0o700});
  writeFileSync(join(root, dead, "access.key"), "0".repeat(64), {mode:0o600});
  writeFileSync(join(root, dead, "ipc-v1"), "65535", {mode:0o600});
  const choice = await cli(["run", "look"]);
  assert.equal(choice.status, "choose");
  assert.equal(choice.games.length, 2);
  assert.deepEqual(choice.warnings, [{id:dead, status:"invalid"}]);
  assert.equal((await cli(["run", "look", b.id])).id, b.id);
  assert.equal((await cli(["run", "look", "game-" + "1".repeat(32)])).status, "not_found");
  assert.equal((await cli(["run", "look", b.id, "-"], "[1]")).status, "invalid_args");
  assert.equal((await cli(["run", "look", b.id, "-"], "{oops")).status, "invalid_args");
  assert.equal((await cli(["run", "look", b.id, "-"], "")).status, "invalid_args");
  assert.equal((await cli(["run", "look", b.id, "-"], " \r\n")).status, "invalid_args");
  assert.equal((await cli(["run", "Look now", b.id])).status, "error");
  assert.equal((await cli(["run"])).status, "error");
  assert.equal((await cli(["game", "../x"])).status, "error");
  assert.equal(a.calls.length, 0);
  assert.equal(b.calls.length, 1);
});

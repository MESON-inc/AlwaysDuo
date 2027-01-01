import { test } from "node:test";
import assert from "node:assert/strict";
import { execFile, execFileSync, spawn, spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { connect } from "node:net";
import { once } from "node:events";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";

// The real C# SDK, built without Unity, and the real CLI. Packages do not contain the SDK.
const path = name => fileURLToPath(new URL("../../" + name, import.meta.url));
const script = path("skill/alwaysduo-play-together/scripts/alwaysduo.mjs"), host = path("sdk/unity-tests/GameHost.csproj");
const skip = !existsSync(host) ? "no SDK here" : spawnSync("dotnet", ["--version"]).status !== 0 && "needs the .NET SDK";

test("the Unity SDK", {skip, concurrency:true}, async t => {
  const dir = mkdtempSync(join(tmpdir(), "ad sdk-"));
  t.after(() => rmSync(dir, {recursive:true, force:true, maxRetries:5}));
  execFileSync("dotnet", ["build", host, "-c", "Release", "-v", "q", "--artifacts-path", dir]);
  const game = (name, body) => t.test(name, {timeout:30000}, async t => {
    const root = join(dir, name), env = {...process.env, ALWAYSDUO_SESSIONS:root};
    const child = spawn("dotnet", [join(dir, "bin/GameHost/release/GameHost.dll")],
      {env, stdio:["pipe", "pipe", "inherit"], timeout:30000, killSignal:"SIGKILL"});
    t.after(() => { child.stdin.end(); return once(child, "close"); });
    let log = "";
    child.stdout.on("data", data => log += data);
    const says = async text => { while (!log.includes(text)) await once(child.stdout, "data"); };
    await says("ready");
    const tell = text => { child.stdin.write(text + "\n"); return says(text); };
    const raw = (action, args) => new Promise(resolve => execFile(process.execPath, [script, "run", action, ...readdirSync(root), ...args ? ["-"] : []],
      {env, timeout:20000}, (_e, text) => resolve(text)).stdin.end(args && JSON.stringify(args)));
    await body({folder:join(root, readdirSync(root)[0]), raw, run:async (...args) => JSON.parse(await raw(...args)), says, tell});
  });
  await Promise.all([
    game("keeps its key private, and arguments and answers as they are", async ({folder, raw, run, says}) => {
      // One entry, for this user, that is not inherited. Elsewhere the CLI itself refuses a folder that others can open.
      if (process.platform === "win32") {
        const user = execFileSync(join(process.env.SystemRoot, "System32/whoami.exe"), ["/user", "/fo", "csv", "/nh"]).toString();
        execFileSync("icacls", [folder, "/save", folder + ".acl"]);
        assert.equal(readFileSync(folder + ".acl", "utf16le").match(/D:.*/)[0].trim(), "D:P(A;OICI;FA;;;" + user.match(/S-1-[\d-]+/)[0] + ")");
        rmSync(folder + ".acl");
      }
      const text = "2026-12-31T18:46:00+09:00";
      assert.equal((await run("echo", {text})).message, text);
      const big = await run("big"), broken = await run("break");
      assert.deepEqual([big.status, broken.status], ["ok", "unknown"]);
      assert.match(big.message + broken.message, /^The action ran, .* left out\.An error in the game ended the action\./);
      await says("error PRIVATE");
      assert.match(await raw("count"), /"calls":1,.*"id":9007199254740993\}/);
    }),
    game("answers only to its key, and takes no more than 256 KiB", async ({folder, run}) => {
      const [port, key] = ["ipc-v1", "access.key"].map(file => readFileSync(join(folder, file), "utf8"));
      const ask = (key, command, body = "") => new Promise(resolve => { // Number of bytes in the reply
        let size = 0;
        const socket = connect(Number(port), "127.0.0.1", () => socket.write("AD1 " + key + " " + command + "\n" + body));
        socket.on("data", data => size += data.length).on("error", () => {}).on("close", () => resolve(size));
      });
      for (const wrong of ["0".repeat(64), key.slice(0, -1), key + "0", ""])
        for (const command of ["state", "run break 0"]) assert.equal(await ask(wrong, command), 0);
      assert.equal(await ask(key, "run break 262145", "{}".padEnd(262145)), 0);
      assert.equal((await run("count")).result.calls, 0);
      assert.notEqual(await ask(key, "run break 262144", "{}".padEnd(262144)), 0);
      assert.equal((await run("count")).result.calls, 1);
    }),
    game("runs one action at a time", async ({run, says, tell}) => {
      await Promise.race([run("slow"), says("slow")]);
      await tell("restart"); // Gives up the connection, not the action
      assert.equal((await run("slow")).status, "ok");
      assert.equal((await run("count")).result.most, 1);
    }),
    game("does not run later what it could not run in time", async ({run, tell}) => {
      await tell("sleep"); // Then removes echo
      assert.equal((await run("break")).status, "not_responding");
      assert.equal((await run("echo", {text:"x"})).status, "unknown_action");
      assert.equal((await run("count")).result.calls, 0);
    }),
  ]);
});

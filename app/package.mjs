// Builds the app players download. They need no Node.js of their own.
// Usage: npm run package -- win32|darwin
// The package keeps the layout of this repository, so the code and the tests in
// it run unchanged.
import { packager } from "@electron/packager";
import { execFileSync } from "node:child_process";
import { chmod, cp, mkdtemp, readFile, rename, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const base = dirname(fileURLToPath(import.meta.url));
const platform = process.argv[2];
if (!["win32", "darwin"].includes(platform)) throw Error("Expected win32 or darwin");
const mac = platform === "darwin";
const { productName, version, author, license, main } = JSON.parse(await readFile(join(base, "package.json"), "utf8"));
const electronVersion = JSON.parse(await readFile(join(base, "node_modules/electron/package.json"), "utf8")).version;
const out = join(base, "dist");
const dir = await mkdtemp(join(tmpdir(), "asobolink-pkg-"));
try {
  await writeFile(join(dir, "package.json"), JSON.stringify({
    name: "asobolink", productName, version, author, license, type: "module", main: "app/" + main,
  }));
  for (const name of ["src", "test"]) await cp(join(base, name), join(dir, "app", name), { recursive: true });
  await cp(join(base, "../LICENSE"), join(dir, "LICENSE"));
  await cp(join(base, "../skill"), join(dir, "skill"), {
    recursive: true, filter: path => !path.endsWith(".cmd") && !path.endsWith(".DS_Store"),
  });
  if (mac) {
    const launcher = join(dir, "skill/asobolink-play-together/scripts/asobolink");
    await cp(join(base, "macos/asobolink"), launcher);
    await chmod(launcher, 0o755);
  }
  const [built] = await packager({
    dir, out, name: productName, platform, arch: mac ? "arm64" : "x64", electronVersion,
    icon: join(base, "assets", mac ? "icon.icns" : "icon.ico"),
    appBundleId: "tokyo.meson.asobolink", appCopyright: "Copyright (c) 2026 " + author,
    overwrite: true, prune: false, asar: false,
  });
  const folder = join(out, mac ? "AsoboLink-macOS-arm64" : "AsoboLink-Windows-x64");
  await rm(folder, { recursive: true, force: true });
  await rename(built, folder);
  await cp(join(base, mac ? "macos/README.txt" : "windows"), mac ? join(folder, "README.txt") : folder, { recursive: true });
  if (process.platform === "darwin") {
    // Not notarized. An ad hoc signature is the minimum Apple Silicon will start.
    if (mac) execFileSync("codesign", ["--force", "--deep", "--sign", "-", join(folder, productName + ".app")]);
    const zip = folder + ".zip";
    await rm(zip, { force: true });
    execFileSync("ditto", ["-c", "-k", "--keepParent", ...(mac ? [] : ["--norsrc", "--noextattr"]), folder, zip]);
    console.log(execFileSync("shasum", ["-a", "256", basename(zip)], { cwd: out, encoding: "utf8" }).trim());
  } else console.log(folder);
} finally {
  await rm(dir, { recursive: true, force: true });
}

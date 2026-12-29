// Builds the app players download. They need no Node.js of their own.
// Usage: npm run package -- win32|darwin [prod|dev]
// The package keeps the layout of this repository, so the code and the tests in
// it run unchanged.
import {devDestination,installDev} from "./build/dev-install.mjs";
import {bundle,devSigning,verifyDevSignature} from "./build/dev-sign.mjs";
import {bundleMcp} from "./bundle-mcp.mjs";
import {documents} from "./src/legal.js";
import {relayTarget} from "./src/environment.js";
import { packager } from "@electron/packager";
import { execFileSync } from "node:child_process";
import { chmod, cp, mkdir, mkdtemp, readFile, rename, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const base = dirname(fileURLToPath(import.meta.url));
const platform = process.argv[2];
if (!["win32", "darwin"].includes(platform)) throw Error("Expected win32 or darwin");
const mac = platform === "darwin";
const { productName: baseName, version, author, license, main } = JSON.parse(await readFile(join(base, "package.json"), "utf8"));
const channel = process.argv[3] ?? "prod";
const dev = channel === "dev";
const target = relayTarget(channel, dev ? process.env.ALWAYSDUO_DEV_ORIGIN : process.env.ALWAYSDUO_PROD_ORIGIN);
if (!target.origin && process.argv[3]) throw Error("Set ALWAYSDUO_" + channel.toUpperCase() + "_ORIGIN");
if (!target.origin) console.warn("No ALWAYSDUO_PROD_ORIGIN. Building a local-only app.");
// Local testing against PROD only. Never use a development identity by default for distribution.
const signForTesting = process.argv.includes("--development-sign");
if (signForTesting && (!mac || dev || !target.origin)) throw Error("Expected a configured macOS PROD test build");
const osxSign = devSigning(channel, platform, signForTesting);
const appBundleId = dev ? bundle : "tokyo.meson.alwaysduo";
const productName = dev ? baseName + " DEV" : baseName;
const electronVersion = JSON.parse(await readFile(join(base, "node_modules/electron/package.json"), "utf8")).version;
const dist = join(base, "dist");
const destination = process.argv.includes("--package-only") ? null : devDestination(channel, platform);
await mkdir(dist, {recursive:true});
// A native DEV build leaves only the installation and its archive, so macOS
// cannot choose a second runnable copy in the output directory.
const out = destination ? await mkdtemp(join(dist, ".dev-build-")) : dist;
const dir = await mkdtemp(join(tmpdir(), "alwaysduo-pkg-"));
try {
  await writeFile(join(dir, "package.json"), JSON.stringify({
    name: dev ? "alwaysduo-dev" : "alwaysduo", productName, version, author, license, type: "module", main: "app/" + main,
  }));
  for (const name of ["src", "test"]) await cp(join(base, name), join(dir, "app", name), { recursive: true });
  await writeFile(join(dir,"app/src/relay-config.js"),
    "export const {origin, environment} = " + JSON.stringify(target) + ";\n");
  for (const file of documents)
    await cp(join(base,"../docs/legal",file),join(dir,"docs/legal",file));
  await bundleMcp(join(dir,"app/src/mcp"));
  await cp(join(base, "../LICENSE"), join(dir, "LICENSE"));
  await cp(join(base, "../skill"), join(dir, "skill"), {
    recursive: true, filter: path => !path.endsWith(".cmd") && !path.endsWith(".DS_Store"),
  });
  if (mac) {
    const launcher = join(dir, "skill/alwaysduo-play-together/scripts/alwaysduo");
    await cp(join(base, "macos/alwaysduo"), launcher);
    await chmod(launcher, 0o755);
  }
  const [built] = await packager({
    dir, out, name: productName, platform, arch: mac ? "arm64" : "x64", electronVersion,
    icon: join(base, "assets", (dev ? "dev" : "icon") + (mac ? ".icns" : ".ico")),
    osxSign, appBundleId, appCopyright: "Copyright (c) 2026 " + author,
    overwrite: true, prune: false, asar: false,
  });
  const folder = join(out, productName.replaceAll(" ", "-") + (mac ? "-macOS-arm64" : "-Windows-x64"));
  await rm(folder, { recursive: true, force: true });
  await rename(built, folder);
  if (dev) {
    await writeFile(join(folder, "README.txt"), "AlwaysDuo DEV — 開発環境専用 / Development only\n" +
      target.origin + "/play/mcp\n");
  } else await cp(join(base, mac ? "macos/README.txt" : "windows"), mac ? join(folder, "README.txt") : folder, { recursive: true });
  if (process.platform === "darwin") {
    if (osxSign) verifyDevSignature(join(folder, productName + ".app"),appBundleId);
    else if (mac) execFileSync("codesign", ["--force", "--deep", "--sign", "-", join(folder, productName + ".app")]);
    const zip = folder + ".zip";
    await rm(zip, { force: true });
    execFileSync("ditto", ["-c", "-k", "--keepParent", ...(mac ? [] : ["--norsrc", "--noextattr"]), folder, zip]);
    console.log(execFileSync("shasum", ["-a", "256", basename(zip)], { cwd: out, encoding: "utf8" }).trim());
    if (destination) await rename(zip, join(dist, basename(zip)));
  } else if (!destination) console.log(folder);
  if (destination) await installDev(mac ? join(folder, productName + ".app") : folder, destination, mac);
} finally {
  if (destination) await rm(out, { recursive: true, force: true, maxRetries: 3 });
  await rm(dir, { recursive: true, force: true });
}

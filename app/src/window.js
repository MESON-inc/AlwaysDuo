import { app, BrowserWindow, desktopCapturer, ipcMain } from "electron";
import { existsSync, readFileSync, writeFile, writeFileSync, rmSync } from "node:fs";
import { captureSettings, cleanTitle } from "./settings.js";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { WindowSession } from "./session.js";
import { findWindows } from "./windows.js";

let window;
export function openShareWindow(folder) {
  if (window && !window.isDestroyed()) {
    if (window.isMinimized()) window.restore();
    window.show();
    return;
  }
  const page = pathToFileURL(join(folder, "index.html")).href;
  const win = window = new BrowserWindow({
    title: "AsoboLink", width: 1080, height: 716, minWidth: 840, minHeight: 600,
    backgroundColor: "#faf9f6", autoHideMenuBar: true,
    webPreferences: {
      preload: join(folder, "preload.cjs"), sandbox: true, contextIsolation: true,
      nodeIntegration: false, backgroundThrottling: false, spellcheck: false, partition: "persist:asobolink",
    },
  });
  win.removeMenu();
  const wc = win.webContents;
  const session = wc.session;
  const trusted = frame => !win.isDestroyed() && frame && frame === wc.mainFrame && frame.url === page;
  wc.setWindowOpenHandler(() => ({ action: "deny" }));
  wc.on("will-navigate", event => event.preventDefault());
  const permitted = (sender, permission) => sender === wc && permission === "display-capture";
  session.setPermissionCheckHandler(permitted);
  session.setPermissionRequestHandler((sender, permission, respond) => respond(permitted(sender, permission)));

  let source, selected, publisher, picks = 0;
  function reset(reason="user_stop") {
    ++picks;
    source = selected = null;
    const previous = publisher;
    publisher = null;
    try { previous?.close(reason); }
    catch (err) { console.error("AsoboLink session cleanup:", err.message); }
  }
  async function candidates() {
    const self = win.getMediaSourceId();
    const sources = await desktopCapturer.getSources({ types: ["window"], thumbnailSize: { width: 0, height: 0 } });
    return sources.filter(s => s.id.startsWith("window:") && s.id !== self && s.name && s.name !== "AsoboLink");
  }
  session.setDisplayMediaRequestHandler((request, grant) => {
    const target = selected;
    selected = null;
    if (!trusted(request.frame) || !request.videoRequested || request.audioRequested ||
        !request.userGesture || !target || publisher || source) return grant(null);
    // Grant once, only for the window explicitly picked in our local UI.
    source = target;
    grant({ video: { id: source.id, name: source.name } });
  });

  const channels = [];
  function handle(name, fn) {
    const channel = "asobolink:" + name;
    channels.push(channel);
    ipcMain.handle(channel, (event, ...args) => {
      if (!trusted(event.senderFrame)) throw new Error("Unexpected share request");
      return fn(...args);
    });
  }
  const deferred = join(app.getPath("userData"),"share-setup-skipped");
  // The repository and the packaged app use the same layout.
  const moduleUrl = pathToFileURL(join(folder, "..", "..", "skill", "registration.mjs")).href;
  // Static operations only. The renderer cannot name a target or run a command.
  handle("skill", async (action = "check", expected) => {
    const info = {version:app.getVersion(), deferred:existsSync(deferred)};
    try {
      const {registration} = await import(moduleUrl);
      const installer = registration();
      if (action === "skip") {
        writeFileSync(deferred,"1",{mode:0o600});
        info.deferred = true;
      } else if (action === "install") {
        if (publisher || source) throw Error("Busy");
        installer.install(expected);
        rmSync(deferred,{force:true});
        info.deferred = false;
      } else if (action === "remove") {
        if (publisher || source) throw Error("Busy");
        installer.remove();
      } else if (action !== "check") throw Error("Unknown action");
      return {...info,state:installer.inspect()};
    } catch (err) {
      console.error("AsoboLink registration:", err.message);
      return {...info,state:"error"};
    }
  });
  const configPath = join(app.getPath("userData"), "share-capture.json");
  let settings = captureSettings(), saveTimer;
  try { settings = captureSettings(JSON.parse(readFileSync(configPath, "utf8"))); } catch {}
  handle("settings", () => settings);
  handle("configure", value => {
    settings = captureSettings(value);
    publisher?.configure(settings);
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => writeFile(configPath, JSON.stringify(settings), {mode:0o600}, () => {}), 100);
    return settings;
  });
  handle("list", async () => (await findWindows(candidates)).map(({ id, name }) => ({ id, name })));
  // Match the id only. Some games keep changing their title, and the player
  // checks the preview before anything is shared.
  handle("select", async id => {
    if (publisher || source) throw new Error("Close the existing preview first");
    const pick = ++picks;
    const target = await findWindows(candidates, String(id));
    if (pick !== picks) throw new Error("Selection cancelled");
    selected = target;
    if (!selected) throw new Error("Window closed");
  });
  handle("start", async name => {
    if (!source || publisher) throw new Error("No preview");
    const title = cleanTitle(name) || "Game";
    const live = publisher = new WindowSession(title);
    live.configure(settings);
    await live.start();
    if (publisher !== live) throw Error("Sharing stopped");
    return live.id;
  });
  handle("poll", id => publisher?.id === id ? publisher.poll() : null);
  handle("submit", (id, sample) => {
    if (!publisher || publisher.id !== id) throw new Error("Sharing stopped");
    try { publisher.submit(sample); return null; }
    catch (err) { publisher.fail(err.message); return publisher.packet.captureError; }
  });
  handle("failure", (id, code) => {
    if (publisher?.id === id) publisher.fail(code);
  });
  handle("present", async id => {
    const original = source;
    if (!original || publisher?.id !== id) return false;
    const found = await findWindows(candidates, original.id);
    return original === source && !!found;
  });
  handle("stop", reset);
  wc.on("render-process-gone", () => reset("renderer_gone"));
  wc.on("did-start-navigation", () => reset("navigation"));
  win.on("closed", () => {
    reset("window_closed");
    for (const channel of channels) ipcMain.removeHandler(channel);
    session.setDisplayMediaRequestHandler(null);
    session.setPermissionRequestHandler(null);
    session.setPermissionCheckHandler(null);
    window = undefined;
  });
  void win.loadURL(page);
}

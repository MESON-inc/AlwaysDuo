import {legalAccess,revision} from "./legal.js";
import {authFailure} from "./auth-errors.js";
import {strings} from "./i18n.js";
import { connections, relayOrigin } from "./connections.js";
import { origin, environment } from "./relay-config.js";
import { displayTitle } from "./environment.js";
import { cliInstaller } from "./cli-install.js";
import { screenGuide, needsScreenAccess } from "./screen-guide.js";
import { app, Menu, MenuItem, nativeImage, screen, systemPreferences, dialog, shell, clipboard, safeStorage, BrowserWindow, desktopCapturer, ipcMain } from "electron";
import { existsSync, readFileSync, writeFile, writeFileSync, rmSync } from "node:fs";
import { captureSettings, cleanTitle } from "./settings.js";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { WindowSession } from "./session.js";
import { announceWindow, forgetWindow } from "./shared-window.js";
import { findWindows } from "./windows.js";

let window;
export function openShareWindow(folder) {
  if (window && !window.isDestroyed()) {
    if (window.isMinimized()) window.restore();
    window.show();
    return;
  }
  const page = pathToFileURL(join(folder, "index.html")).href;
  const title = displayTitle(environment);
  const win = window = new BrowserWindow({
    title, width: 1080, height: 716, minWidth: 840, minHeight: 600,
    backgroundColor: "#f0f0f0", autoHideMenuBar: true,
    webPreferences: {
      preload: join(folder, "preload.cjs"), sandbox: true, contextIsolation: true,
      nodeIntegration: false, backgroundThrottling: false, spellcheck: false, partition: "persist:alwaysduo",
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
  const accounts=environment==="dev" || environment==="prod";
  const links=connections({environment,folder:app.getPath("userData"),storage:safeStorage,clipboard,
    confirmDebug:environment!=="dev"?undefined:async(action,lang)=>{
      const t=strings[lang];
      const {response}=await dialog.showMessageBox(win,{
        type:"warning",title:t.debugTitle,message:t[action],
        detail:action==="debugGuest"?t.debugGuestWarning:t.debugUsageWarning,
        buttons:[t.googleCancel,t[action]],defaultId:0,cancelId:0,noLink:true
      });
      return response===1 && !win.isDestroyed() && !publisher && !source && !selected;
    },
    openGoogle:accounts?url=>shell.openExternal(url):undefined,
    focused:()=>!win.isDestroyed() && win.isFocused(),origin:relayOrigin(origin)});
  const cli=cliInstaller({folder:join(folder,"../../skill/alwaysduo-play-together")});
  function reset(reason="user_stop") {
    ++picks;
    source = selected = null;
    const previous = publisher;
    publisher = null;
    if (previous) forgetWindow();
    links.stop();
    try { previous?.close(reason); }
    catch (err) { console.error("AlwaysDuo session cleanup:", err.message); }
  }
  async function candidates() {
    const self = win.getMediaSourceId();
    const sources = await desktopCapturer.getSources({ types: ["window"], thumbnailSize: { width: 0, height: 0 } });
    return sources.filter(s => s.id.startsWith("window:") && s.id !== self && s.name && !/^AlwaysDuo(?: DEV| PROD| LOCAL)?$/.test(s.name));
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

  const legal=legalAccess(folder,app.getPath("userData"),environment,path=>shell.openPath(path));
  const channels = [];
  function handle(name, fn) {
    const channel = "alwaysduo:" + name;
    channels.push(channel);
    ipcMain.handle(channel, (event, ...args) => {
      if (!trusted(event.senderFrame)) throw new Error("Unexpected share request");
      if(!legal.accepted() && !["environment","legalStatus","legalOpen","legalAccept"].includes(name))
        throw new Error("Agreement required");
      return fn(...args);
    });
  }
  handle("legalStatus",()=>({revision,accepted:legal.accepted()}));
  handle("legalOpen",(doc,lang)=>legal.open(doc,lang));
  handle("legalAccept",version=>win.isFocused() && legal.accept(version));
  let installing=false;
  const guide=screenGuide({app,BrowserWindow,nativeImage,screen,shell,systemPreferences},environment,folder,
    ()=>!win.isDestroyed() && !source && !selected && !publisher && !installing);
  // Keep the guide reachable after a grant without exposing DEV diagnostics.
  if(guide && environment==="prod"){
    const menu=Menu.getApplicationMenu();
    const appMenu=menu?.items[0]?.submenu;
    if(appMenu && !menu.getMenuItemById("screen-guide")){
      const lang=app.getLocale().startsWith("ja")?"ja":"en";
      const item=new MenuItem({id:"screen-guide",label:strings[lang].guidePreview,
        click:()=>void guide.show(lang).catch(()=>{})});
      appMenu.insert(1,item);
      appMenu.on("menu-will-show",()=>{item.enabled=!source && !selected && !publisher && !installing});
      Menu.setApplicationMenu(menu);
    }
  }
  handle("cli",async(action,expected)=>{
    if(installing || publisher || source || selected)return {state:"busy"};
    installing=true;
    try{return await cli.request(action,expected)}finally{installing=false}
  });
  handle("connection",async(action,data)=>{
    if(action==="guideStatus" && data===undefined){
      if(!guide)return null;
      const status=systemPreferences.getMediaAccessStatus("screen");
      return needsScreenAccess(status)?"needed":status;
    }
    if(action==="screenGuide")return !!guide && win.isFocused() && guide.show(data);
    if(action==="screenAccess"){
      if(environment!=="dev" || process.platform!=="darwin")return null;
      return systemPreferences.getMediaAccessStatus("screen");
    }
    if(action==="googleDeleteAccount" && (environment!=="dev" || data!==undefined))return null;
    if((publisher || source || selected) && !(accounts && action==="usage"))return null;
    try{return await links.manage(action,data)}catch(error){return authFailure(action,error)}
  });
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
      console.error("AlwaysDuo registration:", err.message);
      return {...info,state:"error"};
    }
  });
  const configPath = join(app.getPath("userData"), "share-capture.json");
  let settings = captureSettings(), saveTimer;
  try { settings = captureSettings(JSON.parse(readFileSync(configPath, "utf8"))); } catch {}
  handle("environment", () => environment);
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
    if (publisher || source || installing) throw new Error("Close the existing preview first");
    const pick = ++picks;
    const target = await findWindows(candidates, String(id));
    if (pick !== picks) throw new Error("Selection cancelled");
    guide?.close();
    selected = target;
    if (!selected) throw new Error("Window closed");
  });
  handle("start", async (name,target) => {
    if (!source || publisher) throw new Error("No preview");
    const title = cleanTitle(name) || "Game";
    const live = publisher = new WindowSession(title);
    live.configure(settings);
    try { await links.start(live,target); }
    catch { if(publisher===live)reset("ipc_error"); throw Error("Connection failed"); }
    if (publisher !== live) throw Error("Sharing stopped");
    if (process.platform === "win32") announceWindow(source.id, live.id);
    return live.id;
  });
  handle("poll", id => {
    if(publisher?.id!==id)return null;
    const remote=links.state();
    if(remote && !["opening","paired"].includes(remote.status)){
      reset("user_stop");
      return remote.reason==="daily_limit"?{remote:"daily_limit"}:null;
    }
    const sample=publisher.poll();
    return remote ? {...sample,remote:remote.status,lastReceived:remote.lastImageAt,firstRequestAt:remote.firstRequestAt} : sample;
  });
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
    guide?.close();
    reset("window_closed");
    for (const channel of channels) ipcMain.removeHandler(channel);
    session.setDisplayMediaRequestHandler(null);
    session.setPermissionRequestHandler(null);
    session.setPermissionCheckHandler(null);
    window = undefined;
  });
  void win.loadURL(page);
}

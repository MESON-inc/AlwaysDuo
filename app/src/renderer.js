import {consent} from "./consent.js";
import { usageClock, timeLabel } from "./usage-clock.js";
import { displayTitle, environmentBadge, sharingAction } from "./environment.js";
import { drawLandscape } from "./scenery.js";
import { hub } from "./hub.js";
import { setup } from "./setup.js";
import { WindowHistory, current, fit } from "./grid.js";
import { captureSettings, cleanTitle, presets } from "./settings.js";
import { put, startLanguage } from "./i18n.js";

const ui = Object.fromEntries([...document.querySelectorAll("[id]")].map(el => [el.id, el]));
const bridge = window.share;
const environment = await bridge.environment();
document.title = displayTitle(environment);
document.body.setAttribute("data-environment",environment);
const badgeKey = environmentBadge(environment);
if (badgeKey) {
  for (const label of [ui.buildLabel,ui.hubLabel,ui.accountEnv]) put(label,badgeKey);
}
let recipient,account;
let stream, session, timer, generation = 0;

let settings = captureSettings();
let constraints = Promise.resolve();
function adjustTrack() {
  const track = stream?.getVideoTracks()[0];
  if (!track?.applyConstraints) return;
  // Never reopen getDisplayMedia. Keep the original resolution for a one-off detailed view.
  constraints = constraints.then(async () => {
    if (stream?.getVideoTracks()[0] !== track || track.readyState !== "live") return;
    const fps = settings.fps;
    try {
      await track.applyConstraints({frameRate:{ideal:fps,max:fps}, width:{max:1280},height:{max:1280}});
    } catch {
      if (stream?.getVideoTracks()[0] === track)
        notice("fpsFixed", true);
    }
  });
}
function configure(next, save=true) {
  const previous = settings;
  settings = captureSettings(next);
  for (const id of Object.keys(presets)) ui[id].setAttribute("aria-pressed", String(settings.preset === id));
  ui.context.checked = settings.contextSeconds > 0;
  ui.edge.value = settings.longEdge;
  ui.fps.value = settings.fps;
  ui.interval.value = settings.recommendedIntervalMs/1000;
  put(ui.presetLabel, settings.preset);
  put(ui.profile, "profile", {custom:settings.preset === "custom", edge:settings.longEdge,
    fps:settings.fps, seconds:settings.recommendedIntervalMs/1000});
  if (save) void bridge.configure(settings).catch(()=>notice("settingsFailed",true));
  if (previous.fps !== settings.fps) adjustTrack();
}
function measure(ms, receivedAt) {
  put(ui.last, "lastCapture", receivedAt);
  put(ui.measured, "measured", ms);
}

let noticeKey;
function notice(key, error = false, value) {
  noticeKey=key;
  ui.notice.classList.toggle("error", error);
  put(ui.notice, key, value);
}

let phase, exhausted=false;
function updateAction() {
  const picking=phase==="pick";
  const login=exhausted && picking && !ui.guestOptions.hidden;
  if(ui.limitLogin)ui.limitLogin.hidden=!login;
  ui.action.hidden=login;
  ui.action.disabled=phase==="loading" || (exhausted && phase!=="live") ||
    (picking && (!ui.recipient.value || !ui.windows.value));
}
const clock=(environment==="dev" || environment==="prod") && ui.timeLeft ? usageClock(()=>account.readUsage(),ms=>{
  ui.timeLeft.hidden=ms==null;
  if(ms!=null){
    const [key,value,tone]=timeLabel(ms);
    put(ui.timeLeftText,key,value);
    ui.timeLeft.dataset.tone=tone;
  }
  if(noticeKey==="dailyLimit" && ms>0)notice("pickWindow");
  exhausted=ms===0;
  updateAction();
}) : null;
if(clock){
  window.addEventListener("focus",()=>{
    if(ui.account.open)void account?.refreshUsage();
    else void clock.sync();
  });
  ui.limitLogin.onclick=()=>ui.accountButton.onclick();
}

function mode(next) {
  phase=next;
  const picking = phase === "pick";
  const live = phase === "live";
  document.body.setAttribute("data-phase",phase);
  document.body.classList.toggle("live", live);
  ui.manage.disabled = ui.accountButton.disabled = !picking;
  if(ui.recipient)ui.recipient.disabled=!picking;
  ui.stats.hidden = !live;
  put(ui.status, { pick: "phasePick", loading: "phaseLoading", preview: "phasePreview", live: "phaseLive" }[phase]);
  if(guideEnabled && !picking)ui.screenGuide.hidden=true;
  ui.preview.hidden = !stream;
  ui.empty.hidden = !!stream;
  ui.refresh.disabled = ui.windows.disabled = !picking;
  ui.title.disabled = live || phase === "loading" || !ui.windows.value;
  ui.cancel.hidden = phase !== "preview" && phase !== "loading";
  ui.manage.classList.toggle("suggested",picking && !ui.recipient.value);
  const kind=recipient?.()?.kind;
  const local=kind==="local" || kind==="cli";
  if(local && noticeKey==="dailyLimit")notice("pickWindow");
  clock?.show(!account || account.expired() || ui.accountButton.hidden || document.body.classList.contains("setup") || local
    ? null : ui.guestOptions.hidden?"free":"guest");
  updateAction();
  put(ui.action, live ? "stopSharing" : stream ? sharingAction(environment,recipient?.()?.kind) : "openPreview");
}

const guideEnabled=["dev","prod"].includes(environment) && !!ui.screenGuide;
async function checkScreenAccess(gen){
  if(!guideEnabled)return;
  const status=await bridge.connection("guideStatus").catch(()=>null);
  if(gen!==generation || phase!=="pick")return;
  ui.screenGuide.hidden=status!=="needed";
  if(status==="needed")notice("guideNeeded");
  if(status==="restricted")notice("screenRestricted",true);
}
if(guideEnabled){
  ui.screenGuide.onclick=async()=>{
    const gen=generation;
    const opened=await bridge.connection("screenGuide",document.documentElement.lang).catch(()=>false);
    if(!opened && gen===generation && phase==="pick")notice("guideFallback",true,environment==="dev"?"AlwaysDuo DEV":"AlwaysDuo");
  };
  window.addEventListener("focus",async()=>{
    if(phase!=="pick" || ui.screenGuide.hidden || ui.refresh.disabled)return;
    const gen=generation;
    const status=await bridge.connection("guideStatus").catch(()=>null);
    if(status==="granted" && gen===generation && phase==="pick")await refresh();
  });
}

async function refresh(installed=false) {
  const gen = ++generation;
  ui.title.value = "";
  const placeholder = new Option("", "");
  put(placeholder, "choose");
  ui.windows.replaceChildren(placeholder);
  mode("pick");
  ui.refresh.disabled = true;
  if(guideEnabled)ui.screenGuide.hidden=true;
  notice("listing");
  try {
    const choices = await bridge.list();
    if (gen !== generation) return;
    for (const { name, id } of choices) ui.windows.add(new Option(name, id));
    notice(!choices.length ? "noWindows" : installed ? "pickAfterInstall" : "pickWindow");
  } catch {
    if(gen===generation)notice("listFailed", true);
  } finally {
    if (gen === generation){
      ui.refresh.disabled = false;
      await checkScreenAccess(gen);
    }
  }
}

async function reset(message, error = false, reason = "user_stop") {
  ++generation;
  clearTimeout(timer);
  session = null;
  measure(null);
  stream?.getTracks().forEach(track => track.stop());
  stream = null;
  ui.preview.srcObject = null;
  ui.windows.value = "";
  ui.title.value = "";
  mode("pick");
  const closed = bridge.stop(reason);
  clock?.stop(message==="dailyLimit");
  notice(message, error);
  await closed;
}

function previewMessage(){return recipient?.()?.kind==="cloud"?"cloudPreview":"previewReady"}
async function preview() {
  const gen = ++generation;
  const option = ui.windows.selectedOptions[0];
  mode("loading");
  notice("opening");
  try {
    await bridge.select(option.value);
    if (gen !== generation) return;
    const result = await navigator.mediaDevices.getDisplayMedia({
      video: { frameRate: { ideal: settings.fps, max: settings.fps }, width: { ideal: 1280, max: 1280 }, height: { ideal: 1280, max: 1280 } },
      audio: false,
    });
    if (gen !== generation) { result.getTracks().forEach(track => track.stop()); return; }
    stream = result;
    const [track] = stream.getVideoTracks();
    const lost = () => {
      if (gen === generation) void reset("trackEnded", true, "track_ended");
    };
    track.addEventListener("ended", lost);
    track.addEventListener("mute", () => {
      if (gen === generation) notice("paused", true);
    });
    track.addEventListener("unmute", () => {
      if (gen === generation) notice(session ? "resumed" : previewMessage());
    });
    ui.preview.srcObject = stream;
    mode("loading");
    await ui.preview.play();
    if (gen !== generation) return;
    if (track.readyState !== "live") return lost();
    mode("preview");
    notice(previewMessage());
  } catch {
    if (gen === generation){
      await reset("previewFailed", true);
      if(noticeKey==="previewFailed")await checkScreenAccess(generation);
    }
  }
}

async function begin() {
  const gen = generation;
  mode("loading");
  const history = new WindowHistory();
  try {
    const target=recipient?.();
    if(!target)return reset("chooseHint",true);
    const id = await bridge.start(ui.title.value,target);
    if (gen !== generation) return;
    session = id;
    mode("live");
    let connecting=target?.kind==="cloud";
    notice(connecting?"connecting":"live");
    const [track] = stream.getVideoTracks();
    let failures = 0;
    async function sample() {
      if (session !== id) return;
      let reason = "capture_error";
      try {
        const request = await bridge.poll(id);
        if (session !== id) return;
        if(request?.remote==="daily_limit")return reset("dailyLimit",true);
        if(!request && target?.kind==="cloud")return reset("cloudEnded",true);
        if(connecting && request?.remote==="paired"){connecting=false;notice("live")}
        clock?.start(request?.firstRequestAt);
        measure(request?.actualIntervalMs,request?.lastReceived);
        const video = ui.preview;
        if (!request || track.readyState !== "live")
          return reset("ended", true, "track_ended");
        if (track.muted || video.readyState < 2 || !video.videoWidth || !video.videoHeight) {
          reason = track.muted ? "muted" : "video_unavailable";
          throw Error(reason);
        }
        const at = Date.now();
        const [width, height] = fit(video.videoWidth, video.videoHeight, request.longEdge ?? settings.longEdge);
        history.sample(video, at);
        const [view, sheet] = await Promise.all([
          !request.look ? null : request.context ? history.context(video, at, width, height) :
            current(video, width, height).then(photo=>({photo})),
          request.grid ? history.sheet(at, request.grid.ms) : null,
        ]);
        if (session !== id) return;
        if (track.muted || track.readyState !== "live") { reason = "muted"; throw Error(reason); }
        const failed = await bridge.submit(id, { at, width, height, ...view, sheet, frame:history.counter });
        if (session !== id) return;
        if (failed) { reason = failed; throw Error(failed); }
        if (failures) notice("resumed");
        failures = 0;
        if (session === id) timer = setTimeout(sample, Math.max(1, 1000 / settings.fps - (Date.now() - at)));
      } catch {
        if (session !== id) return;
        if (!["sample_stale","sample_invalid","jpeg_invalid"].includes(reason))
          await bridge.failure(id, reason).catch(()=>{});
        if (session !== id) return;
        failures++;
        if (failures === 4 || failures === 8) {
          const present = await bridge.present(id).catch(()=>true);
          if (session !== id) return;
          if (!present) return reset("windowGone", true, "source_lost");
        }
        if (failures >= 12)
          return reset("gaveUp", true, "retry_timeout");
        notice("retrying", true, {reason, failures});
        timer = setTimeout(sample, Math.min(800, 200 * failures));
      }
    }
    void sample();
  } catch {
    if (gen === generation) await reset("startFailed", true, "ipc_error");
  }
}

ui.refresh.onclick = () => refresh();
ui.recipient.onchange = () => { if(!stream && !session)mode("pick"); };
ui.windows.onchange = () => {
  const title = ui.windows.value ? ui.windows.selectedOptions[0].textContent : "";
  ui.title.value = cleanTitle(title);
  mode("pick");
  notice(ui.title.value ? "titleReady" : "titleEmpty");
};
ui.action.onclick = () => {
  if(session)return reset("stopped");
  if(!recipient?.())return stream ? reset("chooseHint",true) : ui.manage.onclick();
  return stream ? begin() : preview();
};
ui.cancel.onclick = () => reset("pickAnother");
for (const [id,preset] of Object.entries(presets)) ui[id].onclick = () => configure({...settings,...preset});
function showContextNote(show) {
  ui.contextNote.hidden = !show;
  ui.contextInfo.setAttribute("aria-expanded",String(show));
}
ui.contextInfo.onclick = () => showContextNote(ui.contextNote.hidden);
ui.context.onchange = () => {
  configure({...settings,contextSeconds:ui.context.checked ? 5 : 0});
  showContextNote(ui.context.checked);
};
for (const field of [ui.edge,ui.fps,ui.interval]) field.onchange = () => {
  const clamp = el => el.value ? Math.max(+el.min, Math.min(+el.max, Math.round(+el.value))) : NaN;
  if (!field.value || !Number.isFinite(+field.value)) return configure(settings,false);
  configure({...settings,longEdge:clamp(ui.edge),fps:clamp(ui.fps),recommendedIntervalMs:clamp(ui.interval)*1000});
};
ui.tune.onclick=()=>{
  showContextNote(false);
  ui.options.showModal();
  ui.optionsTitle.focus();
};
ui.closeOptions.onclick=()=>ui.options.close();
ui.defaults.onclick=()=>configure(captureSettings());
startLanguage(ui.language);
drawLandscape(ui.empty);
const justAgreed=await consent(ui,bridge);
configure(await bridge.settings().catch(()=>null),false);
const manager=await hub(ui,bridge,justAgreed);
({current:recipient,account}=manager);
await setup(ui,bridge,refresh);
if(environment==="dev" && ui.debugMenu){
  const {debugMenu}=await import("./debug-window.js");
  debugMenu(ui,bridge,async action=>{
    if(action==="debugGuest")await manager.accountChanged();
    if(action==="debugWelcome" || action==="debugGuest"){
      document.body.classList.add("setup");
      ui.firstConnection.hidden=true;
      ui.welcomePage.hidden=false;
      mode("pick");
      (ui.guestOptions.hidden?ui.install:ui.startGuest).focus();
    }else await clock?.sync();
  });
}

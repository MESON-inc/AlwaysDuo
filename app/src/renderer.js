import { drawLandscape } from "./scenery.js";
import { setup } from "./setup.js";
import { WindowHistory, current, fit } from "./grid.js";
import { captureSettings, presets } from "./settings.js";
import { put, startLanguage } from "./i18n.js";

const ui = Object.fromEntries([...document.querySelectorAll("[id]")].map(el => [el.id, el]));
const bridge = window.share;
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
  put(ui.profile, "profile", {custom:settings.preset === "custom", edge:settings.longEdge,
    fps:settings.fps, seconds:settings.recommendedIntervalMs/1000});
  if (save) void bridge.configure(settings).catch(()=>notice("settingsFailed",true));
  if (previous.fps !== settings.fps) adjustTrack();
}
function measure(ms, receivedAt) {
  put(ui.last, "lastCapture", receivedAt);
  put(ui.measured, "measured", ms);
}

function notice(key, error = false, value) {
  ui.notice.classList.toggle("error", error);
  put(ui.notice, key, value);
}

function mode(phase) {
  const picking = phase === "pick";
  const live = phase === "live";
  document.body.setAttribute("data-phase",phase);
  document.body.classList.toggle("live", live);
  ui.manage.disabled = !picking;
  ui.stats.hidden = !live;
  put(ui.status, { pick: "phasePick", loading: "phaseLoading", preview: "phasePreview", live: "phaseLive" }[phase]);
  ui.preview.hidden = !stream;
  ui.empty.hidden = !!stream;
  ui.refresh.disabled = ui.windows.disabled = !picking;
  ui.title.disabled = live || phase === "loading" || !ui.windows.value;
  ui.cancel.hidden = phase !== "preview" && phase !== "loading";
  ui.action.disabled = phase === "loading" || (picking && !ui.windows.value);
  put(ui.action, live ? "stopSharing" : stream ? "startSharing" : "openPreview");
}

async function refresh(installed=false) {
  const gen = ++generation;
  ui.title.value = "";
  const placeholder = new Option("", "");
  put(placeholder, "choose");
  ui.windows.replaceChildren(placeholder);
  mode("pick");
  ui.refresh.disabled = true;
  notice("listing");
  try {
    const choices = await bridge.list();
    if (gen !== generation) return;
    for (const { name, id } of choices) ui.windows.add(new Option(name, id));
    notice(!choices.length ? "noWindows" : installed ? "pickAfterInstall" : "pickWindow");
  } catch {
    notice("listFailed", true);
  } finally {
    if (gen === generation) ui.refresh.disabled = false;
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
  notice(message, error);
  await closed;
}

async function preview() {
  const gen = ++generation;
  const option = ui.windows.selectedOptions[0];
  mode("loading");
  notice("opening");
  try {
    await bridge.select(option.value, option.textContent);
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
      if (gen === generation && !session) notice("resumedPreview");
    });
    ui.preview.srcObject = stream;
    mode("loading");
    await ui.preview.play();
    if (gen !== generation) return;
    if (track.readyState !== "live") return lost();
    mode("preview");
    notice("previewReady");
  } catch {
    if (gen === generation) await reset("previewFailed", true);
  }
}

async function begin() {
  const gen = generation;
  mode("loading");
  const history = new WindowHistory();
  try {
    const id = await bridge.start(ui.title.value);
    if (gen !== generation) return;
    session = id;
    mode("live");
    notice("live");
    const [track] = stream.getVideoTracks();
    let failures = 0;
    async function sample() {
      if (session !== id) return;
      let reason = "capture_error";
      try {
        const request = await bridge.poll(id);
        if (session !== id) return;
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
ui.windows.onchange = () => {
  const title = ui.windows.value ? ui.windows.selectedOptions[0].textContent : "";
  ui.title.value = title.replace(/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g, " ")
    .trim().slice(0, 100).replace(/[\ud800-\udbff]$/, "");
  mode("pick");
  notice(ui.title.value ? "titleReady" : "titleEmpty");
};
ui.action.onclick = () => session ? reset("stopped") : stream ? begin() : preview();
ui.cancel.onclick = () => reset("pickAnother");
for (const [id,preset] of Object.entries(presets)) ui[id].onclick = () => configure({...settings,...preset});
ui.context.onchange = () => configure({...settings,contextSeconds:ui.context.checked ? 5 : 0});
for (const field of [ui.edge,ui.fps,ui.interval]) field.onchange = () => {
  const clamp = el => el.value ? Math.max(+el.min, Math.min(+el.max, Math.round(+el.value))) : NaN;
  if (!field.value || !Number.isFinite(+field.value)) return configure(settings,false);
  configure({...settings,longEdge:clamp(ui.edge),fps:clamp(ui.fps),recommendedIntervalMs:clamp(ui.interval)*1000});
};
ui.tune.onclick=()=>ui.options.showModal();
ui.closeOptions.onclick=()=>ui.options.close();
ui.defaults.onclick=()=>configure(captureSettings());
startLanguage(ui.language);
drawLandscape(ui.empty);
configure(await bridge.settings().catch(()=>null),false);
await setup(ui,bridge,refresh);

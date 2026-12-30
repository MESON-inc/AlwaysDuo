import { draw, sheet, LENGTH, RETRY } from "./scene.js";

const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
const $ = id => document.getElementById(id);

// Pictures shown the way the AI receives them. data-times lists the moments.
for (const canvas of document.querySelectorAll("[data-times]"))
  sheet(canvas, JSON.parse(canvas.dataset.times), Number(canvas.dataset.columns ?? 1), Number(canvas.dataset.anchor ?? .5));

// The sample in the app: play, fall, ask why, try again.
const game = $("game"), lines = [...document.querySelectorAll("[data-from]")];
let time = still ? 10 : 0, playing = !still, seen = true, last;

function show() {
  draw(game, time, .45, true);
  for (const line of lines) line.classList.toggle("on", time >= line.dataset.from);
  const cuts = [time, LENGTH - time, Math.abs(time - RETRY)];
  game.style.opacity = Math.min(1, ...cuts.map(s => s / .35));
}
function resize() {
  const ratio = Math.min(devicePixelRatio, 2);
  game.width = game.clientWidth * ratio;
  game.height = game.clientHeight * ratio;
  show();
}
function step(now) {
  if (!playing || !seen) { last = undefined; return; }
  time = (time + Math.min((now - (last ?? now)) / 1000, .1)) % LENGTH;
  last = now;
  show();
  requestAnimationFrame(step);
}
function start() { if (last === undefined) requestAnimationFrame(step); }

const toggle = $("toggle");
const label = () => { toggle.textContent = playing ? toggle.dataset.pause : toggle.dataset.play; };
toggle.onclick = () => { playing = !playing; label(); if (playing) start(); };
label();
new ResizeObserver(resize).observe(game);
new IntersectionObserver(([entry]) => { seen = entry.isIntersecting; if (seen && playing) start(); }).observe(game);

for (const button of document.querySelectorAll("[data-copy]")) {
  const text = button.textContent;
  button.onclick = async () => {
    const prompt = $("prompt");
    try {
      await navigator.clipboard.writeText(prompt.innerText.trim());
      $("copied").textContent = button.textContent = button.dataset.copy;
      setTimeout(() => { button.textContent = text; $("copied").textContent = ""; }, 4000);
    } catch {
      // Copying can be blocked. Select the text so the visitor can copy it.
      prompt.scrollIntoView({block: "center"});
      getSelection().selectAllChildren(prompt);
    }
  };
}

// The link to the manual steps also opens them.
document.querySelector('a[href="#self"]').addEventListener("click", () => { $("self").open = true; });

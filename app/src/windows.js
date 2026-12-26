import { setTimeout as sleep } from "node:timers/promises";

// Chromium leaves out a window that does not answer within about 50 ms. A busy
// game or the Unity editor misses that often, so one list proves nothing.
// Merge several lists. With an id, stop as soon as that window is seen.
export async function findWindows(read, id, passes = 5, gap = 20) {
  const found = new Map();
  for (let i = 0; i < passes; i++) {
    if (i) await sleep(gap);
    for (const item of await read()) found.set(item.id, item);
    if (id && found.has(id)) break;
  }
  return id ? found.get(id) : [...found.values()];
}

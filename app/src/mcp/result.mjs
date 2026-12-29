import { finalizeWatch } from "../../../skill/alwaysduo-play-together/scripts/window-watch.mjs";

export const text = value => ({type:"text", text:JSON.stringify(value)});

export function result(value) {
  // Never open a path supplied by a game. Only JPEG buffers from the
  // selected window or authenticated IPC become MCP image blocks.
  const parts = [];
  if (value.image) {
    const {jpeg, instruction, ...meta} = value.image;
    if (!Buffer.isBuffer(jpeg)) throw Error("Expected IPC JPEG");
    value.image = meta;
    if (meta.timeline || meta.columns) meta.instruction = instruction;
    parts.push({type:"image", mimeType:"image/jpeg", data:jpeg.toString("base64")});
  }
  finalizeWatch(value);
  if (!value.image) parts.length = 0;
  return {content:[text(value), ...parts]};
}

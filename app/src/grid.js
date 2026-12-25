// One canvas per retained sample, reused after expiry. No JPEG compression while
// the companion is idle. Frame numbers refer to samples, not engine frame IDs.
export function fit(width, height, limit) {
  const scale = Math.min(1, limit / Math.max(width, height));
  return [Math.max(1, Math.round(width * scale)), Math.max(1, Math.round(height * scale))];
}

function draw(canvas, source, width, height) {
  if (canvas.width !== width) canvas.width = width;
  if (canvas.height !== height) canvas.height = height;
  canvas.getContext("2d", { alpha: false }).drawImage(source, 0, 0, width, height);
}

export async function encode(canvas) {
  const blob = await new Promise(resolve => canvas.toBlob(resolve, "image/jpeg", 0.86));
  if (!blob) throw new Error("JPEG conversion failed");
  return new Uint8Array(await blob.arrayBuffer());
}

export class WindowHistory {
  frames = [];
  counter = 0;

  sample(video, at) {
    const [width, height] = fit(video.videoWidth, video.videoHeight, 384);
    let canvas;
    while (this.frames.length && (this.frames.length >= 151 || this.frames[0].at < at - 15000))
      canvas = this.frames.shift().canvas;
    canvas ??= document.createElement("canvas");
    draw(canvas, video, width, height);
    this.frames.push({ canvas, at, frame: ++this.counter });
  }

  select(end, ms) {
    const cells = [];
    const tolerance = Math.min(250, Math.ceil(ms / 16));
    let last = 0;
    for (let i = 0; i < 9; i++) {
      const target = end - ms + Math.round(ms * i / 8);
      let best, distance = tolerance + 1;
      for (const item of this.frames) {
        if (item.frame <= last || item.at < end - ms || item.at > end) continue;
        const delta = Math.abs(item.at - target);
        if (delta < distance) { best = item; distance = delta; }
      }
      if (!best) continue;
      last = best.frame;
      cells.push({ ...best, cell: i + 1 });
    }
    return cells;
  }

  // The bottom panel always has the full configured size. A separate top
  // strip uses only already captured history and never delays for future frames.
  async context(video, at, width, height) {
    const cells = [];
    const tile = Math.floor(width / 3), strip = Math.floor(height / 3);
    if (tile && strip) {
      for (let i=0; i<3; i++) {
        const target = at - Math.round(5000*(3-i)/3);
        const item = this.frames.reduce((best,f) => {
          const delta = Math.abs(f.at-target);
          if (f.at < at-5000 || f.at >= at || delta > 550) return best;
          return !best || delta < Math.abs(best.at-target) ? f : best;
        }, null);
        if (item) cells.push({...item,cell:i+1});
      }
    }
    if (!cells.length) return {photo:await current(video,width,height)};
    const canvas = document.createElement("canvas");
    canvas.width=width; canvas.height=height+strip;
    const ctx=canvas.getContext("2d",{alpha:false});
    ctx.fillStyle="#080a0e"; ctx.fillRect(0,0,width,canvas.height);
    for (const {canvas:src,cell} of cells) {
      const scale=Math.min(tile/src.width,strip/src.height);
      const w=src.width*scale, h=src.height*scale;
      ctx.drawImage(src,(cell-1)*tile+(tile-w)/2,(strip-h)/2,w,h);
    }
    ctx.drawImage(video,0,strip,width,height);
    return {photo:await encode(canvas), timeline:{stripHeight:strip,
      cells:cells.map(({cell,frame,at:time})=>({cell,frame,offsetMs:time-at}))}};
  }

  async sheet(end, ms) {
    const selected = this.select(end, ms);
    const cells = selected.map(({ cell, frame, at }) => ({ cell, frame, at }));
    if (cells.length < 2) return { cells, width: 0, height: 0 };
    const { width: w, height: h } = selected.at(-1).canvas;
    const canvas = document.createElement("canvas");
    canvas.width = w * 3;
    canvas.height = h * 3;
    const ctx = canvas.getContext("2d", { alpha: false });
    ctx.fillStyle = "#080a0e";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    for (const { cell, canvas: source } of selected) {
      const scale = Math.min((w - 2) / source.width, (h - 2) / source.height);
      const width = source.width * scale, height = source.height * scale;
      ctx.drawImage(source, (cell - 1) % 3 * w + (w - width) / 2,
        Math.floor((cell - 1) / 3) * h + (h - height) / 2, width, height);
    }
    return { cells, width: canvas.width, height: canvas.height, photo: await encode(canvas) };
  }
}

export function current(video, width, height) {
  const canvas = document.createElement("canvas");
  draw(canvas, video, width, height);
  return encode(canvas);
}

// The renderer owns the selected track and history. Requests never select a
// window, synthesize input or supply a path. One bounded request per socket.
import { captureSettings } from "./settings.js";
import { createHmac, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import { createServer } from "node:net";
import { appendFileSync, mkdirSync, readdirSync, rmdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { isAbsolute, join } from "node:path";
import { execFileSync } from "node:child_process";

function secureDirectory(path) {
  mkdirSync(path, { mode: 0o700 });
  if (process.platform !== "win32") return;
  // Node's Unix mode bits do not restrict Windows ACLs. No shell or user names.
  const system = join(process.env.SystemRoot, "System32");
  const run = (exe, args) => execFileSync(join(system, exe), args, { windowsHide: true, encoding: "utf8" });
  const sid = run("whoami.exe", ["/user","/fo","csv","/nh"]).match(/S-1-\d+(?:-\d+)+/i)?.[0];
  if (!sid) throw Error("No user SID");
  run("icacls.exe", [path, "/inheritance:r", "/grant:r", "*"+sid+":(OI)(CI)F"]);
}

function jpeg(data) {
  if (!(data instanceof Uint8Array) || data.length < 4 || data.length > 8388608 ||
      data[0] !== 255 || data[1] !== 216 || data.at(-2) !== 255 || data.at(-1) !== 217)
    throw Error("jpeg_invalid");
  return data;
}

const codes = new Set(["started","recovered","muted","video_unavailable","capture_error",
  "sample_stale","jpeg_invalid","sample_invalid","track_ended","user_stop","window_closed",
  "navigation","renderer_gone","ipc_error","image_io_failed","source_lost","retry_timeout","cleanup_failed"]);

export const sessionsRoot = () => process.env.ALWAYSDUO_SESSIONS || join(homedir(), ".alwaysduo", "sessions");

// Call once at app start. Only one app runs at a time, so any session found
// then was left by a crash. The CLI would keep trying to reach it.
export function removeLeftovers(root = sessionsRoot()) {
  if (!isAbsolute(root)) return; // Sharing reports this.
  let entries = [];
  try { entries = readdirSync(root, { withFileTypes: true }); } catch { return; }
  for (const entry of entries) {
    if (!entry.isDirectory() || !/^window-[0-9a-f]{32}$/.test(entry.name)) continue;
    const dir = join(root, entry.name);
    try {
      for (const name of ["ipc-v1", "access.key"]) rmSync(join(dir, name), { force: true });
      rmdirSync(dir);
    } catch (err) { console.error("AlwaysDuo leftover session:", err.message); }
  }
}

export class WindowSession {
  photos = new Map();
  clients = new Set();
  failures = 0;

  constructor(game, root = sessionsRoot()) {
    if (!isAbsolute(root)) throw Error("Expected an absolute sessions path");
    this.id = randomUUID().replaceAll("-", "");
    this.dir = join(root, "window-" + this.id);
    this.log = join(root, "share-diagnostics.jsonl");
    this.packet = {
      protocol: "alwaysduo.play/1", session: this.id, game,
      active: true, shots: [],
      info: { source: "window", meaning: "Screen only. Read scores and other details from the image." },
    };
    mkdirSync(root, { recursive: true, mode: 0o700 });
    this.configure();
    this.key = randomBytes(32).toString("hex");
  }

  configure(value) {
    // Discard an in-flight result encoded under the previous profile.
    // Outstanding requests remain armed for the next sample.
    this.pending = null;
    this.latest = null;
    this.packet.info.capture = captureSettings(value);
  }

  record(reason) {
    const code = codes.has(reason) ? reason : "capture_error";
    try {
      const size = statSync(this.log, {throwIfNoEntry:false})?.size ?? 0;
      const entry = JSON.stringify({at:new Date().toISOString(), code, failures:this.failures})+"\n";
      appendFileSync(this.log, entry, {mode:0o600, flag:size > 131072 ? "w" : "a"});
    } catch { /* Logging cannot stop capture. */ }
  }

  async start({profileKey,cloud=false}={}) {
    // Cloud uses only this instance in memory. It has no discoverable endpoint.
    if(cloud){this.record("started");return}
    if(profileKey!==undefined){
      if(!/^[a-f0-9]{64}$/.test(profileKey))throw Error("Invalid profile");
      this.key=createHmac("sha256",Buffer.from(profileKey,"hex")).update("AD1 window-"+this.id).digest("hex");
    }
    const server = this.server = createServer(socket => this.serve(socket));
    server.maxConnections = 16;
    try {
      await new Promise((resolve,reject) => {
        server.once("error",reject);
        server.listen(0,"127.0.0.1",resolve);
      });
      server.on("error",()=>this.record("ipc_error"));
      if (!this.packet.active) { server.close(); return; }
      secureDirectory(this.dir);
      if(!profileKey)writeFileSync(join(this.dir,"access.key"),this.key,{flag:"wx",mode:0o600});
      writeFileSync(join(this.dir,"ipc-v1"),String(server.address().port),{flag:"wx",mode:0o600});
      this.record("started");
    } catch (e) { this.close("ipc_error"); throw e; }
  }

  serve(socket) {
    this.clients.add(socket);
    socket.once("close",()=>this.clients.delete(socket));
    socket.on("error",()=>socket.destroy());
    socket.setTimeout(1500,()=>socket.destroy());
    let line = "";
    socket.on("data", chunk => {
      line += chunk.toString("latin1");
      if (!this.packet.active || line.length > 200) return socket.destroy();
      if (!line.includes("\n")) return;
      socket.removeAllListeners("data");
      const [version,key,...args] = line.slice(0,-1).split(" ");
      if (!line.endsWith("\n") || version !== "AD1" || !/^[a-f0-9]{64}$/.test(key) ||
          !timingSafeEqual(Buffer.from(key),Buffer.from(this.key))) return socket.destroy();
      const data = this.request(...args);
      const header = Buffer.alloc(4);
      header.writeUInt32BE(data?.length ?? 0);
      socket.write(header);
      socket.end(data);
    });
  }

  // A single slot per watch, keyed by the attempt as well as the ticket.
  // The CLI polls with short requests. No socket waits for the renderer.
  latestReply(viewer,ticket,id) {
    if (!this.viewer || this.viewer !== viewer || !ticket || this.ticket !== ticket ||
        !/^[a-f0-9]{32}$/.test(id)) return Buffer.from("cancelled");
    const now = Date.now();
    if (this.latest?.id !== id) this.latest = {id,until:now+2600};
    if (now > this.latest.until) return Buffer.from("expired");
    return this.latest.data ?? Buffer.from("pending");
  }

  request(op, a, b, c) {
    if (!this.packet.active) return;
    if (op === "state") return this.packet.state ? Buffer.from(JSON.stringify(this.packet)) : null;
    if (op === "image") return this.photos.get(a);
    if (op === "image_error") { this.record("image_io_failed"); return Buffer.from("ok"); }
    if (op === "current") return Buffer.from(this.viewer ?? "");
    // Scheduling only. Recheck the profile here, as it can change during the wait.
    if (op === "next") {
      if (!this.viewer || a !== this.viewer || b !== this.ticket) return Buffer.from("cancelled");
      return Buffer.from(JSON.stringify({sentAt:Date.now(),
        dueAt:this.watchAnchor + this.packet.info.capture.recommendedIntervalMs}));
    }
    if (op === "latest") return this.latestReply(a,b,c);
    if (op === "received") return this.receive(a,b,c);
    if (op === "check")
      return Buffer.from(this.viewer && b === this.viewer && (a === "-" || this.ticket === a) ? "ok" : "cancelled");
    if (op === "detail") this.highUntil = Date.now()+2800;
    else if (op === "look") this.lookUntil = Date.now()+2800;
    else if (op === "replay" && /^[a-f0-9]{32}$/.test(a) && /^\d{4,5}$/.test(b) && +b >= 1000 && +b <= 15000) {
      if (this.grid && this.grid.until > Date.now() && this.grid.id !== a) return Buffer.from("busy");
      this.grid = {id:a, ms:+b, until:Date.now()+2800};
    } else if (op === "attach" && /^[a-f0-9]{32}$/.test(a)) {
      this.detach();
      this.viewer = a;
    } else if (op === "unwatch" && a === this.ticket && b === this.viewer) {
      this.ticket = this.latest = null;
    } else if (op === "watch" && /^[a-f0-9]{32}$/.test(a)) {
      if (!this.viewer || b !== this.viewer) return Buffer.from("cancelled");
      this.latest = null;
      this.watchAnchor = Math.min(Date.now(),this.lastReceived ?? Date.now());
      this.ticket = a;
    } else if (op === "leave" && a === this.viewer) {
      this.detach();
      this.grid = null;
    } else return;
    return Buffer.from("ok");
  }

  detach() {
    this.pending = this.latest = this.viewer = this.ticket = null;
    this.highUntil = this.lookUntil = 0;
    this.lastReceived = this.actualIntervalMs = null;
  }

  // The CLI has stored an image. With a ticket, it must be this exact capture.
  receive(viewer,ticket,id) {
    if (!this.viewer || viewer !== this.viewer) return Buffer.from("cancelled");
    const now = Date.now();
    if (ticket) {
      if (ticket !== this.ticket) return Buffer.from("cancelled");
      if (this.latest?.id !== id || now > this.latest.until) return Buffer.from("expired");
      if (this.latest.receipt) return this.latest.receipt;
      if (!this.latest.data) return Buffer.from("expired");
    }
    // A retry after a delayed acknowledgement is still one logical delivery.
    const previous = ticket && this.receiptTicket === ticket ? this.previousReceived : this.lastReceived;
    this.actualIntervalMs = previous ? Math.max(0,now-previous) : null;
    this.previousReceived = previous;
    this.receiptTicket = ticket;
    this.lastReceived = now;
    const receipt = Buffer.from(String(this.actualIntervalMs ?? 0));
    if (ticket) {
      this.latest.receipt = receipt;
      this.latest.data = null;
    }
    return receipt;
  }

  poll() {
    if (!this.packet.active) return null;
    const now = Date.now();
    const capture = this.packet.info.capture;
    const high = this.highUntil > now;
    const regular = !high && this.lookUntil > now;
    if (this.latest && this.latest.until < now) this.latest = null;
    const latestId = this.latest && !this.latest.data && !this.latest.receipt ? this.latest.id : null;
    const next = !high && !regular && !!latestId;
    return this.pending = {look:high || regular || next, high, latestId:next ? latestId : null, ticket:this.ticket,
      longEdge:high ? 1280 : capture.longEdge, context:next && capture.contextSeconds === 5,
      actualIntervalMs:this.actualIntervalMs, lastReceived:this.lastReceived, grid:this.grid?.until > now ? this.grid : null};
  }

  fail(reason) {
    if (!this.packet.active) return;
    this.packet.captureError = codes.has(reason) ? reason : "capture_error";
    this.packet.at = Date.now();
    if (++this.failures === 1 || this.failures % 5 === 0) this.record(this.packet.captureError);
  }

  submit({at,width,height,photo,sheet,frame,timeline}) {
    const packet = this.packet, request = this.pending;
    this.pending = null;
    if (!packet.active || !request) return;
    if (!Number.isSafeInteger(at) || Math.abs(Date.now()-at)>3000) throw Error("sample_stale");
    if (![width,height].every(n=>Number.isInteger(n) && n>0 && n<=1280)) throw Error("sample_invalid");
    frame ??= (packet.state?.frame ?? 0)+1;
    if (request.look) jpeg(photo);
    if (request.grid && sheet?.cells.length >= 2) jpeg(sheet.photo);
    packet.state = {frame,width,height,source:"window"};
    packet.at = Date.now();
    if (request.latestId) {
      const slot = this.latest;
      if (slot?.id === request.latestId && request.ticket === this.ticket && Date.now() <= slot.until) {
        // Serialize the state belonging to this sample, never a later heartbeat.
        const metadata = Buffer.from(JSON.stringify({session:this.id, at, state:packet.state,
          capture:packet.info.capture, timeline, sentAt:Date.now()}));
        const header = Buffer.alloc(4);
        header.writeUInt32BE(metadata.length);
        slot.data = Buffer.concat([header,metadata,photo]);
      }
    } else if (request.look) {
      if (request.high) this.highUntil = 0;
      else this.lookUntil = 0;
      this.photos.set(String(frame), photo);
      packet.shots.push({frame,at,width,height,state:packet.state,high:request.high});
      if (packet.shots.length > 3) this.photos.delete(String(packet.shots.shift().frame));
    }
    if (request.grid && sheet && request.grid.id === this.grid?.id) {
      const {id,ms} = this.grid;
      this.grid = null;
      const cells = sheet.cells.map(({cell,frame,at})=>({cell,frame,at}));
      if (packet.replay) this.photos.delete("replay-"+packet.replay.id);
      if (cells.length >= 2) this.photos.set("replay-"+id,sheet.photo);
      packet.replay = {id,start:at-ms,end:at,width:sheet.width,height:sheet.height,cells};
    }
    if (this.failures) this.record("recovered");
    this.failures = 0;
    delete packet.captureError;
  }

  close(reason="user_stop") {
    if (!this.packet.active) return;
    this.packet.active = false;
    this.record(reason);
    this.pending = this.grid = this.latest = null;
    this.photos.clear();
    this.server?.close();
    for (const socket of this.clients) socket.destroy();
    for (const name of ["ipc-v1","access.key"]) {
      try { rmSync(join(this.dir,name),{force:true}); } catch { this.record("cleanup_failed"); }
    }
    try { rmdirSync(this.dir); } catch (e) { if (e.code !== "ENOENT") this.record("cleanup_failed"); }
  }
}

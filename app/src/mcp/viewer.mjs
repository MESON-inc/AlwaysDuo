// A cloud viewer holds the exact in-memory WindowSession. A local viewer can
// only use endpoints authenticated by its own profile, never the CLI key.
import {randomUUID,createHmac} from "node:crypto";
import {readdir} from "node:fs/promises";
import {homedir} from "node:os";
import {join} from "node:path";
import {setTimeout as delay} from "node:timers/promises";
import {localPeer} from "../../../skill/alwaysduo-play-together/scripts/ipc.mjs";
import {sessionReader} from "../../../skill/alwaysduo-play-together/scripts/session.mjs";
import {windowWatch} from "../../../skill/alwaysduo-play-together/scripts/window-watch.mjs";

const token=()=>randomUUID().replaceAll("-","");
const cancelled={status:"cancelled"}, disconnected={status:"disconnected"};
const reply=async(peer,command)=>(await peer.ask(command)).toString();

function inline(session,ask){
  async function saveImage(bytes){
    // Direct cloud captures arrive through Electron IPC as Uint8Array.
    // The local socket and MCP result encoder use Node buffers.
    if(!(bytes instanceof Uint8Array) || bytes.length<4 || bytes.length>8388608)return null;
    const jpeg=Buffer.isBuffer(bytes)?bytes:Buffer.from(bytes);
    return jpeg.readUInt16BE()===0xffd8 && jpeg.readUInt16BE(jpeg.length-2)===0xffd9 ? jpeg : null;
  }
  return sessionReader({session,ask,saveImage,image:async id=>saveImage(await ask("image "+id))});
}

export class Viewer {
  #window; #profile; #current; #busy=false; #revision=0;
  constructor({window,profileKey}){
    if(window ? profileKey!==undefined : !/^[a-f0-9]{64}$/.test(profileKey))throw Error("Invalid destination");
    this.#window=window;
    this.#profile=profileKey;
  }
  async sources(){
    if(this.#window){
      const live=this.#window;
      return [inline(live.id,async command=>live.request(...command.split(" "))??Buffer.alloc(0))];
    }
    const root=process.env.ALWAYSDUO_SESSIONS || join(homedir(),".alwaysduo","sessions");
    const sources=[];
    for(const entry of await readdir(root,{withFileTypes:true}).catch(()=>[])){
      if(!entry.isDirectory() || !/^window-[a-f0-9]{32}$/.test(entry.name))continue;
      const key=createHmac("sha256",Buffer.from(this.#profile,"hex")).update("AD1 "+entry.name).digest("hex");
      const peer=await localPeer(join(root,entry.name),key).catch(()=>null);
      if(peer)sources.push(inline(peer.session,peer.ask));
    }
    return sources;
  }
  async stop(){
    ++this.#revision;
    const current=this.#current;
    this.#current=null;
    if(current)await current.source.peer.ask("leave "+current.key).catch(()=>{});
    return disconnected;
  }
  async request(name,args={},signal=new AbortController().signal){
    if(name==="stop")return this.stop();
    if(this.#busy)return {status:"busy"};
    this.#busy=true;
    const revision=this.#revision;
    const active=()=>revision===this.#revision && !signal.aborted;
    let joined=false;
    try{
      if(name==="discover" || !this.#current){
        if(!["discover","join"].includes(name) && !(this.#window && ["observe","watch"].includes(name)))return disconnected;
        const choices=[];
        for(const source of await this.sources()){
          const p=await source.read();
          if(!p.status)choices.push({source,info:{id:"window-"+source.peer.session,game:p.game}});
        }
        if(!active())return cancelled;
        const games=choices.map(c=>c.info);
        if(!games.length)return {status:"offline",games};
        if(name==="discover")return {status:"available",games};
        const choice=args.id?choices.find(c=>c.info.id===args.id):choices.length===1 && choices[0];
        if(!choice)return {status:args.id?"not_found":"choose",games};
        const {source}=choice,key=token();
        if(await reply(source.peer,"current"))return {status:"viewer_busy"};
        if(!active())return cancelled;
        if(await reply(source.peer,"attach "+key)!=="ok")return disconnected;
        this.#current={source,key};
        joined=true;
      }else if(name==="join" && !this.#window)return {status:"already_joined"};
      const {source,key}=this.#current,{peer}=source;
      const ticket=name==="watch"?token():"-";
      const keep=async()=>active() && await reply(peer,"check "+ticket+" "+key)==="ok" && active();
      if(!active())return cancelled;
      if(await reply(peer,"check - "+key)!=="ok"){await this.stop();return disconnected}
      if(ticket!=="-" && await reply(peer,"watch "+ticket+" "+key)!=="ok")return disconnected;
      try{
        if(!await keep())return cancelled;
        if(name==="watch" && args.seconds!==undefined){
          const until=performance.now()+args.seconds*1000;
          while(performance.now()<until){
            await delay(Math.min(200,until-performance.now()));
            if(!await keep())return cancelled;
          }
        }
        const p=await source.read();
        if(p.status){await this.stop();return p}
        const value=name==="replay"?await source.replay(p,(args.seconds??5)*1000,keep):
          name==="watch" && args.seconds===undefined?await windowWatch(peer,p,{viewer:key,ticket},source.snapshot,keep):
          await source.capture(p,name==="watch"?"tick":"live",keep,!!args.high);
        if(!await keep())return cancelled;
        if(value.image){
          const {path,...image}=value.image;
          value.image={...image,jpeg:path};
          if(!value.watchTiming && name!=="replay"){
            value.actualIntervalMs=Number(await reply(peer,"received "+key))||null;
            value.image.ageMs=Date.now()-Date.parse(image.at);
          }
        }
        if(joined && name!=="join")value.autoJoined=true;
        return await keep()?value:cancelled;
      }finally{
        if(ticket!=="-")await peer.ask("unwatch "+ticket+" "+key).catch(()=>{});
      }
    }catch{await this.stop();return disconnected}
    finally{
      if(joined && !active() && this.#current)await this.stop();
      this.#busy=false;
    }
  }
}

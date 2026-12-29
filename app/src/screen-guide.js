import {basename,join} from "node:path";
import {pathToFileURL} from "node:url";
import {strings} from "./i18n.js";

const settings="x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture";

// The renderer never supplies a URL or a file to drag. Do not drag Electron
// itself, a translocated copy, or another channel's bundle.
export function guideBundle(channel,platform,packaged,exe){
  if(platform!=="darwin" || !packaged || !["dev","prod"].includes(channel))return null;
  const name=channel==="dev"?"AlwaysDuo DEV":"AlwaysDuo";
  const bundle="/Applications/"+name+".app";
  return exe===bundle+"/Contents/MacOS/"+name ? bundle : null;
}

export function needsScreenAccess(status){
  return status==="denied" || status==="not-determined";
}

export function screenGuide({app,BrowserWindow,nativeImage,screen,shell,systemPreferences},channel,folder,idle,platform=process.platform){
  const file=guideBundle(channel,platform,app.isPackaged,app.getPath("exe"));
  if(!file)return null;
  const name=basename(file,".app");
  const page=pathToFileURL(join(folder,"screen-guide.html")).href;
  const status=()=>systemPreferences.getMediaAccessStatus("screen");
  let current;
  const close=()=>current?.close();
  const show=async lang=>{
    if(!idle() || !["ja","en"].includes(lang))return false;
    if(current){
      current.show();
      await shell.openExternal(settings);
      return true;
    }
    const initial=status();
    if(!needsScreenAccess(initial) && initial!=="granted")return false;
    const image=nativeImage.createFromPath(join(file,"Contents","Resources","electron.icns"));
    const icon=(image.isEmpty()?nativeImage.createFromPath(join(folder,"icon.png")):image)
      .resize({width:40,height:40});
    if(icon.isEmpty())return false;
    const {workArea:r}=screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
    const width=354,height=170;
    const panel=current=new BrowserWindow({
      width,height,x:r.x+Math.round((r.width-width)/2),y:r.y+r.height-height-22,
      title:name,show:false,frame:false,resizable:false,minimizable:false,
      maximizable:false,fullscreenable:false,alwaysOnTop:true,skipTaskbar:true,
      backgroundColor:"#19283e",
      webPreferences:{sandbox:true,contextIsolation:true,nodeIntegration:false,
        partition:"screen-guide",preload:join(folder,"screen-guide.cjs")}
    });
    const wc=panel.webContents;
    const trusted=e=>current===panel && !panel.isDestroyed() &&
      e.senderFrame===wc.mainFrame && e.senderFrame.url===page;
    wc.setWindowOpenHandler(()=>({action:"deny"}));
    wc.on("will-navigate",event=>event.preventDefault());
    const t=strings[lang];
    wc.ipc.handle("guide:init",e=>{
      if(!trusted(e))return;
      return {lang,name,badge:channel==="dev"?"DEV":"",icon:icon.toDataURL(),close:t.close,title:t.guideTitle,drag:t.guideDrag,
        hint:initial==="granted"?t.guideAllowed:t.guideHint,done:t.guideDone,
        restart:t.guideRestart(name),fallback:t.guideFallback(name),preview:initial==="granted"};
    });
    wc.ipc.on("guide:close",e=>{if(trusted(e))close()});
    wc.ipc.on("guide:drag",(e,...args)=>{
      if(!trusted(e) || args.length || !idle())return;
      try{wc.startDrag({file,icon})}catch{wc.send("guide:fallback")}
    });
    let timer;
    panel.once("closed",()=>{
      clearInterval(timer);
      if(current===panel)current=null;
    });
    wc.once("render-process-gone",()=>{if(current===panel)close()});
    try{
      await panel.loadURL(page);
      if(current!==panel)return false;
      if(!idle()){close();return false}
      panel.show();
      if(initial!=="granted"){
        timer=setInterval(()=>{
          if(status()!=="granted")return;
          clearInterval(timer);
          wc.send("guide:granted");
        },1000);
      }
      await shell.openExternal(settings);
      return true;
    }catch{
      if(current===panel)close();
      return false;
    }
  };
  return {show,close};
}

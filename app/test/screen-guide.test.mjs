import {test} from "node:test";
import assert from "node:assert/strict";
import {EventEmitter} from "node:events";
import {guideBundle,needsScreenAccess,screenGuide} from "../src/screen-guide.js";

const file="/Applications/AlwaysDuo DEV.app";
const exe=file+"/Contents/MacOS/AlwaysDuo DEV";
const prodFile="/Applications/AlwaysDuo.app";
const prodExe=prodFile+"/Contents/MacOS/AlwaysDuo";
test("only the installed Mac executable for the active channel provides the drag item",()=>{
  assert.equal(guideBundle("prod","darwin",true,prodExe),prodFile);
  assert.equal(guideBundle("dev","darwin",true,exe),file);
  for(const args of [["prod","darwin",true,exe],["dev","win32",true,exe],
    ["dev","darwin",false,exe],["dev","darwin",true,"/tmp"+exe],
    ["dev","darwin",true,prodExe],["local","darwin",true,prodExe],
    ["prod","win32",true,prodExe],["prod","darwin",false,prodExe],
    ["prod","darwin",true,"/tmp"+prodExe]]){
    assert.equal(guideBundle(...args),null);
  }
  for(const status of ["granted","restricted","unknown",null])assert.equal(needsScreenAccess(status),false);
  for(const status of ["denied","not-determined"])assert.equal(needsScreenAccess(status),true);
});

for(const [channel,path,target,name] of [["dev",exe,file,"AlwaysDuo DEV"],["prod",prodExe,prodFile,"AlwaysDuo"]])
test(channel+" guide opens only Screen Recording and drags only its own bundle while idle",async t=>{
  let panel,state="denied",idle=true;
  const urls=[],items=[],handlers={};
  class BrowserWindow extends EventEmitter{
    constructor(options){
      super();
      panel=this;
      assert.ok(options.webPreferences.sandbox && options.alwaysOnTop);
      const ipc=new EventEmitter();
      ipc.handle=(name,fn)=>handlers[name]=fn;
      this.webContents=Object.assign(new EventEmitter(),{
        ipc,setWindowOpenHandler(){},startDrag:item=>items.push(item),
      });
    }
    async loadURL(url){this.webContents.mainFrame={url}}
    isDestroyed(){return false}
    show(){}
    close(){this.emit("closed")}
  }
  const icon={isEmpty:()=>false,toDataURL:()=>"data:"};
  const guide=screenGuide({BrowserWindow,app:{isPackaged:true,getPath:()=>path},
    nativeImage:{createFromPath:()=>({isEmpty:()=>false,resize:()=>icon})},
    screen:{getCursorScreenPoint:()=>({}),getDisplayNearestPoint:()=>({workArea:{width:900,height:700,x:0,y:0}})},
    shell:{openExternal:async url=>urls.push(url)},systemPreferences:{getMediaAccessStatus:()=>state}},
    channel,"/app",()=>idle,"darwin");
  t.after(()=>guide.close());
  assert.equal(await guide.show("file:///tmp/test"),false);
  assert.equal(await guide.show("ja"),true);
  assert.deepEqual(urls,["x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture"]);
  const wc=panel.webContents,e={senderFrame:wc.mainFrame};
  const checkLabels=(data,preview)=>{
    assert.equal(data.preview,preview);
    assert.equal(data.name,name);
    assert.equal(data.badge,channel==="dev"?"DEV":"");
    for(const line of [data.restart,data.fallback]){
      assert.ok(line.includes(name));
      assert.equal(line.includes("DEV"),channel==="dev");
    }
  };
  checkLabels(handlers["guide:init"](e),false);
  wc.ipc.emit("guide:drag",{senderFrame:{...wc.mainFrame}});
  wc.ipc.emit("guide:drag",e,"/tmp/test");
  idle=false;
  wc.ipc.emit("guide:drag",e);
  assert.deepEqual(items,[]);
  idle=true;
  wc.ipc.emit("guide:drag",e);
  assert.deepEqual(items,[{file:target,icon}]);
  wc.ipc.emit("guide:close",e);
  state="restricted";
  assert.equal(await guide.show("en"),false);
  state="granted";
  assert.equal(await guide.show("en"),true);
  checkLabels(handlers["guide:init"]({senderFrame:panel.webContents.mainFrame}),true);
});

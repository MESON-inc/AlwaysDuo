import { put } from "./i18n.js";

// States the player can act on. The others only offer "Check again".
const actions = ["missing","previous","repair","ready"];

export async function setup(ui,bridge,enter) {
  let state,confirmRemoval=false,busy=false;
  function render(info){
    state=info.state;
    const action=actions.includes(state) ? state+"Action" : null;
    const ready=state==="ready";
    ui.version.textContent=info.version?"v"+info.version:"";
    put(ui.linkLabel,"connectAI");
    ui.openSkill.classList.toggle("linked",ready);
    put(ui.connectionStatus,state);
    put(ui.setupHint,"setupChoice");
    put(ui.connectionHint,state+"Hint");
    put(ui.change,action ?? "recheck");
    put(ui.installText,"connectAI");
    ui.change.classList.toggle("danger",ready);
    ui.change.hidden=!action;
    ui.install.disabled=false;
    ui.connectionHint.classList.toggle("error",ui.change.hidden);
    confirmRemoval=false;
  }
  async function request(action="check"){
    if(busy)return;
    busy=true;
    const buttons=[ui.change,ui.install,ui.recheck,ui.skip,ui.manage,ui.startGuest,ui.welcomeLogin].filter(Boolean);
    for(const button of buttons)button.disabled=true;
    let info;
    try{info=await bridge.skill(action,state)}
    catch{info={state:"error"}}
    for(const button of buttons)button.disabled=false;
    busy=false;
    render(info);
    return info;
  }
  async function proceed(){
    document.body.classList.remove("setup");
    await enter(false);
  }
  ui.skip.onclick=async()=>{await request("skip");await proceed()};
  ui.openSkill.onclick=async()=>{
    await request();
    ui.connection.showModal();
  };
  ui.recheck.onclick=()=>request();
  ui.closeConnection.onclick=()=>ui.connection.close();
  ui.change.onclick=async()=>{
    if(state==="ready" && !confirmRemoval){
      confirmRemoval=true;
      put(ui.connectionHint,"confirmRemove");
      put(ui.change,"confirmRemoveAction");
      return;
    }
    await request(confirmRemoval?"remove":"install");
  };
  const info=await request();
  if(state==="ready" || info.deferred)await proceed();
}

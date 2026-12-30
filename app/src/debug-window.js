import {put,text} from "./i18n.js";

export function debugMenu(ui,bridge,updated){
  const menu=ui.debugMenu,badge=ui.buildLabel;
  const buttons=[ui.debugGuest,ui.debugUsage,ui.debugWelcome,ui.debugGuide,ui.closeDebug];
  let busy=false,screenRevision=0;
  async function screenAccess(){
    const revision=++screenRevision;
    ui.debugGuide.hidden=ui.debugScreen.hidden=true;
    const state=await bridge.connection("screenAccess").catch(()=>null);
    if(revision!==screenRevision || !menu.open || !state)return;
    const messages=new Map([["granted","screenGranted"],["denied","screenDenied"],
      ["not-determined","screenPending"],["restricted","screenRestricted"]]);
    put(ui.debugScreen,messages.get(state)??"screenUnknown");
    ui.debugScreen.hidden=false;
    const guide=await bridge.connection("guideStatus").catch(()=>null);
    if(revision===screenRevision && menu.open)ui.debugGuide.hidden=guide!=="needed" && guide!=="granted";
  }
  function open(){
    if(document.querySelector("dialog[open]") || document.body.dataset.phase!=="pick")return;
    const guest=!ui.guestOptions.hidden && !ui.accountButton.hidden;
    ui.debugGuest.disabled=ui.debugUsage.disabled=!guest;
    put(ui.debugIntro,guest?"debugIntro":"debugGuestOnly");
    ui.debugStatus.hidden=true;
    menu.showModal();
    void screenAccess();
  }
  badge.tabIndex=0;
  badge.setAttribute("role","button");
  badge.setAttribute("aria-haspopup","dialog");
  const label=()=>{badge.title=text("debugTitle");badge.ariaLabel=badge.textContent+" · "+badge.title};
  label();
  ui.language.addEventListener("click",label);
  badge.onclick=open;
  badge.onkeydown=event=>{
    if(event.key==="Enter" || event.key===" "){event.preventDefault();open()}
  };
  window.addEventListener("keydown",event=>{
    if((event.metaKey || event.ctrlKey) && event.shiftKey && event.code==="KeyD" && !event.repeat){
      event.preventDefault();
      open();
    }
  });
  ui.closeDebug.onclick=()=>menu.close();
  menu.oncancel=event=>{if(busy)event.preventDefault()};
  ui.debugGuide.onclick=()=>{
    if(busy || !menu.open)return;
    menu.close();
    return ui.screenGuide.onclick();
  };
  ui.debugWelcome.onclick=()=>{
    menu.close();
    return updated("debugWelcome");
  };
  async function reset(action){
    if(busy || !menu.open || ui.guestOptions.hidden || ui.accountButton.hidden)return;
    busy=true;
    for(const button of buttons)button.disabled=true;
    put(ui.debugStatus,"accountPending");
    ui.debugStatus.hidden=false;
    const result=await bridge.connection(action,document.documentElement.lang).catch(()=>null);
    busy=false;
    for(const button of buttons)button.disabled=false;
    if(result?.cancelled){ui.debugStatus.hidden=true;return}
    if(result?.ok){
      menu.close();
      await updated(action);
      window.alert(text(action==="debugGuest"?"debugGuestDone":"debugUsageDone"));
      return;
    }
    put(ui.debugStatus,result?.empty?"debugEmpty":result?.error??"debugFailed");
  }
  ui.debugGuest.onclick=()=>reset("debugGuest");
  ui.debugUsage.onclick=()=>reset("debugUsage");
}

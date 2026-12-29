import {authCodes} from "./auth-errors.js";
import {put,text} from "./i18n.js";

export function loginCode(value){
  const code=value.normalize("NFKC").replace(/[-\s]/g,"").toUpperCase();
  return /^[0-9A-F]{12}$/.test(code)?code:null;
}

// A dedicated modal keeps the Google proof separate from AI and PC pairing.
// Only a click on the final confirmation can adopt a guest room.
export function accountPanel(ui,call,changed,dev=false,justAgreed=false){
  let profile=null,busy=false;
  const dialog=ui.account;
  const actions=[ui.googleStart,ui.googleConfirm,ui.googleCheck,ui.googleLogout,ui.googleDone,ui.googleRetry];
  const signedIn=()=>!!profile?.email && !profile.expired;
  async function update(){
    profile=await call("googleStatus");
    renderProfile();
  }
  function renderProfile(){
    const guest=!!profile?.guest;
    ui.accountButton.hidden=!profile;
    ui.guestOptions.hidden=!guest;
    for(const el of [ui.welcomeIntro,ui.setupHint,ui.install,ui.skip])el.hidden=guest;
    put(ui.accountLabel,profile?.expired?"expiredLabel":signedIn()?"signedLabel":"googleGuest");
    ui.accountButton.classList.toggle("signed",signedIn());
  }
  let usageRequest=0,refreshTimer;
  function hideUsage(){
    ++usageRequest;
    clearTimeout(refreshTimer);
    ui.deleteAccountSection.hidden=ui.accountUsage.hidden=ui.paidSoon.hidden=true;
    ui.usageUser.textContent="";
  }
  async function readUsage(){
    const owner=profile;
    const data=await call("usage");
    if(profile!==owner)return null;
    if(!data?.expired)return data;
    if(signedIn()){
      profile={...profile,expired:true};
      renderProfile();
      if(dialog.open && !busy)summary();
      await changed(true);
    }
    return null;
  }
  async function loadUsage(){
    clearTimeout(refreshTimer);
    const request=++usageRequest;
    const data=await readUsage();
    if(request!==usageRequest || !dialog.open)return;
    if(!data || !Number.isSafeInteger(data.remainingMs)){
      ui.usageStatus.hidden=false;
      ui.usageValues.hidden=true;
      put(ui.usageStatus,"usageFailed");
      return;
    }
    ui.usageBar.max=data.limitMs;
    ui.usageBar.value=data.remainingMs;
    put(ui.usageLeft,"usageRemaining",Math.ceil(data.remainingMs/60000));
    put(ui.usageCap,"usageDaily",data.limitMs/60000);
    ui.usageValues.hidden=false;
    ui.usageStatus.hidden=true;
    if(data.resetAt)refreshTimer=setTimeout(loadUsage,Math.max(5000,Math.min(60000,data.resetAt-Date.now()+500)));
  }
  function showHint(key){
    put(ui.googleHintText,key);
    ui.googleHintCode.hidden=!Object.hasOwn(authCodes,key);
    if(!ui.googleHintCode.hidden)put(ui.googleHintCode,"errorCode",authCodes[key]);
  }
  function page(title,hint,buttons,address=""){
    hideUsage();
    put(ui.accountTitle,title);
    showHint(hint);
    ui.googleUser.textContent=address;
    ui.googleProfile.hidden=!address;
    clearFailure();
    ui.googleForm.hidden=!buttons.includes(ui.googleCheck);
    ui.googleCode.value="";
    ui.googleCode.removeAttribute("aria-invalid");
    for(const button of actions)button.hidden=!buttons.includes(button);
    ui.googleCancel.hidden=buttons.includes(ui.googleDone);
    put(ui.googleDone,"continue");
    put(ui.googleCancel,buttons.includes(ui.googleStart)?"stayGuest":
      buttons.includes(ui.googleLogout)?"close":"googleCancel");
    ui.googleCheck.disabled=true;
    ui.loginConsent.hidden=!buttons.includes(ui.googleStart);
    ui.loginAgree.checked=false;
    ui.googleStart.disabled=true;
  }
  function summary(){
    if(profile?.expired)return page("accountTitle","googleExpired",[ui.googleLogout]);
    const signed=signedIn();
    page("accountTitle",signed?"googleActive":"guestBenefit",[signed?ui.googleLogout:ui.googleStart]);
    ui.googleCancel.hidden=true;
    ui.paidSoon.hidden=!signed;
    ui.deleteAccountSection.hidden=!dev || !signed;
    ui.accountUsage.hidden=false;
    if(signed)ui.usageUser.textContent=profile.email;
    else ui.usageUser.textContent=text("googleGuest");
    put(ui.usageIdentity,signed?"googleIdentity":"guestDevice");
    ui.usageValues.hidden=true;
    ui.usageStatus.hidden=false;
    put(ui.usageStatus,"usageLoading");
    return loadUsage();
  }
  function clearFailure(){
    ui.googleError.hidden=true;
    ui.googleCode.removeAttribute("aria-describedby");
  }
  function failure(key){
    ui.googleHintCode.hidden=true;
    put(ui.googleErrorText,key);
    put(ui.googleErrorCode,"errorCode",authCodes[key]);
    ui.googleError.hidden=false;
    if(!ui.googleForm.hidden)ui.googleCode.setAttribute("aria-describedby","googleError");
  }
  function focus(){
    if(!ui.googleForm.hidden)ui.googleCode.focus();
    else ui.accountTitle.focus();
  }
  function dismiss(){
    if(busy)return;
    ui.googleCode.value=ui.googleUser.textContent="";
    hideUsage();
    dialog.close();
    void call("googleCancel");
  }
  async function run(action){
    if(busy || !dialog.open)return;
    const code=loginCode(ui.googleCode.value);
    if(action==="googlePreview" && !code)return;
    hideUsage();
    busy=true;
    dialog.inert=true;
    dialog.setAttribute("aria-busy","true");
    clearFailure();
    showHint(action==="googleStart"?"openingGoogle":"accountPending");
    try{
      const result=await call(action,action==="googlePreview"?{code}:undefined);
      if(result?.unavailable){
        page("guestTitle","googleUnavailable",[ui.googleDone]);
        put(ui.googleDone,"stayGuest");
        return;
      }
      if(!result || result.guestCheckFailed || result.authError){
        const reason=result?.guestCheckFailed?"guestCheckFailed":result?.authError;
        const key=Object.hasOwn(authCodes,reason)?reason:"googleFailed";
        if(action==="googlePreview"){
          if(key==="loginRestart" || key==="loginTimeout"){
            page("googleStart",key,[ui.googleRetry]);
            return;
          }
          // The input is still usable after a network failure or rate limit.
          if(key==="wrongCode" || key==="codeFormat")ui.googleCode.setAttribute("aria-invalid","true");
          showHint("googlePrompt");
        }else{
          await update();
          summary();
        }
        failure(key);
        return;
      }
      if(action==="googleStart"){
        page("googleStart","googlePrompt",[ui.googleCheck,ui.googleRetry]);
      }else if(action==="googlePreview"){
        const [title,hint,button]={
          create:["createTitle","googleCreate","confirmCreate"],
          link:["linkTitle","googleLink","confirmLink"],
          resume:["resumeTitle","googleResume","googleConfirm"]
        }[result.mode];
        page(title,hint,[ui.googleConfirm],result.email);
        put(ui.googleConfirm,button);
      }else{
        const logout=action==="googleLogout";
        await update();
        await changed();
        if(logout || signedIn()){
          page(logout?"loggedOut":"loggedIn",logout?"guestAfterLogout":"afterLogin",[ui.googleDone],profile?.email);
        }else{
          summary();
          failure("googleFailed");
        }
      }
    }finally{
      busy=false;
      dialog.inert=false;
      dialog.removeAttribute("aria-busy");
      focus();
      if(ui.googleCode.hasAttribute("aria-invalid"))ui.googleCode.select();
    }
  }
  ui.accountButton.onclick=()=>{
    dialog.showModal();
    const loading=summary();
    focus();
    return loading;
  };
  ui.startGuest.onclick=()=>{justAgreed=false;return ui.install.onclick()};
  ui.welcomeLogin.onclick=()=>{
    if(!justAgreed)return ui.accountButton.onclick();
    justAgreed=false;
    dialog.showModal();
    return run("googleStart");
  };
  ui.loginAgree.onchange=()=>{ui.googleStart.disabled=!ui.loginAgree.checked};
  ui.googleStart.onclick=()=>{
    if(ui.loginConsent.hidden || !ui.loginAgree.checked)return;
    ui.loginConsent.hidden=true;
    return run("googleStart");
  };
  ui.googleRetry.onclick=()=>run("googleStart");
  ui.googleCode.oninput=()=>{
    const code=loginCode(ui.googleCode.value);
    clearFailure();
    ui.googleCode.removeAttribute("aria-invalid");
    ui.googleCheck.disabled=!code;
    if(code)ui.googleCode.value=code.match(/.{4}/g).join("-");
    else if(ui.googleCode.value.replace(/[-\s]/g,"").length>=12)failure("codeFormat");
  };
  ui.googleForm.onsubmit=event=>{event.preventDefault();return run("googlePreview")};
  ui.googleConfirm.onclick=()=>run("googleComplete");
  ui.googleLogout.onclick=()=>run("googleLogout");
  ui.googleDeleteAccount.onclick=async()=>{
    if(!dev || !signedIn() || busy || !dialog.open || ui.deleteAccountSection.hidden || ui.googleDeleteAccount.disabled)return;
    const owner=profile;
    ui.googleDeleteAccount.disabled=true;
    clearFailure();
    try{
      const result=await call("googleDeleteAccount");
      if(!result?.opened && dialog.open && profile===owner)failure("deleteOpenFailed");
    }finally{
      ui.googleDeleteAccount.disabled=false;
    }
  };
  ui.googleCancel.onclick=ui.closeAccount.onclick=dismiss;
  ui.googleDone.onclick=()=>{
    const welcome=document.body.classList.contains("setup");
    dismiss();
    if(welcome)return ui.install.onclick();
  };
  dialog.oncancel=event=>{event.preventDefault();dismiss()};
  return {update,signedIn,readUsage,expired:()=>!!profile?.expired,
    refreshUsage(){if(dialog.open && !ui.accountUsage.hidden)return loadUsage()}
  };
}

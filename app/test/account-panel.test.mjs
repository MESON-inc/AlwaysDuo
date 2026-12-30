import {test} from "node:test";
import assert from "node:assert/strict";
import {accountPanel,loginCode} from "../src/account-panel.js";
import {destinations} from "../src/hub.js";
import {strings} from "../src/i18n.js";

test("normalize pasted codes without silently accepting extra text",()=>{
  for(const value of ["abCd-1234-ef56"," ＡＢＣＤ１２３４ｅｆ５６ ","abcd 1234 ef56"])
    assert.equal(loginCode(value),"ABCD1234EF56");
  for(const value of ["","abce","xxxx-1234-5678","abcd-1234-ef568"])assert.equal(loginCode(value),null);
});
test("display registration IDs only for duplicate active providers",()=>{
  const row=(client,id)=>({client,id,until:Date.now()+60000});
  const cloud={registrations:[row("ChatGPT","001122"),row("Muse","123456"),row("Muse","ABCDEF"),
    {...row("ChatGPT","332211"),until:1}]};
  assert.deepEqual(destinations({rows:[]},cloud).map(x=>x.label),["ChatGPT","Muse · #123456","Muse · #ABCDEF"]);
});
async function fixture(mode,dev=true,replies={},justAgreed=true){
  const names="loginAgree loginConsent googleDeleteAccount deleteAccountSection accountUsage usageBar usageIdentity usageUser usageStatus usageValues usageLeft usageCap paidSoon account accountButton accountTitle accountLabel googleStart googleConfirm googleCheck googleLogout googleDone googleRetry guestOptions welcomeIntro setupHint install skip googleUser googleProfile googleHintText googleHintCode googleCode googleForm googleError googleErrorText googleErrorCode googleCancel closeAccount startGuest welcomeLogin";
  const ui=Object.fromEntries(names.split(" ").map(id=>[id,{
    value:"",focus(){},select(){},classList:{toggle(){}},showModal(){this.open=true},close(){this.open=false},
    setAttribute(k,v){this[k]=v},hasAttribute(k){return k in this},removeAttribute(k){delete this[k]}
  }]));
  const calls=[],email="user@example.org";
  let signed=mode==="signed" || mode==="expired" || mode==="blocked",usage;
  ui.install.onclick=()=>calls.push("choices");
  ui.skip.onclick=()=>calls.push("skip");
  const panel=accountPanel(ui,async (action,data)=>{
    calls.push(action);
    if(Object.hasOwn(replies,action))return replies[action];
    if(action==="googleDeleteAccount"){
      assert.equal(data,undefined);
      return mode==="blocked"?null:{opened:true};
    }
    if(action==="usage" && usage!==undefined)return usage;
    if(action==="usage")return mode==="offline"?null:signed?
      {limitMs:3600000,remainingMs:3000000}:{limitMs:1800000,remainingMs:1200000};
    if(action==="googleStatus")return signed?{email,expired:mode==="expired"}:{guest:true};
    if(action==="googleStart")return mode==="off"?{unavailable:true}:{opened:true};
    if(action==="googlePreview"){
      assert.equal(data.code,"ABCDEF123456");
      if(mode==="unverified")return {guestCheckFailed:true};
      return mode==="wrong"?null:{email,mode};
    }
    if(action==="googleComplete")signed=true;
    if(action==="googleLogout")signed=false;
    return true;
  },async()=>calls.push("refresh"),dev,justAgreed);
  await panel.update();
  async function check(){
    ui.googleCode.value="abcd-ef12-3456";
    ui.googleCode.oninput();
    return ui.googleForm.onsubmit({preventDefault(){}});
  }
  return {ui,panel,calls,check,email,setUsage(value){usage=value}};
}
test("guest enters without opening a browser or starting registration",async()=>{
  const {ui,calls}=await fixture();
  assert.equal(ui.guestOptions.hidden,false);
  await ui.startGuest.onclick();
  assert.deepEqual(calls,["googleStatus","choices"]);
});
test("wrong code, cancellation and unavailable servers never confirm a login",async()=>{
  for(const mode of ["wrong","off","link","create","resume"]){
    const {ui,calls,check}=await fixture(mode);
    await ui.welcomeLogin.onclick();
    if(mode==="off"){
      assert.equal(ui.googleDone.hidden,false);
      assert.equal(ui.googleStart.hidden,true);
    }else{
      assert.equal(ui.googleCheck.disabled,true);
      await check();
      if(mode==="wrong")assert.equal(ui.googleError.hidden,false);
    }
    ui.account.oncancel({preventDefault(){}});
    assert.equal(ui.googleCode.value,"");
    assert.equal(ui.googleUser.textContent,"");
    assert.ok(!calls.includes("googleComplete"));
    assert.equal(calls.at(-1),"googleCancel");
  }
});
test("guest check errors allow a retry with the same code and no confirmation",async()=>{
  const {ui,calls,check}=await fixture("unverified");
  await ui.welcomeLogin.onclick();
  await check();
  assert.equal(ui.googleErrorText.textContent,strings.en.guestCheckFailed);
  assert.equal(ui.googleForm.hidden,false);
  assert.equal(ui.googleCode.value,"ABCD-EF12-3456");
  assert.equal(ui.googleCheck.disabled,false);
  assert.equal(ui.googleConfirm.hidden,true);
  assert.ok(!calls.includes("googleComplete"));
});

test("create, guest transfer and resume each require their own explicit confirmation",async()=>{
  for(const [mode,title,hint,button] of [
    ["create","createTitle","googleCreate","confirmCreate"],
    ["link","linkTitle","googleLink","confirmLink"],
    ["resume","resumeTitle","googleResume","googleConfirm"]
  ]){
    const {ui,panel,calls,check,email}=await fixture(mode);
    ui.accountButton.onclick();
    ui.loginAgree.checked=true;ui.loginAgree.onchange();
    await ui.googleStart.onclick();
    await check();
    assert.equal(ui.googleUser.textContent,email);
    assert.equal(ui.accountTitle.textContent,strings.en[title]);
    assert.equal(ui.googleHintText.textContent,strings.en[hint]);
    assert.equal(ui.googleConfirm.textContent,strings.en[button]);
    assert.equal(ui.googleForm.hidden,true);
    assert.ok(!calls.includes("googleComplete"));
    await ui.googleConfirm.onclick();
    assert.equal(panel.signedIn(),true);
    assert.equal(ui.accountLabel.textContent,strings.en.signedLabel);
    assert.equal(calls.at(-1),"refresh");
    ui.closeAccount.onclick();
    ui.accountButton.onclick();
    await ui.googleLogout.onclick();
    assert.equal(ui.googleUser.textContent,"");
    assert.equal(panel.signedIn(),false);
    assert.equal(calls.at(-1),"refresh");
  }
});

test("the account summary switches from guest to free without resetting today's use",async()=>{
  const {ui,check}=await fixture("link");
  await ui.accountButton.onclick();
  assert.equal(ui.usageLeft.textContent,"20 min left");
  assert.equal(ui.usageCap.textContent,"30 min per day");
  assert.equal(ui.paidSoon.hidden,true);
  ui.loginAgree.checked=true;ui.loginAgree.onchange();
  await ui.googleStart.onclick();
  assert.equal(ui.accountUsage.hidden,true);
  await check();
  await ui.googleConfirm.onclick();
  ui.closeAccount.onclick();
  await ui.accountButton.onclick();
  assert.equal(ui.usageLeft.textContent,"50 min left");
  assert.equal(ui.usageCap.textContent,"60 min per day");
  assert.equal(ui.paidSoon.hidden,false);
  ui.closeAccount.onclick();
  assert.equal(ui.usageUser.textContent,"");
});
test("usage failures never display a guessed balance",async()=>{
  const {ui}=await fixture("offline");
  await ui.accountButton.onclick();
  assert.equal(ui.usageValues.hidden,true);
  assert.equal(ui.usageStatus.textContent,strings.en.usageFailed);
  assert.equal(ui.googleStart.hidden,false);
});

test("only the signed-in DEV summary offers deletion, and dismissing keeps the session",async()=>{
  for(const [mode,dev] of [["link",true],["signed",false],["expired",true],["signed",true]]){
    const {ui,panel,calls}=await fixture(mode,dev);
    await ui.accountButton.onclick();
    const visible=dev && mode==="signed";
    assert.equal(ui.deleteAccountSection.hidden,!visible);
    await ui.googleDeleteAccount.onclick();
    assert.equal(calls.includes("googleDeleteAccount"),visible);
    assert.equal(ui.account.open,true);
    assert.equal(panel.signedIn(),mode==="signed");
    ui.closeAccount.onclick();
    assert.equal(ui.deleteAccountSection.hidden,true);
    assert.equal(calls.includes("googleLogout"),false);
    if(visible){
      await ui.accountButton.onclick();
      assert.equal(ui.accountLabel.textContent,strings.en.signedLabel);
      assert.equal(ui.deleteAccountSection.hidden,false);
    }
  }
});
test("failure to open a browser is recoverable without sign-out",async()=>{
  const {ui,panel}=await fixture("blocked");
  await ui.accountButton.onclick();
  await ui.googleDeleteAccount.onclick();
  assert.equal(ui.googleError.hidden,false);
  assert.equal(ui.googleErrorText.textContent,strings.en.deleteOpenFailed);
  assert.equal(ui.googleErrorCode.textContent,"Error code 1027");
  assert.equal(ui.googleDeleteAccount.disabled,false);
  assert.equal(panel.signedIn(),true);
});
test("returning offline keeps the account, a revoked session clears its actions and recipient",async()=>{
  const {ui,panel,calls,setUsage}=await fixture("signed");
  await ui.accountButton.onclick();
  await ui.googleDeleteAccount.onclick();
  setUsage(null);
  await panel.refreshUsage();
  assert.equal(ui.accountLabel.textContent,strings.en.signedLabel);
  assert.equal(ui.deleteAccountSection.hidden,false);
  setUsage({expired:true});
  await panel.refreshUsage();
  assert.equal(panel.signedIn(),false);
  assert.equal(ui.deleteAccountSection.hidden,true);
  assert.equal(ui.accountUsage.hidden,true);
  assert.equal(ui.accountLabel.textContent,strings.en.expiredLabel);
  assert.equal(ui.googleHintCode.hidden,false);
  assert.equal(ui.googleHintCode.textContent,"Error code 1006");
  assert.equal(calls.at(-1),"refresh");
  assert.ok(!calls.includes("googleLogout"));
});

test("sign-in diagnostics work without the DEV flag and retain retryable input",async()=>{
  for(const dev of [true,false]){
    for(const [reason,code,invalid] of [
      ["wrongCode","1002",true],["loginNetwork","4001",false],
      ["loginSlow","4002",false],["loginLimited","1012",false],
      ["loginService","4003",false],["not-a-message","9999",false]
    ]){
      const replies={googlePreview:{authError:reason}};
      const {ui,check,calls}=await fixture("create",dev,replies);
      await ui.welcomeLogin.onclick();
      await check();
      assert.equal(ui.googleError.hidden,false);
      assert.equal(ui.googleErrorCode.textContent,"Error code "+code);
      assert.ok(!ui.googleErrorText.textContent.includes(code));
      assert.equal(ui.googleCode.hasAttribute("aria-invalid"),invalid);
      assert.equal(ui.googleCode.value,"ABCD-EF12-3456");
      assert.equal(ui.googleCheck.disabled,false);
      assert.equal(ui.googleForm.hidden,false);
      assert.ok(!calls.includes("googleComplete"));
      delete replies.googlePreview;
      await check();
      assert.equal(ui.googleError.hidden,true);
      assert.equal(ui.googleConfirm.hidden,false);
    }
  }
});

test("a stale request clears the code and offers a fresh browser sign-in",async()=>{
  for(const authError of ["loginTimeout","loginRestart"]){
    const {ui,check}=await fixture("link",false,{googlePreview:{authError}});
    await ui.welcomeLogin.onclick();
    await check();
    assert.equal(ui.googleHintText.textContent,strings.en[authError]);
    assert.equal(ui.googleHintCode.hidden,false);
    assert.equal(ui.googleHintCode.textContent,authError==="loginTimeout"?"Error code 1003":"Error code 1004");
    assert.equal(ui.googleRetry.hidden,false);
    assert.equal(ui.googleForm.hidden,true);
    assert.equal(ui.googleCode.value,"");
    await ui.googleRetry.onclick();
    assert.equal(ui.googleForm.hidden,false);
    assert.equal(ui.googleHintText.textContent,strings.en.googlePrompt);
    assert.equal(ui.googleHintCode.hidden,true);
  }
});

test("errors during browser start, confirmation or logout keep the actual sign-in state",async()=>{
  for(const [action,key] of [["googleStart","loginBrowser"],["googleComplete","loginStorage"],["googleLogout","loginSlow"]]){
    const logout=action==="googleLogout";
    const {ui,panel,check}=await fixture(logout?"signed":"create",false,{[action]:{authError:key}});
    if(logout){
      await ui.accountButton.onclick();
      await ui.googleLogout.onclick();
    }else{
      await ui.welcomeLogin.onclick();
      if(action==="googleComplete"){await check();await ui.googleConfirm.onclick()}
    }
    assert.equal(panel.signedIn(),logout);
    assert.equal(ui.googleErrorText.textContent,strings.en[key]);
    assert.equal(ui.googleError.hidden,false);
    assert.equal(ui.googleStart.hidden,logout);
    assert.equal(ui.googleLogout.hidden,!logout);
  }
});

test("the same support code survives a change of language",async t=>{
  const {setLanguage}=await import("../src/i18n.js");
  globalThis.document={documentElement:{},querySelectorAll:()=>[]};
  t.after(()=>{setLanguage("en");delete globalThis.document});
  const {ui,check}=await fixture("link",false,{googlePreview:{authError:"loginLimited"}});
  setLanguage("ja");
  await ui.welcomeLogin.onclick();
  await check();
  assert.match(ui.googleErrorText.textContent,/1分/);
  assert.equal(ui.googleErrorCode.textContent,"エラーコード 1012");
  setLanguage("en");
  assert.match(ui.googleErrorText.textContent,/minute/);
  assert.equal(ui.googleErrorCode.textContent,"Error code 1012");
});

test("correcting malformed input hides the support code and clears its accessible description",async()=>{
  const {ui}=await fixture("create");
  await ui.welcomeLogin.onclick();
  ui.googleCode.value="abcd1234xxxx";
  ui.googleCode.oninput();
  assert.equal(ui.googleError.hidden,false);
  assert.equal(ui.googleErrorText.textContent,strings.en.codeFormat);
  assert.equal(ui.googleErrorCode.textContent,"Error code 1001");
  assert.equal(ui.googleCode["aria-describedby"],"googleError");
  ui.googleCode.value="abcd1234ef56";
  ui.googleCode.oninput();
  assert.equal(ui.googleError.hidden,true);
  assert.equal(ui.googleCode.hasAttribute("aria-describedby"),false);
  assert.equal(ui.googleCheck.disabled,false);
});

test("a returning guest must opt in before launching Google, even after cancelling",async()=>{
  const {ui,calls}=await fixture("link",false,{},false);
  await ui.welcomeLogin.onclick();
  assert.equal(ui.loginConsent.hidden,false);
  assert.equal(ui.loginAgree.checked,false);
  assert.equal(ui.googleStart.disabled,true);
  await ui.googleStart.onclick();
  assert.ok(!calls.includes("googleStart"));
  ui.loginAgree.checked=true;ui.loginAgree.onchange();
  assert.equal(ui.googleStart.disabled,false);
  ui.closeAccount.onclick();
  await ui.accountButton.onclick();
  assert.equal(ui.loginAgree.checked,false);
  assert.equal(ui.googleStart.disabled,true);
});

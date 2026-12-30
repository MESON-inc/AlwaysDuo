import {firstConnection} from "./first-connection.js";
import {accountPanel} from "./account-panel.js";
import {put,text} from "./i18n.js";

const displayCode=code=>code?.match(/.{1,4}/g)?.join("-")??"";
const normalize=field=>field.value.toUpperCase().replace(/[-\s]/g,"");
const cli={kind:"cli",id:"cli"};
export function destinations(book,cloud){
  const local=book.rows.filter(r=>r.local).map(r=>({kind:"local",id:r.id,label:r.name+" · stdio"}));
  const valid=(cloud?.registrations??[]).filter(r=>r.until>Date.now());
  const remote=valid.map(r=>{
    const repeated=valid.some(other=>other!==r && other.client===r.client);
    return {kind:"cloud",id:r.id,label:repeated?r.client+" · #"+r.id.slice(-6):r.client,until:r.until};
  });
  return [...remote,...local];
}

export async function hub(ui,bridge,justAgreed){
  let book,cloud,rows=[],timer,expiry,rev=0,pending,checking=false;
  const current=()=>rows.find(r=>r.id===ui.recipient.value && (!r.until || r.until>Date.now()));
  const call=(action,args)=>bridge.connection(action,args).catch(()=>null);
  const dev=document.body.dataset?.environment==="dev";
  async function accountChanged(expired=false){
    ++rev;
    renderCloud(null);
    draw(expired && current()?.kind!=="cloud"?ui.recipient.value:"");
    ui.pcPanel.open=false;
    ui.pcList.replaceChildren();
    ui.inviteCode.textContent="";
    if(!expired)await refresh(true,"");
  }
  const account=ui.account && accountPanel(ui,call,accountChanged,dev,justAgreed);
  const picker=ui.firstConnection && firstConnection(ui,{
    available:()=>({rows,cloud}),choose,configure,
    catalog:()=>cloud && !cloud.unavailable?Promise.resolve():refresh(true)
  });
  function configure(route,provider){
    if(ui.hub.open)return;
    if(route==="cloud" && !cloud?.providers?.includes(provider))return;
    message("empty");
    ui.hub.dataset.route=route;
    if(route==="cloud"){
      ui.provider.value=provider;
      ui.addAI.open=true;
      ui.hubHeading.textContent=provider;
    }else{
      ui.other.open=true;
      put(ui.hubHeading,route==="skill"?"localCLI":"localMcp");
    }
    ui.hub.showModal();
    ui.hub.scrollTop=0;
    ui.hubHeading.focus();
  }
  function message(key="checking",error=false){
    ui.hubMessage.hidden=key==="empty";
    if(!ui.hubMessage.hidden)put(ui.hubMessage,key);
    ui.hubMessage.classList.toggle("error",error);
  }
  async function choose(id){
    ui.recipient.value=id;
    ui.recipient.onchange?.();
    if(!current()){
      if(!ui.hub.open)return picker?.render();
      return message("connectionFailed",true);
    }
    if(!ui.pairing.hidden)await cancel();
    if(ui.hub.open)ui.hub.close();
    if(document.body.classList.contains("setup"))await ui.skip.onclick();
  }
  function button(key,fn,confirm=false){
    const b=document.createElement("button");
    b.textContent=text(key);
    b.onclick=async()=>{
      if(confirm && !window.confirm(text("confirmDisconnect")))return;
      b.disabled=true;
      try{await fn()}finally{b.disabled=false}
    };
    return b;
  }
  function line(parent,label,...items){
    const row=document.createElement("div"),name=document.createElement("span");
    row.className="pair";
    name.textContent=label;
    row.append(name,...items);
    parent.append(row);
  }
  function draw(preferred){
    const id=preferred??ui.recipient.value;
    rows=[...destinations(book,cloud),cli];
    ui.recipient.replaceChildren(new Option(text("recipient"),""),...rows.map(r=>new Option(r.label??text("localCLI"),r.id)));
    ui.recipient.value=rows.some(r=>r.id===id)?id:"";
    ui.recipient.onchange?.();
    ui.cloudList.replaceChildren();
    ui.savedAI.hidden=!rows.some(row=>row.kind==="cloud");
    ui.localList.replaceChildren();
    for(const row of rows){
      if(row===cli)continue;
      const local=row.kind==="local";
      const actions=[button("use",()=>choose(row.id))];
      if(local)actions.push(button("copyConfig",async()=>{
        const ok=await call("copyConfig",{id:row.id});
        message(ok?"copiedConfig":"connectionFailed",!ok);
      }));
      if(local || !cloud.linked)actions.push(button("disconnect",async()=>{
        if(!await call(local?"removeLocal":"forget",{id:row.id}))return message("connectionFailed",true);
        await refresh(!local);
      },true));
      if(local)line(ui.localList,row.label,...actions);
      else{
        const expiry=document.createElement("time"),date=new Date(row.until);
        expiry.className="registrationExpiry";
        expiry.dateTime=date.toISOString();
        expiry.textContent=text("expiresOn")+date.toLocaleDateString(undefined,{
          year:"numeric",month:"2-digit",day:"2-digit"
        });
        line(ui.cloudList,row.label,expiry,...actions);
      }
    }
  }
  function renderCloud(info){
    cloud=info;
    ui.provider.replaceChildren(...(info?.providers??[]).map(name=>new Option(name,name)));
    put(ui.reloadAI,info?"recheck":"cloudCheck");
    ui.reloadAI.classList.toggle("primary",!info);
    ui.provider.hidden=ui.pair.hidden=!ui.provider.value;
    ui.provider.disabled=ui.pair.disabled=!ui.provider.value;
    const saved=!!info?.registrations?.length;
    ui.savedAI.hidden=!saved;
    ui.addAI.hidden=!ui.provider.value;
    ui.addAI.open=!saved && !!ui.provider.value;
    ui.pcPanel.hidden=!info || (!saved && account?.signedIn() && !info.linked);
    ui.pcOwner.hidden=!info?.owner || !info?.registrations.length;
    ui.pcJoin.hidden=account?.signedIn() || !info || info.linked || !!info.registrations.length;
    ui.pcMember.hidden=!info?.linked;
    ui.memberName.textContent=info?.member?.name??"";
    ui.memberProof.textContent=displayCode(info?.pending?.proof);
    if(info?.pending)expire(info.pending.until);
  }
  async function refresh(network=true,preferred){
    if(checking)return;
    checking=true;
    const version=rev;
    try{
      const saved=await call("info");
      if(!saved)return message("connectionFailed",true);
      book=saved;
      ui.endpoint.value=book.url;
      ui.cloudPanel.hidden=!book.url;
      ui.noRelay.hidden=!!book.url;
      if(network && book.url){
        message();
        const info=await call("inspect");
        if(version!==rev)return;
        renderCloud(info);
        if(!info || info.unavailable)message("connectionFailed",true);
        else message("empty");
      }
      draw(preferred);
    }finally{checking=false}
  }
  function expire(until){
    clearTimeout(expiry);
    expiry=setTimeout(()=>{ui.inviteCode.textContent=ui.memberProof.textContent=""},Math.max(0,until-Date.now()));
  }
  function cancel(){
    ++rev;
    clearTimeout(timer);
    ui.pin.textContent="";
    ui.pairing.hidden=true;
    ui.provider.disabled=ui.pair.disabled=!ui.provider.value;
    ui.reloadAI.disabled=false;
    return call("cancel");
  }
  ui.hub.onclose=()=>{
    void cancel();
    clearTimeout(expiry);
    ui.inviteCode.textContent=ui.memberProof.textContent="";
    ui.pcCode.value=ui.pcName.value=ui.proof.value=ui.nickname.value="";
    ui.pcPanel.open=ui.other.open=false;
    ui.pendingPC.hidden=true;
    delete ui.hub.dataset.route;
    put(ui.hubHeading,"connectAI");
    picker?.render();
    message("empty");
  };
  ui.closeHub.onclick=()=>ui.hub.close();
  ui.copyUrl.onclick=async()=>message(await call("copyUrl")?"copied":"connectionFailed");
  ui.reloadAI.onclick=async()=>{
    ui.reloadAI.disabled=true;
    try{await refresh()}finally{ui.reloadAI.disabled=false}
  };
  ui.addAI.ontoggle=()=>{if(!ui.addAI.open && !ui.pairing.hidden)ui.addAI.open=true};
  ui.cancelPair.onclick=async()=>{
    await cancel();
    if(ui.hub.dataset.route==="cloud")message("empty");
    else await refresh();
  };
  ui.pair.onclick=async()=>{
    const version=++rev,client=ui.provider.value;
    ui.pairing.hidden=false;
    ui.addAI.open=true;
    ui.pairing.scrollIntoView({block:"nearest"});
    ui.provider.disabled=ui.pair.disabled=ui.reloadAI.disabled=true;
    message();
    async function poll(first){
      const state=await call(first?"register":"status",{client});
      if(version!==rev)return;
      if(["pending","opening"].includes(state?.status)){
        if(!ui.pin.textContent && state.pin){
          ui.pin.textContent=displayCode(state.pin);
          ui.pairing.scrollIntoView({block:"nearest"});
        }
        message("empty");
        timer=setTimeout(()=>poll(false),750);
        return;
      }
      await cancel();
      if(state?.status!=="paired" || state.client!==client)return message("connectionFailed",true);
      const guided=ui.hub.dataset.route==="cloud";
      await refresh(true,state.registrationId);
      if(guided && ui.hub.open && current()?.id===state.registrationId)await choose(state.registrationId);
    }
    await poll(true);
  };
  async function pc(action,data){
    const version=rev;
    const answer=await call(action,data);
    if(version!==rev)return;
    if(!answer)return message("connectionFailed",true);
    if(action==="invite"){
      ui.inviteCode.textContent=displayCode(answer.code);
      expire(answer.until);
      return message("inviteHint");
    }
    if(action==="claim" || action==="clear"){await account?.update();return refresh()}
    pending=answer.pending;
    ui.pendingPC.hidden=!pending;
    ui.pendingName.textContent=pending?.name??"";
    ui.proof.value="";
    if(pending || action!=="list")ui.inviteCode.textContent="";
    ui.pcList.replaceChildren();
    for(const row of answer.members)
      line(ui.pcList,row.name,button("disconnect",()=>pc("remove",{id:row.id}),true));
    message(pending?"proofPrompt":"chooseHint");
  }
  ui.pcPanel.ontoggle=()=>{if(ui.pcPanel.open && !ui.pcOwner.hidden)void pc("list")};
  ui.invite.onclick=()=>pc("invite");
  ui.listPC.onclick=()=>pc("list");
  ui.claim.onclick=()=>{
    const code=normalize(ui.pcCode),name=ui.pcName.value.trim();
    ui.pcCode.value="";
    if(!/^[0-9A-F]{12}$/.test(code) || !/^[\p{L}\p{N} ._-]{1,32}$/u.test(name))return message("claimHint",true);
    return pc("claim",{code,name});
  };
  ui.approve.onclick=()=>{
    const proof=normalize(ui.proof);
    if(!pending || !/^[0-9A-F]{8}$/.test(proof))return message("proofPrompt",true);
    return pc("approve",{id:pending.id,proof});
  };
  ui.reject.onclick=()=>pending && pc("cancelInvite",{id:pending.id});
  ui.clearPC.onclick=()=>window.confirm(text("confirmClear")) && pc("clear");
  ui.newLocal.onclick=async()=>{
    const name=ui.nickname.value.trim().normalize("NFC");
    if(!name || book.rows.some(r=>r.name===name))return message("nickname",true);
    const created=await call("create",{name});
    if(!created)return message("connectionFailed",true);
    ui.nickname.value="";
    await refresh(false,created.changed);
    message("localHint");
  };
  ui.chooseCLI.onclick=()=>choose("cli");
  async function path(action="check",expected){
    ui.pathAction.disabled=true;
    const {state,shadowed}=await bridge.cli(action,expected).catch(()=>({state:"error"}));
    const ready=state==="ready";
    put(ui.pathAction,ready?"removePath":"installPath");
    ui.pathAction.disabled=!["ready","missing","repair","previous"].includes(state);
    put(ui.pathHint,shadowed || ui.pathAction.disabled?"pathConflict":"pathHint");
    ui.pathAction.onclick=()=>path(ready?"remove":"install",state);
  }
  ui.other.ontoggle=()=>{if(ui.other.open && ui.hub.dataset.route!=="mcp")void path()};
  ui.install.onclick=()=>picker.start(book.url);
  ui.manage.onclick=async()=>{
    ui.hub.showModal();
    ui.hubHeading.focus();
    ui.hub.scrollTop=0;
    if(ui.hub.open)await refresh(!!cloud || current()?.kind==="cloud");
  };
  ui.language.addEventListener("click",()=>draw());
  book=await call("info")??{rows:[],last:"",url:""};
  if(book.url && (dev || document.body.dataset?.environment==="prod"))await account?.update();
  renderCloud(null);
  draw(book.last);
  if(book.url && book.last && !current())await refresh(true,book.last);
  return {current,account,accountChanged};
}

import {put,text} from "./i18n.js";

// The first visit uses the same registrations, credentials and confirmation
// actions as the connection manager. Browsing the choices never starts sharing.
export function firstConnection(ui,{catalog,available,choose,configure}){
  let stage,origin,loading=false;
  const first=ui.firstConnection;
  function show(next){
    stage=next;
    first.hidden=false;
    ui.welcomePage.hidden=true;
    ui.methodChoices.hidden=next!=="methods";
    ui.localChoices.hidden=next!=="local";
    ui.cloudChoices.hidden=next!=="cloud";
    put(ui.choiceHeading,next==="methods"?"howToConnect":next==="cloud"?"whichAI":"localChoice");
    render();
    ui.choiceHeading.focus();
  }
  function option(label,run){
    const button=document.createElement("button");
    button.type="button";
    button.textContent=label;
    button.onclick=run;
    return button;
  }
  function render(){
    if(first.hidden)return;
    const {rows,cloud}=available();
    const saved=rows.filter(r=>r.kind!=="cli" && (!r.until || r.until>Date.now()) &&
      (stage==="methods" || stage===r.kind));
    ui.savedChoices.hidden=!saved.length;
    ui.savedChoices.replaceChildren(...saved.map(row=>option(row.label+" · "+text("savedChoice"),()=>choose(row.id))));
    if(stage!=="cloud")return;
    const providers=cloud?.providers??[];
    ui.providerChoices.replaceChildren(...providers.map(name=>option(name,()=>configure("cloud",name))));
    ui.providerTitle.hidden=!saved.length || !providers.length;
    ui.choiceRetry.hidden=loading || !!providers.length || !!cloud?.linked;
    ui.choiceStatus.hidden=!loading && !!cloud && !cloud.unavailable && !!(saved.length || providers.length);
    put(ui.choiceStatus,loading?"loadingAI":cloud?.linked?"linkedHint":"cloudUnavailable");
    ui.choiceStatus.classList.toggle("error",!loading && !cloud?.linked);
  }
  async function openCloud(){
    if(loading)return show("cloud");
    loading=true;
    show("cloud");
    try{await catalog()}finally{
      loading=false;
      if(stage==="cloud")render();
    }
  }
  function start(url){
    origin=url;
    show(origin?"methods":"local");
  }
  ui.pickCloud.onclick=ui.choiceRetry.onclick=openCloud;
  ui.pickLocal.onclick=()=>show("local");
  ui.pickMcp.onclick=()=>configure("mcp");
  ui.pickSkill.onclick=()=>configure("skill");
  ui.choiceBack.onclick=()=>{
    if(origin && stage!=="methods")return show("methods");
    first.hidden=true;
    ui.welcomePage.hidden=false;
    (ui.guestOptions.hidden?ui.install:ui.startGuest).focus();
  };
  ui.choiceSkip.onclick=()=>ui.skip.onclick();
  ui.language.addEventListener("click",render);
  return {start,render};
}

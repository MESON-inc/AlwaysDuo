// Isolated preload for the local panel only. No API is exposed to the page.
const {ipcRenderer}=require("electron");
window.addEventListener("DOMContentLoaded",async()=>{
  const el=id=>document.getElementById(id);
  const t=await ipcRenderer.invoke("guide:init");
  if(!t)return;
  document.documentElement.lang=t.lang;
  document.title=t.name;
  el("badge").textContent=t.badge;
  el("badge").hidden=!t.badge;
  document.querySelector("img").src=t.icon;
  el("title").textContent=t.title;
  el("action").textContent=t.drag;
  el("hint").textContent=t.hint;
  document.body.classList.toggle("allowed",t.preview);
  el("close").ariaLabel=t.close;
  const close=()=>ipcRenderer.send("guide:close");
  el("close").onclick=close;
  window.addEventListener("keydown",e=>{if(e.key==="Escape")close()});
  el("card").addEventListener("dragstart",e=>{
    e.preventDefault();
    if(e.isTrusted && el("card").draggable)ipcRenderer.send("guide:drag");
  });
  ipcRenderer.on("guide:fallback",()=>{el("hint").textContent=t.fallback});
  ipcRenderer.on("guide:granted",()=>{
    el("card").draggable=false;
    document.body.classList.add("done");
    el("action").textContent=t.done;
    el("hint").textContent=t.restart;
  });
});

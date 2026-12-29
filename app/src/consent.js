// Return true only for a new agreement in this visit. A returning guest
// signing in later gets an unchecked box in the account panel.
export async function consent(ui,bridge){
  for(const button of document.querySelectorAll("[data-document]")){
    const error=button.closest(".legalLinks").querySelector("[role=alert]");
    button.onclick=async()=>{
      error.hidden=await bridge.legalOpen(button.dataset.document,document.documentElement.lang).catch(()=>false);
    };
  }
  const status=await bridge.legalStatus();
  if(!status.accepted){
    ui.legalPage.hidden=false;
    ui.agree.checked=false;
    ui.agreeNext.disabled=true;
    ui.agree.onchange=()=>{ui.agreeNext.disabled=!ui.agree.checked};
    await new Promise(resolve=>{
      ui.agreeNext.onclick=async()=>{
        if(!ui.agree.checked || ui.agreeNext.disabled)return;
        ui.agree.disabled=ui.agreeNext.disabled=true;
        if(await bridge.legalAccept(status.revision).catch(()=>false))return resolve();
        ui.agree.disabled=ui.agreeNext.disabled=false;
        ui.agreeError.hidden=false;
      };
    });
    ui.legalPage.hidden=true;
  }
  ui.welcomePage.hidden=false;
  return !status.accepted;
}

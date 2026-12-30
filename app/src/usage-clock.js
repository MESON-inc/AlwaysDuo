// The server owns the daily allowance. Between reads only count down after
// the relay forwards the first AI request, never during preview or pairing.
export function usageClock(read, render) {
  let account, balance, anchor, running=false, revision=0, timer, refreshAt;
  function remaining(now) {
    return balance && Math.max(0,balance.remainingMs-(running?Math.max(0,now-anchor):0));
  }
  function tick() {
    clearTimeout(timer);
    const now=Date.now();
    if(balance?.resetAt<=now){balance=null;refreshAt=now}
    const ms=remaining(now);
    render(ms);
    if(!account)return;
    if(now>=refreshAt)void sync();
    // Only repaint when the rounded display changes.
    const unit=ms<=60000?1000:60000;
    const next=running && ms>0 ? (ms%unit || unit) : Infinity;
    const delay=Math.min(next,refreshAt-now,(balance?.resetAt??Infinity)-now);
    if(Number.isFinite(delay))timer=setTimeout(tick,delay);
  }
  async function sync() {
    if(!account)return;
    const request=++revision;
    refreshAt=Infinity;
    const data=await read().catch(()=>null);
    if(request!==revision)return;
    anchor=Date.now();
    balance=data?.resetAt<=anchor ? null : data;
    refreshAt=anchor+(balance?60000:15000);
    tick();
  }
  return {
    show(next) {
      if(account===next)return;
      ++revision;
      clearTimeout(timer);
      account=next;
      running=false;
      balance=null;
      render(null);
      if(account)void sync();
    },
    start(firstRequestAt) {
      if(!account || running || !firstRequestAt)return;
      running=true;
      anchor=Math.max(anchor??0,firstRequestAt);
      void sync();
      tick();
    },
    stop(exhausted) {
      if(!account || (!running && !exhausted))return;
      if(balance || exhausted)balance={...balance,remainingMs:exhausted?0:remaining(Date.now())};
      running=false;
      void sync();
      tick();
    },
    sync
  };
}

export function timeLabel(ms) {
  if(!ms)return ["limitReached",0,"urgent"];
  if(ms<=60000)return ["secondsLeft",Math.ceil(ms/1000),"urgent"];
  return ["usageRemaining",Math.ceil(ms/60000),ms<=300000?"low":"normal"];
}

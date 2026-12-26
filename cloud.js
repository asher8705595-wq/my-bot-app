// Runs on GitHub's servers on a schedule. Paper trading only: it never sends an order anywhere.
const fs=require("fs"),vm=require("vm"),E=require("./engine.js");
const{MODES,GROUPS}=vm.runInNewContext(fs.readFileSync(__dirname+"/config.js","utf8")+";({MODES,GROUPS})");
const SYMS=["BTCUSDT","ETHUSDT","SOLUSDT"],GS=g=>g==="fut"?GROUPS.fut.syms:SYMS,HL=process.env.HL||"https://api.hyperliquid.xyz/info",IV={5:"5m",15:"15m",60:"1h",240:"4h"},RISK=45,F=process.argv[2]||"state.json",DAY=86400;
const BASE=process.env.BASE||"https://data-api.binance.vision";
const REST=180*DAY; // a bot that failed may return after 180 days
async function get(u){for(let i=0;;i++){try{const r=await fetch(u,{signal:AbortSignal.timeout(15000)});if(r.ok)return await r.json();throw new Error("HTTP "+r.status)}catch(e){if(i>=3)throw e;await new Promise(r=>setTimeout(r,2000*(i+1)))}}}
async function history(y,tf,from){
  if(GROUPS.fut.syms.includes(y)){for(let i=0;;i++){try{const r=await fetch(HL,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({type:"candleSnapshot",req:{coin:"xyz:"+y,interval:IV[tf],startTime:from*1e3,endTime:Date.now()}}),signal:AbortSignal.timeout(15000)});if(!r.ok)throw new Error("HTTP "+r.status);return(await r.json()).map(k=>({t:k.t/1e3,o:+k.o,h:+k.h,l:+k.l,c:+k.c,v:+k.v}))}catch(e){if(i>=3)throw e;await new Promise(r=>setTimeout(r,2000*(i+1)))}}}
  const a=[];for(;;){const r=await get(`${BASE}/api/v3/klines?symbol=${y}&interval=${IV[tf]}&startTime=${from*1e3}&limit=1000`);for(const k of r)a.push({t:k[0]/1e3,o:+k[1],h:+k[2],l:+k[3],c:+k[4],v:+k[5]});if(r.length<1000)return a;from=a[a.length-1].t+tf*60}}
// Optional: mirrors the open trades to an Alpaca PAPER account. The address is fixed to the paper server, so real money is never reachable.
const PAPER=process.env.PAPER_TEST||"https://paper-api.alpaca.markets",PAIR={BTCUSDT:"BTC/USD",ETHUSDT:"ETH/USD",SOLUSDT:"SOL/USD"};
async function demo(out){
  const id=process.env.ALPACA_KEY,key=process.env.ALPACA_SECRET;if(!id||!key)return;
  const api=async(p,body)=>{const r=await fetch(PAPER+"/v2/"+p,{method:body?"POST":"GET",headers:{"APCA-API-KEY-ID":id,"APCA-API-SECRET-KEY":key,"content-type":"application/json"},body:body&&JSON.stringify(body),signal:AbortSignal.timeout(15000)});if(!r.ok)throw new Error("Alpaca HTTP "+r.status);return r.json()};
  try{
    const have={};for(const p of await api("positions"))have[p.symbol.replace("/","")]=p;
    const busy=new Set((await api("orders?status=open")).map(o=>o.symbol.replace("/",""))),orders=[];
    for(const y of SYMS){const s=PAIR[y],k=s.replace("/","");if(busy.has(k))continue;
      const net=[...out.modes.pro.open,...out.modes.ict.open].filter(p=>p.sym===y).reduce((a,p)=>a+p.side*p.qty,0); // crypto cannot be sold short there, so a net short means no position
      const q=have[k]?+have[k].qty_available:0,px=H_LAST[y],want=Math.max(0,net),diff=want-q;
      if(Math.abs(diff)*px<15&&!(want===0&&q>0))continue;
      const qty=want===0&&q>0?have[k].qty_available:Math.abs(diff).toFixed(4);if(!+qty)continue;
      await api("orders",{symbol:s,qty,side:diff>0?"buy":"sell",type:"market",time_in_force:"gtc"});orders.push({sym:y,side:diff>0?1:-1,qty:+qty})}
    const a=await api("account");out.demo={equity:+a.equity,today:+(a.equity-a.last_equity).toFixed(2),orders};
  }catch(e){out.demo={error:String(e.message)}}
  console.log("demo",JSON.stringify(out.demo));
}
const H_LAST={};
(async()=>{
  let old={};try{old=JSON.parse(fs.readFileSync(F,"utf8"))}catch(e){}
  const now=Math.floor(Date.now()/1e3),start=old.start||now,out={start,checked:now,seats:(old.seats||MODES.pro.map((s,i)=>({n:i+1,id:s.id,from:start,to:null}))).map(q=>({g:"pro",...q})),events:old.events||[],modes:{}},H={};
  for(const g of["ict","fut"])if(!out.seats.some(q=>q.g===g))MODES[g].forEach((s,i)=>out.seats.push({g,n:i+1,id:s.id,from:now,to:null}));
  for(const y of SYMS)for(const tf of[240,60,5])H[y+tf]=E.prep(E.make(await history(y,tf,(tf===5?now:Math.min(start,now-365*DAY))-(tf===5?10:700)*tf*60)));
  const up={pro:true,ict:true,fut:true};try{for(const y of GROUPS.fut.syms)for(const tf of[240,60])H[y+tf]=E.prep(E.make(await history(y,tf,Math.min(start,now-365*DAY)-700*tf*60)))}catch(e){up.fut=false;console.log("futures prices unavailable",e.message)}
  out.up=up;
  for(const y of SYMS){const d=H[y+5];H_LAST[y]=d.c[d.n-1]}
  const run=(s,o)=>GS(s.g).flatMap(y=>{const r=E.run(H[y+s.tf],s.id,s.p,{live:true,cost:GROUPS[s.g].cost||.0005,...o});return[{y,s,r}]});
  const bot=q=>({...GROUPS[q.g].pool.find(s=>s.id===q.id),g:q.g}),all=S=>S.flatMap(x=>x.r.trades).sort((a,b)=>a.xt-b.xt);
  const measure=q=>{let e=0,p=0;const T=all(run(bot(q),{from:q.from-bot(q).tf*60,to:q.to}));for(const t of T){e+=t.R/GS(q.g).length;p=Math.max(p,e)}q.n_trades=T.length;q.R=+e.toFixed(2);q.dd=+(p-e).toFixed(2)};
  for(const q of out.seats)if(up[q.g])measure(q);
  for(const q of out.seats.filter(q=>up[q.g]&&!q.to&&q.dd>=GROUPS[q.g].limit)){q.to=now;out.events.push({t:now,g:q.g,n:q.n,out:q.id})}
  for(const g in GROUPS)if(up[g])for(let n=1;n<=GROUPS[g].seats;n++){if(out.seats.some(q=>q.g===g&&q.n===n&&!q.to))continue; // empty seat: best tested bot of the last year, or wait
    const c=GROUPS[g].pool.filter(s=>!out.seats.some(q=>q.g===g&&q.id===s.id&&(!q.to||q.to+REST>now))).map(s=>[E.stats(all(run({...s,g},{})),now-365*DAY,now),s]).filter(([z])=>z.n>=8&&z.R>0).sort((a,b)=>b[0].t-a[0].t)[0];
    if(c){const q={g,n,id:c[1].id,from:now,to:null};measure(q);out.seats.push(q);out.events.push({t:now,g,n,in:q.id})}}
  for(const m in MODES){if(!up[m]){if(old.modes&&old.modes[m])out.modes[m]=old.modes[m];continue}const T=[],O=[],runs=out.seats.filter(q=>q.g===m).flatMap(q=>run(bot(q),{from:q.from-bot(q).tf*60,to:q.to}));
    for(const{y,s,r}of runs){const k={sym:y,id:s.id,tf:s.tf};for(const t of r.trades)T.push({...k,side:t.side,t:t.t,entry:t.entry,xt:t.xt,exit:t.exit,why:t.why,pnl:+(t.R*RISK).toFixed(2)});if(r.pos)O.push({...k,qty:+(RISK*r.pos.sc/r.pos.d).toPrecision(6),side:r.pos.side,t:r.pos.t,entry:r.pos.entry,stop:r.pos.stop})}
    T.sort((a,b)=>a.xt-b.xt);out.modes[m]={closed:T.length,wins:T.filter(t=>t.pnl>0).length,pnl:+T.reduce((a,t)=>a+t.pnl,0).toFixed(2),open:O,trades:T.slice(-200)}}
  await demo(out);
  fs.writeFileSync(F,JSON.stringify(out,null,1));for(const m in out.modes)console.log(m,out.modes[m].closed,out.modes[m].pnl,"open",out.modes[m].open.length);console.log(JSON.stringify(out.seats),JSON.stringify(out.events));
})().catch(e=>{console.error(e);process.exit(1)});

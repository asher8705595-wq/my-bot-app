// Runs on GitHub's servers on a schedule. Paper trading only: it never sends an order anywhere.
const fs=require("fs"),vm=require("vm"),E=require("./engine.js");
const MODES=vm.runInNewContext(fs.readFileSync(__dirname+"/config.js","utf8")+";MODES");
const SYMS=["BTCUSDT","ETHUSDT","SOLUSDT"],IV={5:"5m",15:"15m",60:"1h",240:"4h"},RISK=45,F=process.argv[2]||"state.json",DAY=86400;
const BASE=process.env.BASE||"https://data-api.binance.vision";
const LIMIT=12,REST=180*DAY; // a bot leaves after a 12R drawdown and may return after 180 days
const POOL=[...MODES.pro,{id:"rsi",tf:240,p:{lo:20,k:2,exit:"r2",trend:200,be:0}},{id:"fvg",tf:240,p:{exit:"r3",trend:200,kz:0,be:0}}];
async function get(u){for(let i=0;;i++){try{const r=await fetch(u,{signal:AbortSignal.timeout(15000)});if(r.ok)return await r.json();throw new Error("HTTP "+r.status)}catch(e){if(i>=3)throw e;await new Promise(r=>setTimeout(r,2000*(i+1)))}}}
async function history(y,tf,from){const a=[];for(;;){const r=await get(`${BASE}/api/v3/klines?symbol=${y}&interval=${IV[tf]}&startTime=${from*1e3}&limit=1000`);for(const k of r)a.push({t:k[0]/1e3,o:+k[1],h:+k[2],l:+k[3],c:+k[4],v:+k[5]});if(r.length<1000)return a;from=a[a.length-1].t+tf*60}}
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
  const now=Math.floor(Date.now()/1e3),start=old.start||now,out={start,checked:now,seats:old.seats||MODES.pro.map((s,i)=>({n:i+1,id:s.id,from:start,to:null})),events:old.events||[],modes:{}},H={};
  for(const y of SYMS)for(const tf of[240,60,15,5])H[y+tf]=E.prep(E.make(await history(y,tf,(tf===240?Math.min(start,now-365*DAY):start)-700*tf*60)));
  for(const y of SYMS){const d=H[y+5];H_LAST[y]=d.c[d.n-1]}
  const run=(s,o)=>SYMS.flatMap(y=>{const r=E.run(H[y+s.tf],s.id,s.p,{live:true,...o});return[{y,s,r}]});
  const bot=id=>POOL.find(s=>s.id===id),all=S=>S.flatMap(x=>x.r.trades).sort((a,b)=>a.xt-b.xt);
  const measure=q=>{let e=0,p=0;const T=all(run(bot(q.id),{from:q.from-240*60,to:q.to}));for(const t of T){e+=t.R/SYMS.length;p=Math.max(p,e)}q.n_trades=T.length;q.R=+e.toFixed(2);q.dd=+(p-e).toFixed(2)};
  for(const q of out.seats)measure(q);
  for(const q of out.seats.filter(q=>!q.to&&q.dd>=LIMIT)){q.to=now;out.events.push({t:now,n:q.n,out:q.id})}
  for(let n=1;n<=MODES.pro.length;n++){if(out.seats.some(q=>q.n===n&&!q.to))continue; // empty seat: best tested bot of the last year, or wait
    const c=POOL.filter(s=>!out.seats.some(q=>q.id===s.id&&(!q.to||q.to+REST>now))).map(s=>[E.stats(all(run(s,{})),now-365*DAY,now),s]).filter(([z])=>z.n>=8&&z.R>0).sort((a,b)=>b[0].t-a[0].t)[0];
    if(c){const q={n,id:c[1].id,from:now,to:null};measure(q);out.seats.push(q);out.events.push({t:now,n,in:q.id})}}
  for(const m in MODES){const T=[],O=[],runs=m==="pro"?out.seats.flatMap(q=>run(bot(q.id),{from:q.from-240*60,to:q.to})):MODES[m].flatMap(s=>run(s,{from:start-s.tf*60}));
    for(const{y,s,r}of runs){const k={sym:y,id:s.id,tf:s.tf};for(const t of r.trades)T.push({...k,side:t.side,t:t.t,entry:t.entry,xt:t.xt,exit:t.exit,why:t.why,pnl:+(t.R*RISK).toFixed(2)});if(r.pos)O.push({...k,qty:+(RISK*r.pos.sc/r.pos.d).toPrecision(6),side:r.pos.side,t:r.pos.t,entry:r.pos.entry,stop:r.pos.stop})}
    T.sort((a,b)=>a.xt-b.xt);out.modes[m]={closed:T.length,wins:T.filter(t=>t.pnl>0).length,pnl:+T.reduce((a,t)=>a+t.pnl,0).toFixed(2),open:O,trades:T.slice(-200)}}
  await demo(out);
  fs.writeFileSync(F,JSON.stringify(out,null,1));for(const m in out.modes)console.log(m,out.modes[m].closed,out.modes[m].pnl,"open",out.modes[m].open.length);console.log(JSON.stringify(out.seats),JSON.stringify(out.events));
})().catch(e=>{console.error(e);process.exit(1)});

// Runs on GitHub's servers on a schedule. Paper trading only: it never sends an order anywhere.
const fs=require("fs"),vm=require("vm"),E=require("./engine.js");
const{MODES,GROUPS,CAP}=vm.runInNewContext(fs.readFileSync(__dirname+"/config.js","utf8")+";({MODES,GROUPS,CAP})");
const SYMS=["BTCUSDT","ETHUSDT","SOLUSDT"],GS=g=>g==="fut"?GROUPS.fut.syms:SYMS,HL=process.env.HL||"https://api.hyperliquid.xyz/info",IV={5:"5m",15:"15m",60:"1h",240:"4h"},RISK=45,F=process.argv[2]||"state.json",DAY=86400;
const BASE=process.env.BASE||"https://data-api.binance.vision";
const REST=180*DAY; // a bot that failed may return after 180 days
async function get(u){for(let i=0;;i++){try{const r=await fetch(u,{signal:AbortSignal.timeout(15000)});if(r.ok)return await r.json();throw new Error("HTTP "+r.status)}catch(e){if(i>=3)throw e;await new Promise(r=>setTimeout(r,2000*(i+1)))}}}
async function history(y,tf,from){
  if(GROUPS.fut.syms.includes(y)){for(let i=0;;i++){try{const r=await fetch(HL,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({type:"candleSnapshot",req:{coin:"xyz:"+y,interval:IV[tf],startTime:from*1e3,endTime:Date.now()}}),signal:AbortSignal.timeout(15000)});if(!r.ok)throw new Error("HTTP "+r.status);return(await r.json()).map(k=>({t:k.t/1e3,o:+k.o,h:+k.h,l:+k.l,c:+k.c,v:+k.v}))}catch(e){if(i>=3)throw e;await new Promise(r=>setTimeout(r,2000*(i+1)))}}}
  const a=[];for(;;){const r=await get(`${BASE}/api/v3/klines?symbol=${y}&interval=${IV[tf]}&startTime=${from*1e3}&limit=1000`);for(const k of r)a.push({t:k[0]/1e3,o:+k[1],h:+k[2],l:+k[3],c:+k[4],v:+k[5]});if(r.length<1000)return a;from=a[a.length-1].t+tf*60}}
// Optional: mirrors the open trades to an Alpaca PAPER account. The address is fixed to the paper server, so real money is never reachable.
const PAPER=process.env.PAPER_TEST||"https://paper-api.alpaca.markets",PAIR={BTCUSDT:"BTC/USD",ETHUSDT:"ETH/USD",SOLUSDT:"SOL/USD"};
async function demo(out,old){
  const id=process.env.ALPACA_KEY,secret=process.env.ALPACA_SECRET;if(!id||!secret)return;
  const api=async(p,body,method)=>{const r=await fetch(PAPER+"/v2/"+p,{method:method||(body?"POST":"GET"),headers:{"APCA-API-KEY-ID":id,"APCA-API-SECRET-KEY":secret,"content-type":"application/json"},body:body&&JSON.stringify(body),signal:AbortSignal.timeout(15000)});const x=await r.text();if(!r.ok){const e=new Error("Alpaca HTTP "+r.status+" "+p.split("?")[0].split("/")[0]);e.status=r.status;throw e}return x?JSON.parse(x):null};
  const prev=old.demo||{},legs=JSON.parse(JSON.stringify(prev.legs||{})),orders=[],problems=[],now=out.checked,sleep=t=>new Promise(r=>setTimeout(r,t)),END=["filled","canceled","expired","rejected"];
  try{
    const info={};for(const a of await api("assets?asset_class=crypto"))info[a.symbol]=a;
    const down=(x,inc)=>{inc=String(+inc<1e-6?(+inc).toFixed(9):+inc);const n=(inc.split(".")[1]||"").replace(/0+$/,"").length;return(Math.floor(x/+inc+1e-6)*+inc).toFixed(n)};
    const A=y=>info[PAIR[y]]||{},qtyOf=(x,y)=>down(x,A(y).min_trade_increment||1e-4),pxOf=(x,y)=>down(x,A(y).price_increment||.01),tiny=(q,y)=>+q<=0||+q<+(A(y).min_order_size||0)||q*H_LAST[y]<2;
    const held=async y=>{const p=(await api("positions")).find(p=>p.symbol.replace("/","")===PAIR[y].replace("/",""));return p?{qty:+p.qty,free:+p.qty_available}:{qty:0,free:0}};
    const settle=async oid=>{let o;for(let i=0;i<12;i++){o=await api("orders/"+oid);if(END.includes(o.status))return o;await sleep(700)}return o};
    const market=async(y,side,qty,cid)=>{const o=await api("orders",{symbol:PAIR[y],qty:String(qty),side,type:"market",time_in_force:"gtc",...(cid?{client_order_id:cid}:{})});orders.push({sym:y,side:side==="buy"?1:-1,qty:+qty});return settle(o.id)};
    // Removes the protective stop. Returns true if it already sold the whole leg.
    const drop=async l=>{if(!l.stop)return false;let o=await api("orders/"+l.stop);if(!END.includes(o.status)){try{await api("orders/"+l.stop,null,"DELETE")}catch(e){if(e.status!==422&&e.status!==404)throw e}o=await settle(l.stop);if(!END.includes(o.status))throw new Error("stop order did not close")}l.qty-=+o.filled_qty||0;l.stop=null;return o.status==="filled"};
    const alone=(y,k)=>!Object.keys(legs).some(q=>q!==k&&legs[q].sym===y&&!legs[q].done);
    const close=async(k,l)=>{if(l.done||await drop(l)){l.done=true;return}const h=await held(l.sym),q=qtyOf(alone(l.sym,k)?h.free:Math.min(l.qty,h.free),l.sym);if(!tiny(q,l.sym))await market(l.sym,"sell",q);l.done=true};
    const longs={};for(const g of["pro","ict"])for(const p of(out.modes[g]||{open:[]}).open)if(p.side>0&&PAIR[p.sym])longs[[g,p.id,p.sym,p.t].join("-")]={...p,g};
    if(old.demo&&!prev.legs)for(const y of SYMS){ // first run with separate legs: adopt what the account already holds
      const h=await held(y),L=Object.entries(longs).filter(([,p])=>p.sym===y&&p.t<now-600),sum=L.reduce((a,[,p])=>a+p.qty,0);
      for(const[k,p]of L)legs[k]={sym:y,qty:Math.min(p.qty,h.qty*p.qty/sum)};
      const extra=qtyOf(Math.max(0,h.free-sum*1.02),y);if(h.free>sum*1.02&&!tiny(extra,y))await market(y,"sell",extra)}
    const open=await api("orders?status=open&limit=200");
    for(const[k,l]of Object.entries(legs))try{
      if(!l.stop&&!l.done){const o=open.find(o=>(o.client_order_id||"").startsWith("s-"+k+"-"));if(o){l.stop=o.id;l.at=+o.stop_price}}
      if(l.stop){const o=await api("orders/"+l.stop);if(o.status==="filled"){l.stop=null;l.done=true;orders.push({sym:l.sym,side:-1,qty:+o.filled_qty,stop:true})}else if(END.includes(o.status)){l.qty-=+o.filled_qty||0;l.stop=null}}
      if(!longs[k]){await close(k,l);delete legs[k]}
    }catch(e){problems.push(e.message)}
    // The 1-hour bots lose money at this account's 0.25% fee, so only the 4-hour bots open new trades here.
    for(const[k,p]of Object.entries(longs))if(!legs[k])try{
      const y=p.sym;if(p.g!=="pro"||now-p.t>p.tf*60||H_LAST[y]<=p.stop){legs[k]={sym:y,qty:0,done:true};continue}
      const before=await held(y),q=qtyOf(p.qty,y);if(tiny(q,y)){legs[k]={sym:y,qty:0,done:true};continue}
      let o;try{o=await market(y,"buy",q,"b-"+k)}catch(e){if(e.status!==422)throw e;o=await api("orders:by_client_order_id?client_order_id="+encodeURIComponent("b-"+k));const st=open.find(o=>(o.client_order_id||"").startsWith("s-"+k+"-"));legs[k]={sym:y,qty:+o.filled_qty||0,...(st?{stop:st.id,at:+st.stop_price}:{})};continue}
      const after=await held(y);legs[k]={sym:y,qty:Math.min(+o.filled_qty||0,after.qty-before.qty)};
    }catch(e){problems.push(e.message)}
    for(const[k,l]of Object.entries(legs))if(!l.done&&longs[k])try{ // keep a real stop order at Alpaca for every leg
      const y=l.sym,want=longs[k].stop;if(H_LAST[y]<=want){await close(k,l);continue}
      if(l.stop&&Math.abs(l.at/want-1)<5e-4)continue;
      if(await drop(l)){l.done=true;continue}
      const h=await held(y),q=qtyOf(Math.min(l.qty*.997,h.free),y);if(tiny(q,y)){problems.push("nothing free to protect "+y);continue} // the fee is taken from the coins later, so leave a little
      const o=await api("orders",{symbol:PAIR[y],qty:q,side:"sell",type:"stop_limit",stop_price:pxOf(want,y),limit_price:pxOf(want*.985,y),time_in_force:"gtc",client_order_id:"s-"+k+"-"+now});l.stop=o.id;l.at=want;
    }catch(e){problems.push(e.message)}
    for(const o of open)if((o.client_order_id||"").startsWith("s-")&&!Object.values(legs).some(l=>l.stop===o.id))try{await api("orders/"+o.id,null,"DELETE")}catch(e){if(e.status!==422&&e.status!==404)throw e} // a stop that belongs to no trade
    for(const y of SYMS)if(!Object.values(legs).some(l=>l.sym===y&&!l.done)){const h=await held(y),q=qtyOf(h.free,y);if(!tiny(q,y))await market(y,"sell",q)}
    const a=await api("account"),live=Object.values(legs).filter(l=>!l.done);
    out.demo={equity:+a.equity,today:+(a.equity-a.last_equity).toFixed(2),orders,open:live.length,stops:live.filter(l=>l.stop).length,legs,...(problems.length?{problems}:{})};
  }catch(e){out.demo={...prev,orders,legs:prev.legs||Object.keys(legs).length?legs:undefined,error:String(e.message)}}
  console.log("demo",JSON.stringify(out.demo));
}
const H_LAST={};
(async()=>{
  let old={};try{old=JSON.parse(fs.readFileSync(F,"utf8"))}catch(e){}
  const now=Math.floor(Date.now()/1e3),start=old.start||now,out={start,checked:now,seats:(old.seats||MODES.pro.map((s,i)=>({n:i+1,id:s.key||s.id,from:start,to:null}))).map(q=>({g:"pro",...q})),events:old.events||[],modes:{}},H={};
  for(const g of["ict","fut"])if(!out.seats.some(q=>q.g===g))MODES[g].forEach((s,i)=>out.seats.push({g,n:i+1,id:s.key||s.id,from:now,to:null}));
  if(!out.seats.some(q=>q.g==="pro"&&q.id.includes("-"))){ // 29 Dec 2026: the old crypto bots stop opening trades, the long and short ones take over
    for(const q of out.seats)if(q.g!=="fut"&&!q.to)q.to=now;MODES.pro.forEach((s,i)=>out.seats.push({g:"pro",n:i+1,id:s.key,from:now,to:null}));out.events.push({t:now,g:"pro",change:"long and short 4h bots"})}
  for(const y of SYMS)for(const tf of[240,60,5])H[y+tf]=E.prep(E.make(await history(y,tf,(tf===5?now:Math.min(start,now-365*DAY))-(tf===5?10:tf===240?4000:700)*tf*60)));
  const up={pro:true,ict:true,fut:true};try{for(const y of GROUPS.fut.syms)for(const tf of[240,60])H[y+tf]=E.prep(E.make(await history(y,tf,Math.min(start,now-365*DAY)-700*tf*60)))}catch(e){up.fut=false;console.log("futures prices unavailable",e.message)}
  out.up=up;
  for(const y of SYMS){const d=H[y+5];H_LAST[y]=d.c[d.n-1]}
  const run=(s,o)=>GS(s.g).flatMap(y=>{const r=E.run(H[y+s.tf],s.id,s.p,{live:true,cost:s.cost||GROUPS[s.g].cost||.0005,...o});return[{y,s,r}]});
  const bot=q=>({...GROUPS[q.g].pool.find(s=>(s.key||s.id)===q.id),g:q.g}),all=S=>S.flatMap(x=>x.r.trades).sort((a,b)=>a.xt-b.xt);
  const measure=q=>{let e=0,p=0;const T=all(run(bot(q),{from:q.from-bot(q).tf*60,to:q.to}));for(const t of T){e+=t.R/GS(q.g).length;p=Math.max(p,e)}q.n_trades=T.length;q.R=+e.toFixed(2);q.dd=+(p-e).toFixed(2)};
  for(const q of out.seats)if(up[q.g])measure(q);
  for(const q of out.seats.filter(q=>up[q.g]&&!q.to&&q.dd>=GROUPS[q.g].limit)){q.to=now;out.events.push({t:now,g:q.g,n:q.n,out:q.id})}
  for(const g in GROUPS)if(up[g])for(let n=1;n<=GROUPS[g].seats;n++){if(out.seats.some(q=>q.g===g&&q.n===n&&!q.to))continue; // empty seat: best tested bot of the last year, or wait
    const c=GROUPS[g].pool.filter(s=>(g==="fut"||s.key)&&!out.seats.some(q=>q.g===g&&q.id===(s.key||s.id)&&(!q.to||q.to+REST>now))).map(s=>[E.stats(all(run({...s,g},{})),now-365*DAY,now),s]).filter(([z])=>z.n>=8&&z.R>0).sort((a,b)=>b[0].t-a[0].t)[0];
    if(c){const q={g,n,id:c[1].key||c[1].id,from:now,to:null};measure(q);out.seats.push(q);out.events.push({t:now,g,n,in:q.id})}}
  const RUNS=out.seats.filter(q=>up[q.g]).flatMap(q=>run(bot(q),{from:q.from-bot(q).tf*60,to:q.to}).map(x=>({...x,g:q.g})));
  E.cap(RUNS.map(({y,s,r,g})=>({g,sym:y,id:s.key||s.id,tf:s.tf,trades:r.trades,pos:r.pos})),CAP);
  for(const m in MODES){if(!up[m]){if(old.modes&&old.modes[m])out.modes[m]=old.modes[m];continue}const T=[],O=[],runs=RUNS.filter(x=>x.g===m);
    for(const{y,s,r}of runs){const k={sym:y,id:s.key||s.id,tf:s.tf};for(const t of r.trades)if(!t.skip)T.push({...k,side:t.side,t:t.t,entry:t.entry,xt:t.xt,exit:t.exit,why:t.why,pnl:+(t.R*RISK).toFixed(2)});if(r.pos&&!r.pos.skip)O.push({...k,qty:+(RISK*r.pos.sc/r.pos.d).toPrecision(6),side:r.pos.side,t:r.pos.t,entry:r.pos.entry,stop:r.pos.stop})}
    T.sort((a,b)=>a.xt-b.xt);out.modes[m]={closed:T.length,wins:T.filter(t=>t.pnl>0).length,pnl:+T.reduce((a,t)=>a+t.pnl,0).toFixed(2),open:O,trades:T.slice(-200)}}
  await demo(out,old);
  fs.writeFileSync(F,JSON.stringify(out,null,1));for(const m in out.modes)console.log(m,out.modes[m].closed,out.modes[m].pnl,"open",out.modes[m].open.length);console.log(JSON.stringify(out.seats),JSON.stringify(out.events));
})().catch(e=>{console.error(e);process.exit(1)});

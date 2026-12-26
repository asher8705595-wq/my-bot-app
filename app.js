"use strict";
const $=id=>document.getElementById(id),E=Engine;
const SYMS={BTCUSDT:"ביטקוין",ETHUSDT:"אתריום",SOLUSDT:"סולנה",BNBUSDT:"BNB",XRPUSDT:"XRP"};
MODES.all=[...MODES.pro,...MODES.ict];
const MN={all:"הכול",pro:"עסקאות גדולות",ict:"עסקאות קטנות",fast:"מהיר (ניסיוני)"},TFN={5:"5 דקות",15:"15 דקות",60:"שעה",240:"4 שעות"};
const store={get(k,d){try{const v=localStorage.getItem("bot."+k);return v===null?d:JSON.parse(v)}catch(e){return d}},set(k,v){try{localStorage.setItem("bot."+k,JSON.stringify(v))}catch(e){}}};
const cfg=Object.assign({start:Math.floor(Date.now()/1e3),risk:45,speed:600,on:["BTCUSDT","ETHUSDT","SOLUSDT"],mode:"all",sound:false},store.get("cfg",{}));if(!cfg.v2){cfg.v2=true;cfg.mode="all"}
const save=()=>store.set("cfg",cfg);save();
let sym=cfg.on[0],tab="trades",kind="wait",book={},price={},res={},gen=0,ws=null,demoT=null,lastMsg=0,tries=0,step=0,slotI=0,seen=null,chartKey="",lines=[],clock=null,busy=false,labOut=null;
const now=()=>clock||Date.now()/1e3;
const dg=x=>Math.abs(x)>=1000?2:Math.abs(x)>=10?2:4;
const fmt=x=>x.toLocaleString("en-US",{minimumFractionDigits:2,maximumFractionDigits:Math.max(2,dg(x))});
const usd=x=>(x<0?"-":"+")+"$"+Math.abs(x).toFixed(2);
const hms=t=>new Date(t*1e3).toLocaleTimeString("en-GB"),dt=t=>new Date(t*1e3).toLocaleString("en-GB",{day:"2-digit",month:"2-digit",hour:"2-digit",minute:"2-digit"});
const shift=t=>t-new Date(t*1e3).getTimezoneOffset()*60;
const el=(t,a={},...k)=>{const e=document.createElement(t);for(const x in a)x==="cls"?e.className=a[x]:x.startsWith("on")?e[x]=a[x]:e.setAttribute(x,a[x]);e.append(...k);return e};
const TFS=[...new Set(Object.values(MODES).flat().map(s=>s.tf))];
const POOL=[...MODES.pro,{id:"rsi",tf:240,p:{lo:20,k:2,exit:"r2",trend:200,be:0}},{id:"fvg",tf:240,p:{exit:"r3",trend:200,kz:0,be:0}}];let cloud=null;
const team=m=>m==="all"?[...team("pro"),...MODES.ict]:m==="pro"&&cloud&&cloud.seats&&!cfg.own?cloud.seats.map(q=>({...POOL.find(s=>s.id===q.id),from:q.from,to:q.to})):MODES[m];
const slots=m=>team(m).flatMap(s=>cfg.on.map(y=>({...s,sym:y,key:y+s.id+s.tf+(s.from||"")})));
const label=s=>`${SYMS[s.sym]}, ${E.S[s.id].name}`;

/* ── market data ── */
const HOSTS=["https://data-api.binance.vision","https://api.binance.com"],WSS=["wss://data-stream.binance.vision","wss://stream.binance.com:9443"];
const IV={5:"5m",15:"15m",60:"1h",240:"4h"};
async function kl(y,tf,q){for(const h of HOSTS){try{const r=await fetch(`${h}/api/v3/klines?symbol=${y}&interval=${IV[tf]}&${q}`,{signal:AbortSignal.timeout(9000)});if(r.ok)return(await r.json()).map(k=>({t:k[0]/1e3,o:+k[1],h:+k[2],l:+k[3],c:+k[4],v:+k[5]}))}catch(e){}}throw new Error("no data")}
async function history(y,tf,from){let a=[];for(;;){const r=await kl(y,tf,`startTime=${from*1e3}&limit=1000`);a=a.concat(r);if(r.length<1000)return a;from=r[r.length-1].t+tf*60}}
async function connect(){
  const g=++gen;clearInterval(demoT);clock=null;if(ws){ws.onclose=null;ws.close();ws=null}
  try{
    const nb={};await Promise.all(cfg.on.flatMap(y=>TFS.map(async tf=>{(nb[y]??={})[tf]=await history(y,tf,Math.min(cfg.start,Date.now()/1e3)-700*tf*60)})));
    if(g!==gen)return;book=nb;for(const y of cfg.on){const r=book[y][5];price[y]=r[r.length-1].c}
  }catch(e){if(g!==gen)return;if(kind==="live"){feed("החיבור נותק, מתחבר שוב…");setTimeout(()=>g===gen&&connect(),5000)}else demo();return}
  if(kind!=="live")log("מחובר למחירים אמיתיים, מתחיל לסרוק","key");
  kind="live";lastMsg=Date.now();recalcAll();
  ws=new WebSocket(`${WSS[tries%2]}/stream?streams=${cfg.on.map(y=>y.toLowerCase()+"@aggTrade").join("/")}`);
  ws.onmessage=e=>{if(g!==gen)return;const d=JSON.parse(e.data).data;if(d&&d.p){lastMsg=Date.now();feed("מחירים אמיתיים בזמן אמת","live");tick(d.s,+d.p,d.T/1e3,+d.q)}};
  ws.onclose=()=>{if(g!==gen)return;tries++;feed("החיבור נותק, מתחבר שוב…");setTimeout(()=>g===gen&&connect(),3000)};
}
setInterval(()=>{if(kind==="live"&&Date.now()-lastMsg>30000){lastMsg=Date.now();tries++;connect()}},5000);
function tick(y,p,t,q=0){
  price[y]=p;const b=book[y];if(!b)return;
  for(const tf of TFS){const r=b[tf],m=Math.floor(t/60/tf)*60*tf,c=r[r.length-1];
    if(m>c.t){r.push({t:m,o:p,h:p,l:p,c:p,v:q});if(kind==="live"){const g=gen;setTimeout(()=>kl(y,tf,"limit=3").then(k=>{if(g===gen)for(const x of k){const i=r.findIndex(z=>z.t===x.t);if(i>=0&&i<r.length-1)r[i]=x}}).catch(()=>{}),2500)}
      if(MODES[cfg.mode].some(s=>s.tf===tf))log(`${SYMS[y]}: נר ${TFN[tf]} נסגר, מחפש איתות`,"key")}
    else if(m===c.t){c.h=Math.max(c.h,p);c.l=Math.min(c.l,p);c.c=p;c.v+=q}}
}
function demo(){
  kind="demo";feed("הדגמה: מחירים מומצאים, לא שוק אמיתי","demo");const base={BTCUSDT:90000,ETHUSDT:3200,SOLUSDT:190,BNBUSDT:850,XRPUSDT:2.2};
  const t0=Math.floor(Date.now()/864e5)*86400-150*86400,N=150*288,st={};book={};
  for(const y of cfg.on){let p=base[y],dr=0;const m=[];const mv=st[y]=()=>{if(Math.random()<.002)dr=(Math.random()-.5)*1.2e-4;p*=1+dr+(Math.random()-.5)*9e-4;return p};
    for(let i=0;i<N;i++){const o=p;let h=p,l=p;for(let j=0;j<6;j++){mv();h=Math.max(h,p);l=Math.min(l,p)}m.push({t:t0+i*300,o,h,l,c:p,v:1})}
    book[y]={5:m};for(const tf of TFS)if(tf!==5){const a=[];for(const c of m){const k=Math.floor(c.t/60/tf)*60*tf,z=a[a.length-1];if(z&&z.t===k){z.h=Math.max(z.h,c.h);z.l=Math.min(z.l,c.l);z.c=c.c;z.v+=c.v}else a.push({...c,t:k})}book[y][tf]=a}price[y]=p}
  clock=t0+N*300;demoStart=clock;recalcAll();log("אין חיבור למחירים כאן, מריץ הדגמה מואצת","key");
  demoT=setInterval(()=>{for(let i=0;i<4;i++){clock+=15;for(const y of cfg.on)tick(y,st[y](),clock,1)}},150);
}
let demoStart=0;const begin=()=>kind==="demo"?demoStart:cfg.start;

/* ── bot: replays closed candles through the tested engine, so nothing is lost while the app is closed ── */
function calc(m){const D={},out=[];for(const s of slots(m)){const b=book[s.sym]&&book[s.sym][s.tf];if(!b||b.length<260)continue;const d=D[s.sym+s.tf]??=E.prep(E.make(b));
    const r=E.run(d,s.id,s.p,{from:Math.max(begin(),s.from||0)-s.tf*60,to:s.to,live:true});out.push({...s,d,...r,old:null})}return out}
function recalcAll(){for(const m in MODES)res[m]=calc(m);seen=null;chartKey="";news();draw()}
const risk$=()=>cfg.risk;
const trades=m=>(res[m]||[]).flatMap(s=>s.trades.map(t=>({...t,s,pnl:t.R*risk$()}))).sort((a,b)=>b.xt-a.xt);
const openPnl=s=>s.pos?(price[s.sym]-s.pos.entry)*s.pos.side/s.pos.d*s.pos.sc*risk$():0;
function news(){ // announce what changed since the last pass
  const cur=new Map();for(const s of res[cfg.mode]||[]){cur.set(s.key,{n:s.trades.length,e:s.pos&&s.pos.t+"|"+s.pos.entry,stop:s.pos&&s.pos.stop,s})}
  if(seen)for(const[k,x]of cur){const o=seen.get(k);if(!o)continue;const s=x.s;
    for(const t of s.trades.slice(o.n)){if(t.t+"|"+t.entry!==o.e)say(`${label(s)}: ${t.side>0?"קנייה":"מכירה"} ב-${fmt(t.entry)}`,t.side>0?"buy":"sell",1);const v=t.R*risk$();say(`${label(s)}: יציאה ב-${fmt(t.exit)}, ${t.why}, ${usd(v)}`,v>=0?"buy":"sell",v>=0?2:3)}
    if(x.e&&x.e!==o.e){say(`${label(s)}: ${s.pos.side>0?"קנייה (לונג)":"מכירה (שורט)"} ב-${fmt(s.pos.entry)}, סטופ ${fmt(s.pos.stop0)}`,s.pos.side>0?"buy":"sell",1);sym=s.sym;chartKey="";head()}
    else if(x.e&&o.stop!==x.stop)log(`${label(s)}: הסטופ זז ל-${fmt(x.stop)}`,"key")}
  seen=cur;
}
function say(m,c,b){log(m,c);beep(b);try{if("Notification"in window&&Notification.permission==="granted"&&kind==="live"&&document.hidden)navigator.serviceWorker.ready.then(r=>r.showNotification("הבוט שלי",{body:m,icon:"icon-192.png",dir:"rtl"}))}catch(e){}}
let ac=null;function beep(k){if(!cfg.sound||!ac)return;const o=ac.createOscillator(),g=ac.createGain(),t=ac.currentTime;o.frequency.value=[1500,660,880,300][k];g.gain.setValueAtTime(k?.12:.02,t);g.gain.exponentialRampToValueAtTime(.0001,t+(k?.35:.03));o.connect(g).connect(ac.destination);o.start(t);o.stop(t+.4)}
function log(m,c){$("log").prepend(el("div",{cls:c||""},el("time",{},hms(now())),el("span",{},m)));while($("log").childElementCount>200)$("log").lastChild.remove()}
function feed(t,c){$("feed").textContent=t;$("feed").className=c||""}

/* ── what the bot is looking at, step by step ── */
function look(s){const d=s.d,i=d.n-1,p=price[s.sym],A=E.atr(d)[i-1],C=[];
  if(s.pos){const q=s.pos,v=openPnl(s);C.push(["רווח נוכחי",usd(v),v>=0],["מרחק לסטופ",fmt(Math.abs(p-q.stop)),true]);if(q.target)C.push(["מרחק ליעד",fmt(Math.abs(q.target-p)),true]);
    const lock=(q.stop-q.entry)*q.side>=0;C.push(["הסטופ מכסה את הכניסה",lock?"כן":"עוד לא",lock]);return C}
  C.push(["מחיר",fmt(p),true]);
  if(s.p.trend){const e=E.ema(d,s.p.trend)[i];C.push([`מגמה מול ממוצע ${s.p.trend}`,p>e?"עולה":"יורדת",true])}
  C.push(["תנודתיות (ATR)",fmt(A),true]);
  const rng=(n,o)=>{let h=-1/0,l=1/0;for(let j=i-n-o+1;j<=i-o;j++){h=Math.max(h,d.h[j]);l=Math.min(l,d.l[j])}return[h,l]};
  const near=(h,l)=>{const up=h-p<p-l;C.push([up?"חסר לפריצה למעלה":"חסר לפריצה למטה",fmt(Math.max(0,up?h-p:p-l)),p>h||p<l])};
  if(s.id==="rsi"){let g=0,l=0;for(let j=1;j<=i;j++){const x=d.c[j]-d.c[j-1];g+=(Math.max(x,0)-g)/3;l+=(Math.max(-x,0)-l)/3}const v=g+l?100*g/(g+l):50;C.push(["RSI קצר",v.toFixed(1),v<20||v>80])}
  else if(s.id==="donchian"||s.id==="scalp"){const[h,l]=rng(s.p.len,1);near(h,l)}
  else if(s.id==="squeeze"){let m=0,z=0;for(let j=i-20;j<i;j++)m+=d.c[j]/20;for(let j=i-20;j<i;j++)z+=(d.c[j]-m)**2/20;z=Math.sqrt(z);near(m+2*z,m-2*z)}
  else if(s.id==="emacross"){const a=E.ema(d,s.p.f[0])[i],b=E.ema(d,s.p.f[1])[i];C.push([`ממוצע ${s.p.f[0]} מול ${s.p.f[1]}`,a>b?"מעל":"מתחת",true],["מרחק לחצייה",fmt(Math.abs(a-b)),false])}
  else{const m=d.min[i],ny=(m>=510&&m<660),lo=m>=120&&m<300;C.push(["שעות פעילות (ניו יורק)",ny?"ניו יורק":lo?"לונדון":"מחוץ לחלון",ny||lo]);
    if(s.id==="fvg"||s.id==="silver"||s.id==="ict22"){const u=d.l[i-1]>d.h[i-3],w=d.h[i-1]<d.l[i-3];C.push(["פער מחיר בנרות האחרונים",u?"למעלה":w?"למטה":"אין",u||w])}
    if(s.id!=="fvg"&&s.id!=="silver"){let h=-1/0,l=1/0;const y=d.day[i]-1;for(let j=i;j>=0&&d.day[j]>=y;j--)if(d.day[j]===y){h=Math.max(h,d.h[j]);l=Math.min(l,d.l[j])}if(h>l)C.push([p-l<h-p?"מרחק לשפל של אתמול":"מרחק לשיא של אתמול",fmt(Math.min(Math.abs(p-l),Math.abs(h-p))),p>h||p<l])}}
  if(s.ord&&s.ord.type!=="m")C.push(["פקודה ממתינה",fmt(s.ord.price),true]);
  const left=Math.max(0,d.t[i]+s.tf*60-now());C.push(["הנר נסגר בעוד",new Date(left*1e3).toISOString().slice(11,19),left<60]);return C}
function scan(){try{const a=(res[cfg.mode]||[]).filter(s=>!s.to||s.pos);if(kind!=="wait"&&a.length){slotI%=a.length;let s=a[slotI],c=look(s);if(step>=c.length){step=0;slotI=(slotI+1)%a.length;s=a[slotI];c=look(s)}
    bot(s,c,step);log(`${SYMS[s.sym]}: ${c[step][0]} ${c[step][1]}`);beep(0);step++}}catch(e){console.error(e)}setTimeout(scan,cfg.speed)}
function bot(s,c,k){
  const op=(res[cfg.mode]||[]).filter(x=>x.pos),S=$("status");
  if(op.length){const v=op.reduce((a,x)=>a+openPnl(x),0),one=op[0].pos.side;S.textContent=op.length===1?(one>0?"בעסקת לונג":"בעסקת שורט"):`${op.length} עסקאות פתוחות`;S.className=op.length===1?(one>0?"long":"short"):v>=0?"long":"short";$("why").textContent=`רווח/הפסד פתוח: \u200e${usd(v)}`}
  else{S.textContent="סורק את השוק";S.className="scan";$("why").textContent=`${cfg.on.length} שווקים, ${(res[cfg.mode]||[]).length} סריקות במקביל`}
  $("slot").replaceChildren(label(s),el("span",{},"נר "+TFN[s.tf]));
  $("checks").replaceChildren(...c.map((x,i)=>el("li",{cls:(x[2]?"ok":"")+(i===k?" now":"")},el("b",{},x[2]?"✓":"…"),el("span",{},x[0]),el("span",{},x[1]))));
}

/* ── chart ── */
const chart=LightweightCharts.createChart($("chart"),{autoSize:true,layout:{background:{color:"#121412"},textColor:"#99a196"},grid:{vertLines:{color:"#1d201d"},horzLines:{color:"#1d201d"}},timeScale:{timeVisible:true,rightOffset:6,borderColor:"#2d322d"},rightPriceScale:{borderColor:"#2d322d"},crosshair:{mode:0}});
const K=chart.addCandlestickSeries({upColor:"#4cc38a",downColor:"#f0716a",wickUpColor:"#4cc38a",wickDownColor:"#f0716a",borderVisible:false}),L=chart.addLineSeries({color:"#f2b84b",lineWidth:1,priceLineVisible:false,lastValueVisible:false,crosshairMarkerVisible:false});
const bar=c=>({time:shift(c.t),open:c.o,high:c.h,low:c.l,close:c.c});
function draw(){
  const tf=(MODES[cfg.mode].find(s=>(res[cfg.mode]||[]).some(x=>x.sym===sym&&x.pos&&x.id===s.id))||MODES[cfg.mode][0]).tf,r=book[sym]&&book[sym][tf];if(!r)return;const key=sym+tf+cfg.mode+kind+gen,V=r.slice(-900),mine=(res[cfg.mode]||[]).filter(s=>s.sym===sym);
  if(key!==chartKey){chartKey=key;const x=r[r.length-1].c;K.applyOptions({priceFormat:{type:"price",precision:x>10?2:4,minMove:x>10?.01:.0001}});K.setData(V.map(bar));drawnT=V[V.length-1].t;chart.priceScale("right").applyOptions({autoScale:true});chart.timeScale().setVisibleLogicalRange({from:V.length-110,to:V.length+6})}else if(drawnT!==V[V.length-1].t){K.setData(V.map(bar));drawnT=V[V.length-1].t}else K.update(bar(V[V.length-1]));
  const d=E.prep(E.make(V)),e=E.ema(d,50);L.setData(V.map((c,i)=>({time:shift(c.t),value:e[i]})));
  const M=[],f=t=>shift(Math.floor(t/60/tf)*60*tf),t0=V[0].t,add=(t,live)=>{if(t.t>=t0)M.push({time:f(t.t),position:t.side>0?"belowBar":"aboveBar",shape:t.side>0?"arrowUp":"arrowDown",color:live?(t.side>0?"#4cc38a":"#f0716a"):"#6c746a",text:live?(t.side>0?"קנייה":"מכירה"):""});if(t.xt&&t.xt>=t0)M.push({time:f(t.xt),position:t.side>0?"aboveBar":"belowBar",shape:"circle",color:live?"#f2b84b":"#6c746a",text:live?usd(t.R*risk$()):""})};
  for(const s of mine){if(s.tf===tf&&book[sym][tf]){const k=s.key+s.d.n;if(!old[k])old={...(Object.keys(old).length>40?{}:old),[k]:E.run(s.d,s.id,s.p).trades};old[k].filter(t=>t.xt<begin()).forEach(t=>add(t,false))}s.trades.forEach(t=>add(t,true));if(s.pos)add(s.pos,true)}
  K.setMarkers(M.sort((a,b)=>a.time-b.time));
  lines.forEach(l=>K.removePriceLine(l));lines=mine.filter(s=>s.pos).slice(0,2).flatMap(s=>[["entry","#edf0ea","כניסה"],["stop","#f0716a","סטופ"],["target","#4cc38a","יעד"]].filter(x=>s.pos[x[0]]).map(([k,color,title])=>K.createPriceLine({price:s.pos[k],color,title,lineWidth:1,lineStyle:2,axisLabelVisible:true})));
}
let old={},drawnT=0;

/* ── account and rules ── */
function account(m){const T=trades(m).reverse(),by=new Map();for(const t of T){const k=Math.floor(t.xt/86400);by.set(k,(by.get(k)||0)+t.pnl)}
  let bal=0,floor=-2000,ok=false,pay=0,wd=0,bust=null;const today=by.get(Math.floor(now()/86400))||0;
  for(const[,v]of by){bal+=v;if(v<=-1250){bust="הפסד יומי מעל 1,250$";break}if(bal<=floor){bust="ירידה מעבר למותר (2,000$)";break}floor=Math.min(0,Math.max(floor,bal-2000));
    if(!ok){if(bal>=3000){ok=true;bal=0;floor=-2000;wd=0}}else{if(v>=100)wd++;if(wd>=5&&bal>=2500&&pay<5){bal-=1000;pay++;wd=0}}}
  return{T,bal,floor,ok,pay,wd,bust,today}}
function head(){
  $("modes").replaceChildren(...Object.keys(MN).map(m=>el("button",{"aria-pressed":m===cfg.mode,onclick(){cfg.mode=m;save();step=slotI=0;seen=null;chartKey="";news();log(`עובר לשיטה: ${MN[m]}`,"key");head();draw();all()}},MN[m])));
  $("mkts").replaceChildren(...cfg.on.map(y=>{const o=(res[cfg.mode]||[]).filter(s=>s.sym===y&&s.pos),b=el("button",{"aria-pressed":y===sym,onclick(){sym=y;chartKey="";head();draw()}},SYMS[y],el("span",{cls:"p"},price[y]?fmt(price[y]):"-"));if(o.length)b.append(el("span",{cls:"pos "+(o[0].pos.side>0?"up":"down")},o[0].pos.side>0?"לונג":"שורט"));return b}));
  $("tv").href=`https://www.tradingview.com/chart/?symbol=BINANCE:${sym}&interval=${MODES[cfg.mode][0].tf}`;
}
const tbl=(h,rows)=>el("table",{},el("thead",{},el("tr",{},...h.map(x=>el("th",{},x)))),el("tbody",{},...rows.map(r=>el("tr",{},...r.map(x=>el("td",{},x))))));
const num=(v,t)=>el("span",{cls:"ltr "+(v>0?"up":v<0?"down":"")},t);
function hero(){const day=m=>{const a=account(m),o=(res[m]||[]).reduce((x,s)=>x+openPnl(s),0);return{t:a.today+o,all:a.T.reduce((x,t)=>x+t.pnl,0)+o,n:a.T.filter(t=>Math.floor(t.xt/86400)===Math.floor(now()/86400)).length,o:(res[m]||[]).filter(s=>s.pos).length}};
  const x=day(cfg.mode),cl=v=>v>=.005?"up":v<=-.005?"down":"",chip=(n,v,c)=>el("div",{cls:"chip"},n,el("b",{cls:c||""},v)),D=cloud&&cloud.demo;
  $("hero").replaceChildren(el("div",{cls:"big"},x.t>=.005?"הבוט מרוויח היום":x.t<=-.005?"הבוט מפסיד היום":"היום עוד אין רווח או הפסד",el("strong",{cls:cl(x.t)},usd(x.t))),chip("מתחילת הניסיון",usd(x.all),cl(x.all)),chip("עסקאות היום",x.n+" נסגרו, "+x.o+" פתוחות"),...["pro","ict"].filter(m=>m!==cfg.mode).map(m=>{const d=day(m);return chip(MN[m]+" היום",usd(d.t),cl(d.t))}),
    D&&D.equity?chip("חשבון דמו Alpaca","$"+fmt(D.equity)+" ("+usd(D.today)+" היום)",cl(D.today)):chip("חשבון דמו",D&&D.error?"שגיאה בחיבור":"עוד לא מחובר"))}
function stats(){hero();const a=account(cfg.mode),op=(res[cfg.mode]||[]).reduce((x,s)=>x+openPnl(s),0),tot=a.T.reduce((x,t)=>x+t.pnl,0),w=a.T.filter(t=>t.pnl>0).length,days=Math.max(0,Math.floor((now()-begin())/86400));
  $("stats").replaceChildren(...[["רווח/הפסד סגור",usd(tot),tot],["פתוח עכשיו",usd(op),op],["עסקאות",String(a.T.length)],["אחוז רווחיות",a.T.length?Math.round(100*w/a.T.length)+"%":"-"],["ימי ניסיון",String(days)]].map(x=>el("div",{},el("strong",{cls:x[2]>0?"up":x[2]<0?"down":""},x[1]),x[0])))}
function pane(){
  const P=$("pane");document.querySelectorAll("#tabs button").forEach(b=>b.setAttribute("aria-selected",b.dataset.t===tab));
  if(tab==="trades"){const T=trades(cfg.mode).slice(0,100);P.replaceChildren(T.length?tbl(["יציאה","שוק","שיטה","כיוון","כניסה","מחיר יציאה","סיבה","תוצאה"],T.map(t=>[dt(t.xt),SYMS[t.s.sym],E.S[t.s.id].name,t.side>0?"לונג":"שורט",fmt(t.entry),fmt(t.exit),t.why,num(t.pnl,usd(t.pnl))])):el("div",{cls:"pad"},cfg.mode!=="fast"?"עוד אין עסקאות סגורות. העסקאות הקטנות עובדות על נרות של 15 דקות ושעה, והגדולות על 4 שעות, אז לפעמים עוברות שעות או ימים בין כניסות. החיצים האפורים בגרף הם מה שהבוט היה עושה קודם.":"עוד אין עסקאות סגורות מאז תחילת הניסיון."))}
  else if(tab==="bots"){const q=cloud&&cloud.seats||[];P.replaceChildren(el("div",{cls:"pad"},el("p",{},"שלושה בוטים עובדים במקביל. בוט שיורד 12R מהשיא שלו יוצא, והבוט הטוב ביותר מהשנה האחרונה נכנס במקומו. אם אין מועמד רווחי, המקום נשאר ריק עד שיימצא.")),q.length?tbl(["מקום","בוט","מצב","התחיל","עסקאות","תוצאה","ירידה מהשיא"],[...q].reverse().sort((a,b)=>!!a.to-!!b.to||a.n-b.n).map(x=>[String(x.n),E.S[x.id].name,x.to?"הוחלף "+dt(x.to):"פעיל",dt(x.from),String(x.n_trades),num(x.R,(x.R>0?"+":"")+x.R+"R"),el("span",{cls:"ltr"},x.dd+"R / 12R")])):el("div",{cls:"pad"},"אין עדיין נתונים מבוט הענן."))}
  else if(tab==="prop"){const a=account(cfg.mode),m=(l,v,p,bad)=>el("div",{cls:"meter"},el("label",{},l,el("span",{cls:"ltr"},v)),el("div",{},(()=>{const i=el("i",{cls:bad?"bad":""});i.style.width=Math.max(0,Math.min(100,p*100))+"%";return i})()));
    P.replaceChildren(el("div",{cls:"pad"},el("p",{},a.bust?`התיק נפסל: ${a.bust}. אפשר להתחיל ניסיון חדש בהגדרות.`:a.ok?`המבחן עבר. משיכות: ${a.pay} מתוך 5.`:"שלב המבחן: צריך להגיע ל-3,000$ בלי לעבור על החוקים."),
      a.ok?m("רווח בתיק",usd(a.bal)+" / $2500",a.bal/2500):m("יעד המבחן",usd(a.bal)+" / $3000",a.bal/3000),m("מרחק מפסילה","$"+Math.max(0,a.bal-a.floor).toFixed(0)+" / $2000",(a.bal-a.floor)/2000,a.bal-a.floor<700),m("הפסד היום","$"+Math.max(0,-a.today).toFixed(0)+" / $1250",-a.today/1250,true),
      a.ok?m("ימי רווח למשיכה הבאה",a.wd+" / 5",a.wd/5):"",el("p",{},"חוקים כלליים לדוגמה בתיק 50,000$. בדוק את החוקים של החברה שלך. החישוב לפי עסקאות סגורות.")))}
  else if(tab==="lab"){P.replaceChildren(el("div",{cls:"pad"},el("p",{},"כל שיטה כוונה רק על השנים 2018 עד 2022, ואז נבדקה על 2023 עד דצמבר 2026 בלי שינוי. ביטקוין, אחרי עמלות. R הוא הסכום שמסכנים בעסקה אחת."),el("div",{cls:"years"},...YEARS.map(y=>el("div",{},el("b",{cls:y[1]>0?"up":"down"},(y[1]>0?"+":"")+y[1].toFixed(1)+"R"),String(y[0])))),el("p",{},"השורה למעלה: העסקאות הגדולות, שנה אחרי שנה."),
      el("div",{cls:"row"},el("button",{onclick:labRun,...(busy||kind!=="live"?{disabled:""}:{})},busy?"בודק…":`בדיקת העסקאות הגדולות על ${SYMS[sym]}`),el("span",{},labOut||""))),
      tbl(["שיטה","נר","2018-2022","2023-2026 (לא נראה)","עסקאות","יחס רווח"],TABLE.map(r=>[E.S[r.id].name,TFN[r.tf],num(r.a,(r.a>0?"+":"")+r.a+"R"),num(r.b,(r.b>0?"+":"")+r.b+"R"),String(r.n),r.pf.toFixed(2)])))}
  else{const inp=el("input",{type:"number",min:10,max:2000,value:cfg.risk,"aria-label":"סיכון לעסקה בדולרים",onchange(e){cfg.risk=Math.max(10,Math.min(2000,+e.target.value||45));save();all()}}),sp=el("select",{"aria-label":"קצב הסריקה",onchange(e){cfg.speed=+e.target.value;save()}},...[[1200,"רגוע"],[600,"רגיל"],[250,"מהיר"]].map(([v,t])=>el("option",{value:v,...(v===cfg.speed?{selected:""}:{})},t)));
    P.replaceChildren(el("div",{cls:"pad"},el("div",{cls:"row"},"סיכון לעסקה ($)",inp,"קצב הסריקה",sp),el("div",{cls:"row"},"שווקים",...Object.keys(SYMS).map(y=>{const c=el("input",{type:"checkbox",onchange(){const n=Object.keys(SYMS).filter(z=>z===y?c.checked:cfg.on.includes(z));if(!n.length){c.checked=true;return}cfg.on=n;if(!n.includes(sym))sym=n[0];save();kind="wait";feed("טוען שווקים…");connect().then(all)}});c.checked=cfg.on.includes(y);return el("label",{},c," ",SYMS[y])})),
      el("div",{cls:"row"},`הניסיון התחיל: ${dt(cfg.start)}`,el("button",{onclick(){if(this.dataset.s){cfg.start=Math.floor(Date.now()/1e3);cfg.own=true;save();tab="trades";kind="wait";connect().then(all)}else{this.dataset.s=1;this.textContent="לאפס את כל העסקאות? לחץ שוב לאישור"}}},"התחלת ניסיון חדש"))))}
}
async function labRun(){busy=true;labOut="";pane();const y=sym;try{const r=await history(y,240,Date.UTC(2018,0,1)/1e3),d=E.make(r),T=MODES.pro.flatMap(s=>E.run(d,s.id,s.p).trades).map(t=>({...t,R:t.R/3})),s=E.stats(T,Date.UTC(2023,0,1)/1e3,1e12);labOut=`${SYMS[y]} מאז 2023: \u200e${s.R>0?"+":""}${s.R.toFixed(1)}R, ${s.n} עסקאות, יחס רווח ${s.pf.toFixed(2)}`}catch(e){labOut="לא הצלחתי להוריד היסטוריה, אפשר לנסות שוב"}busy=false;if(tab==="lab")pane()}
function all(){head();stats();pane()}
document.querySelectorAll("#tabs button").forEach(b=>b.onclick=()=>{tab=b.dataset.t;pane()});
const sndT=()=>{$("snd").textContent="צלילים: "+(cfg.sound?"פועל":"כבוי");$("snd").setAttribute("aria-pressed",cfg.sound)};
$("snd").onclick=()=>{cfg.sound=!cfg.sound;save();sndT()};addEventListener("pointerdown",()=>{ac??=new AudioContext();ac.resume()});sndT();
$("ntf").onclick=async()=>{if(!("Notification"in window)){$("ntf").textContent="אין תמיכה כאן";return}$("ntf").textContent=await Notification.requestPermission()==="granted"?"התראות: פועל":"התראות חסומות"};if("Notification"in window&&Notification.permission==="granted")$("ntf").textContent="התראות: פועל";
let beat=0;setInterval(()=>{if(kind==="wait")return;res[cfg.mode]=calc(cfg.mode);news();draw();head();stats();if(tab==="trades"||tab==="prop")if(++beat%3===0)pane();if(beat%60===0)for(const m in MODES)if(m!==cfg.mode)res[m]=calc(m)},1000);
if("serviceWorker"in navigator&&location.protocol==="https:")navigator.serviceWorker.register("sw.js").then(r=>setInterval(()=>r.update(),36e5)).catch(()=>{});
/* The cloud bot runs the same rules on GitHub's servers; every device follows its trial. */
const CLOUD="https://raw.githubusercontent.com/asher8705595-wq/my-bot-app/state/state.json";
async function cloudGet(){try{const r=await fetch(CLOUD+"?"+Math.floor(Date.now()/6e4),{signal:AbortSignal.timeout(8000)});if(r.ok)cloud=await r.json()}catch(e){}const c=$("cloud");
  if(!cloud){c.textContent="בוט ענן: אין נתונים";return}const m=Math.max(0,Math.round((Date.now()/1e3-cloud.checked)/60));c.textContent=m<180?"בוט ענן פעיל, נבדק לפני "+m+" דקות":"בוט ענן לא התעדכן "+Math.round(m/60)+" שעות";c.className=m<180?"live":""}
setInterval(cloudGet,12e4);
head();pane();cloudGet().then(()=>{if(cloud&&!cfg.own&&cfg.start!==cloud.start){cfg.start=cloud.start;save()}return connect()}).then(all);scan();

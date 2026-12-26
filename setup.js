// One-time setup: turns the uploaded app into the cloud-connected version.
const fs=require("fs");
function edit(f,pairs){let s=fs.readFileSync(f,"utf8");for(const[a,b]of pairs){if(s.split(a).length!==2)throw new Error(f+": "+a);s=s.replace(a,()=>b)}fs.writeFileSync(f,s)}
edit("engine.js",[["d.t[i]>=o.from&&!(","d.t[i]>=o.from&&(!o.to||d.t[i]<o.to)&&!("]]);
edit("index.html",[['<nav id="modes"','<span id="cloud"></span>\n<nav id="modes"'],['<button data-t="prop"','<button data-t="bots" role="tab">הבוטים</button><button data-t="prop"']]);
edit("style.css",[["#feed.live{","#cloud{font-size:13px;color:var(--dim)}#cloud.live,#feed.live{"]]);
edit("app.js",[
["const slots=m=>MODES[m].flatMap(",'const POOL=[...MODES.pro,{id:"rsi",tf:240,p:{lo:20,k:2,exit:"r2",trend:200,be:0}},{id:"fvg",tf:240,p:{exit:"r3",trend:200,kz:0,be:0}}];let cloud=null;\nconst team=m=>m==="pro"&&cloud&&cloud.seats&&!cfg.own?cloud.seats.map(q=>({...POOL.find(s=>s.id===q.id),from:q.from,to:q.to})):MODES[m];\nconst slots=m=>team(m).flatMap('],
["key:y+s.id+s.tf})","key:y+s.id+s.tf+(s.from||\"\")})"],
["{from:begin()-s.tf*60,live:true}","{from:Math.max(begin(),s.from||0)-s.tf*60,to:s.to,live:true}"],
['if(s.id==="donchian"||','if(s.id==="rsi"){let g=0,l=0;for(let j=1;j<=i;j++){const x=d.c[j]-d.c[j-1];g+=(Math.max(x,0)-g)/3;l+=(Math.max(-x,0)-l)/3}const v=g+l?100*g/(g+l):50;C.push(["RSI קצר",v.toFixed(1),v<20||v>80])}\n  else if(s.id==="donchian"||'],
['const a=res[cfg.mode]||[];if(kind!=="wait"','const a=(res[cfg.mode]||[]).filter(s=>!s.to||s.pos);if(kind!=="wait"'],
['  else if(tab==="prop"){','  else if(tab==="bots"){const q=cloud&&cloud.seats||[];P.replaceChildren(el("div",{cls:"pad"},el("p",{},"שלושה בוטים עובדים במקביל. בוט שיורד 12R מהשיא שלו יוצא, והבוט הטוב ביותר מהשנה האחרונה נכנס במקומו. אם אין מועמד רווחי, המקום נשאר ריק עד שיימצא.")),q.length?tbl(["מקום","בוט","מצב","התחיל","עסקאות","תוצאה","ירידה מהשיא"],[...q].reverse().sort((a,b)=>!!a.to-!!b.to||a.n-b.n).map(x=>[String(x.n),E.S[x.id].name,x.to?"הוחלף "+dt(x.to):"פעיל",dt(x.from),String(x.n_trades),num(x.R,(x.R>0?"+":"")+x.R+"R"),el("span",{cls:"ltr"},x.dd+"R / 12R")])):el("div",{cls:"pad"},"אין עדיין נתונים מבוט הענן."))}\n  else if(tab==="prop"){'],
["cfg.start=Math.floor(Date.now()/1e3);save();tab=","cfg.start=Math.floor(Date.now()/1e3);cfg.own=true;save();tab="],
["head();pane();connect().then(all);scan();",`/* The cloud bot runs the same rules on GitHub's servers; every device follows its trial. */
const CLOUD="https://raw.githubusercontent.com/asher8705595-wq/my-bot-app/state/state.json";
async function cloudGet(){try{const r=await fetch(CLOUD+"?"+Math.floor(Date.now()/6e4),{signal:AbortSignal.timeout(8000)});if(r.ok)cloud=await r.json()}catch(e){}const c=$("cloud");
  if(!cloud){c.textContent="בוט ענן: אין נתונים";return}const m=Math.max(0,Math.round((Date.now()/1e3-cloud.checked)/60));c.textContent=m<180?"בוט ענן פעיל, נבדק לפני "+m+" דקות":"בוט ענן לא התעדכן "+Math.round(m/60)+" שעות";c.className=m<180?"live":""}
setInterval(cloudGet,12e4);
head();pane();cloudGet().then(()=>{if(cloud&&!cfg.own&&cfg.start!==cloud.start){cfg.start=cloud.start;save()}return connect()}).then(all);scan();`]]);
fs.writeFileSync(".nojekyll","");

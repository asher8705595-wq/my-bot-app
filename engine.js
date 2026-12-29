/* Shared engine: the research and the app run exactly this code. */
(function(root){
"use strict";
const nyCache=new Map(),nyF=new Intl.DateTimeFormat("en-US",{timeZone:"America/New_York",hour12:false,hour:"2-digit",year:"numeric",month:"2-digit",day:"2-digit"});
function nyOff(t){const k=Math.floor(t/3600);let v=nyCache.get(k);if(v===undefined){const p={};for(const x of nyF.formatToParts(new Date(k*3600e3)))p[x.type]=x.value;v=(Date.UTC(+p.year,p.month-1,+p.day,+p.hour%24)/1e3)-k*3600;nyCache.set(k,v)}return v}
function make(rows){const n=rows.length,d={n};for(const k of"tohlcv")d[k]=new Float64Array(n);rows.forEach((r,i)=>{for(const k of"tohlcv")d[k][i]=r[k]||0});return d}
function prep(d){ // minutes since midnight and day number, New York time
  if(d.min)return d;d.min=new Int16Array(d.n);d.day=new Int32Array(d.n);d.cache={};
  for(let i=0;i<d.n;i++){const x=d.t[i]+nyOff(d.t[i]);d.day[i]=Math.floor(x/86400);d.min[i]=(x%86400)/60}
  d.tf=d.n>1?Math.min(d.t[1]-d.t[0],d.t[d.n-1]-d.t[d.n-2])/60:1;return d}
const memo=(d,k,f)=>d.cache[k]||(d.cache[k]=f());
const ema=(d,n)=>memo(d,"e"+n,()=>{const a=new Float64Array(d.n),k=2/(n+1);let e=d.c[0];for(let i=0;i<d.n;i++)a[i]=e=d.c[i]*k+e*(1-k);return a});
const atr=d=>memo(d,"atr",()=>{const a=new Float64Array(d.n);let e=d.h[0]-d.l[0];for(let i=0;i<d.n;i++){const p=i?d.c[i-1]:d.o[0],tr=Math.max(d.h[i],p)-Math.min(d.l[i],p);a[i]=e=e+(tr-e)/14}return a});
function ext(d,n,hi){return memo(d,(hi?"hh":"ll")+n,()=>{const s=hi?d.h:d.l,a=new Float64Array(d.n),q=new Int32Array(d.n);let b=0,e=0;for(let i=0;i<d.n;i++){while(e>b&&(hi?s[q[e-1]]<=s[i]:s[q[e-1]]>=s[i]))e--;q[e++]=i;if(q[b]<=i-n)b++;a[i]=s[q[b]]}return a})}
const rsi=(d,n)=>memo(d,"r"+n,()=>{const a=new Float64Array(d.n).fill(50);let g=0,l=0;for(let i=1;i<d.n;i++){const x=d.c[i]-d.c[i-1];g+=(Math.max(x,0)-g)/n;l+=(Math.max(-x,0)-l)/n;a[i]=g+l?100*g/(g+l):50}return a});
const bb=(d,n)=>memo(d,"b"+n,()=>{const m=new Float64Array(d.n),s=new Float64Array(d.n);let a=0,b=0;const z=d.c[0];for(let i=0;i<d.n;i++){const x=d.c[i]-z;a+=x;b+=x*x;if(i>=n){const y=d.c[i-n]-z;a-=y;b-=y*y}const k=Math.min(i+1,n);m[i]=a/k+z;s[i]=Math.sqrt(Math.max(0,b/k-(a/k)**2))}return{m,s}});
// High/low of a New York time window, valid after the window ends, until the next one starts.
const win=(d,a,b)=>memo(d,`w${a}-${b}`,()=>{const H=new Float64Array(d.n).fill(NaN),L=new Float64Array(d.n).fill(NaN);let h=NaN,l=NaN,on=false;for(let i=0;i<d.n;i++){const m=d.min[i];const inn=a<b?m>=a&&m<b:m>=a||m<b;if(inn){if(!on){h=-Infinity;l=Infinity;on=true}h=Math.max(h,d.h[i]);l=Math.min(l,d.l[i])}else{on=false;H[i]=h;L[i]=l}}return{H,L}});
const prevDay=d=>memo(d,"pd",()=>{const H=new Float64Array(d.n).fill(NaN),L=new Float64Array(d.n).fill(NaN);let h=-Infinity,l=Infinity,ph=NaN,pl=NaN;for(let i=0;i<d.n;i++){if(i&&d.day[i]!==d.day[i-1]){ph=h;pl=l;h=-Infinity;l=Infinity}h=Math.max(h,d.h[i]);l=Math.min(l,d.l[i]);H[i]=ph;L[i]=pl}return{H,L}});
const vwap=d=>memo(d,"vw",()=>{const a=new Float64Array(d.n);let pv=0,v=0;for(let i=0;i<d.n;i++){if(!i||d.day[i]!==d.day[i-1])pv=v=0;const w=d.v[i]||1e-9;pv+=w*(d.h[i]+d.l[i]+d.c[i])/3;v+=w;a[i]=pv/v}return a});
const kill=m=>(m>=120&&m<300)||(m>=510&&m<660); // London 02-05, New York 08:30-11
const bias=(d,p,i,s)=>!p.trend||(d.c[i]-ema(d,p.trend)[i])*s>0;
function fvg(d,i,A){ // displacement candle that leaves a gap
  const b=Math.abs(d.c[i-1]-d.o[i-1]);if(b<A[i-2])return 0;
  return d.l[i]>d.h[i-2]?1:d.h[i]<d.l[i-2]?-1:0}

const S={
donchian:{name:"פריצת טווח",grid:{len:[20,55,100],k:[2,3],exit:["t3","t5","r3"],trend:[0,200]},make(d,p){const H=ext(d,p.len,1),L=ext(d,p.len,0),A=atr(d);return i=>{const s=d.c[i]>H[i-1]?1:d.c[i]<L[i-1]?-1:0;return s&&bias(d,p,i,s)&&{side:s,type:"m",stop:d.c[i]-s*p.k*A[i]}}}},
emacross:{name:"חציית ממוצעים",grid:{f:[[9,21],[20,50],[50,200]],k:[2,3],exit:["t3","t5","r3"]},make(d,p){const a=ema(d,p.f[0]),b=ema(d,p.f[1]),A=atr(d);return i=>{const x=a[i]-b[i],y=a[i-1]-b[i-1],s=x>0&&y<=0?1:x<0&&y>=0?-1:0;return s&&{side:s,type:"m",stop:d.c[i]-s*p.k*A[i]}}}},
squeeze:{name:"פריצה מכיווץ (בולינגר)",grid:{q:[.6,.8],k:[2,3],exit:["t3","t5","r2"],trend:[0,200]},make(d,p){const{m,s}=bb(d,20),A=atr(d),W=memo(d,"bw",()=>{const a=new Float64Array(d.n);let e=0;for(let i=0;i<d.n;i++){const w=s[i]/m[i];e=i?e+(w-e)/100:w;a[i]=w/e}return a});return i=>{const x=d.c[i]>m[i-1]+2*s[i-1]?1:d.c[i]<m[i-1]-2*s[i-1]?-1:0;return x&&W[i-1]<p.q&&bias(d,p,i,x)&&{side:x,type:"m",stop:d.c[i]-x*p.k*A[i]}}}},
rsi:{name:"חזרה לממוצע (RSI)",grid:{lo:[10,20],k:[2,4],exit:["r1","r2","b12"],trend:[0,200]},make(d,p){const R=rsi(d,3),A=atr(d);return i=>{const s=R[i]<p.lo?1:R[i]>100-p.lo?-1:0;return s&&bias(d,p,i,s)&&{side:s,type:"m",stop:d.c[i]-s*p.k*A[i]}}}},
vwap:{name:"חזרה ל-VWAP",maxTf:60,grid:{z:[2,3],k:[1.5,3],exit:["r1","r2"],trend:[0,200]},make(d,p){const V=vwap(d),A=atr(d);return i=>{const x=(d.c[i]-V[i])/A[i],s=x<-p.z&&d.c[i]>d.o[i]?1:x>p.z&&d.c[i]<d.o[i]?-1:0;return s&&d.min[i]>=120&&bias(d,p,i,s)&&{side:s,type:"m",stop:d.c[i]-s*p.k*A[i]}}}},
orb:{name:"פריצת פתיחת ניו יורק",maxTf:15,grid:{len:[15,30,60],exit:["r1.5","r2","r3","eod"],trend:[0,200]},make(d,p){const w=win(d,570,570+p.len),A=atr(d);return i=>{const m=d.min[i];if(m<570+p.len||m>=720||d.day[i]!==d.day[i-1])return;const s=d.c[i]>w.H[i]&&d.c[i-1]<=w.H[i]?1:d.c[i]<w.L[i]&&d.c[i-1]>=w.L[i]?-1:0;return s&&bias(d,p,i,s)&&{side:s,type:"m",stop:s>0?w.L[i]:w.H[i],eod:955}}}},
asia:{name:"ICT: פריצת טווח אסיה",maxTf:15,grid:{exit:["r1.5","r2","r3"],trend:[0,200],kz:[0,1]},make(d,p){const w=win(d,1200,0+1440-1);return i=>{const m=d.min[i];if(p.kz?!(m>=120&&m<300):m>=660)return;const s=d.c[i]>w.H[i]&&d.c[i-1]<=w.H[i]?1:d.c[i]<w.L[i]&&d.c[i-1]>=w.L[i]?-1:0;return s&&bias(d,p,i,s)&&{side:s,type:"m",stop:s>0?w.L[i]:w.H[i],eod:955}}}},
sweep:{name:"ICT: שאיבת נזילות",maxTf:60,grid:{exit:["r1.5","r2","r3"],trend:[0,200],kz:[0,1]},make(d,p){const D=prevDay(d),A=atr(d);return i=>{if(p.kz&&!kill(d.min[i]))return;const s=d.h[i]>D.H[i]&&d.c[i]<D.H[i]&&d.c[i]<d.o[i]?-1:d.l[i]<D.L[i]&&d.c[i]>D.L[i]&&d.c[i]>d.o[i]?1:0;return s&&bias(d,p,i,s)&&{side:s,type:"m",stop:(s>0?d.l[i]:d.h[i])-s*.2*A[i]}}}},
fvg:{name:"ICT: פער מחיר (FVG)",grid:{exit:["r1.5","r2","r3"],trend:[0,200],kz:[0,1]},make(d,p){const A=atr(d);return i=>{if(p.kz&&!kill(d.min[i]))return;const s=fvg(d,i,A);return s&&bias(d,p,i,s)&&{side:s,type:"l",price:s>0?(d.l[i]+d.h[i-2])/2:(d.h[i]+d.l[i-2])/2,stop:(s>0?Math.min(d.l[i-2],d.l[i-1]):Math.max(d.h[i-2],d.h[i-1]))-s*.1*A[i],bars:12}}}},
silver:{name:"ICT: סילבר בולט",maxTf:15,grid:{exit:["r1.5","r2","r3"],trend:[0,200],all:[0,1]},make(d,p){const A=atr(d);return i=>{const m=d.min[i];if(!((m>=600&&m<660)||(p.all&&((m>=180&&m<240)||(m>=840&&m<900)))))return;const s=fvg(d,i,A);return s&&bias(d,p,i,s)&&{side:s,type:"l",price:s>0?d.l[i]:d.h[i],stop:(s>0?Math.min(d.l[i-2],d.l[i-1]):Math.max(d.h[i-2],d.h[i-1]))-s*.1*A[i],bars:6,eod:955}}}},
ict22:{name:"ICT: שאיבה + שינוי מבנה",maxTf:15,grid:{exit:["r2","r3"],look:[10,24],kz:[0,1],trend:[0,200]},make(d,p){const D=prevDay(d),W=win(d,1200,1439),A=atr(d);return i=>{if(p.kz&&!kill(d.min[i]))return;const s=fvg(d,i,A);if(!s||!bias(d,p,i,s))return;let e=s>0?Infinity:-Infinity,ok=false;for(let j=Math.max(1,i-p.look);j<=i;j++){if(s>0){e=Math.min(e,d.l[j]);ok=ok||d.l[j]<D.L[j]||d.l[j]<W.L[j]}else{e=Math.max(e,d.h[j]);ok=ok||d.h[j]>D.H[j]||d.h[j]>W.H[j]}}return ok&&{side:s,type:"l",price:s>0?(d.l[i]+d.h[i-2])/2:(d.h[i]+d.l[i-2])/2,stop:e-s*.1*A[i],bars:12}}}},
scalp:{name:"סקאלפ מהיר (הבוט הקודם)",maxTf:15,grid:{len:[5,10],k:[1.5],exit:["r1.6","r3"]},make(d,p){const a=ema(d,20),b=ema(d,50),R=rsi(d,14),A=atr(d),H=ext(d,p.len,1),L=ext(d,p.len,0);return i=>{const s=a[i]>b[i]?1:-1,r=s>0?R[i]:100-R[i];return r>=45&&r<=75&&Math.abs(a[i]-b[i])>.15*A[i]&&{side:s,type:"s",price:s>0?H[i]:L[i],stop:(s>0?H[i]:L[i])-s*p.k*A[i],bars:1}}}}
};
const WARM=250;
/* Decide on the close of bar i, act from bar i+1. If stop and target fall in one bar, the stop wins.
   cost = fee + slippage per side. R = result in units of the risk taken; size is capped at `lev`. */
function run(d,id,p,o){
  o=Object.assign({cost:.0005,risk:.01,lev:3,from:0},o);prep(d);const sig=S[id].make(d,p),A=atr(d),ex=p.exit,rr=ex[0]==="r"?+ex.slice(1):0,tr=ex[0]==="t"?+ex.slice(1):0,mb=ex[0]==="b"?+ex.slice(1):0;
  const T=[];let pos=null,ord=null;
  const close=(x,i,why)=>{const g=(x-pos.entry)*pos.side/pos.d,c=o.cost*(x+pos.entry)/pos.d;T.push({side:pos.side,t:pos.t,entry:pos.entry,xt:d.t[i],exit:x,R:(g-c)*pos.sc,gross:g*pos.sc,why,sc:pos.sc,stop0:pos.stop0});pos=null};
  for(let i=Math.max(WARM,2);i<d.n;i++){
    if(pos){const s=pos.side;
      if(s>0?d.l[i]<=pos.stop:d.h[i]>=pos.stop)close(s>0?Math.min(d.o[i],pos.stop):Math.max(d.o[i],pos.stop),i,pos.even?"ברייק איבן":pos.moved?"סטופ נגרר":"סטופ");
      else if(rr&&(s>0?d.h[i]>=pos.target:d.l[i]<=pos.target))close(s>0?Math.max(d.o[i],pos.target):Math.min(d.o[i],pos.target),i,"הגיע ליעד");
      else if(o.live&&i===d.n-1);
      else if((mb&&i-pos.i>=mb)||(pos.eod&&(d.min[i]+d.tf>=pos.eod||d.day[i]!==pos.day)))close(d.c[i],i,"סגירת זמן");
      else if(p.be&&!pos.moved&&(d.c[i]-pos.entry)*s>=pos.d){pos.stop=pos.entry*(1+s*2*o.cost);pos.moved=pos.even=true}
      else if(tr){pos.x=s>0?Math.max(pos.x,d.h[i]):Math.min(pos.x,d.l[i]);const q=pos.x-s*tr*A[i];if((q-pos.stop)*s>0){pos.stop=q;pos.moved=true}}
    }else if(ord){const s=ord.side;let e=null;
      if(ord.type==="m")e=d.o[i];else if(ord.type==="s"){if(s>0?d.h[i]>=ord.price:d.l[i]<=ord.price)e=s>0?Math.max(d.o[i],ord.price):Math.min(d.o[i],ord.price)}
      else if(s>0?d.l[i]<=ord.price:d.h[i]>=ord.price)e=s>0?Math.min(d.o[i],ord.price):Math.max(d.o[i],ord.price);
      if(e!==null){const D=(e-ord.stop)*s;if(D>e*2e-4){pos={side:s,t:d.t[i],i,day:d.day[i],entry:e,stop:ord.stop,stop0:ord.stop,d:D,x:e,eod:ord.eod||o.flat,target:rr?e+s*rr*D:null,sc:Math.min(1,o.lev*D/(e*o.risk))};
          if(s>0?d.l[i]<=pos.stop:d.h[i]>=pos.stop)close(pos.stop,i,"סטופ")}
        ord=null}
      else if(i>=ord.till)ord=null;
    }
    if(!pos&&d.t[i]>=o.from&&(!o.to||d.t[i]<o.to)&&!(o.live&&i===d.n-1)){const q=sig(i);if(q&&(!p.side||q.side===p.side)&&(!p.slow||(d.c[i]-ema(d,p.slow)[i])*q.side>0)&&(d.c[i]-q.stop)*q.side>0){ord=q;ord.till=i+(q.bars||1)}}
  }
  return{trades:T,pos,ord}}
function stats(T,a,b){let n=0,w=0,s=0,s2=0,gp=0,gl=0,eq=0,pk=0,dd=0,g=0;for(const x of T)if(x.xt>=a&&x.xt<b){n++;s+=x.R;g+=x.gross;s2+=x.R*x.R;if(x.R>0){w++;gp+=x.R}else gl-=x.R;eq+=x.R;pk=Math.max(pk,eq);dd=Math.max(dd,pk-eq)}
  const m=n?s/n:0,sd=n>1?Math.sqrt(Math.max(1e-12,(s2-n*m*m)/(n-1))):1;return{n,win:n?w/n:0,R:s,gross:g,avg:m,pf:gl?gp/gl:0,dd,t:n>1?m/sd*Math.sqrt(n):0}}
/* Risk cap: crypto moves together, so at most c.max open crypto trades in one direction. Trades from before c.from stay. */
function cap(slots,c){const ev=[],on=[];for(const s of slots)if(s.g!=="fut")for(const t of[...s.trades,...(s.pos?[s.pos]:[])])ev.push({t,k:s.g+s.id+s.tf+s.sym});
  ev.sort((a,b)=>a.t.t-b.t.t||(a.k<b.k?-1:a.k>b.k?1:0));
  for(const{t}of ev){if(t.t>=c.from&&on.filter(o=>o.side===t.side&&(o.xt===undefined||o.xt>=t.t)).length>=c.max)t.skip=true;else on.push(t)}}
const api={S,run,stats,cap,make,prep,atr,ema,WARM};if(typeof module!=="undefined")module.exports=api;else root.Engine=api;
})(typeof self!=="undefined"?self:this);

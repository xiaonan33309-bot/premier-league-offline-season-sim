// The learned body: a trained network (run by net.js) that moves a player along his way, picture by
// picture, into and out of the captured kicks, jumps and falls. It is data that can be downloaded; without
// it, or whenever it gives something no body can do, the captured moments strung together by moves.js stay.
//
// file: {"format":1,"id":…,"fps":30,"sight":[names below],"ahead":[…frames],"acts":[clip names],"memory":n,
//   "use":{…},"net":{…net.js…}} . The net reads one row, "body", made of the parts named in `sight`, and gives
//   pose (two axes of every bone), hips, feet, hands, stands and, if it keeps one, memory.
import './net.js';
import {Quaternion as Q} from 'three';

export const LEVEL=1;
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v)),wrap=a=>((a+Math.PI*5)%(Math.PI*2))-Math.PI,lerp=(a,b,k)=>a+(b-a)*k;
const own=(a,b)=>{const v=Math.sin(a*12.9898+b*78.233)*43758.5453;return v-Math.floor(v)};
// A turn as the first two axes of its matrix, and back.
const axes=(q,out)=>{const {x,y,z,w}=q;out.push(1-2*(y*y+z*z),2*(x*y+z*w),2*(x*z-y*w),2*(x*y-z*w),1-2*(x*x+z*z),2*(y*z+x*w))};
function turn(a,o,q){
  let l=Math.hypot(a[o],a[o+1],a[o+2]);if(!(l>.05))return null;const x=[a[o]/l,a[o+1]/l,a[o+2]/l],d=x[0]*a[o+3]+x[1]*a[o+4]+x[2]*a[o+5],y=[0,1,2].map(i=>a[o+3+i]-d*x[i]);
  l=Math.hypot(...y);if(!(l>.05))return null;for(let i=0;i<3;i++)y[i]/=l;const z=[x[1]*y[2]-x[2]*y[1],x[2]*y[0]-x[0]*y[2],x[0]*y[1]-x[1]*y[0]],t=x[0]+y[1]+z[2];
  if(t>0){const s=Math.sqrt(t+1)*2;q.set((y[2]-z[1])/s,(z[0]-x[2])/s,(x[1]-y[0])/s,s/4)}
  else if(x[0]>y[1]&&x[0]>z[2]){const s=Math.sqrt(1+x[0]-y[1]-z[2])*2;q.set(s/4,(y[0]+x[1])/s,(z[0]+x[2])/s,(y[2]-z[1])/s)}
  else if(y[1]>z[2]){const s=Math.sqrt(1+y[1]-x[0]-z[2])*2;q.set((y[0]+x[1])/s,s/4,(z[1]+y[2])/s,(z[0]-x[2])/s)}
  else{const s=Math.sqrt(1+z[2]-x[0]-y[1])*2;q.set((z[0]+x[2])/s,(z[1]+y[2])/s,s/4,(x[1]-y[0])/s)}
  return q.normalize();
}
const minus=(a,b)=>a.map((v,i)=>v-b[i]);
// What the net can read. b: the body now (`now`, and `was` one picture before); c: the way, the ball and the others.
const PARTS={
  pose:b=>b.now.pose,poseV:b=>minus(b.now.pose,b.was.pose),hips:b=>b.now.hips,hipsV:b=>minus(b.now.hips,b.was.hips),feet:b=>b.now.feet,feetV:b=>minus(b.now.feet,b.was.feet),
  hands:b=>b.now.hands,handsV:b=>minus(b.now.hands,b.was.hands),stands:b=>b.now.stands,memory:b=>b.now.memory,
  // Where he will be, and was, seen from where he is; how fast he goes there.
  way:(b,c)=>c.ahead.flatMap(n=>{const p=c.seen(n);return [p[0],p[1],Math.sin(p[2]),Math.cos(p[2])]}),
  pace:(b,c)=>c.ahead.flatMap(n=>{const p=c.seen(n+1),q=c.seen(n-1),k=c.fps/2;return [(p[0]-q[0])*k/5,(p[1]-q[1])*k/5]}),
  low:(b,c)=>[c.low],self:(b,c)=>[0,1,2,3].map(k=>own(c.who+1,k)*2-1),
  // The captured move that comes next, how soon, and the pose it begins with; the one just done.
  act:(b,c)=>c.acts.map(n=>c.next?.name===n?1:0),until:(b,c)=>c.next?[1,Math.exp(-c.wait/.3),Math.exp(-c.wait),Math.min(c.wait,3)/3]:[0,0,0,1],
  goal:(b,c)=>c.next?[...c.next.body.pose,...c.next.body.hips,...c.next.body.feet,...c.next.body.hands,...c.next.body.stands]:c.nothing,
  toGoal:(b,c)=>{if(!c.next)return [0,0,0,1];const p=c.seen(c.wait*c.fps);return [p[0],p[1],Math.sin(p[2]),Math.cos(p[2])]},
  after:(b,c)=>c.since===null?[0,0]:[Math.exp(-c.since/.3),Math.exp(-c.since)],
  ball:(b,c)=>c.ahead.filter(n=>n>=0).flatMap(n=>{const q=c.ball(n);return q?[clamp(q[0]/10,-4,4),q[1]/2,clamp(q[2]/10,-4,4)]:[0,0,0]}),
  men:(b,c)=>c.near(),
};
const same=(a,b)=>a.length===b.length&&a.every(Number.isFinite);

export class Body{
  constructor(file,lib){
    const list=v=>Array.isArray(v)&&v.length>0,whole=v=>Number.isInteger(v);
    if(file?.format!==1||!(file.requires<=LEVEL)||file.fps!==lib.fps||!list(file.sight)||!file.sight.every(k=>Object.hasOwn(PARTS,k))||!list(file.ahead)||file.ahead.length>24||!file.ahead.every(v=>whole(v)&&Math.abs(v)<=90)
      ||!Array.isArray(file.acts)||!file.acts.every(v=>typeof v==='string')||!whole(file.memory??0)||(file.memory??0)<0||(file.memory??0)>256)throw Error('body');
    this.file=file;this.lib=lib;this.use=file.use??{};this.memory=file.memory??0;this.net=globalThis.Net.compile(file.net,600000);
    // It has to walk a few steps before it is let on the pitch.
    const path=Array.from({length:61},(_,i)=>({x:0,z:i*.08,heading:0,vx:0,vz:1.6,pace:1.6})),track=lib.follow(path,.05);
    if(!this.stretch(path,.05,track,[],{from:20,to:60},{who:1,ball:()=>null,others:()=>[]}))throw Error('body');
  }
  // The body on a track at an index, as the net knows it.
  read(track,u){
    const L=this.lib,b=L.at(track,u,{}),t=track[clamp(Math.floor(u),0,track.length-1)],f=Math.floor(L.within(t.frame,t)),pose=[];b.q.forEach(q=>axes(q,pose));
    const m=t.mirror?-1:1;return {pose,hips:[...b.hips],feet:(t.mirror?[1,0]:[0,1]).flatMap(s=>{const p=L.foot(f,s);return [p[0]*m,p[1],p[2]]}),hands:L.hands(f,t.mirror),stands:[0,1].map(s=>L.stands(f,s,t.mirror)?1:0),memory:Array(this.memory).fill(0)};
  }
  // Every stretch between two captured moves gets a body of its own; `about` tells of the ball and the other men.
  along(path,D,track,acts,about){
    let from=0;const n=track.length;
    for(let i=0;i<=n;i++){
      if(i<n&&!track[i].act&&!path[i].style&&(this.use.low||!path[i].low))continue;
      if(i-from>=(this.use.least??8))try{this.stretch(path,D,track,acts,{from,to:i},about)}catch{/* the captured moments stay */}
      from=i+1;
    }
    return track;
  }
  stretch(path,D,track,acts,{from,to},about){
    const L=this.lib,fps=this.file.fps,step=D*fps,frames=Math.ceil((to-from)*step)+1,begin=Math.max(0,from-.01),rows=[];
    const at=u=>{u=clamp(u,0,path.length-1.001);const i=Math.floor(u),a=path[i],b=path[i+1]??a,k=u-i;return [lerp(a.x,b.x,k),lerp(a.z,b.z,k),a.heading+wrap(b.heading-a.heading)*k,a.low&&b.low?lerp(a.low,b.low,k):0]};
    const next=acts.find(a=>a.at>=to&&a.at<to+2),clip=next&&L.list[L.clipOf[Math.max(0,Math.round(next.frame))]];
    const goal=next&&{name:clip.name,at:next.at,body:this.read(Object.assign([{seg:0,start:0,frame:next.frame,mirror:next.mirror}],{step:1}),0)};
    let was=this.read(track,Math.max(0,begin-1/step)),now=from>0?this.read(track,begin):{...was};if(from===0)was=now;
    const c={ahead:this.file.ahead,fps,acts:this.file.acts,who:about.who??0,nothing:Array(this.lib.bones.length*6+17).fill(0)};
    for(let f=0;f<frames;f++){
      const u=from+f/step,[x,z,h,low]=at(u),s=Math.sin(h),k=Math.cos(h),local=(px,pz)=>[(px-x)*k-(pz-z)*s,(px-x)*s+(pz-z)*k];
      c.seen=n=>{const p=at(u+n/step);return [...local(p[0],p[1]),wrap(p[2]-h)]};c.low=low;
      c.wait=goal?Math.max(0,(goal.at-u)*D):0;c.next=goal&&c.wait<3?goal:null;c.since=from>0?(u-from)*D:null;
      c.ball=n=>{const p=about.ball(u+n/step);return p&&[...local(p[0],p[2]).slice(0,1),p[1],local(p[0],p[2])[1]]};
      c.near=()=>{const men=about.others(u).map(m=>({p:local(m.x,m.z),v:[m.vx*k-m.vz*s,m.vx*s+m.vz*k]})).sort((a,b)=>Math.hypot(...a.p)-Math.hypot(...b.p)).slice(0,2);return [0,1].flatMap(i=>{const m=men[i];return m?[Math.exp(-Math.hypot(...m.p)/1.5),clamp(m.p[0]/3,-3,3),clamp(m.p[1]/3,-3,3),m.v[0]/5,m.v[1]/5]:[0,3,3,0,0]})};
      const list=[],b={now,was};for(const part of this.file.sight)list.push(...PARTS[part](b,c));
      const out=this.net.run({body:{n:1,d:list.length,a:Float32Array.from(list)}});if(!globalThis.Net.sound(out))return false;
      const put=(name,prev)=>{const a=Array.from(out[name].a);if(a.length!==prev.length)throw Error('body');return this.use.change?.[name]?a.map((v,i)=>v+prev[i]):a};
      const body={pose:put('pose',now.pose),hips:put('hips',now.hips),feet:put('feet',now.feet),hands:put('hands',now.hands),stands:Array.from(out.stands.a,v=>v>0?1:0),memory:this.memory?Array.from(out.memory.a):[]};
      if(body.stands.length!==2||body.memory.length!==this.memory||!same(body.pose,now.pose))throw Error('body');
      // Nobody floats, sinks or comes apart.
      if(!(body.hips[1]>.35&&body.hips[1]<1.25)||Math.abs(body.hips[0])>.6||Math.abs(body.hips[2])>.6||body.feet.some(v=>Math.abs(v)>1.6))return false;
      const turns=[];for(let i=0,q=new Q();i<L.bones.length;i++){if(!turn(body.pose,i*6,q))return false;turns.push(q.clone())}
      const clean=[];turns.forEach(q=>axes(q,clean));body.pose=clean;rows.push({x,z,h,body,turns});was=now;now=body;
    }
    // Written down like a captured clip, so everything that reads the captured moves reads these too.
    const seg=track.reduce((m,t)=>Math.max(m,t.seg),0)+1,first=L.add('learned',rows);
    for(let i=from;i<to;i++)track[i]={seg,frame:first+(i-from)*step,mirror:false,learned:true};
    L.join(track);return true;
  }
}

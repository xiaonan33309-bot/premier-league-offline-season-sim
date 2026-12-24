// Are all joints of everybody in the replay films within what a body can do? Plays the clips and measures.
//   node Tools/film-check/joints.cjs CLIPS.json [FIRST] [END] [STEP]
// CLIPS.json is a list of what MatchFilm.cast() takes. Prints the range of every joint and ends with 1 if one goes too far.
// Needs Playwright with Chromium; nothing leaves the machine.
const {chromium}=require('playwright'),http=require('http'),fs=require('fs'),path=require('path');
const film=path.join(__dirname,'../../Touchline/Resources/Film'),[,,file,first='0',end='99',step='.1']=process.argv;
if(!file){console.error('node joints.cjs CLIPS.json [FIRST] [END] [STEP]');process.exit(2)}
// Degrees: foot up (-) and down (+), turned in or out, over its edge, toes up (-), elbow, wrist.
const LIMITS={'ankle up/down':[-27,48],'ankle turn':[-25,25],'ankle edge':[-20,20],toes:[-48,15],elbow:[0,150],'elbow at a run':[40,135],'arm out at a run':[-15,62]};
const page=`<script type="importmap">{"imports":{"three":"/three/three.module.js","three/addons/":"/three/"}}</script><script type="module">
import {MatchFilm} from '/film.js';import * as T from 'three';
const film=await new MatchFilm(document.createElement('canvas'),{width:64,height:48,assets:'/',quality:.5}).load();film.composer.render=()=>{};
const clips=await (await fetch('/clips')).json(),V=()=>new T.Vector3(),deg=180/Math.PI,out={};
const turn=q=>{const s=q.w<0?-1:1,l=Math.hypot(q.x,q.y,q.z);return l<1e-6?V():V().set(q.x,q.y,q.z).multiplyScalar(s*2*Math.atan2(l,q.w*s)/l)};
for(let i=${+first};i<Math.min(clips.length,${+end});i++){
  film.cast(clips[i]);const S=film.script;
  for(let t=0;t<film.length;t+=${+step}){
    film.render(t);const time=S.time(t);
    for(const p of film.people){
      if(!p.root.visible)continue;p.root.updateMatrixWorld(true);
      const who='clip '+i+', '+t.toFixed(2)+' s, no. '+p.t.number+(p.t.side===S.attack?' (attack)':' (defence)'),put=(k,v)=>{const o=out[k]??=[1e9,'',-1e9,''];if(v<o[0]){o[0]=v;o[1]=who}if(v>o[2]){o[2]=v;o[3]=who}};
      // On his knees the instep lies flat on the grass.
      if(!(p.t.joy&&time>S.arrive+1.5))p.legs.forEach((l,k)=>{const R=film.ankle[k],v=turn(l.foot.quaternion.clone().multiply(R.foot.clone().invert())),u=turn(l.toe.quaternion.clone().multiply(R.toe.clone().invert()));put('ankle up/down',v.dot(R.side)*deg);put('ankle turn',v.dot(R.shin)*deg);put('ankle edge',v.dot(R.way)*deg);put('toes',u.dot(R.hinge)*deg)});
      const track=p.t.track[Math.max(0,Math.min(p.t.track.length-1,Math.floor((time-S.begin)/.05)))],run=!p.t.keeper&&!track.act&&p.now[0].speed>3.5&&!p.t.strikes.some(v=>Math.abs(v.at-time)<.8);
      p.arms.forEach(([up,low,hand],k)=>{const a=up.getWorldPosition(V()),b=low.getWorldPosition(V()),u=b.clone().sub(a).normalize(),w=hand.getWorldPosition(V()).sub(b).normalize(),x=a.sub(p.arms[1-k][0].getWorldPosition(V())).normalize(),e=u.angleTo(w)*deg;put('elbow',e);if(run){put('elbow at a run',e);put('arm out at a run',Math.asin(u.dot(x))*deg)}});
    }
  }
}
window.out=out;</script>`;
(async()=>{
  const types={'.js':'text/javascript','.json':'application/json','.webp':'image/webp','.png':'image/png'};
  const server=http.createServer((q,r)=>{const u=decodeURIComponent(q.url.split('?')[0]);if(u==='/'){r.setHeader('content-type','text/html');return r.end(page)}const f=u==='/clips'?path.resolve(file):path.join(film,path.normalize(u));if(!fs.existsSync(f)){r.statusCode=404;return r.end()}r.setHeader('content-type',types[path.extname(f)]||'application/octet-stream');fs.createReadStream(f).pipe(r)}).listen(0,'127.0.0.1');
  const browser=await chromium.launch({args:['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist']});let bad=0;
  try{
    const p=await browser.newPage();p.on('pageerror',e=>{console.error(e.message);process.exitCode=1;p.close()});await p.goto('http://127.0.0.1:'+server.address().port+'/');await p.waitForFunction('window.out',null,{timeout:600000});
    for(const [k,[lo,at,hi,then]] of Object.entries(await p.evaluate('window.out'))){const [a,b]=LIMITS[k],ok=lo>=a&&hi<=b;if(!ok)bad++;console.log((ok?'ok   ':'BAD  ')+k.padEnd(18)+lo.toFixed(0).padStart(5)+' to '+hi.toFixed(0).padStart(4)+'   (may be '+a+' to '+b+')'+(ok?'':'  '+(lo<a?at:'')+(hi>b?' '+then:'')))}
  }finally{await browser.close();server.close()}
  if(bad)process.exitCode=1;
})().catch(e=>{console.error(e.message);process.exit(1)});

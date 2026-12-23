// Pictures of the people in the stands: sixteen Microsoft Rocketbox avatars (MIT), each once watching and once with the
// arms up.  node render.mjs AVATAR_DIR OUT.webp  (needs playwright and its Chromium)
// AVATAR_DIR holds objects/*.glb of https://huggingface.co/datasets/codepawl/rocketbox-avatars-glb
// Alpha: 0 nothing, about .6 skin, hair and trousers, 1 the top that film.js dyes in club colours.
import {createRequire} from 'node:module';import http from 'node:http';import fs from 'node:fs';import path from 'node:path';import {fileURLToPath} from 'node:url';
const {chromium}=createRequire(import.meta.url)('playwright'),[,,dir,out]=process.argv,film=path.join(path.dirname(fileURLToPath(import.meta.url)),'../../Touchline/Resources/Film');
const names=fs.readdirSync(dir).filter(n=>/^[\w-]+\.glb$/.test(n)).sort().slice(0,16);
const page=`<script type="importmap">{"imports":{"three":"/film/three/three.module.js","three/addons/":"/film/three/"}}</script><script type="module">
import * as T from 'three';import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';import {MeshoptDecoder} from 'three/addons/libs/meshopt_decoder.module.js';
const W=128,H=240,names=${JSON.stringify(names)},r=new T.WebGLRenderer({antialias:true,alpha:true,preserveDrawingBuffer:true});r.setSize(W*2,H*2,false);r.toneMapping=T.NoToneMapping;
const sheet=document.createElement('canvas');sheet.width=W*16;sheet.height=H*2;const g=sheet.getContext('2d',{willReadFrequently:true}),mask=document.createElement('canvas');mask.width=sheet.width;mask.height=sheet.height;const mg=mask.getContext('2d',{willReadFrequently:true});
const loader=new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
for(const [i,n] of names.entries()){
  const scene=new T.Scene(),{scene:m}=await loader.loadAsync('/in/'+n);scene.add(m,new T.HemisphereLight('#ffffff','#555555',2.2));const sun=new T.DirectionalLight('#ffffff',2);sun.position.set(1,3,2);scene.add(sun);
  const bone=q=>{let f;m.traverse(o=>{if(o.isBone&&o.name.replace(/_/g,' ').endsWith(q))f??=o});return f};
  const aim=(a,b,to)=>{m.updateMatrixWorld(true);const A=bone(a),B=bone(b),p=A.getWorldPosition(new T.Vector3()),v=B.getWorldPosition(new T.Vector3()).sub(p).normalize(),q=new T.Quaternion().setFromUnitVectors(v,new T.Vector3(...to).normalize()),w=A.parent.getWorldQuaternion(new T.Quaternion());A.quaternion.premultiply(w.clone().invert().multiply(q).multiply(w))};
  for(const row of [0,1]){
    const k=(i*37%10)/10,s=(i%2?1:-1);
    for(const [side,x] of [['L',1],['R',-1]]){
      if(row){const both=i%5!==0||x===s;aim(side+' UpperArm',side+' Forearm',both?[x*(.35+k*.5),.9,.25]:[x*.4,-1,.2]);aim(side+' Forearm',side+' Hand',both?[x*(.25-k*.5),1,.15]:[x*-.3,.5,1])}
      else{const f=i%3;aim(side+' UpperArm',side+' Forearm',f===0?[x*.22,-1,.12]:f===1?[x*.35,-1,.5]:[x*.3,-1,.2]);aim(side+' Forearm',side+' Hand',f===0?[x*.02,-1,.35]:f===1?[x*-.7,.25,.8]:[x*-.9,-.1,.45])}
    }
    m.updateMatrixWorld(true);const head=bone('Head').getWorldPosition(new T.Vector3()),cam=new T.OrthographicCamera(-.48,.48,1.05,-.75,.1,20);cam.position.set(head.x*.6,head.y-.25,6);cam.lookAt(head.x*.6,head.y-.25,0);
    r.setClearColor(0,0);r.outputColorSpace=T.SRGBColorSpace;r.render(scene,cam);g.drawImage(r.domElement,i*W,row*H,W,H);
    // What is cloth above the waist: body triangles that are neither hand nor bare arm, told by the shade of the picture.
    const was=[];m.traverse(o=>{if(!o.isMesh)return;const list=Array.isArray(o.material)?o.material:[o.material];was.push([o,o.material]);const body=/body/i.test(list[0].name);o.material=new T.MeshBasicMaterial({color:body?'#ffffff':'#000000',alphaTest:list[0].alphaTest,map:list[0].transparent||list[0].alphaTest?list[0].map:null})});
    r.render(scene,cam);mg.drawImage(r.domElement,i*W,row*H,W,H);for(const [o,q] of was)o.material=q;
  }
  m.traverse(o=>{if(o.isMesh)o.geometry.dispose()});
}
// Those in warm colours: there the shade does not tell skin from cloth.
const WARM=new Set([2,5,6,8,9,11]);
const a=g.getImageData(0,0,sheet.width,sheet.height),b=mg.getImageData(0,0,sheet.width,sheet.height),d=a.data,e=b.data;
for(let i=0;i<d.length;i+=4){const al=d[i+3];if(al<110){d[i+3]=0;continue}const R=d[i],G=d[i+1],B=d[i+2],skin=R>G*1.12&&G>B*1.02&&R-B>22&&R>60,px=i/4,who=Math.floor(px%sheet.width/W),high=Math.floor(px/sheet.width)%H,cloth=e[i]>128&&high<196&&(!skin||WARM.has(who));if(cloth){const l=Math.min(255,(R*.3+G*.59+B*.11)*.55+105);d[i]=d[i+1]=d[i+2]=l}d[i+3]=cloth?255:215}
g.putImageData(a,0,0);window.out=sheet.toDataURL('image/webp',.8).split(',')[1];window.png=sheet.toDataURL('image/png').split(',')[1];window.done=1;
</script>`;
const type={'.js':'text/javascript','.glb':'model/gltf-binary'},server=http.createServer((q,r)=>{const u=q.url.split('?')[0];if(u==='/'){r.setHeader('content-type','text/html');return r.end(page)}const f=u.startsWith('/in/')?path.join(dir,path.basename(u)):path.join(film,path.normalize(u).replace(/^\/film/,''));if(!fs.existsSync(f)){r.statusCode=404;return r.end()}r.setHeader('content-type',type[path.extname(f)]??'application/octet-stream');fs.createReadStream(f).pipe(r)}).listen(0);
const browser=await chromium.launch({args:['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader']}),p=await browser.newPage();p.on('pageerror',e=>console.log('error',e.message));p.on('console',m=>m.type()==='error'&&console.log(m.text().slice(0,300)));
await p.goto(`http://localhost:${server.address().port}/`);await p.waitForFunction('window.done',null,{timeout:110000});fs.writeFileSync(out,Buffer.from(await p.evaluate('window.out'),'base64'));if(process.argv[4])fs.writeFileSync(process.argv[4],Buffer.from(await p.evaluate('window.png'),'base64'));await browser.close();server.close();

// Runs small trained networks described entirely by data: a list of steps with named
// results, and their weights. The match engine (who moves where, whom to pass to) and the
// films (how a body moves) use it. A file can only combine the steps below; it is no code.
//
// Net.compile(file) checks the file and returns {inputs, outputs, run(inputs)}, or throws.
// A value is {n, d, a}: n rows (players, or one) of d numbers. A single row stands for all rows
// wherever several are wanted.
//   {"format":1,"inputs":{"player":12},"outputs":["move"],"weights":{"w1":{"shape":[12,32],"scale":3e-5,"data":"base64 of int16"}},
//    "steps":[{"op":"dense","in":"player","w":"w1","b":"b1","act":"elu","out":"h"}, …]}
(function(g){
'use strict';
const LIMIT={steps:160,weights:1200000,width:1024};
const acts={
  relu:v=>v>0?v:0,elu:v=>v>0?v:Math.exp(v)-1,silu:v=>v/(1+Math.exp(-v)),tanh:Math.tanh,
  sigmoid:v=>1/(1+Math.exp(-v)),exp:v=>Math.exp(Math.min(v,20)),softplus:v=>v>30?v:Math.log1p(Math.exp(v)),
};
const fail=why=>{throw Error('net: '+why)};
const letters='ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/',codes=new Uint8Array(128).fill(255);
for(let i=0;i<64;i++)codes[letters.charCodeAt(i)]=i;
function bytes(text){
  if(typeof text!=='string')fail('weights');
  let n=text.length;while(n&&text[n-1]==='=')n--;
  const out=new Uint8Array(n*3>>2);let at=0,bits=0,held=0;
  for(let i=0;i<n;i++){const v=codes[text.charCodeAt(i)&127];if(v===255)fail('weights');bits=bits<<6|v;held+=6;if(held>=8){held-=8;out[at++]=bits>>held&255}}
  return out;
}
function weight(w,name){
  const shape=w?.shape;
  if(!Array.isArray(shape)||shape.length!==2||!shape.every(v=>Number.isInteger(v)&&v>0&&v<=4096)||!Number.isFinite(w.scale)||Math.abs(w.scale)>100)fail('weight '+name);
  const [r,c]=shape,b=bytes(w.data),a=new Float32Array(r*c);
  if(b.length!==r*c*2)fail('weight '+name);
  for(let i=0;i<a.length;i++)a[i]=((b[2*i]|b[2*i+1]<<8)<<16>>16)*w.scale;
  return {n:r,d:c,a};
}
// The app multiplies outside JavaScript, which has no compiler there: the same sums in the same order
// (NetMaths in Runtime.swift), so results are the same to the last bit.
const app=typeof g.netTimes==='function'?g.netTimes:null;
const value=(n,d)=>({n,d,a:new Float32Array(n*d)});
function times(x,W,b,from=0){
  const y=value(x.n,W.d),d=W.d;
  if(app&&app(x.a,x.n,x.d,from,W.a,W.n,d,b?b.a:null,y.a)===true)return y;
  for(let r=0;r<x.n;r++){
    const o=r*d;if(b)for(let j=0;j<d;j++)y.a[o+j]=b.a[j];
    for(let i=0;i<W.n;i++){const v=x.a[r*x.d+from+i];if(v===0)continue;const w=i*d;for(let j=0;j<d;j++)y.a[o+j]+=v*W.a[w+j]}
  }
  return y;
}
const each=(x,f)=>{const y=value(x.n,x.d);for(let i=0;i<x.a.length;i++)y.a[i]=f(x.a[i]);return y};
const rows=list=>{const n=Math.max(...list.map(x=>x.n));if(list.some(x=>x.n!==n&&x.n!==1))fail('rows');return n};
function pairwise(x,y,f){
  if(x.d!==y.d&&x.d!==1&&y.d!==1)fail('width');const n=rows([x,y]),d=Math.max(x.d,y.d),z=value(n,d);
  for(let r=0;r<n;r++)for(let j=0;j<d;j++)z.a[r*d+j]=f(x.a[(x.n===1?0:r)*x.d+(x.d===1?0:j)],y.a[(y.n===1?0:r)*y.d+(y.d===1?0:j)]);
  return z;
}
function soft(a,from,to,step=1){
  let top=-Infinity,sum=0;for(let i=from;i<to;i+=step)if(a[i]>top)top=a[i];
  if(top===-Infinity)return;
  for(let i=from;i<to;i+=step)sum+=a[i]=Math.exp(a[i]-top);for(let i=from;i<to;i+=step)a[i]/=sum;
}
// Every step: the results it reads, the weights it needs, and what it does.
const steps={
  dense(q,R,W){const x=R(q.in),w=W(q.w);if(w.n!==x.d)fail('width');const b=q.b&&W(q.b);if(b&&b.d!==w.d)fail('width');const y=times(x,w,b);return q.act?each(y,acts[q.act]):y},
  act(q,R){return each(R(q.in),acts[q.act])},
  norm(q,R,W){
    const x=R(q.in),k=W(q.g),b=W(q.b),y=value(x.n,x.d);if(k.d!==x.d||b.d!==x.d)fail('width');
    for(let r=0;r<x.n;r++){let m=0,v=0;const o=r*x.d;for(let j=0;j<x.d;j++)m+=x.a[o+j];m/=x.d;for(let j=0;j<x.d;j++)v+=(x.a[o+j]-m)**2;const s=1/Math.sqrt(v/x.d+1e-5);for(let j=0;j<x.d;j++)y.a[o+j]=(x.a[o+j]-m)*s*k.a[j]+b.a[j]}
    return y;
  },
  // Rows look at rows. "near" (rows×others by heads) is added to how much each looks at each.
  attend(q,R,W){
    const x=R(q.in),m=q.to?R(q.to):x,H=q.heads,Q=times(x,W(q.wq)),K=times(m,W(q.wk)),V=times(m,W(q.wv)),bias=q.near&&R(q.near);
    if(!(Number.isInteger(H)&&H>0&&H<=16)||Q.d!==K.d||Q.d%H||V.d%H||bias&&(bias.n!==x.n*m.n||bias.d!==H))fail('attend');
    const k=Q.d/H,v=V.d/H,y=value(x.n,V.d),s=1/Math.sqrt(k),p=new Float64Array(m.n);
    for(let h=0;h<H;h++)for(let r=0;r<x.n;r++){
      for(let c=0;c<m.n;c++){let u=0;for(let j=0;j<k;j++)u+=Q.a[r*Q.d+h*k+j]*K.a[c*K.d+h*k+j];p[c]=u*s+(bias?bias.a[(r*m.n+c)*H+h]:0)}
      soft(p,0,m.n);for(let c=0;c<m.n;c++){const w=p[c];if(w<1e-6)continue;for(let j=0;j<v;j++)y.a[r*V.d+h*v+j]+=w*V.a[c*V.d+h*v+j]}
    }
    return times(y,W(q.wo));
  },
  // Several sets of weights, mixed for every row by a gate.
  experts(q,R,W){
    const x=R(q.in),gate=R(q.gate);if(!Array.isArray(q.w)||q.w.length!==gate.d||gate.n!==1&&gate.n!==x.n)fail('experts');let y;
    q.w.forEach((name,e)=>{const w=W(name);if(w.n!==x.d)fail('width');const z=times(x,w,q.b&&W(q.b[e]));y??=value(z.n,z.d);if(z.d!==y.d)fail('width');for(let r=0;r<z.n;r++){const k=gate.a[(gate.n===1?0:r)*gate.d+e];for(let j=0;j<z.d;j++)y.a[r*z.d+j]+=k*z.a[r*z.d+j]}});
    return q.act?each(y,acts[q.act]):y;
  },
  softmax(q,R){const x=R(q.in),y={n:x.n,d:x.d,a:x.a.slice()};for(let r=0;r<x.n;r++)soft(y.a,r*x.d,(r+1)*x.d);return y},
  join(q,R){
    const list=q.in.map(R),n=rows(list),d=list.reduce((s,x)=>s+x.d,0),y=value(n,d);let at=0;
    for(const x of list){for(let r=0;r<n;r++)for(let j=0;j<x.d;j++)y.a[r*d+at+j]=x.a[(x.n===1?0:r)*x.d+j];at+=x.d}
    return y;
  },
  part(q,R){const x=R(q.in),{from,to}=q;if(!(Number.isInteger(from)&&Number.isInteger(to)&&from>=0&&to>from&&to<=x.d))fail('part');const y=value(x.n,to-from);for(let r=0;r<x.n;r++)for(let j=from;j<to;j++)y.a[r*y.d+j-from]=x.a[r*x.d+j];return y},
  add(q,R){return pairwise(R(q.in[0]),R(q.in[1]),(a,b)=>a+b)},
  times(q,R){return pairwise(R(q.in[0]),R(q.in[1]),(a,b)=>a*b)},
  scale(q,R){const k=q.by??1,c=q.plus??0;if(!Number.isFinite(k)||!Number.isFinite(c))fail('scale');return each(R(q.in),v=>v*k+c)},
  mean(q,R){const x=R(q.in),y=value(1,x.d);for(let r=0;r<x.n;r++)for(let j=0;j<x.d;j++)y.a[j]+=x.a[r*x.d+j]/x.n;return y},
  most(q,R){const x=R(q.in),y=value(1,x.d);y.a.fill(-Infinity);for(let r=0;r<x.n;r++)for(let j=0;j<x.d;j++)y.a[j]=Math.max(y.a[j],x.a[r*x.d+j]);return y},
};
function compile(file,limit=LIMIT.weights){
  if(file?.format!==1||!file.inputs||!Array.isArray(file.steps)||!file.steps.length||file.steps.length>LIMIT.steps||!Array.isArray(file.outputs)||!file.outputs.length)fail('format');
  for(const d of Object.values(file.inputs))if(!(Number.isInteger(d)&&d>0&&d<=LIMIT.width))fail('inputs');
  const W=new Map();let size=0;
  for(const [name,w] of Object.entries(file.weights??{})){const v=weight(w,name);size+=v.a.length;if(size>limit)fail('size');W.set(name,v)}
  const read=name=>W.get(name)??fail('no weight '+name);
  for(const q of file.steps)if(!Object.hasOwn(steps,q?.op)||typeof q.out!=='string'||q.act!==undefined&&!Object.hasOwn(acts,q.act)||q.op==='act'&&!q.act)fail('step');
  const run=inputs=>{
    const held=new Map(),R=name=>held.get(name)??fail('no value '+name);
    for(const [name,d] of Object.entries(file.inputs)){const x=inputs[name];if(!x||x.d!==d||x.a.length!==x.n*d)fail('input '+name);held.set(name,x)}
    for(const q of file.steps){const y=steps[q.op](q,R,read);if(y.d>LIMIT.width)fail('width');held.set(q.out,y)}
    return Object.fromEntries(file.outputs.map(name=>[name,R(name)]));
  };
  return {file,size,run};
}
// Whether every number of a result can be used.
const sound=result=>Object.values(result).every(x=>x.a.every(Number.isFinite));
g.Net={compile,value,sound};
})(globalThis);

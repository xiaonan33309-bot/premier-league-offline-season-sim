// Moves of real people (CMU motion capture) for everybody in the film. For each player the film knows
// the way he goes; this finds, a few times a second, the captured moment whose next second goes the same
// way from nearly the same pose, and strings those moments together ("motion matching").
import {Quaternion as Q} from 'three';

const clamp=(v,a,b)=>Math.max(a,Math.min(b,v)),ease=k=>{k=clamp(k,0,1);return k*k*(3-2*k)},wrap=a=>((a+Math.PI*5)%(Math.PI*2))-Math.PI;
// What is compared: where he is after these frames, which way he faces, feet and their speed, hands, height of the hips.
const AHEAD=[5,10,18,27],SIZE=8+4+12+6+1,WEIGHT=[...AHEAD.flatMap((_,i)=>[[1.5,1.25,1,.75][i],[1.5,1.25,1,.75][i]]),.5,.5,.6,.6,...Array(6).fill(.7),...Array(6).fill(.09),...Array(6).fill(.75),1.1];

export class Moves{
  constructor(buffer){
    const n=new Uint32Array(buffer,0,1)[0],head=JSON.parse(new TextDecoder().decode(new Uint8Array(buffer,4,n)));
    this.bones=head.bones;this.fps=head.fps;this.width=head.width;this.kicks=head.kicks;this.getup=head.getup;this.apex=head.apex;this.dives=head.dives;this.flight=head.flight;this.moves=head.moves;this.pair=head.pair;this.run=head.run;this.data=new Int16Array(buffer,4+n);this.count=this.data.length/this.width;
    this.clips=new Map(head.clips.map(([name,from,length,kind])=>[name,{name,from,length,kind}]));this.clipOf=new Uint16Array(this.count);this.list=[...this.clips.values()];this.list.forEach((c,i)=>this.clipOf.fill(i,c.from,c.from+c.length));
    this.twin=this.bones.map(b=>this.bones.indexOf(b.startsWith('Left')?'Right'+b.slice(4):b.startsWith('Right')?'Left'+b.slice(5):b));
    this.index();
  }
  // Path of a clip: x, z, heading; frames beyond its ends go on at the same pace.
  root(f,c){
    const at=i=>{const o=i*this.width;return [this.data[o]/1000,this.data[o+1]/1000,this.data[o+2]/2000]},a=c.from,z=c.from+c.length-1;
    if(f>z){const p=at(z),q=at(z-3),k=(f-z)/3;return [p[0]+(p[0]-q[0])*k,p[1]+(p[1]-q[1])*k,p[2]]}
    if(f<a){const p=at(a),q=at(a+3),k=(a-f)/3;return [p[0]+(p[0]-q[0])*k,p[1]+(p[1]-q[1])*k,p[2]]}
    const i=Math.floor(f),k=f-i,p=at(i);if(k<1e-4||i>=z)return p;const q=at(i+1);return p.map((v,j)=>v+(q[j]-v)*k);
  }
  // Where the body gets to from frame f, in its own frame of reference.
  gone(f,n,c){const a=this.root(f,c),b=this.root(f+n,c),x=b[0]-a[0],z=b[1]-a[1],s=Math.sin(a[2]),k=Math.cos(a[2]);return [x*k-z*s,x*s+z*k,b[2]-a[2]]}
  foot(f,side){const o=f*this.width+6+side*3;return [this.data[o]/4000,this.data[o+1]/4000,this.data[o+2]/4000]}
  // Hands in the body's frame, and which foot (0 left, 1 right) stands on the ground.
  hands(f,mirror){const o=Math.floor(f)*this.width+12+this.bones.length*3,m=mirror?-1:1;return (mirror?[1,0]:[0,1]).flatMap(s=>[this.data[o+s*3]/4000*m,this.data[o+s*3+1]/4000,this.data[o+s*3+2]/4000])}
  stands(f,side,mirror){return this.data[Math.floor(f)*this.width+18+this.bones.length*3+(mirror?1-side:side)]===1}
  index(){
    const list=[],low=[];// The end of a clip is no place to begin, unless he is sprinting there.
    for(const c of this.list)if(c.kind===1||c.kind===6)for(let i=0;i<c.length-(c.length<48?8:24);i++){low.push(c.from+i);if(c.kind===1)list.push(c.from+i)}
    // Running for joy is a choice of its own, by name of the clip.
    const pool=list=>{const F=new Float32Array(list.length*2*SIZE);list.forEach((f,i)=>{const c=this.list[this.clipOf[f]];F.set(this.describe(f,false,c),i*2*SIZE);F.set(this.describe(f,true,c),(i*2+1)*SIZE)});return {pick:Int32Array.from(list),F}};
    this.pools={'':pool(list),low:pool(low)};this.idle=this.list.filter(c=>c.kind===5);for(const c of this.list)if(c.kind===3)this.pools[c.name]=pool(Array.from({length:c.length-24},(_,i)=>c.from+i));
  }
  describe(f,mirror,c){
    const v=[],m=mirror?-1:1;for(const n of AHEAD){const g=this.gone(f,n,c);v.push(g[0]*m,g[1])}
    for(const n of [10,27]){const g=this.gone(f,n,c);v.push(Math.sin(g[2])*m,Math.cos(g[2]))}
    v.push(...this.feet(f,mirror,c),...this.hands(f,mirror),this.data[f*this.width+4]/4000);for(let i=0;i<SIZE;i++)v[i]*=WEIGHT[i];return v;
  }
  feet(f,mirror,c){
    const m=mirror?-1:1,z=c.from+c.length-1,a=Math.min(Math.floor(f),z),b=Math.min(a+2,z),d=Math.max(1,b-a)/this.fps,out=[],speed=[];
    // The way the body goes is part of how fast a foot moves over the grass.
    const g=this.gone(a,Math.max(1,b-a),c);
    for(const s of mirror?[1,0]:[0,1]){const p=this.foot(a,s),q=this.foot(b,s);out.push(p[0]*m,p[1],p[2]);speed.push((q[0]-p[0]+g[0])/d*m,(q[1]-p[1])/d,(q[2]-p[2]+g[1])/d)}
    return [...out,...speed];
  }
  // The body at a (fractional) frame: turns of all bones and the hips' place.
  sample(f,mirror,out){
    const W=this.width,i=Math.floor(f),c=this.list[this.clipOf[Math.min(i,this.count-1)]],j=Math.min(i+1,c.from+c.length-1),k=f-i,D=this.data;out.q??=this.bones.map(()=>new Q());out.hips??=[0,0,0];
    for(let n=0;n<3;n++)out.hips[n]=(D[i*W+3+n]*(1-k)+D[j*W+3+n]*k)/4000;if(mirror)out.hips[0]*=-1;
    const read=(o,q)=>{const x=D[o]/32767,y=D[o+1]/32767,z=D[o+2]/32767;return q.set(x,y,z,Math.sqrt(Math.max(0,1-x*x-y*y-z*z)))};
    this.bones.forEach((_,b)=>{const s=12+(mirror?this.twin[b]:b)*3,q=read(i*W+s,out.q[b]);if(k>1e-3)q.slerp(read(j*W+s,spare),k);if(mirror){q.y*=-1;q.z*=-1}});
    return out;
  }
  // Running straight on is one stride repeated: `phase` counts strides, `level` lies between the speeds it is kept in.
  stride(run,out){
    const {speeds,from,length}=this.run,a=Math.min(Math.floor(run.level),speeds.length-2),k=run.level-a,x=((run.phase%1)+1)%1*length,i=Math.floor(x),j=(i+1)%length,f=x-i,base=from+(run.who*speeds.length+a)*length;
    const o=this.sample(base+i,false,out),add=(row,w)=>{const p=this.sample(row,false,this.other??={});out.q.forEach((q,b)=>q.slerp(p.q[b],w));for(let c=0;c<3;c++)out.hips[c]+=(p.hips[c]-out.hips[c])*w};
    add(base+j,f);if(k>.01){const up=this.upper??={};this.sample(base+length+i,false,up);const p=this.sample(base+length+j,false,this.other);up.q.forEach((q,b)=>out.q[b].slerp(q.slerp(p.q[b],f),k));for(let c=0;c<3;c++)out.hips[c]+=(up.hips[c]+(p.hips[c]-up.hips[c])*f-out.hips[c])*k}
    // Nobody swings his arms like the next man, nor twice the same: more or less than the middle of the swing, a little different every stride.
    const me=run.me??0;for(const b of this.swings??=['LeftArm','RightArm','LeftForeArm','RightForeArm'].map(n=>this.bones.indexOf(n))){
      const row=run.who*speeds.length+Math.round(run.level),m=(this.middles??=new Map()).get(row*99+b)??this.middle(row,b),beat=run.phase+b*.37+me*1.7,w=1+(own(me,3)-.45)*.6+(own(me,b)-.5)*.2+Math.sin(beat*2.1)*.07+Math.sin(beat*.83)*.06;
      spare.copy(m).conjugate().multiply(o.q[b]);if(spare.w<0)spare.set(-spare.x,-spare.y,-spare.z,-spare.w);const h=Math.acos(Math.min(1,spare.w)),z=Math.sin(h);if(z<1e-3)continue;const g=Math.sin(h*w)/z;spare.set(spare.x*g,spare.y*g,spare.z*g,Math.cos(h*w));o.q[b].copy(m).multiply(spare);
    }
    return o;
  }
  // The middle of a bone's swing over a whole stride.
  middle(row,b){
    const {from,length}=this.run,o=[0,0,0,0];let first;for(let i=0;i<length;i++){const q=this.sample(from+row*length+i,false,this.other??={}).q[b];first??=q.clone();const k=q.dot(first)<0?-1:1;o[0]+=q.x*k;o[1]+=q.y*k;o[2]+=q.z*k;o[3]+=q.w*k}
    const m=new Q(...o).normalize();this.middles.set(row*99+b,m);return m;
  }
  // The first `walks` speeds are walked, the others run; nobody stays between the two.
  level(v,jogs){const s=this.run.speeds,w=this.run.walks,l=jogs?s.length-2:w-2;let i=jogs?w:0;while(i<l&&v>s[i+1])i++;return i+clamp((v-s[i])/(s[i+1]-s[i]),0,1)}
  row(run){const {speeds,from,length}=this.run;return from+(run.who*speeds.length+Math.round(run.level))*length+Math.floor((((run.phase%1)+1)%1)*length)}
  // Feet, their speed and hands one step after a moment, or on the row of a stride.
  stance(now,step){const c=this.list[this.clipOf[Math.floor(now.frame)]],f=now.run?now.frame:Math.min(now.frame+step*now.rate,c.from+c.length-1);return [...this.feet(f,now.mirror,c),...this.hands(f,now.mirror)]}
  // Strings captured moments along a path sampled every D seconds: `path[i]` has x, z, heading and
  // perhaps `low`, the height of the hips wanted. `acts` are moves that must happen: {at (index), end, frame, rate, mirror}.
  follow(path,D,acts=[],who=0){
    const track=[],n=path.length,want=new Float32Array(SIZE),step=D*this.fps;let now=null,since=9;
    for(let i=0;i<n;i++){
      const act=acts.find(a=>i>=a.at&&i<a.end);
      if(act){if(now?.act!==act){now={act,seg:track.length?track.at(-1).seg+1:0,rate:act.rate,mirror:act.mirror,frame:act.frame+(i-act.at)*step*act.rate};since=0}else now.frame+=step*act.rate;const c=this.list[this.clipOf[Math.max(0,Math.round(act.frame))]];now.frame=clamp(now.frame,c.from,c.from+c.length-1);track.push({seg:now.seg,frame:now.frame,mirror:now.mirror,act});since+=D;continue}
      const p=path[i],s=Math.sin(p.heading),k=Math.cos(p.heading),q=j=>path[Math.min(n-1,j)],local=m=>{const t=m/step+i,a=q(Math.floor(t)),b=q(Math.floor(t)+1),u=t%1,x=a.x+(b.x-a.x)*u-p.x,z=a.z+(b.z-a.z)*u-p.z;return [x*k-z*s,x*s+z*k,wrap(a.heading-p.heading)]};
      // Staying where he is: standing, played through, from the moment nearest to how he stands now.
      const later=local(now?.idle?14:27),rests=!p.style&&!p.low&&Math.hypot(later[0],later[1])<(now?.idle?.3:.22)&&Math.abs(later[2])<(now?.idle?.6:.4);
      if(rests){
        const z=now?.idle&&now.idle.from+now.idle.length-2;
        if(!now?.idle||now.frame+step*now.rate>=z){
          const c=this.idle[(who+(now?.idle?1+this.idle.indexOf(now.idle):0))%this.idle.length],had=now?this.stance(now,step):null;let best=Infinity,at=c.from,flip=false;
          if(had)for(let f=c.from;f<c.from+c.length*.6;f+=3)for(const m of [false,true]){const is=[...this.feet(f,m,c),...this.hands(f,m)];let d=0;for(let j=0;j<18;j++){const v=(is[j]-had[j])*WEIGHT[12+j];d+=v*v}if(d<best){best=d;at=f;flip=m}}
          now={seg:track.length?track.at(-1).seg+1:0,frame:at,mirror:flip,rate:.85+.05*(who%5),idle:c};since=0;
        }else now.frame+=step*now.rate;
        track.push({seg:now.seg,frame:now.frame,mirror:now.mirror});since+=D;continue;
      }
      // Forwards: the stride, walked or run, taken up where the legs are now.
      const w=local(5),z=w[1]*this.fps/5,bend=Math.abs(local(10)[2]),slow=z<2.2,runs=!p.style&&!p.low&&z>(now?.run?.3:.45)&&Math.abs(w[0])<w[1]*(now?.run?.6:.42)&&bend<(slow?1.1:now?.run?.9:.7);
      if(runs){
        const pace=Math.hypot(w[0],w[1])*this.fps/5;
        if(now?.run){const r=now.run,l=Math.floor(r.level),e=Math.min(l+1,this.run.rates.length-1);r.phase+=D*(this.run.rates[l]+(this.run.rates[e]-this.run.rates[l])*(r.level-l));r.jogs=pace>(r.jogs?1.95:2.3);r.level+=(this.level(pace,r.jogs)-r.level)*.2}
        else{
          const run={phase:0,jogs:pace>2.15,level:this.level(pace,pace>2.15),who:who%this.run.men,me:who};
          if(now){
            const had=this.stance(now,step);let best=Infinity,phase=0;
            for(let h=0;h<this.run.length;h++){run.phase=h/this.run.length;const g=this.row(run),is=[...this.feet(g,false,this.list[this.clipOf[g]]),...this.hands(g,false)];let d=0;for(let m=0;m<18;m++){const v=(is[m]-had[m])*WEIGHT[12+m];d+=v*v}if(d<best){best=d;phase=run.phase}}
            run.phase=phase;
          }
          now={seg:track.length?track.at(-1).seg+1:0,mirror:false,rate:1,run};since=0;
        }
        now.frame=this.row(now.run);track.push({seg:now.seg,frame:now.frame,mirror:false,run:{...now.run}});since+=D;continue;
      }
      let c=now&&this.list[this.clipOf[Math.floor(now.frame)]],left=now?c.from+c.length-1-now.frame:0;
      if(now){now.frame+=step*now.rate;left-=step*now.rate}
      const style=p.style??(p.low?'low':''),{pick,F}=this.pools[style],forced=!now||now.act||now.run||now.idle||left<1.2||now.style!==style;
      // Look for something better every tenth of a second.
      if(forced||since>=.55&&i%2===0){
        let o=0;for(const m of AHEAD){const g=local(m);want[o++]=g[0];want[o++]=g[1]}for(const m of [10,27]){const g=local(m);want[o++]=Math.sin(g[2]);want[o++]=Math.cos(g[2])}
        const feet=now?this.feet(Math.min(now.frame,c.from+c.length-1),now.mirror,c):[.1,.09,0,-.1,.09,0,0,0,0,0,0,0];for(const v of feet)want[o++]=v;for(const v of now?this.hands(Math.min(now.frame,c.from+c.length-1),now.mirror):[.3,.95,.1,-.3,.95,.1])want[o++]=v;want[o]=(p.low||.89);for(let j=0;j<SIZE;j++)want[j]*=WEIGHT[j];
        const slack=8;let best=Infinity,at=-1;
        for(let j=0,e=0;j<pick.length*2;j++,e+=SIZE){let d=0;for(let m=0;m<SIZE-1;m++){const v=F[e+m]-want[m];d+=v*v;if(d>best)break}if(d<best){const v=F[e+SIZE-1]-want[SIZE-1];d+=v*v*slack*4;if(d<best){best=d;at=j}}}
        let stay=Infinity;if(!forced){const v=this.describe(Math.floor(now.frame),now.mirror,c);stay=0;for(let m=0;m<SIZE;m++){const d=v[m]-want[m];if(m<8||m>=8&&m<12)stay+=d*d;else if(m===SIZE-1)stay+=d*d*slack*4}}
        const f=pick[at>>1],mirror=at%2===1,same=now&&!forced&&mirror===now.mirror&&Math.abs(f-now.frame)<4;
        if(!same&&(forced||best<stay*.62-.15)){now={seg:track.length?track.at(-1).seg+1:0,frame:f,mirror,rate:1,style};c=this.list[this.clipOf[f]];since=0}
      }
      // Keep pace with the ground: a captured stride a little quicker or slower.
      const g=this.gone(now.frame,8,c),l=local(8),a=Math.hypot(g[0],g[1]),b=Math.hypot(l[0],l[1]),rate=a>.25?clamp(b/a,.78,1.28):1;now.rate+=(rate-now.rate)*.35;
      now.frame=Math.min(now.frame,c.from+c.length-1);track.push({seg:now.seg,frame:now.frame,mirror:now.mirror});since+=D;
    }
    track.step=step;this.join(track);return track;
  }
  join(track){
    // Where each stretch begins, for the blends between them.
    track.forEach((t,i)=>{t.start=i&&track[i-1].seg===t.seg?track[i-1].start:i});
    // Blends: how far the body was, as it was seen, from where the new stretch has it. That fades away on top of
    // the new movement, so no joint ever jumps or changes its way round.
    track.forEach((n,i)=>{
      if(!i||n.start!==i)return;const was=this.at(track,i-.01,{}),y=n.run?this.stride(n.run,{}):this.sample(n.frame,n.mirror,{});
      n.off=was.q.map((q,j)=>q.clone().multiply(y.q[j].invert()));n.shift=was.hips.map((v,j)=>v-y.hips[j]);
    });
  }
  // The body at time index u of a track, blended out of the stretch before.
  at(track,u,out,length=6){
    u=clamp(u,0,track.length-1);const i=Math.floor(u),t=track[i],n=track[i+1],f=n&&n.seg===t.seg?t.frame+(n.frame-t.frame)*(u-i):t.frame+(u-i)*track.step*.9;
    if(t.run){const m=n?.run&&n.seg===t.seg?n.run:{phase:t.run.phase+.045*1.6,level:t.run.level},k=u-i;this.stride({who:t.run.who,me:t.run.me,phase:t.run.phase+(m.phase-t.run.phase)*k,level:t.run.level+(m.level-t.run.level)*k},out)}
    else this.sample(this.within(f,t),t.mirror,out);
    const age=u-t.start,L=t.act?.blend??length;
    if(t.start>0&&age<L){const k=1-ease(age/L),n=track[t.start];for(let j=0;j<3;j++)out.hips[j]+=n.shift[j]*k;out.q.forEach((q,j)=>q.premultiply(spare.identity().slerp(n.off[j],k)))}
    return out;
  }
  // Bodies made for this film (body.js) are kept behind the captured ones and forgotten before the next.
  add(name,rows){
    this.captured??={data:this.data,count:this.count,clips:this.list.length,clipOf:this.clipOf};
    const W=this.width,n=this.bones.length,first=this.count,whole=v=>Math.max(-32767,Math.min(32767,Math.round(v))),data=new Int16Array(this.data.length+rows.length*W);data.set(this.data);
    let turn=0;rows.forEach(({x,z,h,body,turns},i)=>{
      const o=(first+i)*W;if(i)turn+=((h-rows[i-1].h+Math.PI*5)%(Math.PI*2))-Math.PI;
      const row=[(x-rows[0].x)*1000,(z-rows[0].z)*1000,turn*2000,...body.hips.map(v=>v*4000),...body.feet.map(v=>v*4000)];for(const q of turns){const k=q.w<0?-32767:32767;row.push(q.x*k,q.y*k,q.z*k)}
      row.push(...body.hands.map(v=>v*4000),...body.stands);for(let j=0;j<W;j++)data[o+j]=whole(row[j]);
    });
    const clipOf=new Uint16Array(first+rows.length);clipOf.set(this.clipOf);clipOf.fill(this.list.length,first);
    this.list.push({name,from:first,length:rows.length,kind:9});this.data=data;this.count=first+rows.length;this.clipOf=clipOf;return first;
  }
  // Whether these moves can take the place of others: the same body, and every move the films call for.
  replaces(old){
    const names=o=>Object.keys(o??{}),all=(a,b)=>names(a).every(k=>Object.hasOwn(b??{},k)),inside=f=>Number.isFinite(f)&&f>=0&&f<this.count;
    return this.fps===old.fps&&this.width===old.width&&this.bones.join()===old.bones.join()&&this.data.length%this.width===0&&this.list.every(c=>c.from>=0&&c.length>1&&c.from+c.length<=this.count)
      &&all(old.moves,this.moves)&&all(old.apex,this.apex)&&Object.values(this.moves).every(([f,n])=>inside(f)&&inside(f+n-1))&&Object.values(this.apex).every(inside)&&this.kicks.length>=old.kicks.length&&this.kicks.every(k=>k.length===5&&inside(k[1]))
      &&this.dives.length>=old.dives.length&&this.dives.every(inside)&&this.flight.length===3&&this.run.rates.length===this.run.speeds.length&&inside(this.run.from+this.run.men*this.run.speeds.length*this.run.length-1);
  }
  forget(){const c=this.captured;if(c){this.data=c.data;this.count=c.count;this.clipOf=c.clipOf;this.list.length=c.clips}}
  within(f,t){const c=this.list[this.clipOf[Math.floor(t.frame)]];return clamp(f,c.from,c.from+c.length-1.001)}
}
const spare=new Q(),own=(a,b)=>{const v=Math.sin(a*12.9898+b*78.233)*43758.5453;return v-Math.floor(v)};

import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import '../Touchline/Resources/engine.js';
import '../Touchline/Resources/device.js';

const read=name=>JSON.parse(fs.readFileSync(new URL('../Touchline/Resources/'+name+'.json',import.meta.url)));
const model=read('model'),season=read('season'),ratings=read('player-ratings').players;
const D=model.decisionModel;
const {decisionModel,...without}=model;
function play(m,n,change=p=>p,watch){
  Engine.configure(m);
  const f={...season.fixtures[n],status:'scheduled',kickoff:140000};
  const clubs=[f.home,f.away].map(id=>season.clubs.find(c=>c.id===id));
  const players=clubs.map(c=>season.players.filter(p=>p.club===c.id).map(p=>change({...p,statsCovered:true,availability:'available',...(ratings[p.id]?{ratings:structuredClone(ratings[p.id])}:{})})));
  const s=Engine.make({f,clubs,players,now:99800,seed:71429+n*97,verified:true,controlled:-1});
  if(watch)for(let t=s.start+1;s.phase!=='final'&&t<s.start+4*3600;t++){Engine.advance(s,t);watch(s)}
  Engine.advance(s,s.start+4*3600);return s;
}
const slots=[0,7,14,21,28,35];

test('the decision model holds the learned coefficients and is frozen with the match',()=>{
  assert.equal(D.shot.coef.length,5);assert.equal(D.pass.coef.length,5);
  assert.ok(D.shot.coef[1]>0,'a better chance is shot more often');assert.ok(D.shot.coef[3]<0,'a close opponent puts him off');
  assert.ok(D.pass.coef[0]>0&&D.pass.coef[2]>0&&D.pass.coef[3]<0,'open receivers and open lanes are preferred');
  const s=play(model,0);
  assert.deepEqual(s.decisionModel,D);assert.equal(play(without,0).decisionModel,undefined);
});

test('a good dribbler runs at defenders more often, and the beaten defender is named',()=>{
  const winger=season.players.find(p=>p.en==='Diego Moreira');
  const fixtures=season.fixtures.map((f,i)=>[f,i]).filter(([f])=>f.home===winger.club||f.away===winger.club).slice(0,8).map(([,i])=>i);
  const count=value=>{
    let runs=0;
    for(const n of fixtures)for(const e of play(model,n,p=>{if(p.id===winger.id&&p.ratings)p.ratings.attrs.dribbling=value;return p}).events)if(e.kind==='carry'&&e.move==='takeOn'&&e.a===winger.id)runs++;
    return runs;
  };
  const strong=count(92),weak=count(45);
  assert.ok(strong>weak,`${strong} against ${weak}`);
  const events=slots.flatMap(n=>{const s=play(model,n);return s.events.filter(e=>e.kind==='carry').map(e=>[s,e])});
  const past=events.filter(([,e])=>e.b);
  assert.ok(past.length>=slots.length*3,`${past.length} beaten defenders`);
  for(const [s,e] of past){assert.equal(e.move,'takeOn');assert.ok(s.teams[1-e.side].squad[e.b])}
});

test('the man who wins a corner in the box is marked when the ball arrives',()=>{
  const gaps=[];let seen=null;
  for(const n of slots.slice(0,4))play(model,n,undefined,s=>{
    const m=s.motion,{x,y}=m.ballFrom,e=s.events.at(-1);
    if(seen===m||e?.kind!=='pass'||e.move!=='cross'||!m.receiverID||(x>1&&x<104)||(y>1&&y<67))return;
    seen=m;
    const man=m.to.find(p=>p.id===m.receiverID);
    gaps.push(Math.min(...m.to.filter(p=>p.side!==man.side).map(p=>Math.hypot(p.x-man.x,p.y-man.y))));
  });
  assert.ok(gaps.length>8,String(gaps.length));
  gaps.sort((a,b)=>a-b);
  assert.ok(gaps[Math.floor(gaps.length*.8)]<1.6,gaps.map(g=>g.toFixed(1)).join(' '));
});

import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import '../Touchline/Resources/engine.js';
import '../Touchline/Resources/device.js';

const read=name=>JSON.parse(fs.readFileSync(new URL('../Touchline/Resources/'+name+'.json',import.meta.url)));
const model=read('model'),season=read('season'),ratings=read('player-ratings').players;
const D=model.decisionModel;
const {decisionModel,...without}=model;
function play(m,n,change=p=>p){
  Engine.configure(m);
  const f={...season.fixtures[n],status:'scheduled',kickoff:140000};
  const clubs=[f.home,f.away].map(id=>season.clubs.find(c=>c.id===id));
  const players=clubs.map(c=>season.players.filter(p=>p.club===c.id).map(p=>change({...p,statsCovered:true,availability:'available',...(ratings[p.id]?{ratings:structuredClone(ratings[p.id])}:{})})));
  const s=Engine.make({f,clubs,players,now:99800,seed:71429+n*97,verified:true,controlled:-1});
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
  const winger=season.players.find(p=>p.en==='Jérémy Doku');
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

test('skills beat a man, belong to gifted players and never touch the result',()=>{
  const kinds=['stepover','roulette','elastico','rainbow'];
  const season0=slots.map(n=>play(model,n)),events=season0.flatMap(s=>s.events);
  const tricks=events.filter(e=>e.trick);
  assert.ok(tricks.length>=slots.length*2&&tricks.length<=slots.length*25,`${tricks.length} skills`);
  for(const e of tricks){assert.ok(kinds.includes(e.trick));assert.ok(e.kind==='carry'&&e.move==='takeOn'&&e.b)}
  assert.ok(tricks.filter(e=>e.trick==='rainbow').length<=tricks.length*.15,'the rainbow flick stays rare');
  // Skill counts against the mean of the own team, so every other man is gifted and the rest are not.
  const order=new Map(season.players.map((p,i)=>[p.id,i])),count=[[0,0],[0,0]];
  for(const swap of [0,1])for(const n of slots){
    const gifted=id=>(order.get(id)+swap)%2===0;
    const s=play(model,n,p=>{const v=gifted(p.id)?85:45;if(p.ratings?.attrs)Object.assign(p.ratings.attrs,{dribbling:v,technique:v,agility:v});return p});
    for(const e of s.events)if(e.kind==='carry'&&e.b){const c=count[gifted(e.a)?0:1];c[0]++;if(e.trick)c[1]++}
  }
  const [strong,weak]=count.map(([all,skills])=>skills/all);
  assert.ok(strong>weak*2,`${strong} against ${weak}`);
});

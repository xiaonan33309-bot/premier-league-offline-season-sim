import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import '../Touchline/Resources/feeds.js';
import '../Touchline/Resources/engine.js';
const read=name=>JSON.parse(fs.readFileSync(new URL('../Touchline/Resources/'+name+'.json',import.meta.url)));
const seed=read('season'),model=read('model');Engine.configure(model);
// Squads as the open squad file lists them, so these synthetic checks don't move when the club
// pages add a player (Feeds.wikiSquadRows).
const squad=id=>seed.players.filter(p=>p.club===id&&p.listedBy!=='wikipedia');
const page=(title,text,revid=1)=>({title,revisions:[{revid,timestamp:'2026-12-07T07:41:00Z',slots:{main:{content:text}}}]});
const arsenal=squad('ARS'),title='2026–27 Arsenal F.C. season';
const fw=arsenal.find(p=>p.role==='FW'),gk=arsenal.find(p=>p.role==='GK');
// Shaped like the English club season pages: an appearance table whose first numbers are the
// Premier League's ("starts+subs"), and the league matchboxes with goals and cards.
const tableText=`==Statistics==
===Appearances===
{| class="wikitable sortable"
|-
! No. !! Pos. !! Player !! [[2026–27 Premier League|Premier League]] !! FA Cup !! Total
${arsenal.map((p,i)=>`|-\n| ${p.number??''}\n| ${p.role==='UNK'?'MF':p.role}\n| style="text-align:left;" | {{flagg|cxxlo|ENG}} [[${p.en}]]\n| ${p===fw?'12+2':`${i%12}+1`} || 0 || 0`).join('\n')}
|}
===Goals===
==Competitions==
===Premier League===
{{Football box collapsible
| round = 1
| team1 = Arsenal
| score = 3–0
| team2 = [[Coventry City F.C.|Coventry City]]
| goals1 =
*[[${fw.en}]] {{goal|15||70}} {{yel|40}}
*[[${gk.en}]] {{yel|88}}
| goals2 =
*[[Caleb Yirenkyi]] {{goal|30|o.g.}}
}}
===FA Cup===
{{Football box collapsible
| round = 3
| team1 = Arsenal
| score = 5–0
| team2 = Chelsea
| goals1 =
*[[${fw.en}]] {{goal|1||2||3}}
}}`;
const efsText=`===Appearances and goals===
{{Efs start}}
${arsenal.map((p,i)=>`{{Efs player|no=${p.number}|pos=${p.role}|nat=ENG|name=[[${p.en}|${p.en}]]|${Math.max(0,i%14-2)}+2|0|0|0}}`).join('\n')}
{{Efs end}}`;
const tables={query:{pages:[page(title,tableText)]}};
const efs={query:{pages:[page(title,efsText)]}};

test('Wikipedia season tables become per-player statistics with estimated minutes',()=>{
  const leaders={assists:{rows:[{id:fw.id,count:4}]}};
  const result=Feeds.publicPlayerStats(seed.clubs,seed.players,tables,null,leaders,2026);
  assert.equal(result.matched,arsenal.length);
  const s=result.players[fw.id];
  assert.equal(s.source,'wikipedia');assert.equal(s.games,14);assert.equal(s.starts,12);
  // Two league goals (the own goal and the cup hat-trick are not his league goals) and one caution.
  assert.equal(s.goals,2);assert.equal(s.yellow,1);assert.equal(s.assists,4);
  assert.ok(s.minutesEstimated&&s.minutes===12*84+2*22);
  assert.equal(result.players[gk.id].goals,0);assert.equal(result.players[gk.id].yellow,1);
  assert.ok(Number.isFinite(s.involvement));
  assert.equal(result.revisions[title],1);
  // The {{Efs player}} appearance template works on its own.
  const only=Feeds.publicPlayerStats(seed.clubs,seed.players,efs,null,null,2026);
  assert.equal(only.matched,arsenal.length);assert.equal(only.players[arsenal[3].id].starts,1);assert.equal(only.players[arsenal[3].id].games,3);
  assert.throws(()=>Feeds.publicPlayerStats(seed.clubs,seed.players,{query:{pages:[]}},null,null,2026),/source/);
});

test('public statistics become marked estimates centred on the engine defaults',()=>{
  const average=Engine.publicEstimate({source:'wikipedia',minutes:900,goals:2,xG:2,npxG:2,shots:20,involvement:0,buildUp:0});
  assert.equal(average.rating,6.7);assert.equal(average.passEstimate,.8);assert.ok(Math.abs(average.finishEstimate-.1)<1e-9);
  assert.ok(Math.abs(Engine.publicEstimate({source:'wikipedia',minutes:900,goals:3.2,role:'FW'}).finishEstimate-.1)<1e-9);
  const sharp=Engine.publicEstimate({source:'wikipedia',minutes:2000,goals:14,xG:8,npxG:8,shots:60,involvement:2,buildUp:1});
  assert.ok(sharp.finishEstimate>.12&&sharp.rating>7);
  const p={...squad('ARS')[0],publicStats:{source:'wikipedia',minutes:2000,goals:14,xG:8,npxG:8,shots:60,involvement:2,buildUp:1}};
  const profile=Engine.playerProfile(p);
  assert.equal(profile.estimatedFrom,'wikipedia');assert.ok(profile.attributes.finishing>0&&profile.attributes.passing>0);
  assert.equal(profile.attributes.ballWinning,null);
  // Licensed statistics always take precedence over public estimates.
  assert.equal(Engine.ability({...p,statsCovered:true,stats:{minutes:900}}).finish,.1);
});

// The 18 lowest squad numbers are the regulars; the rest play little.
const regular=club=>new Set(squad(club).filter(p=>p.number).sort((a,b)=>a.number-b.number).slice(0,18).map(p=>p.id));
const withStats=(club,boost=1,first=regular(club))=>squad(club).map((p,i)=>({...p,number:p.number&&(first.has(p.id)?p.number:Math.max(26,p.number)),statsCovered:false,availability:'unknown',
  publicStats:{source:'wikipedia',minutes:p.number<=25?2200-30*i:300,npxG:{FW:6,MF:2,DF:.6,GK:0}[p.role]*boost*(p.number<=25?1:.05),xA:{FW:2,MF:2.5,DF:1,GK:0}[p.role]*(p.number<=25?1:.05),
    goals:3,xG:3,shots:20,involvement:0,buildUp:0}}));

test('the strongest eleven keeps the forecast and a weakened eleven lowers it',()=>{
  const players=withStats('ARS');
  const best=Engine.lineup(players,'4-3-3');
  assert.deepEqual(Engine.lineupEffect(players,best,'4-3-3'),{attack:1,conceding:1});
  // Replace the three most productive outfield starters with the least used squad players.
  const byValue=best.slice(1).sort((a,b)=>{const v=id=>{const s=players.find(p=>p.id===id).publicStats;return s.npxG+s.xA};return v(b)-v(a)});
  // Like-for-like rotation: each goes out for the least productive squad player of the same line.
  const output=p=>p.publicStats.npxG+p.publicStats.xA;
  const spare=players.filter(p=>!best.includes(p.id)&&p.role!=='GK').sort((a,b)=>output(a)-output(b)||a.publicStats.minutes-b.publicStats.minutes);
  const role=id=>players.find(p=>p.id===id).role;
  const rotated=best.map(id=>{if(!byValue.slice(0,3).includes(id))return id;const i=spare.findIndex(p=>p.role===role(id));return spare.splice(i,1)[0].id});
  const effect=Engine.lineupEffect(players,rotated,'4-3-3');
  assert.ok(effect.attack<1&&effect.attack>=.85,JSON.stringify(effect));
  assert.ok(effect.conceding>=1);
  assert.equal(Engine.lineupEffect(squad('ARS'),best,'4-3-3'),null);
});

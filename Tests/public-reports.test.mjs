import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import '../Touchline/Resources/feeds.js';

const season=JSON.parse(readFileSync(new URL('../Touchline/Resources/season.json',import.meta.url)));
const arsenal='2026–27 Arsenal F.C. season';
const demo=season.fixtures.find(f=>f.id==='26-ARS-COV');
function matchbox(home,away,goals1,goals2,round='1'){
  return `{{Football box collapsible
| round      = ${round}
| date       = 21 August 2026
| team1      = Arsenal
| score      = ${home}–${away}
| report     = https://www.premierleague.com/en/match/2645195
| team2      = [[Coventry City F.C.|Coventry City]]
| goals1     = 
${goals1}
| goals2     = 
${goals2}
| stadium    = [[Emirates Stadium]]
}}`;
}
function parse(fixture,section,title=arsenal){
  const page={title,revisions:[{revid:1,slots:{main:{content:section}}}]};
  return Feeds.publicMatchReports(season.clubs,[fixture],season.players,{query:{pages:[page]}})[fixture.id];
}
test('Arsenal vs Coventry has Havertz in the 15th minute offline and goal totals reconcile for every published report',()=>{
  const reports=season.publicReports;
  assert.ok(Object.keys(reports).length>=130);
  const sample=reports[demo.id];
  assert.deepEqual(sample.events.map(e=>[e.player,e.playerID,e.club,e.minute,e.kind]),[
    ['Kai Havertz','Q27310755','ARS',15,'goal'],['Bukayo Saka','Q59306386','ARS',23,'goal'],['Martin Ødegaard','Q16902219','ARS',49,'goal']]);
  assert.ok(sample.officialURL?.startsWith('https://www.premierleague.com/'));
  for(const [id,report] of Object.entries(reports)){
    const f=season.fixtures.find(f=>f.id===id);
    assert.equal(f.status,'final');
    assert.deepEqual(report.score,f.score);
    assert.deepEqual([f.home,f.away].map(club=>report.events.filter(e=>e.club===club).length),f.score);
    assert.ok(Feeds.seasonArticle(report.article)&&Number.isSafeInteger(report.revision));
  }
});
test('matchboxes separate own goals from scorer credit and retain multiple minute markers and stoppage time',()=>{
  const box=matchbox(2,1,'*[[Kai Havertz|Havertz]] {{goal|8||90+4|pen.}}\n*[[Caleb Yirenkyi|Yirenkyi]] {{yel|27}}',
    '*[[Bukayo Saka|Saka]] {{goal|60|o.g.}}','[[Arsenal F.C.–Coventry City F.C. rivalry|1]]');
  const r=parse({...demo,score:[2,1]},'===Premier League===\n====Matches====\n'+box);
  assert.deepEqual(r.events.map(e=>[e.club,e.playerID,e.minute,e.added,e.kind]),[
    ['ARS','Q27310755',8,null,'goal'],['COV','Q59306386',60,null,'ownGoal'],['ARS','Q27310755',90,4,'penalty']]);
});
test('goal reports reject other competitions, missing scorer evidence, score corrections and untrusted report links',()=>{
  const box=matchbox(1,0,'*[[Kai Havertz|Havertz]] {{goal|15}}','');
  const one={...demo,score:[1,0]};
  assert.equal(parse(one,'===EFL Cup===\n'+box),undefined);
  assert.equal(parse(one,'===Premier League===\n====Matches====\n===FA Cup===\n'+box),undefined);
  assert.equal(parse(one,'===Premier League===\n'+box,'2026–27 Liverpool F.C. season'),undefined);
  assert.equal(parse({...demo,score:[1,1]},'===Premier League===\n'+box),undefined);
  assert.equal(parse({...one,status:'scheduled'},'===Premier League===\n'+box),undefined);
  assert.equal(parse(one,'===Premier League===\n'+matchbox(1,0,'','')),undefined);
  assert.equal(parse(one,'===Premier League===\n'+matchbox(1,0,'*[[Kai Havertz|Havertz]] {{goal|15}}','','2')),undefined);
  assert.equal(parse(one,'===Premier League===\n'+box.replace('www.premierleague.com/','www.premierleague.com.example.net/')).officialURL,null);
  assert.deepEqual(parse({...demo,score:[0,0]},'===Premier League===\n'+matchbox(0,0,'','')).events,[]);
});

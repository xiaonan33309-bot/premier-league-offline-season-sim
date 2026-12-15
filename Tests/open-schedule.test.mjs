import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import '../Touchline/Resources/feeds.js';

const season=JSON.parse(readFileSync(new URL('../Touchline/Resources/season.json',import.meta.url)));
const fixture={...season.fixtures.find(f=>f.id==='26-LIV-TOT'),status:'scheduled',kickoff:null,kickoffSource:null,score:null};
const now=Date.parse('2026-12-18T22:00Z')/1000;
const saturday=Date.parse('2026-12-19T17:30Z')/1000;
const scores=(date,time,extra={})=>({name:'English Premier League 2026/27',matches:[
  {team1:'Liverpool FC',team2:'Tottenham Hotspur FC',date,time,...extra}
]});
const grid=(value,update='20 December 2026')=>({query:{pages:[{title:'2026–27 Premier League',revisions:[{revid:1,slots:{main:{content:
  season.clubs.map(c=>'|name_'+c.id+'=[['+c.official+'|'+c.en+']]').join('\n')+'\n|update='+update+'\n'+
  season.fixtures.slice(0,10).map(f=>'|match_'+f.home+'_'+f.away+'=').join('\n')+'\n|match_LIV_TOT='+value}}}]}]}});

test('Liverpool–Tottenham takes the exact UK kickoff, and a later date-only record withdraws it',()=>{
  const result=Feeds.openFixture(season.clubs,fixture,scores('2026-12-19','17:30'),null,now);
  assert.equal(result.status,'scheduled');
  assert.equal(result.kickoff,saturday);
  assert.equal(result.kickoffSource,'openfootball');
  const withdrawn=Feeds.openFixture(season.clubs,result,scores('2026-12-20'),null,now);
  assert.equal(withdrawn.status,'unconfirmed');
  assert.equal(withdrawn.kickoff,null);
  assert.equal(Feeds.publicFixtures(season.clubs,[result],scores('2026-12-19','17:30'),now)[0].kickoff,saturday);
});

test('different exact times and explicit postponements stop eligibility',()=>{
  const confirmed=Feeds.openFixture(season.clubs,fixture,scores('2026-12-19','17:30'),null,now);
  for(const updated of [
    Feeds.openFixture(season.clubs,confirmed,scores('2026-12-19','TBA'),null,now),
    Feeds.openFixture(season.clubs,fixture,scores('2026-12-19','17:30',{status:'postponed'}),null,now)
  ]){
    assert.notEqual(updated.status,'scheduled');
    assert.equal(updated.kickoff,null);
  }
});

test('the results grid attests a final score only once it is due and keeps the scheduled day',()=>{
  const confirmed=Feeds.openFixture(season.clubs,fixture,scores('2026-12-19','17:30'),null,now);
  const after=Date.parse('2026-12-20T12:00Z')/1000;
  const [final]=Feeds.openSchedule(season.clubs,[confirmed],null,grid('[[North West London derby|2–1]]'),after);
  assert.equal(final.status,'final');assert.deepEqual(final.score,[2,1]);assert.equal(final.kickoff,saturday);assert.equal(final.day,'2026-12-19');
  // A fixture placeholder ("a") or an empty cell attests nothing.
  assert.deepEqual(Feeds.openSchedule(season.clubs,[confirmed],null,grid('[[North West London derby|a]]'),after),[confirmed]);
  // A score typed before the grid's update date can't be after "now".
  assert.deepEqual(Feeds.openSchedule(season.clubs,[confirmed],null,grid('2–1','17 December 2026'),Date.parse('2026-12-16T12:00Z')/1000),[confirmed]);
});

test('a date-only record cannot start an unconfirmed fixture; a different season or broken date cannot attest it',()=>{
  const unknown={...fixture,status:'unconfirmed',kickoff:null};
  const invalid=scores('2026-11-31','12:00');
  assert.equal(Feeds.openFixture(season.clubs,unknown,scores('2026-12-20'),null,now),null);
  assert.equal(Feeds.openFixture(season.clubs,unknown,invalid,null,now),null);
  assert.equal(Feeds.openFixture(season.clubs,unknown,{...scores('2026-12-19','17:30'),name:'English Premier League 2025/26'},null,now),null);
});

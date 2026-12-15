import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync} from 'node:fs';
import '../Touchline/Resources/feeds.js';

const season=JSON.parse(readFileSync(new URL('../Touchline/Resources/season.json',import.meta.url)));
const fixture=season.fixtures.find(f=>f.home==='ARS' && f.away==='COV');
const box=(home,away) => '{{Football box collapsible\n| round      = 1\n| date       = 21 August 2026\n| team1      = Arsenal\n'+
  '| score      = 3–0\n| team2      = [[Coventry City F.C.|Coventry City]] \n| goals1     = \n'+home+'\n| goals2     = \n'+away+'\n| stadium    = [[Emirates Stadium]]\n}}\n';
const pages=text=>({query:{pages:[{title:'2026–27 Arsenal F.C. season',revisions:[{revid:1391288841,
  timestamp:'2026-08-22T09:15:00Z',slots:{main:{content:text}}}]}]}});
const read=(text,fixtures=[fixture])=>Feeds.publicBookings(season.clubs,season.players,fixtures,pages(text));
const arsenal='*[[Kai Havertz|Havertz]] {{goal|15}}\n*[[Gabriel Magalhães|Gabriel]] {{yel|34}}\n*[[Declan Rice|Rice]] {{yel|90+3}}';
const coventry='*[[Caleb Yirenkyi|Yirenkyi]] {{yel|27}}\n*[[Someone Unlisted]] {{yel|61}}';

test('Arsenal–Coventry keeps the timed cautions and registered player IDs in chronological order',()=>{
  const report=read('===Premier League===\n====Matches====\n'+box(arsenal,coventry))[fixture.id];
  assert.deepEqual(report.events.map(e=>[e.club,e.playerID,e.type,e.minute,e.added]),[
    ['COV','Q130337999','yellow',27,0],['ARS','Q25175970','yellow',34,0],['COV',null,'yellow',61,0],['ARS','Q30007142','yellow',90,3]]);
  assert.equal(report.revision,1391288841);
  assert.equal(report.updated,'2026-08-22');
  assert.equal(Feeds.bookingPages().length,20);
  assert.ok(Feeds.bookingPages().includes('2026–27 Arsenal F.C. season'));
});

test('an absent league section, empty record, other competition or mismatched score does not assert a card total',()=>{
  assert.deepEqual(read('===EFL Cup===\n'+box(arsenal,coventry)),{});
  assert.deepEqual(read('===Premier League===\n'+box('','')+'===FA Cup===\n'+box(arsenal,coventry)),{});
  assert.deepEqual(read('===Premier League===\n'+box(arsenal,coventry),[{...fixture,score:[3,1]}]),{});
  assert.deepEqual(read('===Premier League===\n'+box(arsenal,coventry),[{...fixture,status:'scheduled'}]),{});
});

test('read separate minutes for a second caution or a direct red after a previous caution',()=>{
  const cards=box('*[[Gabriel Magalhães]] {{sentoff|2|65|90+2}}','*[[Caleb Yirenkyi]] {{sentoff|1|10|89}}');
  const types=read('===Premier League===\n'+cards)[fixture.id].events.map(e=>[e.type,e.minute,e.added]);
  assert.deepEqual(types,[['yellow',10,0],['yellow',65,0],['red',89,0],['secondYellow',90,2]]);
});

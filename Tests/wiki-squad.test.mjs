import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import '../Touchline/Resources/feeds.js';
const seed=JSON.parse(fs.readFileSync(new URL('../Touchline/Resources/season.json',import.meta.url)));
const open=seed.players.filter(p=>p.listedBy!=='wikipedia');
const page=(title,text,revid=7)=>({title,revisions:[{revid,slots:{main:{content:text}}}]});
const arsenal=open.filter(p=>p.club==='ARS'),title=arsenal[0].source;
const listed=arsenal.slice(0,3).map(p=>`|-\n| ${p.number} || ${p.role} || {{flagicon|ENG}} [[${p.en}]] || 5+1 || 0`).join('\n');
// Shaped like the en.wikipedia club season pages (2026–27 Arsenal, Coventry City, Newcastle United).
const text=`==First team==
===First team squad===
{| class="wikitable"
|-
! No. !! Player !! Nat. !! Position(s)
|-
| 41
| [[New Defender (footballer)|New Defender]]
| {{Flagicon|SCO}}{{Efn|Born in [[Milton Keynes]], England.}}
| [[Defender (association football)#Centre-back|CB]]
|-
| 52 || [[Academy Forward]] || [[Forward (association football)#Winger|RW]] || {{flagicon|ENG}} || [[Hale End]]
|-
| 8 || ''[[Sold Midfielder]]''<sup>†</sup> || [[Midfielder|CM]] || {{flagicon|ENG}}
|-
| 30 || [[Loaned Out]] || [[Forward (association football)|FW]] || {{flagicon|ENG}}
|}
==Contracts and transfers==
===Loans out===
{| class="wikitable"
|-
| 1 Sep 2026 || 30 || FW || [[Loaned Out]] || [[Werder Bremen]]
|}
==Statistics==
===Appearances===
{| class="wikitable"
|-
! No. !! Pos. !! Player !! [[2026–27 Premier League|Premier League]] !! FA Cup
${listed}
|-
| 41 || DF || {{flagicon|SCO}} [[New Defender (footballer)|New Defender]] || 14 || 0
|-
| || GK || {{flagicon|ENG}} [[Alt Keeper]] || 2 || 0
|-
| 22 || [[Captain (association football)|C]] || [[Captain (association football)|Captain]] || 1 || 0
|}`;
const pages={query:{pages:[page(title,text)]}};

test('club season pages fill the registered players the open squad file misses',()=>{
  const rows=Feeds.wikiSquadRows(seed.clubs,open,pages);
  const by=new Map(rows.map(r=>[r.name,r]));
  assert.deepEqual([...by.keys()].sort(),['Academy Forward','Alt Keeper','New Defender']);
  const added=by.get('New Defender');
  assert.equal(added.number,41);assert.equal(added.role,'DF');assert.equal(added.apps,null);assert.equal(added.title,'New Defender (footballer)');
  assert.equal(added.source,title);assert.equal(added.revision,'7');
  assert.equal(by.get('Academy Forward').role,'FW');assert.equal(by.get('Academy Forward').number,52);
  // Appearance table only: no squad number.
  assert.equal(by.get('Alt Keeper').number,null);assert.equal(by.get('Alt Keeper').role,'GK');
});

test('added players carry their Wikidata item, skip listed items and refresh on every sync',()=>{
  const rows=Feeds.wikiSquadRows(seed.clubs,open,pages);
  const items={'New Defender (footballer)':'Q19938984','Academy Forward':arsenal[1].qid||'Q1','Alt Keeper':'Q777'};
  const people=Feeds.wikiSquadPlayers(seed.clubs,open,rows,items);
  const added=people.filter(p=>p.listedBy==='wikipedia');
  const defender=added.find(p=>p.en==='New Defender');
  assert.equal(defender.id,'Q19938984');assert.equal(defender.club,'ARS');assert.equal(defender.role,'DF');
  // The item of a player the open file lists (another spelling) is not added twice.
  if(arsenal[1].qid)assert.ok(!added.some(p=>p.en==='Academy Forward'));
  assert.equal(people.length-open.length,added.length);
  // Without the item lookup the earlier additions stay as they were.
  assert.equal(Feeds.wikiSquadPlayers(seed.clubs,people,rows,null),people);
  // A later page without him drops him; his earlier fields are kept while listed.
  const again=Feeds.wikiSquadPlayers(seed.clubs,people.map(p=>p.id==='Q19938984'?{...p,zh:'新后卫'}:p),rows,items);
  assert.equal(again.find(p=>p.id==='Q19938984').zh,'新后卫');
  const later=Feeds.wikiSquadPlayers(seed.clubs,people,rows.filter(r=>r.name!=='New Defender'),items);
  assert.ok(!later.some(p=>p.id==='Q19938984'));
});

test('the bundled roster holds the registered players the open squad file dropped',()=>{
  const names=seed.players.filter(p=>p.listedBy==='wikipedia').map(p=>p.club+' '+p.en);
  for(const n of ['ARS Piero Hincapié','CHE Robert Sánchez'])assert.ok(names.includes(n),n);
  // Places, clubs and roles linked in the tables are never read as players.
  assert.ok(!seed.players.some(p=>/F\.C\.$|^Captain$|Keynes/.test(p.en)));
  const ids=seed.players.map(p=>p.id);assert.equal(new Set(ids).size,ids.length);
});

test('a kickoff from the downloaded open squad file still names the players the club pages added',()=>{
  // The open file the app downloads has no wikipedia rows; the league keeps them.
  const chelsea=Feeds.matchSquad('CHE',open,seed.players);
  const sanchez=chelsea.find(p=>p.en==='Robert Sánchez');
  assert.ok(sanchez);assert.equal(sanchez.listedBy,'wikipedia');
  assert.equal(sanchez.availability,'unknown');assert.equal(sanchez.statsCovered,false);
  assert.equal(chelsea.length,seed.players.filter(p=>p.club==='CHE').length);
  // Once the open file lists him (same item), he is not named twice.
  const later=[...open,{...seed.players.find(p=>p.id===sanchez.id),id:'CHE-robertsanchez',listedBy:undefined}];
  assert.equal(Feeds.matchSquad('CHE',later,seed.players).filter(p=>p.qid===sanchez.qid).length,1);
  // A move the open file already shows takes him out of Chelsea's squad.
  const moved=[...open,{...seed.players.find(p=>p.id===sanchez.id),club:'ARS',listedBy:undefined}];
  assert.ok(!Feeds.matchSquad('CHE',moved,seed.players).some(p=>p.qid===sanchez.qid));
  assert.equal(Feeds.matchSquad('ARS',moved,seed.players).filter(p=>p.qid===sanchez.qid).length,1);
  // Another club's additions stay with that club; players without an item are kept too.
  assert.ok(!chelsea.some(p=>p.en==='Piero Hincapié'));
  assert.ok(Feeds.matchSquad('ARS',open,seed.players).some(p=>p.en==='Piero Hincapié'));
  assert.ok(Feeds.matchSquad('COV',open,seed.players).some(p=>p.en==='Isaac Moore'));
});

import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import '../Touchline/Resources/feeds.js';

const season=JSON.parse(readFileSync(new URL('../Touchline/Resources/season.json',import.meta.url)));
const title='2026–27 Premier League';
const doc=(name,content)=>({query:{pages:[{title:name,revisions:[{revid:1,slots:{main:{content}}}]}]}});
const row=(cells)=>'|-\n'+cells.join('\n');
const table=(heading,rows)=>'==Season statistics==\n{{updated|14 December 2026}}\n==='+heading+'===\n{| class="wikitable"\n|-\n! Rank\n! Player\n! Club\n! Goals<ref>x</ref>\n'+rows.join('\n')+'\n|}\n\n==Awards==\n';
test('published goals are usable offline with registered identities and a dated edition',()=>{
  assert.ok(season.leaderboards.goals);
  for(const board of Object.values(season.leaderboards)){
    assert.ok(board.rows.length>=8);
    assert.ok(board.revision>0);
    assert.match(board.through,/^202[67]-\d\d-\d\d$/);
    assert.equal(new Set(board.rows.map(r=>r.id)).size,board.rows.length);
    assert.ok(board.rows.every(r=>season.players.some(p=>p.id===r.id)&&r.count>0));
  }
});
test('the leader parser expands shared counts and rejects broken ties or a different edition',()=>{
  const text=table('Top scorers',[
    row(['| 1','| align="left" | {{#invoke:flag|icon|NOR}} [[Erling Haaland]]','| align="left" | Manchester City','| 13']),
    row(['| rowspan="2" | 2','| align="left" | {{#invoke:flag|icon|SEN}} [[Nicolas Jackson]]','| align="left" | Aston Villa ','| rowspan="2" | 9']),
    row(['| align="left" | {{#invoke:flag|icon|BRA}} [[Evanilson (footballer, born 1999)|Evanilson]]','| align="left" | [[AFC Bournemouth|Bournemouth]]'])]);
  const parse=(stat,name,raw)=>Feeds.publicLeaders(stat,season.clubs,season.players,doc(name,raw));
  const ranked=parse('goals',title,text);
  assert.equal(ranked.through,'2026-12-14');
  assert.deepEqual(ranked.rows.map(r=>[r.id,r.count]),[['Q28967995',13],['Q100144350',9],['Q69975567',9]]);
  assert.throws(()=>parse('goals',title,text.replace('rowspan="2" | 9','rowspan="3" | 9')));
  assert.throws(()=>parse('goals',title,text.replace('14 December','31 November')));
  assert.throws(()=>parse('goals','2025–26 Premier League',text));
  // Assists are read from "Top assists" once the article has it.
  assert.throws(()=>parse('assists',title,text),/source/);
  assert.deepEqual(parse('assists',title,text.replace('===Top scorers===','===Top assists===')).rows.length,3);
});
test('the goal parser ignores commented-out rows',()=>{
  const live=row(['| 1','| [[Marcus Tavernier]]','| Bournemouth','| 6']);
  const board=Feeds.publicLeaders('goals',season.clubs,season.players,doc(title,table('Top scorers',[live,'<!--',row(['| 2','| [[Declan Rice]]','| Arsenal','| 5']),'-->'])));
  assert.deepEqual(board.rows.map(r=>[r.id,r.count]),[['Q37996874',6]]);
});
test('assists combine the season article, ESPN and the club season articles, newest source first',()=>{
  const espn=JSON.parse(readFileSync(new URL('./fixtures/espn-eng1-statistics-2026-12-16.json',import.meta.url)));
  const fromESPN=Feeds.espnLeaders('assists',season.clubs,season.players,espn);
  assert.equal(fromESPN.through,'2026-12-16');
  assert.deepEqual(fromESPN.missing,[]);
  assert.deepEqual([fromESPN.rows[0].en,fromESPN.rows[0].count],['Declan Rice',6]);
  assert.equal(fromESPN.rows.length,50);
  assert.throws(()=>Feeds.espnLeaders('assists',season.clubs,season.players,{...espn,season:{displayName:'2025-26 English Premier League'}}),/source/);
  // A club season article in Brighton's layout: rank header cells, a nationality column, position links.
  const club=season.players.find(p=>p.club==='BHA'&&/season$/.test(p.source)).source;
  const article=['===Assists===','{{Updated|match played 13 December 2026}}','{| class="wikitable sortable"','|-',
    '!width=15|{{Tooltip| Rank | Ranking }}','!width=15|{{Tooltip| No. | Squad number }}','!width=15|{{Tooltip| Pos. | Position }}',
    '!width=15|{{Tooltip| Nat. | Nationality }}','!width=150|Player','!width=80|[[2026–27 Premier League|Premier League]]','!width=80|[[2026–27 FA Cup|FA Cup]]','!width=80|Total',
    '|-','!rowspan=2|1','| 13 || [[Midfielder#Central midfielder|CM]] || {{flagicon|GER}} || [[Pascal Groß]] || 4 || 0 || \'\'\'4\'\'\'',
    '|-','| 25 || [[Midfielder#Central midfielder|CM]] || {{flagicon|PAR}} || [[Diego Gómez (Paraguayan footballer)|Diego Gómez]] || 3 || 1 || \'\'\'4\'\'\'',
    '|-','!colspan=5|Totals!!7!!1!!8','|}','','===Clean sheets==='].join('\n');
  const pages={query:{pages:[{title:club,revisions:[{revid:7,slots:{main:{content:article}}}]}]}};
  const [fromClub]=Feeds.clubSeasonAssists(season.clubs,season.players,pages);
  assert.equal(fromClub.through,'2026-12-13');
  assert.deepEqual(fromClub.rows.map(r=>[r.en,r.count]),[['Pascal Groß',4],['Diego Gómez',3]]);
  const merged=Feeds.mergeLeaders([fromClub,fromESPN]);
  assert.equal(merged.through,'2026-12-16');
  assert.equal(merged.revision,7);
  const gomez=merged.rows.find(r=>r.en==='Diego Gómez');
  // ESPN is newer, so its count stands; the club page's older figure stays for cross-checking.
  assert.equal(gomez.count,4);
  assert.deepEqual(gomez.sources,{espn:4,club:3});
  assert.equal(new Set(merged.rows.map(r=>r.id)).size,merged.rows.length);
  assert.deepEqual(merged.rows.map(r=>r.count),[...merged.rows.map(r=>r.count)].sort((a,b)=>b-a));
  assert.throws(()=>Feeds.mergeLeaders([]),/source/);
});

test('neighbouring scorers of one club may share its cell, on its own count or together with the count',()=>{
  const text=table('Top scorers',[
    row(['| 1','| align="left" | [[Nicolas Jackson]]','| align="left" rowspan="2" | Aston Villa','| 9']),
    row(['| rowspan="2" | 2','| align="left" | [[Morgan Rogers]]','| rowspan="2" | 8']),
    row(['| align="left" | [[Kai Havertz]]','| align="left" | Arsenal'])]);
  const board=Feeds.publicLeaders('goals',season.clubs,season.players,doc(title,text));
  assert.deepEqual(board.rows.map(r=>r.count),[9,8,8]);
  assert.match(board.rows[1].id,/^(Q\d+|wiki-AVL-.*)$/);
  assert.equal(board.rows[2].en,'Kai Havertz');
  assert.throws(()=>Feeds.publicLeaders('goals',season.clubs,season.players,doc(title,text.replace('rowspan="2" | Aston','rowspan="4" | Aston'))));
});

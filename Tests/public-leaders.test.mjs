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

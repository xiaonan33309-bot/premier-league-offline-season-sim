import test from 'node:test';
import assert from 'node:assert/strict';
import {readers,match,combine,usableSource} from '../Tools/build-availability.mjs';

// Shapes of the two public lists (trimmed): SoccerNews rows carry the club name; on
// Sportsgambler the club heading precedes its rows.
const soccernews='<table><tr data-player="jurriën timber" data-club="ARSENAL" data-club-name="Arsenal" data-position="DF" data-status="OUT" data-search="x"><td>Jurriën Timber</td><td><time datetime="2026-11-28">28 Nov</time><time datetime="2027-01-10">10 Jan</time></td></tr>'+
  '<tr data-player="william saliba" data-club="ARSENAL" data-club-name="Arsenal" data-position="DF" data-status="SUSPENDED" data-search="x"><td>William Saliba</td></tr></table>';
const sportsgambler='<h3>Crystal Palace</h3><div class="inj-row"><div class="inj-container"><span class="inj-type injury-questionmark"></span> <span class="inj-player">Quinten Timber</span> <span class="inj-return h-sm">2026-12-18</span></div></div>'+
  '<h3>Arsenal</h3><div class="inj-row"><div class="inj-container"><span class="inj-type injury-knee"></span> <span class="inj-player">Timber J.</span> <span class="inj-return h-sm">2027-01-04</span></div></div>';

test('injury lists are read and matched to the squads', ()=>{
  const lists={soccernews:readers.soccernews.read(soccernews),sportsgambler:readers.sportsgambler.read(sportsgambler)};
  assert.deepEqual(lists.soccernews.map(r=>[r.club,r.status,r.until]),[['ARS','out','2027-01-10'],['ARS','suspended',null]]);
  assert.deepEqual(lists.sportsgambler.map(r=>[r.club,r.status,r.until]),[['CRY','doubtful','2026-12-18'],['ARS','out','2027-01-04']]);
  const players=combine(lists,'2026-12-13');
  const j=match('Jurriën Timber','ARS'),q=match('Quinten Timber','CRY'),s=match('William Saliba','ARS');
  assert.ok(j&&q&&s&&j.id!==q.id);
  assert.equal(players[j.id].status,'out');
  assert.equal(players[j.id].until,'2027-01-10');
  assert.deepEqual(players[j.id].sources,['soccernews','sportsgambler']);
  assert.equal(players[q.id].status,'doubtful');
  assert.equal(players[s.id].status,'suspended');
});
test('ambiguous names are left out rather than guessed', ()=>{
  assert.equal(match('Timber'),null);
  assert.equal(match('Wilson'),null);
  assert.equal(match('Timber','CRY')?.club,'CRY');
  assert.equal(match('Callum Wilson')?.club,'BRE');
});

test('a source is combined only while its page still parses into matched squad players', () => {
  assert.equal(usableSource({rows:40,matched:36}),true);
  assert.equal(usableSource({rows:9,matched:9}),false);
  assert.equal(usableSource({rows:40,matched:20}),false);
  assert.equal(usableSource({skipped:403}),false);
  assert.equal(usableSource(undefined),false);
});

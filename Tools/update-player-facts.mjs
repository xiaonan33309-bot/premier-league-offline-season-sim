// Refresh the bundled CC0 Wikidata facts for every registered player, by exact item (no
// name matching): playing positions (player-positions.json), date of birth
// (player-birthdates.json), and height, stronger foot, birthplace and countries with their
// labels (player-biographies.json). Replaces Tools/update-player-positions.ps1 and
// Tools/update-player-biographies.ps1, so it runs wherever Node does.
//   node Tools/update-player-facts.mjs   (needs query.wikidata.org)
import fs from 'node:fs';
import {getJSON,wikidataEntities} from './wiki.mjs';

const resources=new URL('../Touchline/Resources/',import.meta.url);
const read=f=>JSON.parse(fs.readFileSync(new URL(f,resources)));
const write=(f,value)=>fs.writeFileSync(new URL(f,resources),JSON.stringify(value));
const season=read('season.json');
const players=[...new Set(season.players.map(p=>p.qid).filter(q=>/^Q[1-9]\d*$/.test(q||'')))].sort();
const today=new Date().toISOString().slice(0,10);
async function sparql(query){
  const u=new URL('https://query.wikidata.org/sparql');
  u.search=new URLSearchParams({format:'json',query});
  return (await getJSON(u,{headers:{Accept:'application/sparql-results+json'}})).results.bindings;
}
const id=binding=>binding.value.split('/').at(-1);
const batches=size=>Array.from({length:Math.ceil(players.length/size)},(_,i)=>players.slice(i*size,(i+1)*size));

// Positions: current best-ranked P413 statements among the catalog's positions.
const positionsFile=read('player-positions.json'),catalog=positionsFile.catalog;
const byPlayer={};
for(const batch of batches(75)){
  const rows=await sparql(`SELECT DISTINCT ?person ?position WHERE {
  VALUES ?person { ${batch.map(q=>'wd:'+q).join(' ')} }
  VALUES ?position { ${Object.keys(catalog).map(q=>'wd:'+q).join(' ')} }
  ?person p:P413 ?claim . ?claim a wikibase:BestRank ; ps:P413 ?position .
  FILTER NOT EXISTS { ?claim pq:P582 ?end . FILTER(?end <= NOW()) }
  FILTER NOT EXISTS { ?claim pq:P580 ?start . FILTER(?start > NOW()) }
}`);
  for(const r of rows)(byPlayer[id(r.person)]??=new Set()).add(id(r.position));
}
if(!Object.keys(byPlayer).length)throw Error('No current roster position statements returned');
write('player-positions.json',{source:'https://www.wikidata.org/wiki/Property:P413',retrievedUTC:today,catalog,
  byPlayer:Object.fromEntries(Object.keys(byPlayer).sort().map(k=>[k,[...byPlayer[k]].sort()]))});

// Dates of birth: one best-ranked, day-precision P569 per player (conflicts are left out).
const births={};
for(const batch of batches(150)){
  const rows=await sparql(`SELECT ?person ?date WHERE {
  VALUES ?person { ${batch.map(q=>'wd:'+q).join(' ')} }
  ?person p:P569 ?claim . ?claim a wikibase:BestRank ; psv:P569 [ wikibase:timeValue ?date ; wikibase:timePrecision 11 ] .
}`);
  const seen={};
  for(const r of rows)(seen[id(r.person)]??=new Set()).add(r.date.value.slice(0,10));
  for(const [q,dates] of Object.entries(seen))if(dates.size===1)births[q]=[...dates][0];
}
write('player-birthdates.json',Object.fromEntries(Object.keys(births).sort().map(k=>[k,births[k]])));

// Biographies: height (cm), stronger foot, birthplace, citizenships and sporting countries.
const foot={Q2183543:'left',Q1843233:'right',Q136817382:'both'};
const facts={};
for(const batch of batches(85)){
  const rows=await sparql(`SELECT DISTINCT ?person ?field ?value ?unit WHERE {
  VALUES ?person { ${batch.map(q=>'wd:'+q).join(' ')} }
  { VALUES (?property ?field) { (wdt:P19 "birthplace") (wdt:P27 "citizenships")
      (wdt:P1532 "sportCountries") (wdt:P8006 "foot") }
    ?person ?property ?value .
  } UNION {
    ?person p:P2048 ?claim . ?claim a wikibase:BestRank ; psv:P2048 ?quantity .
    ?quantity wikibase:quantityAmount ?value ; wikibase:quantityUnit ?unit .
    BIND("heightCm" AS ?field)
  }
}`);
  for(const r of rows){
    const person=id(r.person),key=r.field.value;
    let value=id(r.value);
    if(key==='heightCm'){
      let amount=Number(r.value.value);
      const unit=id(r.unit);
      if(unit==='Q11573')amount*=100;else if(unit!=='Q174728')continue;
      if(!(amount>=140&&amount<=230))continue;
      value=Math.round(amount);
    }else if(key==='foot'){if(!foot[value])continue;value=foot[value]}
    else if(!/^Q[1-9]\d*$/.test(value))continue;
    ((facts[person]??={})[key]??=new Set()).add(value);
  }
}
const entries={},places=new Set();
for(const q of players){
  const f=facts[q];if(!f)continue;
  const entry={};
  for(const key of ['heightCm','foot','birthplace','citizenships','sportCountries']){
    const values=[...(f[key]||[])].sort();
    if(!values.length)continue;
    if(key==='citizenships'||key==='sportCountries')entry[key]=values;
    else if(values.length===1)entry[key]=values[0];
    else continue; // No arbitrary choice between conflicting best-ranked single values.
    if(key!=='heightCm'&&key!=='foot')values.forEach(v=>places.add(v));
  }
  if(Object.keys(entry).length)entries[q]=entry;
}
const labels={},found=await wikidataEntities([...places].sort());
for(const q of [...places].sort()){
  const l=found[q]?.labels||{},en=l.en?.value??l.mul?.value;
  if(!en)continue;
  labels[q]={name:en,qid:q,...((l['zh-hans']??l.zh)?{zh:(l['zh-hans']??l.zh).value}:{}),...(l.ja?{ja:l.ja.value}:{})};
}
if(!Object.keys(entries).length||!Object.keys(labels).length)throw Error('Wikidata returned no biography coverage');
write('player-biographies.json',{retrievedUTC:today,byPlayer:entries,labels});
console.log(players.length,'players:',Object.keys(byPlayer).length,'positions,',Object.keys(births).length,'birthdays,',
  Object.keys(entries).length,'biographies,',Object.keys(labels).length,'places and countries');

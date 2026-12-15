// Build Touchline/Resources/ratings-history.json from openfootball's public Premier League
// and Championship results (CC0). Usage: node Tools/build-ratings-history.mjs [cacheDir]
import fs from 'node:fs';
import path from 'node:path';
const seasons=['2017-18','2018-19','2019-20','2020-21','2021-22','2022-23','2023-24','2024-25','2025-26'];
const leagues=[['en.1',1],['en.2',2]];
const cache=process.argv[2]||null;
async function load(season,code){
  const file=cache&&path.join(cache,season+'-'+code+'.json');
  if(file&&fs.existsSync(file)){try{return JSON.parse(fs.readFileSync(file,'utf8'))}catch{return null}}
  const r=await fetch(`https://raw.githubusercontent.com/openfootball/football.json/master/${season}/${code}.json`);
  if(!r.ok)return null;
  const text=await r.text();if(file)fs.writeFileSync(file,text);return JSON.parse(text);
}
// openfootball spells some clubs differently across seasons ("Hull City" and
// "Hull City AFC"). Use one name per club, matching the official names in season.json.
const same={};
const canonical=name=>same[name.trim()]||name.trim();
const spelled=new Set();
const docs=[];
for(const season of seasons)for(const [code,league] of leagues){const doc=await load(season,code);if(doc)docs.push([doc,league])}
for(const [doc] of docs)for(const m of doc.matches||[])for(const t of [m.team1,m.team2])spelled.add(String(t).trim());
for(const name of spelled)for(const suffix of [' FC',' AFC'])if(!/ A?FC$/.test(name)&&spelled.has(name+suffix))same[name]=name+suffix;
const rows=[],names=new Map();
const id=name=>{if(!names.has(name))names.set(name,names.size);return names.get(name)};
for(const [doc,league] of docs){
  for(const m of doc.matches||[]){
    const score=Array.isArray(m.score)?m.score:m.score?.ft;
    if(!Array.isArray(score)||score.length!==2||!score.every(v=>Number.isInteger(v)&&v>=0))continue;
    if(!/^\d{4}-\d{2}-\d{2}$/.test(m.date||''))continue;
    rows.push([m.date,canonical(m.team1),canonical(m.team2),score[0],score[1],league]);
  }
}
rows.sort((a,b)=>a[0]<b[0]?-1:a[0]>b[0]?1:a[5]-b[5]);
const matches=rows.map(([d,h,a,hg,ag,l])=>[d,id(h),id(a),hg,ag,l]);
const out={version:1,source:'openfootball/football.json (CC0-1.0), Premier League and Championship '+seasons[0]+' to '+seasons.at(-1),
  through:rows.at(-1)[0],teams:[...names.keys()],matches};
fs.writeFileSync(new URL('../Touchline/Resources/ratings-history.json',import.meta.url),JSON.stringify(out)+'\n');
console.log(matches.length+' matches, '+names.size+' clubs, through '+out.through);

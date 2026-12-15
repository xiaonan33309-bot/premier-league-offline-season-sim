// Club heritage for the match engine's character model: each club's long-run level
// in the dynamic ratings (attack minus defence at the end of every Premier League season
// in the bundled history, recent seasons weighted more, seasons outside the Premier League
// counting as a low level), as a z-score across the current clubs.
//   node Tools/fit-heritage.mjs [--write]
import fs from 'node:fs';
import '../Touchline/Resources/ratings.js';
const R=globalThis.Ratings,root=new URL('../',import.meta.url);
const model=JSON.parse(fs.readFileSync(new URL('Touchline/Resources/model.json',root)));
const history=JSON.parse(fs.readFileSync(new URL('Touchline/Resources/ratings-history.json',root)));
const season=JSON.parse(fs.readFileSync(new URL('Touchline/Resources/season.json',root)));
const p=model.ratingModel.params,state=R.create(p),ends={};let current=null;
const snapshot=s=>{for(const [name,t] of Object.entries(state.teams))(ends[name]??={})[s]=t.league===1?t.att-t.def:-p.gapAttack-p.gapDefence+t.att-t.def};
for(const m of R.decodeHistory(history)){const s=R.seasonOf(m.day);if(current!==null&&s!==current)snapshot(current);current=s;R.update(state,p,m)}
snapshot(current);
const seasons=[...new Set(Object.values(ends).flatMap(e=>Object.keys(e)))].map(Number).sort();
const level=name=>{let w=0,v=0;for(const s of seasons){const weight=.85**(seasons.at(-1)-s);const x=ends[name]?.[s]??-1.2;v+=weight*x;w+=weight}return v/w};
const rows=season.clubs.map(c=>({id:c.id,name:c.official||c.en,level:level(c.official||c.en)}));
// Honours through 2024/25 (public record): English top-flight titles, European Cup/Champions
// League, UEFA Cup/Europa League, Fairs Cup and Cup Winners' Cup (the 2025 Conference League
// counts half), FA Cup. A club's pedigree is half its recent level and half its trophy history.
const honours={MUN:{league:20,europe:3,uefa:2,cup:13},LIV:{league:20,europe:6,uefa:3,cup:8},ARS:{league:13,europe:0,uefa:2,cup:14},
  MCI:{league:10,europe:1,uefa:1,cup:7},CHE:{league:6,europe:2,uefa:4.5,cup:8},EVE:{league:9,europe:0,uefa:1,cup:5},
  AVL:{league:7,europe:1,uefa:0,cup:7},SUN:{league:6,europe:0,uefa:0,cup:2},NEW:{league:4,europe:0,uefa:1,cup:6},
  TOT:{league:2,europe:0,uefa:4,cup:8},LEE:{league:3,europe:0,uefa:2,cup:1},NFO:{league:1,europe:2,uefa:0,cup:2},
  IPS:{league:1,europe:0,uefa:1,cup:1},COV:{league:0,europe:0,uefa:0,cup:1},CRY:{league:0,europe:0,uefa:0,cup:1},
  BHA:{league:0,europe:0,uefa:0,cup:0},BOU:{league:0,europe:0,uefa:0,cup:0},BRE:{league:0,europe:0,uefa:0,cup:0},
  FUL:{league:0,europe:0,uefa:0,cup:0},HUL:{league:0,europe:0,uefa:0,cup:0}};
const trophies=id=>{const h=honours[id]||{};return Math.log1p((h.league||0)+2.5*(h.europe||0)+.8*(h.uefa||0)+.3*(h.cup||0))};
const z=(list,key)=>{const m=list.reduce((a,r)=>a+r[key],0)/list.length,sd=Math.sqrt(list.reduce((a,r)=>a+(r[key]-m)**2,0)/list.length);return r=>(r[key]-m)/sd};
for(const r of rows)r.trophies=trophies(r.id);
const zl=z(rows,'level'),zt=z(rows,'trophies');
for(const r of rows)r.mix=.5*zl(r)+.5*zt(r);
const zm=z(rows,'mix');
const heritage=Object.fromEntries(rows.map(r=>[r.id,+zm(r).toFixed(2)]));
console.log(Object.entries(heritage).sort((a,b)=>b[1]-a[1]).map(([k,v])=>k+' '+v).join(', '));
if(process.argv.includes('--write')){model.clubHeritage={version:1,method:'Tools/fit-heritage.mjs: half long-run dynamic rating level, half honours (league, European, cup), z across current clubs',clubs:heritage};fs.writeFileSync(new URL('Touchline/Resources/model.json',root),JSON.stringify(model)+'\n')}

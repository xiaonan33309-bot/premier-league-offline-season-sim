// Real post-match player ratings for every played Premier League fixture.
// Reads the official Fantasy Premier League API through PoliteClient (robots.txt, rate limit,
// no evasion): the bonus points system score (BPS) every player earned in a match and the
// minutes he played. BPS is put on the scale of the app's simulated ratings
// (Engine.matchRatings: 6.6 is an ordinary match in every line) and written to
// Models/match-ratings.json:
//   {format:1, version:YYYYMMDDHH, generatedAt, fixtures:{fixtureID:{clubID:{playerID:rating}}}}
// Only this derived number is stored, never the scores. Published fixtures are kept, so a
// player who changes club later keeps his earlier ratings.
//   node Tools/build-match-ratings.mjs [--dry]   (runs in GitHub Actions; the sandbox has no access)
import fs from 'node:fs';
import crypto from 'node:crypto';
import {PoliteClient} from './web-sources.mjs';
import {clubOf,match} from './build-availability.mjs';

const root=new URL('../',import.meta.url),read=f=>JSON.parse(fs.readFileSync(new URL(f,root)));
const api='https://fantasy.premierleague.com/api/',lines={1:'GK',2:'DF',3:'MF',4:'FW'};
const decisive=['goals_scored','assists','red_cards','own_goals'];

// BPS of a usual 90 minutes in each line, and rating points per BPS point (the spread of the
// simulated ratings, sd .68, over the spread of BPS). `--dry` prints both for the season read.
// Measured on the 159 matches of gameweeks 1-16 of 2026/27. After changing them, delete
// Models/match-ratings.json so that every published fixture is rated again.
export const usual={GK:15.8,DF:13.4,MF:19.7,FW:20.4};
export const perPoint={GK:.061,DF:.059,MF:.061,FW:.038};
export const ratingOf=(bps,minutes,line)=>
  Math.round(10*Math.min(10,Math.max(3,6.6+perPoint[line]*(bps-usual[line]*Math.min(90,minutes)/90))))/10;

// One finished FPL fixture -> [{club,element,bps,minutes,line,name}]. `live` is the gameweek's
// event/{n}/live document, which has the minutes per fixture. Players under 15 minutes count
// only with a goal, an assist, a red card or an own goal, as in the simulated ratings.
export function readFixture(fixture,live,elements,teams){
  const stat=(name,side)=>new Map((fixture.stats?.find(s=>s.identifier===name)?.[side]??[]).map(r=>[r.element,r.value]));
  const played=new Map();
  for(const e of live?.elements??[]){
    const own=e.explain?.find(x=>x.fixture===fixture.id)?.stats?.find(s=>s.identifier==='minutes');
    if(own?.value>0)played.set(e.id,own.value);
  }
  const out=[];
  for(const [side,team] of [['h',fixture.team_h],['a',fixture.team_a]]){
    const club=teams.get(team);if(!club)continue;
    const decided=new Set(decisive.flatMap(name=>[...stat(name,side).keys()]));
    for(const [element,bps] of stat('bps',side)){
      const e=elements.get(element),minutes=played.get(element)??0;
      if(!e||!lines[e.element_type]||!Number.isFinite(bps)||minutes<=0||minutes<15&&!decided.has(element))continue;
      out.push({club,element,bps,minutes,line:lines[e.element_type],name:`${e.first_name} ${e.second_name}`,known:e.web_name});
    }
  }
  return out;
}
// The ratings of one fixture: {clubID:{playerID:rating}}, or null unless both clubs have a
// full set of scores and enough of them are matched to the squads.
export function fixtureRatings(rows,home,away,find){
  const sides={},unmatched=[];
  for(const club of [home,away]){
    const own=rows.filter(r=>r.club===club),side={};
    for(const r of own){const p=find(r);if(p&&!(p.id in side))side[p.id]=ratingOf(r.bps,r.minutes,r.line);else unmatched.push(club+':'+r.name)}
    if(own.length>=11&&Object.keys(side).length>=8)sides[club]=side;
  }
  return {sides:Object.keys(sides).length===2?sides:null,unmatched};
}
// Newly read ratings over the published ones, player by player.
export function mergeRatings(old,fresh){
  const out=structuredClone(old);
  for(const [id,sides] of Object.entries(fresh))for(const [club,side] of Object.entries(sides))out[id]={...out[id],[club]:{...out[id]?.[club],...side}};
  return Object.fromEntries(Object.entries(out).sort(([a],[b])=>a<b?-1:a>b?1:0));
}

if(import.meta.url===`file://${process.argv[1]}`){
  const season=read('Touchline/Resources/season.json'),dry=process.argv.includes('--dry');
  const find=r=>match(r.name,r.club)??match(r.known,r.club);
  const file=new URL('Models/match-ratings.json',root),old=fs.existsSync(file)?read('Models/match-ratings.json').fixtures:{};
  const client=new PoliteClient({minDelay:4000});
  const get=async path=>{
    const r=await client.get(api+path,{json:true});
    if(r.skipped||r.status!==200){console.log(path,'skipped',r.skipped??r.status);return null}
    try{return JSON.parse(r.text)}catch{console.log(path,'is not JSON');return null}
  };
  const [bootstrap,list]=[await get('bootstrap-static/'),await get('fixtures/')];
  if(!bootstrap?.teams||!Array.isArray(list)){console.log('No usable scores; file left unchanged');process.exit(0)}
  const teams=new Map(bootstrap.teams.map(t=>[t.id,clubOf(t.name)])),elements=new Map(bootstrap.elements.map(e=>[e.id,e]));
  const byClubs=new Map(season.fixtures.map(f=>[f.home+'-'+f.away,f])),ours=f=>byClubs.get(teams.get(f.team_h)+'-'+teams.get(f.team_a));
  // A result of last season (the API before its summer reset) must not be filed under this one.
  const done=list.filter(f=>f.finished&&f.event&&ours(f)&&Math.abs(Date.parse(f.kickoff_time)-Date.parse(ours(f).day))<200*86400e3);
  const events=[...new Set(done.map(f=>f.event))].sort((a,b)=>a-b);
  // Scores are sometimes corrected: the last two gameweeks are read again even when complete.
  const wanted=events.filter((n,i)=>dry||i>=events.length-2||done.some(f=>f.event===n&&!old[ours(f).id]));
  const fresh={},all=[],missed=[];
  for(const n of wanted){
    const live=await get(`event/${n}/live/`);if(!live)continue;
    let count=0;
    for(const f of done.filter(f=>f.event===n)){
      const rows=readFixture(f,live,elements,teams),{sides,unmatched}=fixtureRatings(rows,ours(f).home,ours(f).away,find);
      all.push(...rows);missed.push(...unmatched);if(sides){fresh[ours(f).id]=sides;count++}
    }
    console.log('gameweek',n,'fixtures',count);
  }
  for(const line of Object.values(lines)){
    const full=all.filter(r=>r.line===line&&r.minutes>=80).map(r=>r.bps);if(full.length<2)continue;
    const mean=full.reduce((a,b)=>a+b,0)/full.length,sd=Math.sqrt(full.reduce((a,b)=>a+(b-mean)**2,0)/full.length);
    const got=all.filter(r=>r.line===line).map(r=>ratingOf(r.bps,r.minutes,line)),m=got.reduce((a,b)=>a+b,0)/got.length;
    console.log(line,'BPS over 80+ minutes: mean',mean.toFixed(1),'sd',sd.toFixed(1),'n',full.length,
      '| ratings: mean',m.toFixed(2),'sd',Math.sqrt(got.reduce((a,b)=>a+(b-m)**2,0)/got.length).toFixed(2));
  }
  console.log('unmatched',missed.length,'of',all.length,[...new Set(missed)].slice(0,60).join(', '));
  if(dry)process.exit(0);
  // A changed format must not publish a half-empty list.
  if(!all.length||missed.length/all.length>.3){console.log('No usable scores; file left unchanged');process.exit(0)}
  const fixtures=mergeRatings(old,fresh);
  if(JSON.stringify(fixtures)===JSON.stringify(mergeRatings(old,{}))){console.log('Nothing new');process.exit(0)}
  const stamp=new Date(),version=Number(stamp.toISOString().slice(0,13).replace(/\D/g,''));
  const text=JSON.stringify({format:1,version,generatedAt:stamp.toISOString().replace(/\.\d{3}Z$/,'Z'),fixtures})+'\n';
  fs.writeFileSync(file,text);
  const manifestURL=new URL('Models/manifest.json',root),manifest=JSON.parse(fs.readFileSync(manifestURL));
  manifest.matchRatings={version,path:'Models/match-ratings.json',sha256:crypto.createHash('sha256').update(text).digest('hex')};
  fs.writeFileSync(manifestURL,JSON.stringify(manifest,null,1)+'\n');
  console.log('fixtures',Object.keys(fixtures).length);
}

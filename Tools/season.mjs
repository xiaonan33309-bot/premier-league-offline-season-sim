import fs from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { readItalianSquads } from './rosters.mjs';
import { updatePublicReports } from './update-public-reports.mjs';
import { supplementRoster } from './supplement-roster.mjs';
import '../Touchline/Resources/feeds.js';
const root = new URL('../', import.meta.url);
const rows = [
['ARS','Arsenal','阿森纳','アーセナル','Arsenal FC','EF0107','F2EAD3','Arsenal'],
['AVL','Aston Villa','阿斯顿维拉','アストン・ヴィラ','Aston Villa FC','670E36','95BFE5','Aston Villa|Villa'],
['BOU','Bournemouth','伯恩茅斯','ボーンマス','AFC Bournemouth','DA291C','F4F1EA','AFC Bournemouth|Bournemouth'],
['BRE','Brentford','布伦特福德','ブレントフォード','Brentford FC','E30613','1D2B4B','Brentford'],
['BHA','Brighton','布莱顿','ブライトン','Brighton & Hove Albion FC','0057B8','F4F1EA','Brighton & Hove Albion|Brighton and Hove Albion|Brighton'],
['CHE','Chelsea','切尔西','チェルシー','Chelsea FC','034694','F4F1EA','Chelsea'],
['COV','Coventry City','考文垂','コヴェントリー','Coventry City FC','59CBE8','1F2A44','Coventry City|Coventry'],
['CRY','Crystal Palace','水晶宫','クリスタル・パレス','Crystal Palace FC','1B458F','F4F1EA','Crystal Palace|Palace'],
['EVE','Everton','埃弗顿','エヴァートン','Everton FC','003399','F4F1EA','Everton'],
['FUL','Fulham','富勒姆','フラム','Fulham FC','F5F5F0','1A1A1A','Fulham'],
['HUL','Hull City','赫尔城','ハル・シティ','Hull City AFC','F5A12D','1A1A1A','Hull City|Hull'],
['IPS','Ipswich Town','伊普斯维奇','イプスウィッチ','Ipswich Town FC','3A64A3','F4F1EA','Ipswich Town|Ipswich'],
['LEE','Leeds United','利兹联','リーズ','Leeds United FC','F7F7F2','1D428A','Leeds United|Leeds'],
['LIV','Liverpool','利物浦','リヴァプール','Liverpool FC','C8102E','F4F1EA','Liverpool'],
['MCI','Manchester City','曼城','マンチェスター・シティ','Manchester City FC','6CABDD','1C2C5B','Manchester City|Man City'],
['MUN','Manchester United','曼联','マンチェスター・ユナイテッド','Manchester United FC','DA291C','F4F1EA','Manchester United|Man United|Man Utd'],
['NEW','Newcastle United','纽卡斯尔联','ニューカッスル','Newcastle United FC','241F20','41B6E6','Newcastle United|Newcastle'],
['NFO','Nottingham Forest','诺丁汉森林','ノッティンガム・フォレスト','Nottingham Forest FC','DD0000','F4F1EA',"Nottingham Forest|Nott'm Forest|Forest"],
['SUN','Sunderland','桑德兰','サンダーランド','Sunderland AFC','EB172B','1A1A1A','Sunderland'],
['TOT','Tottenham Hotspur','托特纳姆热刺','トッテナム','Tottenham Hotspur FC','F7F7F2','132257','Tottenham Hotspur|Tottenham|Spurs']
];
const clubs=rows.map(([id,en,zh,ja,official,homeKit,awayKit,aliases])=>({id,en,zh,ja,official,homeKit,awayKit,aliases:aliases.split('|')}));
const source='https://florentfougeres.github.io/OpenFootballBase/data/';
async function get(url,json=true){for(let i=0;i<4;i++){const r=await fetch(url,{headers:{'User-Agent':'TouchlineFootball/0.1 (Serie A player names)'}});if(r.ok)return json?r.json():r.arrayBuffer();if(r.status!==429&&r.status<500)throw Error(String(r.status));await new Promise(done=>setTimeout(done,1000*Math.max(3,Number(r.headers.get('Retry-After'))||2**i)))}throw Error('Source temporarily unavailable')}
const manifest=await get(source+'manifest.json'), release=manifest.seasons['2026/27'].files.squad;
const bin=await get(source+release.path,false);
if(createHash('sha256').update(new Uint8Array(bin)).digest('hex')!==release.sha256)throw Error('Checksum');
const base=await readItalianSquads(bin);
const qids=[...new Set(base.map(x=>x.qid).filter(Boolean))], labels={};
for(let i=0;i<qids.length;i+=45){
  const url=new URL('https://www.wikidata.org/w/api.php');url.search=new URLSearchParams({action:'wbgetentities',format:'json',props:'labels',languages:'zh-hans|zh-cn|zh-hant|zh-tw|zh-hk|zh|en|ja',ids:qids.slice(i,i+45).join('|')});
  const cache=new URL('.cache/labels-'+createHash('sha256').update(url.search).digest('hex').slice(0,14)+'.json',root);
  let chunk;try{chunk=JSON.parse(await fs.readFile(cache,'utf8'))}catch{
    try{chunk=(await get(url)).entities;await fs.writeFile(cache,JSON.stringify(chunk));await new Promise(done=>setTimeout(done,900))}catch{chunk={}}
  }
  Object.assign(labels,chunk);
}
const players=Feeds.publicPlayers(clubs,base,labels,[]);
const readings=new Map((await fs.readFile(new URL('Tools/name-readings.tsv',root),'utf8')).trim().split(/\r?\n/).slice(1).map(l=>{const [en,zh,ja]=l.split('|');return [en,{zh,ja}]}));
for(const p of players){
  const fallback=readings.get(p.en)||readings.get(p.original);if(!fallback)continue;
  if(!/[\u3400-\u9fff]/.test(p.zh||''))p.zh=fallback.zh;
  if(!/[\u3040-\u30ff\u3400-\u9fff]/.test(p.ja||''))p.ja=fallback.ja;
}
const csv=await fs.readFile(new URL('docs/2026-27-premier-league-fixtures.csv',root),'utf8');
let fixtures=csv.trim().split(/\r?\n/).slice(1).map(line=>{const [rd,day,,,home,away]=line.split(',');const h=Feeds.clubID(clubs,home),a=Feeds.clubID(clubs,away);if(!h||!a)throw Error(line);return {id:'26-'+h+'-'+a,home:h,away:a,round:+rd,day,status:'scheduled',kickoff:null,score:null}});
const open=await get('https://raw.githubusercontent.com/openfootball/football.json/master/2026-27/en.1.json');
fixtures=Feeds.publicFixtures(clubs,fixtures,open,Date.now()/1000);
const wiki=new URL('https://it.wikipedia.org/w/api.php');wiki.search=new URLSearchParams({action:'query',titles:'Serie A 2026-2027',prop:'revisions',rvprop:'content|ids',rvslots:'main',formatversion:'2',format:'json'});
const italian=await get(wiki);
fixtures=Feeds.openSchedule(clubs,fixtures,null,italian,Date.now()/1000);
const assistsURL=new URL(wiki);assistsURL.hostname='hu.wikipedia.org';
assistsURL.searchParams.set('titles','2026–2027-es olasz labdarúgó-bajnokság (első osztály)');
const leaderboards={goals:Feeds.publicLeaders('goals',clubs,players,italian),
  assists:Feeds.publicLeaders('assists',clubs,players,await get(assistsURL))};
let season={season:'2026/27',rosterHash:release.sha256,rosterDate:manifest.generated_at,clubs,fixtures,players,leaderboards};
// The open squad file misses some registered players; the club season pages list them.
season=await supplementRoster(season);
await updatePublicReports(season);
await fs.writeFile(new URL('Touchline/Resources/season.json',root),JSON.stringify(season));
console.log(clubs.length,fixtures.length,players.length,'players, zh',players.filter(p=>p.zh).length,'ja',players.filter(p=>p.ja).length);


import fs from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { readLeagueSquads } from './rosters.mjs';
import { getJSON, wikiRevisions, wikidataEntities } from './wiki.mjs';
import { updatePublicReports } from './update-public-reports.mjs';
import { assistLeaders } from './update-public-leaders.mjs';
import { supplementRoster } from './supplement-roster.mjs';
import { mainlandNames, applyMainlandNames } from './mainland-names.mjs';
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
const manifest=await getJSON(source+'manifest.json'), release=manifest.seasons['2026/27'].files.squad;
const bin=await (await fetch(source+release.path)).arrayBuffer();
if(createHash('sha256').update(new Uint8Array(bin)).digest('hex')!==release.sha256)throw Error('Checksum');
const base=await readLeagueSquads(bin);
const qids=[...new Set(base.map(x=>x.qid).filter(Boolean))].sort();
const cache=new URL('.cache/labels-'+createHash('sha256').update(qids.join('|')).digest('hex').slice(0,14)+'.json',root);
let labels;
try{labels=JSON.parse(await fs.readFile(cache,'utf8'))}catch{
  labels=await wikidataEntities(qids);
  await fs.mkdir(new URL('.cache/',root),{recursive:true});await fs.writeFile(cache,JSON.stringify(labels));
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
const open=await getJSON('https://raw.githubusercontent.com/openfootball/football.json/master/2026-27/en.1.json');
fixtures=Feeds.publicFixtures(clubs,fixtures,open,Date.now()/1000);
// Results the open schedule has not entered yet come from the English season article's grid.
const league=await wikiRevisions('en',['2026–27 Premier League']);
fixtures=Feeds.openSchedule(clubs,fixtures,null,league,Date.now()/1000);
const leaderboards={goals:Feeds.publicLeaders('goals',clubs,players,league)};
let season={season:'2026/27',rosterHash:release.sha256,rosterDate:manifest.generated_at,clubs,fixtures,players,leaderboards};
// The open squad file misses some registered players; the club season pages list them.
season=await supplementRoster(season);
// Assists from the season article, ESPN and the club season articles together.
try{season.leaderboards.assists=(await assistLeaders(season,league)).board}catch{}
applyMainlandNames(season.players,await mainlandNames());
await updatePublicReports(season);
await fs.writeFile(new URL('Touchline/Resources/season.json',root),JSON.stringify(season));
console.log(clubs.length,fixtures.length,players.length,'players, zh',players.filter(p=>p.zh).length,'ja',players.filter(p=>p.ja).length);


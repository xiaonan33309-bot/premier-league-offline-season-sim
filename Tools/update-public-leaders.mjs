import fs from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import '../Touchline/Resources/feeds.js';

import {getJSON,wikiRevisions} from './wiki.mjs';

// ESPN's public Premier League statistics: top 50 scorers and assist providers.
export const espnStatistics='https://site.api.espn.com/apis/site/v2/sports/soccer/eng.1/statistics?season=2026';

// The assists board from every channel at once: the season article's "Top assists"
// (once editors add it), ESPN's league statistics and the Premier League column of the
// club season articles. Each player keeps the count of the newest source that lists them;
// row.sources keeps what each channel said, for cross-checking. A channel that fails is
// left out; the board needs at least one.
export async function assistLeaders(season,league,{espn,clubPages}={}){
  const boards=[],log=[];
  try{boards.push({source:'wiki',...Feeds.publicLeaders('assists',season.clubs,season.players,league)})}catch(e){log.push('wiki: '+e.message)}
  try{
    const board=Feeds.espnLeaders('assists',season.clubs,season.players,espn??await getJSON(espnStatistics));
    if(board.missing.length)log.push('espn unmatched: '+board.missing.join(', '));
    boards.push(board);
  }catch(e){log.push('espn: '+e.message)}
  try{
    const pages=clubPages??await wikiRevisions('en',Feeds.bookingPages());
    const clubs=Feeds.clubSeasonAssists(season.clubs,season.players,pages);
    log.push('club pages with assists: '+clubs.map(b=>b.club).join(' '));
    boards.push(...clubs);
  }catch(e){log.push('club pages: '+e.message)}
  const board=Feeds.mergeLeaders(boards);
  const disagree=board.rows.filter(r=>new Set(Object.values(r.sources)).size>1);
  if(disagree.length)log.push('sources differ: '+disagree.map(r=>r.en+' '+JSON.stringify(r.sources)).join('; '));
  return {board,log};
}

export async function updatePublicLeaders(){
  const league=await wikiRevisions('en',['2026–27 Premier League']);
  const file=new URL('../Touchline/Resources/season.json',import.meta.url);
  const season=JSON.parse(await fs.readFile(file,'utf8'));
  if(season.season!=='2026/27')throw Error('Unexpected season');
  season.leaderboards={...season.leaderboards,goals:Feeds.publicLeaders('goals',season.clubs,season.players,league)};
  try{
    const {board,log}=await assistLeaders(season,league);
    for(const line of log)console.log(line);
    season.leaderboards.assists=board;
  }catch(e){console.log('assists unavailable:',e.message)}
  const updated=Feeds.openSchedule(season.clubs,season.fixtures,null,league,Date.now()/1000);
  season.fixtures=season.fixtures.map((f,i)=>updated[i].status==='final'?updated[i]:f);
  await fs.writeFile(file,JSON.stringify(season));
  for(const [stat,board] of Object.entries(season.leaderboards))console.log(stat,board.through,board.revision,board.rows.length);
}
if(process.argv[1] && pathToFileURL(process.argv[1]).href===import.meta.url)await updatePublicLeaders();

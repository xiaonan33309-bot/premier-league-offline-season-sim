import fs from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import '../Touchline/Resources/feeds.js';

import {wikiRevisions} from './wiki.mjs';

export async function updatePublicLeaders(){
  const league=await wikiRevisions('en',['2026–27 Premier League']);
  const file=new URL('../Touchline/Resources/season.json',import.meta.url);
  const season=JSON.parse(await fs.readFile(file,'utf8'));
  if(season.season!=='2026/27')throw Error('Unexpected season');
  season.leaderboards={...season.leaderboards,goals:Feeds.publicLeaders('goals',season.clubs,season.players,league)};
  // "Top assists" appears once editors add it to the season article.
  try{season.leaderboards.assists=Feeds.publicLeaders('assists',season.clubs,season.players,league)}catch{}
  const updated=Feeds.openSchedule(season.clubs,season.fixtures,null,league,Date.now()/1000);
  season.fixtures=season.fixtures.map((f,i)=>updated[i].status==='final'?updated[i]:f);
  await fs.writeFile(file,JSON.stringify(season));
  for(const [stat,board] of Object.entries(season.leaderboards))console.log(stat,board.through,board.revision,board.rows.length);
}
if(process.argv[1] && pathToFileURL(process.argv[1]).href===import.meta.url)await updatePublicLeaders();

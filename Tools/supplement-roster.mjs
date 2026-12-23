// Adds the registered players the open squad file misses (Feeds.wikiSquadRows): the
// en.wikipedia club season pages list them in their squad and appearance tables. The app
// does the same on every data sync (LeagueStore.supplementRoster); this keeps the bundled
// season.json in step.
//   node Tools/supplement-roster.mjs [--write]   (needs en.wikipedia.org and www.wikidata.org)
import fs from 'node:fs/promises';
import '../Touchline/Resources/feeds.js';
import {getJSON,wikiRevisions,wikidataEntities} from './wiki.mjs';

const api=params=>{const u=new URL('https://en.wikipedia.org/w/api.php');u.search=new URLSearchParams({formatversion:'2',format:'json',...params});return u};

// Wikidata items of linked article titles, redirects followed (as HTTP.wikiItems in the app).
// The action API can be rate-limited for shared addresses; the REST page endpoint
// follows no redirects, so a redirect there is read from the page source.
async function pageItems(group){
  try{return (await getJSON(api({action:'query',titles:group.join('|'),prop:'pageprops',ppprop:'wikibase_item',redirects:'1'}),{rateLimited:true})).query||{}}
  catch(error){if(error.status!==429)throw error}
  const pages=[],redirects=[];
  for(const title of group){
    const doc=await wikiRevisions('en',[title]),page=doc.query.pages[0];
    const target=/^#REDIRECT\s*\[\[([^\]|#]+)/i.exec(page?.revisions[0].slots.main.content||'')?.[1];
    if(target)redirects.push({from:title,to:target.trim()});
    const name=target?target.trim():title;
    const u=new URL('https://query.wikidata.org/sparql');
    u.search=new URLSearchParams({format:'json',query:'SELECT ?item WHERE { ?a schema:about ?item; schema:isPartOf <https://en.wikipedia.org/>; schema:name "'+name.replace(/["\\]/g,'')+'"@en }'});
    const item=(await getJSON(u,{headers:{Accept:'application/sparql-results+json'}})).results?.bindings?.[0]?.item?.value.split('/').at(-1);
    if(item)pages.push({title:name,pageprops:{wikibase_item:item}});
  }
  return {pages,redirects};
}
export async function wikiItems(titles){
  const out={},wanted=[...new Set(titles.filter(t=>t&&!t.includes('|')))].sort();
  for(let i=0;i<wanted.length;i+=50){
    const group=wanted.slice(i,i+50);
    const q=await pageItems(group);
    const hop=new Map([...(q.normalized||[]),...(q.redirects||[])].map(h=>[h.from,h.to]));
    const items=new Map((q.pages||[]).filter(p=>/^Q[1-9]\d*$/.test(p.pageprops?.wikibase_item||'')).map(p=>[p.title,p.pageprops.wikibase_item]));
    for(const t of group){let n=t;for(let k=0;k<3&&hop.has(n);k++)n=hop.get(n);if(items.has(n))out[t]=items.get(n)}
  }
  return out;
}
const general={Q201330:'GK',Q336286:'DF',Q193592:'MF',Q280658:'FW'};
const slotLines={GK:'GK',CB:'DF',LB:'DF',RB:'DF',LWB:'DF',RWB:'DF',FB:'DF',SW:'DF',DM:'MF',CM:'MF',LM:'MF',RM:'MF',WM:'MF',AM:'MF',
  LW:'FW',RW:'FW',W:'FW',ST:'FW',CF:'FW',SS:'FW',FW:'FW'};
export const lineOf=(id,catalog)=>general[id]||slotLines[catalog[id]?.slot]||null;
export async function supplementRoster(season){
  const titles=[...new Set(season.players.map(p=>p.source).filter(Feeds.seasonArticle))];
  const pages=await wikiRevisions('en',titles);
  const rows=Feeds.wikiSquadRows(season.clubs,season.players,pages);
  const items=await wikiItems(rows.map(r=>r.title));
  let players=Feeds.wikiSquadPlayers(season.clubs,season.players,rows,items);
  const ids=[...new Set(players.filter(p=>p.listedBy==='wikipedia'&&p.qid).map(p=>p.qid))];
  if(ids.length){
    const entities=await wikidataEntities(ids,{positions:true});
    // A player only the appearance table lists has no squad role: take it from the
    // Wikidata playing position, as the app does (LeagueStore.mergeBiographies).
    const catalog=JSON.parse(await fs.readFile(new URL('../Touchline/Resources/player-positions.json',import.meta.url),'utf8')).catalog;
    const added=Feeds.localized(players.filter(p=>p.listedBy==='wikipedia'),entities).map(p=>{
      if(p.role!=='UNK'||!p.qid)return p;
      const positions=(entities[p.qid]?.claims?.P413||[]).map(c=>c.mainsnak?.datavalue?.value?.id);
      const role=positions.map(id=>lineOf(id,catalog)).find(Boolean);
      return role?{...p,role}:p;
    });
    players=[...players.filter(p=>p.listedBy!=='wikipedia'),...added];
  }
  // Editorial readings where Wikidata has no localized label (as Tools/season.mjs).
  const readings=new Map((await fs.readFile(new URL('name-readings.tsv',import.meta.url),'utf8')).trim().split(/\r?\n/).slice(1).map(l=>{const [en,zh,ja]=l.split('|');return [en,{zh,ja}]}));
  players=players.map(p=>{
    const r=p.listedBy==='wikipedia'&&(readings.get(p.en)||readings.get(p.original));if(!r)return p;
    return {...p,zh:/[\u3400-\u9fff]/.test(p.zh||'')?p.zh:r.zh,ja:/[\u3040-\u30ff\u3400-\u9fff]/.test(p.ja||'')?p.ja:r.ja};
  });
  return {...season,players};
}
if(import.meta.url===`file://${process.argv[1]}`){
  const file=new URL('../Touchline/Resources/season.json',import.meta.url);
  const season=JSON.parse(await fs.readFile(file,'utf8'));
  const next=await supplementRoster(season);
  for(const p of next.players.filter(p=>p.listedBy==='wikipedia'))console.log(p.club,p.qid||'-',p.number??'-',p.role,p.en);
  const {mainlandNames,applyMainlandNames}=await import('./mainland-names.mjs');
  applyMainlandNames(next.players,await mainlandNames());
  if(process.argv.includes('--write'))await fs.writeFile(file,JSON.stringify(next));
}

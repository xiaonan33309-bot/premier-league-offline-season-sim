// Public Wikipedia and Wikidata reads for the data tools, in the shape of the MediaWiki
// action API ({query:{pages:[{title,revisions:[{revid,timestamp,slots:{main:{content}}}]}]}})
// that Touchline/Resources/feeds.js parses. The action API (api.php) rate-limits shared
// addresses such as cloud runners; the REST page endpoint and the Wikidata Query Service
// serve the same revision text and labels, so a 429 from api.php falls back to them.
export const agent={'User-Agent':'TouchlineFootball/0.1 (https://github.com/xiaonan33309-bot/premier-league-offline-season-sim; Premier League season snapshot)'};
const pause=ms=>new Promise(done=>setTimeout(done,ms));

export async function getJSON(url,{tries=4,rateLimited=false,headers={}}={}){
  for(let i=0;i<tries;i++){
    const r=await fetch(url,{headers:{...agent,...headers}});
    if(r.ok)return r.json();
    if(r.status===429&&rateLimited)throw Object.assign(Error(new URL(url).host+' HTTP 429'),{status:429});
    if(r.status!==429&&r.status<500)throw Object.assign(Error(new URL(url).host+' HTTP '+r.status),{status:r.status});
    await pause(1000*Math.max(2,Number(r.headers.get('Retry-After'))||2**i));
  }
  throw Error(new URL(url).host+' unavailable');
}

// Current revisions of the given article titles (missing pages are left out).
export async function wikiRevisions(language,titles){
  const pages=[];
  const wanted=[...new Set(titles)];
  try{
    for(let i=0;i<wanted.length;i+=20){
      const u=new URL('https://'+language+'.wikipedia.org/w/api.php');
      u.search=new URLSearchParams({action:'query',titles:wanted.slice(i,i+20).join('|'),prop:'revisions',
        rvprop:'content|ids|timestamp',rvslots:'main',formatversion:'2',format:'json'});
      pages.push(...((await getJSON(u,{rateLimited:true})).query?.pages||[]).filter(p=>p.revisions?.length));
    }
    return {query:{pages}};
  }catch(error){if(error.status!==429)throw error}
  pages.length=0;
  for(const title of wanted){
    const u='https://'+language+'.wikipedia.org/w/rest.php/v1/page/'+encodeURIComponent(title.replace(/ /g,'_'));
    let page;
    try{page=await getJSON(u)}catch(error){if(error.status===404)continue;throw error}
    pages.push({title:page.title,revisions:[{revid:page.latest.id,timestamp:page.latest.timestamp,slots:{main:{content:page.source}}}]});
    await pause(200);
  }
  return {query:{pages}};
}

// Wikidata entities ({Q..:{labels:{lang:{value}},claims?:{P413:[...]}}}) for the given items.
const languages=['zh-hans','zh-cn','zh-hant','zh-tw','zh-hk','zh','en','ja'];
export async function wikidataEntities(ids,{positions=false}={}){
  const out={},wanted=[...new Set(ids.filter(id=>/^Q[1-9]\d*$/.test(id)))];
  try{
    for(let i=0;i<wanted.length;i+=45){
      const u=new URL('https://www.wikidata.org/w/api.php');
      u.search=new URLSearchParams({action:'wbgetentities',format:'json',props:positions?'labels|claims':'labels',
        languages:languages.join('|'),ids:wanted.slice(i,i+45).join('|')});
      Object.assign(out,(await getJSON(u,{rateLimited:true})).entities||{});
      await pause(500);
    }
    return out;
  }catch(error){if(error.status!==429)throw error}
  for(let i=0;i<wanted.length;i+=150){
    const values=wanted.slice(i,i+150).map(id=>'wd:'+id).join(' ');
    const query='SELECT ?item ?label ?position WHERE { VALUES ?item { '+values+' } '+
      '{ ?item rdfs:label ?label FILTER(LANG(?label) IN ('+languages.map(l=>'"'+l+'"').join(',')+')) }'+
      (positions?' UNION { ?item wdt:P413 ?position }':'')+' }';
    const u=new URL('https://query.wikidata.org/sparql');
    u.search=new URLSearchParams({query,format:'json'});
    const rows=(await getJSON(u,{headers:{Accept:'application/sparql-results+json'}})).results?.bindings||[];
    for(const row of rows){
      const id=row.item.value.split('/').at(-1),entity=out[id]??={id,labels:{}};
      if(row.label){const lang=row.label['xml:lang'];entity.labels[lang]={language:lang,value:row.label.value}}
      if(row.position){
        const claims=(entity.claims??={}).P413??=[];
        claims.push({mainsnak:{datavalue:{value:{id:row.position.value.split('/').at(-1)}}}});
      }
    }
    await pause(500);
  }
  return out;
}

// Whole Wikidata entities (claims with qualifiers, English labels). Falls back to the
// per-item Special:EntityData documents when the action API is rate-limited.
export async function wikidataClaims(ids,props='claims|labels'){
  const out={},wanted=[...new Set(ids.filter(id=>/^Q[1-9]\d*$/.test(id)))];
  let start=0;
  try{
    for(;start<wanted.length;start+=50){
      const u=new URL('https://www.wikidata.org/w/api.php');
      u.search=new URLSearchParams({action:'wbgetentities',ids:wanted.slice(start,start+50).join('|'),props,languages:'en',format:'json'});
      Object.assign(out,(await getJSON(u,{rateLimited:true})).entities||{});
      await pause(200);
    }
    return out;
  }catch(error){if(error.status!==429)throw error}
  const rest=wanted.slice(start);
  for(let i=0;i<rest.length;i+=6){
    await Promise.all(rest.slice(i,i+6).map(async id=>{
      try{
        const e=(await getJSON('https://www.wikidata.org/wiki/Special:EntityData/'+id+'.json')).entities?.[id];
        if(e)out[id]={id,claims:props.includes('claims')?e.claims:undefined,labels:e.labels?.en?{en:e.labels.en}:{}};
      }catch(error){if(error.status!==404)throw error}
    }));
  }
  return out;
}

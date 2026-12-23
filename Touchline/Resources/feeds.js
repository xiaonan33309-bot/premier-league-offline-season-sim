(function (g) {
'use strict';
const norm=s=>String(s||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]/g,'');
const clubID=(clubs,name)=>clubs.find(c=>[c.en,c.official,...c.aliases].some(s=>norm(s)===norm(name)))?.id;
const roles={24:'GK',25:'DF',26:'MF',27:'FW'};
// The player/squad detailed-position enum is separate from lineup formation slots.
const detailedPositions={
  148:['CB','Centre-back','中后卫','センターバック'],149:['DM','Defensive midfielder','防守型中场','守備的ミッドフィールダー'],
  150:['AM','Attacking midfielder','前腰','攻撃的ミッドフィールダー'],151:['CF','Centre-forward','中锋','センターフォワード'],
  152:['LW','Left winger','左边锋','左ウイング'],153:['CM','Central midfielder','中前卫','セントラルミッドフィールダー'],
  154:['RB','Right-back','右后卫','右サイドバック'],155:['LB','Left-back','左后卫','左サイドバック'],
  156:['RW','Right winger','右边锋','右ウイング'],157:['LM','Left midfielder','左前卫','左サイドハーフ'],
  158:['RM','Right midfielder','右前卫','右サイドハーフ'],163:['SS','Second striker','影锋','セカンドストライカー']
};
function registeredPosition(row,player,previous){
  if(!('detailed_position_id' in row)&&!('detailed_position_id' in player))return previous??null;
  const id=row.detailed_position_id??player.detailed_position_id,position=detailedPositions[id];
  if(!position)return null;
  const [slot,en,zh,ja]=position;
  return {id:'sm:'+id,slot,en,zh,ja};
}
function withProfile(player){
  return {...player,profile:g.Engine.playerProfile(player)};
}
function birthDate(value){
  if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value))return null;
  const stamp=Date.parse(value+'T00:00:00Z');
  return Number.isFinite(stamp)&&new Date(stamp).toISOString().slice(0,10)===value?value:null;
}
// A label can carry a disambiguation ("ハイアン (2006年生のサッカー選手)"); the name is the part before it.
const bareLabel=value=>typeof value==='string'?value.replace(/\s*[（(][^()（）]*[)）]\s*$/,'').trim():value;
function chineseLabel(labels,tags){
  return tags.map(tag=>bareLabel(labels[tag]?.value)).find(name=>name&&/[\u3400-\u9fff]/.test(name));
}
function localized(players,entities){
  return players.map(p=>{const labels=entities[p.qid]?.labels||{},ja=bareLabel(labels.ja?.value);
    return {...p,en:labels.en?.value||p.en,zh:chineseLabel(labels,['zh-cn','zh-hans','zh'])||p.zh,
      zhHant:chineseLabel(labels,['zh-hant','zh-tw','zh-hk'])||p.zhHant,ja:ja&&/[\u3040-\u30ff\u3400-\u9fff]/.test(ja)?ja:p.ja};
  });
}
function publicPlayers(clubs,rows,entities,previous){
  const found=new Map(), old=new Map(previous.map(p=>[p.id,p]));
  for(const r of rows){
    const club=clubID(clubs,r.club);if(!club||!r.name||['left_mid','loan_out','departed'].includes(r.stint))continue;
    const id=r.qid||club+'-'+norm(r.name), labels=entities[r.qid]?.labels||{}, prior=old.get(id)||{};
    const get=k=>labels[k]?.value;
    const zh=chineseLabel(labels,['zh-cn','zh-hans','zh'])||prior.zh;
    const zhHant=chineseLabel(labels,['zh-hant','zh-tw','zh-hk'])||prior.zhHant;
    const ja=[bareLabel(get('ja')),prior.ja].find(v=>v&&/[\u3040-\u30ff\u3400-\u9fff]/.test(v));
    const sameClub=prior.club===club;
    const p={...prior,id,club,en:get('en')||prior.en||r.name,zh:zh||null,zhHant,ja:ja||null,original:r.name,qid:r.qid,number:r.number,role:r.role||(sameClub?prior.role:null)||'UNK',source:r.source,revision:r.revision,
      availability:sameClub?(prior.availability||'unknown'):'unknown',reason:sameClub?prior.reason:null,availabilityUpdatedAt:sameClub?prior.availabilityUpdatedAt:null,
      stats:sameClub?(prior.stats||{}):{},recent:sameClub?prior.recent:null,statsCovered:sameClub&&prior.statsCovered===true};
    if(!sameClub){
      delete p.profile;delete p.traitReference;delete p.providerPosition;delete p.recentAppearanceFixtures;delete p.recentAppearanceScope;
    }
    found.set(club+'|'+id,p);
  }
  return Array.from(found.values());
}
// Premier League dates and kickoff times are UK local time (GMT, BST in summer).
function leagueTime(year,month,day,hour,minute){
  const lastSunday=m=>{const d=new Date(Date.UTC(year,m+1,0));return d.getUTCDate()-d.getUTCDay()};
  const summer=month>2&&month<9||month===2&&(day>lastSunday(2)||day===lastSunday(2)&&hour>=2)||month===9&&(day<lastSunday(9)||day===lastSunday(9)&&hour<1);
  return Date.UTC(year,month,day,hour-(summer?1:0),minute)/1000;
}
function openPlayers(club,roster,previous){
  const known=new Map(previous.filter(p=>p.club===club).map(p=>[p.id,p]));
  return roster.filter(p=>p.club===club).map(p=>{
    const prior=known.get(p.id)||{};
    if(!p.en||!p.id||!seasonArticle(p.source)||!/^\d+$/.test(p.revision||''))throw Error('roster');
    // Only the open season registration and stable biographical fields are evidence.
    // Cached subscription statistics and absences have no observation time in older saves.
    return {id:p.id,club,en:prior.en||p.en,original:p.original,zh:prior.zh||p.zh,zhHant:prior.zhHant||p.zhHant,ja:prior.ja||p.ja,
      qid:p.qid,role:p.role,number:p.number,source:p.source,revision:p.revision,
      availability:'unknown',stats:{},statsCovered:false,countries:prior.countries||p.countries,
      birthDate:prior.wikidataBirthDate||p.wikidataBirthDate,positionEvidence:prior.positionEvidence||p.positionEvidence};
  });
}
// A club's players for a kickoff: the open squad file plus the players the club season pages
// added (listedBy "wikipedia", kept in the league between roster refreshes). The open file
// alone left them out of every match squad once the app had downloaded it (Sánchez, 2026-12).
function matchSquad(club,roster,previous){
  // Identity is checked against the whole open file: a player it registers at another club
  // has moved there, and the club page that still lists him here lags behind.
  const open=roster.filter(p=>p.club===club),ids=new Set(roster.map(p=>p.id)),items=new Set(roster.map(p=>p.qid).filter(Boolean));
  const added=previous.filter(p=>p.club===club&&p.listedBy==='wikipedia'&&!ids.has(p.id)&&!(p.qid&&items.has(p.qid)));
  const listed=new Set(added.map(p=>p.id));
  return openPlayers(club,[...open,...added],previous).map(p=>listed.has(p.id)?{...p,listedBy:'wikipedia'}:p);
}
function validMatchDate(value){
  return typeof value==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(value)&&value>='2026-07-01'&&value<'2027-07-01'&&
    Number.isFinite(Date.parse(value+'T00:00:00Z'))&&new Date(value+'T00:00:00Z').toISOString().slice(0,10)===value;
}
function scoreObservation(m){
  const day=m.date;
  if(!validMatchDate(day))return null;
  const score=Array.isArray(m.score)?m.score:m.score?.ft;
  const time=typeof m.time==='string'?m.time.match(/^([01]?\d|2[0-3]):([0-5]\d)$/):null;
  const [y,month,d]=day.split('-').map(Number);
  const kickoff=time?leagueTime(y,month-1,d,+time[1],+time[2]):null;
  const finished=Array.isArray(score)&&score.length===2&&score.every(v=>Number.isInteger(v)&&v>=0);
  const state=String(m.status||'').toLowerCase();
  const status=finished?'final':m.postponed||/postpon|suspend|cancel|abandon|rinvi/.test(state)?'postponed':
    /live|in.?play|half.?time/.test(state)?'live':/tba|tbd|unconfirm|pending/.test(state)||m.time&&!time?'unconfirmed':
    time?'scheduled':'roundDate';
  return {day,kickoff,status,score:finished?score:null,kickoffSource:'openfootball'};
}
function openObservations(clubs,doc){
  const rows=new Map();
  for(const m of doc?.matches||[]){
    const home=clubID(clubs,m.team1),away=clubID(clubs,m.team2),entry=scoreObservation(m);
    if(!home||!away||!entry)continue;
    const id=home+'-'+away;
    if(!rows.has(id))rows.set(id,[]);
    rows.get(id).push(entry);
  }
  return rows;
}
function combineObserved(f,updates){
  if(!updates.length)return null;
  if(f.status==='final'&&f.providerID)return f;
  const final=updates.find(o=>o.status==='final');
  if(final){
    const [year,month,day]=final.day.split('-').map(Number);
    const sameMatchday=f.kickoff!=null && f.kickoff>=leagueTime(year,month-1,day,0,0) &&
      f.kickoff<leagueTime(year,month-1,day+1,0,0);
    return {...f,...final,kickoff:final.kickoff??(sameMatchday?f.kickoff:null),formVerifiedAt:null};
  }
  if(['final','live'].includes(f.status))return f;
  const stopped=updates.find(o=>['postponed','live','unconfirmed'].includes(o.status));
  if(stopped)return {...f,...stopped,kickoff:null,score:null};
  const times=updates.filter(o=>o.status==='scheduled'&&o.kickoff!=null);
  if(times.length){
    if(times.some(o=>o.kickoff!==times[0].kickoff))return {...f,status:'unconfirmed',kickoff:null,score:null};
    return {...f,...times[0],score:null};
  }
  // A missing individual kickoff in the round schedule can withdraw this source's
  // own earlier time. A generic round date cannot withdraw another source's time.
  if(updates.some(o=>o.kickoffSource===f.kickoffSource))return {...f,status:'unconfirmed',kickoff:null,score:null};
  return null;
}
function observedFixtures(clubs,base,doc,wiki,now){
  const scores=openObservations(clubs,doc);
  let calendar=[];
  if(wiki){
    // An untouched row must not attest data already stored on the device.
    const blank=base.map(f=>({...f,status:'unconfirmed',providerID:null,kickoff:null,score:null}));
    try{calendar=communityCalendar(clubs,blank,wiki,now)}catch{}
  }
  return base.map((f,i)=>{
    const obs=scores.get(f.home+'-'+f.away)||[],w=calendar[i];
    if(w?.calendarDay)obs.push({day:w.calendarDay,kickoff:w.kickoff,status:w.status,score:w.score,kickoffSource:'calendar'});
    return combineObserved(f,obs);
  });
}
function openFixture(clubs,f,doc,wiki,now){
  return observedFixtures(clubs,[f],doc?.name==='English Premier League 2026/27'?doc:null,wiki,now)[0];
}
function openSchedule(clubs,base,doc,wiki,now){
  const observed=observedFixtures(clubs,base,doc?.name==='English Premier League 2026/27'?doc:null,wiki,now);
  return base.map((f,i)=>observed[i]||f);
}
function publicFixtures(clubs,base,doc,now){
  const observed=observedFixtures(clubs,base,doc,null,now);
  return base.map((f,i)=>observed[i]||f);
}
// Parse the published leaders, including tied rows. Never turn an incomplete
// response, unrelated season or empty table into a replacement for cached data.
// The English season article keeps "Top scorers" (and, once editors add it, "Top
// assists") under "Season statistics", dated by its {{updated}} template.
const englishMonths='january february march april may june july august september october november december'.split(' ');
function englishDate(text){
  const m=/(\d{1,2})\s+([A-Za-z]+)\s+(20\d\d)/.exec(text||'');
  const month=m?englishMonths.indexOf(m[2].toLowerCase())+1:0;
  return m&&month?m[3]+'-'+String(month).padStart(2,'0')+'-'+String(+m[1]).padStart(2,'0'):null;
}
// Table cells of a wikitable row ("| a || b" and "| attrs | value"), header cells left out.
function tableCells(row){
  const cells=[];
  for(const line of row.split(/\r?\n/)){
    if(!/^\|(?![-}+])/.test(line))continue;
    for(const raw of line.slice(1).split('||')){
      let depth=0,cut=-1;
      for(let i=0;i<raw.length;i++){
        const two=raw.slice(i,i+2);
        if(two==='[['||two==='{{'){depth++;i++;continue}
        if((two===']]'||two==='}}')&&depth){depth--;i++;continue}
        if(raw[i]==='|'&&!depth){cut=i;break}
      }
      const attrs=cut>=0?raw.slice(0,cut):'',value=(cut>=0?raw.slice(cut+1):raw).trim();
      cells.push({attrs,value,rowspan:Number(/rowspan\s*=\s*"?(\d+)/i.exec(attrs)?.[1]||1)});
    }
  }
  return cells;
}
function publicLeaders(stat,clubs,players,document){
  const page=document?.query?.pages?.[0],revision=page?.revisions?.[0];
  const text=revision?.slots?.main?.content?.replace(/<!--[\s\S]*?-->/g,'');
  if(!text||!Number.isSafeInteger(revision.revid))throw Error('source');
  const rows=[],seen=new Set();
  function add(name,clubName,count){
    const club=clubID(clubs,clubName.trim()),key=norm(name);
    if(!club||!key||!Number.isInteger(count)||count<1||count>100)throw Error('source');
    const squad=players.filter(p=>p.club===club);
    const exact=squad.filter(p=>[p.en,p.original].some(s=>norm(s)===key));
    const alternatives=exact.length?exact:squad.filter(p=>[p.en,p.original].some(s=>{
      const candidate=norm(s);
      return candidate && Math.min(candidate.length,key.length)>=6 && (candidate.includes(key)||key.includes(candidate));
    }));
    const p=alternatives.length===1?alternatives[0]:null;
    const id=p?.id||'wiki-'+club+'-'+key;
    if(seen.has(id))throw Error('source');
    seen.add(id);rows.push({id,en:p?.en||name,zh:p?.zh||null,ja:p?.ja||null,count});
  }
  if(page.title!=='2026–27 Premier League'||!['goals','assists'].includes(stat))throw Error('source');
  const stats=text.split(/^==\s*Season statistics\s*==[ \t]*$/m)[1]?.split(/^==[^=]/m)[0]||'';
  const through=englishDate(/\{\{\s*updated\s*\|([^{}]*)\}\}/i.exec(stats)?.[1]);
  const heading=stat==='goals'?/^===\s*Top (?:goal)?scorers\s*===[ \t]*$/im:/^===\s*Top assist(?:s|ers|-providers)\s*===[ \t]*$/im;
  const at=heading.exec(stats);
  if(!through||!at)throw Error('source');
  const table=stats.slice(at.index+at[0].length).split(/^\|\}/m)[0];
  // Neighbouring players may share one cell for an equal count or for the same club.
  let count=0,ties=0,team='',teamRows=0;
  for(const row of table.split(/^\|-.*$/m).slice(1)){
    const cells=tableCells(row),index=cells.findIndex(c=>/\[\[/.test(c.value));
    if(index===-1)continue;
    const player=/\[\[([^\]]+)\]\]/.exec(cells[index].value),shared=teamRows>0;
    if(!shared){team=plainName(cells[index+1]?.value||'');teamRows=cells[index+1]?.rowspan||1}
    teamRows--;
    const value=cells[index+(shared?1:2)];
    if(value){
      if(ties>0||!/^\d+$/.test(value.value))throw Error('source');
      count=+value.value;ties=value.rowspan;
    }
    if(!player||!team||ties--<1)throw Error('source');
    add(player[1].split('|').at(-1).replace(/\s*\([^)]*\)$/,'').trim(),team,count);
  }
  if(ties!==0||teamRows!==0)throw Error('source');
  if(!validMatchDate(through)||!rows.length)throw Error('source');
  return {through,revision:revision.revid,rows};
}
const finalStates=new Set(['FT','AET','FT_PEN','AWARDED','WO','WALKOVER']);
// Club season articles on English Wikipedia ("2026–27 Arsenal F.C. season").
const seasonArticle=title=>/^2026–27 .+ season$/.test(String(title||''));
const articleClubs=players=>new Map(players.filter(p=>seasonArticle(p.source)).map(p=>[p.source,p.club]));
// The "Premier League" section of a club season article: its matchboxes
// ({{Football box collapsible}}), one field per parameter.
// Earlier seasons of promoted clubs were in the Championship.
function leagueBoxes(text){
  const head=/^(={2,3})[ \t]*(?:Premier League|(?:EFL |Football League |Sky Bet )?Championship)[ \t]*\1[ \t]*\r?$/im.exec(text);
  if(!head)return [];
  const nextHeading=new RegExp('^={1,'+head[1].length+'}(?!=)','m');
  const section=text.slice(head.index+head[0].length).split(nextHeading,1)[0];
  const boxes=[];
  for(const box of section.matchAll(/\{\{\s*football box(?: collapsible)?[ \t]*\r?\n([\s\S]*?)^\}\}/gim)){
    const fields={};
    for(const field of box[1].matchAll(/^\|[ \t]*(\w+)[ \t]*=[ \t]*([\s\S]*?)(?=^\||$(?![\s\S]))/gm))fields[field[1].toLowerCase()]=field[2].trim();
    boxes.push(fields);
  }
  return boxes;
}
function boxClub(clubs,value){
  const link=/\[\[([^|\]]+)(?:\|([^\]]+))?\]\]/.exec(value||'');
  for(const name of link?[link[1].replace(/ \([^)]*\)$/,''),link[2]||link[1]]:[(value||'').trim()]){
    const id=clubID(clubs,name.trim());
    if(id)return id;
  }
  return null;
}
const boxRound=value=>Number(plainName(value).replace(/^(?:matchday|round|week)\s*/i,''));
const boxScore=value=>/^(\d{1,2})\s*[–−-]\s*(\d{1,2})$/.exec(plainName(value||'').replace(/\s*\(.*\)$/,''));
// English club-season matchboxes list each side's scorers (with own goals under the side they
// counted for). Only use the league section and require the stored final score and round.
function publicMatchReports(clubs,fixtures,players,document){
  const result={},byPair=new Map(fixtures.filter(f=>f.status==='final'&&f.score?.length===2).map(f=>[f.home+'-'+f.away,f]));
  const sourceClubs=articleClubs(players);
  const squads=new Map(clubs.map(c=>[c.id,players.filter(p=>p.club===c.id)]));
  for(const page of document?.query?.pages||[]){
    const revision=page.revisions?.[0],owner=sourceClubs.get(page.title);
    if(!owner||!Number.isSafeInteger(revision?.revid)||typeof revision.slots?.main?.content!=='string')continue;
    const text=revision.slots.main.content.replace(/<!--[\s\S]*?-->/g,'');
    for(const fields of leagueBoxes(text)){
      const home=boxClub(clubs,fields.team1),away=boxClub(clubs,fields.team2);
      const f=byPair.get(home+'-'+away),score=boxScore(fields.score);
      if(!f||![home,away].includes(owner)||boxRound(fields.round)!==f.round||!score||+score[1]!==f.score[0]||+score[2]!==f.score[1])continue;
      const events=[];
      let complete=true;
      for(const [side,club] of [home,away].entries()){
        const goals=goalsInBox(fields['goals'+(side+1)]||'',club,side===0?away:home,squads);
        if(!goals||goals.length!==f.score[side]){complete=false;break}
        events.push(...goals);
      }
      if(!complete||(result[f.id]?.revision||0)>=revision.revid)continue;
      const ref=plainName(fields.report||'').split(/\s/)[0];
      const officialURL=/^https:\/\/(?:www\.)?premierleague\.com\/(?:[^?#\s<>|[\]{}]+\/)*[^?#\s<>|[\]{}]*$/i.test(ref)?ref:null;
      events.sort((a,b)=>a.minute-b.minute||(a.added||0)-(b.added||0));
      result[f.id]={score:f.score,events,article:page.title,revision:revision.revid,officialURL};
    }
  }
  return result;
}
function goalsInBox(field,club,opponent,squads){
  if(!field)return [];
  const events=[];
  for(const item of field.split(/<br\s*\/?\s*>|\r?\n/i).map(v=>v.replace(/<ref\b[^>]*\/>|<ref\b[^>]*>[\s\S]*?<\/ref>/gi,'').replace(/^\s*\*+\s*/,'').trim()).filter(Boolean)){
    const goals=[...item.matchAll(/\{\{\s*goal\s*\|([^{}]+)\}\}/gi)];
    if(!goals.length)continue;
    const before=item.slice(0,item.indexOf('{{')).trim();
    const names=[...before.matchAll(/\[\[([^\]|]+)(?:\|([^\]]*))?\]\]/g)];
    const plain=plainName(before);
    if(names.length>1||!plain)return null;
    const player=names.length?names[0][1].replace(/\s*\([^()]*\)\s*$/,'').trim():plain;
    const shown=names.length?(names[0][2]||player).trim():plain;
    for(const goal of goals){
      const parts=goal[1].split('|').map(v=>v.trim().toLowerCase().replace(/\.$/,''));
      for(let i=0;i<parts.length;i+=2){
        if(!parts[i]&&i===parts.length-1)break;
        const time=/^(\d{1,3})(?:\s*\+\s*(\d{1,2}))?['′]?$/.exec(parts[i]);
        const marker=(parts[i+1]||'').replace(/\./g,'');
        if(!time||+time[1]<1||+time[1]>90||(time[2]&&![45,90].includes(+time[1]))||!['','pen','p','og'].includes(marker))return null;
        const kind=['pen','p'].includes(marker)?'penalty':marker==='og'?'ownGoal':'goal';
        const squad=squads.get(kind==='ownGoal'?opponent:club)||[];
        const exact=squad.filter(p=>[p.original,p.en].some(s=>s&&norm(s)===norm(player)));
        const found=exact.length?(exact.length===1?exact[0]:null):matchPlayer(player,squad)||matchPlayer(shown,squad);
        events.push({club,player,playerID:found?.id??null,minute:+time[1],added:time[2]?+time[2]:null,kind});
      }
    }
  }
  return events;
}
// The results grid of the English season article ("2026–27 Premier League"): one
// |match_HOME_AWAY=score per pairing; |update= dates the last results entered. Dates
// and kickoff times are the schedule's own; this only attests finished scores.
function communityCalendar(clubs,base,wiki,now){
  const page=wiki.query?.pages?.[0], content=page?.revisions?.[0]?.slots?.main?.content;
  if(typeof content!=='string'||page.title!=='2026–27 Premier League')throw Error('source');
  const text=content.replace(/<!--[\s\S]*?-->/g,'').replace(/<ref\b[^>]*\/>|<ref\b[^>]*>[\s\S]*?<\/ref>/gi,'');
  const updated=englishDate(/^\|\s*update\s*=\s*([^\n|]*)$/m.exec(text)?.[1]);
  const codes=new Map();
  for(const m of text.matchAll(/^\|\s*name_([A-Z0-9]{2,4})\s*=\s*(.+)$/gm)){const id=boxClub(clubs,m[2].trim());if(id)codes.set(m[1],id)}
  const mapped=new Map(base.map(f=>[f.home+'-'+f.away,f]));let seen=0;
  for(const m of text.matchAll(/^\|\s*match_([A-Z0-9]{2,4})_([A-Z0-9]{2,4})\s*=[ \t]*(.*)$/gm)){
    const key=codes.get(m[1])+'-'+codes.get(m[2]),f=mapped.get(key);
    if(!f)continue;seen++;
    const score=boxScore(m[3]);
    if(!score||!updated||f.providerID&&f.status==='final')continue;
    // A result entered before the scheduled day was played earlier: date it by the update.
    const calendarDay=validMatchDate(f.day)&&f.day<=updated?f.day:updated;
    if(Date.parse(calendarDay+'T00:00:00Z')/1000>now+3600)continue;
    mapped.set(key,{...f,calendarDay,status:'final',score:[+score[1],+score[2]]});
  }
  if(seen<Math.min(10,base.length))throw Error('source');
  return Array.from(mapped.values());
}
function fixture(clubs,base,raw,observedAt){
  const home=raw.participants?.find(p=>p.meta?.location==='home'),away=raw.participants?.find(p=>p.meta?.location==='away');
  if(!home||!away||clubID(clubs,home.name)!==base.home||clubID(clubs,away.name)!==base.away||raw.league_id!==8)return null;
  const states={1:'NS',2:'INPLAY_1ST_HALF',3:'HT',4:'BREAK',5:'FT',6:'INPLAY_ET',7:'AET',8:'FT_PEN',9:'INPLAY_PENALTIES',10:'POSTPONED',11:'SUSPENDED',12:'CANCELLED',13:'TBA',14:'WO',15:'ABANDONED',16:'DELAYED',17:'AWARDED',18:'INTERRUPTED',19:'AWAITING_UPDATES',20:'DELETED',21:'EXTRA_TIME_BREAK',22:'INPLAY_2ND_HALF',23:'INPLAY_ET_2ND_HALF',25:'PEN_BREAK',26:'PENDING'};
  const code=String(raw.state?.state||raw.state?.developer_name||states[raw.state_id]||'UNKNOWN').toUpperCase();
  const status=finalStates.has(code)?'final':code==='NS'?'scheduled':['TBA','PENDING','UNKNOWN'].includes(code)?'unconfirmed':['POSTP','POSTPONED','CANC','CANCELLED','SUSP','SUSPENDED','ABAN','ABANDONED','DELAYED','DELETED','INTERRUPTED'].includes(code)?'postponed':'live';
  const getGoal=p=>raw.scores?.find(s=>s.description==='CURRENT'&&s.participant_id===p.id)?.score?.goals;
  const score=[getGoal(home),getGoal(away)];
  const kickoff=Number(raw.starting_at_timestamp);
  const played=code==='FT'&&!raw.placeholder&&Number.isFinite(kickoff)&&kickoff>0;
  const attested=played&&score.every(n=>Number.isSafeInteger(n)&&n>=0)&&Number.isFinite(observedAt)&&observedAt>kickoff;
  // The schedule endpoint can omit scores. Retain a previous confirmed FT score
  // only while the fixture, kickoff, state and any returned goals still agree.
  const unchanged=played&&base.status==='final'&&base.providerID===raw.id&&base.seasonID===raw.season_id&&base.kickoff===kickoff&&
    score.every((n,i)=>n==null||n===base.score?.[i])&&Number.isFinite(base.formVerifiedAt);
  const formVerifiedAt=unchanged?Math.min(base.formVerifiedAt,attested?observedAt:Infinity):attested?observedAt:null;
  return {...base,kickoffSource:'sportmonks',providerID:raw.id,seasonID:raw.season_id,homeID:home.id,awayID:away.id,status,kickoff:!raw.placeholder&&status!=='unconfirmed'&&Number.isFinite(kickoff)&&kickoff>0?kickoff:null,score:score.every(Number.isInteger)?score:status==='final'?base.score:null,formVerifiedAt};
}
function schedule(clubs,fixtures,parts,observedAt){
  const byID=new Map(fixtures.map(f=>[f.home+'-'+f.away,f]));
  function visit(node){
    if(Array.isArray(node)){node.forEach(visit);return}if(!node||typeof node!=='object')return;
    if(node.participants && node.starting_at_timestamp){
      const ids=['home','away'].map(loc=>clubID(clubs,node.participants.find(p=>p.meta?.location===loc)?.name));const key=ids.join('-'),base=byID.get(key);
      if(base){const f=fixture(clubs,base,node,observedAt);if(f)byID.set(key,f)}return;
    }
    for(const k of ['stages','rounds','fixtures'])if(node[k])visit(node[k]);
  }
  visit(parts);return Array.from(byID.values());
}
const statisticID={42:'shots',51:'offsides',52:'goals',56:'fouls',57:'saves',78:'tackles',79:'assists',80:'passes',
  83:'red',84:'yellow',86:'onTarget',88:'conceded',98:'crosses',100:'interceptions',108:'dribbleAttempts',
  116:'completed',117:'keyPasses',118:'rating',119:'minutes',122:'longPasses',324:'ownGoals',1535:'conceded'};
const statisticCode={MINUTES_PLAYED:'minutes',MINUTES:'minutes',GOALS:'goals',ASSISTS:'assists',SHOTS_TOTAL:'shots',
  TOTAL_SHOTS:'shots',SHOTS_ON_TARGET:'onTarget',PASSES:'passes',TOTAL_PASSES:'passes',ACCURATE_PASSES:'completed',
  SUCCESSFUL_PASSES:'completed',TACKLES:'tackles',FOULS:'fouls',FOULS_COMMITTED:'fouls',YELLOWCARDS:'yellow',
  YELLOW_CARDS:'yellow',REDCARDS:'red',RED_CARDS:'red',SAVES:'saves',RATING:'rating',GOALS_CONCEDED:'conceded',
  GOALKEEPER_GOALS_CONCEDED:'conceded',INTERCEPTIONS:'interceptions',OWN_GOALS:'ownGoals',OFFSIDES:'offsides',
  TOTAL_CROSSES:'crosses',DRIBBLE_ATTEMPTS:'dribbleAttempts',KEY_PASSES:'keyPasses',LONG_BALLS:'longPasses'};
function stats(details,season=false){
  const out={};
  for(const item of details||[]){
    const key=item.type?.developer_name||String(item.type?.code||'').toUpperCase().replace(/-/g,'_');
    const name=statisticID[item.type_id]||statisticCode[key];
    if(!name)continue;
    // Season counts have value.total. The rating is an average; fixture details have data.value.
    const raw=season?(name==='rating'?item.value?.average:item.value?.total):(item.data?.value??item.value);
    if(typeof raw!=='number'&&!(typeof raw==='string'&&raw.trim()!==''))continue;
    const value=Number(raw);
    if(!Number.isFinite(value)||value<0||(name==='rating'?value>10:!Number.isSafeInteger(value)))continue;
    out[name]=value;
  }
  return out;
}
function availability(entry){
  const type=entry?.type||entry?.sideline?.type||{}, label=[type.developer_name,type.name,entry?.description].join(' ').toLowerCase();
  if(/suspens|suspend|red.card|yellow.card|ban[n_ ]/.test(label))return 'suspended';
  if(/doubt|uncertain|questionable/.test(label))return 'doubtful';
  return 'out';
}
function squad(club,rows,unavailable,base,seasonID,checkedAt=Date.now()/1000){
  if(!Array.isArray(rows)||!Array.isArray(unavailable))throw Error('coverage');
  const candidates=base.filter(p=>p.club===club);
  const registered=new Map(base.filter(p=>p.providerID!=null).map(p=>[p.providerID,p]));
  for(const p of candidates)if(p.providerID!=null)registered.set(p.providerID,p);
  function boundary(value,end){
    if(!value)return end?Infinity:-Infinity;
    if(/^\d{4}-\d{2}-\d{2}$/.test(value)){
      const [y,m,d]=value.split('-').map(Number);
      return leagueTime(y,m-1,d,end?23:0,end?59:0)+(end?59.999:0);
    }
    const timestamp=String(value).replace(' ','T');
    return Date.parse(/^\d{4}-\d\d-\d\dT\d\d:\d\d(:\d\d(\.\d+)?)?$/.test(timestamp)?timestamp+'Z':timestamp)/1000;
  }
  const out=rows.filter(r=>r.player&&r.player_id&&boundary(r.start,false)<=checkedAt&&boundary(r.end,true)>=checkedAt).map(r=>{
    const player=r.player, names=[player.name,player.display_name,player.common_name,[player.firstname,player.lastname].filter(Boolean).join(' ')].filter(Boolean);
    let existing=registered.get(r.player_id);
    if(!existing){
      const matches=candidates.filter(p=>names.some(n=>[p.en,p.original].some(x=>x&&norm(n)===norm(x))));
      if(matches.length===1)existing=matches[0];
    }
    const abs=unavailable.find(a=>Number(a.player_id??a.sideline?.player_id)===r.player_id);
    const seasons=player.statistics?.filter(s=>s.season_id===seasonID)||[];
    const season=seasons.find(s=>s.team_id!=null&&s.team_id===r.team_id)||
      (seasons.length===1&&seasons[0].team_id==null?seasons[0]:null);
    let nationality=existing?.providerNationality??null;
    // country is a separate provider relation. Only use the included nationality.
    if('nationality' in player){
      const n=player.nationality;
      const iso=typeof n?.iso2==='string'&&/^[a-z]{2}$/i.test(n.iso2)?n.iso2.toUpperCase():null;
      nationality=n?.name||iso ? {iso2:iso,name:n.name||iso}:null;
    }
    const providerBirthDate='date_of_birth' in player?birthDate(player.date_of_birth):existing?.providerBirthDate??null;
    const birthday=providerBirthDate??existing?.wikidataBirthDate??null;
    const providerPosition=registeredPosition(r,player,existing?.club===club?existing.providerPosition:null);
    return withProfile({...(existing||{}),id:existing?.id||'sm-'+r.player_id,club,providerID:r.player_id,en:existing?.en||player.display_name||player.name||names[0],original:player.name||names[0],zh:existing?.zh||null,ja:existing?.ja||null,number:r.jersey_number??(existing?.club===club?existing.number:null)??null,role:roles[r.position_id]||roles[player.position_id]||existing?.role||'UNK',availability:abs?availability(abs):'available',availabilityUpdatedAt:checkedAt,stats:stats(season?.details,true),recent:existing?.club===club?existing.recent:null,statsCovered:Array.isArray(player.statistics),reason:abs?.type?.name||abs?.sideline?.type?.name||null,providerNationality:nationality,providerPosition,birthDate:birthday,providerBirthDate});
  });
  return Array.from(new Map(out.map(p=>[p.providerID,p])).values());
}
function report(f,raw,players){
  if(!Array.isArray(raw.lineups)||!raw.lineups.length)return [];
  const on=new Map(),off=new Map(),discipline=new Map(),seen=new Set();
  for(const e of (raw.events||[]).slice().sort((a,b)=>(a.sort_order??0)-(b.sort_order??0))){
    if(e.id!=null){if(seen.has(e.id))continue;seen.add(e.id)}
    if(e.type_id===18){
      on.set(e.player_id,e);off.set(e.related_player_id,e);continue;
    }
    if(![19,20,21].includes(e.type_id)||!e.player_id)continue;
    const cards=discipline.get(e.player_id)||{yellow:0,red:0};
    if(e.type_id===19)cards.yellow++;
    else{
      if(e.type_id===21)cards.yellow=Math.max(2,cards.yellow+1);
      cards.red=1;cards.dismissal=e;
    }
    discipline.set(e.player_id,cards);
  }
  return raw.lineups.filter(l=>l.player_id&&[f.homeID,f.awayID].includes(l.team_id)).map(l=>{
    const club=l.team_id===f.homeID?f.home:f.away;const known=players.find(p=>p.providerID===l.player_id)||players.find(p=>p.club===club&&norm(p.original||p.en)===norm(l.player_name));
    const values=stats(l.details),started=l.type_id===11;
    const entered=on.get(l.player_id),left=off.get(l.player_id),cards=discipline.get(l.player_id);
    if(cards?.yellow && values.yellow==null)values.yellow=cards.yellow;
    if(cards?.red && values.red==null)values.red=cards.red;
    const time=e=>e&&Number.isInteger(e.minute)?60*(e.minute+(e.extra_minute||0)):null;
    const appeared=started||!!entered||values.minutes>0?true:values.minutes===0?false:null;
    return {id:known?.id||'sm-'+l.player_id,club,number:l.jersey_number??known?.number??null,en:known?.en||l.player_name||String(l.player_id),zh:known?.zh||null,zhHant:known?.zhHant,ja:known?.ja||null,role:roles[l.position_id]||known?.role||'',stats:values,started,appeared,entered:started?0:time(entered),exited:time(left||(appeared&&cards?.dismissal))};
  });
}
function form(players,history){
  const result=new Map();
  for(const [i,rows] of history.entries())for(const p of rows){
    if(!Number.isFinite(p.stats?.minutes)||p.stats.minutes<0)continue;
    const w=.84**i, target=result.get(p.id)||{ratings:0,ratingSum:0,workloadMinutes:0};
    target.workloadMinutes+=p.stats.minutes;
    for(const [key,value] of Object.entries(p.stats)){
      if(key==='rating'){target.ratingSum+=w*value*p.stats.minutes;target.ratings+=w*p.stats.minutes}
      else target[key]=(target[key]||0)+w*value;
    }result.set(p.id,target);
  }
  return players.map(p=>{const values=result.get(p.id);if(!values)return withProfile({...p,recent:{}});
    const {ratingSum,ratings,...recent}=values;if(ratings)recent.rating=ratingSum/ratings;
    return withProfile({...p,recent});
  });
}
// Keep season/recent skills league-only. The separate, dated workload also includes
// a club's other competitions visible on this subscription.
function matchProfiles(players,league,clubGames,teamID,cutoff){
  const inWindow=t=>Number.isFinite(t)&&t>0&&t<cutoff&&t>=cutoff-14*86400;
  const validMinutes=m=>Number.isFinite(m)&&m>=0&&m<=150;
  const hasClubFeed=Array.isArray(clubGames);
  const clubs=new Map();
  if(hasClubFeed)for(const f of clubGames){
    if(Number.isInteger(f.id)&&f.participants?.some(p=>p.id===teamID))clubs.set(f.id,f);
  }
  const played=f=>{
    const code=f.state?.state||f.state?.developer_name;
    const finished=Number.isInteger(f.state_id)?[5,7,8].includes(f.state_id):
      ['FT','AET','FT_PEN','AFTER_EXTRA_TIME','FULL_TIME','FULL_TIME_PENALTIES'].includes(code);
    return finished&&!f.placeholder&&Number.isFinite(f.starting_at_timestamp)&&f.starting_at_timestamp>0&&f.starting_at_timestamp<cutoff;
  };
  const leagueGames=league.filter(f=>f.status==='final'&&Number.isFinite(f.kickoff)&&f.kickoff>0&&f.kickoff<cutoff&&
    (!clubs.has(f.providerID)||played(clubs.get(f.providerID))))
    .slice().sort((a,b)=>b.kickoff-a.kickoff);
  const uniqueGames=new Map();
  for(const f of leagueGames){
    const id=f.providerID?'sm:'+f.providerID:'league:'+f.fixtureID;
    if(!uniqueGames.has(id))uniqueGames.set(id,f);
  }
  const recent=form(players,Array.from(uniqueGames.values()).slice(0,5).map(f=>f.rows));
  const minutesByMatch=new Map();
  const register=(id,kickoff)=>{
    if(!minutesByMatch.has(id))minutesByMatch.set(id,{kickoff,players:new Map()});
    return minutesByMatch.get(id).players;
  };
  for(const [id,f] of uniqueGames){
    if(!inWindow(f.kickoff))continue;
    const minutes=register(id,f.kickoff);
    for(const row of f.rows)if(validMinutes(row.stats?.minutes))minutes.set(row.id,row.stats.minutes);
  }
  const byProvider=new Map(players.filter(p=>p.providerID!=null).map(p=>[p.providerID,p.id]));
  for(const f of clubs.values()){
    const kickoff=f.starting_at_timestamp;
    if(!played(f)||!inWindow(kickoff))continue;
    const id='sm:'+f.id,minutes=register(id,kickoff);
    minutesByMatch.get(id).kickoff=kickoff;
    for(const row of f.lineups||[]){
      if(row.team_id!==teamID||!byProvider.has(row.player_id))continue;
      const value=stats(row.details).minutes;
      if(validMinutes(value))minutes.set(byProvider.get(row.player_id),value);
    }
  }
  return recent.map(p=>{
    const observed=new Map();
    // On a failed club request retain dated evidence from the previous successful
    // query (cup games included). A successful response supersedes that query.
    for(const a of p.recentAppearances||[]){
      const verified=minutesByMatch.get(a.fixtureID);
      if((!hasClubFeed||verified||(a.club&&a.club!==p.club))&&a.fixtureID&&inWindow(a.kickoff)&&validMinutes(a.minutes))
        observed.set(a.fixtureID,verified?{...a,kickoff:verified.kickoff}:a);
    }
    for(const [fixtureID,f] of minutesByMatch){
      if(f.players.has(p.id))observed.set(fixtureID,{fixtureID,club:p.club,kickoff:f.kickoff,minutes:f.players.get(p.id)});
    }
    const hasCachedExtras=!hasClubFeed&&Array.from(observed.keys()).some(id=>!minutesByMatch.has(id));
    const entries=Array.from(observed.values()).sort((a,b)=>b.kickoff-a.kickoff);
    const expected=new Set([...minutesByMatch.keys(),...observed.keys()]).size;
    return {...p,recentAppearances:entries.length?entries:null,recentAppearanceFixtures:expected,
      recentAppearanceScope:hasClubFeed?'club':hasCachedExtras?'clubCache':'league'};
  });
}
function selection(raw,teamID,players){
  const detail=raw.formations?.find(r=>r.participant_id===teamID);
  const shape=Engine.formations.includes(detail?.formation)?detail.formation:'4-3-3';
  const announced=(raw.lineups||[]).filter(r=>r.team_id===teamID&&r.type_id===11)
    .sort((a,b)=>(a.formation_position??99)-(b.formation_position??99))
    .map(r=>players.find(p=>p.providerID===r.player_id)?.id);
  const ids=Engine.lineup(players,shape,announced.length===11?announced:null);
  const substitutes=(raw.lineups||[]).filter(r=>r.team_id===teamID&&r.type_id===12).map(r=>players.find(p=>p.providerID===r.player_id)).filter(p=>p&&p.number&&!ids.includes(p.id)&&!['out','suspended'].includes(p.availability));
  return {shape,ids,bench:substitutes.length?Array.from(new Map(substitutes.map(p=>[p.number,p.id])).values()).slice(0,9):null};
}
function officialTable(clubs,rows){
  return rows.map(r=>{
    const club=clubID(clubs,r.participant?.name);if(!club)return null;
    const ids={129:'OVERALL_MATCHES',130:'OVERALL_WINS',131:'OVERALL_DRAWS',132:'OVERALL_LOST',133:'OVERALL_GOALS_FOR',134:'OVERALL_CONCEDED'};
    const v={};for(const d of r.details||[])v[String(d.type?.developer_name||ids[d.type_id]||d.type?.code||'').toUpperCase().replace(/-/g,'_')]=d.value;
    const pick=(...names)=>names.map(k=>v[k]).find(x=>typeof x==='number')??null;
    const gf=pick('OVERALL_GOALS_FOR','GOALS_FOR'),ga=pick('OVERALL_CONCEDED','OVERALL_GOALS_AGAINST','GOALS_AGAINST');
    return {club,rank:r.position,pts:r.points,gp:pick('OVERALL_MATCHES','OVERALL_MATCHES_PLAYED','MATCHES_PLAYED'),w:pick('OVERALL_WINS','OVERALL_WON','WON'),d:pick('OVERALL_DRAWS','OVERALL_DRAW','OVERALL_DRAWN','DRAW'),l:pick('OVERALL_LOST','LOST'),gf,ga,gd:gf!=null&&ga!=null?gf-ga:null,form:(r.form||[]).slice().sort((a,b)=>a.sort_order-b.sort_order).slice(-5).map(x=>x.form).join('')};
  }).filter(Boolean).sort((a,b)=>a.rank-b.rank);
}
function kits(raw,f){
  return ['home','away'].map((loc,i)=>{
    const row=raw.metadata?.find(r=>r.type_id===161+i||r.values?.location===loc);
    const value=row?.values||row?.value;
    const hex=typeof value?.kit==='string'?value.kit.split(',')[0].trim():null;
    return typeof hex==='string'&&/^#?[0-9a-f]{6}$/i.test(hex)?hex.replace('#',''):null;
  });
}
let formModel=null,formTraining=null;
function configureTeamForm(prior,training){
  formModel=prior;
  formTraining=training&&Array.isArray(training.fixtureIDs)?{...training,ids:new Set(training.fixtureIDs)}:null;
  return true;
}
// Positive defence means more goals conceded than the fitted model expected.
// Use only FT scores observed by this client; a public or awarded result has no verification stamp.
function teamForm(f,fixtures,clubs,asOf,season){
  const neutral=()=>({attack:0,defence:0,games:0}),sides=[f.home,f.away];
  const cutoff=Math.min(f.kickoff,asOf),training=formTraining,m=formModel;
  if(!Number.isFinite(cutoff)||!Number.isSafeInteger(f.seasonID)||training?.season!==season||
     !Number.isFinite(training?.throughUTC)||cutoff<=training.throughUTC||!m?.teams||
     !Number.isFinite(m.base)||!Number.isFinite(m.home))return sides.map(neutral);
  const official=new Map(clubs.map(c=>[c.id,c.official]));
  const seen=new Set();
  const finals=fixtures.filter(g=>g.status==='final'&&g.seasonID===f.seasonID&&Number.isSafeInteger(g.providerID)&&
    (sides.includes(g.home)||sides.includes(g.away))&&g.home!==g.away&&g.id!==f.id&&g.providerID!==f.providerID&&
    !(g.home===f.home&&g.away===f.away)&&!training.ids.has(g.id)&&
    Number.isFinite(g.kickoff)&&g.kickoff>=training.throughUTC&&g.kickoff<cutoff&&
    Number.isFinite(g.formVerifiedAt)&&g.formVerifiedAt>g.kickoff&&g.formVerifiedAt<=cutoff&&
    Array.isArray(g.score)&&g.score.length===2&&g.score.every(n=>Number.isSafeInteger(n)&&n>=0))
    .sort((a,b)=>b.formVerifiedAt-a.formVerifiedAt)
    .filter(g=>{if(seen.has(g.providerID))return false;seen.add(g.providerID);return true})
    .sort((a,b)=>b.kickoff-a.kickoff);
  return sides.map(team=>{
    let gf=0,ga=0,expectedFor=0,expectedAgainst=0,games=0;
    for(const g of finals){
      const home=g.home===team;
      if(!home&&g.away!==team)continue;
      const h=m.teams[official.get(g.home)],a=m.teams[official.get(g.away)];
      if(!Array.isArray(h)||h.length!==2||!Array.isArray(a)||a.length!==2||![...h,...a].every(Number.isFinite))continue;
      const homeGoals=Math.exp(m.base+m.home+h[0]+a[1]),awayGoals=Math.exp(m.base+a[0]+h[1]);
      const weight=2**(-(f.kickoff-g.kickoff)/(86400*56));
      gf+=weight*g.score[home?0:1];ga+=weight*g.score[home?1:0];
      expectedFor+=weight*(home?homeGoals:awayGoals);expectedAgainst+=weight*(home?awayGoals:homeGoals);
      if(++games===10)break;
    }
    const adjust=(observed,expected)=>Math.max(-.10,Math.min(.10,Math.log((12+observed)/(12+expected))));
    // Current run: consecutive wins (positive) or losses (negative), most recent first.
    let run=0;
    for(const g of finals){
      const home=g.home===team;if(!home&&g.away!==team)continue;
      const r=Math.sign(g.score[home?0:1]-g.score[home?1:0]);
      if(r===0||run&&Math.sign(run)!==r)break;run+=r;
    }
    return {attack:adjust(gf,expectedFor),defence:adjust(ga,expectedAgainst),games,run};
  });
}
const nameTokens=s=>String(s||'').normalize('NFD').replace(/[̀-ͯ]/g,'').toLowerCase()
  .replace(/ø/g,'o').replace(/ß/g,'ss').replace(/ı/g,'i').replace(/[^a-z0-9 ]/g,' ').split(/\s+/).filter(Boolean);
function matchPlayer(name,candidates){
  const tokens=nameTokens(name),full=tokens.join('');
  if(!tokens.length)return null;
  const names=p=>[p.en,p.original].filter(Boolean).map(nameTokens);
  const unique=list=>list.length===1?list[0]:null;
  const exact=candidates.filter(p=>names(p).some(t=>t.join('')===full));
  if(exact.length)return unique(exact);
  const ends=candidates.filter(p=>names(p).some(t=>t.length&&t.at(-1)===tokens.at(-1)&&(tokens.length===1||t.length===1||t[0]===tokens[0]||t[0][0]===tokens[0][0])));
  if(ends.length)return unique(ends);
  const overlap=candidates.map(p=>({p,score:Math.max(...names(p).map(t=>{const set=new Set(t);const hit=tokens.filter(x=>set.has(x)&&x.length>2).length;return hit/Math.max(tokens.length,t.length)}))}))
    .filter(x=>x.score>=.5).sort((a,b)=>b.score-a.score);
  return overlap.length&&(overlap.length===1||overlap[0].score>overlap[1].score)?overlap[0].p:null;
}
function wikiPages(document){
  return (document?.query?.pages||[]).map(page=>({title:page.title,revision:page.revisions?.[0]?.revid,
    text:String(page.revisions?.[0]?.slots?.main?.content||'').replace(/<!--[\s\S]*?-->/g,'')})).filter(p=>p.text);
}
function templateBlock(text,name){
  const start=text.search(new RegExp('\\{\\{\\s*'+name,'i'));
  if(start<0)return null;
  let depth=0;
  for(let i=start;i<text.length-1;i++){
    if(text[i]==='{'&&text[i+1]==='{'){depth++;i++}
    else if(text[i]==='}'&&text[i+1]==='}'){depth--;i++;if(!depth)return text.slice(start,i+1)}
  }
  return null;
}
const plainName=value=>String(value||'').replace(/\[\[(?:[^|\]]*\|)?([^\]]+)\]\]/g,'$1').replace(/<ref[\s\S]*?(<\/ref>|\/>)/g,'').replace(/''+/g,'').trim();
const linkTitle=value=>/\[\[([^|\]#]+)/.exec(String(value||''))?.[1].trim()||null;
// Who left during the season by the club page's transfer tables: the last table that
// names a player decides, so a loan out after a loan return counts as gone.
function transferStates(text){
  const states=new Map();
  let mode=null;
  for(const line of text.split('\n')){
    const head=/^(={2,4})\s*(.*?)\s*\1\s*$/.exec(line);
    if(head){mode=/\bout\b|\bdepartures?\b|\breleased\b/i.test(head[2])?'out':/\bin\b|\barrivals?\b/i.test(head[2])?'in':null;continue}
    if(!mode||!/^\s*\|/.test(line))continue;
    for(const m of line.matchAll(/\[\[([^\]]+)\]\]/g)){
      const name=plainName('[['+m[1]+']]');
      if(/^(File:|Image:)/i.test(name))continue;
      states.set(nameTokens(name).join(''),mode);
    }
  }
  return states;
}
// Squad and appearance tables of an English club season article: rows with a position
// cell (GK, DF, MF, FW) followed by one linked player. The first number cell before the
// position is the squad number; the cell after the player is the Premier League column
// ("apps" or "starts+subs" in most club articles). Italic or daggered names left the club.
const lineOfPosition={GK:'GK',DF:'DF',CB:'DF',LB:'DF',RB:'DF',LWB:'DF',RWB:'DF',FB:'DF',WB:'DF',MF:'MF',DM:'MF',CM:'MF',LM:'MF',RM:'MF',AM:'MF',CAM:'MF',CDM:'MF',
  FW:'FW',LW:'FW',RW:'FW',CF:'FW',ST:'FW',SS:'FW',W:'FW'};
const positionOf=value=>lineOfPosition[plainName(value).replace(/^\{\{[^{}|]*\|([^{}|]+)\}\}$/,'$1').trim().toUpperCase()]||null;
function squadTableRows(text){
  const rows=[];
  const sections=text.split(/^(?=={2,5}[^=])/m).filter(s=>/^={2,4}\s*(?:[^=\n]*squad|appearances|statistics|overall)[^=\n]*={2,4}/i.test(s));
  for(const section of sections){
    let apps=null;
    for(const row of section.split(/^\|-.*$/m)){
      // A column header naming the league marks where its numbers start.
      const headers=[...row.matchAll(/^!(.*)$/gm)].flatMap(m=>m[1].split('!!'));
      if(headers.some(h=>/premier league|championship/i.test(h)||/^league$/i.test(plainName(h.split('|').at(-1)))))apps=true;
      const cells=tableCells(row.replace(/\{\{\s*sortname\s*\|([^|{}]+)\|([^|{}]+)((?:\|[^{}]*)?)\}\}/gi,(_,first,last,rest)=>{
        const dab=/\|\s*dab\s*=\s*([^|]+)/.exec(rest)?.[1].trim();
        return '[['+first.trim()+' '+last.trim()+(dab?' ('+dab+')':'')+'|'+first.trim()+' '+last.trim()+']]';
      }));
      const pos=cells.findIndex(c=>positionOf(c.value));
      if(pos<0)continue;
      // The player is the linked cell beside the position: after it (No., Pos., Player) or
      // before it (No., Player, Pos.).
      // Templates (flags, footnotes naming a birthplace) are left out of the search.
      const bare=i=>{let v=cells[i]?.value||'',last;do{last=v;v=v.replace(/\{\{[^{}]*\}\}/g,'')}while(v!==last);return v};
      const linked=i=>i>=0&&/\[\[[^\]]+\]\]/.test(bare(i));
      // Two cells away only across a flag (No., Player, Nat., Pos.) or a squad number (Pos., No., Player).
      const at=linked(pos+1)?pos+1:linked(pos-1)?pos-1:
        linked(pos-2)&&!plainName(bare(pos-1))?pos-2:linked(pos+2)&&/^\d{1,2}\**$/.test(plainName(cells[pos+1]?.value||''))?pos+2:-1;
      if(at<0)continue;
      const link=/\[\[([^\]]+)\]\]/.exec(bare(at));
      const target=link[1].split('|')[0].trim(),shown=(link[1].split('|')[1]||target).replace(/\s*\([^)]*\)$/,'').trim();
      if(/^(File:|Image:)|\((association football|sport|sports)\)|^captain/i.test(target))continue;
      const name=target.replace(/\s*\([^)]*\)$/,'').trim();
      const left=/''\s*(?:\{\{[^{}]*\}\}\s*)*\[\[|†|\{\{\s*(?:dagger|†)/i.test(cells[at].value);
      const number=cells.slice(0,Math.min(pos,at)).map(c=>plainName(c.value).replace(/\*+$/,'')).find(v=>/^\d{1,2}$/.test(v));
      const count=/^(\d+)(?:\s*\+\s*(\d+)|\s*\((\d+)\))?$/.exec(plainName(cells[Math.max(pos,at)+1]?.value||''));
      rows.push({name,shown,title:target,number:number?+number:null,role:positionOf(cells[pos].value),
        left,starts:apps&&count?+count[1]:null,subs:apps&&count?+(count[2]||count[3]||0):null});
    }
  }
  return rows;
}
// Players the open squad file misses, from the English club season pages the app already
// reads (squad and appearance tables). Players who left (italic, dagger, or a transfer out
// as the last move) are skipped. Rows come back in the open squad file's shape
// (publicPlayers), with the linked article title so the caller can look up the Wikidata item.
function wikiSquadRows(clubs,players,english){
  const sourceClubs=articleClubs(players);
  const listed=new Map(clubs.map(c=>[c.id,players.filter(p=>p.club===c.id&&p.listedBy!=='wikipedia')]));
  const rows=[];
  for(const page of wikiPages(english)){
    const club=sourceClubs.get(page.title),official=clubs.find(c=>c.id===club);
    if(!club||!official)continue;
    const gone=transferStates(page.text),seen=new Set();
    const text=page.text.replace(/<ref[^>]*\/>/g,'').replace(/<ref[\s\S]*?<\/ref>/g,'');
    for(const r of squadTableRows(text)){
      const keys=[r.name,r.shown].map(n=>nameTokens(n).join('')).filter(Boolean);
      if(r.left||!keys.length||keys.some(k=>seen.has(k)||gone.get(k)==='out'))continue;
      keys.forEach(k=>seen.add(k));
      if([r.name,r.shown].some(n=>matchPlayer(n,listed.get(club)||[])))continue;
      const apps=r.starts==null?null:r.starts+r.subs;
      rows.push({club:official.en,name:r.name,title:r.title,number:r.number,role:r.role,apps,source:page.title,revision:String(page.revision??'')});
    }
  }
  return rows;
}
// Turns wikiSquadRows into roster players (listedBy "wikipedia"), replacing the earlier ones.
// items maps a linked article title to its Wikidata item (an unlinked or missing article has
// none). A player the open squad file lists at any club, by item, is already there (another
// spelling, or a club page that lags behind a move).
function wikiSquadPlayers(clubs,players,rows,items){
  const open=players.filter(p=>p.listedBy!=='wikipedia'),previous=players.filter(p=>p.listedBy==='wikipedia');
  // Without the item lookup a linked name can't be told apart from a listed player under
  // another spelling (Mxit'aryan, Mkhitaryan): keep the earlier additions then.
  if(!items)return players;
  const known=new Set(open.map(p=>p.qid).filter(Boolean));
  const keep=rows.map(r=>({...r,qid:/^Q[1-9]\d*$/.test(items[r.title]||'')?items[r.title]:null})).filter(r=>!r.qid||!known.has(r.qid));
  const added=publicPlayers(clubs,keep,{},previous).map(p=>({...p,listedBy:'wikipedia'}));
  return [...open,...added];
}
// Top-level "|" splits of a template body (links and nested templates keep theirs).
function templateArgs(body){
  const out=[];let depth=0,cur='';
  for(let i=0;i<body.length;i++){
    const two=body.slice(i,i+2);
    if(two==='[['||two==='{{'){depth++;cur+=two;i++;continue}
    if((two===']]'||two==='}}')&&depth){depth--;cur+=two;i++;continue}
    if(body[i]==='|'&&!depth){out.push(cur.trim());cur='';continue}
    cur+=body[i];
  }
  out.push(cur.trim());
  return out;
}
// {{Extended football squad player}} (or {{Efs player}}) rows of "Appearances and goals":
// the first positional pair is the league's appearances ("starts+subs") and goals.
function englishAppearances(text){
  const head=/^={2,4}\s*Appearances(?: and goals)?\s*={2,4}[ \t]*$/im.exec(text);
  if(!head)return [];
  const section=text.slice(head.index+head[0].length).split(/^={2,3}[^=]/m,1)[0];
  const rows=[];
  for(const m of section.matchAll(/\{\{\s*(?:Extended football squad player|Efs player)\s*\|/gi)){
    const whole=templateBlock(section.slice(m.index),'(?:Extended football squad player|Efs player)');
    if(!whole)continue;
    const parts=templateArgs(whole.slice(whole.indexOf('|')+1,-2));
    const named=Object.fromEntries(parts.filter(x=>/^\w+\s*=/.test(x)).map(x=>{const k=x.indexOf('=');return [x.slice(0,k).trim().toLowerCase(),x.slice(k+1).trim()]}));
    const positional=parts.filter(x=>!/^\w+\s*=/.test(x));
    const apps=/^(\d+)(?:\s*\+\s*(\d+))?$/.exec(positional[0]||'');
    if(!named.name||!apps)continue;
    const link=/\[\[([^\]]+)\]\]/.exec(named.name);
    const name=link?link[1].split('|')[0].replace(/\s*\([^)]*\)$/,'').trim():plainName(named.name);
    rows.push({name,shown:plainName(named.name),starts:Number(apps[1]),subs:Number(apps[2]||0),goals:Number(positional[1])});
  }
  return rows;
}
// One club season article: league appearances by player (starts where the table splits
// them), goals and cards from the club's own league matchboxes. Keyed by player id.
function clubSeasonStatistics(clubs,club,squad,text){
  const out={};
  for(const r of [...squadTableRows(text).filter(r=>r.starts!=null),...englishAppearances(text)]){
    const p=matchPlayer(r.name,squad)||(r.shown&&matchPlayer(r.shown,squad));
    if(!p||out[p.id])continue;
    const games=r.starts+r.subs;
    out[p.id]={games,starts:Math.min(r.starts,games),goals:0,yellow:0,red:0};
  }
  if(!Object.keys(out).length)return out;
  // Goals and cards from this club's own matchboxes (the other side's are on its page).
  for(const fields of leagueBoxes(text)){
    const home=boxClub(clubs,fields.team1),away=boxClub(clubs,fields.team2);
    const side=home===club?1:away===club?2:0;
    if(!side||!boxScore(fields.score))continue;
    for(const line of String(fields['goals'+side]||'').split(/<br\s*\/?\s*>|\r?\n/i)){
      const first=line.indexOf('{{');
      if(first<0)continue;
      const link=/\[\[([^\]|]+)(?:\|([^\]]*))?\]\]/.exec(line.slice(0,first));
      const name=link?link[1].replace(/\s*\([^()]*\)\s*$/,''):plainName(line.slice(0,first).replace(/^\s*\*+/,''));
      const p=name&&(matchPlayer(name,squad)||(link?.[2]&&matchPlayer(link[2],squad)));
      const entry=p&&out[p.id];
      if(!entry)continue;
      for(const g of line.matchAll(/\{\{\s*goal\s*\|([^{}]+)\}\}/gi)){
        const parts=g[1].split('|').map(v=>v.trim().toLowerCase().replace(/\./g,''));
        for(let i=0;i<parts.length;i+=2)if(parts[i]&&parts[i+1]!=='og')entry.goals++;
      }
      for(const c of line.matchAll(/\{\{\s*(yel|yellow card|sent\s?off|red card)\s*\|([^{}]+)\}\}/gi)){
        const kind=c[1].toLowerCase(),args=c[2].split('|').map(x=>x.trim());
        if(kind==='yel'||kind==='yellow card')entry.yellow++;
        else if(kind==='red card'||!args[0]||args[0]==='0')entry.red++;
        else{entry.yellow++;entry.red++}
      }
    }
  }
  return out;
}
// Season player statistics from the English club season articles (the pages already
// downloaded for match reports), assists from the published leaders. Rows are matched to
// the registered squads by club and name. Minutes are estimated from starts and appearances.
function publicPlayerStats(clubs,players,pages,more,leaders,season){
  const sourceClubs=articleClubs(players);
  const byClub=new Map(clubs.map(c=>[c.id,players.filter(p=>p.club===c.id)]));
  const out={},role=new Map(players.map(p=>[p.id,p.role]));
  const revisions={},done=new Set();
  for(const page of [...wikiPages(pages),...wikiPages(more)]){
    const club=sourceClubs.get(page.title);
    if(!club||done.has(page.title))continue;
    done.add(page.title);
    const rows=clubSeasonStatistics(clubs,club,byClub.get(club)||[],page.text);
    if(!Object.keys(rows).length)continue;
    revisions[page.title]=page.revision;
    for(const [id,r] of Object.entries(rows))out[id]??={source:'wikipedia',season,...r,conceded:null};
  }
  for(const [id,entry] of Object.entries(out))if(role.get(id)==='GK'){entry.goals=0}
  for(const row of leaders?.assists?.rows||[])if(out[row.id]&&Number.isInteger(row.count))out[row.id].assists=row.count;
  for(const entry of Object.values(out)){
    entry.minutes=Number.isFinite(entry.starts)?entry.starts*84+(entry.games-entry.starts)*22:entry.games*72;
    entry.minutesEstimated=true;
  }
  // League role baselines turn goal involvement into a comparable rating, so a
  // league-average player keeps the engine's defaults.
  const groups={};
  for(const [id,r] of Object.entries(out)){
    if(r.minutes<450||role.get(id)==='GK')continue;
    const v=90*((r.goals||0)+(r.assists||0))/r.minutes,g=groups[role.get(id)]??={m:0,s:0,q:0};
    g.m+=r.minutes;g.s+=v*r.minutes;g.q+=v*v*r.minutes;
  }
  for(const [id,r] of Object.entries(out)){
    const g=groups[role.get(id)];
    if(!g||!g.m||r.minutes<=0){r.involvement=0;continue}
    const mu=g.s/g.m,sd=Math.sqrt(Math.max(1e-4,g.q/g.m-mu*mu));
    // Few minutes carry little evidence: shrink towards average.
    const weight=r.minutes/(r.minutes+600);
    r.involvement=+Math.max(-3,Math.min(3,weight*(90*((r.goals||0)+(r.assists||0))/r.minutes-mu)/sd)).toFixed(3);
  }
  const matched=Object.keys(out).length;
  if(!matched)throw Error('source');
  return {season,players:out,matched,revisions};
}
// Assist leaders from several channels at once. Each source gives a dated board of
// registered players; mergeLeaders keeps, for every player, the count of the most
// recently updated source that lists them and records what every source said.
function leaderPlayer(clubs,players,name,clubName){
  const club=clubID(clubs,String(clubName||'').trim()),key=norm(name);
  if(!club||!key)return null;
  const squad=players.filter(p=>p.club===club);
  const exact=squad.filter(p=>[p.en,p.original].some(s=>norm(s)===key));
  if(exact.length===1)return exact[0];
  if(exact.length>1)return null;
  return matchPlayer(name,squad);
}
// ESPN's public league statistics (site.api.espn.com .../soccer/eng.1/statistics): the
// top 50 by goals and by assists, each with the player's club.
function espnLeaders(stat,clubs,players,document){
  const name={goals:'goalsLeaders',assists:'assistsLeaders'}[stat];
  const list=document?.stats?.find(c=>c?.name===name)?.leaders;
  const through=String(document?.timestamp||'').slice(0,10);
  if(!name||!Array.isArray(list)||!list.length||!/^2026[-–]27 English Premier League$/.test(document?.season?.displayName||'')||!validMatchDate(through))throw Error('source');
  const rows=[],missing=[],seen=new Set();
  for(const l of list){
    const count=l?.value,athlete=l?.athlete;
    if(!Number.isInteger(count)||count<1||count>100||!athlete?.displayName)throw Error('source');
    const p=leaderPlayer(clubs,players,athlete.displayName,athlete.team?.displayName);
    if(!p){missing.push(athlete.displayName);continue}
    if(seen.has(p.id))throw Error('source');
    seen.add(p.id);rows.push({id:p.id,en:p.en,zh:p.zh||null,ja:p.ja||null,count});
  }
  return {source:'espn',through,rows,missing};
}
const positionLink=/^\[\[(?:Forward|Midfielder|Defender|Goalkeeper|Winger|Full[- ]back)/i;
function cellPlayerName(value){
  const sort=/\{\{\s*sortname\s*\|([^|{}]*)\|([^|{}]*)/i.exec(value);
  if(sort)return (sort[1]+' '+sort[2]).trim();
  for(const link of value.matchAll(/\[\[([^\]|]+)(?:\|([^\]]*))?\]\]/g)){
    if(positionLink.test(link[0]))continue;
    return (link[2]||link[1]).replace(/\s*\([^()]*\)\s*$/,'').trim();
  }
  return null;
}
// Visible text of a header cell: drop its attributes, keep link and abbreviation text.
function headerText(raw){
  let depth=0,cut=-1;
  for(let i=0;i<raw.length;i++){
    const two=raw.slice(i,i+2);
    if(two==='[['||two==='{{'){depth++;i++;continue}
    if((two===']]'||two==='}}')&&depth){depth--;i++;continue}
    if(raw[i]==='|'&&!depth)cut=i;
  }
  return (cut>=0?raw.slice(cut+1):raw)
    .replace(/\{\{\s*(?:abbr|tooltip)\s*\|\s*([^|{}]*)\|[^{}]*\}\}/gi,'$1')
    .replace(/\{\{\s*nowrap\s*\|([^{}]*)\}\}/gi,'$1')
    .replace(/\[\[(?:[^\]|]*\|)?([^\]]*)\]\]/g,'$1')
    .replace(/<[^>]*>|'''|''/g,'').trim();
}
// The "Assists" table of a club season article: its Premier League column, found from
// the header row so the different table layouts of the clubs are read the same way.
function clubSeasonAssists(clubs,players,document){
  const out=[],articles=articleClubs(players);
  for(const page of document?.query?.pages||[]){
    const revision=page?.revisions?.[0],club=articles.get(page?.title);
    const text=revision?.slots?.main?.content?.replace(/<!--[\s\S]*?-->/g,'');
    if(!club||!text||!Number.isSafeInteger(revision.revid))continue;
    const at=/^===\s*(?:Top )?assists\s*===[ \t]*$/im.exec(text);
    if(!at)continue;
    const section=text.slice(at.index+at[0].length).split(/^==/m)[0];
    // Dated by {{updated|...}} or by the footer's u= ("{{Fb rs footer|u=12 December 2026|...}}").
    const through=englishDate((/\{\{\s*updated\s*\|([^{}]*)\}\}/i.exec(section)||/\{\{\s*fb rs footer\s*\|(?:[^{}]*\|)?\s*u\s*=\s*([^|{}]*)/i.exec(section))?.[1]);
    const table=section.split(/^\{\|/m)[1]?.split(/^\|\}/m)[0];
    if(!table||!validMatchDate(through))continue;
    let offset=null;const rows=[],seen=new Set();
    for(const block of table.split(/^\|-.*$/m)){
      if(offset===null){
        const headers=block.split(/\r?\n/).filter(l=>/^!/.test(l)).flatMap(l=>l.slice(1).split('!!')).map(headerText);
        const player=headers.findIndex(h=>/^(player|name)$/i.test(h)),league=headers.findIndex(h=>/^premier league$/i.test(h));
        if(player>=0&&league>player)offset=league-player;
        continue;
      }
      const cells=tableCells(block),index=cells.findIndex(c=>cellPlayerName(c.value));
      if(index<0)continue;
      const value=(cells[index+offset]?.value||'').replace(/'''/g,'').trim();
      if(!/^\d+$/.test(value))continue;
      const count=+value,p=matchPlayer(cellPlayerName(cells[index].value),players.filter(x=>x.club===club));
      if(count<1||!p||seen.has(p.id))continue;
      seen.add(p.id);rows.push({id:p.id,en:p.en,zh:p.zh||null,ja:p.ja||null,count});
    }
    if(rows.length)out.push({source:'club',club,article:page.title,revision:revision.revid,through,rows});
  }
  return out;
}
// Newest source first; on the same date the season article wins, then ESPN, then a club page.
function mergeLeaders(boards){
  const rank={wiki:0,espn:1,club:2};
  const usable=boards.filter(b=>b&&validMatchDate(b.through)&&b.rows?.length)
    .sort((a,b)=>b.through.localeCompare(a.through)||(rank[a.source]??3)-(rank[b.source]??3));
  if(!usable.length)throw Error('source');
  const byID=new Map();
  for(const board of usable)for(const r of board.rows){
    const entry=byID.get(r.id)||{id:r.id,en:r.en,zh:r.zh,ja:r.ja,count:r.count,sources:{}};
    entry.sources[board.source]??=r.count;
    byID.set(r.id,entry);
  }
  const rows=[...byID.values()].sort((a,b)=>b.count-a.count||a.en.localeCompare(b.en));
  return {through:usable[0].through,revision:Math.max(0,...usable.map(b=>b.revision||0)),
    sources:usable.map(b=>({source:b.source,through:b.through,...(b.article?{article:b.article,revision:b.revision}:{})})),rows};
}
g.Feeds={squadTableRows,leaderPlayer,espnLeaders,clubSeasonAssists,mergeLeaders,clubSeasonStatistics,seasonArticle,wikiSquadRows,wikiSquadPlayers,matchPlayer,wikiPages,publicPlayerStats,norm,clubID,localized,publicPlayers,publicFixtures,openPlayers,matchSquad,openFixture,openSchedule,publicLeaders,publicMatchReports,communityCalendar,fixture,schedule,squad,report,form,matchProfiles,selection,officialTable,kits,stats,configureTeamForm,teamForm};
})(globalThis);

// The English club season articles publish individually timed, partial booking lists.
// Keep each match tied to one verifiable revision, even when both clubs describe it.
(function (feeds) {
'use strict';
// Article names of the 20 clubs (as in "2026–27 Arsenal F.C. season").
const clubsWithMatchboxes = ['AFC Bournemouth','Arsenal F.C.','Aston Villa F.C.','Brentford F.C.','Brighton & Hove Albion F.C.',
  'Chelsea F.C.','Coventry City F.C.','Crystal Palace F.C.','Everton F.C.','Fulham F.C.','Hull City A.F.C.','Ipswich Town F.C.',
  'Leeds United F.C.','Liverpool F.C.','Manchester City F.C.','Manchester United F.C.','Newcastle United F.C.',
  'Nottingham Forest F.C.','Sunderland A.F.C.','Tottenham Hotspur F.C.'];
feeds.bookingPages = () => clubsWithMatchboxes.map(club => '2026–27 '+club+' season');

function linkNames(value) {
  const link = (value || '').match(/\[\[([^|\]]+)(?:\|([^\]]+))?\]\]/);
  if (!link) return [(value || '').trim()];
  return [link[1].replace(/ \([^)]*\)$/, ''), link[2] || link[1]];
}

function listedBookings(text,club,roster) {
  const result = [];
  for (const line of (text || '').split(/\n|<br\s*\/?>/i)) {
    const firstTemplate = line.indexOf('{{');
    if (firstTemplate < 0) continue;
    const [name] = linkNames(line.slice(0,firstTemplate).replace(/^\s*\*+\s*/, ''));
    if (!name || /[<>[\]{}|]/.test(name)) continue;
    const candidates = roster.get(club+'|'+feeds.norm(name)) || [];
    const playerID = candidates.length === 1 ? candidates[0] : null;
    function add(type, stamp) {
      const m = (stamp || '').trim().match(/^(\d{1,2})(?:\s*\+\s*(\d{1,2}))?$/);
      if (!m || +m[1] > 90) return;
      result.push({club,name,playerID,type,minute:+m[1],added:Number(m[2] || 0)});
    }
    for (const match of line.matchAll(/\{\{\s*(yel|yellow card|sent\s?off|red card)\s*\|([^{}]+)\}\}/gi)) {
      const template = match[1].toLowerCase(), args = match[2].split('|').map(x => x.trim());
      if (template === 'yel' || template === 'yellow card') add('yellow',args[0]);
      else if (template === 'red card') add('red',args[0]);
      else if (!args[0] || args[0] === '0') add('red',args[1]);
      else if (['1','2'].includes(args[0])) {
        add('yellow',args[1]);
        add(args[0] === '2' ? 'secondYellow' : 'red', args[2]);
      }
    }
  }
  return result;
}

feeds.publicBookings = function(clubs,players,fixtures,document) {
  const validTitles = new Set(feeds.bookingPages());
  const finals = new Map(fixtures.filter(f => f.status === 'final' && f.score?.length === 2)
    .map(f => [f.home+'-'+f.away,f]));
  const roster = new Map();
  for (const player of players) {
    for (const name of new Set([player.en,player.original].filter(Boolean).map(feeds.norm))) {
      const key = player.club+'|'+name;
      if (!roster.has(key)) roster.set(key,[]);
      roster.get(key).push(player.id);
    }
  }
  const result = {};
  for (const page of document?.query?.pages || []) {
    if (!validTitles.has(page.title)) continue;
    const revision = page.revisions?.[0];
    const content = (revision?.slots?.main?.content || '').replace(/<!--[\s\S]*?-->/g,'');
    if (!Number.isSafeInteger(revision?.revid) || !/^\d{4}-\d{2}-\d{2}T/.test(revision.timestamp)) continue;
    const heading = /^===\s*Premier League\s*===[ \t]*$/im.exec(content);
    if (!heading) continue;
    const league = content.slice(heading.index+heading[0].length).split(/^={2,3}[^=]/m,1)[0];
    for (const box of league.matchAll(/\{\{football box(?: collapsible)?[ \t]*\r?\n([\s\S]*?)^\}\}/gim)) {
      const fields = {};
      for (const field of box[1].matchAll(/^\|[ \t]*(\w+)[ \t]*=[ \t]*([\s\S]*?)(?=^\||$(?![\s\S]))/gm)) {
        fields[field[1].toLowerCase()] = field[2].trim();
      }
      function clubFor(value) {
        for (const name of linkNames(value)) {
          const id = feeds.clubID(clubs,name);
          if (id) return id;
        }
      }
      const home = clubFor(fields.team1), away = clubFor(fields.team2);
      const fixture = finals.get(home+'-'+away);
      const score = fields.score?.replace(/\[\[(?:[^|\]]*\|)?([^\]]+)\]\]/g,'$1').trim().match(/^(\d+)\s*[–−-]\s*(\d+)$/);
      if (!fixture || Number((fields.round || '').replace(/\[\[(?:[^|\]]*\|)?([^\]]+)\]\]/g,'$1').trim()) !== fixture.round || !score ||
          +score[1] !== fixture.score[0] || +score[2] !== fixture.score[1]) continue;
      const seen = new Set();
      const events = [...listedBookings(fields.goals1,home,roster),...listedBookings(fields.goals2,away,roster)]
        .filter(e => {
          const key = [e.club,e.name,e.minute,e.added,e.type].join('|');
          if (seen.has(key)) return false;
          seen.add(key);
          return true;
        }).sort((a,b) => a.minute-b.minute || a.added-b.added);
      // Neither an omitted match nor a blank card field establishes a clean sheet of cautions.
      if (!events.length) continue;
      const previous = result[fixture.id];
      if (previous && (previous.events.length > events.length ||
          (previous.events.length === events.length && previous.revision >= revision.revid))) continue;
      result[fixture.id] = {score:fixture.score,article:page.title,revision:revision.revid,
        updated:revision.timestamp.slice(0,10),events};
    }
  }
  return result;
};
})(globalThis.Feeds);


import test from 'node:test'
import assert from 'node:assert/strict'
import '../Tools/card-core.mjs'
import {baseModel,fixtureInput} from '../Tools/card-core.mjs'
import {readFixture,ratingOf,usual,fixtureRatings,mergeRatings} from '../Tools/build-match-ratings.mjs'

const row=(role,stats,extra={})=>({id:'a',club:'ARS',role,appeared:true,stats:{minutes:90,...stats},...extra})
const rate=(...args)=>Engine.matchRatings([row(...args)])[0]

test('goals, assists and saves raise a rating; cards, own goals and goals conceded lower it',()=>{
  const plain=rate('FW',{passes:10,completed:8})
  assert.ok(rate('FW',{passes:10,completed:8,goals:1})>=plain+1)
  assert.ok(rate('MF',{assists:1})>rate('MF',{}))
  assert.ok(rate('GK',{saves:6})>rate('GK',{saves:1}))
  assert.ok(rate('GK',{conceded:4})<rate('GK',{conceded:0}))
  assert.ok(rate('DF',{concededOnPitch:3})<rate('DF',{concededOnPitch:0}))
  assert.ok(rate('DF',{red:1})<rate('DF',{yellow:1}))
  assert.ok(rate('DF',{ownGoals:1})<rate('DF',{}))
  assert.ok(rate('FW',{goals:9})<=10&&rate('GK',{conceded:30})>=3)
})

test('unused players and short, uneventful appearances have no rating',()=>{
  assert.equal(rate('MF',{minutes:0},{appeared:false}),null)
  assert.equal(rate('MF',{minutes:9}),null)
  assert.equal(typeof rate('FW',{minutes:9,goals:1}),'number')
  // Reports saved before some counts existed are rated from what they have.
  assert.equal(typeof Engine.matchRatings([{role:'DF',stats:{minutes:90}}])[0],'number')
})

test('simulated ratings centre on 6.6 in every line with a realistic spread',()=>{
  Engine.configure(baseModel)
  const by={}
  for(let n=0;n<380;n+=8){
    const g=Engine.make(fixtureInput(n,3));Engine.advance(g,110000)
    const rows=Engine.report(g)
    Engine.matchRatings(rows).forEach((v,i)=>{if(v!=null)(by[rows[i].role]??=[]).push(v)})
  }
  for(const role of ['GK','DF','MF','FW']){
    const list=by[role],mean=list.reduce((a,b)=>a+b,0)/list.length,sd=Math.sqrt(list.reduce((a,b)=>a+(b-mean)**2,0)/list.length)
    assert.ok(Math.abs(mean-6.6)<.25,role+' mean '+mean)
    assert.ok(sd>.45&&sd<.95,role+' sd '+sd)
  }
})

const teams=new Map([[1,'ARS'],[2,'CHE']])
const elements=new Map(Array.from({length:30},(_,i)=>[i+1,{id:i+1,element_type:i%15?2+i%3:1,first_name:'First'+i,second_name:'Last'+i,web_name:'Last'+i}]))
const live=minutes=>({elements:[...elements.keys()].map(id=>({id,explain:[{fixture:7,stats:[{identifier:'minutes',value:minutes[id]??90}]},{fixture:8,stats:[{identifier:'minutes',value:1}]}]}))})
const fpl={id:7,team_h:1,team_a:2,stats:[{identifier:'goals_scored',h:[{element:4,value:1}],a:[]},
  {identifier:'bps',h:Array.from({length:15},(_,i)=>({element:i+1,value:10+i})),a:Array.from({length:15},(_,i)=>({element:i+16,value:10+i}))}]}
test('a fixture gives each player his own score and minutes, without short uneventful appearances',()=>{
  const rows=readFixture(fpl,live({3:9,4:9,5:0}),elements,teams)
  assert.equal(rows.filter(r=>r.club==='ARS').length,13);assert.equal(rows.filter(r=>r.club==='CHE').length,15)
  assert.ok(!rows.some(r=>r.element===3||r.element===5))
  assert.deepEqual(rows.find(r=>r.element===4),{club:'ARS',element:4,bps:13,minutes:9,line:'DF',name:'First3 Last3',known:'Last3'})
})

test('a usual match is 6.6 in every line, for a starter and for a substitute',()=>{
  for(const line of ['GK','DF','MF','FW']){
    assert.equal(ratingOf(usual[line],90,line),6.6);assert.equal(ratingOf(usual[line]/3,30,line),6.6)
    assert.ok(ratingOf(usual[line]+20,90,line)>=7.3);assert.equal(ratingOf(-90,90,line),3);assert.equal(ratingOf(200,90,line),10)
  }
})

test('only fixtures with scores for both sides are published',()=>{
  const find=r=>({id:r.name}),rows=readFixture(fpl,live({}),elements,teams)
  const {sides}=fixtureRatings(rows,'ARS','CHE',find)
  assert.equal(Object.keys(sides.ARS).length,15);assert.equal(Object.keys(sides.CHE).length,15)
  assert.equal(fixtureRatings(rows.filter(r=>r.club==='ARS'),'ARS','CHE',find).sides,null)
  const none=fixtureRatings(rows,'ARS','CHE',()=>null);assert.equal(none.sides,null);assert.equal(none.unmatched.length,30)
})

test('new scores correct old ones and keep players who have since left',()=>{
  const old={x:{ARS:{gone:7,stays:6}}}
  assert.deepEqual(mergeRatings(old,{x:{ARS:{stays:6.5}}}),{x:{ARS:{gone:7,stays:6.5}}})
  assert.deepEqual(old.x.ARS.stays,6)
})

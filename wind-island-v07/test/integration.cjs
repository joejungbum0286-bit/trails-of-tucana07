'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),{spawn}=require('node:child_process');
const E=require('../engine.cjs'),tmp=fs.mkdtempSync(path.join(os.tmpdir(),'wind-v07-')),store=path.join(tmp,'rooms.json');
let child,base,requests=0,turns=0,roads=0,checks=0;
async function boot(){
 child=spawn(process.execPath,[path.join(__dirname,'../server.cjs')],{env:{...process.env,PORT:'0',WIND_DATA:store},stdio:['ignore','pipe','pipe']});
 child.stderr.on('data',d=>process.stderr.write(d));
 await new Promise((resolve,reject)=>{let b='',to=setTimeout(()=>reject(Error('startup timeout')),5000);child.stdout.on('data',d=>{b+=d.toString();let m=b.match(/http:\/\/localhost:(\d+)/);if(m){clearTimeout(to);base='http://127.0.0.1:'+m[1];resolve()}});child.once('exit',c=>{clearTimeout(to);reject(Error('server exited '+c))})})
}
async function stop(){if(!child)return;if(child.exitCode!==null||child.signalCode){child=null;return}await new Promise(r=>{child.once('exit',r);child.kill()});child=null}
async function api(url,{method='GET',body,token,status=200}={}){
 requests++;let res=await fetch(base+url,{method,headers:{...(body?{'Content-Type':'application/json'}:{}),...(token?{Authorization:'Bearer '+token}:{})},body:body?JSON.stringify(body):undefined});let j=await res.json();assert.equal(res.status,status,JSON.stringify(j));return j
}
const create=async(name,config)=>{let x=await api('/api/create',{method:'POST',body:{name,config},status:201});return {token:x.token,s:x.snapshot}}
const join=async(name,code)=>{let x=await api('/api/join',{method:'POST',body:{name,code},status:201});return {token:x.token,s:x.snapshot}};
const state=async(p)=>{p.s=(await api('/api/state?room='+p.s.code,{token:p.token})).snapshot;return p.s};
let ix=0;
function body(p,action,extra={}){return {room:p.s.code,stamp:p.s.stamp,revision:p.s.me.revision,requestId:'request-'+(++ix)+'-test',action,...extra}}
async function send(p,action,extra={},status=200,b=null){let x=await api('/api/action',{method:'POST',body:b||body(p,action,extra),token:p.token,status});if(x.snapshot)p.s=x.snapshot;return x}
function own(p){return p.s.players.find(x=>x.id==='me').state}
function privacy(p){
 assert(!JSON.stringify(p.s).includes('tokenHash'));assert(!JSON.stringify(p.s).includes('"seed"'));
 if(p.s.phase==='play'){let s=own(p);assert.equal(s.deck.filter(x=>x!==null).length,2);assert(s.deck.slice(0,s.turn*2).every(x=>x===null));assert(s.deck.slice(s.turn*2+2).every(x=>x===null));assert(p.s.players.filter(x=>x.id!=='me').every(x=>!('state'in x)))}
 if(p.s.phase==='round')assert(p.s.players.filter(x=>x.id!=='me').every(x=>!('state'in x)));
 checks++;
}
function shared(ps){let s=ps[0].s;for(let p of ps){assert.equal(p.s.stamp,s.stamp);assert.equal(p.s.phase,s.phase);if(s.phase==='play')assert.deepEqual(E.currentCards(own(p)),E.currentCards(own(ps[0])));privacy(p)}}
async function readyAll(ps){await Promise.all(ps.map(p=>send(p,'lobbyReady',{ready:true})));await Promise.all(ps.map(state));await send(ps[0],'start');await Promise.all(ps.map(state));shared(ps)}
async function run(){
 await boot();assert.equal((await api('/api/health')).version,'0.7');let html=await fetch(base+'/');assert.equal(html.status,200);assert((await html.text()).includes('온라인 탐험'));
 const host=await create('선장',{size:'small',length:'standard',limit:60,levels:[],public:true}),code=host.s.code;
 assert((await api('/api/rooms')).rooms.some(r=>r.code===code));
 const p2=await join('항해자',code),p3=await join('탐험가',code),p4=await join('지도제작자',code),ps=[host,p2,p3,p4];
 await api('/api/join',{method:'POST',body:{name:'초과',code},status:409});await state(p2);await send(p2,'start',{},403);
 await state(host);await send(host,'configure',{config:{size:'small',length:'standard',limit:60,public:true,levels:['hard']}},400);
 await readyAll(ps);assert.equal(host.s.phase,'play');
 assert(!(await api('/api/rooms')).rooms.some(r=>r.code===code));
 const map=E.createMap('small');let legal=E.getMoves(own(host),map).legal[0];
 await send(host,'road',{edge:'not-adjacent'},400);
 let b=body(host,'road',{edge:legal.id});await send(host,'road',{},200,b);roads++;assert.equal(own(host).draft.length,1);
 await send(host,'road',{},200,b);assert.equal(own(host).draft.length,1); // duplicate idempotent
 await send(host,'road',{edge:legal.id},409,{...b,requestId:'stale-revision-test'}); // stale revision
 await send(host,'undo',{edge:legal.id});assert.equal(own(host).draft.length,0);
 await send(host,'road',{edge:legal.id});roads++;
 await state(p2);assert(!p2.s.players.find(x=>x.name==='선장').state);assert.equal(own(p2).draft.length,0);
 let ready=body(host,'ready');await send(host,'ready',{},200,ready);assert(host.s.me.ready);assert.equal(own(host).turn,0);
 await send(host,'clear',{},409);
 await send(host,'ready',{},200,ready);assert(host.s.me.ready);
 await Promise.all(ps.slice(1).map(p=>send(p,'ready')));await Promise.all(ps.map(state));shared(ps);assert.equal(own(host).turn,1);assert.equal(own(host).history.length,1);turns++;
 await send(host,'ready',{},409,{...ready,requestId:'old-turn-test'});
 // A fresh client with same token receives precisely its own state after process restart.
 const before=JSON.stringify(own(host));await stop();await boot();await state(host);assert.equal(JSON.stringify(own(host)),before);
 await api('/api/state?room='+code,{token:'a'.repeat(48),status:401});
 while(host.s.phase!=='finished'){
  if(host.s.phase==='round'){
    await Promise.all(ps.map(p=>send(p,'roundReady')));await Promise.all(ps.map(state));shared(ps);continue
  }
  for(let p of ps){let m=E.getMoves(own(p),map);if(m.legal.length){await send(p,'road',{edge:m.legal[0].id});roads++;while((m=E.getMoves(own(p),map)).kind==='bonus'&&m.legal.length){await send(p,'road',{edge:m.legal[0].id});roads++}}}
  await Promise.all(ps.map(p=>send(p,'ready')));await Promise.all(ps.map(state));shared(ps);turns++;
 }
 assert.equal(turns,32);assert.equal(own(host).history.length,32);assert(host.s.players.every(p=>p.state&&p.state.history.length===32));assert.equal(host.s.rank.length,4);
 for(let p of host.s.players)assert.equal(p.total,E.getScore(map,p.state.committed,p.state.mission,p.state.record).total);
 // Mixed human/AI and timeout: persist state before the deadline, restart with an expired deadline.
 const mixed=await create('혼합',{size:'large',length:'long',limit:30,levels:['easy','normal','hard'],public:false});
 assert(!(await api('/api/rooms')).rooms.some(r=>r.code===mixed.s.code));
 await readyAll([mixed]);assert.equal(mixed.s.players.length,4);assert(mixed.s.players.filter(p=>p.level).every(p=>p.ready&&!p.state));
 const mixedCode=mixed.s.code;await stop();let disk=JSON.parse(fs.readFileSync(store,'utf8'));disk[mixedCode].deadline=Date.now()-100;fs.writeFileSync(store,JSON.stringify(disk));await boot();await state(mixed);assert.equal(own(mixed).turn,1);assert.equal(own(mixed).history.length,1);privacy(mixed);
 // Force a round boundary via normal submissions, then expire the inter-round clock.
 for(let i=1;i<20;i++){await send(mixed,'ready');await state(mixed)}
 assert.equal(mixed.s.phase,'round');assert.equal(own(mixed).history.length,20);await stop();disk=JSON.parse(fs.readFileSync(store,'utf8'));disk[mixedCode].deadline=Date.now()-100;fs.writeFileSync(store,JSON.stringify(disk));await boot();await state(mixed);assert.equal(own(mixed).round,2);assert.equal(own(mixed).turn,0);
 // Complete the remaining 40 mixed-AI turns and validate every final recorded road.
 while(mixed.s.phase!=='finished'){
  if(mixed.s.phase==='round'){await send(mixed,'roundReady');await state(mixed);continue}
  await send(mixed,'ready');await state(mixed)
 }
 assert.equal(own(mixed).history.length,60);
 const large=E.createMap('large');let aiLinks=0;
 for(let p of mixed.s.players.filter(p=>p.level)){
  let sim=E.newGame('large','long',30,1);sim.mission=p.state.mission.slice();let before=[];
  for(let h of p.state.history){
   if(sim.phase==='round')assert(E.advanceRound(sim));
   assert.equal(sim.round,h.round);assert.equal(sim.turn+1,h.turn);
   sim.deck[sim.turn*2]=h.cards[0];sim.deck[sim.turn*2+1]=h.cards[1];
   assert.deepEqual(h.roads.slice(0,before.length),before);
   for(let edge of h.roads.slice(before.length)){assert(E.addRoad(sim,large,edge),'AI used an illegal road');aiLinks++}
   assert(E.finishTurn(sim,large));assert.equal(sim.record,h.record);assert.equal(E.getScore(large,sim.committed,sim.mission,sim.record).total,h.score);
   before=h.roads.slice();
  }
  assert.equal(sim.phase,'finished');assert.equal(p.total,E.getScore(large,sim.committed,sim.mission,sim.record).total)
 }
 // Lobby host handover and leaving.
 const a=await create('이전방장',{levels:[]}),c=await join('새방장',a.s.code);await send(a,'leave');await state(c);assert(c.s.host);await send(c,'leave');await api('/api/state?room='+c.s.code,{token:c.token,status:404});
 console.log(JSON.stringify({status:'passed',httpRequests:requests,fourHumanTurns:turns,humanRoadActions:roads,privateSnapshotsVerified:checks,mixedAI:true,mixedTurns:60,aiLinksVerified:aiLinks,deadlineRecovery:true,roundDeadlineRecovery:true,restartRecovery:true,hostHandover:true},null,2))
}
run().catch(e=>{console.error(e);process.exitCode=1}).finally(async()=>{await stop();fs.rmSync(tmp,{recursive:true,force:true})});

'use strict';
const http=require('node:http');
const fs=require('node:fs');
const path=require('node:path');
const crypto=require('node:crypto');
const os=require('node:os');
const E=require('./engine.cjs');
const PORT=Number(process.env.PORT||3000);
const FILE=process.env.WIND_DATA||path.join(__dirname,'data','rooms.json');
const MAX_ROOMS=100, MAX_BODY=12000, ALPHABET='ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const maps={small:E.createMap('small'),large:E.createMap('large')};
Object.values(maps).forEach(E.validateMap);
const hash=t=>crypto.createHash('sha256').update(t).digest('hex');
const token=()=>crypto.randomBytes(24).toString('hex');
const uid=()=>crypto.randomBytes(8).toString('hex');
const seed=()=>crypto.randomBytes(4).readUInt32LE();
const NOW=()=>Date.now();
let rooms={};
if(fs.existsSync(FILE)){rooms=JSON.parse(fs.readFileSync(FILE,'utf8'));if(!rooms||Array.isArray(rooms)||typeof rooms!=='object')throw Error('Invalid room store');}
function persist(){fs.mkdirSync(path.dirname(FILE),{recursive:true});const tmp=FILE+'.tmp';fs.writeFileSync(tmp,JSON.stringify(rooms),{mode:0o600});fs.renameSync(tmp,FILE)}
function touch(room){room.version++;room.updated=NOW();}
function fail(message,status=400){const e=new Error(message);e.status=status;throw e}
function name(v){if(typeof v!=='string')fail('닉네임을 입력하세요.');v=v.trim();if(!/^[\p{L}\p{N} _-]{1,12}$/u.test(v))fail('닉네임은 1~12자의 한글, 영문, 숫자, 공백, - 또는 _만 사용할 수 있습니다.');return v}
function settings(x={}){
 let size=x.size==='large'?'large':'small',length=x.length==='standard'?'standard':'long',limit=Number(x.limit);
 if(![30,60,90].includes(limit))limit=60;
 let levels=Array.isArray(x.levels)?x.levels:[];
 if(levels.length>3||levels.some(l=>!E.LEVELS[l]))fail('AI 설정이 올바르지 않습니다.');
 return {size,length,limit,levels:levels.slice(),public:x.public===true}
}
function code(){for(let i=0;i<200;i++){let s=Array.from({length:6},()=>ALPHABET[crypto.randomInt(ALPHABET.length)]).join('');if(!rooms[s])return s}fail('방 번호를 만들 수 없습니다.',503)}
function member(n){let t=token();return [{id:uid(),name:name(n),tokenHash:hash(t),ready:false,rev:0,lastSeen:NOW(),requests:[],state:null},t]}
function roomFor(c){const r=rooms[String(c||'').toUpperCase()];if(!r)fail('방을 찾을 수 없습니다.',404);return r}
function authenticate(req,r){const a=req.headers.authorization||'';const t=a.startsWith('Bearer ')?a.slice(7):'';if(!/^[a-f0-9]{48}$/.test(t))fail('다시 입장해 주세요.',401);const h=hash(t);const p=r.members.find(p=>p.tokenHash===h);if(!p)fail('입장 정보가 유효하지 않습니다.',401);p.lastSeen=NOW();return p}
function roster(r){return [...r.members,...r.bots]}
function mapOf(r){return maps[r.config.size]}
function publicRoom(r){return {code:r.code,name:r.members.find(p=>p.id===r.host)?.name||'탐험대',humans:r.members.length,bots:r.config.levels.length,size:r.config.size,length:r.config.length,limit:r.config.limit}}
function playerState(s){
 // Never send seed or unrevealed order. The client only gets a deck-shaped
 // array for card count and the two public cards for the current turn.
 const deck=Array(s.deck.length).fill(null);
 if(s.phase==='play'){let [a,b]=E.currentCards(s);deck[s.turn*2]=a;deck[s.turn*2+1]=b}
 return {version:6,size:s.size,length:s.length,limit:s.limit,mission:s.mission,round:s.round,turn:s.turn,rounds:s.rounds,committed:s.committed,draft:s.draft,record:s.record,history:s.history,deck,prev:s.prev,phase:s.phase,bots:[]}
}
const COLORS=['#f5c875','#a9d9a0','#8ccce4','#f1b39a'];
function snapshot(r,me){
 const started=r.phase!=='lobby',m=mapOf(r);
 let players=roster(r).map((p,i)=>{
  let level=p.level||null,sc=started?E.getScore(m,E.allRoads(p.state),p.state.mission,p.state.record):null;
  return {id:p.id===me.id?'me':p.id,name:p.name,level,avatar:level?E.BOT_INFO[p.botIndex].avatar:'◆',color:COLORS[i],host:p.id===r.host,ready:p.ready,connected:!!level||NOW()-p.lastSeen<12000,total:sc?.total||0,...(started&&(p.id===me.id||r.phase==='finished')?{state:playerState(p.state)}:{})}
 });
 let rank=[];
 if(r.phase==='finished'){rank=players.slice().sort((a,b)=>b.total-a.total).map((p,i,a)=>({id:p.id,total:p.total,rank:i&&a[i-1].total===p.total?0:i+1}));let last=1;rank.forEach(p=>{if(!p.rank)p.rank=last;else last=p.rank})}
 let counts={};if(started)for(let t of [...E.TERRAINS,'wild'])counts[t]=me.state.phase==='play'?me.state.deck.slice((me.state.turn+1)*2).filter(x=>x===t).length:0;
 return {code:r.code,phase:r.phase,version:r.version,serverNow:NOW(),deadline:r.deadline||0,config:r.config,host:me.id===r.host,me:{id:'me',ready:me.ready,revision:me.rev},stamp:stamp(r),players,rank,counts}
}
function stamp(r){if(r.phase==='lobby')return 'lobby';let s=r.members[0].state;return r.phase+':'+s.round+':'+s.turn}
function planAI(r,b){
 let s=b.state,random=E.rng((r.seed^((b.botIndex+1)*0x9E3779B9)^(s.round*104729)^(s.turn*8191))>>>0),m=mapOf(r);
 s.draft=[];let cap=m.edges.length;
 while(cap--){let edge=E.pickBotRoad(s,m,b.level,random);if(!edge)break;if(!E.addRoad(s,m,edge.id))throw Error('AI illegal move')}
 b.ready=true;
}
function beginTurn(r,now=NOW()){
 r.phase='play';r.deadline=now+r.config.limit*1000;
 for(let p of r.members){p.ready=false;p.rev++}
 for(let b of r.bots){b.ready=false;planAI(r,b)}
}
function start(r){
 if(r.phase!=='lobby')fail('이미 시작한 방입니다.',409);
 if(r.members.length+r.config.levels.length<2)fail('두 명 이상이어야 시작할 수 있습니다.');
 if(r.members.some(p=>!p.ready||NOW()-p.lastSeen>=12000))fail('모든 플레이어가 접속하고 준비해야 합니다.',409);
 r.seed=seed();
 for(let p of r.members)p.state=E.newGame(r.config.size,r.config.length,r.config.limit,r.seed);
 r.bots=r.config.levels.map((level,i)=>({id:'ai'+i,botIndex:i,name:E.BOT_INFO[i].name,level,ready:false,rev:0,state:E.newGame(r.config.size,r.config.length,r.config.limit,r.seed)}));
 beginTurn(r);
}
function closeTurn(r,now=NOW()){
 if(r.phase!=='play')return false;
 const m=mapOf(r),people=roster(r);
 // Each participant has a private graph; the exact same global card pair and
 // round are advanced once after all submissions (or deadline).
 if(!people.every(p=>p.state.phase==='play'&&p.state.round===people[0].state.round&&p.state.turn===people[0].state.turn))throw Error('Desynchronized game');
 for(let p of people){if(!E.finishTurn(p.state,m))throw Error('Finish failed');p.ready=false;p.rev++}
 r.phase=people[0].state.phase;
 if(r.phase==='play')beginTurn(r,now);
 else if(r.phase==='round'){r.deadline=now+30000;for(let b of r.bots)b.ready=true}
 else r.deadline=0;
 return true
}
function nextRound(r,now=NOW()){if(r.phase!=='round')return false;for(let p of roster(r))if(!E.advanceRound(p.state))throw Error('Round failed');beginTurn(r,now);return true}
function expire(r,now=NOW()){
 if(r.phase==='play'&&r.deadline&&now>=r.deadline){closeTurn(r,now);touch(r);return true}
 if(r.phase==='round'&&r.deadline&&now>=r.deadline){nextRound(r,now);touch(r);return true}
 return false
}
function ensureTurn(r,p,b){
 if(r.phase!=='play'||p.ready)fail('이미 턴이 끝났거나 제출되었습니다.',409);
 if(b.stamp!==stamp(r)||b.revision!==p.rev)fail('게임 상태가 변경되었습니다. 다시 선택하세요.',409);
}
function action(r,p,b){
 if(typeof b.requestId!=='string'||!/^[a-zA-Z0-9-]{8,90}$/.test(b.requestId))fail('요청 식별자가 필요합니다.');
 if(p.requests.includes(b.requestId))return false; // idempotent retries, even after turn transition
 let m=mapOf(r),a=b.action;
 if(a==='lobbyReady'){
  if(r.phase!=='lobby'||b.stamp!=='lobby'||b.revision!==p.rev)fail('대기실 상태가 변경되었습니다.',409);
  if(typeof b.ready!=='boolean')fail('준비 상태를 선택하세요.');p.ready=b.ready;p.rev++;
 }else if(a==='start'){
  if(p.id!==r.host)fail('방장만 시작할 수 있습니다.',403);
  if(b.stamp!=='lobby'||b.revision!==p.rev)fail('대기실 상태가 변경되었습니다.',409);start(r);
 }else if(a==='configure'){
  if(p.id!==r.host)fail('방장만 설정을 변경할 수 있습니다.',403);
  if(r.phase!=='lobby'||b.stamp!=='lobby'||b.revision!==p.rev)fail('이미 게임을 시작했거나 상태가 변경되었습니다.',409);
  let c=settings(b.config);if(r.members.length+c.levels.length>4)fail('최대 4명까지 가능합니다.');
  r.config=c;for(let q of r.members){q.ready=false;q.rev++}
 }else if(a==='leave'){
  if(r.phase!=='lobby')fail('진행 중인 방에서는 재접속할 수 있도록 참가 상태를 유지합니다.',409);
  r.members=r.members.filter(x=>x!==p);
  if(!r.members.length)delete rooms[r.code];else if(r.host===p.id)r.host=r.members[0].id;
 }else if(a==='roundReady'){
  if(r.phase!=='round'||b.stamp!==stamp(r)||b.revision!==p.rev)fail('라운드 상태가 변경되었습니다.',409);
  if(p.ready)fail('이미 준비했습니다.',409);
  p.ready=true;p.rev++;
  if(r.members.every(p=>p.ready))nextRound(r);
 }else {
  ensureTurn(r,p,b);
  if(a==='road'){
   if(typeof b.edge!=='string'||b.edge.length>40||!E.addRoad(p.state,m,b.edge))fail('현재 조건에서 연결할 수 없는 도로입니다.');
  }else if(a==='undo'){
   if(b.edge!==undefined&&(typeof b.edge!=='string'||b.edge.length>40))fail('잘못된 도로입니다.');
   if(!E.undoRoad(p.state,b.edge))fail('취소할 현재 턴 도로가 없습니다.');
  }else if(a==='clear'){p.state.draft=[]}
  else if(a==='ready'){p.ready=true}
  else fail('지원하지 않는 동작입니다.');
  p.rev++;
  if(a==='ready'&&r.members.every(p=>p.ready))closeTurn(r);
 }
 p.requests.push(b.requestId);if(p.requests.length>100)p.requests.shift();
 touch(r);return true
}
function json(res,status,data){res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});res.end(JSON.stringify(data))}
async function body(req){if(!String(req.headers['content-type']||'').toLowerCase().startsWith('application/json'))fail('JSON 요청만 지원합니다.',415);let parts=[],n=0;for await(let p of req){n+=p.length;if(n>MAX_BODY)fail('요청이 너무 큽니다.',413);parts.push(p)}try{let x=JSON.parse(Buffer.concat(parts).toString()||'{}');if(!x||Array.isArray(x)||typeof x!=='object')fail('잘못된 JSON입니다.');return x}catch{fail('잘못된 JSON입니다.')}}
const root=path.join(__dirname,'public');
const staticFiles={'/':'index.html','/index.html':'index.html'};
const server=http.createServer(async(req,res)=>{
 let r,p;
 try{
  const url=new URL(req.url,'http://localhost');
  if(req.method==='GET'&&staticFiles[url.pathname]){
   res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-cache','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','X-Frame-Options':'SAMEORIGIN','Content-Security-Policy':"default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'self'"});
   return res.end(fs.readFileSync(path.join(root,staticFiles[url.pathname])));
  }
  if(req.method==='GET'&&url.pathname==='/api/health')return json(res,200,{ok:true,version:'0.7'});
  if(req.method==='GET'&&url.pathname==='/api/rooms')return json(res,200,{rooms:Object.values(rooms).filter(r=>r.phase==='lobby'&&r.config.public&&r.members.length+r.config.levels.length<4).map(publicRoom)});
  if(req.method==='POST'&&url.pathname==='/api/create'){
   let b=await body(req);if(Object.keys(rooms).length>=MAX_ROOMS)fail('방이 너무 많습니다.',503);
   const config=settings(b.config),[p,t]=member(b.name),c=code();
   const r={code:c,host:p.id,config,phase:'lobby',version:1,updated:NOW(),deadline:0,members:[p],bots:[]};rooms[c]=r;persist();return json(res,201,{token:t,snapshot:snapshot(r,p)});
  }
  if(req.method==='POST'&&url.pathname==='/api/join'){
   let b=await body(req);r=roomFor(b.code);if(r.phase!=='lobby')fail('이미 시작한 방입니다.',409);
   if(r.members.length+r.config.levels.length>=4)fail('방이 가득 찼습니다.',409);
   let [p,t]=member(b.name);if(r.members.some(q=>q.name===p.name))fail('같은 닉네임이 있습니다.');
   r.members.push(p);touch(r);persist();return json(res,201,{token:t,snapshot:snapshot(r,p)});
  }
  if(url.pathname==='/api/state'&&req.method==='GET'){
   r=roomFor(url.searchParams.get('room'));p=authenticate(req,r);if(expire(r))persist();return json(res,200,{snapshot:snapshot(r,p)});
  }
  if(url.pathname==='/api/action'&&req.method==='POST'){
   let b=await body(req);r=roomFor(b.room);p=authenticate(req,r);
   if(expire(r))persist();if(action(r,p,b))persist();
   // A successful leave invalidates the session; no private snapshot remains.
   if(!r.members.includes(p))return json(res,200,{left:true});
   return json(res,200,{snapshot:snapshot(r,p)});
  }
  return json(res,404,{error:'페이지를 찾을 수 없습니다.'});
 }catch(e){if(!e.status)console.error(e);return json(res,e.status||500,{error:e.status?e.message:'서버 오류가 발생했습니다.',...(r&&p&&r.members.includes(p)?{snapshot:snapshot(r,p)}:{})})}
});
const timer=setInterval(()=>{let changed=false;for(let [c,r] of Object.entries(rooms)){
 try{if(expire(r))changed=true;if(NOW()-r.updated>24*3600000&&r.phase!=='play'&&r.phase!=='round'){delete rooms[c];changed=true}}catch(e){console.error('room tick error',c,e)}
 }if(changed)try{persist()}catch(e){console.error('save error',e)}},250);
server.on('close',()=>clearInterval(timer));
server.listen(PORT,'0.0.0.0',()=>{
 const p=server.address().port;console.log('바람섬 v0.7 http://localhost:'+p);
 try{for(let l of Object.values(os.networkInterfaces()))for(let a of l||[])if(a.family==='IPv4'&&!a.internal)console.log('같은 네트워크: http://'+a.address+':'+p)}catch{console.log('네트워크 주소 자동 검색을 지원하지 않는 환경입니다.')}
});

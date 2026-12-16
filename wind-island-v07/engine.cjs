
'use strict';
const TERRAINS=['meadow','dune','ridge','lagoon'];
const LANDMARKS=['lighthouse','waterfall','crystal','windmill','garden'];
const T={meadow:{name:'초원',color:'#97ba77'},dune:{name:'모래언덕',color:'#e1c18b'},ridge:{name:'바위산',color:'#a2a9a1'},lagoon:{name:'물가',color:'#76b6bd'},wild:{name:'나침반',color:'#e5d9ac'}};
const P={lighthouse:{name:'등대',points:3,color:'#eb775d'},waterfall:{name:'폭포',points:3,color:'#5d9edb'},crystal:{name:'수정굴',points:4,color:'#bb96d8'},windmill:{name:'풍차',points:4,color:'#e5b870'},garden:{name:'별빛정원',points:5,color:'#8ac7a3'}};
const PORTS=[['북풍','◆','#edbf70'],['달빛','●','#d6c6ff'],['여울','▲','#abe5d5'],['새벽','✚','#ffbba6']];
const DIRS=[[1,0],[1,-1],[0,-1],[-1,0],[-1,1],[0,1]];
const edgeId=(a,b)=>[a,b].sort().join('|');
function rng(seed){let a=seed>>>0;return()=>{a=(a+0x6D2B79F5)>>>0;let t=a;t=Math.imul(t^t>>>15,t|1);t^=t+Math.imul(t^t>>>7,t|61);return((t^t>>>14)>>>0)/4294967296}}
function shuffle(a,r){a=a.slice();for(let i=a.length-1;i>0;i--){let j=Math.floor(r()*(i+1));[a[i],a[j]]=[a[j],a[i]]}return a}
function createMap(size){
 const radius=size==='large'?5:4, r=rng(size==='large'?72911:49381), tiles=[], index={}; 
 for(let q=-radius;q<=radius;q++)for(let s=-radius;s<=radius;s++){
  let d=Math.max(Math.abs(q),Math.abs(s),Math.abs(q+s)); if(d>radius)continue;
  if(d===radius && ((q===radius&&s===0)||(q===-radius&&s===0)||(s===radius&&q===0)||(s===-radius&&q===0)))continue;
  let id=q+','+s,terrain=TERRAINS[Math.floor(r()*4)];let tile={id,q,r:s,terrain,x:Math.sqrt(3)*(q+s/2),y:1.5*s};tiles.push(tile);index[id]=tile;
 }
 let boundary=tiles.filter(t=>DIRS.some(([a,b])=>!index[(t.q+a)+','+(t.r+b)]));
 boundary.sort((a,b)=>Math.atan2(a.y,a.x)-Math.atan2(b.y,b.x));
 let num=size==='large'?8:6, offset=size==='large'?2:1;
 for(let i=0;i<num;i++){let t=boundary[(Math.floor(i*boundary.length/num)+offset)%boundary.length];t.port=i%(num/2)}
 let candidates=shuffle(tiles.filter(t=>t.port===undefined&&Math.max(Math.abs(t.q),Math.abs(t.r),Math.abs(t.q+t.r))<radius),r);
 let placed=[];const count=size==='large'?3:2;
 for(let k=0;k<count;k++)for(let j=0;j<LANDMARKS.length;j++){
  let n=candidates.findIndex(t=>!placed.some(o=>DIRS.some(([a,b])=>t.q===o.q+a&&t.r===o.r+b)));
  if(n<0)n=0;let t=candidates.splice(n,1)[0];t.poi=LANDMARKS[j];placed.push(t);
 }
 let edges=[];for(let t of tiles)for(let [a,b] of DIRS){let neighbor=index[(t.q+a)+','+(t.r+b)];if(neighbor&&t.id<neighbor.id)edges.push({id:edgeId(t.id,neighbor.id),a:t.id,b:neighbor.id})}
 return {size,tiles,index,edges,edgeMap:Object.fromEntries(edges.map(e=>[e.id,e])),ports:tiles.filter(t=>t.port!==undefined),pois:tiles.filter(t=>t.poi)};
}
function createDeck(length,seed){let counts=length==='long'?[12,10,8,6,4]:[9,8,7,5,3];return shuffle([...TERRAINS,'wild'].flatMap((id,i)=>Array(counts[i]).fill(id)),rng(seed))}
function getScore(map,roads,mission,record=0){
 let parent=Object.fromEntries(map.tiles.map(t=>[t.id,t.id]));
 function find(a){while(parent[a]!==a){parent[a]=parent[parent[a]];a=parent[a]}return a}
 for(let id of roads){let e=map.edgeMap[id];if(e)parent[find(e.a)]=find(e.b)}
 const portRoots=new Set(map.ports.map(t=>find(t.id)));let discovered=map.pois.filter(t=>portRoots.has(find(t.id)));
 let pairs=0; for(let i=0;i<PORTS.length;i++){let pair=map.ports.filter(t=>t.port===i);if(pair.length===2&&find(pair[0].id)===find(pair[1].id))pairs++}
 let goals=map.pois.filter(t=>t.poi===mission[0]),targets=map.pois.filter(t=>t.poi===mission[1]);let contract=goals.some(a=>targets.some(b=>find(a.id)===find(b.id)))?6:0;
 let landmark=discovered.reduce((s,t)=>s+P[t.poi].points,0);
 return {landmark,pairs:pairs*8,contract,record,total:landmark+pairs*8+contract+record,discovered:discovered.map(t=>t.id),pairCount:pairs};
}
function newGame(size='small',length='long',limit=0,seed=Date.now()>>>0){let mission=shuffle(LANDMARKS,rng(seed^12345)).slice(0,2);return {version:6,size,length,limit,seed,mission,round:1,turn:0,rounds:size==='large'?3:2,committed:[],draft:[],record:0,history:[],deck:createDeck(length,seed),prev:[],phase:'play'}}
function currentCards(g){return g.deck.slice(g.turn*2,g.turn*2+2)}
function matching(t,u,cards){const m=(x,y)=>y==='wild'||x===y;return cards.length===2&&((m(t,cards[0])&&m(u,cards[1]))||(m(t,cards[1])&&m(u,cards[0])))}
function allRoads(g){return g.committed.concat(g.draft)}
function bonusCount(n){return Math.floor(n/3)}
function getMoves(g,map){
 if(g.phase!=='play')return {kind:'closed',legal:[],bonus:0};let used=new Set(allRoads(g)),start=getScore(map,g.committed,g.mission,g.record),now=getScore(map,allRoads(g),g.mission,g.record);
 let bonus=bonusCount(now.discovered.length)-bonusCount(start.discovered.length)-Math.max(0,g.draft.length-1);
 if(g.draft.length&&bonus<=0)return {kind:'done',legal:[],bonus:0};
 let kind=g.draft.length?'bonus':'regular';let cards=currentCards(g);
 return {kind,bonus:Math.max(0,bonus),legal:map.edges.filter(e=>!used.has(e.id)&&(kind==='bonus'||matching(map.index[e.a].terrain,map.index[e.b].terrain,cards)))}
}
function addRoad(g,map,id){if(!getMoves(g,map).legal.some(e=>e.id===id))return false;g.draft.push(id);return true}
function undoRoad(g,id){let i=id===undefined?g.draft.length-1:g.draft.indexOf(id);if(i<0)return false;g.draft.splice(i);return true}
function finishTurn(g,map){
 if(g.phase!=='play')return false;g.committed.push(...g.draft);g.draft=[];g.prev=currentCards(g);g.turn++;
 if(g.turn===g.deck.length/2){g.record+=getScore(map,g.committed,g.mission).discovered.length;g.phase=g.round===g.rounds?'finished':'round'}
 g.history.push({round:g.round,turn:g.turn,roads:g.committed.slice(),cards:g.prev.slice(),record:g.record,score:getScore(map,g.committed,g.mission,g.record).total});return true
}
function advanceRound(g){if(g.phase!=='round')return false;g.round++;g.turn=0;g.deck=createDeck(g.length,(g.seed+g.round*15731)>>>0);g.phase='play';return true}

const BOT_INFO=[
 {name:'솔바람',avatar:'♣',color:'#a9d9a0'},
 {name:'물결',avatar:'◈',color:'#8ccce4'},
 {name:'노을',avatar:'✦',color:'#f1b39a'}
];
const LEVELS={easy:'초급',normal:'중급',hard:'상급'};
function createMatch(size='small',length='long',limit=0,seed=Date.now()>>>0,levels=['normal','hard']){
 const game=newGame(size,length,limit,seed);
 game.bots=levels.slice(0,3).map((level,i)=>({id:'ai'+i,level:LEVELS[level]?level:'normal',state:newGame(size,length,0,seed),ready:false}));
 return game;
}
function participantList(game){
 return [{id:'me',name:'나',avatar:'✦',color:'#f5c875',level:null,state:game,ready:false},...(game.bots||[]).map((b,i)=>({...BOT_INFO[i],id:b.id,level:b.level,state:b.state,ready:b.ready}))];
}
function phaseAligned(game,bot){
 const s=bot.state;return s.phase===game.phase&&s.round===game.round&&s.turn===game.turn&&s.history.length===game.history.length&&s.prev.join(',')===game.prev.join(',')&&s.deck.join(',')===game.deck.join(',')&&s.mission.join(',')===game.mission.join(',');
}
function aiPotential(map,roads,mission,level){
 // Distances count the number of not-yet-built links; confirmed roads cost zero.
 // It uses only the bot's own roads and the current public objectives.
 const tiles=map.tiles, idx=Object.fromEntries(tiles.map((t,i)=>[t.id,i])), n=tiles.length, used=new Set(roads), adj=Array.from({length:n},()=>[]);
 for(const e of map.edges){let a=idx[e.a],b=idx[e.b],w=used.has(e.id)?0:1;adj[a].push([b,w]);adj[b].push([a,w])}
 const rows={};
 for(const tile of [...map.ports,...map.pois]){
  let d=Array(n).fill(Infinity),active=Array(n).fill(false),queue=[idx[tile.id]];d[queue[0]]=0;active[queue[0]]=true;
  for(let k=0;k<queue.length;k++){const u=queue[k];active[u]=false;for(let [v,w] of adj[u])if(d[u]+w<d[v]){d[v]=d[u]+w;if(!active[v]){active[v]=true;queue.push(v)}}}
  rows[tile.id]=d;
 }
 const tasks=[];
 for(const t of map.pois)tasks.push({pairs:map.ports.map(p=>[t.id,p.id]),value:P[t.poi].points+(level==='hard'?2:0),kind:'poi'});
 for(let i=0;i<PORTS.length;i++){const ports=map.ports.filter(t=>t.port===i);if(ports.length===2)tasks.push({pairs:[[ports[0].id,ports[1].id]],value:8,kind:'port'})}
 tasks.push({pairs:map.pois.filter(t=>t.poi===mission[0]).flatMap(a=>map.pois.filter(t=>t.poi===mission[1]).map(b=>[a.id,b.id])),value:6,kind:'contract'});
 for(let task of tasks)task.old=Math.min(...task.pairs.map(([x,y])=>rows[x][idx[y]]));
 const weight=d=>d===0?1:1/Math.pow(1+d,level==='hard'?1.35:2.1);
 return edge=>{
  let a=idx[edge.a],b=idx[edge.b],gain=0,immediate=0,found=0;
  for(let task of tasks){
   if(task.old===0)continue;
   let best=task.old;
   for(let [x,y] of task.pairs){const X=rows[x],Y=rows[y];best=Math.min(best,X[a]+Y[b],X[b]+Y[a])}
   if(best===0){immediate+=task.value;if(task.kind==='poi')found++}
   if(best<task.old)gain+=task.value*(weight(best)-weight(task.old))
  }
  return {gain,immediate,found};
 };
}
function pickBotRoad(s,map,level,random){
 const legal=getMoves(s,map).legal;
 if(!legal.length)return null;
 const roads=allRoads(s);
 const evalEdge=aiPotential(map,roads,s.mission,level);
 // Beginner examines few possible routes; intermediate examines a subset;
 // expert considers every legal move and values future connections.
 let choices=level==='easy'?shuffle(legal,random).slice(0,5):level==='normal'?shuffle(legal,random).slice(0,Math.min(30,legal.length)):legal;
 let best=null,bestValue=-Infinity;
 for(let e of choices){let v=evalEdge(e);let value;
  if(level==='easy')value=v.immediate*.65+v.gain*.45+random()*2.3;
  else if(level==='normal')value=v.gain*1.8+v.immediate*.35+random()*.55;
  else value=v.gain*2.6+v.immediate*.25+v.found*.4+random()*.025;
  if(value>bestValue){best=e;bestValue=value}
 }
 return best;
}
function planBot(game,map,bot){
 if(game.phase!=='play'||bot.ready||!phaseAligned(game,bot))return false;
 let s=bot.state,random=rng((game.seed^((Number(bot.id.slice(2))+1)*0x9E3779B9)^(game.round*104729)^(game.turn*8191))>>>0);
 s.draft=[];let cap=map.edges.length;
 while(cap--){let edge=pickBotRoad(s,map,bot.level,random);if(!edge)break;if(!addRoad(s,map,edge.id))throw Error('AI illegal link')}
 bot.ready=true;return true
}
function finishMatchTurn(game,map){
 if(game.phase!=='play')return false;
 const bots=game.bots||[];
 if(bots.some(b=>!phaseAligned(game,b)))throw Error('AI turn synchronization');
 for(let bot of bots)if(!bot.ready)planBot(game,map,bot);
 for(let bot of bots){if(!finishTurn(bot.state,map))throw Error('AI turn failed');bot.ready=false}
 if(!finishTurn(game,map))throw Error('player turn failed');
 if(bots.some(b=>!phaseAligned(game,b)))throw Error('AI post-turn synchronization');
 return true;
}
function advanceMatchRound(game){
 if(game.phase!=='round')return false;
 for(let bot of game.bots||[]){if(!phaseAligned(game,bot))throw Error('AI round synchronization');advanceRound(bot.state);bot.ready=false;}
 return advanceRound(game);
}
function rankMatch(game,map){
 const p=participantList(game).map(p=>({...p,score:getScore(map,p.state.committed,p.state.mission,p.state.record)})).sort((a,b)=>b.score.total-a.score.total);
 p.forEach((x,i)=>x.rank=i&&p[i-1].score.total===x.score.total?p[i-1].rank:i+1);
 return p;
}
function validateMatch(game,map){
 if(game.version!==6||!Array.isArray(game.bots)||game.bots.length>3)throw Error('save version');
 const states=participantList(game);
 for(let p of states){let s=p.state,roads=allRoads(s);if(!Array.isArray(s.history)||!Array.isArray(s.deck)||new Set(roads).size!==roads.length||!roads.every(x=>map.edgeMap[x]))throw Error('invalid saved roads');}
 for(let [i,b] of game.bots.entries())if(b.id!=='ai'+i||!LEVELS[b.level]||!phaseAligned(game,b))throw Error('invalid saved AI');
 return true
}
function validateMap(map){
 let seen=new Set(),visited=new Set([map.tiles[0].id]),queue=[map.tiles[0].id];
 for(let t of map.tiles){if(seen.has(t.id)||!TERRAINS.includes(t.terrain)||!Number.isFinite(t.x+t.y)||(t.poi&&t.port!==undefined))throw Error('invalid tile');seen.add(t.id)}
 let edgeSet=new Set();
 for(let e of map.edges){if(edgeSet.has(e.id)||!map.index[e.a]||!map.index[e.b]||!DIRS.some(([a,b])=>map.index[e.a].q+a===map.index[e.b].q&&map.index[e.a].r+b===map.index[e.b].r))throw Error('invalid edge');edgeSet.add(e.id)}
 for(let i=0;i<queue.length;i++){for(let e of map.edges)if(e.a===queue[i]||e.b===queue[i]){let b=e.a===queue[i]?e.b:e.a;if(!visited.has(b)){visited.add(b);queue.push(b)}}}
 if(visited.size!==map.tiles.length)throw Error('disconnected map');
 for(let i=0;i<map.ports.length/2;i++){if(map.ports.filter(t=>t.port===i).length!==2)throw Error('invalid ports')}
 return true
}

module.exports={TERRAINS,LANDMARKS,T,P,BOT_INFO,LEVELS,createMap,validateMap,newGame,currentCards,getScore,allRoads,getMoves,addRoad,undoRoad,finishTurn,advanceRound,pickBotRoad,rng};

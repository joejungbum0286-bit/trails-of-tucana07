'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),{spawn}=require('node:child_process'),vm=require('node:vm');
const html=fs.readFileSync(path.join(__dirname,'../public/index.html'),'utf8');
const scripts=[...html.matchAll(/<script[^>]*>([\s\S]*?)<\/script>/g)].map(x=>x[1]),ids=[...html.matchAll(/\bid="([^"]+)"/g)].map(x=>x[1]);
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'wind-client-'));let child,base;
async function boot(){child=spawn(process.execPath,[path.join(__dirname,'../server.cjs')],{env:{...process.env,PORT:'0',WIND_DATA:path.join(tmp,'rooms.json')},stdio:['ignore','pipe','pipe']});child.stderr.on('data',d=>process.stderr.write(d));await new Promise((resolve,reject)=>{let b='',t=setTimeout(()=>reject(Error('timeout')),5000);child.stdout.on('data',d=>{b+=d;let m=b.match(/http:\/\/localhost:(\d+)/);if(m){base='http://127.0.0.1:'+m[1];clearTimeout(t);resolve()}})})}
function client(name,store={}){
 const nodes=Object.fromEntries(ids.map(id=>[id,{id,dataset:{},style:{},classList:{add(){},remove(){},toggle(){}},open:false,innerHTML:'',textContent:'',value:'',checked:false,disabled:false,addEventListener(){},querySelectorAll(){return[]},setAttribute(){},showModal(){this.open=true},show(){this.open=true},close(){this.open=false}}]));
 Object.assign(nodes.netSize,{value:'small'});Object.assign(nodes.netLength,{value:'standard'});Object.assign(nodes.netLimit,{value:'60'});Object.assign(nodes.netAiCount,{value:'0'});Object.assign(nodes.netName,{value:name});Object.assign(nodes.botCount,{value:'2'});
 let ctx=vm.createContext({console,assert,document:{getElementById:id=>nodes[id]??null,querySelectorAll:()=>[]},localStorage:{getItem:k=>store[k]??null,setItem:(k,v)=>store[k]=v,removeItem:k=>delete store[k]},setTimeout:()=>1,clearTimeout(){},setInterval:()=>1,clearInterval(){},confirm:()=>true,navigator:{},window:{},URLSearchParams,AbortController,location:{origin:base,search:''},fetch:(url,opts)=>fetch(base+url,opts)});
 for(let script of scripts)vm.runInContext(script,ctx);
 return {run:s=>vm.runInContext(s,ctx),nodes,store}
}
async function main(){
 await boot();let a=client('화면A'),b=client('화면B');
 await a.run("enterOnline('create')");let code=a.run('net.session.room');assert(a.nodes.lobbyDialog.open);
 b.nodes.netCode.value=code;await b.run("enterOnline('join')");assert(b.nodes.lobbyDialog.open);
 await a.run('pollNetwork()');assert(a.nodes.lobbyRoster.innerHTML.includes('화면B'));
 await a.run("netAction('lobbyReady',{ready:true})");await b.run("netAction('lobbyReady',{ready:true})");await a.run('pollNetwork()');
 await a.run("netAction('start')");await b.run('pollNetwork()');assert(a.run('onlineActive()'));assert(b.run('onlineActive()'));assert(!a.nodes.lobbyDialog.open);assert.equal(a.run('g.deck.filter(Boolean).length'),2);assert.equal(a.run("participants().find(p=>p.id!=='me').state"),undefined);
 assert(!a.nodes.doneBtn.disabled);assert(a.nodes.map.innerHTML.includes('data-tile='));
 await a.run("netAction('road',{edge:getMoves(g,map).legal[0].id})");assert.equal(a.run('g.draft.length'),1);
 await a.run("netAction('undo')");assert.equal(a.run('g.draft.length'),0);
 await a.run("netAction('road',{edge:getMoves(g,map).legal[0].id})");
 await a.run("netAction('ready')");assert(a.nodes.doneBtn.disabled);assert.equal(a.nodes.doneBtn.textContent,'완료됨');assert.equal(a.run('g.turn'),0);
 await b.run("netAction('ready')");await a.run('pollNetwork()');assert.equal(a.run('g.turn'),1);assert(!a.nodes.doneBtn.disabled);
 // Retain reconnect token locally; reconstruct a new browser context and explicitly resume.
 let saved=a.store;a.run('switchLocal(false)');assert(!a.run('onlineActive()'));a=client('화면A',saved);for(let i=0;i<100&&!a.run('onlineActive()');i++)await new Promise(r=>setTimeout(r,10));assert(a.run('onlineActive()'));assert.equal(a.run('g.turn'),1);
 // Complete normal network game from two independently executing UI contexts.
 while(a.run("g.phase!=='finished'")){
  if(a.run("g.phase==='round'")){assert(a.nodes.roundDialog.open);await a.run("netAction('roundReady')");assert(a.nodes.nextRound.disabled);await b.run("netAction('roundReady')");await a.run('pollNetwork()');assert(!a.nodes.roundDialog.open);continue}
  await a.run("netAction('ready')");await b.run("netAction('ready')");await a.run('pollNetwork()')
 }
 assert(a.nodes.resultDialog.open);assert(a.nodes.rankList.innerHTML.includes('화면B'));assert(a.run('participants().every(p=>p.state)'));
 let other=a.run("participants().find(p=>p.id!=='me').id");a.nodes.resultSelect.value=other;a.run("$('reviewBtn').onclick()");assert.equal(a.run('viewPlayer'),other);assert(a.nodes.scoreOwner.textContent.includes('화면B'));
 a.run("$('resultsBtn').onclick()");a.nodes.resultSelect.value=other;a.run("$('replayBtn').onclick()");assert(a.run('replayMode'));a.run("$('replayNext').onclick()");assert.equal(a.run('replayIndex'),1);a.run("$('replayClose').onclick()");assert(!a.run('replayMode'));
 // Local mode is still playable.
 a.run('switchLocal(false)');assert(!a.run('onlineActive()'));assert.equal(a.run('g.bots.length'),2);a.run('endTurn()');assert.equal(a.run('g.turn'),1);
 console.log('Client-handler test passed: real HTTP lobby/create/join/ready, shared turns, locked moves, reconnect, round transition, result, map comparison, replay, and local fallback. DOM stubs only.')
}
main().catch(e=>{console.error(e);process.exitCode=1}).finally(()=>{if(child)child.kill();fs.rmSync(tmp,{recursive:true,force:true})});

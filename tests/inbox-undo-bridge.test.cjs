const {test}=require('node:test');
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const source=fs.readFileSync(path.join(__dirname,'../portal.js'),'utf8');
const between=(start,end)=>source.slice(source.indexOf(start),source.indexOf(end,source.indexOf(start)));
const waitSource=between(' function waitForAccess(','\n async function mount('),contextSource=between(' function studioContext(){','\n function workspace()');
const deferred=()=>{let resolve;const promise=new Promise(yes=>{resolve=yes;});return {promise,resolve};};
async function settle(){for(let i=0;i<8;i++)await Promise.resolve();}
function fixture(){
 let now=0,seq=0,currentRoute='/admin';const timers=new Map(),calls=[],pending=deferred();
 const clock={setTimeout(fn,delay){const id=++seq;timers.set(id,{fn,at:now+delay});return id;},clearTimeout(id){timers.delete(id);},advance(ms){const target=now+ms;for(;;){const due=[...timers].filter(([,r])=>r.at<=target).sort((a,b)=>a[1].at-b[1].at)[0];if(!due)break;now=due[1].at;timers.delete(due[0]);due[1].fn();}now=target;}};
 const state={user:{id:'synthetic-staff'},mode:'live',projects:[],entries:[],comments:[],decisions:[],members:[],selected:null},mfa={required:false},noop=()=>{};
 const deps={state,epoch:1,settingsEngineFailed:false,settingsEnginePromise:null,ensureSettingsEngine:noop,mercuryBillingEngineFailed:false,mercuryBillingEnginePromise:null,ensureClientsEngine:noop,clientsEngineFailed:false,clientsEnginePromise:null,ensureMercuryBillingEngine:noop,teamView:()=>true,mfa,route:()=>currentRoute,draw:noop,es:()=>true,window:{UMBER_BASE:''},api:()=>({google(body,options){calls.push({body,options});return pending.promise;}}),loadProject:noop,studio:()=>null,studioProjectBody:noop,newProject:noop,studioEditProject:noop,studioProfile:()=>null,projectReady:()=>false,editor:noop,studioSaveTask:noop,studioSaveProfile:noop,dialog:noop,document:{},current:()=>null,releasePreviews:noop,setTimeout:clock.setTimeout,clearTimeout:clock.clearTimeout};
 const ctx=new Function(...Object.keys(deps),waitSource+'\n'+contextSource+'\nreturn studioContext();')(...Object.values(deps));
 return {ctx,state,mfa,clock,calls,pending,timers,setRoute:v=>{currentRoute=v;}};
}
test('Undo accepts a delayed confirmed response after15s with captured payload and signal unchanged',async()=>{
 const h=fixture(),controller=new AbortController(),body={action:'gmail_undo_thread_action',undo_token:'synthetic-opaque',idempotency_key:'synthetic-key',confirmed:true},p=h.ctx.googleRequest(body,{signal:controller.signal});let done=false;p.then(()=>{done=true;},()=>{done=true;});
 h.clock.advance(30000);await settle();assert.equal(done,false);assert.equal(h.calls.length,1);assert.equal(h.calls[0].body,body);assert.equal(h.calls[0].options.signal,controller.signal);
 const result={ok:true,operation:'undo'};h.pending.resolve(result);assert.equal(await p,result);assert.equal(h.timers.size,0);
});
test('Undo deadline is60s, never replays a late completion, and normal Google requests retain15s',async()=>{
 for(const action of ['gmail_undo_thread_action','gmail_thread_action','gmail_list','status','gmail_undo_thread_action_extra']){
  const h=fixture(),p=h.ctx.googleRequest({action}),limit=action==='gmail_undo_thread_action'?60000:15000;let success=0;p.then(()=>{success++;},()=>{});h.clock.advance(limit-1);await settle();assert.equal(success,0);
  const rejected=assert.rejects(p,/ACCESS_CHECK_TIMEOUT/);h.clock.advance(1);await rejected;h.pending.resolve({ok:true});await settle();assert.equal(success,0);assert.equal(h.calls.length,1);assert.equal(h.timers.size,0);
 }
});
test('A delayed Undo result is discarded when account, MFA or permitted route changes',async()=>{
 for(const change of [h=>{h.state.user={id:'other'};},h=>{h.mfa.required=true;},h=>h.setRoute('/portal/reset')]){
  const h=fixture(),p=h.ctx.googleRequest({action:'gmail_undo_thread_action'});h.clock.advance(20000);change(h);const rejected=assert.rejects(p,/OPERATION_STALE/);h.pending.resolve({ok:true});await rejected;assert.equal(h.calls.length,1);assert.equal(h.timers.size,0);
 }
});

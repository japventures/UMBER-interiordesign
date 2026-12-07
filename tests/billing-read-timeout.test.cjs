const {test}=require('node:test');
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const source=fs.readFileSync(path.join(__dirname,'../portal.js'),'utf8');
const waitStart=source.indexOf(' function waitForAccess('),waitEnd=source.indexOf('\n async function mount(',waitStart);
const contextStart=source.indexOf(' function studioContext(){'),contextEnd=source.indexOf('\n function workspace()',contextStart);
assert.ok(waitStart>0&&waitEnd>waitStart&&contextStart>0&&contextEnd>contextStart);
const waitSource=source.slice(waitStart,waitEnd),contextSource=source.slice(contextStart,contextEnd);
const deferred=()=>{let resolve,reject;const promise=new Promise((yes,no)=>{resolve=yes;reject=no;});return {promise,resolve,reject};};
async function settle(){for(let i=0;i<8;i++)await Promise.resolve();}
function fakeClock(){
 let now=0,sequence=0;const timers=new Map();
 return {timers,setTimeout(fn,delay){const id=++sequence;timers.set(id,{fn,due:now+delay});return id;},clearTimeout(id){timers.delete(id);},advance(ms){const target=now+ms;for(;;){const due=[...timers].filter(([,row])=>row.due<=target).sort((a,b)=>a[1].due-b[1].due)[0];if(!due)break;now=due[1].due;timers.delete(due[0]);due[1].fn();}now=target;},now:()=>now};
}
function fixture({respond}={}){
 const clock=fakeClock(),state={user:{id:'synthetic-staff'},mode:'live',projects:[],entries:[],comments:[],decisions:[],members:[],selected:null},mfa={required:false},calls=[];let team=true;const noop=()=>{};
 const service={settings:async(body,options)=>{calls.push({body,options});return respond?respond(body,options):{ok:true};}};
 const deps={state,epoch:1,settingsEngineFailed:false,settingsEnginePromise:null,ensureSettingsEngine:noop,mercuryBillingEngineFailed:false,mercuryBillingEnginePromise:null,ensureClientsEngine:noop,clientsEngineFailed:false,clientsEnginePromise:null,ensureMercuryBillingEngine:noop,teamView:()=>team,mfa,route:()=>'/admin',draw:noop,es:()=>true,window:{UMBER_BASE:''},api:()=>service,loadProject:noop,studio:()=>null,studioProjectBody:noop,newProject:noop,studioEditProject:noop,studioProfile:()=>null,projectReady:()=>false,editor:noop,studioSaveTask:noop,studioSaveProfile:noop,dialog:noop,document:{},current:()=>null,releasePreviews:noop,setTimeout:clock.setTimeout,clearTimeout:clock.clearTimeout};
 const result=new Function(...Object.keys(deps),waitSource+'\n'+contextSource+'\nreturn {ctx:studioContext(),waitForAccess,setEpoch(value){epoch=value;}};')(...Object.values(deps));
 return {...result,state,mfa,calls,clock,setTeam(value){team=value;}};
}
test('Mercury invoice and account reads survive the old fifteen second deadline and accept sixteen to thirty second responses',async()=>{
 for(const action of ['billing_mercury_invoices','billing_mercury_accounts'])for(const delay of [16000,30000]){
  const d=deferred(),h=fixture({respond:()=>d.promise}),controller=new AbortController(),pending=h.ctx.settingsRequest({action},{signal:controller.signal});let settled=false;pending.then(()=>{settled=true;},()=>{settled=true;});
  h.clock.advance(15001);await settle();assert.equal(settled,false);assert.equal(h.calls.length,1);assert.equal(h.calls[0].options.signal,controller.signal);assert.equal(h.calls[0].options.ownerId,'synthetic-staff');assert.equal(h.calls[0].options.guard,h.ctx.valid);
  h.clock.advance(delay-15001);const expected={source:'mercury',synthetic:true,action};d.resolve(expected);assert.equal(await pending,expected);assert.equal(h.clock.timers.size,0);
 }
});
test('Settings reads, connection mutations and other operations retain their fifteen second deadline',async()=>{
 for(const action of ['company_get','company_save','billing_status','billing_connect','billing_disconnect','billing_mercury_invoices_extra','notifications_save']){
  const d=deferred(),h=fixture({respond:()=>d.promise}),pending=h.ctx.settingsRequest({action},{timeout:60000});let settled=false;pending.then(()=>{settled=true;},()=>{settled=true;});
  h.clock.advance(14999);await settle();assert.equal(settled,false);const failed=assert.rejects(pending,/ACCESS_CHECK_TIMEOUT/);h.clock.advance(1);await failed;assert.equal(h.clock.timers.size,0);d.resolve({late:true});await settle();assert.equal(h.calls.length,1);
 }
 const d=deferred(),h=fixture(),pending=h.waitForAccess(d.promise),failed=assert.rejects(pending,/ACCESS_CHECK_TIMEOUT/);h.clock.advance(15000);await failed;assert.equal(h.clock.timers.size,0);
});
test('Mercury read deadlines remain bounded at sixty seconds and late success cannot replace the timeout',async()=>{
 for(const action of ['billing_mercury_invoices','billing_mercury_accounts']){
  const d=deferred(),h=fixture({respond:()=>d.promise}),pending=h.ctx.settingsRequest({action});let success=0,failures=0;pending.then(()=>{success++;},()=>{failures++;});
  h.clock.advance(59999);await settle();assert.equal(success,0);assert.equal(failures,0);const failed=assert.rejects(pending,/ACCESS_CHECK_TIMEOUT/);h.clock.advance(1);await failed;assert.equal(h.clock.timers.size,0);d.resolve({late:true});await settle();assert.equal(success,0);assert.equal(failures,1);assert.equal(h.calls.length,1);
 }
});
test('Owner, authorization epoch and MFA changes still discard read responses before and after the old deadline',async()=>{
 for(const action of ['billing_mercury_invoices','billing_mercury_accounts'])for(const changeAt of [10000,20000])for(const change of [h=>{h.state.user={id:'replacement-owner'};},h=>h.setEpoch(2),h=>{h.mfa.required=true;}]){
  const d=deferred(),h=fixture({respond:()=>d.promise}),pending=h.ctx.settingsRequest({action});h.clock.advance(changeAt);change(h);assert.equal(h.calls[0].options.guard(),false);h.clock.advance(30000-changeAt);const rejected=assert.rejects(pending,/OPERATION_STALE/);d.resolve({private:'synthetic-response'});await rejected;assert.equal(h.clock.timers.size,0);assert.equal(h.calls.length,1);
 }
});
test('A delayed Mercury error keeps its HTTP status and safe code through the extended Settings bridge',async()=>{
 const d=deferred(),h=fixture({respond:()=>d.promise}),pending=h.ctx.settingsRequest({action:'billing_mercury_invoices'});h.clock.advance(30000);const failed=assert.rejects(pending,e=>e.code==='BILLING_PROVIDER_RATE_LIMITED'&&e.status===429);d.reject(Object.assign(Error('BILLING_PROVIDER_RATE_LIMITED'),{code:'BILLING_PROVIDER_RATE_LIMITED',status:429}));await failed;assert.equal(h.clock.timers.size,0);
});

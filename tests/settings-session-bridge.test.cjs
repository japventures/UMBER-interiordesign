const {test}=require('node:test');
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const serviceSource=fs.readFileSync(path.join(__dirname,'../portal-service.js'),'utf8'),portalSource=fs.readFileSync(path.join(__dirname,'../portal.js'),'utf8');
function serviceFixture({session={access_token:'synthetic-session',user:{id:'synthetic-staff'}},respond,getSession}={}){
 const calls=[],fake={auth:{async getSession(){return getSession?getSession():{data:{session},error:null};}}},context={window:{UMBER_PORTAL_CONFIG:{enabled:true,supabaseUrl:'https://fictional.supabase.co',publishableKey:'sb_publishable_fictional_test_only'}},location:{hash:''},URL,URLSearchParams,atob,TextEncoder,AbortController,fake,fetch:async(url,options)=>{calls.push({url,options});return respond?respond(url,options):{ok:true,status:200,json:async()=>({ok:true})};}};
 vm.runInNewContext(serviceSource.replace('let clientPromise;','let clientPromise=Promise.resolve(fake);'),context);return {api:context.window.UMBERPortalService,calls};
}
function bridgeFixture({mode='live',respond,available=true,projectsRespond,loadRespond}={}){
 const start=portalSource.indexOf(' function studioContext(){'),end=portalSource.indexOf('\n function workspace()',start);assert.ok(start>=0&&end>start);const fn=portalSource.slice(start,end);
 const state={user:{id:'synthetic-staff'},mode,projects:[],entries:[],comments:[],decisions:[],members:[],selected:null},mfa={required:false},calls=[],loaded=[],navigated=[];let team=true;const noop=()=>{};
 const service={projects:async()=>projectsRespond?projectsRespond():[],settings:available?async(body,options)=>{calls.push({body,options});return respond?respond(body):{ok:true};}:undefined,client:async()=>({synthetic:true}),securityCapabilities:async()=>({phoneUpdate:true})};
 const deps={state,epoch:1,settingsEngineFailed:false,settingsEnginePromise:null,ensureSettingsEngine:noop,mercuryBillingEngineFailed:false,mercuryBillingEnginePromise:null,ensureClientsEngine:noop,clientsEngineFailed:false,clientsEnginePromise:null,ensureMercuryBillingEngine:noop,teamView:()=>team,mfa,route:()=>'/admin',draw:noop,es:()=>true,window:{UMBER_BASE:'',UMBERPortalSecurityAPI:{create:options=>options}},waitForAccess:x=>x,api:()=>service,loadProject:async id=>{loaded.push(id);state.selected=id;if(loadRespond)await loadRespond(id);},studio:()=>({navigate:(...args)=>navigated.push(args)}),studioProjectBody:noop,newProject:noop,studioEditProject:noop,studioProfile:()=>null,projectReady:()=>false,editor:noop,studioSaveTask:noop,studioSaveProfile:noop,dialog:noop,document:{},current:()=>null,releasePreviews:noop};
 const result=new Function(...Object.keys(deps),fn+'\nreturn {ctx:studioContext(),setEpoch(value){epoch=value;}};')(...Object.values(deps));return {...result,state,mfa,calls,loaded,navigated,setTeam:value=>{team=value;}};
}
test('Global settings use only the private settings endpoint with the current session and cancellation signal',async()=>{
 const h=serviceFixture(),signal=new AbortController().signal;await h.api.settings({action:'company_get'},{signal});const c=h.calls[0];assert.equal(h.calls.length,1);assert.equal(c.url,'https://fictional.supabase.co/functions/v1/portal-settings');assert.equal(c.options.headers.Authorization,'Bearer synthetic-session');assert.equal(c.options.signal,signal);assert.equal(c.options.credentials,'omit');assert.equal(c.options.cache,'no-store');assert.equal(c.options.referrerPolicy,'no-referrer');assert.deepEqual(JSON.parse(c.options.body),{action:'company_get'});assert.doesNotMatch(c.url,/portal-admin|google|mail/);
});
test('Settings require a session, an action and a bounded request before network access',async()=>{
 const a=serviceFixture({session:null});await assert.rejects(a.api.settings({action:'status'}),/AUTH_REQUIRED/);assert.equal(a.calls.length,0);const b=serviceFixture();await b.api.settings({action:'template_save',description:'x'.repeat(100000)});assert.equal(b.calls.length,1);const bytes=serviceFixture();await assert.rejects(bytes.api.settings({action:'template_save',description:'😀'.repeat(530000)}),/REQUEST_TOO_LARGE/);await assert.rejects(bytes.api.settings({}),/SETTINGS_UNAVAILABLE/);assert.equal(bytes.calls.length,0);const google=serviceFixture();await assert.rejects(google.api.google({action:'status',description:'x'.repeat(66000)}),/REQUEST_TOO_LARGE/);assert.equal(google.calls.length,0);
});
test('Settings authorization failures preserve safe status and code without rendering upstream error text',async()=>{
 const denied=serviceFixture({respond:()=>({ok:false,status:403,json:async()=>({error:'SETTINGS_OWNER_REQUIRED'})})});await assert.rejects(denied.api.settings({action:'status'}),e=>e.code==='SETTINGS_OWNER_REQUIRED'&&e.status===403);
 const bad=serviceFixture({respond:()=>({ok:false,status:500,json:async()=>({error:'<private secret response>'})})});await assert.rejects(bad.api.settings({action:'status'}),e=>e.code==='SETTINGS_UNAVAILABLE'&&e.status===500&&!e.message.includes('private'));
});
test('Public Auth settings enable phone verification only when the actual phone provider is enabled',async()=>{
 for(const external of [{phone:true},{phone:false},{}]){const h=serviceFixture({respond:()=>({ok:true,status:200,json:async()=>({external})})});assert.equal((await h.api.securityCapabilities()).phoneUpdate,external.phone===true);const c=h.calls[0];assert.equal(c.url,'https://fictional.supabase.co/auth/v1/settings');assert.equal(c.options.headers.Authorization,undefined);assert.equal(c.options.headers.apikey,'sb_publishable_fictional_test_only');assert.equal(c.options.cache,'no-store');assert.equal(c.options.credentials,'omit');}
 const denied=serviceFixture({respond:()=>({ok:false,status:403})});assert.equal((await denied.api.securityCapabilities()).phoneUpdate,false);
});
test('The Settings bridge requires a live authorized team session and current MFA state',async()=>{
 const h=bridgeFixture();await h.ctx.settingsRequest({action:'status'},{guard:()=>true,ownerId:'forged-owner'});assert.equal(h.calls.length,1);assert.equal(h.calls[0].options.ownerId,'synthetic-staff');assert.equal(h.calls[0].options.guard,h.ctx.valid);h.setTeam(false);await assert.rejects(h.ctx.settingsRequest({action:'status'}),/FORBIDDEN/);h.setTeam(true);h.mfa.required=true;await assert.rejects(h.ctx.settingsRequest({action:'status'}),/FORBIDDEN/);h.mfa.required=false;h.state.deniedAdmin=true;await assert.rejects(h.ctx.settingsRequest({action:'status'}),/FORBIDDEN/);assert.equal(h.calls.length,1);
 const demo=bridgeFixture({mode:'demo'});await assert.rejects(demo.ctx.settingsRequest({action:'status'}),/FORBIDDEN/);assert.equal(demo.calls.length,0);
});
test('Old Settings contexts are invalidated by a new owner or a new authorization epoch of the same owner',async()=>{
 const h=bridgeFixture();h.setEpoch(2);await assert.rejects(h.ctx.settingsRequest({action:'company_get'}),/FORBIDDEN/);assert.equal(h.calls.length,0);
 const owner=bridgeFixture();owner.state.user={id:'replacement'};await assert.rejects(owner.ctx.settingsRequest({action:'company_get'}),/FORBIDDEN/);assert.equal(owner.calls.length,0);
});
test('Settings responses are discarded after owner, epoch or MFA changes while awaiting the private endpoint',async()=>{
 for(const change of [h=>h.state.user={id:'replacement'},h=>h.setEpoch(2),h=>h.mfa.required=true]){let release;const h=bridgeFixture({respond:()=>new Promise(resolve=>{release=resolve;})}),pending=h.ctx.settingsRequest({action:'team_list'});change(h);release({members:[]});await assert.rejects(pending,/OPERATION_STALE/);assert.equal(h.calls.length,1);}
});
test('A missing settings connector fails explicitly without falling back to another API',async()=>{
 const h=bridgeFixture({available:false});await assert.rejects(h.ctx.settingsRequest({action:'status'}),/SETTINGS_UNAVAILABLE/);assert.equal(h.calls.length,0);
});
test('The Security facade receives the captured owner and the same strong Settings session guard',async()=>{
 const h=bridgeFixture(),facade=h.ctx.securityAPI;assert.equal(facade.userId,'synthetic-staff');assert.equal(facade.valid(),true);assert.equal((await facade.client()).synthetic,true);assert.equal((await facade.capabilities()).phoneUpdate,true);h.setEpoch(2);assert.equal(facade.valid(),false);
 const mfa=bridgeFixture();mfa.mfa.required=true;assert.equal(mfa.ctx.securityAPI.valid(),false);
});


test('A new project opens only after the refreshed authorized index contains it and the same owner remains valid',async()=>{
 const unknown=bridgeFixture({projectsRespond:async()=>[{id:'allowed'}]});await assert.rejects(unknown.ctx.openCreatedProject('unlisted'),/FORBIDDEN/);assert.deepEqual(unknown.loaded,[]);assert.deepEqual(unknown.state.projects,[]);
 let release;const stale=bridgeFixture({projectsRespond:()=>new Promise(resolve=>{release=resolve;})}),pending=stale.ctx.openCreatedProject('created');stale.state.user={id:'replacement'};release([{id:'created'}]);await assert.rejects(pending,/OPERATION_STALE/);assert.deepEqual(stale.loaded,[]);assert.deepEqual(stale.state.projects,[]);
 const allowed=bridgeFixture({projectsRespond:async()=>[{id:'created',name:'Created project'}]});await allowed.ctx.openCreatedProject('created');assert.deepEqual(allowed.loaded,['created']);assert.deepEqual(allowed.navigated,[['project','stages']]);assert.equal(allowed.state.projects[0].id,'created');
 let finish;const revoked=bridgeFixture({projectsRespond:async()=>[{id:'created'}],loadRespond:()=>new Promise(resolve=>{finish=resolve;})}),loading=revoked.ctx.openCreatedProject('created');await new Promise(resolve=>setImmediate(resolve));revoked.mfa.required=true;finish();await loading;assert.deepEqual(revoked.navigated,[]);
});


test('Deferred session lookup cannot send a Settings body with a replacement owner or expired authorization epoch',async()=>{
 for(const replacement of [true,false]){let release,authorized=true;const h=serviceFixture({getSession:()=>new Promise(resolve=>{release=resolve;})}),pending=h.api.settings({action:'company_save',company:{trade_name:'Original owner draft'}},{ownerId:'synthetic-staff',guard:()=>authorized});await new Promise(resolve=>setImmediate(resolve));authorized=false;release({data:{session:{access_token:replacement?'replacement-token':'synthetic-session',user:{id:replacement?'replacement-staff':'synthetic-staff'}}},error:null});await assert.rejects(pending,/OPERATION_STALE/);assert.equal(h.calls.length,0);}
 const wrongOwner=serviceFixture({session:{access_token:'replacement-token',user:{id:'replacement-staff'}}});await assert.rejects(wrongOwner.api.settings({action:'company_save'},{ownerId:'synthetic-staff',guard:()=>true}),/OPERATION_STALE/);assert.equal(wrongOwner.calls.length,0);
});

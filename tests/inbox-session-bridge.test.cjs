const {test}=require('node:test');
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
function fixture({session={access_token:'synthetic-session'},respond}={}){
 const calls=[],fake={auth:{async getSession(){return {data:{session},error:null};}}};
 const context={window:{UMBER_PORTAL_CONFIG:{enabled:true,supabaseUrl:'https://fictional.supabase.co',publishableKey:'sb_publishable_fictional_test_only'}},location:{hash:''},URL,URLSearchParams,atob,TextEncoder,AbortController,fake,fetch:async(url,options)=>{calls.push({url,options});return respond?respond():{ok:true,status:200,json:async()=>({ok:true})};}};
 vm.createContext(context);const source=fs.readFileSync(path.join(__dirname,'../portal-service.js'),'utf8').replace('let clientPromise;','let clientPromise=Promise.resolve(fake);');vm.runInContext(source,context);return {api:context.window.UMBERPortalService,calls};
}
test('internal comments use only their dedicated endpoint and current caller session',async()=>{
 const h=fixture(),signal=new AbortController().signal;await h.api.mailCollaboration({action:'comment',body:'Internal note only'},{signal});assert.equal(h.calls.length,1);const c=h.calls[0];assert.equal(c.url,'https://fictional.supabase.co/functions/v1/portal-mail-collaboration');assert.equal(c.options.headers.Authorization,'Bearer synthetic-session');assert.equal(c.options.signal,signal);assert.equal(c.options.credentials,'omit');assert.equal(c.options.cache,'no-store');assert.equal(JSON.parse(c.options.body).action,'comment');assert.ok(!c.options.body.includes('gmail_send'));
});
test('Google requests retain their existing separate endpoint',async()=>{const h=fixture();await h.api.google({action:'status'});assert.equal(h.calls[0].url,'https://fictional.supabase.co/functions/v1/portal-google-api');});
test('collaboration requires a session and bounds request size before network access',async()=>{
 const a=fixture({session:null});await assert.rejects(a.api.mailCollaboration({action:'directory'}),/AUTH_REQUIRED/);assert.equal(a.calls.length,0);const b=fixture();await assert.rejects(b.api.mailCollaboration({action:'comment',body:'x'.repeat(66000)}),/REQUEST_TOO_LARGE/);assert.equal(b.calls.length,0);
});
test('ordinary authorization failures retain their code and status',async()=>{const h=fixture({respond:()=>({ok:false,status:403,json:async()=>({error:'TEAM_ACCESS_REQUIRED'})})});await assert.rejects(h.api.mailCollaboration({action:'directory'}),e=>e.code==='TEAM_ACCESS_REQUIRED'&&e.status===403);});

function bridgeFixture({mode='live',projectRespond}={}){
 const s=fs.readFileSync(path.join(__dirname,'../portal.js'),'utf8'),a=s.indexOf(' function studioContext(){'),b=s.indexOf('\n function workspace()',a);assert.ok(a>=0&&b>a);const fn=s.slice(a,b);
 const state={user:{id:'synthetic-staff'},mode,projects:[],entries:[],comments:[],decisions:[],members:[],selected:null},mfa={required:false},calls=[];let team=true;
 const noop=()=>{},deps={state,epoch:1,settingsEngineFailed:false,settingsEnginePromise:null,ensureSettingsEngine:noop,mercuryBillingEngineFailed:false,mercuryBillingEnginePromise:null,ensureClientsEngine:noop,clientsEngineFailed:false,clientsEnginePromise:null,ensureMercuryBillingEngine:noop,teamView:()=>team,mfa,route:()=>'/admin',draw:noop,es:()=>true,window:{UMBER_BASE:''},waitForAccess:x=>x,api:()=>({mailCollaboration:async body=>{calls.push(body);return {ok:true};},mailProjects:async body=>{calls.push(body);return projectRespond?projectRespond(body):{ok:true};}}),loadProject:noop,studio:()=>null,studioProjectBody:noop,newProject:noop,studioEditProject:noop,studioProfile:()=>null,projectReady:()=>false,editor:noop,studioSaveTask:noop,studioSaveProfile:noop,dialog:noop,document:{},current:()=>null,releasePreviews:noop};
 const ctx=new Function(...Object.keys(deps),fn+'\nreturn studioContext();')(...Object.values(deps));return {ctx,state,mfa,calls,setTeam:v=>{team=v;}};
}
test('the portal collaboration bridge requires a live team session',async()=>{
 const h=bridgeFixture();await h.ctx.collaborationRequest({action:'directory'});assert.equal(h.calls.length,1);h.setTeam(false);await assert.rejects(h.ctx.collaborationRequest({action:'directory'}),/FORBIDDEN/);assert.equal(h.calls.length,1);const demo=bridgeFixture({mode:'demo'});await assert.rejects(demo.ctx.collaborationRequest({action:'directory'}),/FORBIDDEN/);assert.equal(demo.calls.length,0);
});
test('MFA and owner changes reject requests from an old portal context',async()=>{
 const h=bridgeFixture();h.mfa.required=true;await assert.rejects(h.ctx.collaborationRequest({action:'directory'}),/FORBIDDEN/);assert.equal(h.calls.length,0);h.mfa.required=false;h.state.user={id:'replacement-staff'};await assert.rejects(h.ctx.collaborationRequest({action:'directory'}),/FORBIDDEN/);assert.equal(h.calls.length,0);
});

test('project mail uses its dedicated endpoint and current session without sending email',async()=>{
 const h=fixture();await h.api.mailProjects({action:'catalogue'});assert.equal(h.calls.length,1);assert.equal(h.calls[0].url,'https://fictional.supabase.co/functions/v1/portal-mail-projects');assert.equal(h.calls[0].options.headers.Authorization,'Bearer synthetic-session');assert.equal(h.calls[0].options.cache,'no-store');assert.equal(h.calls[0].options.credentials,'omit');assert.equal(JSON.parse(h.calls[0].options.body).action,'catalogue');
});
test('project mail bridge requires live current staff session and MFA',async()=>{
 const h=bridgeFixture();await h.ctx.projectMailRequest({action:'catalogue'});assert.equal(h.calls.length,1);h.setTeam(false);await assert.rejects(h.ctx.projectMailRequest({action:'catalogue'}),/FORBIDDEN/);h.setTeam(true);h.mfa.required=true;await assert.rejects(h.ctx.projectMailRequest({action:'catalogue'}),/FORBIDDEN/);assert.equal(h.calls.length,1);const demo=bridgeFixture({mode:'demo'});await assert.rejects(demo.ctx.projectMailRequest({action:'catalogue'}),/FORBIDDEN/);assert.equal(demo.calls.length,0);
});
test('project mail bridge discards a response after the caller changes',async()=>{
 let release;const h=bridgeFixture({projectRespond:()=>new Promise(resolve=>{release=resolve;})}),pending=h.ctx.projectMailRequest({action:'project_items',project_id:'synthetic-project'});h.state.user={id:'replacement-staff'};release({items:[]});await assert.rejects(pending,/OPERATION_STALE/);assert.equal(h.calls.length,1);
});

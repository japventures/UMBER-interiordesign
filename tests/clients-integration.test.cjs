const {test}=require('node:test');
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const portalSource=fs.readFileSync(path.join(__dirname,'../portal.js'),'utf8');
const studioSource=fs.readFileSync(path.join(__dirname,'../portal-studio.js'),'utf8');
const plain=x=>JSON.parse(JSON.stringify(x)),tick=()=>new Promise(resolve=>setImmediate(resolve));
async function settle(){for(let i=0;i<12;i++)await tick();}
const UUID=n=>'10000000-0000-4000-8000-'+String(n).padStart(12,'0');
const A=UUID(1),B=UUID(2),C=UUID(3),C2=UUID(4),P=UUID(11),P2=UUID(12),P3=UUID(13);
function bridgeFixture({mode='live',respond,available=true}={}){
 const start=portalSource.indexOf(' function studioContext(){'),end=portalSource.indexOf('\n function workspace()',start);assert.ok(start>=0&&end>start);
 const state={user:{id:A},mode,projects:[],entries:[],comments:[],decisions:[],members:[],selected:null},mfa={required:false},calls=[],waits=[];let team=true;const noop=()=>{};
 const service={settings:available?async(body,options)=>{calls.push({body,options});return respond?respond(body,options):{ok:true};}:undefined};
 const deps={state,epoch:1,settingsEngineFailed:false,settingsEnginePromise:null,ensureSettingsEngine:noop,mercuryBillingEngineFailed:false,mercuryBillingEnginePromise:null,ensureClientsEngine:noop,clientsEngineFailed:false,clientsEnginePromise:null,ensureMercuryBillingEngine:noop,teamView:()=>team,mfa,route:()=>'/admin',draw:noop,es:()=>true,window:{UMBER_BASE:''},waitForAccess:(value,budget)=>{waits.push(budget);return value;},api:()=>service,loadProject:noop,studio:()=>null,studioProjectBody:noop,newProject:noop,studioEditProject:noop,studioProfile:()=>null,projectReady:()=>false,editor:noop,studioSaveTask:noop,studioSaveProfile:noop,dialog:noop,document:{},current:()=>null,releasePreviews:noop};
 const built=new Function(...Object.keys(deps),portalSource.slice(start,end)+'\nreturn {ctx:studioContext(),setEpoch(value){epoch=value;}};')(...Object.values(deps));
 return {...built,state,mfa,calls,waits,setTeam:value=>{team=value;}};
}
function loaderFixture({user=true,team=true,mfa=false,denied=false,route='/admin',loaded=false,dom=true}={}){
 const a=portalSource.indexOf(' function ensureClientsEngine(){'),b=portalSource.indexOf(' const studio=',a);assert.ok(a>=0&&b>a);
 const nodes=[],state={user:user?{id:A}:null,deniedAdmin:denied},window={UMBERClientsWorkspace:loaded?{}:undefined};let draws=0;
 const document={baseURI:'https://example.invalid/es/portal/',createElement:dom?type=>({type}):undefined,head:{appendChild(node){nodes.push(node);}}};
 const code="let clientsEnginePromise=null,clientsEngineFailed=false;"+portalSource.slice(a,b)+";return {ensure:ensureClientsEngine,failed:()=>clientsEngineFailed};";
 const api=new Function('state','teamView','mfa','route','window','document','URL','WORKSPACE_RELEASE','draw',code)(state,()=>team,{required:mfa},()=>route,window,document,URL,'clients-crud-20261207',()=>draws++);
 return {api,nodes,window,draws:()=>draws};
}
function profileFixture({oldData,respond,team=true,ready=true}={}){
 const start=portalSource.indexOf(' async function studioSaveProfile(values){'),end=portalSource.indexOf(' function studioEditProject(){',start);assert.ok(start>=0&&end>start);
 const coverStart=portalSource.indexOf(' function studioCover('),coverEnd=portalSource.indexOf('\n',coverStart);
 const old={id:UUID(40),project_id:P,kind:'update',visibility:'team',updated_at:'2026-12-01T00:00:00Z',data:oldData||{category:'project_profile',client_id:C,client_name:'Legacy name',client_email:'legacy@example.invalid',custom:{keep:true},cover_url:''}};
 const state={selected:P,user:{id:A},mode:'live',entries:[plain(old)]},calls=[],invalidated=[];let draws=0;
 const deps={state,epoch:1,URL,teamView:()=>team,projectReady:()=>ready,studioProfile:()=>old,studio:()=>({invalidate:id=>invalidated.push(id)}),draw:()=>draws++,t:(es,en)=>en,randomProjectId:()=>UUID(50),sample:{entries:[]},api:()=>({saveEntry:async(row,options)=>{calls.push({row:plain(row),options:plain(options)});return respond?respond(row,options):{...row,updated_at:'2026-12-02T00:00:00Z'};}})};
 const code=portalSource.slice(coverStart,coverEnd)+portalSource.slice(start,end)+'\nreturn {save:studioSaveProfile,setEpoch(value){epoch=value;}};';
 return {...new Function(...Object.keys(deps),code)(...Object.values(deps)),state,calls,invalidated,draws:()=>draws};
}
function link(project_id,clientId,name,email='shared@example.invalid'){
 return {project_id,client:{id:clientId,name,group:'Households',archived:false,version:2},primary_contact:{id:UUID(90),client_id:clientId,name:'Contact for '+name,relationship:'Principal',email,phone:'',is_primary:true,archived:false,created_at:'2026-12-01T00:00:00Z',updated_at:'2026-12-01T00:00:00Z'}};
}
function studioFixture({profilesById={},projects=[{id:P,name:'Project one',location:'Here',status:'active'},{id:P2,name:'Project two',location:'There',status:'active'},{id:P3,name:'Project three',location:'Elsewhere',status:'active'}],respond,engine=true}={}){
 const listeners=new Map(),mount={},dialogNode={dataset:{},addEventListener(){},close(){},querySelector(){return null;},contains(){return false;}};
 const calls=[],profiles=[],details=[],engineCalls={render:[],activate:[],dispose:0,open:[],directory:[]};let owner=A,allowed=true,contextEpoch=0,ctx,html='',respondFn=respond;
 const clients=engine?{render(context){engineCalls.render.push(context);return '<p data-normalized-clients>Normalized client directory</p>';},activate(context){engineCalls.activate.push(context);},dispose(){engineCalls.dispose++;engineCalls.pending=false;},openClient(context,id){engineCalls.open.push({context,id});},openDirectory(context){engineCalls.directory.push(context);}}:undefined;
 const sandbox={window:{UMBERClientsWorkspace:clients},URL,AbortController,Intl,Date,document:{activeElement:null,querySelector(){return null;},querySelectorAll(){return [];},getElementById(id){return id==='up-dialog'?dialogNode:null;},addEventListener(type,fn){if(!listeners.has(type))listeners.set(type,[]);listeners.get(type).push(fn);}}};
 vm.runInNewContext(studioSource,sandbox,{filename:'portal-studio.js'});
 const module=sandbox.window.UMBERStudioWorkspace;
 function context(){
  const captured=owner,capturedEpoch=contextEpoch;
  return {user:{id:owner,email:'staff@example.invalid'},mode:'live',lang:'en',base:'',valid:()=>allowed&&owner===captured&&contextEpoch===capturedEpoch,projects,selected:projects[0]?.id||null,entries:[],comments:[],decisions:[],members:[],redraw(){html=module.render(ctx);},ensureClients(){},clientsRequest:async(body,options)=>{calls.push({owner:captured,body:plain(body),options});return respondFn?respondFn(body,options,captured):{links:[],capabilities:{manage:true}};},api:{projectProfile:async id=>{profiles.push(id);return {entries:profilesById[id]||[]};},projectData:async id=>{details.push(id);return {entries:[],comments:[],decisions:[],members:[]};}},renderProject:()=>'<p>Project body</p>',dialog(title,body){dialogNode.title=title;dialogNode.body=body;},openProject:async()=>{}};
 }
 ctx=context();html=module.render(ctx);
 return {module,calls,profiles,details,engineCalls,dialogNode,get ctx(){return ctx;},html:()=>html,render(){html=module.render(ctx);return html;},async activate(){module.activate(ctx);await settle();},navigate(page,tab){module.navigate(page,tab);return this.render();},setResponse(fn){respondFn=fn;},owner(value){owner=value;contextEpoch++;ctx=context();return this.render();},epoch(){contextEpoch++;ctx=context();return this.render();},invalidate(){allowed=false;},async click(action,extra={}){const node={dataset:{usAction:action,...extra},closest(selector){return selector==='button'?this:selector==='#umber-portal'?mount:null;},matches(){return false;}};for(const fn of listeners.get('click')||[])await fn({target:node,preventDefault(){}});await settle();},dispose(){module.dispose();}};
}

test('Clients loader waits for authorized staff MFA access and loads only its own versioned public assets once',async()=>{
 for(const options of [{user:false},{team:false},{mfa:true},{denied:true},{route:'/portal/reset'},{loaded:true},{dom:false}]){const h=loaderFixture(options);h.api.ensure();assert.equal(h.nodes.length,0);}
 const h=loaderFixture();h.api.ensure();h.api.ensure();assert.equal(h.nodes.length,2);assert.ok(h.nodes[0].href.endsWith('/portal-clients.css?v=clients-crud-20261207'));assert.ok(h.nodes[1].src.endsWith('/portal-clients.js?v=clients-crud-20261207'));h.window.UMBERClientsWorkspace={};h.nodes[1].onload();await settle();assert.equal(h.draws(),1);assert.equal(h.api.failed(),false);
});
test('Clients loader failure is explicit without repeatedly injecting assets',async()=>{
 const h=loaderFixture();h.api.ensure();h.nodes[1].onerror();await settle();assert.equal(h.api.failed(),true);h.api.ensure();assert.equal(h.nodes.length,2);
});
test('Clients bridge uses the private Settings transport with captured owner, cancellation and a15second bound',async()=>{
 const h=bridgeFixture(),signal=new AbortController().signal;
 await h.ctx.clientsRequest({action:'clients_list'},{signal,ownerId:B,guard:()=>true});
 assert.equal(h.calls.length,1);assert.equal(h.calls[0].options.ownerId,A);assert.equal(h.calls[0].options.guard,h.ctx.valid);assert.equal(h.calls[0].options.signal,signal);assert.equal(h.waits[0],15000);
 await assert.rejects(h.ctx.clientsRequest({action:'billing_mercury_invoices'}),/CLIENTS_INVALID_REQUEST/);
 await assert.rejects(h.ctx.clientsRequest({action:'company_save'}),/CLIENTS_INVALID_REQUEST/);
 assert.equal(h.calls.length,1);
});
test('Clients bridge rejects demo, client preview, MFA and stale owner or authorization epochs before transport',async()=>{
 for(const change of [h=>h.setTeam(false),h=>h.mfa.required=true,h=>h.state.deniedAdmin=true,h=>h.state.user={id:B},h=>h.setEpoch(2)]){const h=bridgeFixture();change(h);await assert.rejects(h.ctx.clientsRequest({action:'clients_list'}),/FORBIDDEN/);assert.equal(h.calls.length,0);}
 const demo=bridgeFixture({mode:'demo'});await assert.rejects(demo.ctx.clientsRequest({action:'clients_list'}),/FORBIDDEN/);
 const missing=bridgeFixture({available:false});await assert.rejects(missing.ctx.clientsRequest({action:'clients_list'}),/CLIENTS_UNAVAILABLE/);
});
test('Clients bridge drops private responses after owner, epoch or MFA changes during the request',async()=>{
 for(const change of [h=>h.state.user={id:B},h=>h.setEpoch(2),h=>h.mfa.required=true]){
  let release;const h=bridgeFixture({respond:()=>new Promise(resolve=>{release=resolve;})}),pending=h.ctx.clientsRequest({action:'clients_get',client_id:C});
  change(h);release({client:{id:C,name:'Private response'}});
  await assert.rejects(pending,/OPERATION_STALE/);
 }
});
test('Saving project cover preserves existing metadata and cannot forge canonical client data through the old profile form',async()=>{
 const h=profileFixture();await h.save({project_id:P,cover_url:'https://example.invalid/cover.jpg',client_id:C2,client_name:'Forged replacement',client_email:'forged@example.invalid'});
 assert.equal(h.calls.length,1);const row=h.calls[0].row;
 assert.equal(row.data.client_id,C);assert.equal(row.data.client_name,'Legacy name');assert.equal(row.data.client_email,'legacy@example.invalid');assert.deepEqual(row.data.custom,{keep:true});assert.equal(row.data.cover_url,'https://example.invalid/cover.jpg');assert.equal(row.visibility,'team');assert.deepEqual(h.calls[0].options,{expectedUpdatedAt:'2026-12-01T00:00:00Z'});assert.deepEqual(h.invalidated,[P]);
 const foreign=profileFixture();await assert.rejects(foreign.save({project_id:P2,cover_url:''}),/FORBIDDEN/);assert.equal(foreign.calls.length,0);
 const unsafe=profileFixture();await assert.rejects(unsafe.save({project_id:P,cover_url:'https://example.invalid/image?token=private'}),/INVALID_URL/);assert.equal(unsafe.calls.length,0);
});
test('A completed project-cover save cannot install rows into a replacement owner or changed authorization epoch',async()=>{
 let release;const h=profileFixture({respond:row=>new Promise(resolve=>{release=()=>resolve({...row,updated_at:'2026-12-02T00:00:00Z'});})}),pending=h.save({project_id:P,cover_url:'https://example.invalid/a.jpg'});
 h.state.user={id:B};release();await pending;assert.equal(h.state.entries[0].data.cover_url,'');assert.equal(h.draws(),0);assert.deepEqual(h.invalidated,[]);
});
test('Clients directory renders and activates with zero projects without loading legacy project profiles',async()=>{
 const h=studioFixture({projects:[]});const html=h.navigate('clients');await h.activate();
 assert.match(html,/Normalized client directory/);assert.equal(h.engineCalls.render.length>=1,true);assert.equal(h.engineCalls.activate.length,1);assert.equal(h.engineCalls.activate[0].clientView,'list');assert.deepEqual(h.profiles,[]);assert.deepEqual(h.details,[]);assert.equal(h.calls.length,1);assert.deepEqual(h.calls[0].body,{action:'clients_project_index'});h.dispose();
});
test('Normalized project projections keep one client across projects and separate different clients sharing one email',async()=>{
 const links=[link(P,C,'Household <One>'),link(P2,C,'Household <One>'),link(P3,C2,'Second household')];
 const h=studioFixture({respond:()=>({links,capabilities:{manage:true}})});h.render();await h.activate();const cards=h.render();
 assert.equal((cards.match(/Household &lt;One&gt;/g)||[]).length,2);assert.match(cards,/Second household/);assert.doesNotMatch(cards,/<One>/);
 const work=h.navigate('work');assert.equal((work.match(new RegExp('value="client:'+C+'"','g'))||[]).length,1);assert.equal((work.match(new RegExp('value="client:'+C2+'"','g'))||[]).length,1);assert.doesNotMatch(work,/value="email:shared@example.invalid"/);h.dispose();
});
test('Project projection filters unapproved project IDs and drops owner-A responses after changing to denied owner-B',async()=>{
 let release;const foreign=link(UUID(999),C2,'Foreign private client'),h=studioFixture({respond:()=>new Promise(resolve=>{release=resolve;})});
 h.render();const first=h.activate();await tick();assert.equal(h.calls.length,1);const originalSignal=h.calls[0].options.signal;
 h.setResponse(async()=>{throw Object.assign(Error('CLIENTS_FORBIDDEN'),{status:403,code:'CLIENTS_FORBIDDEN'});});h.owner(B);await h.activate();assert.equal(originalSignal.aborted,true);
 release({links:[link(P,C,'Owner A private'),foreign],capabilities:{manage:true}});await first;await settle();const html=h.render();assert.doesNotMatch(html,/Owner A private|Foreign private client/);assert.equal(h.calls.length,2);h.dispose();
 const filter=studioFixture({respond:()=>({links:[link(P,C,'Allowed client'),foreign],capabilities:{manage:true}})});filter.render();await filter.activate();assert.match(filter.render(),/Allowed client/);assert.doesNotMatch(filter.render(),/Foreign private client/);filter.dispose();
});
test('Project profile shows the normalized client record while editing only the local project cover',async()=>{
 const h=studioFixture({respond:()=>({links:[link(P,C,'Household record','principal@example.invalid')],capabilities:{manage:true}})});
 h.navigate('project','overview');await h.activate();await h.click('project-profile');
 assert.match(h.dialogNode.body,/Household record/);assert.match(h.dialogNode.body,/principal@example.invalid/);assert.match(h.dialogNode.body,/name="cover_url"/);assert.doesNotMatch(h.dialogNode.body,/name="client_(?:name|email|group|id)"/);assert.match(h.dialogNode.body,/data-us-action="project-client"/);
 await h.click('project-client');h.render();await h.activate();assert.equal(h.engineCalls.open.length,1);assert.equal(h.engineCalls.open[0].id,C);h.dispose();
});

test('A same-owner authorization epoch change purges a previously loaded private projection before a403 response',async()=>{
 const h=studioFixture({respond:()=>({links:[link(P,C,'Private old directory')],capabilities:{manage:true}})});await h.activate();assert.match(h.render(),/Private old directory/);
 h.setResponse(async()=>{throw Object.assign(Error('CLIENTS_FORBIDDEN'),{status:403,code:'CLIENTS_FORBIDDEN'});});h.epoch();assert.doesNotMatch(h.render(),/Private old directory/);await h.activate();assert.doesNotMatch(h.render(),/Private old directory/);assert.equal(h.calls.length,2);h.dispose();
});

test('A same-owner epoch lets the Clients engine preserve an uncertain write while an owner change disposes it',async()=>{
 const h=studioFixture({projects:[]});h.navigate('clients');await h.activate();const before=h.engineCalls.dispose;h.engineCalls.pending=true;
 h.epoch();
 assert.equal(h.engineCalls.dispose,before,'Studio must let the engine adopt same-owner epoch changes without destroying its pending write');
 assert.equal(h.engineCalls.pending,true);
 h.owner(B);assert.equal(h.engineCalls.dispose,before+1);assert.equal(h.engineCalls.pending,false);h.dispose();
});

test('Project projection accepts a two-hundred-codepoint client name even when its UTF16 length is larger',async()=>{
 const name='🙂'.repeat(200),h=studioFixture({respond:()=>({links:[link(P,C,name)],capabilities:{manage:true}})});
 await h.activate();assert.ok(h.render().includes(name),'A valid SQL/HTTP client name must be rendered rather than rejected by a UTF16-only bound');h.dispose();
});

test('The fallback project form does not collect client data that belongs in the normalized directory',async()=>{
 const line=portalSource.split('\n').find(row=>row.includes('async function newProject(){'));assert.ok(line);
 let html='';const phases=[{key:'design',es:'Diseño',en:'Design'}],deps={state:{mode:'demo',busy:false},teamView:()=>true,window:{},hasFeature:()=>true,dialog:(title,body)=>{html=body;},t:(es,en)=>en,randomProjectId:()=>UUID(80),studioProjectFlow:phases,projectFlow:phases,field:(label,name)=>'<label>'+label+'<input name="'+name+'" maxlength="200"></label>',h:value=>String(value)};
 await new Function(...Object.keys(deps),line+';return newProject;')(...Object.values(deps))();
 assert.match(html,/name="name"/);assert.doesNotMatch(html,/name="client_name"|name="client_email"/);assert.match(html,/Clients/);
});
test('The fallback project submit does not fabricate a legacy client profile from forged contact fields',async()=>{
 const line=portalSource.split('\n').find(row=>row.includes("if(type==='project')"));assert.ok(line);
 const phases=[{key:'design',es:'Diseño',en:'Design'}],state={mode:'demo',projects:[],selected:null},sample={projects:[],entries:[]};let profiles=0;
 const data={name:'Own project',location:'Fixture',request_id:P3,workflow_template:'3',stage_payload:JSON.stringify([{id:UUID(90),title:'Design',position:0}]),start_date:'',target_date:'',client_name:'Should not be copied',client_email:'contact@example.invalid'};
 const deps={data,state,sample,teamView:()=>true,hasFeature:()=>true,studioProjectFlow:phases,projectFlow:phases,document:{getElementById(){return {close(){}};}},loadProject:async id=>{state.selected=id;},studioSaveProfile:async()=>{profiles++;},studio:()=>({navigate(){}}),draw(){},t:(es,en)=>en,api:()=>({}),write:async value=>value};
 await new Function(...Object.keys(deps),"return async function(){const type='project';"+line+"};")(...Object.values(deps))();
 assert.equal(state.projects.length,1);assert.equal(state.selected,P3);assert.equal(profiles,0);assert.equal(sample.entries.length,1);assert.equal(sample.entries[0].kind,'stage');
});


test('rail Clients opens the directory directly with all three sections and no intermediate dialog',async()=>{
 const h=studioFixture({projects:[]});await h.activate();await h.click(null,{usNav:'clients'});assert.match(h.html(),/Normalized client directory/);assert.match(h.html(),/Client List/);assert.match(h.html(),/Contact List/);assert.match(h.html(),/Client Groups/);assert.doesNotMatch(h.html(),/us-clients-drawer|class="us-backdrop"|aria-controls="us-clients/);assert.equal(h.engineCalls.directory.length,1);assert.equal(h.engineCalls.directory[0].clientView,'list');await h.click(null,{usNav:'clients'});assert.match(h.html(),/Normalized client directory/);assert.equal(h.engineCalls.directory.length,2);h.dispose();
});
test('Contacts and Groups tabs switch the directory view and rail Clients returns to Client List',async()=>{
 const h=studioFixture({projects:[]});h.navigate('clients');await h.activate();await h.click(null,{usContext:'contacts'});assert.equal(h.engineCalls.render.at(-1).clientView,'contacts');await h.click(null,{usContext:'groups'});assert.equal(h.engineCalls.render.at(-1).clientView,'groups');await h.click(null,{usContext:'unknown'});assert.equal(h.engineCalls.render.at(-1).clientView,'groups');await h.click(null,{usNav:'clients'});assert.equal(h.engineCalls.render.at(-1).clientView,'list');assert.doesNotMatch(h.html(),/us-clients-drawer/);h.dispose();
});


test('an authoritative empty client index hides legacy identity after deletion while preserving project cover and stored metadata',async()=>{
 const data={category:'project_profile',client_id:C,client_name:'Deleted Legacy Household',client_email:'deleted@example.invalid',client_group:'Former label',cover_url:'https://example.invalid/legacy-cover.jpg',custom:{keep:true}};const h=studioFixture({profilesById:{[P2]:[{id:UUID(44),project_id:P2,kind:'update',updated_at:'2026-12-01T00:00:00Z',data}]},respond:()=>({links:[],capabilities:{manage:true}})});await h.activate();assert.doesNotMatch(h.html(),/Deleted Legacy Household|deleted@example.invalid|Former label/);assert.match(h.html(),/legacy-cover\.jpg/);assert.ok(h.profiles.includes(P2));assert.equal(data.client_name,'Deleted Legacy Household');assert.deepEqual(data.custom,{keep:true});h.dispose();
});

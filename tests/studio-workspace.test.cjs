const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const read=file=>fs.readFileSync(path.join(__dirname,'..',file),'utf8');
const tick=()=>new Promise(resolve=>setImmediate(resolve));
async function settle(n=4){for(let i=0;i<n;i++)await tick();}
const plain=value=>JSON.parse(JSON.stringify(value));
function deferred(){let resolve,reject;const promise=new Promise((a,b)=>{resolve=a;reject=b;});promise.catch(()=>{});return {promise,resolve,reject};}
const project=(id,extra={})=>({id,name:'Project '+id,location:'Synthetic location',status:'active',...extra});
const profile=(id,data={})=>({id:'profile-'+id,project_id:id,kind:'update',title:'Project profile',status:'pending',visibility:'team',updated_at:'2026-12-01T12:00:00Z',data:{category:'project_profile',...data}});
const bundle=(id,entries=[],extra={})=>({entries,comments:[],decisions:[],members:[{project_id:id,user_id:'client-one',role:'client'}],...extra});
function dom(){
 const listeners=new Map(),mount={innerHTML:''},bodyClasses=new Set();let focused=null,dialogClosed=0;
 const focusTarget={focus(){focused='clients';}};
 const dialog={dataset:{},addEventListener(){},close(){dialogClosed++;},querySelector(){return null;}};
 const document={
  activeElement:null,baseURI:'https://example.test/',
  addEventListener(type,fn){if(!listeners.has(type))listeners.set(type,[]);listeners.get(type).push(fn);},
  getElementById(id){return id==='umber-portal'?mount:id==='up-dialog'?dialog:null;},
  querySelector(selector){return selector==='[data-us-nav="clients"]'?focusTarget:null;},querySelectorAll(){return [];},
  body:{classList:{add(v){bodyClasses.add(v);},remove(v){bodyClasses.delete(v);}}},
  head:{appendChild(){throw Error('Unexpected script load in offline fixture');}}
 };
 function button(dataset={},selector=null){
  const selectors=new Set(Object.keys(dataset).map(k=>'[data-'+k.replace(/[A-Z]/g,c=>'-'+c.toLowerCase())+']'));
  if(selector)selectors.add(selector);
  return {dataset,matches(s){return s.split(',').some(x=>selectors.has(x.trim()));},closest(s){return s==='button'?this:s==='#umber-portal'?mount:null;}};
 }
 async function dispatch(type,target,more={}){
  const event={target,preventDefault(){},stopImmediatePropagation(){},...more};
  for(const fn of [...listeners.get(type)||[]])await fn(event);
  await settle();
 }
 return {document,mount,bodyClasses,button,dispatch,dialog,focused:()=>focused,dialogClosed:()=>dialogClosed};
}
function harness({projects=[project('p1')],selected=null,entries=[],api={},user={id:'staff-one',email:'owner@example.invalid',user_metadata:{full_name:'Ana Paula'}},renderProject}={}){
 const d=dom(),context=vm.createContext({window:{},document:d.document,URL,AbortController,Intl,Date,console});
 vm.runInContext(read('portal-studio.js'),context,{filename:'portal-studio.js'});
 const studio=context.window.UMBERStudioWorkspace,calls={profile:[],full:[],render:[],redraw:0,signOut:0,open:[]};
 let live=true,ctx;
 const service={
  async projectProfile(id,options){calls.profile.push({id,options});return {entries:[]};},
  async projectData(id,options){calls.full.push({id,options});return bundle(id);},...api
 };
 ctx={user,mode:'live',lang:'en',base:'',projects,selected,entries,comments:[],decisions:[],members:[],busy:false,projectError:false,api:service,valid:()=>live,
  redraw(){calls.redraw++;d.mount.innerHTML=studio.render(ctx);},
  renderProject(tab,phase){calls.render.push([tab,phase]);return renderProject?renderProject(tab,phase):'<p>Project body '+tab+' '+(phase||'')+'</p>';},
  async openProject(id,tab){calls.open.push([id,tab]);ctx.selected=id;},
  signOut(){calls.signOut++;},dialog(){},newProject(){},newEntry(){}
 };
 const h={...d,studio,calls,get ctx(){return ctx;},setContext(next){ctx={...ctx,...next};},setValid(value){live=value;},
  html(){return d.mount.innerHTML;},
  paint(){d.mount.innerHTML=studio.render(ctx);return d.mount.innerHTML;},
  start(page='projects',tab){h.paint();studio.navigate(page,tab);h.paint();studio.activate(ctx);},
  activate(){studio.activate(ctx);},
  async click(dataset,selector){await d.dispatch('click',d.button(dataset,selector));},
  async context(key){await h.click({usContext:key});},
  async filter(key,value){await d.dispatch('change',{dataset:{usFilter:key},value,closest:s=>s==='#umber-portal'?d.mount:null});}
 };
 return h;
}

test('studio rail supplies all requested destinations and context changes follow actual navigation',async()=>{
 const h=harness({selected:'p1'});h.start();
 for(const key of ['calendar','inbox','clients','projects','work','files','billing'])assert.ok(h.html().includes('data-us-nav="'+key+'"'));
 assert.ok(h.html().includes('alt="UMBER Interior Design"'));assert.ok(h.html().includes('>AP</span>'));
 assert.ok(h.html().includes('data-us-action="create"'));assert.ok(h.html().includes('>Exit</span>'));
 await h.click({usNav:'billing'});
 for(const name of ['Dashboard','Invoices','Payments','Expenses','Credits','Statements'])assert.ok(h.html().includes('data-us-context="'+name+'"'));
 await h.click({usNav:'files'});
 for(const name of ['projects','clients','internal'])assert.ok(h.html().includes('data-us-context="'+name+'"'));
 await h.click({usNav:'clients'});
 assert.ok(h.html().includes('id="us-clients-drawer"'));assert.ok(h.html().includes('role="dialog" aria-modal="true"'));
 await h.dispatch('keydown',{}, {key:'Escape'});
 assert.ok(!h.html().includes('id="us-clients-drawer"'));assert.equal(h.focused(),'clients');
 await h.click({usNav:'inbox'});
 assert.ok(h.html().includes('Connection awaiting activation'));assert.ok(h.html().includes('Internal notes'));assert.ok(h.html().includes('Your inbox is private.'));
 await h.click({usInboxFolder:'mentions'});assert.ok(h.html().includes('<h2>Mentions</h2>'));
 assert.equal(h.calls.full.length,0);
});

test('Create opens an anchored nonmodal menu and closes on Escape, navigation and session disposal',async()=>{
 const h=harness();h.start();
 assert.match(h.html(),/data-us-action="create"[^>]*aria-expanded="false"/);
 await h.click({usAction:'create'});
 assert.match(h.html(),/id="us-create-panel" role="dialog" aria-modal="false"/);
 assert.match(h.html(),/data-us-action="create"[^>]*aria-expanded="true"/);
 for(const action of ['new-project','new-task','new-event'])assert.ok(h.html().includes('data-us-action="'+action+'"'));
 assert.equal(h.dialogClosed(),0);
 await h.dispatch('keydown',{}, {key:'Escape'});
 assert.ok(!h.html().includes('id="us-create-panel"'));
 await h.click({usAction:'create'});await h.click({usNav:'work'});
 assert.ok(!h.html().includes('id="us-create-panel"'));
 await h.click({usAction:'create'});h.studio.dispose();h.paint();
 assert.ok(!h.html().includes('id="us-create-panel"'));
 assert.match(h.html(),/data-us-action="create"[^>]*aria-expanded="false"/);
});

test('Projects and Clients load only lightweight profiles with a maximum of three concurrent requests',async()=>{
 const projects=Array.from({length:8},(_,i)=>project('p'+i)),gates=new Map(projects.map(p=>[p.id,deferred()]));
 let active=0,max=0,fullCalls=0;const profileCalls=[];
 const h=harness({projects,api:{
  async projectProfile(id){profileCalls.push(id);active++;max=Math.max(max,active);try{return await gates.get(id).promise;}finally{active--;}},
  async projectData(){fullCalls++;throw Error('Full reads are not needed for a directory');}
 }});
 h.start();assert.equal(profileCalls.length,3);assert.equal(active,3);
 for(const p of projects)gates.get(p.id).resolve({entries:[profile(p.id,{client_name:'Client '+p.id})]});
 await settle(6);
 assert.equal(profileCalls.length,8);assert.equal(max,3);assert.equal(active,0);assert.equal(fullCalls,0);
 assert.ok(h.html().includes('Client p7'));
 h.studio.navigate('clients');h.paint();h.activate();await settle();
 assert.equal(fullCalls,0);assert.equal(profileCalls.length,8);assert.ok(h.html().includes('Client p0'));
});

test('a directory without a profile API never falls back to loading documents and comments',async()=>{
 let fullCalls=0;
 const h=harness({api:{projectProfile:undefined,async projectData(id){fullCalls++;return bundle(id,[]);}}});
 h.start();await settle();
 assert.equal(fullCalls,0,'a missing profile capability must not authorize full collection loading');
 h.studio.navigate('clients');h.paint();h.activate();await settle();
 assert.equal(fullCalls,0);
});

test('full aggregation is bounded to three requests and exposes partial results instead of claiming completeness',async()=>{
 const projects=Array.from({length:6},(_,i)=>project('p'+i)),gates=new Map(projects.map(p=>[p.id,deferred()]));
 let active=0,max=0;const calls=[];
 const h=harness({projects,api:{async projectData(id){calls.push(id);active++;max=Math.max(max,active);try{return await gates.get(id).promise;}finally{active--;}}}});
 h.start('work');assert.equal(calls.length,3);assert.equal(active,3);
 for(const p of projects){if(p.id==='p4')gates.get(p.id).reject(Error('Synthetic temporary read failure'));else gates.get(p.id).resolve(bundle(p.id,[{id:'task-'+p.id,project_id:p.id,kind:'update',title:'Loaded task '+p.id,status:'pending',visibility:'team',data:{category:'task'}}]));}
 await settle(6);
 assert.equal(calls.length,6);assert.equal(max,3);assert.equal(active,0);
 assert.ok(h.html().includes('Projects loaded: 5 / 6'));assert.ok(h.html().includes('1 not loaded'));
 assert.ok(h.html().includes('Summaries include loaded projects only.'));assert.ok(h.html().includes('Loaded task p5'));
 assert.ok(!h.html().includes('Loaded task p4'));
});

test('a late profile from a previous identity is discarded and its request is aborted',async()=>{
 const late=deferred();let signal;
 const h=harness({api:{async projectProfile(id,options){signal=options.signal;return late.promise;}}});
 h.start();assert.equal(signal.aborted,false);
 h.setContext({user:{id:'staff-two',email:'second@example.invalid'},projects:[project('other')],selected:null});
 h.paint();const redraws=h.calls.redraw;assert.equal(signal.aborted,true);
 late.resolve({entries:[profile('p1',{client_name:'OLD_IDENTITY_PROFILE'})]});await settle();
 h.studio.navigate('clients');h.paint();
 assert.equal(h.calls.redraw,redraws);assert.ok(!h.html().includes('OLD_IDENTITY_PROFILE'));assert.ok(!h.html().includes('data-us-project="p1"'));
});

test('dispose cancels pending full loads, clears caches and resets the next studio session',async()=>{
 const late=deferred();let signal;
 const h=harness({api:{async projectData(id,options){signal=options.signal;return late.promise;}}});
 h.start('work');const redraws=h.calls.redraw;h.studio.dispose();assert.equal(signal.aborted,true);
 late.resolve(bundle('p1',[{id:'old-task',project_id:'p1',kind:'update',title:'DISPOSED_PRIVATE_TASK',status:'pending',data:{category:'task'}}]));await settle();
 h.paint();assert.match(h.html(),/<button[^>]*data-us-nav="home"[^>]*aria-current="page"/);
 h.studio.navigate('work');h.paint();assert.ok(!h.html().includes('DISPOSED_PRIVATE_TASK'));assert.equal(h.calls.redraw,redraws);
});

test('a scoped response failure cannot contribute rows from another project to an aggregate',async()=>{
 const h=harness({api:{async projectData(){return bundle('p1',[{id:'foreign',project_id:'unassigned',kind:'update',title:'FOREIGN_SCOPE_TASK',status:'pending',data:{category:'task'}}]);}}});
 h.start('work');await settle();
 assert.ok(!h.html().includes('FOREIGN_SCOPE_TASK'));assert.ok(h.html().includes('1 not loaded'));
});

test('invoice summaries separate USD and MXN and exclude unknown amounts rather than inventing credits',async()=>{
 const h=harness();
 const invoice=(id,currency,amount,status='outstanding')=>({id,project_id:'p1',kind:'invoice',title:'Invoice '+id,status,data:{currency,amount,due_date:'2000-01-01'}});
 const rows=[invoice('usd-paid','USD',100,'paid'),invoice('usd-open','USD',25),invoice('mxn-open','MXN',1000),invoice('unconfirmed','',999),invoice('empty','USD',''),invoice('negative','MXN',-10)];
 const result=plain(h.studio.model.invoiceGroups(rows));
 assert.equal(result.unknown,3);
 assert.deepEqual(result.groups.map(g=>[g.currency,g.total,g.outstanding,g.paid,g.overdue]),[['USD',125,25,100,25],['MXN',1000,1000,0,1000]]);
 h.setContext({selected:'p1',entries:[...rows,{id:'discount',project_id:'p1',kind:'selection',title:'Discount is not credit',data:{discount:77.77,credit_amount:77.77,currency:'USD'}}]});
 h.start('billing');await h.context('Credits');
 assert.ok(h.html().includes('No credit ledger connected'));assert.ok(h.html().includes('purchase discounts are not treated as credits'));
 assert.ok(!h.html().includes('77.77'));
 await h.context('Payments');
 assert.ok(h.html().includes('Invoices marked paid'));assert.ok(h.html().includes('Invoice usd-paid'));
 assert.ok(!h.html().includes('Invoice usd-open'));assert.ok(h.html().includes('not a bank transaction history'));
});

test('ten furniture items remain one pending review until every assigned client resolves every item',()=>{
 const h=harness(),entries=Array.from({length:10},(_,i)=>({id:'chair-'+i,project_id:'p1',kind:'selection',title:'Furniture '+i,status:'review',visibility:'client',data:{stage_id:'furniture-stage'}}));
 const b=bundle('p1',entries,{members:[{project_id:'p1',user_id:'client-one',role:'client'},{project_id:'p1',user_id:'client-two',role:'client'}]});
 let groups=h.studio.model.reviewGroups(b,'p1');assert.equal(groups.length,1);assert.equal(groups[0].total,10);assert.equal(groups[0].done,0);
 for(const e of entries.slice(0,9))for(const user_id of ['client-one','client-two'])b.decisions.push({project_id:'p1',entry_id:e.id,user_id,decision:'approved'});
 groups=h.studio.model.reviewGroups(b,'p1');assert.equal(groups.length,1);assert.equal(groups[0].done,9);assert.equal(groups[0].entryId,'chair-9');
 b.decisions.push({project_id:'p1',entry_id:'chair-9',user_id:'client-one',decision:'changes_requested'});
 assert.equal(h.studio.model.reviewGroups(b,'p1').length,1);
 b.decisions.push({project_id:'p1',entry_id:'chair-9',user_id:'client-two',decision:'approved'});
 assert.equal(h.studio.model.reviewGroups(b,'p1').length,0);
});

test('clients with equal names stay separate without an email, while the same normalized email groups projects',async()=>{
 const projects=['one','two','three','four'].map(id=>project(id));
 const data={one:{client_name:'Same Client'},two:{client_name:'Same Client'},three:{client_name:'Shared Contact',client_email:' SHARED@example.invalid '},four:{client_name:'Shared Contact',client_email:'shared@example.invalid'}};
 let fullCalls=0;
 const h=harness({projects,api:{async projectProfile(id){return {entries:[profile(id,data[id])]};},async projectData(id){fullCalls++;return bundle(id);}}});
 h.start();await settle(6);h.studio.navigate('clients');h.paint();
 const body=h.html().split('<tbody>')[1].split('</tbody>')[0],rows=[...body.matchAll(/<tr>([\s\S]*?)<\/tr>/g)].map(m=>m[1]);
 assert.equal(rows.length,3);assert.equal(rows.filter(row=>row.includes('Same Client')).length,2);
 const shared=rows.find(row=>row.includes('Shared Contact'));assert.ok(shared.includes('Project three'));assert.ok(shared.includes('Project four'));
 assert.equal(rows.find(row=>row.includes('Project one')).includes('Project two'),false);assert.equal(fullCalls,0);
});

test('public covers reject credential-bearing/private URLs and rendered values are escaped',()=>{
 const h=harness(),safe=h.studio.model.safeCover;
 assert.equal(safe('https://images.example.invalid/cover.webp'),'https://images.example.invalid/cover.webp');
 for(const value of ['http://images.example.invalid/a.jpg','javascript:alert(1)','https://user:pass@images.example.invalid/a.jpg','https://images.example.invalid/a.jpg?token=private','https://images.example.invalid/a.jpg#secret','https://drive.google.com/a.jpg','https://docs.google.com/a.jpg','https://project.supabase.co/storage/a.jpg'])assert.equal(safe(value),null);
 h.setContext({user:{id:'safe-user',email:'safe@example.invalid',user_metadata:{full_name:'<img src=x onerror=alert(1)>'}},projects:[project('p1',{name:'<script>project()</script>',location:'" onclick="attack()'})],selected:'p1',entries:[profile('p1',{client_name:'<img src=x onerror=attack()>',cover_url:'https://images.example.invalid/c.jpg?token=private'})]});
 h.paint();h.studio.navigate('projects');h.paint();
 assert.ok(h.html().includes('&lt;script&gt;project()&lt;/script&gt;'));assert.ok(h.html().includes('&lt;img src=x onerror=attack()&gt;'));
 assert.ok(!h.html().includes('<script>project()'));assert.ok(!h.html().includes('<img src=x onerror='));
 assert.ok(!h.html().includes('token=private'));assert.ok(h.html().includes('No cover image'));
});

test('each contextual project phase passes its exact key to the existing project renderer',async()=>{
 const h=harness({selected:'p1'});h.start('project','overview');
 for(const key of ['quote','moodboard','survey','executive','quotations','purchases','installation']){
  await h.context('phase:'+key);assert.deepEqual(h.calls.render.at(-1),['workflow',key]);
 }
 await h.context('messages');assert.deepEqual(h.calls.render.at(-1),['messages',null]);
 await h.context('documents');assert.deepEqual(h.calls.render.at(-1),['documents',null]);
 const count=h.calls.render.length;h.setContext({busy:true});h.paint();assert.equal(h.calls.render.length,count);
 assert.ok(h.html().includes('Loading project'));
 h.setContext({busy:false,projectError:true});h.paint();assert.equal(h.calls.render.length,count);assert.ok(h.html().includes('Unable to load this project'));
});

test('Exit closes the studio-owned dialog, disposes private caches and then calls the session sign-out',async()=>{
 const h=harness({selected:'p1',entries:[profile('p1',{client_name:'PRIVATE_EXIT_CLIENT'})]});h.start();
 await h.click({usAction:'project-profile'});await h.click({usAction:'exit'});
 assert.equal(h.calls.signOut,1);assert.equal(h.dialogClosed(),1);
 h.setContext({selected:null,entries:[]});h.paint();assert.ok(!h.html().includes('PRIVATE_EXIT_CLIENT'));
});

function portalIntegration(extraEntries=[]){
 const d=dom();let authCallback;const c=vm.createContext({window:{},document:d.document,location:{pathname:'/es/admin/',origin:'https://example.test',hash:'',search:''},URL,URLSearchParams,AbortController,Intl,Date,atob,Blob,setTimeout,clearTimeout,console});
 for(const f of ['config.js','portal-demo-data.js','portal-service.js','portal-studio.js','portal.js'])vm.runInContext(read(f),c,{filename:f});
 const original=c.window.UMBERPortalService,realStudio=c.window.UMBERStudioWorkspace;let disposed=0;
 c.window.UMBERStudioWorkspace={...realStudio,dispose(){disposed++;return realStudio.dispose();}};
 const p=project('integration-project',{name:'Synthetic Studio Project',target_date:'2030-01-20'}),uid='integration-staff';
 const entries=[
  {id:'stage-fixture',project_id:p.id,kind:'stage',title:'Synthetic scheduled stage',visibility:'client',status:'in_progress',starts_at:'2030-01-02T15:00:00Z',ends_at:'2030-01-06T15:00:00Z',data:{owner:'Fixture owner'},position:1},
  {id:'event-fixture',project_id:p.id,kind:'event',title:'Synthetic meeting',visibility:'client',status:'pending',starts_at:'2030-01-07T15:00:00Z',ends_at:'2030-01-07T16:00:00Z',data:{location:'Fixture room'},position:2},
  {id:'private-task',project_id:p.id,kind:'update',title:'PRIVATE_STUDIO_TASK',visibility:'team',status:'pending',data:{category:'task',due_date:'2030-01-10',owner:'Fixture owner'},position:3}
 ];
 entries.push(...extraEntries);
 c.window.UMBERPortalService={...original,configured:()=>true,passwordFlow:()=>null,clearPasswordFlow(){},live:async()=>({user:{id:uid,email:'studio@example.invalid'},staff:true}),projects:async()=>[p],projectProfile:async()=>({entries:[]}),projectData:async()=>bundle(p.id,entries),
  capabilities:async()=>({atomic_project_create:false,design_reviews:false,review_families:false,project_workflow_v3:false}),client:async()=>({auth:{onAuthStateChange(fn){authCallback=fn;return {data:{subscription:{unsubscribe(){}}}};}}})};
 return {...d,P:c.window.UMBERPortal,studio:c.window.UMBERStudioWorkspace,p,disposed:()=>disposed,async click(dataset){await d.dispatch('click',d.button(dataset));},async signOut(){authCallback('SIGNED_OUT',null);await settle();}};
}
test('the actual portal Home renders Gantt and calendar, then client preview and route exit clear the studio session',async()=>{
 const h=portalIntegration();await h.P.mount('/admin');await settle();
 await h.click({usProject:h.p.id});
 assert.ok(h.mount.innerHTML.includes('Project')||h.mount.innerHTML.includes('Proyecto'));
 assert.ok(h.mount.innerHTML.includes('Plan del proyecto · Gantt'));assert.ok(h.mount.innerHTML.includes('Calendario y próximas fechas'));
 assert.ok(h.mount.innerHTML.includes('data-up-gantt-entry="stage-fixture"'));assert.ok(h.mount.innerHTML.includes('class="up-calendar"'));
 assert.ok(h.mount.innerHTML.includes('PRIVATE_STUDIO_TASK'));assert.ok(h.mount.innerHTML.includes('2030'));
 const before=h.disposed();await h.click({upClientPreview:''});
 assert.ok(h.disposed()>before);assert.ok(!h.mount.innerHTML.includes('us-rail'));assert.ok(!h.mount.innerHTML.includes('PRIVATE_STUDIO_TASK'));
 assert.ok(h.mount.innerHTML.includes('Vista previa del cliente'));
 await h.click({upExitPreview:''});assert.ok(h.mount.innerHTML.includes('us-rail'));
 const returned=h.disposed();await h.P.mount('/services');assert.ok(h.disposed()>returned);assert.equal(h.bodyClasses.has('umber-studio-active'),false);
});
test('a real portal sign-out event removes studio content and its active layout class',async()=>{
 const h=portalIntegration();await h.P.mount('/admin');await settle();await h.click({usProject:h.p.id});
 assert.ok(h.bodyClasses.has('umber-studio-active'));assert.ok(h.mount.innerHTML.includes('PRIVATE_STUDIO_TASK'));
 const before=h.disposed();await h.signOut();
 assert.ok(h.disposed()>before);assert.equal(h.bodyClasses.has('umber-studio-active'),false);
 assert.ok(h.mount.innerHTML.includes('name="password"'));assert.ok(!h.mount.innerHTML.includes('PRIVATE_STUDIO_TASK'));assert.ok(!h.mount.innerHTML.includes('us-rail'));
});


test('the actual Progress renderer scopes private files and updates by saved stage and keeps unassigned history',async()=>{
 const pid='integration-project',entry=(id,kind,title,data={})=>({id,project_id:pid,kind,title,status:'pending',visibility:'team',created_at:'2030-01-03T12:00:00Z',data});
 const extras=[
  {...entry('stage-second','stage','PROGRESS_SECOND_STAGE'),position:2},
  entry('progress-file-a','document','PROGRESS_STAGE_A_FILE',{stage_id:'stage-fixture'}),
  entry('progress-file-b','document','PROGRESS_STAGE_B_FILE',{stage_id:'stage-second'}),
  entry('progress-file-unassigned','document','PROGRESS_UNASSIGNED_FILE'),
  entry('progress-file-orphan','document','PROGRESS_ORPHANED_FILE',{stage_id:'missing-old-stage'}),
  entry('progress-update-a','update','PROGRESS_STAGE_A_UPDATE',{stage_id:'stage-fixture',category:'photo'}),
  entry('progress-update-b','update','PROGRESS_STAGE_B_UPDATE',{stage_id:'stage-second',category:'photo'}),
  entry('progress-update-unassigned','update','PROGRESS_UNASSIGNED_UPDATE',{category:'photo'}),
  entry('progress-excluded-task','update','PROGRESS_EXCLUDED_TASK',{stage_id:'stage-fixture',category:'task'}),
  entry('progress-excluded-profile','update','PROGRESS_EXCLUDED_PROFILE',{stage_id:'stage-fixture',category:'project_profile'}),
  entry('progress-excluded-budget','update','PROGRESS_EXCLUDED_BUDGET',{stage_id:'stage-fixture',category:'work_budget'})
 ];
 const snapshot=JSON.stringify(extras),h=portalIntegration(extras);await h.P.mount('/admin');await settle();await h.click({usProject:h.p.id});await h.click({usContext:'progress'});
 await h.click({usProgressStage:'stage-fixture'});await h.click({usProgressView:'files'});
 assert.ok(h.mount.innerHTML.includes('PROGRESS_STAGE_A_FILE'));assert.ok(h.mount.innerHTML.includes('data-up-comment="progress-file-a"'));
 for(const title of ['PROGRESS_STAGE_B_FILE','PROGRESS_UNASSIGNED_FILE','PROGRESS_ORPHANED_FILE','PROGRESS_STAGE_A_UPDATE'])assert.ok(!h.mount.innerHTML.includes(title),title);
 await h.click({usProgressView:'updates'});assert.ok(h.mount.innerHTML.includes('PROGRESS_STAGE_A_UPDATE'));assert.ok(h.mount.innerHTML.includes('data-up-comment="progress-update-a"'));
 for(const title of ['PROGRESS_STAGE_B_UPDATE','PROGRESS_UNASSIGNED_UPDATE','PROGRESS_EXCLUDED_TASK','PROGRESS_EXCLUDED_PROFILE','PROGRESS_EXCLUDED_BUDGET'])assert.ok(!h.mount.innerHTML.includes(title),title);
 await h.click({usProgressStage:'unassigned'});assert.ok(h.mount.innerHTML.includes('PROGRESS_UNASSIGNED_UPDATE'));assert.ok(!h.mount.innerHTML.includes('PROGRESS_STAGE_A_UPDATE'));
 await h.click({usProgressView:'files'});assert.ok(h.mount.innerHTML.includes('PROGRESS_UNASSIGNED_FILE'));assert.ok(h.mount.innerHTML.includes('PROGRESS_ORPHANED_FILE'));
 assert.ok(!h.mount.innerHTML.includes('PROGRESS_STAGE_A_FILE'));assert.ok(!h.mount.innerHTML.includes('PROGRESS_STAGE_B_FILE'));assert.equal(JSON.stringify(extras),snapshot);
});

test('client preview after Progress removes private stage content and old studio controls stay inactive',async()=>{
 const pid='integration-project',entry=(id,kind,title,visibility,data)=>({id,project_id:pid,kind,title,visibility,status:'pending',created_at:'2030-01-03T12:00:00Z',data:{stage_id:'stage-fixture',...data}});
 const h=portalIntegration([
  entry('private-progress-file','document','PRIVATE_PROGRESS_FILE','team'),
  entry('shared-progress-file','document','SHARED_PROGRESS_FILE','client'),
  entry('private-progress-update','update','PRIVATE_PROGRESS_UPDATE','team',{category:'photo'}),
  entry('shared-progress-update','update','SHARED_PROGRESS_UPDATE','client',{category:'photo'})
 ]);
 await h.P.mount('/admin');await settle();await h.click({usProject:h.p.id});await h.click({usContext:'progress'});await h.click({usProgressStage:'stage-fixture'});await h.click({usProgressView:'updates'});
 assert.ok(h.mount.innerHTML.includes('PRIVATE_PROGRESS_UPDATE'));
 await h.click({upClientPreview:''});assert.ok(h.mount.innerHTML.includes('Vista previa del cliente'));assert.ok(!h.mount.innerHTML.includes('us-progress-stages'));assert.ok(!h.mount.innerHTML.includes('PRIVATE_PROGRESS_UPDATE'));assert.ok(!h.mount.innerHTML.includes('PRIVATE_PROGRESS_FILE'));
 await h.click({usProgressStage:'stage-fixture'});await h.click({usProgressView:'files'});assert.ok(!h.mount.innerHTML.includes('PRIVATE_PROGRESS_FILE'));assert.ok(!h.mount.innerHTML.includes('us-progress-stages'));
 await h.click({upTab:'documents'});assert.ok(h.mount.innerHTML.includes('SHARED_PROGRESS_FILE'));assert.ok(!h.mount.innerHTML.includes('PRIVATE_PROGRESS_FILE'));
 await h.click({upTab:'updates'});assert.ok(h.mount.innerHTML.includes('SHARED_PROGRESS_UPDATE'));assert.ok(!h.mount.innerHTML.includes('PRIVATE_PROGRESS_UPDATE'));assert.ok(!h.mount.innerHTML.includes('PRIVATE_STUDIO_TASK'));
});

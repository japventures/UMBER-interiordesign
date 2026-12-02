// Synthetic SDK-boundary tests: no accounts, credentials or network requests.
const {test}=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const PROJECT='10000000-0000-4000-8000-000000000001',OTHER='10000000-0000-4000-8000-000000000002';
const STAMP='2026-12-01T12:00:00.123456+00:00';
function fixture({tables={},cap=250,respond}={}){
 const calls=[],rpcCalls=[];
 class Query{
  constructor(table,rpc){this.table=table;this.rpc=rpc;this.filters=[];this.orders=[];}
  select(fields='*',options={}){this.fields=fields;this.options=options;return this;}
  eq(key,value){this.filters.push([key,value]);return this;}
  order(key,{ascending=true}={}){this.orders.push([key,ascending]);return this;}
  range(from,to){this.bounds=[from,to];return this;}
  abortSignal(signal){this.signal=signal;return this;}
  update(row){this.operation='update';this.row=row;return this;}
  insert(row){this.operation='insert';this.row=row;return this;}
  maybeSingle(){this.shape='maybeSingle';return this;}
  single(){this.shape='single';return this;}
  then(resolve,reject){return Promise.resolve().then(()=>{
   calls.push(this);if(this.rpc)rpcCalls.push(this);
   const custom=respond?.(this,calls);if(custom!==undefined)return custom;
   if(this.operation)return {data:{...this.row,updated_at:STAMP},error:null};
   if(this.rpc)return {data:null,error:{code:'PGRST202'}};
   const all=[...(tables[this.table]||[])].filter(row=>this.filters.every(([key,value])=>row[key]===value));
   all.sort((a,b)=>{for(const [key,ascending]of this.orders){if(a[key]===b[key])continue;return(a[key]<b[key]?-1:1)*(ascending?1:-1);}return 0;});
   const [from,to]=this.bounds||[0,all.length-1];
   return {data:all.slice(from,Math.min(to+1,from+cap)),count:all.length,error:null};
  }).then(resolve,reject);}
 }
 const fake={from:table=>new Query(table),rpc:(name,params)=>new Query(null,{name,params})};
 const context={window:{UMBER_PORTAL_CONFIG:{enabled:true,supabaseUrl:'https://fictional.supabase.co',publishableKey:'sb_publishable_fictional_test_only'}},location:{hash:''},URL,URLSearchParams,atob,fake};
 vm.createContext(context);
 const source=fs.readFileSync(path.join(__dirname,'../portal-service.js'),'utf8').replace('let clientPromise;','let clientPromise=Promise.resolve(fake);');
 vm.runInContext(source,context);
 return {S:context.window.UMBERPortalService,calls,rpcCalls};
}
const entry=(i,project_id=PROJECT)=>({id:'entry-'+String(i).padStart(5,'0'),project_id,position:Math.floor(i/3),created_at:STAMP,updated_at:STAMP});
const entries=n=>Array.from({length:n},(_,i)=>entry(i+1));
const plain=value=>JSON.parse(JSON.stringify(value));
test('entry1001 and its comment survive a server cap lower than the requested page size',async()=>{
 const list=entries(1001),{S,calls}=fixture({cap:73,tables:{
  portal_entries:list,
  portal_comments:[{id:'comment-1',project_id:PROJECT,entry_id:list[1000].id,created_at:STAMP}],
  portal_decisions:[{entry_id:list[1000].id,user_id:'reviewer',project_id:PROJECT,updated_at:STAMP}],
  portal_members:[{project_id:PROJECT,user_id:'reviewer',role:'client'}]
 }});
 const result=await S.projectData(PROJECT);
 assert.equal(result.entries.length,1001);assert.equal(result.comments[0].entry_id,list[1000].id);
 const pages=calls.filter(c=>c.table==='portal_entries');
 assert.deepEqual(pages.map(c=>c.bounds[0]),Array.from({length:14},(_,i)=>i*73));
 assert.ok(pages.every(c=>c.bounds[1]-c.bounds[0]===249&&c.options.count==='exact'));
 assert.deepEqual(plain(pages[0].orders),[['position',true],['created_at',true],['id',true]]);
});
test('projects are completely paged with deterministic created_at/id ties',async()=>{
 const rows=Array.from({length:501},(_,i)=>({id:'p-'+String(i).padStart(4,'0'),created_at:STAMP})).reverse();
 const {S,calls}=fixture({cap:120,tables:{portal_projects:rows}});
 const projects=await S.projects();assert.equal(projects.length,501);assert.equal(projects[0].id,'p-0000');assert.equal(projects.at(-1).id,'p-0500');
 assert.deepEqual(plain(calls[0].orders),[['created_at',false],['id',true]]);
});
test('comments, members and composite-key decisions all page independently',async()=>{
 const list=entries(501),{S,calls}=fixture({tables:{
  portal_entries:list,
  portal_comments:list.map((e,i)=>({id:'c-'+String(i).padStart(4,'0'),project_id:PROJECT,entry_id:e.id,created_at:STAMP})),
  portal_decisions:list.map(e=>({entry_id:e.id,user_id:'reviewer',project_id:PROJECT,updated_at:STAMP})),
  portal_members:list.map((_,i)=>({project_id:PROJECT,user_id:'u-'+String(i).padStart(4,'0'),role:'client'}))
 }});
 const result=await S.projectData(PROJECT);for(const key of ['entries','comments','decisions','members'])assert.equal(result[key].length,501);
 assert.deepEqual(plain(calls.find(c=>c.table==='portal_decisions').orders),[['updated_at',true],['entry_id',true],['user_id',true]]);
 assert.deepEqual(plain(calls.find(c=>c.table==='portal_members').orders),[['user_id',true]]);
});
for(const mode of ['missing-count','negative-count','over-bound','count-changed','early-empty','duplicates','count-zero-with-rows','page-over-size'])test('incomplete collections fail closed: '+mode,async()=>{
 let page=0;const{S}=fixture({respond:q=>{
  if(q.table!=='portal_projects')return undefined;page++;
  if(mode==='missing-count')return{data:[],error:null};
  if(mode==='negative-count')return{data:[],count:-1,error:null};
  if(mode==='over-bound')return{data:[],count:20001,error:null};
  if(mode==='count-zero-with-rows')return{data:[{id:'one'}],count:0,error:null};
  if(mode==='page-over-size')return{data:Array.from({length:251},(_,i)=>({id:'p'+i})),count:251,error:null};
  if(mode==='count-changed')return{data:[{id:'p'+page}],count:page===1?2:3,error:null};
  if(mode==='early-empty')return{data:[],count:2,error:null};
  return{data:[{id:'same'}],count:2,error:null};
 }});await assert.rejects(S.projects(),/DATA_INCOMPLETE/);
});
test('a bounded number of tiny pages cannot loop indefinitely',async()=>{
 const{S,calls}=fixture({cap:1,tables:{portal_projects:Array.from({length:201},(_,i)=>({id:'p'+i,created_at:STAMP}))}});
 await assert.rejects(S.projects(),/DATA_INCOMPLETE/);assert.equal(calls.length,200);
});
test('complete results still enforce project and entry-reference scope',async()=>{
 const{S}=fixture({respond:q=>q.table==='portal_entries'?{data:[entry(1,OTHER)],count:1,error:null}:undefined});
 await assert.rejects(S.projectData(PROJECT),/PROJECT_SCOPE_MISMATCH/);
 const h=fixture({tables:{portal_comments:[{id:'c',project_id:PROJECT,entry_id:'missing-entry',created_at:STAMP}]}});
 await assert.rejects(h.S.projectData(PROJECT),/PROJECT_SCOPE_MISMATCH/);
});
test('pre-aborted reads do not start SDK queries',async()=>{
 const controller=new AbortController();controller.abort();const{S,calls}=fixture();
 await assert.rejects(S.projects({signal:controller.signal}),e=>e.name==='AbortError');
 await assert.rejects(S.projectData(PROJECT,{signal:controller.signal}),e=>e.name==='AbortError');
 await assert.rejects(S.capabilities({signal:controller.signal}),e=>e.name==='AbortError');assert.equal(calls.length,0);
});
test('an abort during a returned page discards it before continuing',async()=>{
 const controller=new AbortController(),{S,calls}=fixture({respond:q=>{if(q.table==='portal_projects'){controller.abort();return{data:[{id:'a'}],count:2,error:null};}}});
 await assert.rejects(S.projects({signal:controller.signal}),e=>e.name==='AbortError');assert.equal(calls.length,1);assert.equal(calls[0].signal,controller.signal);
});
test('versioned edits filter by the original timestamp and never send it as replacement data',async()=>{
 const{S,calls}=fixture();await S.saveEntry({id:'entry-1',title:'Edited',updated_at:'injected'}, {expectedUpdatedAt:STAMP});
 const q=calls[0];assert.deepEqual(plain(q.filters),[['id','entry-1'],['updated_at',STAMP]]);assert.equal(q.shape,'maybeSingle');assert.equal(q.row.updated_at,undefined);
});
test('a conflict is not retried or converted into an insert',async()=>{
 const{S,calls}=fixture({respond:q=>q.operation==='update'?{data:null,error:null}:undefined});
 await assert.rejects(S.saveEntry({id:'entry-1',title:'Edited'},{expectedUpdatedAt:STAMP}),/ENTRY_CONFLICT/);assert.equal(calls.length,1);
});
test('invalid provided edit versions fail before writes while legacy and inserts remain compatible',async()=>{
 const{S,calls}=fixture();for(const value of [undefined,null,'','yesterday','2026-99-99T99:99:99Z'])await assert.rejects(S.saveEntry({id:'entry-1'},{expectedUpdatedAt:value}),/ENTRY_VERSION_REQUIRED/);
 assert.equal(calls.length,0);await S.saveEntry({id:'entry-1',title:'Legacy integration'});await S.saveEntry({title:'New record'});assert.equal(calls.length,2);assert.equal(calls[0].shape,'single');assert.equal(calls[1].operation,'insert');
});
test('missing backend capabilities explicitly return false; malformed responses cannot enable actions',async()=>{
 const h=fixture();assert.deepEqual(plain(await h.S.capabilities()),{atomic_project_create:false,design_reviews:false,review_families:false});
 const all={atomic_project_create:true,design_reviews:true,review_families:false};
 const j=fixture({respond:q=>q.rpc?{data:all,error:null}:undefined});assert.deepEqual(plain(await j.S.capabilities()),all);
 for(const data of [null,{},[],{...all,design_reviews:'true'}]){const f=fixture({respond:q=>q.rpc?{data,error:null}:undefined});await assert.rejects(f.S.capabilities(),/INVALID_CAPABILITIES/);}
});
const stages=()=>Array.from({length:5},(_,position)=>({id:'20000000-0000-4000-8000-00000000000'+position,title:'Phase '+position,position}));
test('project and five stages are one RPC; exact retry reuses stable IDs and payload',async()=>{
 const{S,calls,rpcCalls}=fixture({respond:q=>q.rpc?.name==='portal_create_project'?{data:{id:PROJECT,name:'Synthetic project'},error:null}:undefined});
 const project={id:PROJECT,name:'Synthetic project',location:'Synthetic location',start_date:'2026-12-01',target_date:'2027-01-01'},five=stages().reverse();
 await S.createProjectWithStages(project,five,{requestId:PROJECT});await S.createProjectWithStages(project,five,{requestId:PROJECT});
 assert.equal(calls.length,2);assert.equal(rpcCalls.length,2);assert.deepEqual(plain(rpcCalls[0].rpc),plain(rpcCalls[1].rpc));
 assert.equal(rpcCalls[0].rpc.params.p_stages.length,5);assert.deepEqual(plain(rpcCalls[0].rpc.params.p_stages.map(s=>s.position)),[0,1,2,3,4]);assert.equal(rpcCalls[0].shape,'single');
});
test('invalid atomic project inputs cannot reach RPCs',async()=>{
 const{S,calls}=fixture();
 for(const [project,five,options]of [[{id:'bad',name:'x'},stages(),{}],[{id:PROJECT,name:''},stages(),{}],[{id:PROJECT,name:'x'},stages().slice(1),{}],[{id:PROJECT,name:'x'},[stages()[0],...stages().slice(0,4)],{}],[{id:PROJECT,name:'x'},stages(),{requestId:OTHER}]])await assert.rejects(S.createProjectWithStages(project,five,options),/INVALID_PROJECT/);
 assert.equal(calls.length,0);
});
test('missing, failed or uncertain atomic results never fall back to sequential inserts',async()=>{
 for(const result of [{data:null,error:{code:'PGRST202'}},{data:null,error:Error('SDK_FAILED')},{data:{id:OTHER},error:null}]){
  const{S,calls}=fixture({respond:q=>q.rpc?result:undefined});await assert.rejects(S.createProjectWithStages({id:PROJECT,name:'Synthetic'},stages(),{requestId:PROJECT}));assert.equal(calls.length,1);assert.ok(calls.every(q=>q.rpc));
 }
});

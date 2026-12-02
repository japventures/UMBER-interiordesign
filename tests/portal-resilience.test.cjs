const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const read=file=>fs.readFileSync(path.join(__dirname,'..',file),'utf8');
const tick=()=>new Promise(resolve=>setImmediate(resolve));
const settle=async()=>{for(let i=0;i<4;i++)await tick();};
function harness({staff=false,mfaRequired=false,admin=false,slowProject=false,demo=false,slowSaveProject=false}={}){
 const events={},timers=new Map(),zeroJobs=new Map(),mount={innerHTML:''};let nextTimer=0,authCallback=null,unsubscribed=0,projectCalls=0,saveCalls=0;
 let session={user:{id:'client-a',email:'a@example.test'},staff,mfaRequired};
 const search={selectionStart:0,focus(){},setSelectionRange(a,b){this.selectionStart=a;this.selectionEnd=b;}};
 const controls={'up-purchase-search':search,'up-purchase-review':{focus(){}}};
 const document={getElementById:id=>id==='umber-portal'?mount:controls[id]||null,querySelector:()=>null,querySelectorAll:()=>[],addEventListener:(name,fn)=>events[name]=fn,body:{classList:{add(){},remove(){}}}};
 const pathname=admin?'/es/admin/':'/es/portal/'+(demo?'demo/':'');
 const c=vm.createContext({window:{},document,location:{pathname,origin:'https://example.test',hash:''},URL,URLSearchParams,Intl,Date,atob,Blob,FormData:class{constructor(form){this.values=form.values}*[Symbol.iterator](){yield*Object.entries(this.values)}},
  setTimeout(fn,ms){const id=++nextTimer;if(ms===0)zeroJobs.set(id,fn);else{assert.equal(ms,15000);timers.set(id,fn);}return id;},clearTimeout(id){timers.delete(id);zeroJobs.delete(id);}});
 for(const file of ['config.js','portal-demo-data.js','portal-service.js','portal.js'])vm.runInContext(read(file),c,{filename:file});
 const service=c.window.UMBERPortalService,sample=c.window.UMBER_PORTAL_SAMPLE();c.window.UMBER_PORTAL_SAMPLE=()=>sample;
 const project={id:'a',name:'Project A'},entry={id:'entry-a',project_id:'a',kind:'document',title:'PRIVATE_A_RESPONSE',visibility:'client',status:'review',data:{}};
 let resolveProject,resolveSave,rejectSave;const deferred=new Promise(resolve=>resolveProject=resolve);
 const deferredSave=new Promise((resolve,reject)=>{resolveSave=resolve;rejectSave=reject;});
 const projectData=id=>{projectCalls++;if(slowProject&&id==='a')return deferred;return Promise.resolve({entries:id==='a'?[entry]:[],comments:[],decisions:[],members:[{project_id:id,user_id:session?.user.id,role:'client'}]});};
 c.window.UMBERPortalService={...service,configured:()=>true,passwordFlow:()=>null,clearPasswordFlow(){},live:async()=>session,
  capabilities:async()=>({atomic_project_create:true,design_reviews:true,review_families:true}),createProjectWithStages:async row=>{saveCalls++;return slowSaveProject?deferredSave:{...row,id:'created-a'};},saveProject:async()=>{throw Error('Sequential project creation is forbidden');},
  projects:async()=>session?.user.id==='client-b'?[{id:'b',name:'Project B'}]:[project],projectData,mfaStatus:async()=>[{id:'factor-a',name:'Authenticator'}],
  client:async()=>({auth:{onAuthStateChange:callback=>{authCallback=callback;return {data:{subscription:{unsubscribe(){unsubscribed++;}}}};}}})};
 const button=(selector,dataset)=>({dataset,matches:list=>list.split(',').map(s=>s.trim()).includes(selector)});
 return {P:c.window.UMBERPortal,sample,entry,html:()=>mount.innerHTML,projectCalls:()=>projectCalls,hasSubscription:()=>!!authCallback,unsubscribed:()=>unsubscribed,saveCalls:()=>saveCalls,
  resolveSave(){resolveSave({id:'created-a',name:'LATE_A_CREATED_PROJECT',status:'active'});},rejectSave(){rejectSave(Error('OLD_SAVE_FAILED'));},
  async submit(type,values){const form={dataset:{upForm:type},values,closest:()=>null,querySelector:()=>({disabled:false})};events.submit({target:{closest:()=>form},preventDefault(){}});await settle();},
  resolveProject(){resolveProject({entries:[entry],comments:[],decisions:[],members:[{project_id:'a',user_id:'client-a',role:'client'}]});},
  async expire(){for(const fn of [...timers.values()])fn();await settle();},
  async auth(event,next){session=next;assert.equal(typeof authCallback,'function');authCallback(event,next);await settle();for(const [id,fn] of [...zeroJobs]){zeroJobs.delete(id);fn();}await settle();},
  async click(selector,dataset={}){await events.click({target:{closest:()=>button(selector,dataset)}});await settle();},
  async input(value){search.selectionStart=value.length;await events.input({target:{id:'up-purchase-search',value,selectionStart:value.length}});await settle();},
  async change(value){await events.change({target:{id:'up-purchase-review',value}});await settle();}
 };
}
const table=h=>h.html().match(/<table class="up-sheet-grid[\s\S]*?<\/table>/)?.[0]||'';
const summary=h=>h.html().match(/<div class="up-purchase-workspace">([\s\S]*?)<div class="up-toolbar up-purchase-search">/)?.[1];
const rowIds=h=>[...table(h).matchAll(/<tr id="up-entry-([^"]+)"[^>]*class="up-sheet-row"/g)].map(match=>match[1]);

test('project data times out with a visible retry and no sample fallback; a late response cannot restore the expired load',async()=>{
 const h=harness({slowProject:true}),pending=h.P.mount('/portal');await settle();assert.equal(h.projectCalls(),1);
 await h.expire();await pending;
 assert.match(h.html(),/tardó demasiado/);assert.match(h.html(),/data-up-retry/);assert.ok(!h.html().includes('PRIVATE_A_RESPONSE'));assert.ok(!h.html().includes('DEMONSTRACIÓN'));
 h.resolveProject();await settle();assert.ok(!h.html().includes('PRIVATE_A_RESPONSE'));assert.match(h.html(),/tardó demasiado/);
});

test('sign-out during a pending project load invalidates its late private response',async()=>{
 const h=harness({slowProject:true}),pending=h.P.mount('/portal');await settle();assert.equal(h.projectCalls(),1);assert.equal(h.hasSubscription(),true);
 await h.auth('SIGNED_OUT',null);assert.match(h.html(),/name="password"/);assert.ok(!h.html().includes('Project A'));assert.ok(!h.html().includes('Entrando'));assert.match(h.html(),/<button class="up-primary" >Entrar<\/button>/);
 h.resolveProject();await pending;await settle();assert.ok(!h.html().includes('PRIVATE_A_RESPONSE'));assert.ok(!h.html().includes('Project A'));
});

test('a different signed-in user replaces the workspace and cannot receive the previous pending project response',async()=>{
 const h=harness({slowProject:true}),pending=h.P.mount('/portal');await settle();
 await h.auth('SIGNED_IN',{user:{id:'client-b',email:'b@example.test'},staff:false,mfaRequired:false});
 assert.match(h.html(),/Project B/);assert.ok(!h.html().includes('Project A'));assert.ok(h.unsubscribed()>0);
 h.resolveProject();await pending;await settle();assert.match(h.html(),/Project B/);assert.ok(!h.html().includes('PRIVATE_A_RESPONSE'));assert.ok(!h.html().includes('a@example.test'));
});

for(const [name,options,expected] of [
 ['MFA challenge',{mfaRequired:true},/Verificación en dos pasos/],
 ['restricted administration',{admin:true},/Acceso restringido/]
])test(`auth observer remains active on ${name} and removes it on sign-out`,async()=>{
 const h=harness(options);await h.P.mount(options.admin?'/admin':'/portal');assert.match(h.html(),expected);assert.equal(h.hasSubscription(),true);assert.equal(h.projectCalls(),0);
 await h.auth('SIGNED_OUT',null);assert.match(h.html(),/name="password"/);assert.ok(!h.html().includes('Verificación en dos pasos'));assert.ok(!h.html().includes('Acceso restringido'));assert.equal(h.projectCalls(),0);
});

test('furniture search ignores accents and case across item, vendor and order; review filters retain the full authorized summary and source data',async()=>{
 const h=harness({demo:true}),pid=h.sample.projects[0].id;
 h.sample.entries=h.sample.entries.filter(e=>e.kind!=='selection');h.sample.decisions=[];
 const make=(id,title,vendor,amount,extra={})=>({id,project_id:pid,kind:'selection',title,description:'',visibility:'client',status:'review',data:{vendor,currency:'USD',amount,quantity:1,unit_price:amount,room:'Sala',...extra}});
 h.sample.entries.push(make('sofa','Sofá Ámbar','Ébano Diseño',100,{order_number:'ÓRDEN-301'}),make('chair','Sillón Lino','Lúmina',200,{order_number:'ORDER-302'}),make('lamp','Lámpara Cobre','Luz',300,{order_number:'ORDER-303'}),{...make('private','SECRET PRIVATE','Ébano',99999),visibility:'team'},{...make('foreign','SECRET FOREIGN','Ébano',88888),project_id:h.sample.projects[1].id});
 h.sample.decisions.push({project_id:pid,entry_id:'chair',user_id:'demo-client',decision:'approved'},{project_id:pid,entry_id:'lamp',user_id:'demo-client',decision:'changes_requested'});
 await h.P.mount('/portal/demo');await h.click('[data-up-tab]',{upTab:'selections'});
 const before=JSON.stringify(h.sample),fullSummary=summary(h);assert.ok(fullSummary);assert.ok(fullSummary.includes('600.00'));assert.deepEqual(rowIds(h),['sofa','chair','lamp']);assert.ok(!h.html().includes('SECRET'));
 for(const query of ['SOFA AMBAR','ebano diseno','orden-301']){await h.input(query);assert.deepEqual(rowIds(h),['sofa']);assert.equal(summary(h),fullSummary);assert.ok(!h.html().includes('SECRET'));}
 await h.input('');
 for(const [filter,ids] of [['approved',['chair']],['changes_requested',['lamp']],['pending',['sofa']],['all',['sofa','chair','lamp']]]){
  await h.change(filter);assert.deepEqual(rowIds(h),ids);assert.equal(summary(h),fullSummary);assert.ok(!h.html().includes('SECRET'));
 }
 await h.change('unrecognized');assert.deepEqual(rowIds(h),['sofa','chair','lamp']);
 await h.input('not present');assert.deepEqual(rowIds(h),[]);assert.equal(summary(h),fullSummary);assert.match(h.html(),/0 de 3 partidas/);assert.equal(JSON.stringify(h.sample),before);
});

for(const outcome of ['success','failure'])test(`a late project-create ${outcome} from the previous user cannot change the new user's workspace`,async()=>{
 const h=harness({staff:true,admin:true,slowSaveProject:true});await h.P.mount('/admin');await settle();
 await h.submit('project',{name:'LATE_A_CREATED_PROJECT',location:'Synthetic test',start_date:'',target_date:'',request_id:'10000000-0000-4000-8000-000000000099',stage_payload:JSON.stringify(Array.from({length:5},(_,position)=>({id:'10000000-0000-4000-8000-'+String(position+1).padStart(12,'0'),title:'Synthetic stage '+position,position})))});assert.equal(h.saveCalls(),1);
 await h.auth('SIGNED_IN',{user:{id:'client-b',email:'b@example.test'},staff:true,mfaRequired:false});assert.match(h.html(),/Project B/);assert.ok(!h.html().includes('Project A'));
 if(outcome==='success')h.resolveSave();else h.rejectSave();await settle();
 assert.match(h.html(),/Project B/);assert.ok(!h.html().includes('LATE_A_CREATED_PROJECT'));assert.ok(!h.html().includes('a@example.test'));assert.ok(!h.html().includes('No pudimos completar'));assert.ok(!h.html().includes('up-error'));assert.equal(h.saveCalls(),1);
});

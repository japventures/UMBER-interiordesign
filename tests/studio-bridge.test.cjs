// The real studio module and portal bridge against the existing synthetic SDK fixture.
// Reuse the fixture definitions without registering or rerunning their original suite.
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const dir=__dirname,root=path.join(dir,'..');
let definitions=fs.readFileSync(path.join(dir,'v2-release-acceptance.test.cjs'),'utf8').split("\ntest('complete real service pagination")[0];
definitions=definitions.replace('addEventListener:(n,fn)=>events[n]=fn','addEventListener:(n,fn)=>{const before=events[n];events[n]=async e=>{await before?.(e);return fn(e);};}');
const {fixture,PROJECT,OTHER,STAMP}=new Function('require','__dirname',definitions+'\nreturn {fixture,PROJECT,OTHER,STAMP};')(require,dir);
const settle=async()=>{for(let i=0;i<5;i++)await new Promise(r=>setImmediate(r));};
function setup(options={}){
 const h=fixture(options);if(options.google){vm.runInContext(fs.readFileSync(path.join(root,'portal-google.js'),'utf8'),h.context,{filename:'portal-google.js'});h.context.window.UMBERPortalService={...h.context.window.UMBERPortalService,google:options.google};}vm.runInContext(fs.readFileSync(path.join(root,'portal-studio.js'),'utf8'),h.context,{filename:'portal-studio.js'});
 const original=h.context.window.UMBERStudioWorkspace;let ctx;
 h.context.window.UMBERStudioWorkspace={...original,render(c){ctx=c;return original.render(c);}};
 return {...h,studio:original,get ctx(){return ctx;},classes:()=>h.context.document.body.classList.values};
}
test('authenticated studio renders the new rail and project Home with recorded Gantt and calendar, without modifying data',async()=>{
 const h=setup();await h.mount();assert.match(h.html(),/class="us-rail"/);for(const section of ['calendar','inbox','clients','projects','work','files','billing'])assert.match(h.html(),new RegExp('data-us-nav="'+section+'"'));
 assert.ok(h.classes().has('umber-studio-active'));await h.ctx.openProject(PROJECT,'overview');assert.match(h.html(),/Plan del proyecto · Gantt/);assert.match(h.html(),/Calendario y próximas fechas/);assert.match(h.html(),/Aún no se ha registrado una fecha de entrega acordada/);assert.equal(h.writes.length,0);
});
test('a project profile stores client group privately without adding members or sending an invitation',async()=>{
 const h=setup();await h.mount();await h.ctx.saveProjectProfile({project_id:PROJECT,client_name:'Cliente sintético',client_email:'client@example.invalid',client_group:'Residencial',cover_url:'https://images.example.invalid/cover.jpg'});
 const e=h.db.portal_entries.find(e=>e.data?.category==='project_profile');assert.ok(e);assert.equal(e.visibility,'team');assert.equal(e.data.client_group,'Residencial');assert.equal(e.data.client_email,'client@example.invalid');assert.equal(h.db.portal_members.length,2);assert.equal(h.writes.length,1);
});
test('studio tasks persist as private project work and can be completed without changing stage records',async()=>{
 const h=setup();await h.mount();const task=await h.ctx.saveTask({project_id:PROJECT,title:'Revisar entrega ficticia',owner:'QA',due_date:'2026-12-15',description:'Only synthetic work'});
 assert.equal(task.kind,'update');assert.equal(task.visibility,'team');assert.equal(task.data.category,'task');
 await h.ctx.saveTask({id:task.id,project_id:PROJECT,title:task.title,owner:'QA',due_date:'2026-12-15',status:'completed'});
 assert.equal(h.db.portal_entries.find(e=>e.id===task.id).status,'completed');assert.equal(h.db.portal_entries.filter(e=>e.kind==='stage').length,0);
});
test('admin client preview removes studio state and returns to the selected project on exit',async()=>{
 const h=setup();await h.mount();await h.ctx.openProject(PROJECT,'overview');await h.click('[data-up-client-preview]');assert.doesNotMatch(h.html(),/class="us-rail"/);assert.ok(!h.classes().has('umber-studio-active'));
 await h.click('[data-up-exit-preview]');assert.match(h.html(),/class="us-rail"/);assert.match(h.html(),/Plan del proyecto · Gantt/);
});
test('a late task response from an earlier project cannot modify the new project view',async()=>{
 let release,started=false;const gate=new Promise(r=>release=r);const h=setup({writeHook:q=>{if(q.value?.title==='LATE_QA_TASK'){started=true;return gate;}}});await h.mount();
 const old=h.ctx,pending=old.saveTask({project_id:PROJECT,title:'LATE_QA_TASK'});for(let i=0;i<20&&!started;i++)await settle();assert.ok(started);
 await old.openProject(OTHER,'overview');release({data:{id:'50000000-0000-4000-8000-999999999999',project_id:PROJECT,kind:'update',title:'LATE_QA_TASK',visibility:'team',status:'pending',updated_at:STAMP,data:{category:'task'}},error:null});await pending;await settle();
 assert.equal(h.ctx.selected,OTHER);assert.doesNotMatch(h.html(),/LATE_QA_TASK/);
});
test('leaving for a public route clears studio state and invalidates its old context',async()=>{
 const h=setup();await h.mount();const old=h.ctx;assert.equal(old.valid(),true);await h.P.mount('/contact');assert.equal(old.valid(),false);assert.ok(!h.classes().has('umber-studio-active'));await assert.rejects(old.api.projectData(PROJECT),/FORBIDDEN/);
});
test('a real client receives the established client interface and never activates studio navigation',async()=>{
 const h=setup({staff:false});await h.mount();assert.equal(h.ctx,undefined);assert.doesNotMatch(h.html(),/class="us-rail"/);assert.ok(!h.classes().has('umber-studio-active'));
});

test('personal Google context remains valid across project navigation but is revoked by client preview and public routes',async()=>{
 const calls=[];const h=setup({google:async body=>{calls.push(body.action);return {configured:false,services:{gmail:{connected:false},calendar:{connected:false}}};}});await h.mount();const old=h.ctx;assert.equal(old.googleValid(),true);await old.openProject(OTHER,'overview');assert.equal(old.valid(),false);assert.equal(old.googleValid(),true);await old.googleRequest({action:'status'});assert.ok(calls.includes('status'));await h.click('[data-up-client-preview]');assert.equal(old.googleValid(),false);await assert.rejects(old.googleRequest({action:'status'}),/FORBIDDEN/);await h.P.mount('/contact');assert.equal(old.googleValid(),false);
});
test('real clients never start Google requests or see a private mailbox through the portal bridge',async()=>{
 const calls=[];const h=setup({staff:false,google:async body=>{calls.push(body);return {configured:true,services:{gmail:{connected:true,account:'private@example.invalid'},calendar:{connected:false}}};}});await h.mount();await settle();assert.equal(calls.length,0);assert.doesNotMatch(h.html(),/private@example.invalid|us-google-inbox/);
});

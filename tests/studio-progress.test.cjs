const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const read=file=>fs.readFileSync(path.join(__dirname,'..',file),'utf8');
const settle=async()=>{for(let i=0;i<4;i++)await new Promise(resolve=>setImmediate(resolve));};
const project=id=>({id,name:'Synthetic project '+id,status:'active'});
const stage=(projectId,id,title,extra={})=>({id,project_id:projectId,kind:'stage',title,status:'in_progress',visibility:'team',position:1,data:{},...extra});
const task=(projectId,id,title,stageId)=>({id,project_id:projectId,kind:'update',title,status:'pending',visibility:'team',data:{category:'task',...(stageId?{stage_id:stageId}:{})}});
function harness({projects=[project('one')],selected='one',entries=[]}={}){
 const listeners=new Map(),mount={innerHTML:''},dialog={dataset:{},addEventListener(){},querySelector(){return null;},close(){}};
 const document={activeElement:null,baseURI:'https://example.test/',addEventListener(type,fn){if(!listeners.has(type))listeners.set(type,[]);listeners.get(type).push(fn);},getElementById(id){return id==='umber-portal'?mount:id==='up-dialog'?dialog:null;},querySelector(){return null;},querySelectorAll(){return [];}};
 const sandbox=vm.createContext({window:{},document,URL,AbortController,Intl,Date,console});
 vm.runInContext(read('portal-studio.js'),sandbox,{filename:'portal-studio.js'});
 const studio=sandbox.window.UMBERStudioWorkspace,calls={render:[],progress:[],dialogs:[],newEntry:[],save:[]};
 let valid=true,ctx={user:{id:'synthetic-staff',email:'staff@example.invalid'},mode:'live',lang:'en',projects,selected,entries,comments:[],decisions:[],members:[],busy:false,projectError:false,valid:()=>valid,
  api:{async projectData(){return {entries:[],comments:[],decisions:[],members:[]};}},
  redraw(){mount.innerHTML=studio.render(ctx);},
  renderProject(tab,phase){calls.render.push([tab,phase]);return '<p data-fixture-legacy="'+tab+'">Legacy '+tab+' '+(phase||'')+'</p>';},
  renderProgressEntries(stageId,view){calls.progress.push([stageId,view]);return '<p data-fixture-progress="'+view+'">Synthetic '+view+'</p>';},
  dialog(title,html){calls.dialogs.push({title,html});},newEntry(...args){calls.newEntry.push(args);},saveTask(...args){calls.save.push(args);}
 };
 function paint(){mount.innerHTML=studio.render(ctx);return mount.innerHTML;}
 async function click(dataset){const button={dataset,closest(selector){return selector==='button'?this:selector==='#umber-portal'?mount:null;},matches(selector){return selector.split(',').some(s=>s.trim()==='[data-us-action="'+dataset.usAction+'"]');}};for(const listener of listeners.get('click')||[])await listener({target:button,preventDefault(){},stopImmediatePropagation(){}});await settle();}
 return {studio,calls,get ctx(){return ctx;},html:()=>mount.innerHTML,paint,click,setContext(next){ctx={...ctx,...next};},setValid(value){valid=value;},start(){paint();studio.navigate('project','progress');paint();studio.activate(ctx);},navigate(tab){studio.navigate('project',tab);paint();},context(tab){return click({usContext:tab});}};
}
const topTabs=html=>[...((html.match(/<nav class="us-context"[\s\S]*?<\/nav>/)||[])[0]||'').matchAll(/data-us-context="([^"]+)"/g)].map(m=>m[1]);
const taskTitles=html=>[...html.matchAll(/<article[^>]*class="[^"]*\bus-work-task\b[^"]*"[^>]*>[\s\S]*?<strong>([\s\S]*?)<\/strong>[\s\S]*?<\/article>/g)].map(m=>m[1]);
const activeProgress=html=>assert.match(html,/<button(?=[^>]*data-us-context="progress")(?=[^>]*aria-current="page")[^>]*>/);

test('project main navigation contains five destinations while recorded stages stay inside Progress',()=>{
 const h=harness({entries:[stage('one','historic-design','Historical custom design'),stage('one','historic-fit','Historical site fitting',{position:2})]});h.start();
 assert.deepEqual(topTabs(h.html()),['overview','messages','documents','progress','invoices']);activeProgress(h.html());
 assert.match(h.html(),/data-us-progress-stage="historic-design"/);assert.match(h.html(),/data-us-progress-stage="historic-fit"/);
 assert.match(h.html(),/Historical custom design/);assert.match(h.html(),/Historical site fitting/);
 for(const view of ['overview','tasks','updates','files'])assert.match(h.html(),new RegExp('data-us-progress-view="'+view+'"'));
 assert.doesNotMatch(h.html(),/data-us-context="phase:/);
});

test('stage task views use saved links and keep orphaned tasks available without changing records',async()=>{
 const entries=[stage('one','design','Custom design'),stage('one','site','Custom site'),task('one','d','Design task','design'),task('one','s','Site task','site'),task('one','n','Unlinked task'),task('one','o','Orphaned task','old-missing-stage')],snapshot=JSON.stringify(entries),h=harness({entries});h.start();
 await h.click({usProgressStage:'design'});await h.click({usProgressView:'tasks'});
 assert.deepEqual(taskTitles(h.html()),['Design task']);assert.match(h.html(),/data-us-task="d"/);
 await h.click({usProgressStage:'site'});assert.deepEqual(taskTitles(h.html()),['Site task']);
 await h.click({usProgressStage:'unassigned'});assert.deepEqual(taskTitles(h.html()).sort(),['Orphaned task','Unlinked task']);
 await h.click({usProgressStage:'all'});assert.equal(taskTitles(h.html()).length,4);
 assert.equal(JSON.stringify(entries),snapshot);assert.equal(h.calls.save.length,0);assert.equal(h.calls.newEntry.length,0);
});

test('updates and files delegate the exact selected stage to the existing private entry renderer',async()=>{
 const h=harness({entries:[stage('one','design','Custom design')]});h.start();await h.click({usProgressStage:'design'});
 await h.click({usProgressView:'updates'});assert.deepEqual(h.calls.progress.at(-1),['design','updates']);
 await h.click({usProgressView:'files'});assert.deepEqual(h.calls.progress.at(-1),['design','files']);
 await h.click({usProgressStage:'unassigned'});assert.deepEqual(h.calls.progress.at(-1),['unassigned','files']);
 assert.equal(h.calls.save.length,0);
});

test('Work, calendar and purchase legacy destinations remain nested under the active Progress tab',()=>{
 const h=harness({entries:[stage('one','design','Custom design')]});h.start();
 for(const route of ['stages','updates','calendar','selections','works','workflow']){h.navigate(route);activeProgress(h.html());assert.deepEqual(h.calls.render.at(-1),[route,null]);assert.match(h.html(),new RegExp('data-fixture-legacy="'+route+'"'));assert.deepEqual(topTabs(h.html()),['overview','messages','documents','progress','invoices']);}
 for(const key of ['quote','moodboard','survey','executive','quotations','purchases','installation']){h.navigate('phase:'+key);activeProgress(h.html());assert.deepEqual(h.calls.render.at(-1),['workflow',key]);}
});

test('project and identity changes reset the selected stage and never show another project task',async()=>{
 const h=harness({projects:[project('one'),project('two')],entries:[stage('one','design','First private stage'),task('one','private','First private task','design')]});h.start();await h.click({usProgressStage:'design'});await h.click({usProgressView:'tasks'});assert.match(h.html(),/First private task/);
 h.setContext({selected:'two',entries:[stage('two','second','Second private stage'),task('two','second-task','Second private task','second')]});h.paint();
 assert.doesNotMatch(h.html(),/First private (?:stage|task)/);await h.click({usProgressView:'files'});assert.deepEqual(h.calls.progress.at(-1),['all','files']);
 await h.click({usProgressStage:'second'});h.setContext({user:{id:'other-synthetic-staff',email:'other@example.invalid'},selected:'two',entries:[]});h.paint();h.navigate('progress');await h.click({usProgressView:'files'});
 assert.deepEqual(h.calls.progress.at(-1),['all','files']);assert.doesNotMatch(h.html(),/Second private stage/);
});

test('new stage task opens the existing form with the stage preselected and makes no write',async()=>{
 const h=harness({entries:[stage('one','design','Custom design')]});h.start();await h.click({usProgressStage:'design'});await h.click({usAction:'progress-new-task'});
 const form=h.calls.dialogs.at(-1)?.html||'';assert.match(form,/<option value="design" selected>/);assert.match(form,/data-us-form="task"/);assert.equal(h.calls.save.length,0);
});

test('stage labels are escaped and invalid stage selection cannot hide the current valid stage',async()=>{
 const title='<img src=x onerror=unsafe()>',h=harness({entries:[stage('one','design',title),task('one','d','Safe task','design')]});h.start();assert.match(h.html(),/&lt;img src=x onerror=unsafe\(\)&gt;/);assert.doesNotMatch(h.html(),/<img src=x onerror=unsafe/);
 await h.click({usProgressStage:'design'});await h.click({usProgressView:'tasks'});await h.click({usProgressStage:'foreign-stage'});assert.deepEqual(taskTitles(h.html()),['Safe task']);
 h.setValid(false);const before=h.html();await h.click({usProgressStage:'all'});assert.equal(h.html(),before);
});

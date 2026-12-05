const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const source=fs.readFileSync(path.join(__dirname,'..','portal-studio.js'),'utf8');
const settle=async()=>{for(let i=0;i<5;i++)await new Promise(resolve=>setImmediate(resolve));};
const project=(id,name=id)=>({id,name,location:'Synthetic QA location',status:'active'});
const task=(projectId,id,title,data={},status='pending')=>({id,project_id:projectId,kind:'update',title,status,visibility:'team',data:{category:'task',...data}});
const profile=(id,name,email='')=>({id:'profile-'+id,project_id:id,kind:'update',title:'Profile',status:'pending',visibility:'team',data:{category:'project_profile',client_name:name,client_email:email}});
const stage=(projectId,id,title)=>({id,project_id:projectId,kind:'stage',title,status:'completed',visibility:'team',data:{}});
const bundle=entries=>({entries,comments:[],decisions:[],members:[]});
function harness(projects,rows){
 const listeners=new Map(),mount={innerHTML:''},focused=[];
 const document={activeElement:null,addEventListener(type,fn){if(!listeners.has(type))listeners.set(type,[]);listeners.get(type).push(fn);},getElementById(id){return id==='umber-portal'?mount:mount.innerHTML.includes('id="'+id+'"')?{focus(){focused.push({id,html:mount.innerHTML});}}:null;},querySelector(){return null;},querySelectorAll(){return [];}};
 const sandbox=vm.createContext({window:{},document,URL,AbortController,Intl,Date,console});
 vm.runInContext(source,sandbox,{filename:'portal-studio.js'});
 const studio=sandbox.window.UMBERStudioWorkspace;
 let ctx={user:{id:'synthetic-staff',email:'staff@example.invalid'},mode:'live',lang:'en',projects,selected:null,entries:[],comments:[],decisions:[],members:[],valid:()=>true,api:{async projectData(id){return bundle(rows[id]||[]);}},redraw(){mount.innerHTML=studio.render(ctx);}};
 const target=dataset=>({dataset,closest(selector){return selector==='#umber-portal'?mount:selector==='button'?this:null;},matches(){return false;}});
 async function dispatch(type,node,extra={}){for(const fn of listeners.get(type)||[])await fn({target:node,preventDefault(){},stopImmediatePropagation(){},...extra});await settle();}
 function paint(){mount.innerHTML=studio.render(ctx);return mount.innerHTML;}
 return {
  studio,html:()=>mount.innerHTML,paint,focused:()=>focused.at(-1),
  async start(){paint();studio.navigate('work');paint();studio.activate(ctx);await settle();paint();},
  async filter(key,value){await dispatch('change',{...target({usFilter:key}),value});},
  async search(value){await dispatch('input',{...target({usInput:'workQuery'}),value,selectionStart:value.length,selectionEnd:value.length});},
  async click(dataset){await dispatch('click',target(dataset));},
  async toggle(key,open){await dispatch('toggle',{...target({usWorkGroup:key}),open,matches:selector=>selector==='details[data-us-work-group]'});},
  navigate(page){studio.navigate(page);paint();},
  replaceIdentity(){ctx={...ctx,user:{id:'synthetic-second',email:'second@example.invalid'},selected:null,entries:[]};paint();},
 };
}
const selected=(html,key)=>{const content=html.match(new RegExp('<select[^>]*data-us-filter="'+key+'"[^>]*>([\\s\\S]*?)<\\/select>'))?.[1]||'';return [...content.matchAll(/<option value="([^"]*)"([^>]*)>/g)].find(m=>/\bselected\b/.test(m[2]))?.[1];};
const taskTitles=html=>[...html.matchAll(/<article[^>]*class="[^"]*\bus-work-task\b[^"]*"[^>]*>[\s\S]*?<strong>([\s\S]*?)<\/strong>[\s\S]*?<\/article>/g)].map(m=>m[1]);
const groups=html=>[...html.matchAll(/<details[^>]*data-us-work-group="([^"]*)"[^>]*>([\s\S]*?)<\/details>/g)].map(m=>({key:m[1],html:m[2]}));

test('Work exposes independent grouping, sort and direction controls with accessible labels',async()=>{
 const h=harness([project('one')],{one:[task('one','a','Synthetic task')]});await h.start();
 for(const key of ['workGroup','workSort','workDirection'])assert.match(h.html(),new RegExp('id="us-work-'+key+'"'));
 assert.equal(selected(h.html(),'workGroup'),'project');assert.equal(selected(h.html(),'workDirection'),'asc');
 for(const value of ['none','project','client','stage','owner','status'])assert.match(h.html(),new RegExp('<option value="'+value+'"'));
 assert.match(h.html(),/data-us-action="reset-work"/);
 assert.equal(groups(h.html()).length,1);
});

test('grouping and filters combine without changing project tasks or their edit actions',async()=>{
 const h=harness([project('one','Project Alpha'),project('two','Project Beta')],{
  one:[profile('one','Client Alpha','alpha@example.invalid'),stage('one','design','Design'),task('one','a','Review drawing',{stage_id:'design',owner:'Ana'}),task('one','b','Review purchase',{owner:'Melissa'},'completed')],
  two:[profile('two','Client Beta','beta@example.invalid'),stage('two','design','Design'),task('two','c','Review materials',{stage_id:'design',owner:'Ana'})]
 });await h.start();
 await h.search('Review');await h.filter('workGroup','client');await h.filter('workOwner','Ana');await h.filter('workClient','email:alpha@example.invalid');
 assert.deepEqual(taskTitles(h.html()),['Review drawing']);assert.equal(groups(h.html()).length,1);
 assert.match(groups(h.html())[0].html,/Client Alpha/);assert.match(h.html(),/data-us-task="a"/);assert.match(h.html(),/data-us-project-id="one"/);
 await h.filter('workClient','');await h.filter('workStatus','completed');
 assert.equal(taskTitles(h.html()).length,0,'owner Ana must still exclude Melissa completed task');
 await h.filter('workOwner','');assert.deepEqual(taskTitles(h.html()),['Review purchase']);
});

test('due sorting reverses dated tasks while missing dates remain last in either direction',async()=>{
 const h=harness([project('one')],{one:[task('one','missing','No date'),task('one','later','Later',{due_date:'2030-06-15'}),task('one','earlier','Earlier',{due_date:'2030-01-01'})]});await h.start();
 await h.filter('workGroup','none');await h.filter('workSort','due');
 assert.deepEqual(taskTitles(h.html()),['Earlier','Later','No date']);
 await h.filter('workDirection','desc');assert.deepEqual(taskTitles(h.html()),['Later','Earlier','No date']);
 await h.filter('workSort','title');assert.deepEqual(taskTitles(h.html()),['No date','Later','Earlier']);
 await h.filter('workDirection','asc');assert.deepEqual(taskTitles(h.html()),['Earlier','Later','No date']);
 assert.equal(groups(h.html()).length,0);
});

test('equal stage IDs across projects and equal client names never merge unrelated groups',async()=>{
 const h=harness([project('one','Project Alpha'),project('two','Project Beta')],{
  one:[profile('one','Same Client','alpha@example.invalid'),stage('one','shared-stage','Design'),task('one','a','Task Alpha',{stage_id:'shared-stage'})],
  two:[profile('two','Same Client','beta@example.invalid'),stage('two','shared-stage','Design'),task('two','b','Task Beta',{stage_id:'shared-stage'})]
 });await h.start();await h.filter('workGroup','stage');
 let visible=groups(h.html());assert.equal(visible.length,2);assert.notEqual(visible[0].key,visible[1].key);
 assert.ok(visible.every(g=>taskTitles(g.html).length===1));
 await h.filter('workGroup','client');visible=groups(h.html());assert.equal(visible.length,2);assert.notEqual(visible[0].key,visible[1].key);
});

test('25-row pagination preserves group continuity and filtering returns to the first page',async()=>{
 const many=Array.from({length:30},(_,i)=>task('one','t'+i,'Synthetic task '+String(i).padStart(2,'0'),{owner:'Ana',due_date:'2030-01-01'}));
 const h=harness([project('one','Project Alpha')],{one:many});await h.start();
 assert.equal(taskTitles(h.html()).length,25);assert.match(h.html(),/more on next page/i);assert.match(h.html(),/1\s*\/\s*2/);
 await h.click({usPage:'1'});assert.equal(taskTitles(h.html()).length,5);assert.match(h.html(),/continued/i);assert.match(h.html(),/2\s*\/\s*2/);
 assert.deepEqual(taskTitles(h.html()),many.slice(25).map(e=>e.title));
 await h.filter('workOwner','Ana');assert.equal(taskTitles(h.html()).length,25);assert.match(h.html(),/1\s*\/\s*2/);
});

test('reset clears filters but retains organization, which lasts until the identity changes',async()=>{
 const h=harness([project('one','Project Alpha')],{one:[task('one','a','Task Alpha',{owner:'Ana'}),task('one','b','Task Beta',{owner:'Melissa'})]});await h.start();
 await h.filter('workGroup','owner');await h.filter('workSort','title');await h.filter('workDirection','desc');await h.filter('workOwner','Ana');await h.search('Alpha');
 assert.deepEqual(taskTitles(h.html()),['Task Alpha']);
 await h.click({usAction:'reset-work'});assert.equal(taskTitles(h.html()).length,2);
 assert.equal(selected(h.html(),'workGroup'),'owner');assert.equal(selected(h.html(),'workSort'),'title');assert.equal(selected(h.html(),'workDirection'),'desc');assert.equal(selected(h.html(),'workOwner'),'');
 h.navigate('projects');h.navigate('work');assert.equal(selected(h.html(),'workGroup'),'owner');assert.equal(selected(h.html(),'workDirection'),'desc');
 h.replaceIdentity();h.navigate('work');assert.equal(selected(h.html(),'workGroup'),'project');assert.equal(selected(h.html(),'workDirection'),'asc');assert.equal(selected(h.html(),'workSort'),'due');assert.equal(taskTitles(h.html()).length,0);
});

test('organizing and filtering only redraw the view and escape group labels',async()=>{
 const owner='<img src=x onerror=unsafe()>',h=harness([project('one')],{one:[task('one','a','Synthetic task',{owner})]});await h.start();await h.filter('workGroup','owner');
 assert.match(h.html(),/&lt;img src=x onerror=unsafe\(\)&gt;/);assert.doesNotMatch(h.html(),/<img src=x onerror=unsafe/);
 await h.filter('workSort','owner');await h.filter('workDirection','desc');assert.deepEqual(taskTitles(h.html()),['Synthetic task']);
});

test('missing fields have explicit buckets and never become searchable undefined text',async()=>{
 const h=harness([project('one')],{one:[task('one','empty','No responsible'),task('one','a','Ana task',{owner:'Ana'}),task('one','z','Zoe task',{owner:'Zoe'})]});await h.start();
 await h.filter('workGroup','owner');assert.equal(groups(h.html()).length,3);assert.match(groups(h.html()).at(-1).html,/No owner/);
 await h.filter('workGroup','none');await h.filter('workSort','owner');await h.filter('workDirection','desc');assert.deepEqual(taskTitles(h.html()),['Zoe task','Ana task','No responsible']);
 await h.search('undefined');assert.deepEqual(taskTitles(h.html()),[]);assert.match(h.html(),/No matching tasks/);
});

test('due ordering uses stage delivery dates and compares normal offset timestamps by instant',async()=>{
 const delivery={id:'stage-delivery',project_id:'one',kind:'stage',title:'Delivery stage',status:'in_progress',visibility:'team',starts_at:'2030-01-01T09:00:00Z',ends_at:'2030-01-20T17:00:00Z',data:{}};
 const h=harness([project('one')],{one:[delivery,task('one','middle','Midpoint task',{due_date:'2030-01-10'}),{...task('one','late-utc','Later instant'),starts_at:'2030-01-11T09:00:00+00:00'},{...task('one','early-utc','Earlier instant'),starts_at:'2030-01-11T09:30:00+02:00'}]});
 await h.start();await h.filter('workGroup','none');
 assert.deepEqual(taskTitles(h.html()),['Midpoint task','Earlier instant','Later instant','Delivery stage']);
 assert.match(h.html(),/datetime="2030-01-20T17:00:00Z"/);
 await h.filter('workDirection','desc');assert.deepEqual(taskTitles(h.html()),['Delivery stage','Later instant','Earlier instant','Midpoint task']);
});

test('native group collapse survives redraw without changing records and filter focus uses the new control',async()=>{
 const records={one:[task('one','a','Task Alpha',{owner:'Ana'}),task('one','b','Task Beta',{owner:'Ana'})]},before=JSON.stringify(records);
 const h=harness([project('one')],records);await h.start();
 const group=groups(h.html())[0],key=group.key.replace(/&quot;/g,'"').replace(/&#39;/g,"'").replace(/&amp;/g,'&');
 await h.toggle(key,false);h.paint();assert.doesNotMatch(h.html(),/<details[^>]*data-us-work-group="[^"]*"[^>]*\bopen(?:\s|>)/);
 await h.filter('workSort','title');assert.equal(h.focused().id,'us-work-workSort');assert.equal(selected(h.focused().html,'workSort'),'title');
 assert.doesNotMatch(h.html(),/<details[^>]*data-us-work-group="[^"]*"[^>]*\bopen(?:\s|>)/);
 await h.toggle(key,true);h.paint();assert.match(h.html(),/<details[^>]*data-us-work-group="[^"]*"[^>]*\bopen(?:\s|>)/);
 assert.equal(JSON.stringify(records),before);
});

const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const source=fs.readFileSync(path.join(__dirname,'..','portal-studio.js'),'utf8');
const settle=async()=>{for(let i=0;i<5;i++)await new Promise(resolve=>setImmediate(resolve));};
const project=(id,extra={})=>({id,name:'Synthetic project '+id,status:'active',...extra});
const profile=(id,name)=>({id:'profile-'+id,project_id:id,kind:'update',title:'Profile',status:'completed',visibility:'team',data:{category:'project_profile',client_name:name,client_email:id+'@example.invalid'}});
const bundle=entries=>({entries,comments:[],decisions:[],members:[]});
function harness({projects=[project('one')],rows={},profiles={}}={}){
 const listeners=new Map(),mount={innerHTML:''},calls={profile:[],full:[],open:[],render:[]};
 const document={activeElement:null,addEventListener(type,fn){if(!listeners.has(type))listeners.set(type,[]);listeners.get(type).push(fn);},getElementById(id){return id==='umber-portal'?mount:null;},querySelector(){return null;},querySelectorAll(){return [];}};
 const sandbox=vm.createContext({window:{},document,URL,AbortController,Intl,Date,console});
 vm.runInContext(source,sandbox,{filename:'portal-studio.js'});
 const studio=sandbox.window.UMBERStudioWorkspace;
 let ctx={user:{id:'synthetic-staff-one',email:'one@example.invalid'},mode:'live',lang:'en',projects,selected:null,entries:[],comments:[],decisions:[],members:[],busy:false,projectError:false,valid:()=>true,
  api:{async projectProfile(id){calls.profile.push(id);return {entries:profiles[id]||[]};},async projectData(id){calls.full.push(id);return bundle(rows[id]||[]);}},
  redraw(){mount.innerHTML=studio.render(ctx);},renderProject(...args){calls.render.push(args);return '<p>Recorded project body</p>';},async openProject(id,tab){calls.open.push([id,tab]);ctx={...ctx,selected:id,entries:rows[id]||[]};}
 };
 const paint=()=>mount.innerHTML=studio.render(ctx);
 async function click(dataset){const button={dataset,matches(){return false;},closest(selector){return selector==='button'?this:selector==='#umber-portal'?mount:null;}};for(const fn of listeners.get('click')||[])await fn({target:button,preventDefault(){},stopImmediatePropagation(){}});await settle();}
 return {studio,calls,html:()=>mount.innerHTML,paint,click,setContext(next){ctx={...ctx,...next};},async activate(){studio.activate(ctx);await settle();paint();},async start(){paint();studio.activate(ctx);await settle();paint();}};
}
const navKeys=html=>[...((html.match(/<aside class="us-rail"[\s\S]*?<nav>([\s\S]*?)<\/nav>/)||[])[1]||'').matchAll(/data-us-nav="([^"]+)"/g)].map(m=>m[1]);

test('Home is the initial rail destination above Calendar and the brand returns there',async()=>{
 const h=harness();await h.start();
 assert.deepEqual(navKeys(h.html()).slice(0,2),['home','calendar']);
 assert.match(h.html(),/<button(?=[^>]*class="us-brand")(?=[^>]*data-us-nav="home")[^>]*>/);
 assert.match(h.html(),/<button(?=[^>]*class="us-nav-item[^\"]*")(?=[^>]*data-us-nav="home")(?=[^>]*aria-current="page")[^>]*>/);
 await h.click({usNav:'projects'});assert.match(h.html(),/<button(?=[^>]*data-us-nav="projects")(?=[^>]*aria-current="page")[^>]*>/);
 await h.click({usNav:'home'});assert.match(h.html(),/<h1[^>]*>Home<\/h1>/);assert.equal(h.calls.render.length,0);
});

test('opening Home consults lightweight profiles without loading project collections',async()=>{
 const h=harness({projects:[project('one',{target_date:'2035-01-20'}),project('two')],profiles:{one:[profile('one','Synthetic client one')],two:[profile('two','Synthetic client two')]},rows:{one:[{id:'private-file',project_id:'one',kind:'document',title:'PRIVATE_DOCUMENT_NOT_REQUESTED'}]}});
 await h.start();
 assert.deepEqual(h.calls.profile.slice().sort(),['one','two']);assert.equal(h.calls.full.length,0);
 assert.doesNotMatch(h.html(),/PRIVATE_DOCUMENT_NOT_REQUESTED/);
 await h.click({usNav:'projects'});await h.activate();await h.click({usNav:'home'});await h.activate();assert.equal(h.calls.full.length,0);
});

test('Home may summarize loaded tasks but clears their cache on identity and project changes',async()=>{
 const oldProject=project('one',{name:'PRIVATE_FIRST_PROJECT'}),task={id:'private-task',project_id:'one',kind:'update',title:'PRIVATE_FIRST_TASK',status:'pending',visibility:'team',data:{category:'task',due_date:'2035-01-10'}};
 const h=harness({projects:[oldProject],profiles:{one:[profile('one','PRIVATE_FIRST_CLIENT')]},rows:{one:[profile('one','PRIVATE_FIRST_CLIENT'),task]}});
 await h.start();await h.click({usNav:'work'});await h.activate();assert.match(h.html(),/PRIVATE_FIRST_TASK/);
 await h.click({usNav:'home'});assert.match(h.html(),/PRIVATE_FIRST_TASK/);
 h.setContext({user:{id:'synthetic-staff-two',email:'two@example.invalid'},projects:[project('two')],selected:null,entries:[]});h.paint();
 assert.doesNotMatch(h.html(),/PRIVATE_FIRST_(?:PROJECT|CLIENT|TASK)/);
 assert.match(h.html(),/<button(?=[^>]*data-us-nav="home")(?=[^>]*aria-current="page")[^>]*>/);
 await h.activate();assert.doesNotMatch(h.html(),/PRIVATE_FIRST_(?:PROJECT|CLIENT|TASK)/);assert.deepEqual(h.calls.full,['one']);
});

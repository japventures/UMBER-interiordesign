const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const read=file=>fs.readFileSync(path.join(__dirname,'..',file),'utf8');
const tick=()=>new Promise(resolve=>setImmediate(resolve));
async function settle(n=4){for(let i=0;i<n;i++)await tick();}
const AUTH_CLASS='umber-portal-authenticated';
function elements(){
 const listeners=new Map(),classes=new Set(),external=[],pending=new Set();
 let mounted=true;
 const mount={innerHTML:'',appendChild(node){return node;}};
 function button(dataset={}){
  return {dataset,remove(){},matches(selectors){const attrs=new Set(Object.keys(this.dataset).map(k=>'[data-'+k.replace(/[A-Z]/g,c=>'-'+c.toLowerCase())+']'));return selectors.split(',').some(s=>attrs.has(s.trim()));},
   closest(selector){return selector==='button'?this:selector==='#umber-portal'?mount:null;},
   click(){const job=dispatch('click',this);pending.add(job);job.finally(()=>pending.delete(job));return job;}};
 }
 const document={baseURI:'https://example.invalid/',activeElement:null,
  body:{classList:{add(name){classes.add(name);},remove(name){classes.delete(name);}}},
  head:{appendChild(){throw Error('Unexpected external script request');}},
  getElementById(id){return id==='umber-portal'&&mounted?mount:null;},
  querySelector(){return null;},querySelectorAll(){return [];},
  addEventListener(type,fn){if(!listeners.has(type))listeners.set(type,[]);listeners.get(type).push(fn);},
  createElement(tag){if(tag!=='button')throw Error('Unexpected element in navigation fixture: '+tag);return button();}
 };
 async function dispatch(type,target,extra={}){const e={target,preventDefault(){},stopImmediatePropagation(){},...extra};for(const fn of [...listeners.get(type)||[]])await fn(e);await settle();}
 const location={origin:'https://example.invalid',pathname:'/es/admin/',hash:'',search:'',assign(url){external.push(['assign',url]);},replace(url){external.push(['replace',url]);}};
 Object.defineProperty(location,'href',{get(){return location.origin+location.pathname;},set(value){external.push(['href',value]);}});
 return {document,mount,classes,external,location,button,dispatch,setMounted(value){mounted=value;},async flush(){await settle();await Promise.all([...pending]);await settle();}};
}
function fixture({staff=true,role='client',mfaRequired=false,authenticated=true}={}){
 const d=elements();let authCallback,signOutCalls=0;
 const window={open(url){d.external.push(['open',url]);}};
 window.location=d.location;
 const c=vm.createContext({window,document:d.document,location:d.location,history:{replaceState(){}},URL,URLSearchParams,AbortController,Intl,Date,atob,Blob,setTimeout,clearTimeout,console});
 for(const file of ['config.js','portal-demo-data.js','portal-service.js','portal-google.js','portal-studio.js','portal.js'])vm.runInContext(read(file),c,{filename:file});
 const service=c.window.UMBERPortalService,studio=c.window.UMBERStudioWorkspace;
 let disposeCalls=0;
 c.window.UMBERStudioWorkspace={...studio,dispose(){disposeCalls++;return studio.dispose();}};
 const uid=staff?'fixture-staff':'fixture-client',pid='fixture-project';
 const project={id:pid,name:'Synthetic project',location:'Synthetic location',status:'active',target_date:'2030-02-01'};
 const entries=[
  {id:'published',project_id:pid,kind:'document',title:'PUBLISHED_CLIENT_DOCUMENT',status:'pending',visibility:'client',position:1,data:{}},
  {id:'internal',project_id:pid,kind:'document',title:'INTERNAL_TEAM_DOCUMENT',status:'pending',visibility:'team',position:2,data:{}}
 ];
 c.window.UMBERPortalService={...service,configured:()=>true,passwordFlow:()=>null,clearPasswordFlow(){},
  google:async()=>({configured:false,services:{gmail:{connected:false},calendar:{connected:false}}}),
  live:async()=>authenticated?{user:{id:uid,email:staff?'staff@example.invalid':'client@example.invalid'},staff,mfaRequired}:null,
  mfaStatus:async()=>[{id:'fixture-factor',name:'Synthetic verified factor'}],
  projects:async()=>[project],projectProfile:async()=>({entries:[]}),
  projectData:async()=>({entries,comments:[],decisions:[],members:[{project_id:pid,user_id:staff?'fixture-client':uid,role}]}),
  capabilities:async()=>({atomic_project_create:false,design_reviews:false,review_families:false,project_workflow_v3:false}),
  signOut:async()=>{signOutCalls++;return {localOnly:false,localCleanupFailed:false};},
  client:async()=>({auth:{onAuthStateChange(fn){authCallback=fn;return {data:{subscription:{unsubscribe(){}}}};}}})
 };
 return {...d,P:c.window.UMBERPortal,studio:c.window.UMBERStudioWorkspace,project,
  html:()=>d.mount.innerHTML,signOutCalls:()=>signOutCalls,disposeCalls:()=>disposeCalls,
  async mount(route=staff?'/admin':'/portal'){d.location.pathname='/es'+route+(route.endsWith('/')?'':'/');await c.window.UMBERPortal.mount(route);await d.flush();},
  async click(dataset){await d.dispatch('click',d.button(dataset));await d.flush();},
  async authSignOut(){authCallback('SIGNED_OUT',null);await d.flush();}
 };
}

test('an authorized staff workspace gets neutral authenticated chrome in addition to its Studio layout',async()=>{
 const h=fixture();await h.mount();
 assert.equal(h.classes.has(AUTH_CLASS),true);assert.equal(h.classes.has('umber-studio-active'),true);
 assert.ok(h.html().includes('class="us-rail"'));assert.ok(h.html().includes('data-us-nav="projects"'));
 assert.equal(h.external.length,0);
});

test('client and viewer sessions retain authenticated application chrome without acquiring Studio privileges',async()=>{
 for(const role of ['client','viewer']){
  const h=fixture({staff:false,role});await h.mount();
  assert.equal(h.classes.has(AUTH_CLASS),true,role);assert.equal(h.classes.has('umber-studio-active'),false,role);
  assert.ok(h.html().includes('class="up-sidebar"'));assert.ok(!h.html().includes('class="us-rail"'));
  assert.ok(!h.html().includes('data-up-new-project'));assert.ok(!h.html().includes('data-up-tab="team"'));
  await h.click({upClientPreview:''});
  assert.equal(h.classes.has('umber-studio-active'),false);assert.ok(!h.html().includes('data-up-exit-preview'));
  await h.click({upTab:'documents'});
  assert.ok(h.html().includes('PUBLISHED_CLIENT_DOCUMENT'));assert.ok(!h.html().includes('INTERNAL_TEAM_DOCUMENT'));
  const logo=h.html().match(/<button\b[^>]*class="up-project-brand"[^>]*>/)?.[0];
  assert.ok(logo,'the project logo remains an in-app control');assert.ok(logo.includes('data-up-tab="overview"'));assert.ok(!logo.includes('href='));
  assert.ok(!h.html().includes('Volver al sitio'));assert.ok(!h.html().includes('Back to site'));assert.ok(!h.html().includes('Back to website'));
  await h.click({upTab:'overview'});assert.equal(h.classes.has(AUTH_CLASS),true);
  await h.click({upTab:'messages'});
  assert.equal(h.html().includes('data-up-form="comment"'),role==='client','the layout class must not change comment authorization');
  assert.equal(h.external.length,0);
 }
});

test('staff client preview keeps neutral chrome while removing Studio and preserving the client-only view',async()=>{
 const h=fixture();await h.mount();await h.click({usProject:h.project.id});
 assert.equal(h.classes.has(AUTH_CLASS),true);assert.equal(h.classes.has('umber-studio-active'),true);
 await h.click({upClientPreview:''});
 assert.equal(h.classes.has(AUTH_CLASS),true);assert.equal(h.classes.has('umber-studio-active'),false);
 assert.ok(h.html().includes('Vista previa del cliente'));assert.ok(!h.html().includes('class="us-rail"'));
 await h.click({upTab:'documents'});
 assert.ok(h.html().includes('PUBLISHED_CLIENT_DOCUMENT'));assert.ok(!h.html().includes('INTERNAL_TEAM_DOCUMENT'));
 await h.click({upTab:'team'});assert.ok(!h.html().includes('data-up-form="invite"'));
 await h.click({upExitPreview:''});
 assert.equal(h.classes.has(AUTH_CLASS),true);assert.equal(h.classes.has('umber-studio-active'),true);
 assert.ok(h.html().includes('class="us-rail"'));assert.equal(h.external.length,0);
});

test('leaving a private project for a public route removes both workspace layout classes',async()=>{
 for(const staff of [true,false]){
  const h=fixture({staff});await h.mount();assert.equal(h.classes.has(AUTH_CLASS),true);
  const before=h.disposeCalls();await h.mount('/services');
  assert.equal(h.classes.has(AUTH_CLASS),false);assert.equal(h.classes.has('umber-studio-active'),false);
  assert.ok(h.disposeCalls()>before);assert.equal(h.external.length,0);
 }
});

test('session logout and the Studio Exit action remove authenticated chrome without opening the website',async()=>{
 const client=fixture({staff:false});await client.mount();await client.authSignOut();
 assert.equal(client.classes.has(AUTH_CLASS),false);assert.equal(client.classes.has('umber-studio-active'),false);
 assert.ok(client.html().includes('name="password"'));assert.equal(client.external.length,0);
 const staff=fixture();await staff.mount();await staff.click({usAction:'exit'});
 assert.equal(staff.signOutCalls(),1);assert.equal(staff.classes.has(AUTH_CLASS),false);assert.equal(staff.classes.has('umber-studio-active'),false);
 assert.ok(staff.html().includes('name="password"'));assert.equal(staff.external.length,0);
});

test('MFA, denied administration and anonymous access do not acquire the authenticated layout class',async()=>{
 const mfa=fixture({mfaRequired:true});await mfa.mount();
 assert.ok(mfa.html().includes('Verificación en dos pasos'));assert.equal(mfa.classes.has(AUTH_CLASS),false);assert.equal(mfa.classes.has('umber-studio-active'),false);
 const denied=fixture({staff:false});await denied.mount('/admin');
 assert.ok(denied.html().includes('Acceso restringido'));assert.equal(denied.classes.has(AUTH_CLASS),false);assert.equal(denied.classes.has('umber-studio-active'),false);
 const anonymous=fixture({authenticated:false});await anonymous.mount();
 assert.ok(anonymous.html().includes('name="password"'));assert.equal(anonymous.classes.has(AUTH_CLASS),false);assert.equal(anonymous.classes.has('umber-studio-active'),false);
});

test('password setup remains outside the authenticated application shell and a removed mount clears chrome',async()=>{
 const reset=fixture({staff:false});await reset.mount('/portal/reset');
 assert.ok(reset.html().includes('Configura tu contraseña'));assert.equal(reset.classes.has(AUTH_CLASS),false);assert.equal(reset.classes.has('umber-studio-active'),false);
 const h=fixture();await h.mount();assert.equal(h.classes.has(AUTH_CLASS),true);
 h.setMounted(false);await h.authSignOut();
 assert.equal(h.classes.has(AUTH_CLASS),false);assert.equal(h.classes.has('umber-studio-active'),false);
});

function hidingSelectors(){
 const css=read('portal.css').replace(/\/\*[\s\S]*?\*\//g,'');
 const result=[];
 for(const match of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)){
  if(!/\bdisplay\s*:\s*none\b/.test(match[2]))continue;
  for(const selector of match[1].split(',').map(s=>s.trim()))if(selector.includes(AUTH_CLASS))result.push(selector);
 }
 return result;
}
function matchesDirectBody(selector,{authenticated,tag,classes=[],depth=1}){
 const parts=selector.split('>').map(s=>s.trim());
 if(!authenticated||depth!==1||parts.length!==2||parts[0]!=='body.'+AUTH_CLASS)return false;
 return parts[1].startsWith('.')?classes.includes(parts[1].slice(1)):parts[1].toLowerCase()===tag.toLowerCase();
}
test('authenticated chrome CSS targets only the public direct-child header, footer and review indicator',()=>{
 const selectors=hidingSelectors(),targets=selectors.map(s=>s.split('>').map(p=>p.trim())).filter(parts=>parts.length===2).map(parts=>parts[1]);
 assert.deepEqual([...targets].sort(),['.review-indicator','footer','header']);
 for(const tag of ['header','footer'])assert.equal(selectors.some(s=>matchesDirectBody(s,{authenticated:true,tag})),true);
 assert.equal(selectors.some(s=>matchesDirectBody(s,{authenticated:true,tag:'div',classes:['review-indicator']})),true);
 for(const tag of ['header','footer']){
  assert.equal(selectors.some(s=>matchesDirectBody(s,{authenticated:false,tag})),false,'a public website session does not match');
  assert.equal(selectors.some(s=>matchesDirectBody(s,{authenticated:true,tag,depth:2})),false,'internal portal headers and footers remain available');
 }
});

test('Studio logo and project cards navigate inside the app without a public href or location/window navigation',async()=>{
 const d=elements(),calls={open:[]},user={id:'module-staff',email:'module@example.invalid'};
 const c=vm.createContext({window:{open(url){d.external.push(['open',url]);},location:d.location},document:d.document,location:d.location,URL,AbortController,Intl,Date});
 vm.runInContext(read('portal-studio.js'),c,{filename:'portal-studio.js'});
 const studio=c.window.UMBERStudioWorkspace;
 const ctx={user,mode:'live',lang:'en',base:'',projects:[{id:'one',name:'First project',status:'active'},{id:'two',name:'Second project',status:'active'}],selected:'one',entries:[],comments:[],members:[],decisions:[],valid:()=>true,api:{async projectProfile(){return {entries:[]};},async projectData(){throw Error('Project cards do not fetch full data');}},renderProject:()=>'<p>Project content</p>',redraw(){d.mount.innerHTML=studio.render(ctx);},async openProject(id,tab){calls.open.push([id,tab]);ctx.selected=id;}};
 d.mount.innerHTML=studio.render(ctx);studio.activate(ctx);await settle();
 studio.navigate('billing');ctx.redraw();
 const logo=d.mount.innerHTML.match(/<button\b[^>]*class="us-brand"[^>]*>/)?.[0];
 assert.ok(logo);assert.ok(logo.includes('data-us-nav="projects"'));assert.ok(!logo.includes('href='));
 await d.dispatch('click',d.button({usNav:'projects'}));
 assert.ok(d.mount.innerHTML.includes('class="us-grid"'));assert.equal(calls.open.length,0);
 await d.dispatch('click',d.button({usProject:'two'}));
 assert.deepEqual(calls.open,[['two','overview']]);assert.equal(ctx.selected,'two');assert.ok(d.mount.innerHTML.includes('Project content'));
 assert.equal(d.external.length,0);
});

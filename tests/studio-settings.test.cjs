const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const read=file=>fs.readFileSync(path.join(__dirname,'..',file),'utf8');
const settle=async()=>{for(let i=0;i<4;i++)await new Promise(resolve=>setImmediate(resolve));};
const project=id=>({id,name:'Synthetic project '+id,status:'active'});
function harness({user={id:'synthetic-jorge',email:'jorge@example.invalid',user_metadata:{full_name:'Jorge'}},mode='live',lang='en'}={}){
 const listeners=new Map(),mount={innerHTML:''},dialog={dataset:{},addEventListener(){},querySelector(){return null;},close(){}};
 const calls={profile:[],full:[],google:[],redraw:0};
 const document={activeElement:null,baseURI:'https://example.test/',addEventListener(type,fn){if(!listeners.has(type))listeners.set(type,[]);listeners.get(type).push(fn);},getElementById(id){return id==='umber-portal'?mount:id==='up-dialog'?dialog:null;},querySelector(){return null;},querySelectorAll(){return [];}};
 const google={renderConnections(ctx){calls.google.push(ctx.user.email);return '<p data-synthetic-connections>Individual Google connections</p>';},activate(){},dispose(){}};
 const sandbox=vm.createContext({window:{UMBERGoogleWorkspace:google},document,URL,AbortController,Intl,Date,console});
 vm.runInContext(read('portal-studio.js'),sandbox,{filename:'portal-studio.js'});
 const studio=sandbox.window.UMBERStudioWorkspace;
 let active=true,ctx={user,mode,lang,base:'',projects:[project('one')],selected:null,entries:[],comments:[],decisions:[],members:[],busy:false,projectError:false,valid:()=>active,api:{async projectProfile(id){calls.profile.push(id);return {entries:[]};},async projectData(id){calls.full.push(id);return {entries:[],comments:[],decisions:[],members:[]};}},redraw(){calls.redraw++;mount.innerHTML=studio.render(ctx);},renderProject(){return '<p>Synthetic project body</p>';}};
 function paint(){mount.innerHTML=studio.render(ctx);return mount.innerHTML;}
 async function click(dataset){const button={dataset,closest(selector){return selector==='button'?this:selector==='#umber-portal'?mount:null;},matches(selector){return selector.split(',').some(value=>value.trim()==='[data-us-action="'+dataset.usAction+'"]');}};for(const fn of listeners.get('click')||[])await fn({target:button,preventDefault(){},stopImmediatePropagation(){}});await settle();}
 return {studio,calls,html:()=>mount.innerHTML,paint,click,setContext(next){ctx={...ctx,...next};},setValid(value){active=value;},async start(page='settings'){paint();studio.navigate(page);paint();studio.activate(ctx);await settle();paint();},activate(){studio.activate(ctx);}};
}
const settingsHeading=html=>assert.match(html,/<h1[^>]*>Settings<\/h1>/);

test('the initials circle is a native Settings button and opens the account screen',async()=>{
 const h=harness();await h.start('projects');
 assert.match(h.html(),/<button(?=[^>]*class="[^"]*us-initials)(?=[^>]*data-us-nav="settings")(?=[^>]*aria-label="Open Settings")[^>]*>/);
 await h.click({usNav:'settings'});settingsHeading(h.html());
 assert.match(h.html(),/jorge@example\.invalid/);assert.match(h.html(),/Jorge/);
 assert.doesNotMatch(h.html(),/<span(?=[^>]*class="[^"]*us-initials)[^>]*>/);
});

test('opening Settings never loads project profiles, collections or mailboxes',async()=>{
 const h=harness();await h.start();h.activate();await settle();
 settingsHeading(h.html());assert.deepEqual(h.calls.profile,[]);assert.deepEqual(h.calls.full,[]);assert.deepEqual(h.calls.google,[]);
 assert.match(h.html(),/Ana Paula/);assert.match(h.html(),/Melissa/);
 assert.doesNotMatch(h.html(),/data-synthetic-connections/);
});

test('Settings navigation closes both Create and the Clients drawer',async()=>{
 const h=harness();await h.start('projects');await h.click({usAction:'create'});assert.match(h.html(),/id="us-create-panel"/);
 await h.click({usNav:'settings'});assert.doesNotMatch(h.html(),/id="us-create-panel"/);settingsHeading(h.html());
 await h.click({usNav:'clients'});assert.match(h.html(),/id="us-clients-drawer"/);
 await h.click({usNav:'settings'});assert.doesNotMatch(h.html(),/id="us-clients-drawer"/);settingsHeading(h.html());
});

test('personal Google connection controls are rendered for the two eligible owners only',async()=>{
 for(const email of ['anapaula@umberinteriordesign.com','melissa@umberinteriordesign.com']){
  const h=harness({user:{id:'synthetic-'+email,email,user_metadata:{full_name:'Synthetic owner'}}});await h.start();
  assert.match(h.html(),/data-synthetic-connections/);assert.ok(h.calls.google.length>=1);assert.ok(h.calls.google.every(value=>value===email));
 }
 const demo=harness({mode:'demo',user:{id:'demo-owner',email:'anapaula@umberinteriordesign.com'}});await demo.start();assert.equal(demo.calls.google.length,0);assert.doesNotMatch(demo.html(),/data-synthetic-connections/);
});

test('account access uses the existing password route in live mode and labels the avatar in Spanish',async()=>{
 const h=harness({lang:'es'});await h.start();assert.match(h.html(),/aria-label="Abrir configuración"/);assert.match(h.html(),/href="(?:[^"?]*\/)?es\/portal\/reset\//);
 assert.doesNotMatch(h.html(),/<input[^>]*name="password"/);
 const demo=harness({mode:'demo'});await demo.start();assert.doesNotMatch(demo.html(),/href="[^"\s]*\/portal\/reset\//);
});

test('account values are escaped and identity changes clear the prior account and Settings state',async()=>{
 const h=harness({user:{id:'first-private-owner',email:'first@example.invalid',user_metadata:{full_name:'<img src=x onerror=unsafe()>'}}});await h.start();
 assert.match(h.html(),/&lt;img src=x onerror=unsafe\(\)&gt;/);assert.doesNotMatch(h.html(),/<img src=x onerror=unsafe/);
 h.setContext({user:{id:'second-owner',email:'second@example.invalid',user_metadata:{full_name:'Second owner'}},projects:[project('two')],selected:null,entries:[]});h.paint();
 assert.doesNotMatch(h.html(),/first@example\.invalid/);assert.doesNotMatch(h.html(),/&lt;img src=x onerror=unsafe/);
 await h.click({usNav:'settings'});settingsHeading(h.html());assert.match(h.html(),/second@example\.invalid/);
 h.setValid(false);const before=h.calls.redraw;await h.click({usNav:'projects'});assert.equal(h.calls.redraw,before);
});

// Independent integration acceptance. Actual portal-service/UI/engine, synthetic SDK only.
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const ROOT=path.join(__dirname,'..'),PROJECT='10000000-0000-4000-8000-000000000001',OTHER='10000000-0000-4000-8000-000000000002',STAFF='30000000-0000-4000-8000-000000000001',CLIENT='30000000-0000-4000-8000-000000000002',STAMP='2026-12-01T12:00:00.000Z';
const clone=v=>JSON.parse(JSON.stringify(v));
const settle=async()=>{for(let i=0;i<4;i++)await new Promise(r=>setImmediate(r));};
async function until(predicate,label){for(let i=0;i<120;i++){if(predicate())return;await new Promise(r=>setImmediate(r));}assert.fail('Did not reach '+label);}
const row=(n,extra={})=>({id:'40000000-0000-4000-8000-'+String(n).padStart(12,'0'),project_id:PROJECT,kind:'document',title:'Synthetic document '+n,description:'Synthetic description',visibility:'client',status:'review',position:n,created_at:STAMP,updated_at:STAMP,data:{category:'plan'},...extra});
const attrs=text=>Object.fromEntries(Array.from(text.matchAll(/([-\w]+)(?:="([^"]*)")?/g),m=>[m[1],m[2]??'']));
const decode=s=>String(s??'').replace(/&quot;/g,'"').replace(/&#39;/g,"'").replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&amp;/g,'&');
function parsedForm(html){
 const match=html.match(/<form\b([^>]*)>([\s\S]*?)<\/form>/);if(!match)return null;
 const properties=attrs(match[1]),elements={},hints={};const body=match[2];
 const baseControl=(name,value)=>({name,value,disabled:false,checked:false,options:[],closest:()=>({hidden:false,append(){}}),setAttribute(){},removeAttribute(){},focus(){},dataset:{}});
 for(const m of body.matchAll(/<input\b([^>]*)>/g)){const a=attrs(m[1]);if(!a.name)continue;elements[a.name]=baseControl(a.name,decode(a.value));elements[a.name].type=a.type;elements[a.name].checked=/\bchecked(?:\s|$)/.test(m[1]);}
 for(const m of body.matchAll(/<textarea\b([^>]*)>([\s\S]*?)<\/textarea>/g)){const a=attrs(m[1]);if(a.name)elements[a.name]=baseControl(a.name,decode(m[2]));}
 for(const m of body.matchAll(/<select\b([^>]*)>([\s\S]*?)<\/select>/g)){const a=attrs(m[1]);if(!a.name)continue;const options=Array.from(m[2].matchAll(/<option\b([^>]*)>([\s\S]*?)<\/option>/g),o=>{const b=attrs(o[1]);return{value:decode(b.value??o[2]),selected:/\bselected(?:\s|$)/.test(o[1]),hidden:false};});const value=(options.find(o=>o.selected)||options[0])?.value||'';elements[a.name]=baseControl(a.name,value);elements[a.name].options=options;}
 const submitButton={disabled:false};
 const form={dataset:{upForm:properties['data-up-form']},elements,innerHTML:body,querySelector(selector){if(selector.includes('submit'))return submitButton;const name=selector.match(/\[name=["']?([\w_-]+)/)?.[1];if(name)return elements[name]||null;return hints[selector]??=( {hidden:false,append(){},appendChild(){},replaceChildren(){},classList:{add(){},remove(){}}} );},querySelectorAll(){return[];},closest:()=>null,append(){},appendChild(){},get values(){return Object.fromEntries(Object.entries(elements).filter(([_,e])=>!e.disabled&&(!['checkbox','radio'].includes(e.type)||e.checked)).map(([k,e])=>[k,e.value]));},submitButton};
 return form;
}
function fixture({staff=true,role='client',rows=[],decisions=[],cap=250,capabilities={atomic_project_create:true,design_reviews:true,review_families:true},rpcMissing=false,readHook,writeHook,downloadHook,lazy=true,inlineEnabled=true}={}){
 const events={},nodes={},queries=[],writes=[],rpcCalls=[],downloads=[],created=[],revoked=[],scripts=[],controllers=[],exported=[];
 let sequence=1000,authChanged,signedIn=true,inline=[],activeDownloads=0,maxDownloads=0,stampCounter=0;
 const user={id:staff?STAFF:CLIENT,email:'synthetic@example.invalid'};
 const db={portal_projects:[{id:PROJECT,name:'Casa sintética',location:'Lugar ficticio',created_at:STAMP},{id:OTHER,name:'Otro proyecto ficticio',location:'Lugar ficticio',created_at:STAMP}],portal_entries:rows,portal_comments:[],portal_decisions:decisions,portal_members:[{project_id:PROJECT,user_id:CLIENT,role},{project_id:OTHER,user_id:CLIENT,role}],portal_staff:staff?[{user_id:STAFF}]:[]};
 class Query{
  constructor(table,rpc){this.table=table;this.rpc=rpc;this.filters=[];this.orders=[];}
  select(fields='*',options={}){this.fields=fields;this.options=options;return this;}
  eq(k,v){this.filters.push([k,v]);return this;}
  order(k,{ascending=true}={}){this.orders.push([k,ascending]);return this;}
  range(a,b){this.bounds=[a,b];return this;}
  abortSignal(signal){this.signal=signal;controllers.push(signal);return this;}
  single(){this.shape='single';return this;}
  maybeSingle(){this.shape='maybeSingle';return this;}
  insert(value){this.operation='insert';this.value=value;return this;}
  update(value){this.operation='update';this.value=value;return this;}
  upsert(value,options){this.operation='upsert';this.value=value;this.upsertOptions=options;return this;}
  then(resolve,reject){return Promise.resolve().then(async()=>{
   queries.push(this);
   if(this.rpc){
    rpcCalls.push(this);if(rpcMissing)return{data:null,error:{code:'PGRST202'}};
    if(this.rpc.name==='portal_features')return{data:clone(capabilities),error:null};
    if(this.rpc.name==='portal_create_project'){
     const p=this.rpc.params,old=db.portal_projects.find(r=>r.id===p.p_project_id);let saved=old;
     if(!saved){saved={id:p.p_project_id,name:p.p_name,location:p.p_location,start_date:p.p_start_date,target_date:p.p_target_date,status:'active',created_at:STAMP};db.portal_projects.push(saved);for(const stage of p.p_stages)db.portal_entries.push(row(++sequence,{...stage,project_id:saved.id,kind:'stage',visibility:'team',status:'pending',data:{workflow_phase:['intake','engagement','concept','technical','implementation'][stage.position],workflow_template:2}}));}
     const custom=await writeHook?.(this,db);if(custom!==undefined)return custom;
     return{data:clone(saved),error:null};
    }return{data:null,error:Error('UNEXPECTED_RPC')};
   }
   if(this.operation){
    writes.push(this);const custom=await writeHook?.(this,db);if(custom!==undefined)return custom;
    const table=db[this.table]||[];
    if(this.operation==='insert'){const saved={...clone(this.value),id:this.value.id||'50000000-0000-4000-8000-'+String(++sequence).padStart(12,'0'),created_at:STAMP,updated_at:STAMP};table.push(saved);return{data:clone(saved),error:null};}
    const old=this.operation==='upsert'?table.find(e=>e.entry_id===this.value.entry_id&&e.user_id===this.value.user_id):table.find(e=>this.filters.every(([k,v])=>e[k]===v));
    if(!old&&this.operation==='upsert'){const saved=clone(this.value);table.push(saved);return{data:saved,error:null};}
    if(!old)return{data:null,error:null};
    Object.assign(old,clone(this.value),{updated_at:'2026-12-01T12:00:'+String(++stampCounter).padStart(2,'0')+'.000Z'});return{data:clone(old),error:null};
   }
   const custom=await readHook?.(this,db);if(custom!==undefined)return custom;
   let all=(db[this.table]||[]).filter(e=>this.filters.every(([k,v])=>e[k]===v));
   if(!staff&&this.table==='portal_entries')all=all.filter(e=>e.visibility==='client');
   all=[...all].sort((a,b)=>{for(const[k,asc]of this.orders)if(a[k]!==b[k])return(a[k]<b[k]?-1:1)*(asc?1:-1);return 0;});
   const count=all.length,[start,end]=this.bounds||[0,count-1];all=all.slice(start,Math.min(end+1,start+cap));
   return{data:this.shape?clone(all[0]||null):clone(all),count,error:null};
  }).then(resolve,reject);}
 }
 const fake={from:table=>new Query(table),rpc:(name,params)=>new Query(null,{name,params}),auth:{getUser:async()=>({data:{user:signedIn?user:null},error:null}),mfa:{getAuthenticatorAssuranceLevel:async()=>({data:{currentLevel:'aal2'},error:null})},onAuthStateChange:fn=>(authChanged=fn,{data:{subscription:{unsubscribe(){}}}}),signOut:async()=>({error:null}),stopAutoRefresh:async()=>{}},functions:{invoke:async(name,{body})=>{
  if(name!=='portal-drive'||body.action!=='download')return{data:null,error:Error('UNEXPECTED_INVOKE')};downloads.push(body.entry_id);activeDownloads++;maxDownloads=Math.max(maxDownloads,activeDownloads);
  try{return{data:downloadHook?await downloadHook(body.entry_id):new Blob([Uint8Array.from([255,216,255])],{type:'application/octet-stream'}),error:null};}finally{activeDownloads--;}
 }}};
 const classList=()=>({values:new Set(),add(...v){v.forEach(x=>this.values.add(x));},remove(...v){v.forEach(x=>this.values.delete(x));},contains(v){return this.values.has(v);}});
 function makeInline(id){const status={textContent:'',hidden:false},img={hidden:true};Object.defineProperty(img,'src',{set(v){this.value=v;queueMicrotask(()=>this.onload?.());}});return{dataset:{upInline:id},isConnected:true,querySelector:s=>s==='img'?img:status,img,status,getBoundingClientRect:()=>({top:0,bottom:100,left:0,right:100})};}
 const mount={_html:'',get innerHTML(){return this._html;},set innerHTML(value){this._html=value;for(const item of inline)item.isConnected=false;inline=inlineEnabled?Array.from(value.matchAll(/data-up-inline="([^"]+)"/g),m=>makeInline(m[1])):[];},querySelectorAll:()=>inline};
 let context;
 function element(tag){
  if(tag==='script'){const handlers={};const script={tagName:tag,setAttribute(){},addEventListener:(n,f)=>handlers[n]=f,remove(){},get src(){return this._src;},set src(v){this._src=v;},handlers};return script;}
  if(tag==='a')return{dataset:{},click(){exported.push({href:this.href,download:this.download});}};
  const handlers={},frame={srcdoc:''},status={textContent:''},save={disabled:true},exportButton={disabled:true},target={children:[],replaceChildren(){this.children=[];},append(item){this.children.push(item);}};
  const d={tagName:tag,classList:classList(),dataset:{},isConnected:false,children:[],setAttribute(){},append(item){this.children.push(item);},appendChild(item){this.append(item);},replaceChildren(){this.children=[];},addEventListener:(n,f)=>handlers[n]=f,showModal(){},close(){this.remove();handlers.close?.();},remove(){this.isConnected=false;delete nodes[this.id];},querySelector(s){if(s==='[data-up-presentation-frame]')return frame;if(s==='[data-up-presentation-status]'||s==='[data-up-dialog-status]')return status;if(s==='[data-up-preview-body]')return target;if(s.includes('data-up-form'))return this.form;return save;},querySelectorAll:()=>[save,exportButton],get frame(){return frame;},get status(){return status;},get target(){return target;},get innerHTML(){return this._html||'';},set innerHTML(v){this._html=v;this.form=parsedForm(v);if(this.form)this.form.closest=()=>this;}};
  return d;
 }
 function append(node){node.isConnected=true;if(node.id)nodes[node.id]=node;if(node.tagName==='script'){scripts.push(node);vm.runInContext(fs.readFileSync(path.join(ROOT,'portal-presentations.js'),'utf8'),context,{filename:'portal-presentations.js'});queueMicrotask(()=>{node.onload?.();node.handlers.load?.();});}}
 const document={baseURI:'https://example.test/',body:{classList:classList(),append},head:{append,appendChild:append},getElementById:id=>id==='umber-portal'?mount:nodes[id]||null,querySelector:s=>{const modal=nodes['up-dialog'];if(s==='#up-dialog form')return modal?.form||null;const name=s.match(/\[name=["']?([\w_-]+)/)?.[1];if(name)return modal?.form?.elements[name]||null;return null;},querySelectorAll:s=>s==='[data-up-inline]'?inline:[],addEventListener:(n,fn)=>events[n]=fn,createElement:element};
 const fakeURL=class extends URL{static createObjectURL(blob){const url='blob:synthetic-'+created.length;created.push({url,blob});return url;}static revokeObjectURL(url){revoked.push(url);}};
 context=vm.createContext({window:{innerHeight:800,innerWidth:1280,crypto:require('node:crypto').webcrypto,UMBER_BASE:'',UMBER_PORTAL_CONFIG:{enabled:true,supabaseUrl:'https://fictional.supabase.co',publishableKey:'sb_publishable_synthetic_test_only'},matchMedia:()=>({matches:false})},document,umberRoutePath:p=>p,location:{pathname:staff?'/es/admin/':'/es/portal/',origin:'https://example.test',hash:''},URL:fakeURL,URLSearchParams,Blob,Date,Intl,Uint8Array,TextEncoder,TextDecoder,btoa,atob,CompressionStream,DecompressionStream,structuredClone,AbortController,queueMicrotask,setTimeout,clearTimeout,crypto:require('node:crypto').webcrypto,fake,FormData:class{constructor(form){this.values=form.values||{};}*[Symbol.iterator](){yield*Object.entries(this.values);}}});
 vm.runInContext(fs.readFileSync(path.join(ROOT,'portal-service.js'),'utf8').replace('let clientPromise;','let clientPromise=Promise.resolve(fake);'),context,{filename:'portal-service.js'});
 if(!lazy)vm.runInContext(fs.readFileSync(path.join(ROOT,'portal-presentations.js'),'utf8'),context,{filename:'portal-presentations.js'});
 vm.runInContext(fs.readFileSync(path.join(ROOT,'portal.js'),'utf8'),context,{filename:'portal.js'});
 async function click(selector,dataset={}){const b={dataset,disabled:false,matches:s=>s.split(',').includes(selector),closest:()=>nodes['up-dialog']};await events.click({target:{closest:()=>b}});await settle();return b;}
 async function change(id,value,checked,dataset={}){await events.change({target:{id,value,checked,dataset}});await settle();}
 async function submit(form,values){if(typeof form==='string'){const valuesObject=values||{},elements=Object.fromEntries(Object.entries(valuesObject).map(([k,v])=>[k,{value:v}]));form={dataset:{upForm:form},values:valuesObject,elements,closest:()=>nodes['up-dialog'],querySelector:()=>({disabled:false})};}
  let result;result=events.submit({target:{closest:()=>form},preventDefault(){}});if(result&&typeof result.then==='function')await result;await settle();return form;}
 const P=context.window.UMBERPortal;
 return{P,db,nodes,queries,writes,rpcCalls,downloads,created,revoked,scripts,controllers,exported,context,html:()=>mount.innerHTML,get inline(){return inline;},get activeDownloads(){return activeDownloads;},get maxDownloads(){return maxDownloads;},click,change,submit,async mount(){await P.mount(staff?'/admin':'/portal');await settle();},async logout(){signedIn=false;authChanged('SIGNED_OUT');await settle();},modalForm(){return nodes['up-dialog']?.form;}};
}

test('complete real service pagination reaches a last-page document and its comment',async()=>{
 const rows=Array.from({length:511},(_,i)=>row(i+1,{title:i===510?'LAST_VISIBLE_DOCUMENT':'Document '+i}));
 const h=fixture({staff:false,rows,cap:37});h.db.portal_comments.push({id:'60000000-0000-4000-8000-000000000001',project_id:PROJECT,entry_id:rows.at(-1).id,user_id:CLIENT,body:'Last-page comment',created_at:STAMP});
 await h.mount();await h.click('[data-up-tab]',{upTab:'documents'});assert.match(h.html(),/LAST_VISIBLE_DOCUMENT/);assert.equal(h.queries.filter(q=>q.table==='portal_entries'&&q.bounds).length,14);
});
test('missing server capabilities do not enable partial creation or document decisions',async()=>{
 const source=row(1),staff=fixture({rows:[source],rpcMissing:true});await staff.mount();await staff.click('[data-up-new-project]');assert.ok(!staff.modalForm()||staff.modalForm().dataset.upForm!=='project');assert.equal(staff.rpcCalls.filter(q=>q.rpc.name==='portal_create_project').length,0);
 const client=fixture({staff:false,rows:[source],rpcMissing:true});await client.mount();await client.click('[data-up-tab]',{upTab:'documents'});assert.doesNotMatch(client.html(),/Aprobar esta versión|Pedir cambios/);
});
test('viewer membership has no decision actions or impossible review tasks',async()=>{
 const h=fixture({staff:false,role:'viewer',rows:[row(1),row(2,{kind:'selection',title:'Furniture awaiting review',data:{quantity:1,currency:'USD',unit_price:100}})]});await h.mount();assert.doesNotMatch(h.html(),/data-up-open-entry=/);await h.click('[data-up-tab]',{upTab:'documents'});assert.doesNotMatch(h.html(),/Aprobar esta versión|data-up-decision=/);assert.equal(h.writes.length,0);
});
test('private v10 does not hide the v9 still published for a client review',async()=>{
 const root=row(1,{title:'Old v8',data:{version:'v8',category:'plan'}}),published=row(2,{title:'Published v9',data:{version:9,review_family_id:root.id,version_of:root.id,category:'plan'}}),draft=row(3,{title:'Private v10',visibility:'team',status:'pending',data:{version:10,review_family_id:root.id,version_of:published.id,category:'plan'}});
 const h=fixture({rows:[root,published,draft]});await h.mount();await h.click('[data-up-client-preview]');assert.match(h.html(),new RegExp('data-up-open-entry="'+published.id+'"'));assert.doesNotMatch(h.html(),/Private v10/);await h.click('[data-up-tab]',{upTab:'documents'});assert.match(h.html(),/Published v9/);assert.doesNotMatch(h.html(),/Private v10/);
});
test('new version uses max numeric version, preserves workflow identity and drops old attachments',async()=>{
 const root=row(1,{title:'Plan v8',data:{version:'v8',category:'plan',workflow_slot:'plans_2d',workflow_phase:'concept',workflow_template:2,stage_id:'70000000-0000-4000-8000-000000000001',room:'Sala',drive_file_id:'old-private-file-id',file_name:'old.pdf',drive_url:'https://drive.google.com/file/d/old-private-file-id/view',review_published_once:true}}),last=row(2,{title:'Plan v9',data:{...root.data,version:9,review_family_id:root.id,version_of:root.id}});
 const stage=row(100,{id:'70000000-0000-4000-8000-000000000001',kind:'stage',visibility:'team',status:'pending',title:'Concept stage',data:{workflow_phase:'concept',workflow_template:2}}),h=fixture({rows:[root,last,stage]});await h.mount();await h.click('[data-up-new-version]',{upNewVersion:last.id});const form=h.modalForm();assert.ok(form,'new version editor opens');form.elements.title.value='Plan revision10';await h.submit(form);
 const saved=h.db.portal_entries.find(e=>e.title==='Plan revision10');assert.ok(saved);assert.equal(saved.visibility,'team');assert.equal(saved.status,'pending');assert.equal(saved.data.version,10);assert.equal(saved.data.review_family_id,root.id);assert.equal(saved.data.version_of,last.id);
 for(const key of ['workflow_slot','workflow_phase','workflow_template','stage_id','room'])assert.equal(saved.data[key],last.data[key]);for(const key of ['drive_file_id','file_name','review_published_once'])assert.equal(saved.data[key],undefined);assert.ok(!saved.data.drive_url);
});
test('independent legacy photos sharing a workflow slot remain separate current records',async()=>{
 const photos=[row(1,{title:'Photo north',data:{room:'Sala',workflow_slot:'site_photos',category:'photo'}}),row(2,{title:'Photo south',data:{room:'Sala',workflow_slot:'site_photos',category:'photo'}})];
 const h=fixture({rows:photos});await h.mount();await h.click('[data-up-tab]',{upTab:'documents'});assert.match(h.html(),/Photo north/);assert.match(h.html(),/Photo south/);
});
test('editing a private historical record preserves unknown category and status',async()=>{
 const original=row(1,{visibility:'team',status:'in_progress',data:{category:'legacy_design_phase',kept_field:'KEEP_THIS',room:'Sala'}}),h=fixture({rows:[original]});await h.mount();await h.click('[data-up-edit]',{upEdit:original.id});const form=h.modalForm();assert.ok(form);assert.equal(form.elements.category.value,'legacy_design_phase');assert.equal(form.elements.status.value,'in_progress');form.elements.title.value='Renamed draft';await h.submit(form);assert.equal(h.db.portal_entries[0].title,'Renamed draft');assert.equal(h.db.portal_entries[0].status,'in_progress');assert.equal(h.db.portal_entries[0].data.category,'legacy_design_phase');assert.equal(h.db.portal_entries[0].data.kept_field,'KEEP_THIS');
});
test('publication requires confirmation and a stale record produces a real CAS conflict',async()=>{
 const draft=row(1,{visibility:'team',status:'pending',data:{category:'plan',drive_url:'https://drive.google.com/file/d/synthetic-drive-document/view'}}),h=fixture({rows:[draft]});await h.mount();await h.click('[data-up-publish]',{upPublish:draft.id});assert.equal(h.writes.length,0);const form=h.modalForm();assert.ok(form);assert.equal(form.dataset.upForm,'publication');assert.equal(form.elements.expected_updated_at.value,STAMP);h.db.portal_entries[0].updated_at='2026-12-01T12:01:00.000Z';await h.submit(form);assert.equal(h.db.portal_entries[0].visibility,'team');assert.equal(h.writes.length,1);assert.deepEqual(clone(h.writes[0].filters),[['id',draft.id],['updated_at',STAMP]]);assert.match(h.nodes['up-dialog'].status.textContent,/cambi|actualiz|otra|changed|reload/i);
});
test('new project retry keeps one request and creates five private stages via the actual service',async()=>{
 let attempts=0;const h=fixture({writeHook:q=>q.rpc?.name==='portal_create_project'&&++attempts===1?{data:null,error:Error('UNCERTAIN_REQUEST')}:undefined});await h.mount();await h.click('[data-up-new-project]');const form=h.modalForm();assert.ok(form);form.elements.name.value='New synthetic project';form.elements.location.value='Synthetic';await h.submit(form);const first=h.rpcCalls.find(q=>q.rpc.name==='portal_create_project');assert.ok(first);assert.equal(h.db.portal_projects.filter(p=>p.name==='New synthetic project').length,1);assert.equal(h.db.portal_entries.filter(e=>e.project_id===first.rpc.params.p_project_id).length,5);await h.submit(form);const all=h.rpcCalls.filter(q=>q.rpc.name==='portal_create_project');assert.equal(all.length,2);assert.deepEqual(clone(all[0].rpc.params),clone(all[1].rpc.params));assert.equal(h.db.portal_entries.filter(e=>e.project_id===first.rpc.params.p_project_id).length,5);assert.ok(h.db.portal_entries.filter(e=>e.project_id===first.rpc.params.p_project_id).every(e=>e.visibility==='team'&&e.status==='pending'&&e.data.workflow_template===2));assert.equal(h.writes.length,0);
});
test('real lazy generator privately saves, confirms publication by CAS and opens only for the client',async()=>{
 const source=row(1,{kind:'render',title:'Rendering sentinel',description:'Design only',data:{room:'Sala',drive_file_id:'synthetic-private-file-id',file_name:'render.jpg',bank_account:'NEVER_INCLUDE_INTERNAL_BANK_FIELD'}}),h=fixture({rows:[source]});await h.mount();assert.equal(h.scripts.length,0);await h.click('[data-up-tab]',{upTab:'presentations'});await until(()=>h.html().includes('data-up-form="presentation-build"'),'lazy builder');assert.equal(h.scripts.length,1);assert.match(h.scripts[0].src,/portal-presentations\.js\?v=/);
 const builder=parsedForm(h.html());builder.elements.presentation_title.value='Synthetic HTML presentation';await h.submit(builder);await until(()=>h.nodes['up-dialog']?.frame.srcdoc.includes('Synthetic HTML presentation')&&/presentación/i.test(h.nodes['up-dialog']?.status.textContent||''),'generated preview');assert.equal(h.writes.length,0);assert.doesNotMatch(h.nodes['up-dialog'].frame.srcdoc,/NEVER_INCLUDE_INTERNAL_BANK_FIELD/);await h.click('[data-up-presentation-save]');await until(()=>h.db.portal_entries.some(e=>e.data?.category==='presentation'),'saved private presentation');const saved=h.db.portal_entries.find(e=>e.data?.category==='presentation');assert.equal(saved.visibility,'team');assert.equal(saved.status,'pending');
 const before=fixture({staff:false,rows:h.db.portal_entries});await before.mount();await before.click('[data-up-tab]',{upTab:'documents'});assert.doesNotMatch(before.html(),/Synthetic HTML presentation/);
 await h.click('[data-up-presentation-publish]',{upPresentationPublish:saved.id});const button=h.nodes['up-dialog'].innerHTML.match(/<button\b([^>]*data-up-presentation-confirm[^>]*)>/);assert.ok(button);const data=attrs(button[1]),dataset={};for(const[k,v]of Object.entries(data))if(k.startsWith('data-'))dataset[k.slice(5).replace(/-([a-z])/g,(_,c)=>c.toUpperCase())]=decode(v);
 await h.click('[data-up-presentation-confirm]',dataset);await until(()=>saved.visibility==='client','presentation publication');const update=h.writes.find(q=>q.operation==='update');assert.ok(update.filters.some(([k,v])=>k==='updated_at'&&v===STAMP));
 const client=fixture({staff:false,rows:h.db.portal_entries});await client.mount();await client.click('[data-up-tab]',{upTab:'documents'});await client.click('[data-up-presentation-open]',{upPresentationOpen:saved.id});await until(()=>client.nodes['up-dialog']?.frame.srcdoc.includes('Rendering sentinel'),'client presentation');assert.doesNotMatch(client.nodes['up-dialog'].innerHTML,/data-up-presentation-save|data-up-presentation-export/);await client.click('[data-up-presentation-export]');assert.equal(client.exported.length,0);assert.equal(client.writes.length,0);await client.logout();assert.equal(client.nodes['up-dialog'],undefined);
});
test('project switch aborts and discards a late response of another project',async()=>{
 let release;const gate=new Promise(r=>release=r),h=fixture({rows:[row(1,{title:'STALE_PROJECT_SENTINEL'})],readHook:q=>q.table==='portal_entries'&&q.filters.some(([k,v])=>k==='project_id'&&v===PROJECT)?gate:undefined});const mounting=h.P.mount('/admin');await until(()=>h.queries.some(q=>q.table==='portal_entries'),'first project request');const request=h.queries.find(q=>q.table==='portal_entries');await h.change('up-project',OTHER);assert.equal(request.signal?.aborted,true);release({data:[row(1,{title:'STALE_PROJECT_SENTINEL'})],count:1,error:null});await mounting;await settle();assert.doesNotMatch(h.html(),/STALE_PROJECT_SENTINEL/);assert.match(h.html(),new RegExp('<option value="'+OTHER+'" selected'));
});
test('auth sign-out aborts in-flight private reads and clears stale data',async()=>{
 let release;const gate=new Promise(r=>release=r),h=fixture({readHook:q=>q.table==='portal_entries'?gate:undefined});const pending=h.P.mount('/admin');await until(()=>h.queries.some(q=>q.table==='portal_entries'),'private query');const request=h.queries.find(q=>q.table==='portal_entries');await h.logout();assert.equal(request.signal?.aborted,true);release({data:[row(1,{title:'SIGNED_OUT_SENTINEL'})],count:1,error:null});await pending;assert.doesNotMatch(h.html(),/SIGNED_OUT_SENTINEL/);assert.match(h.html(),/name="password"/);
});
test('private image downloading stays at four concurrent requests',async()=>{
 const pending=new Map(),rows=Array.from({length:12},(_,i)=>row(i+1,{kind:'render',data:{drive_file_id:'synthetic-private-image-'+i,file_name:'render.jpg'}})),h=fixture({rows,downloadHook:id=>new Promise(r=>pending.set(id,r))});await h.mount();await h.click('[data-up-tab]',{upTab:'documents'});await until(()=>h.downloads.length>=4,'first four private downloads');assert.equal(h.activeDownloads,4);assert.equal(h.maxDownloads,4);
 let cycles=0;while(h.downloads.length<12||h.activeDownloads){for(const[id,resolve]of pending){pending.delete(id);resolve(new Blob([Uint8Array.from([255,216,255])],{type:'application/octet-stream'}));}await settle();if(++cycles>30)assert.fail('download queue did not drain');}
 assert.equal(h.downloads.length,12);assert.equal(h.maxDownloads,4);await until(()=>h.created.length===12,'image resources');await h.logout();assert.equal(h.revoked.length,12);
});
test('private cache has a byte budget and releases URLs on sign-out',async()=>{
 const rows=Array.from({length:3},(_,i)=>row(i+1,{kind:'render',data:{drive_file_id:'synthetic-large-image-'+i,file_name:'large.jpg'}})),h=fixture({rows,downloadHook:async()=>new Blob([Uint8Array.from([255,216,255]),new Uint8Array(18*1024*1024)],{type:'application/octet-stream'})});await h.mount();await h.click('[data-up-tab]',{upTab:'documents'});await until(()=>h.downloads.length===3&&h.activeDownloads===0,'all large downloads');await settle();const live=h.created.filter(e=>!h.revoked.includes(e.url));assert.ok(live.reduce((n,e)=>n+e.blob.size,0)<=32*1024*1024);await h.logout();assert.ok(h.created.every(e=>h.revoked.includes(e.url)));
});

test('private preview count is capped at 240 resources with an explicit limit state',async()=>{
 const rows=Array.from({length:241},(_,i)=>row(i+1,{kind:'render',data:{drive_file_id:'synthetic-count-image-'+i,file_name:'small.jpg'}})),h=fixture({rows});
 await h.mount();await h.click('[data-up-tab]',{upTab:'documents'});await until(()=>h.downloads.length===240&&h.activeDownloads===0,'bounded preview count');await until(()=>h.created.length===240,'bounded image resources');assert.equal(h.maxDownloads<=4,true);assert.equal(h.created.filter(e=>!h.revoked.includes(e.url)).length,240);assert.ok(h.inline.some(item=>/límite|limit/i.test(item.status.textContent)));await h.logout();assert.equal(h.revoked.length,240);
});
test('late image responses never create resources after the project changes',async()=>{
 const pending=new Map(),rows=Array.from({length:8},(_,i)=>row(i+1,{kind:'render',title:'OLD_MEDIA_PROJECT',data:{drive_file_id:'synthetic-old-image-'+i,file_name:'old.jpg'}})),h=fixture({rows,downloadHook:id=>new Promise(r=>pending.set(id,r))});
 await h.mount();await h.click('[data-up-tab]',{upTab:'documents'});await until(()=>h.downloads.length===4,'old project private downloads');await h.change('up-project',OTHER);for(const resolve of pending.values())resolve(new Blob([Uint8Array.from([255,216,255])],{type:'application/octet-stream'}));await until(()=>h.activeDownloads===0,'stale file responses');await settle();assert.equal(h.created.length,0);assert.equal(h.downloads.length,4,'queued stale entries must not begin');assert.doesNotMatch(h.html(),/OLD_MEDIA_PROJECT/);
});

test('editing a private explicit-family draft preserves its numeric JSON version',async()=>{
 const root=row(1,{title:'Family root',visibility:'team',status:'pending',data:{category:'plan',version:1}}),draft=row(2,{title:'Private version2',visibility:'team',status:'pending',data:{category:'plan',review_family_id:root.id,version_of:root.id,version:2}});
 const h=fixture({rows:[root,draft],writeHook:q=>q.operation==='update'&&(typeof q.value.data?.version!=='number'||q.value.data.version!==2)?{data:null,error:Error('REVIEW_VERSION_IMMUTABLE')}:undefined});
 await h.mount();await h.click('[data-up-edit]',{upEdit:draft.id});const form=h.modalForm();assert.ok(form);form.elements.title.value='Renamed private version2';await h.submit(form);
 const saved=h.db.portal_entries.find(e=>e.id===draft.id);assert.equal(saved.title,'Renamed private version2');assert.equal(saved.data.version,2);assert.equal(typeof saved.data.version,'number');assert.equal(saved.data.review_family_id,root.id);assert.equal(saved.data.version_of,root.id);
});
test('editing a private legacy family root keeps its absent version absent',async()=>{
 const root=row(1,{title:'Legacy unnumbered root',visibility:'team',status:'pending',data:{category:'plan'}}),child=row(2,{title:'Explicit child2',visibility:'team',status:'pending',data:{category:'plan',review_family_id:root.id,version_of:root.id,version:2}});
 const h=fixture({rows:[root,child],writeHook:q=>q.operation==='update'&&Object.prototype.hasOwnProperty.call(q.value.data||{},'version')?{data:null,error:Error('REVIEW_VERSION_IMMUTABLE')}:undefined});
 await h.mount();await h.click('[data-up-edit]',{upEdit:root.id});const form=h.modalForm();assert.ok(form);form.elements.title.value='Renamed unnumbered root';await h.submit(form);
 const saved=h.db.portal_entries.find(e=>e.id===root.id);assert.equal(saved.title,'Renamed unnumbered root');assert.equal(Object.prototype.hasOwnProperty.call(saved.data,'version'),false);assert.equal(h.db.portal_entries.find(e=>e.id===child.id).data.version,2);
});

'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const source=fs.readFileSync(path.join(__dirname,'../portal-clients.js'),'utf8');
const C1='10000000-0000-4000-8000-000000000001',C2='10000000-0000-4000-8000-000000000002';
const A='20000000-0000-4000-8000-000000000001',B='20000000-0000-4000-8000-000000000002',D='20000000-0000-4000-8000-000000000003',NEW='20000000-0000-4000-8000-000000000004';
const G1='40000000-0000-4000-8000-000000000001',G2='40000000-0000-4000-8000-000000000002',G3='40000000-0000-4000-8000-000000000003';
const NOW='2026-12-07T06:00:00.000Z',clone=x=>JSON.parse(JSON.stringify(x));
const tick=()=>new Promise(resolve=>setImmediate(resolve));
async function settle(){for(let i=0;i<10;i++)await tick();}
function deferred(){let resolve,reject;const promise=new Promise((yes,no)=>{resolve=yes;reject=no;});return {promise,resolve,reject};}
const client=(id,name,version=5)=>({id,name,group:'Legacy classification only',archived:false,version,created_at:NOW,updated_at:NOW});
const contact=(id,client_id,name,extra={})=>({id,client_id,name,relationship:'Family',email:'shared@example.invalid',phone:'',is_primary:false,archived:false,created_at:NOW,updated_at:NOW,...extra});
const group=(id,name,extra={})=>({id,name,archived:false,version:1,client_count:0,created_at:NOW,updated_at:NOW,...extra});
const forbidden=()=>Object.assign(Error('CLIENTS_FORBIDDEN'),{code:'CLIENTS_FORBIDDEN',status:403});
function harness({view='list',role='admin',mode='live',route,empty=false}={}){
 const db=new Map(empty?[]:[[C1,{client:client(C1,'Family One'),contacts:[contact(A,C1,'Primary A',{is_primary:true}),contact(B,C1,'Assistant B')],projects:[],capabilities:{manage:true}}],[C2,{client:client(C2,'Family Two',9),contacts:[contact(D,C2,'Primary C',{is_primary:true})],projects:[],capabilities:{manage:true}}]]);
 const groups=new Map([[G1,group(G1,'Empty independent group')],[G2,group(G2,'Commercial',{client_count:1})]]);
 const calls=[],changed=[],listeners=new Map(),mount={},region={};let html='',ctx,epoch=0,actor='staff-a',live=true,seq=0;
 const defaults=body=>{
  switch(body.action){
   case 'clients_list':return {clients:[...db.values()].map(d=>({...d.client,contact_count:d.contacts.length,project_count:d.projects.length,primary_contact:d.contacts.find(c=>c.is_primary&&!c.archived)||null})),next_cursor:null,capabilities:{manage:true}};
   case 'clients_contacts_list':return {contacts:[...db.values()].flatMap(d=>d.contacts.map(c=>({...c,client:clone(d.client)}))),next_cursor:null,capabilities:{manage:true}};
   case 'clients_groups_list':return {groups:[...groups.values()],next_cursor:null,capabilities:{manage:true}};
   case 'clients_get':assert.ok(db.has(body.client_id),'client must exist');return db.get(body.client_id);
   case 'clients_contact_save':{const d=db.get(body.client_id);assert.ok(d,'a contact must belong to an existing client');assert.equal(body.expected_version,d.client.version);const c=contact(NEW,d.client.id,body.data.name,body.data);if(c.is_primary)for(const old of d.contacts)old.is_primary=false;d.contacts.push(c);d.client.version++;return d;}
   case 'clients_group_save':{assert.equal(body.group_id,undefined);assert.equal(body.expected_version,0);const row=group(G3,body.data.name);groups.set(G3,row);return {group:row,capabilities:{manage:true}};}
   default:throw Error('UNEXPECTED_ACTION:'+body.action);
  }
 };
 const sandbox={window:{},URL,AbortController,Date,Intl,crypto:{randomUUID:()=> 'd0000000-0000-4000-8000-'+String(++seq).padStart(12,'0')},document:{addEventListener(type,fn){if(!listeners.has(type))listeners.set(type,[]);listeners.get(type).push(fn);}},FormData:class{constructor(form){this.values=form.values;}entries(){return Object.entries(this.values);}}};
 vm.runInNewContext(source,sandbox,{filename:'portal-clients.js'});
 const engine=sandbox.window.UMBERClientsWorkspace;
 function context(){const capturedEpoch=epoch,capturedActor=actor;return {user:{id:actor},role,mode,clientView:view,projects:[],lang:'en',valid:()=>live&&epoch===capturedEpoch&&actor===capturedActor,redraw(){html=engine.render(ctx);engine.activate(ctx);},async clientsRequest(body,options){calls.push({body:clone(body),signal:options.signal,actor:capturedActor});const result=route?await route(body,options,db,groups):undefined;return clone(result===undefined?defaults(body):result);},clientsChanged(value){changed.push(clone(value));}};}
 ctx=context();
 function node(dataset={},extra={}){return {dataset,disabled:false,...extra,closest(selector){return selector==='button'?this:selector==='[data-umber-clients]'?region:selector==='#umber-portal'?mount:null;}};}
 async function dispatch(type,target){for(const fn of listeners.get(type)||[])await fn({target,preventDefault(){},stopImmediatePropagation(){}});await settle();}
 const formKey=()=>html.match(/data-uc-form="save" data-uc-key="([^"]+)"/)?.[1]||'';
 const form=(kind,values,key=formKey())=>node({ucForm:kind,ucKey:key},{values});
 return {engine,db,groups,calls,changed,get ctx(){return ctx;},html:()=>html,formKey,async ready(){ctx.redraw();await settle();},click(action,extra={}){return dispatch('click',node({ucAction:action,...extra}));},submit(kind,values,key){return dispatch('submit',form(kind,values,key));},async input(name,value){const f=form('save',{}),field={name,value,type:typeof value==='boolean'?'checkbox':'text',checked:value===true,dataset:{},closest(selector){return selector==='[data-uc-form="save"]'?f:selector==='[data-umber-clients]'?region:null;}};await dispatch('change',field);},async tab(value){view=value;ctx=context();ctx.redraw();await settle();},async navigate(value){view=value;ctx=context();engine.openDirectory(ctx);ctx.redraw();await settle();},async owner(value){actor=value;epoch++;ctx=context();ctx.redraw();await settle();},async nextEpoch(){epoch++;ctx=context();ctx.redraw();await settle();},setRoute(value){route=value;},dispose(){live=false;engine.dispose();}};
}

test('each directory starts at its own endpoint and exposes only its matching ADD action',async()=>{
 for(const [view,api,own,other] of [['list','clients_list','client-new',['contact-global-new','group-new']],['contacts','clients_contacts_list','contact-global-new',['client-new','group-new']],['groups','clients_groups_list','group-new',['client-new','contact-global-new']]]){
  const h=harness({view});await h.ready();assert.equal(h.calls.length,1);assert.equal(h.calls[0].body.action,api);assert.ok(h.html().includes('data-uc-action="'+own+'"'));for(const action of other)assert.ok(!h.html().includes('data-uc-action="'+action+'"'));h.dispose();
 }
});
test('contacts are escaped descriptive records, including assistants, even with an identical email',async()=>{
 const h=harness({view:'contacts',route:(body,_options,db)=>{if(body.action==='clients_contacts_list'){db.get(C1).contacts[1].name='<img src=x onerror=alert(1)> Assistant';db.get(C1).contacts[1].relationship='<b>Admin</b>';return {contacts:[...db.values()].flatMap(d=>d.contacts.map(c=>({...c,client:{...d.client,name:d.client.id===C1?'<script>client</script>':d.client.name}}))),next_cursor:null,capabilities:{manage:true}};}}});
 await h.ready();assert.match(h.html(),/&lt;img src=x onerror=alert\(1\)&gt; Assistant/);assert.match(h.html(),/&lt;b&gt;Admin&lt;\/b&gt;/);assert.match(h.html(),/&lt;script&gt;client&lt;\/script&gt;/);assert.doesNotMatch(h.html(),/<script>|<img /);assert.equal((h.html().match(/shared@example.invalid/g)||[]).length,3);assert.match(h.html(),/Primary A/);assert.match(h.html(),/Primary C/);h.dispose();
});
test('new contacts require a paginated existing-client choice and capture that exact aggregate version',async()=>{
 const h=harness({view:'contacts',route:(body,_options,db)=>{if(body.action==='clients_list'){const d=db.get(body.cursor?C2:C1);return {clients:[{...d.client,contact_count:d.contacts.length,project_count:0,primary_contact:d.contacts[0]}],next_cursor:body.cursor?null:{name:'  raw client cursor  ',id:C1},capabilities:{manage:true}};}}});
 await h.ready();await h.click('contact-global-new');assert.match(h.html(),/<select name="client_id" required/);assert.doesNotMatch(h.html(),/value="10000000-0000-4000-8000-000000000002"/);
 await h.click('contact-clients-more');const page=h.calls.filter(c=>c.body.action==='clients_list')[1].body;assert.deepEqual(page.cursor,{name:'  raw client cursor  ',id:C1});await h.input('client_id',C2);await h.submit('save',{client_id:C2,name:'New assistant',confirmed:'on',expected_version:0});const writes=h.calls.filter(c=>c.body.confirmed);assert.equal(writes.length,1);assert.equal(writes[0].body.client_id,C2);assert.equal(writes[0].body.expected_version,9);h.dispose();
});
test('client-picker searches reset page results and never accept a stale or forged parent selection',async()=>{
 const h=harness({view:'contacts',route:(body,_options,db)=>{if(body.action==='clients_list'&&body.query){const d=db.get(C2);return {clients:[{...d.client,contact_count:1,project_count:0,primary_contact:d.contacts[0]}],next_cursor:null,capabilities:{manage:true}};}}});
 await h.ready();await h.click('contact-global-new');await h.input('client_id',C1);await h.submit('contact-client-search',{query:'  Family Two  '});assert.equal(h.calls.filter(c=>c.body.action==='clients_list').at(-1).body.query,'Family Two');await h.submit('save',{client_id:C1,name:'Stale parent',confirmed:'on'});assert.equal(h.calls.filter(c=>c.body.confirmed).length,0);await h.submit('save',{client_id:C2,name:'Valid parent',confirmed:'on'});assert.equal(h.calls.find(c=>c.body.confirmed).body.client_id,C2);h.dispose();
});
test('global contact CAS refresh preserves the draft, only reads, then requires an explicit versioned save',async()=>{
 let attempt=0;const h=harness({view:'contacts',route:(body,_options,db)=>{if(body.action==='clients_contact_save'&&++attempt===1){db.get(C1).client.version=6;throw Object.assign(Error('CLIENTS_VERSION_CONFLICT'),{code:'CLIENTS_VERSION_CONFLICT',status:409});}}});
 await h.ready();await h.click('contact-global-new');await h.input('client_id',C1);await h.input('name','Preserved assistant');await h.submit('save',{client_id:C1,name:'Preserved assistant',confirmed:'on'});assert.match(h.html(),/record changed/);assert.match(h.html(),/value="Preserved assistant"/);await h.submit('save',{client_id:C1,name:'Preserved assistant',confirmed:'on'});assert.equal(h.calls.filter(c=>c.body.confirmed).length,1);await h.click('conflict-refresh');assert.equal(h.calls.filter(c=>c.body.confirmed).length,1);assert.equal(h.calls.at(-1).body.action,'clients_get');assert.equal(h.calls.at(-1).body.client_id,C1);assert.match(h.html(),/value="Preserved assistant"/);assert.match(h.html(),/Review the refreshed (client|record)/);await h.submit('save',{client_id:C1,name:'Preserved assistant',confirmed:'on'});const writes=h.calls.filter(c=>c.body.confirmed);assert.equal(writes.length,2);assert.equal(writes[1].body.expected_version,6);assert.notEqual(writes[0].body.request_id,writes[1].body.request_id);h.dispose();
});
test('a client chooses active catalog groups by exact name while retaining its current legacy classification',async()=>{
 const h=harness({route:(body)=>{if(body.action==='clients_groups_list')return {groups:[group(G1,'Exact Case'),group(G2,'Archived catalog',{archived:true})],next_cursor:null,capabilities:{manage:true}};}});
 await h.ready();h.engine.openClient(h.ctx,C1);h.ctx.redraw();await settle();await h.click('client-edit');assert.match(h.html(),/<select name="group"/);assert.match(h.html(),/<option value="Exact Case"/);assert.doesNotMatch(h.html(),/<option value="Archived catalog"/);assert.match(h.html(),/<option value="Legacy classification only" selected/);
 await h.submit('save',{name:'Family One',group:'exact case',confirmed:'on'});assert.equal(h.calls.filter(c=>c.body.confirmed).length,0);await h.submit('save',{name:'Family One',group:'Invented group',confirmed:'on'});assert.equal(h.calls.filter(c=>c.body.confirmed).length,0);h.dispose();
});
test('group choices support explicit pagination and preserve raw cursor whitespace',async()=>{
 const h=harness({route:body=>{if(body.action==='clients_groups_list')return {groups:[group(body.cursor?G2:G1,body.cursor?'Second group':'  Raw first group  ')],next_cursor:body.cursor?null:{name:'  Raw first group  ',id:G1},capabilities:{manage:true}};}});
 await h.ready();await h.click('client-new');assert.match(h.html(),/<option value="  Raw first group  "/);await h.click('client-groups-more');const calls=h.calls.filter(c=>c.body.action==='clients_groups_list');assert.equal(calls.length,2);assert.deepEqual(calls[1].body.cursor,{name:'  Raw first group  ',id:G1});assert.match(h.html(),/<option value="Second group"/);h.dispose();
});
test('catalog reads reject cursor loops and duplicate records without displaying them as complete results',async()=>{
 for(const kind of ['contacts','groups']){const h=harness({view:kind,route:(body,_options,db)=>{if(body.action!==(kind==='groups'?'clients_groups_list':'clients_contacts_list'))return;const row=kind==='groups'?group(G1,'Loop group'):{...db.get(C1).contacts[0],client:db.get(C1).client};return {[kind]:[row],next_cursor:{name:row.name,id:row.id},capabilities:{manage:true}};}});
  await h.ready();await h.click(kind+'-more');assert.match(h.html(),/Unable to load clients/);assert.equal(h.calls.length,2);assert.match(h.html(),/More results are available/);assert.equal((h.html().match(kind==='groups'?/<tr><td>Loop group<\/td>/g:/<tr><td>Primary A(?:<small>|<\/td>)/g)||[]).length,1);h.dispose();
 }
});
test('empty groups have their own exact-name mutation and known duplicates remain editable',async()=>{
 let count=0;const h=harness({view:'groups',empty:true,route:body=>{if(body.action==='clients_group_save'&&++count===1)throw Object.assign(Error('GROUP_NAME_EXISTS'),{code:'GROUP_NAME_EXISTS',status:409});}});
 await h.ready();await h.click('group-new');await h.input('name','Mixed CASE');await h.submit('save',{name:'Mixed CASE',confirmed:'on',client_id:C1,group_id:G1});assert.match(h.html(),/exact name already exists/);assert.doesNotMatch(h.html(),/will not repeat automatically/);await h.submit('save',{name:'mixed case',confirmed:'on'});const writes=h.calls.filter(c=>c.body.confirmed);assert.equal(writes.length,2);assert.equal(writes[0].body.data.name,'Mixed CASE');assert.equal(writes[1].body.data.name,'mixed case');assert.notEqual(writes[0].body.request_id,writes[1].body.request_id);for(const {body} of writes)assert.deepEqual(Object.keys(body).sort(),['action','confirmed','data','expected_version','request_id']);assert.equal(h.db.size,0);h.dispose();
});
test('Unicode group bounds use code points and invalid catalog records fail closed',async()=>{
 const label='😀'.repeat(120),h=harness({view:'groups',route:body=>body.action==='clients_groups_list'?{groups:[group(G1,label)],next_cursor:null,capabilities:{manage:true}}:undefined});await h.ready();assert.ok(h.html().includes(label));await h.click('group-new');await h.submit('save',{name:label+'😀',confirmed:'on'});assert.equal(h.calls.filter(c=>c.body.confirmed).length,0);await h.submit('save',{name:label,confirmed:'on'});assert.equal(h.calls.find(c=>c.body.confirmed).body.data.name,label);h.dispose();
 for(const bad of [group(G1,'Private malformed',{client_count:-1}),group(G1,'Private malformed',{version:1.5})]){const x=harness({view:'groups',route:body=>body.action==='clients_groups_list'?{groups:[bad],next_cursor:null,capabilities:{manage:true}}:undefined});await x.ready();assert.match(x.html(),/Unable to load clients/);assert.doesNotMatch(x.html(),/Private malformed/);x.dispose();}
});
test('contact-parent mismatches fail closed and permission loss while loading choices clears all private state',async()=>{
 const h=harness({view:'contacts',route:body=>body.action==='clients_contacts_list'?{contacts:[{...contact(A,C1,'Private mismatched contact'),client:client(C2,'Private wrong client')}],next_cursor:null,capabilities:{manage:true}}:undefined});await h.ready();assert.match(h.html(),/Unable to load clients/);assert.doesNotMatch(h.html(),/Private mismatched|Private wrong/);h.dispose();
 const x=harness({view:'contacts',route:body=>{if(body.action==='clients_list')throw forbidden();}});await x.ready();assert.match(x.html(),/Assistant B/);await x.click('contact-global-new');assert.match(x.html(),/cannot manage clients/);assert.doesNotMatch(x.html(),/Assistant B|Family One|select name="client_id"/);const n=x.calls.length;await x.click('contact-global-new');assert.equal(x.calls.length,n);x.dispose();
});
test('changing owners during a client-picker read aborts and discards its late private choices',async()=>{
 const pending=deferred();let n=0;const h=harness({view:'contacts',route:body=>body.action==='clients_list'&&++n===1?pending.promise:undefined});await h.ready();await h.click('contact-global-new');const choice=h.calls.find(c=>c.body.action==='clients_list');await h.owner('replacement-owner');assert.equal(choice.signal.aborted,true);pending.resolve({clients:[{...client(C1,'Old owner secret choice'),contact_count:0,project_count:0,primary_contact:null}],next_cursor:null,capabilities:{manage:true}});await settle();assert.doesNotMatch(h.html(),/Old owner secret choice|select name="client_id"/);assert.equal(h.calls.filter(c=>c.body.confirmed).length,0);h.dispose();
});

test('a confirmed global contact invalidates Client List even when returning with the top tab',async()=>{
 const h=harness();await h.ready();assert.equal(h.calls.filter(c=>c.body.action==='clients_list').length,1);await h.tab('contacts');await h.click('contact-global-new');await h.submit('save',{client_id:C1,name:'Third family contact',confirmed:'on'});const n=h.calls.filter(c=>c.body.action==='clients_list').length;await h.tab('list');assert.equal(h.calls.filter(c=>c.body.action==='clients_list').length,n+1);assert.equal(h.db.get(C1).contacts.length,3);assert.match(h.html(),/<td>3<\/td>/);assert.equal(h.calls.filter(c=>c.body.confirmed).length,1);h.dispose();
});
test('explicit uncertain reconciliation invalidates all directory caches without replaying a committed contact',async()=>{
 let writes=0;const h=harness({route:(body,_options,db)=>{if(body.action==='clients_contact_save'&&++writes===1){const d=db.get(body.client_id);d.client.version++;d.contacts.push(contact(NEW,C1,'Actually committed'));throw Object.assign(Error('CLIENTS_OPERATION_UNCERTAIN'),{code:'CLIENTS_OPERATION_UNCERTAIN',status:409});}}});
 await h.ready();await h.tab('groups');await h.tab('contacts');await h.click('contact-global-new');await h.submit('save',{client_id:C1,name:'Actually committed',confirmed:'on'});assert.match(h.html(),/will not repeat automatically/);await h.click('acknowledge');assert.match(h.html(),/Actually committed/);const c=h.calls.filter(c=>c.body.action==='clients_list').length,g=h.calls.filter(c=>c.body.action==='clients_groups_list').length;await h.tab('list');assert.equal(h.calls.filter(c=>c.body.action==='clients_list').length,c+1);assert.match(h.html(),/<td>3<\/td>/);await h.tab('groups');assert.equal(h.calls.filter(c=>c.body.action==='clients_groups_list').length,g+1);assert.equal(h.calls.filter(c=>c.body.confirmed).length,1);h.dispose();
});

test('legacy raw group choices validate their exact catalog value before applying the existing trimmed write policy',async()=>{
 const rawName='  Raw legacy group  ',h=harness({route:(body,_options,db)=>{if(body.action==='clients_groups_list')return {groups:[group(G1,rawName)],next_cursor:null,capabilities:{manage:true}};if(body.action==='clients_save'){const result=clone(db.get(C1));result.client.name=body.data.name;result.client.group=body.data.group;result.client.version++;return result;}}});
 await h.ready();await h.click('client-new');assert.ok(h.html().includes('<option value="'+rawName+'"'));await h.submit('save',{name:'Canonical write policy',group:rawName,confirmed:'on'});const writes=h.calls.filter(c=>c.body.confirmed);assert.equal(writes.length,1);assert.equal(writes[0].body.data.group,'Raw legacy group');assert.equal(writes[0].body.action,'clients_save');h.dispose();
});

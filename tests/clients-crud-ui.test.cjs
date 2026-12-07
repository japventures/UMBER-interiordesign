'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const source=fs.readFileSync(path.join(__dirname,'../portal-clients.js'),'utf8');
const C1='10000000-0000-4000-8000-000000000001',C2='10000000-0000-4000-8000-000000000002';
const A='20000000-0000-4000-8000-000000000001',B='20000000-0000-4000-8000-000000000002',D='20000000-0000-4000-8000-000000000003';
const G1='40000000-0000-4000-8000-000000000001',G2='40000000-0000-4000-8000-000000000002';
const P1='50000000-0000-4000-8000-000000000001',P2='50000000-0000-4000-8000-000000000002';
const NOW='2026-12-07T06:00:00.000Z',clone=x=>JSON.parse(JSON.stringify(x));
const tick=()=>new Promise(resolve=>setImmediate(resolve));
async function settle(){for(let i=0;i<10;i++)await tick();}
function deferred(){let resolve,reject;const promise=new Promise((yes,no)=>{resolve=yes;reject=no;});return {promise,resolve,reject};}
const client=(id,name,version=5)=>({id,name,group:'Commercial',archived:false,version,created_at:NOW,updated_at:NOW});
const contact=(id,client_id,name,extra={})=>({id,client_id,name,relationship:'Family',email:'shared@example.invalid',phone:'',is_primary:false,archived:false,created_at:NOW,updated_at:NOW,...extra});
const group=(id,name,extra={})=>({id,name,archived:false,version:1,client_count:0,created_at:NOW,updated_at:NOW,...extra});
const forbidden=()=>Object.assign(Error('CLIENTS_FORBIDDEN'),{code:'CLIENTS_FORBIDDEN',status:403});
const conflict=()=>Object.assign(Error('CLIENTS_VERSION_CONFLICT'),{code:'CLIENTS_VERSION_CONFLICT',status:409});
function harness({view='list',role='admin',mode='live',route}={}){
 const projects=new Map([[P1,{id:P1,name:'Project one',location:'Houston',status:'active'}],[P2,{id:P2,name:'Project two',location:'Houston',status:'active'}]]);
 const db=new Map([[C1,{client:client(C1,'Family One'),contacts:[contact(A,C1,'Primary A',{is_primary:true}),contact(B,C1,'Assistant B')],projects:[projects.get(P1),projects.get(P2)],capabilities:{manage:true}}],[C2,{client:client(C2,'Family Two',9),contacts:[contact(D,C2,'Primary C',{is_primary:true})],projects:[],capabilities:{manage:true}}]]);
 const groups=new Map([[G1,group(G1,'Empty independent group')],[G2,group(G2,'Commercial',{version:3,client_count:2})]]);
 const calls=[],changed=[],listeners=new Map(),mount={},region={};let html='',ctx,epoch=0,actor='staff-a',live=true,seq=0;
 const groupResult=gid=>{const g=groups.get(gid);assert.ok(g,'group must exist');return {...g,client_count:[...db.values()].filter(d=>d.client.group===g.name).length};};
 const defaults=body=>{
  switch(body.action){
   case 'clients_list':return {clients:[...db.values()].map(d=>({...d.client,contact_count:d.contacts.length,project_count:d.projects.length,primary_contact:d.contacts.find(c=>c.is_primary&&!c.archived)||null})),next_cursor:null,capabilities:{manage:true}};
   case 'clients_contacts_list':return {contacts:[...db.values()].flatMap(d=>d.contacts.map(c=>({...c,client:{id:d.client.id,name:d.client.name,group:d.client.group,archived:d.client.archived,version:d.client.version}}))),next_cursor:null,capabilities:{manage:true}};
   case 'clients_groups_list':return {groups:[...groups.keys()].map(groupResult),next_cursor:null,capabilities:{manage:true}};
   case 'clients_group_get':return {group:groupResult(body.group_id),capabilities:{manage:true}};
   case 'clients_get':assert.ok(db.has(body.client_id),'client must exist');return db.get(body.client_id);
   case 'clients_save':{const d=db.get(body.client_id);assert.ok(d);if(body.expected_version!==d.client.version)throw conflict();Object.assign(d.client,body.data);d.client.version++;return d;}
   case 'clients_contact_save':{const d=db.get(body.client_id);assert.ok(d);if(body.expected_version!==d.client.version)throw conflict();const c=d.contacts.find(c=>c.id===body.contact_id);assert.ok(c,'edit must target a real contact');if(body.data.is_primary)for(const row of d.contacts)row.is_primary=false;Object.assign(c,body.data);d.client.version++;return d;}
   case 'clients_group_update':{const g=groups.get(body.group_id);assert.ok(g);if(body.expected_version!==g.version)throw conflict();const old=g.name;Object.assign(g,body.data);g.version++;for(const d of db.values())if(d.client.group===old){d.client.group=g.name;d.client.version++;}return {group:groupResult(body.group_id),capabilities:{manage:true}};}
   case 'clients_delete':{const d=db.get(body.client_id);assert.ok(d);if(body.expected_version!==d.client.version)throw conflict();const counts={contacts:d.contacts.length,project_links:d.projects.length};db.delete(body.client_id);return {deleted:true,entity:'client',id:body.client_id,counts,capabilities:{manage:true}};}
   case 'clients_contact_delete':{const d=db.get(body.client_id);assert.ok(d);if(body.expected_version!==d.client.version)throw conflict();assert.ok(d.contacts.some(c=>c.id===body.contact_id));d.contacts=d.contacts.filter(c=>c.id!==body.contact_id);d.client.version++;return {deleted:true,entity:'contact',id:body.contact_id,client_id:body.client_id,client_version:d.client.version,counts:{contacts:1,project_links:0},capabilities:{manage:true}};}
   case 'clients_group_delete':{const g=groups.get(body.group_id);assert.ok(g);if(body.expected_version!==g.version)throw conflict();let clients_updated=0;for(const d of db.values())if(d.client.group===g.name){d.client.group='';d.client.version++;clients_updated++;}groups.delete(body.group_id);return {deleted:true,entity:'group',id:body.group_id,counts:{clients_updated},capabilities:{manage:true}};}
   default:throw Error('UNEXPECTED_ACTION:'+body.action);
  }
 };
 const sandbox={window:{},URL,AbortController,Date,Intl,crypto:{randomUUID:()=> 'd0000000-0000-4000-8000-'+String(++seq).padStart(12,'0')},document:{addEventListener(type,fn){if(!listeners.has(type))listeners.set(type,[]);listeners.get(type).push(fn);}},FormData:class{constructor(form){this.values=form.values;}entries(){return Object.entries(this.values);}}};
 vm.runInNewContext(source,sandbox,{filename:'portal-clients.js'});const engine=sandbox.window.UMBERClientsWorkspace;
 function context(){const capturedEpoch=epoch,capturedActor=actor;return {user:{id:actor},role,mode,clientView:view,projects:[...projects.values()],lang:'en',valid:()=>live&&epoch===capturedEpoch&&actor===capturedActor,redraw(){html=engine.render(ctx);engine.activate(ctx);},async clientsRequest(body,options){calls.push({body:clone(body),signal:options.signal,actor:capturedActor});const result=route?await route(body,options,db,groups,capturedActor):undefined;return clone(result===undefined?defaults(body):result);},clientsChanged(value){changed.push(clone(value));}};}
 ctx=context();
 function node(dataset={},extra={}){return {dataset,disabled:false,...extra,closest(selector){return selector==='button'?this:selector==='[data-umber-clients]'?region:selector==='#umber-portal'?mount:null;}};}
 async function dispatch(type,target){for(const fn of listeners.get(type)||[])await fn({target,preventDefault(){},stopImmediatePropagation(){}});await settle();}
 const formKey=()=>html.match(/data-uc-form="save" data-uc-key="([^"]+)"/)?.[1]||'';
 const form=(kind,values,key=formKey())=>node({ucForm:kind,ucKey:key},{values});
 return {engine,db,groups,projects,calls,changed,get ctx(){return ctx;},html:()=>html,formKey,defaults,async ready(){ctx.redraw();await settle();},click(action,extra={}){return dispatch('click',node({ucAction:action,...extra}));},submit(kind,values,key){return dispatch('submit',form(kind,values,key));},async input(name,value){const f=form('save',{}),field={name,value,type:typeof value==='boolean'?'checkbox':'text',checked:value===true,dataset:{},closest(selector){return selector==='[data-uc-form="save"]'?f:selector==='[data-umber-clients]'?region:null;}};await dispatch('change',field);},async tab(value){view=value;ctx=context();ctx.redraw();await settle();},async owner(value){actor=value;epoch++;ctx=context();ctx.redraw();await settle();},async nextEpoch(){epoch++;ctx=context();ctx.redraw();await settle();},setRoute(value){route=value;},dispose(){live=false;engine.dispose();}};
}
const writes=h=>h.calls.filter(c=>c.body.confirmed===true);
const tableRows=h=>h.html().match(/<tbody>([\s\S]*?)<\/tbody>/)?.[1]||'';
test('all three directory tables expose captured row edit and delete actions to authorized staff only',async()=>{
 for(const [view,kind]of [['list','client'],['contacts','contact'],['groups','group']]){const h=harness({view});await h.ready();assert.ok(h.html().includes('data-uc-action="'+kind+'-row-edit"'));assert.ok(h.html().includes('data-uc-action="'+kind+'-row-delete"'));h.dispose();}
 for(const role of ['viewer','client']){const h=harness({role});await h.ready();assert.equal(h.calls.length,0);assert.doesNotMatch(h.html(),/Family One|row-delete|row-edit/);h.dispose();}
});
test('client row edit saves its captured UUID and version then remains in Client List',async()=>{
 const h=harness();await h.ready();await h.click('client-row-edit',{ucId:C1});await h.input('name','Updated family');await h.submit('save',{name:'Updated family',group:'Commercial',confirmed:'on',client_id:C2,expected_version:9});
 const write=writes(h)[0].body;assert.equal(write.action,'clients_save');assert.equal(write.client_id,C1);assert.equal(write.expected_version,5);assert.equal(h.db.get(C1).client.name,'Updated family');assert.equal(h.db.get(C2).client.name,'Family Two');assert.match(h.html(),/data-uc-action="client-new"/);assert.doesNotMatch(h.html(),/data-uc-form="save"/);h.dispose();
});
test('contact row edit keeps its parent/contact identity and never merges identical email addresses',async()=>{
 const h=harness({view:'contacts'});await h.ready();await h.click('contact-row-edit',{ucId:B});await h.submit('save',{name:'Assistant edited',relationship:'Administration',email:'shared@example.invalid',phone:'123',confirmed:'on',client_id:C2,contact_id:D});
 const write=writes(h)[0].body;assert.equal(write.action,'clients_contact_save');assert.equal(write.client_id,C1);assert.equal(write.contact_id,B);assert.equal(write.expected_version,5);assert.equal(h.db.get(C1).contacts.find(c=>c.id===B).name,'Assistant edited');assert.equal(h.db.get(C2).contacts[0].name,'Primary C');assert.equal(h.db.get(C1).contacts.length,2);assert.match(h.html(),/data-uc-action="contact-global-new"/);h.dispose();
});
test('used group editing uses its stable group UUID and version without creating a replacement group',async()=>{
 const h=harness({view:'groups'});await h.ready();await h.click('group-row-edit',{ucId:G2});await h.submit('save',{name:'Renamed commercial',confirmed:'on',group_id:G1,archived:'on'});
 const write=writes(h)[0].body;assert.equal(write.action,'clients_group_update');assert.equal(write.group_id,G2);assert.equal(write.expected_version,3);assert.deepEqual(write.data,{name:'Renamed commercial',archived:false});assert.equal(h.groups.size,2);assert.equal(h.db.get(C1).client.group,'Renamed commercial');assert.equal(h.db.get(C2).client.group,'Renamed commercial');assert.deepEqual([...h.projects.keys()],[P1,P2]);assert.match(h.html(),/data-uc-action="group-new"/);h.dispose();
});
test('client delete requires confirmation, deletes dependent CRM records, and preserves the real projects',async()=>{
 const h=harness();await h.ready();await h.click('client-row-delete',{ucId:C1});assert.match(h.html(),/project/i);assert.match(h.html(),/contact/i);await h.submit('save',{});assert.equal(writes(h).length,0);await h.submit('save',{confirmed:'on',client_id:C2});
 const write=writes(h)[0].body;assert.equal(write.action,'clients_delete');assert.equal(write.client_id,C1);assert.equal(write.expected_version,5);assert.equal(h.db.has(C1),false);assert.equal(h.db.has(C2),true);assert.deepEqual([...h.projects.keys()],[P1,P2]);assert.doesNotMatch(tableRows(h),/Family One/);assert.match(tableRows(h),/Family Two/);assert.ok(h.changed.length>=1);h.dispose();
});
test('deleting one primary contact preserves the other contacts, parent and projects without choosing a new primary',async()=>{
 const h=harness({view:'contacts'});await h.ready();await h.click('contact-row-delete',{ucId:A});await h.submit('save',{confirmed:'on',contact_id:D,client_id:C2});
 const write=writes(h)[0].body;assert.equal(write.action,'clients_contact_delete');assert.equal(write.client_id,C1);assert.equal(write.contact_id,A);assert.equal(write.expected_version,5);assert.equal(h.db.get(C1).contacts.length,1);assert.equal(h.db.get(C1).contacts[0].id,B);assert.equal(h.db.get(C1).contacts[0].is_primary,false);assert.equal(h.db.get(C1).client.version,6);assert.equal(h.db.get(C2).contacts.length,1);assert.deepEqual([...h.projects.keys()],[P1,P2]);assert.doesNotMatch(tableRows(h),/Primary A/);h.dispose();
});
test('deleting a group clears its classification while preserving all client and project identities',async()=>{
 const h=harness({view:'groups'});await h.ready();await h.click('group-row-delete',{ucId:G2});assert.match(h.html(),/client/i);await h.submit('save',{confirmed:'on',group_id:G1});
 const write=writes(h)[0].body;assert.equal(write.action,'clients_group_delete');assert.equal(write.group_id,G2);assert.equal(write.expected_version,3);assert.equal(h.groups.has(G2),false);assert.equal(h.db.size,2);assert.ok([...h.db.values()].every(d=>d.client.group===''));assert.deepEqual([...h.projects.keys()],[P1,P2]);assert.doesNotMatch(tableRows(h),/Commercial/);h.dispose();
});
test('a pending delete accepts one request and changing tabs cannot retarget it or revive its old confirmation',async()=>{
 const pending=deferred();const h=harness({view:'contacts',route:body=>body.action==='clients_contact_delete'?pending.promise:undefined});await h.ready();await h.click('contact-row-delete',{ucId:B});const oldKey=h.formKey(),write=h.submit('save',{confirmed:'on'},oldKey);await tick();await h.submit('save',{confirmed:'on'},oldKey);await h.tab('groups');pending.resolve(h.defaults({action:'clients_contact_delete',client_id:C1,contact_id:B,expected_version:5}));await write;assert.equal(writes(h).length,1);assert.equal(writes(h)[0].body.contact_id,B);assert.match(h.html(),/data-uc-action="group-new"/);await h.tab('contacts');assert.doesNotMatch(h.html(),/data-uc-form="save"/);await h.submit('save',{confirmed:'on'},oldKey);assert.equal(writes(h).length,1);h.dispose();
});
test('client edit CAS conflict retains its draft and only an explicit refresh permits a new confirmed save',async()=>{
 let first=true;const h=harness({route:(body,_options,db)=>{if(body.action==='clients_save'&&first){first=false;db.get(C1).client.version++;db.get(C1).client.archived=true;throw conflict();}}});await h.ready();await h.click('client-row-edit',{ucId:C1});await h.input('name','Draft retained');await h.submit('save',{name:'Draft retained',group:'Commercial',confirmed:'on'});assert.match(h.html(),/Draft retained/);await h.submit('save',{name:'Draft retained',group:'Commercial',confirmed:'on'});assert.equal(writes(h).length,1);await h.click('conflict-refresh');assert.equal(writes(h).length,1);assert.match(h.html(),/Draft retained/);await h.submit('save',{name:'Draft retained',group:'Commercial',confirmed:'on'});assert.equal(writes(h).length,2);assert.equal(writes(h)[1].body.expected_version,6);assert.equal(writes(h)[1].body.data.archived,true);assert.notEqual(writes(h)[1].body.request_id,writes(h)[0].body.request_id);h.dispose();
});
test('group CAS refresh reads by UUID after another operator renamed it and retains the users draft',async()=>{
 let first=true;const h=harness({view:'groups',route:(body,_options,_db,groups)=>{if(body.action==='clients_group_update'&&first){first=false;groups.get(G2).name='Server renamed';groups.get(G2).version++;groups.get(G2).archived=true;throw conflict();}}});await h.ready();await h.click('group-row-edit',{ucId:G2});await h.input('name','User group draft');await h.submit('save',{name:'User group draft',confirmed:'on'});assert.match(h.html(),/User group draft/);await h.click('conflict-refresh');assert.equal(writes(h).length,1);assert.ok(h.calls.some(c=>c.body.action==='clients_group_get'&&c.body.group_id===G2));assert.match(h.html(),/User group draft/);await h.submit('save',{name:'User group draft',confirmed:'on'});assert.equal(writes(h).length,2);assert.equal(writes(h)[1].body.expected_version,4);assert.equal(writes(h)[1].body.data.archived,true);assert.equal(writes(h)[1].body.group_id,G2);h.dispose();
});
test('invalid delete receipts and transport uncertainty block another mutation until an explicit read reconciliation',async()=>{
 for(const answer of [{deleted:true,entity:'group',id:C1,counts:{contacts:2,project_links:2},capabilities:{manage:true}},{deleted:true,entity:'client',id:C2,counts:{contacts:2,project_links:2},capabilities:{manage:true}},{deleted:true,entity:'client',id:C1,counts:{contacts:'2',project_links:2},capabilities:{manage:true}},Error('ACCESS_CHECK_TIMEOUT')]){
  const h=harness({route:body=>{if(body.action==='clients_delete'){if(answer instanceof Error)throw answer;return answer;}}});await h.ready();await h.click('client-row-delete',{ucId:C1});const key=h.formKey();await h.submit('save',{confirmed:'on'},key);assert.match(h.html(),/will not repeat automatically|review/i);await h.submit('save',{confirmed:'on'},key);assert.equal(writes(h).length,1);await h.click('acknowledge');assert.equal(writes(h).length,1);assert.doesNotMatch(h.html(),/data-uc-form="save"/);assert.ok(h.calls.filter(c=>c.body.action==='clients_list').length>=2);h.dispose();
 }
});
test('same-owner epoch changes abort a pending deletion and preserve review without replay',async()=>{
 const pending=deferred(),h=harness({route:body=>body.action==='clients_delete'?pending.promise:undefined});await h.ready();await h.click('client-row-delete',{ucId:C1});const write=h.submit('save',{confirmed:'on'});await tick();const call=writes(h)[0];await h.nextEpoch();assert.equal(call.signal.aborted,true);pending.resolve({deleted:true,entity:'client',id:C1,counts:{contacts:2,project_links:2},capabilities:{manage:true}});await write;assert.match(h.html(),/previous change needs review|will not repeat automatically/i);assert.equal(writes(h).length,1);h.dispose();
});
test('owner replacement discards a late private edit result and clears the old deletion form',async()=>{
 const pending=deferred(),h=harness({route:(body,_options,_db,_groups,actor)=>{if(actor==='staff-b'&&body.action==='clients_list')return {clients:[],next_cursor:null,capabilities:{manage:true}};if(body.action==='clients_save')return pending.promise;}});await h.ready();await h.click('client-row-edit',{ucId:C1});await h.input('name','Private old-owner draft');const write=h.submit('save',{name:'Private old-owner draft',group:'Commercial',confirmed:'on'});await tick();await h.owner('staff-b');pending.resolve({...clone(h.db.get(C1)),client:{...h.db.get(C1).client,version:6,name:'Private old-owner draft'}});await write;assert.doesNotMatch(h.html(),/Private old-owner draft|Family One|Family Two|data-uc-form="save"/);assert.equal(writes(h).length,1);h.dispose();
});
test('permission loss purges every directory and stale row actions cannot request another private read',async()=>{
 const h=harness({view:'groups',route:body=>{if(body.action==='clients_group_delete')throw forbidden();}});await h.ready();await h.click('group-row-delete',{ucId:G2});await h.submit('save',{confirmed:'on'});const n=h.calls.length;assert.doesNotMatch(h.html(),/Commercial|Empty independent group/);await h.click('client-row-edit',{ucId:C1});await h.click('contact-row-delete',{ucId:A});await h.tab('contacts');assert.equal(h.calls.length,n);assert.doesNotMatch(h.html(),/shared@example.invalid|Assistant B/);h.dispose();
});
test('a stale row form key and forged hidden entity values never change the captured edit target',async()=>{
 const h=harness();await h.ready();await h.click('client-row-edit',{ucId:C1});const oldKey=h.formKey();await h.click('client-row-edit',{ucId:C2});const currentKey=h.formKey();assert.notEqual(currentKey,oldKey);await h.submit('save',{name:'Wrong form',group:'Commercial',confirmed:'on',client_id:C1},oldKey);assert.equal(writes(h).length,0);await h.submit('save',{name:'Edited second',group:'Commercial',confirmed:'on',client_id:C1},currentKey);assert.equal(writes(h).length,1);assert.equal(writes(h)[0].body.client_id,C2);assert.equal(writes(h)[0].body.expected_version,9);assert.equal(h.db.get(C1).client.name,'Family One');h.dispose();
});

test('contact deletion receipts must identify the captured parent and advance its aggregate version',async()=>{
 for(const answer of [
  {deleted:true,entity:'contact',id:A,client_id:C2,client_version:6,counts:{contacts:1,project_links:0},capabilities:{manage:true}},
  {deleted:true,entity:'contact',id:A,client_id:C1,client_version:5,counts:{contacts:1,project_links:0},capabilities:{manage:true}},
  {deleted:true,entity:'contact',id:A,client_id:C1,counts:{contacts:1,project_links:0},capabilities:{manage:true}}
 ]){
  const h=harness({view:'contacts',route:body=>body.action==='clients_contact_delete'?answer:undefined});await h.ready();await h.click('contact-row-delete',{ucId:A});const key=h.formKey();await h.submit('save',{confirmed:'on'},key);assert.match(h.html(),/will not repeat automatically|review/i);await h.submit('save',{confirmed:'on'},key);assert.equal(writes(h).length,1);h.dispose();
 }
});

const renderedInput=(h,name)=>{const tag=h.html().match(new RegExp('<input[^>]*name="'+name+'"[^>]*>'))?.[0]||'';return tag.match(/value="([^"]*)"/)?.[1]||'';};
const renderedChecked=(h,name)=>{const tag=h.html().match(new RegExp('<input[^>]*name="'+name+'"[^>]*>'))?.[0]||'';return /\schecked(?:\s|>)/.test(tag);};
test('three-way CAS refresh adopts a renamed untouched group while retaining the user client-name draft',async()=>{
 let first=true;const h=harness({route:(body,_o,db,groups)=>{if(body.action==='clients_save'&&first){first=false;db.get(C1).client.group='Server classification';db.get(C1).client.version++;groups.get(G2).name='Server classification';groups.get(G2).version++;throw conflict();}}});
 await h.ready();await h.click('client-row-edit',{ucId:C1});await h.input('name','Client-name draft');await h.submit('save',{name:'Client-name draft',group:'Commercial',confirmed:'on'});await h.click('conflict-refresh');
 assert.equal(writes(h).length,1);assert.equal(renderedInput(h,'name'),'Client-name draft');assert.match(h.html(),/<option value="Server classification" selected>/);assert.doesNotMatch(h.html(),/<option value="" selected>/);
 await h.submit('save',{name:renderedInput(h,'name'),group:'Server classification',confirmed:'on'});assert.equal(writes(h).length,2);assert.equal(writes(h)[1].body.data.group,'Server classification');assert.equal(writes(h)[1].body.data.name,'Client-name draft');assert.equal(writes(h)[1].body.expected_version,6);h.dispose();
});
test('three-way contact CAS refresh adopts untouched server fields but preserves the phone draft',async()=>{
 let first=true;const h=harness({view:'contacts',route:(body,_o,db)=>{if(body.action==='clients_contact_save'&&first){first=false;const d=db.get(C1),c=d.contacts.find(c=>c.id===B);for(const row of d.contacts)row.is_primary=false;Object.assign(c,{name:'Server assistant',email:'server@example.invalid',relationship:'Accounts',is_primary:true});d.client.version++;throw conflict();}}});
 await h.ready();await h.click('contact-row-edit',{ucId:B});await h.input('phone','555-0202');await h.submit('save',{name:'Assistant B',relationship:'Family',email:'shared@example.invalid',phone:'555-0202',confirmed:'on'});await h.click('conflict-refresh');
 assert.equal(writes(h).length,1);assert.equal(renderedInput(h,'phone'),'555-0202');assert.equal(renderedInput(h,'name'),'Server assistant');assert.equal(renderedInput(h,'email'),'server@example.invalid');assert.equal(renderedInput(h,'relationship'),'Accounts');assert.equal(renderedChecked(h,'is_primary'),true);
 await h.submit('save',{name:renderedInput(h,'name'),relationship:renderedInput(h,'relationship'),email:renderedInput(h,'email'),phone:renderedInput(h,'phone'),is_primary:renderedChecked(h,'is_primary')?'on':undefined,confirmed:'on'});
 const write=writes(h)[1].body;assert.equal(write.data.phone,'555-0202');assert.equal(write.data.email,'server@example.invalid');assert.equal(write.data.relationship,'Accounts');assert.equal(write.data.name,'Server assistant');assert.equal(write.data.is_primary,true);assert.equal(write.expected_version,6);h.dispose();
});
test('three-way CAS keeps an explicitly chosen retired group selected and blocks it until an active choice is made',async()=>{
 let first=true;const h=harness({route:(body,_o,db,groups)=>{if(body.action==='clients_save'&&first){first=false;db.get(C1).client.group='Server classification';db.get(C1).client.version++;groups.get(G2).name='Server classification';groups.delete(G1);throw conflict();}}});
 await h.ready();await h.click('client-row-edit',{ucId:C1});await h.input('name','Explicit draft');await h.input('group','Empty independent group');await h.submit('save',{name:'Explicit draft',group:'Empty independent group',confirmed:'on'});await h.click('conflict-refresh');
 assert.equal(renderedInput(h,'name'),'Explicit draft');assert.match(h.html(),/<option value="Empty independent group" selected>Empty independent group · Unavailable<\/option>/);
 await h.submit('save',{name:'Explicit draft',group:'Empty independent group',confirmed:'on'});assert.equal(writes(h).length,1);await h.input('group','Server classification');await h.submit('save',{name:'Explicit draft',group:'Server classification',confirmed:'on'});assert.equal(writes(h).length,2);assert.equal(writes(h)[1].body.data.group,'Server classification');h.dispose();
});

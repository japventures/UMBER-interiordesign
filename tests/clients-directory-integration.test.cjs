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
 return {engine,db,groups,calls,changed,get ctx(){return ctx;},html:()=>html,formKey,async ready(){ctx.redraw();await settle();},click(action,extra={}){return dispatch('click',node({ucAction:action,...extra}));},submit(kind,values,key){return dispatch('submit',form(kind,values,key));},async input(name,value){const f=form('save',{}),field={name,value,type:typeof value==='boolean'?'checkbox':'text',checked:value===true,dataset:{},closest(selector){return selector==='[data-uc-form="save"]'?f:selector==='[data-umber-clients]'?region:null;}};await dispatch('change',field);},async navigate(value){view=value;ctx=context();engine.openDirectory(ctx);ctx.redraw();await settle();},async owner(value){actor=value;epoch++;ctx=context();ctx.redraw();await settle();},async nextEpoch(){epoch++;ctx=context();ctx.redraw();await settle();},setRoute(value){route=value;},dispose(){live=false;engine.dispose();}};
}
test('global contacts pages include non-primary contacts without merging clients that share an email',async()=>{
 const h=harness({view:'contacts',route:(body,_options,db)=>{if(body.action==='clients_contacts_list'){const d=db.get(body.cursor?C2:C1),c=d.contacts[body.cursor?0:1];return {contacts:[{...c,client:d.client}],next_cursor:body.cursor?null:{name:c.name,id:c.id},capabilities:{manage:true}};}}});
 await h.ready();assert.match(h.html(),/Assistant B/);assert.doesNotMatch(h.html(),/Primary A/);assert.equal(h.calls.length,1);assert.equal(h.calls[0].body.action,'clients_contacts_list');
 await h.click('contacts-more');assert.equal(h.calls.length,2);assert.deepEqual(h.calls[1].body.cursor,{name:'Assistant B',id:B});assert.match(h.html(),/Assistant B/);assert.match(h.html(),/Primary C/);assert.match(h.html(),/Family One/);assert.match(h.html(),/Family Two/);assert.equal(h.calls.filter(c=>c.body.action==='clients_get'||c.body.action==='clients_list').length,0);h.dispose();
});
test('a new global contact captures only a selected existing client and its server version',async()=>{
 const h=harness({view:'contacts'});await h.ready();await h.click('contact-global-new');
 await h.submit('save',{name:'Unselected',client_id:'10000000-0000-4000-8000-999999999999',expected_version:0,confirmed:'on'});assert.equal(h.calls.filter(c=>c.body.confirmed).length,0);
 await h.input('client_id',C2);await h.submit('save',{client_id:C2,name:'Admin assistant',relationship:'Administration',email:'ADMIN@example.invalid',phone:'+1 555 0100',is_primary:false,archived:true,expected_version:1000,contact_id:A,confirmed:'on'});
 const writes=h.calls.filter(c=>c.body.confirmed);assert.equal(writes.length,1);const b=writes[0].body;assert.equal(b.action,'clients_contact_save');assert.equal(b.client_id,C2);assert.equal(b.expected_version,9);assert.equal(b.contact_id,undefined);assert.equal(b.data.archived,false);assert.equal(b.data.email,'admin@example.invalid');assert.equal(b.confirmed,true);assert.match(b.request_id,/^d0000000-/);assert.ok(h.calls.every(c=>c.body.action.startsWith('clients_')));assert.equal(h.db.size,2);h.dispose();
});
test('a pending global contact write keeps the captured client across views and double submits',async()=>{
 const pending=deferred();const h=harness({view:'contacts',route:body=>body.action==='clients_contact_save'?pending.promise:undefined});await h.ready();await h.click('contact-global-new');await h.input('client_id',C1);const key=h.formKey(),submit=h.submit('save',{client_id:C1,name:'Captured assistant',confirmed:'on'},key);await tick();
 await h.navigate('groups');await h.submit('save',{client_id:C2,name:'Retargeted',expected_version:9,confirmed:'on'},key);await h.click('group-new');
 const sent=h.calls.filter(c=>c.body.confirmed);assert.equal(sent.length,1);assert.equal(sent[0].body.client_id,C1);assert.equal(sent[0].body.expected_version,5);
 const result=clone(h.db.get(C1));result.client.version++;result.contacts.push(contact(NEW,C1,'Captured assistant'));pending.resolve(result);await submit;assert.equal(h.calls.filter(c=>c.body.confirmed).length,1);assert.equal(h.changed.length,1);assert.equal(h.changed[0].client.id,C1);h.dispose();
});
test('leaving a global contact form invalidates its form key before another tab can save',async()=>{
 const h=harness({view:'contacts'});await h.ready();await h.click('contact-global-new');await h.input('client_id',C1);const stale=h.formKey();assert.ok(stale);await h.navigate('groups');await h.click('group-new');assert.notEqual(h.formKey(),stale);
 await h.submit('save',{name:'Forged group from old contact form',client_id:C2,confirmed:'on'},stale);assert.equal(h.calls.filter(c=>c.body.confirmed).length,0);await h.submit('save',{name:'Real group',confirmed:'on'});assert.equal(h.calls.filter(c=>c.body.confirmed).length,1);assert.equal(h.calls.find(c=>c.body.confirmed).body.action,'clients_group_save');h.dispose();
});
test('an empty persisted group can be created with no client, project, provider or Auth writes',async()=>{
 const h=harness({view:'groups',empty:true});await h.ready();assert.match(h.html(),/Empty independent group/);await h.click('group-new');await h.submit('save',{name:'Future clients',client_id:C1,group_id:G1,expected_version:99,confirmed:'on'});
 const b=h.calls.find(c=>c.body.confirmed).body;assert.deepEqual(Object.keys(b).sort(),['action','confirmed','data','expected_version','request_id']);assert.equal(b.action,'clients_group_save');assert.equal(b.expected_version,0);assert.deepEqual(b.data,{name:'Future clients',archived:false});assert.equal(h.db.size,0);assert.ok(h.calls.every(c=>['clients_groups_list','clients_group_save'].includes(c.body.action)));assert.match(h.html(),/Future clients/);h.dispose();
});
test('group pagination comes from the private group catalog and never from clients classifications',async()=>{
 const h=harness({view:'groups',route:(body,_options,_db,groups)=>{if(body.action==='clients_groups_list'){const g=groups.get(body.cursor?G2:G1);return {groups:[g],next_cursor:body.cursor?null:{name:g.name,id:g.id},capabilities:{manage:true}};}}});
 await h.ready();assert.match(h.html(),/Empty independent group/);assert.doesNotMatch(h.html(),/Legacy classification only|Family One/);await h.click('groups-more');assert.deepEqual(h.calls[1].body.cursor,{name:'Empty independent group',id:G1});assert.match(h.html(),/Commercial/);assert.ok(h.calls.every(c=>c.body.action==='clients_groups_list'));h.dispose();
});
test('a late contacts page cannot replace the active group catalog after a tab change',async()=>{
 const page=deferred();const h=harness({view:'contacts',route:body=>body.action==='clients_contacts_list'?page.promise:undefined});await h.ready();const request=h.calls[0];await h.navigate('groups');assert.match(h.html(),/Empty independent group/);page.resolve({contacts:[{...contact(B,C1,'Late private assistant'),client:client(C1,'Late private household')}],next_cursor:null,capabilities:{manage:true}});await settle();assert.doesNotMatch(h.html(),/Late private/);assert.match(h.html(),/Empty independent group/);assert.equal(h.calls.filter(c=>c.body.action==='clients_contacts_list').length,1);assert.equal(request.body.action,'clients_contacts_list');h.dispose();
});
test('viewers and external sessions never request any of the three private catalogs',async()=>{
 for(const options of [{role:'viewer'},{role:'client'},{mode:'demo'}])for(const view of ['list','contacts','groups']){const h=harness({...options,view});await h.ready();await h.click('contact-global-new');await h.click('group-new');assert.equal(h.calls.length,0);assert.doesNotMatch(h.html(),/Family One|Assistant B|Empty independent group/);h.dispose();}
});
test('a group-catalog permission denial purges previously loaded private contacts across tabs',async()=>{
 const h=harness({view:'contacts'});await h.ready();assert.match(h.html(),/Assistant B/);h.setRoute(body=>{if(body.action==='clients_groups_list')throw forbidden();});await h.navigate('groups');assert.match(h.html(),/cannot manage clients/);assert.doesNotMatch(h.html(),/Assistant B|Family One|Empty independent group/);const n=h.calls.length;await h.navigate('contacts');await h.click('contacts-more');assert.equal(h.calls.length,n);assert.doesNotMatch(h.html(),/Assistant B|Family One/);h.dispose();
});
test('same-owner session changes abort a contact write and preserve manual review without replay',async()=>{
 const pending=deferred();const h=harness({view:'contacts',route:body=>body.action==='clients_contact_save'?pending.promise:undefined});await h.ready();await h.click('contact-global-new');await h.input('client_id',C1);const submit=h.submit('save',{client_id:C1,name:'Private pending draft',confirmed:'on'});await tick();const sent=h.calls.find(c=>c.body.confirmed);await h.nextEpoch();assert.equal(sent.signal.aborted,true);assert.match(h.html(),/previous change needs review/);assert.doesNotMatch(h.html(),/Private pending draft/);const result=clone(h.db.get(C1));result.client.version++;pending.resolve(result);await submit;await h.click('contact-global-new');await h.submit('save',{client_id:C2,name:'Another write',confirmed:'on'});assert.equal(h.calls.filter(c=>c.body.confirmed).length,1);assert.equal(h.changed.length,0);h.dispose();
});
test('an owner replacement discards a late group mutation response and its private result',async()=>{
 const pending=deferred();const h=harness({view:'groups',route:body=>body.action==='clients_group_save'?pending.promise:undefined});await h.ready();await h.click('group-new');const submit=h.submit('save',{name:'Owner A private group',confirmed:'on'});await tick();const sent=h.calls.find(c=>c.body.confirmed);await h.owner('staff-b');assert.equal(sent.signal.aborted,true);pending.resolve({group:group(G3,'Owner A private group'),capabilities:{manage:true}});await submit;assert.doesNotMatch(h.html(),/Owner A private group/);assert.equal(h.changed.length,0);assert.equal(h.calls.filter(c=>c.body.confirmed).length,1);h.dispose();
});
test('unknown group write outcomes require explicit reconciliation and never create a substitute client',async()=>{
 for(const outcome of [()=>{throw Error('CONNECTION_LOST');},()=>({group:group(G3,'Malformed version result',{version:0}),capabilities:{manage:true}})]){
  const h=harness({view:'groups',route:body=>body.action==='clients_group_save'?outcome():undefined});await h.ready();await h.click('group-new');const key=h.formKey();await h.submit('save',{name:'Review this group',confirmed:'on'},key);assert.match(h.html(),/will not repeat automatically/);await h.submit('save',{name:'Review this group',confirmed:'on'},key);await h.click('contact-global-new');assert.equal(h.calls.filter(c=>c.body.confirmed).length,1);assert.ok(h.calls.every(c=>['clients_groups_list','clients_group_save'].includes(c.body.action)));assert.equal(h.db.size,2);await h.click('acknowledge');assert.equal(h.calls.filter(c=>c.body.confirmed).length,1);assert.equal(h.calls.at(-1).body.action,'clients_groups_list');assert.doesNotMatch(h.html(),/will not repeat automatically|data-uc-form="save"/);h.dispose();
 }
});

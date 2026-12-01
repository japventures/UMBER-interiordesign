const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const read=p=>fs.readFileSync(path.join(__dirname,'..',p),'utf8');
const pid='33333333-3333-4333-8333-333333333333',other='44444444-4444-4444-8444-444444444444',eid='22222222-2222-4222-8222-222222222222',qa='e2e00000-0000-4000-8000-000000000001';
const status=(code='READY')=>({enabled:code!=='UPLOAD_DISABLED',project_allowed:code!=='PROJECT_NOT_ENABLED',drive_ready:!['DRIVE_NOT_CONNECTED','PROJECT_NOT_ENABLED'].includes(code),root_ready:!['DRIVE_NOT_CONNECTED','DRIVE_ROOT_UNAVAILABLE','PROJECT_NOT_ENABLED'].includes(code),ready:code==='READY',code,max_bytes:25*1024*1024,accepted_types:['application/pdf','image/png','image/jpeg','image/webp','model/gltf-binary','application/zip']});
const tick=()=>new Promise(r=>setImmediate(r));
async function settle(){for(let i=0;i<4;i++)await tick();}
function serviceFixture(config={},invoke=async()=>({data:status(),error:null})){
 const c=vm.createContext({window:{UMBER_PORTAL_CONFIG:{enabled:true,supabaseUrl:'https://synthetic-ref.supabase.co',publishableKey:'sb_publishable_synthetic_test_only',...config},__client:{functions:{invoke}}},location:{hash:''},URL,URLSearchParams,FormData,Blob,File,atob});
 const source=read('portal-service.js').replace('let clientPromise;','let clientPromise=Promise.resolve(window.__client);');vm.runInContext(source,c);return c.window.UMBERPortalService;
}
test('production uses a separate explicit project gate and cannot activate the isolated QA project',()=>{
 for(const config of [{projectUploadEnabled:true},{projectUploadProjectIds:[pid]},{projectUploadEnabled:false,projectUploadProjectIds:[pid]}])assert.equal(serviceFixture(config).guidedUploadEnabled(pid),false);
 const api=serviceFixture({projectUploadEnabled:true,projectUploadProjectIds:[pid,qa]});assert.equal(api.guidedUploadEnabled(pid),true);assert.equal(api.guidedUploadEnabled(other),false);assert.equal(api.guidedUploadEnabled(qa),false);assert.equal(api.guidedUploadEnabled(),false);
 const c=vm.createContext({window:{}});vm.runInContext(read('portal-config.js'),c);assert.equal(c.window.UMBER_PORTAL_CONFIG.projectUploadEnabled,false);assert.deepEqual(Array.from(c.window.UMBER_PORTAL_CONFIG.projectUploadProjectIds),[]);
});
test('preflight accepts a minimal consistent contract and discards unrelated response properties',async()=>{
 let body;const api=serviceFixture({},async(_,options)=>{body=options.body;return {data:{...status(),server_detail:'ignored'},error:null};});
 const result=await api.uploadStatus(pid);assert.equal(body.action,'upload_status');assert.equal(body.project_id,pid);assert.equal(result.ready,true);assert.equal(result.server_detail,undefined);
 for(const bad of [undefined,{...status(),ready:false},{...status(),max_bytes:Infinity},{...status(),root_ready:'yes'}])assert.throws(()=>api.checkedUploadStatus(bad),/INVALID_UPLOAD_STATUS/);
});
test('upload rechecks readiness, sends one file, and requires an explicit matching acknowledgment',async()=>{
 const calls=[],file=new File(['%PDF-1.7\nfixture'],'drawing.pdf',{type:'application/pdf'});
 const api=serviceFixture({projectUploadEnabled:true,projectUploadProjectIds:[pid]},async(_,options)=>{calls.push(options.body);return {data:options.body instanceof FormData?{ok:true,entry_id:eid,file_name:file.name}:status(),error:null};});
 const result=await api.uploadEntry(eid,file,pid);assert.equal(result.ok,true);assert.equal(calls.length,2);assert.equal(calls[0].action,'upload_status');assert.equal(calls[1].get('entry_id'),eid);assert.equal(calls[1].get('file').name,'drawing.pdf');
 const disabled=serviceFixture({projectUploadEnabled:true,projectUploadProjectIds:[pid]},async()=>({data:status('UPLOAD_DISABLED'),error:null}));await assert.rejects(disabled.uploadEntry(eid,file,pid),/UPLOAD_DISABLED/);
});
test('ordinary transport uncertainty is reported without retry and authorization errors stay generic',async()=>{
 const file=new File(['%PDF-1.7\nfixture'],'drawing.pdf');let calls=0;
 const api=serviceFixture({projectUploadEnabled:true,projectUploadProjectIds:[pid]},async()=>{if(++calls===1)return {data:status(),error:null};throw Error('offline');});
 await assert.rejects(api.uploadEntry(eid,file,pid),/UPLOAD_UNCERTAIN/);assert.equal(calls,2);
 const forbidden=serviceFixture({},async()=>({error:{context:{status:403}},data:null}));await assert.rejects(forbidden.uploadStatus(pid),/FORBIDDEN/);
});
function uiFixture({enabled=false,staff=true,readiness=async()=>status(),upload=async()=>({ok:true})}={}){
 const events={},nodes={},mount={innerHTML:''};let statusCalls=0,saveCalls=0,uploadCalls=0,authCallback;
 const stages=['intake','engagement','concept','technical','implementation'].map((phase,i)=>({id:'stage-'+i,project_id:pid,kind:'stage',title:phase,visibility:'team',status:'pending',position:i,data:{workflow_phase:phase,workflow_template:2}}));
 const rows=[...stages],doc={getElementById:id=>id==='umber-portal'?mount:nodes[id]||null,querySelector:()=>null,querySelectorAll:()=>[],addEventListener:(name,fn)=>events[name]=fn,body:{classList:{add(){},remove(){}},append(node){nodes[node.id]=node;node.isConnected=true;}},createElement(){return {id:'',classList:{add(){},contains(){return false;}},innerHTML:'',setAttribute(){},addEventListener(){},showModal(){},remove(){delete nodes[this.id];this.isConnected=false;},close(){this.remove();},querySelector(){return this.status??={textContent:''}}};}};
 const c=vm.createContext({window:{},document:doc,location:{pathname:'/es/admin/',origin:'https://example.test',hash:''},URL,URLSearchParams,Intl,Date,atob,Blob,setTimeout,clearTimeout,FormData:class{constructor(form){this.values=form.values}get(key){return this.values[key]}*[Symbol.iterator](){yield*Object.entries(this.values)}}});
 for(const file of ['config.js','portal-demo-data.js','portal-service.js','portal.js'])vm.runInContext(read(file),c,{filename:file});
 const scope=c.window.UMBERPortalService.scopeProjectData;
 c.window.UMBERPortalService={configured:()=>true,passwordFlow:()=>null,clearPasswordFlow(){},live:async()=>({user:{id:'synthetic-staff',email:'staff@example.test'},staff}),projects:async()=>[{id:pid,name:'Synthetic project'},{id:other,name:'Other synthetic project'}],projectData:async id=>({entries:rows.filter(e=>e.project_id===id),comments:[],decisions:[],members:[]}),scopeProjectData:scope,safeUrl:()=>null,driveUrl:()=>null,fileUrl:()=>null,guidedUploadEnabled:()=>enabled,uploadStatus:async id=>{statusCalls++;return readiness(id);},uploadEntry:async(...args)=>{uploadCalls++;return upload(...args);},saveEntry:async row=>{saveCalls++;const result={...row,id:eid,created_at:'2026-12-01'};rows.push(result);return result;},client:async()=>({auth:{onAuthStateChange:cb=>{authCallback=cb;return {data:{subscription:{unsubscribe(){}}}};}}})};
 return {P:c.window.UMBERPortal,html:()=>mount.innerHTML,nodes,rows,counts:()=>({statusCalls,saveCalls,uploadCalls}),async click(selector,dataset={}){await events.click({target:{closest:()=>({dataset,matches:list=>list.split(',').includes(selector)})}});await settle();},async changeProject(id){await events.change({target:{id:'up-project',value:id}});await settle();},async signOut(){authCallback('SIGNED_OUT');await settle();},submit(values){const button={disabled:false},dialog=nodes['up-dialog'],form={dataset:{upForm:'guided'},values,closest:()=>dialog,querySelector:()=>button};events.submit({preventDefault(){},target:{closest:()=>form}});return {form,button,done:settle()};}};
}
test('staff can check the file service while activation is off and it creates no records',async()=>{
 const h=uiFixture({readiness:async()=>status('UPLOAD_DISABLED')});await h.P.mount('/admin');await h.click('[data-up-tab]',{upTab:'workflow'});assert.ok(h.html().includes('Comprobar servicio de archivos'));await h.click('[data-up-upload-check]');assert.ok(h.html().includes('La carga directa sigue desactivada'));assert.deepEqual(h.counts(),{statusCalls:1,saveCalls:0,uploadCalls:0});
});
test('a late preflight cannot show its previous project result or open a file form',async()=>{
 let resolve;const h=uiFixture({enabled:true,readiness:()=>new Promise(r=>resolve=r)});await h.P.mount('/admin');await h.click('[data-up-tab]',{upTab:'workflow'});const pending=h.click('[data-up-guided]',{upGuided:'brief'});await settle();await h.changeProject(other);resolve(status());await pending;assert.ok(!h.html().includes('La conexión privada de Drive está lista'));assert.equal(h.nodes['up-dialog'],undefined);assert.equal(h.counts().saveCalls,0);
});
test('failed readiness creates no draft and a successful retry can open the form',async()=>{
 let ready=false;const h=uiFixture({enabled:true,readiness:async()=>status(ready?'READY':'DRIVE_NOT_CONNECTED')});await h.P.mount('/admin');await h.click('[data-up-guided]',{upGuided:'brief'});assert.ok(h.nodes['up-dialog'].innerHTML.includes('debe revisarla'));assert.ok(!h.nodes['up-dialog'].innerHTML.includes('type="file"'));assert.equal(h.counts().saveCalls,0);ready=true;await h.click('[data-up-guided]',{upGuided:'brief'});assert.ok(h.nodes['up-dialog'].innerHTML.includes('type="file"'));
});
test('uncertain upload keeps form values, blocks duplicate submission, and leaves draft private',async()=>{
 const file={name:'drawing.pdf',size:20},h=uiFixture({enabled:true,upload:async()=>{throw Error('UPLOAD_UNCERTAIN');}});await h.P.mount('/admin');await h.click('[data-up-guided]',{upGuided:'brief'});const attempt=h.submit({slot:'brief',room:'Sala',note:'Synthetic note',file});await attempt.done;assert.equal(attempt.form.values.file,file);assert.equal(attempt.form.values.note,'Synthetic note');assert.equal(attempt.button.disabled,true,JSON.stringify({counts:h.counts(),status:h.nodes['up-dialog']?.status?.textContent,form:attempt.form.dataset}));assert.ok(h.nodes['up-dialog'].status.textContent.includes('no se repetirá automáticamente'));assert.equal(h.counts().saveCalls,1);assert.equal(h.rows.find(e=>e.id===eid).visibility,'team');assert.equal(h.rows.find(e=>e.id===eid).data.drive_file_id,undefined);
});

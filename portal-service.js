/* Data boundary: demo is explicit; live errors never fall back to sample data. */
window.UMBERPortalService=(()=>{
 const config=()=>window.UMBER_PORTAL_CONFIG||{};
 const configured=()=>{const c=config();return c.enabled===true&&(!c.expectedProjectRef||c.supabaseUrl===`https://${c.expectedProjectRef}.supabase.co`)&&/^https:\/\/[a-z0-9-]+\.supabase\.co$/.test(c.supabaseUrl)&&typeof c.publishableKey==='string'&&c.publishableKey.length>20&&!c.publishableKey.startsWith('sb_secret_')&&validPublicKey(c.publishableKey);};
 function validPublicKey(key){if(key.startsWith('sb_publishable_'))return true;try{return JSON.parse(atob(key.split('.')[1].replace(/-/g,'+').replace(/_/g,'/'))).role==='anon';}catch{return false;}}
 let authFlow=['invite','recovery'].includes(new URLSearchParams(location.hash.slice(1)).get('type'))?new URLSearchParams(location.hash.slice(1)).get('type'):null;
 const passwordFlow=()=>authFlow;
 const clearPasswordFlow=()=>{authFlow=null;};
 let clientPromise;
 async function client(){if(!configured())throw Error('PORTAL_NOT_CONFIGURED');if(!clientPromise)clientPromise=import(config().sdkUrl).then(m=>m.createClient(config().supabaseUrl,config().publishableKey,{auth:{persistSession:true,autoRefreshToken:true,detectSessionInUrl:true,storageKey:'umber-portal-session'}})).catch(e=>{clientPromise=null;throw e;});return clientPromise;}
 const unwrap=r=>{if(r.error)throw r.error;return r.data;};
 const safeUrl=value=>{try{const u=new URL(value);return u.protocol==='https:'&&!u.username&&!u.password?u.href:null;}catch{return null;}};
 const driveUrl=value=>{const u=safeUrl(value);if(!u)return null;return ['drive.google.com','docs.google.com'].includes(new URL(u).hostname)?u:null;};
 const fileUrl=e=>driveUrl(e.data?.drive_url)||safeUrl(e.data?.external_url);
 async function live(){const c=await client();const auth=await c.auth.getUser();if(auth.error?.name==='AuthSessionMissingError'||auth.error?.status===401)return null;const {user}=unwrap(auth);if(!user)return null;const assurance=unwrap(await c.auth.mfa.getAuthenticatorAssuranceLevel());if(assurance.currentLevel!=='aal2')return {user,staff:false,mfaRequired:true};const staffRows=unwrap(await c.from('portal_staff').select('user_id').eq('user_id',user.id));return {user,staff:staffRows.length>0};}
 const PAGE_SIZE=250,MAX_COLLECTION_ROWS=20000,MAX_COLLECTION_PAGES=200;
 const dataIncomplete=()=>Object.assign(Error('DATA_INCOMPLETE'),{code:'DATA_INCOMPLETE'});
 function checkAbort(signal){if(signal?.aborted)throw Object.assign(Error('REQUEST_ABORTED'),{name:'AbortError',code:'ABORT_ERR'});}
 async function collectRows(c,table,{fields='*',projectId,filters=[],orders,key,signal}){
  const rows=[],seen=new Set();let expectedCount=null,offset=0;
  for(let page=0;page<MAX_COLLECTION_PAGES;page++){
   checkAbort(signal);
   let query=c.from(table).select(fields,{count:'exact'});
   if(projectId!==undefined)query=query.eq('project_id',projectId);
   for(const [column,value] of filters)query=query.eq(column,value);
   for(const [column,ascending=true] of orders)query=query.order(column,{ascending});
   query=query.range(offset,offset+PAGE_SIZE-1);
   if(signal)query=query.abortSignal(signal);
   const result=await query;checkAbort(signal);
   const batch=unwrap(result),count=result.count;
   if(!Array.isArray(batch)||!Number.isSafeInteger(count)||count<0||count>MAX_COLLECTION_ROWS||batch.length>PAGE_SIZE)throw dataIncomplete();
   if(expectedCount===null)expectedCount=count;
   if(count!==expectedCount||rows.length+batch.length>expectedCount)throw dataIncomplete();
   for(const row of batch){
    const identity=key(row);
    if(typeof identity!=='string'||!identity||seen.has(identity))throw dataIncomplete();
    seen.add(identity);rows.push(row);
   }
   if(rows.length===expectedCount)return rows;
   if(!batch.length)throw dataIncomplete();
   // A server can cap the response below the requested page size.
   offset+=batch.length;
  }
  throw dataIncomplete();
 }
 async function projects({signal}={}){
  checkAbort(signal);const c=await client();checkAbort(signal);
  return collectRows(c,'portal_projects',{orders:[['created_at',false],['id']],key:row=>row?.id,signal});
 }
 function scopeProjectData(id,result){for(const name of ['entries','comments','decisions','members']){if(!Array.isArray(result[name])||result[name].some(row=>row.project_id!==id))throw Error('PROJECT_SCOPE_MISMATCH');}const ids=new Set(result.entries.map(row=>row.id));if(result.comments.some(row=>row.entry_id&&!ids.has(row.entry_id))||result.decisions.some(row=>!ids.has(row.entry_id)))throw Error('PROJECT_SCOPE_MISMATCH');return result;}
 async function projectData(id,{signal}={}){
  checkAbort(signal);const c=await client();checkAbort(signal);
  const results=await Promise.all([
   collectRows(c,'portal_entries',{projectId:id,orders:[['position'],['created_at'],['id']],key:row=>row?.id,signal}),
   collectRows(c,'portal_comments',{projectId:id,orders:[['created_at'],['id']],key:row=>row?.id,signal}),
   // Decisions use their composite key; the deployed table has no id/created_at.
   collectRows(c,'portal_decisions',{projectId:id,orders:[['updated_at'],['entry_id'],['user_id']],key:row=>typeof row?.entry_id==='string'&&typeof row?.user_id==='string'?row.entry_id+':'+row.user_id:null,signal}),
   collectRows(c,'portal_members',{fields:'project_id,user_id,role',projectId:id,orders:[['user_id']],key:row=>row?.user_id,signal})
  ]);
  checkAbort(signal);
  return scopeProjectData(id,{entries:results[0],comments:results[1],decisions:results[2],members:results[3]});
 }
 // Project index metadata only: do not fetch the project's documents or conversations for a gallery.
 async function projectProfile(id,{signal}={}){
  if(!projectIdValid(id))throw Error('INVALID_PROJECT');
  checkAbort(signal);const c=await client();checkAbort(signal);
  const rows=await collectRows(c,'portal_entries',{
   fields:'id,project_id,kind,data,updated_at,created_at',projectId:id,
   filters:[['kind','update'],['data->>category','project_profile']],
   orders:[['updated_at',false],['created_at',false],['id']],key:row=>row?.id,signal
  });
  checkAbort(signal);
  const scoped=scopeProjectData(id,{entries:rows,comments:[],decisions:[],members:[]});
  if(scoped.entries.some(row=>row.kind!=='update'||!row.data||Array.isArray(row.data)||typeof row.data!=='object'||row.data.category!=='project_profile'))throw Error('PROJECT_SCOPE_MISMATCH');
  return {entries:scoped.entries};
 }
 async function signIn(email,password){return unwrap(await (await client()).auth.signInWithPassword({email,password}));}
 async function signOut(authClient=null){
  let c=authClient,remoteError=null,localCleanupFailed=false;
  try{c=c||await client();const r=await c.auth.signOut();remoteError=r.error||null;}catch(e){remoteError=e;}
  // Browser privacy settings can throw on a storage getter or one removeItem.
  // Attempt every key/store even when refresh shutdown or another removal fails.
  try{if(c)await c.auth.stopAutoRefresh();}catch{localCleanupFailed=true;}
  for(const name of ['localStorage','sessionStorage']){
   let storage;try{storage=window[name];}catch{localCleanupFailed=true;continue;}
   for(const suffix of ['','-code-verifier','-user'])try{storage?.removeItem('umber-portal-session'+suffix);}catch{localCleanupFailed=true;}
  }
  clientPromise=null;authFlow=null;
  return {localOnly:!!remoteError,localCleanupFailed};
 }
 async function mfaStatus(){
  const c=await client();const factors=unwrap(await c.auth.mfa.listFactors());
  return (factors.totp||[]).filter(f=>f.status==='verified').map(f=>({id:f.id,name:f.friendly_name||'UMBER Portal'}));
 }
 async function mfaEnroll(){
  const c=await client();const factors=unwrap(await c.auth.mfa.listFactors());
  if((factors.totp||[]).some(f=>f.status==='verified'))throw Error('MFA_ALREADY_ENROLLED');
  for(const f of factors.all||[])if(f.factor_type==='totp'&&f.status==='unverified'&&f.friendly_name==='UMBER Portal')unwrap(await c.auth.mfa.unenroll({factorId:f.id}));
  return unwrap(await c.auth.mfa.enroll({factorType:'totp',friendlyName:'UMBER Portal',issuer:'UMBER Interior Design'}));
 }
 async function mfaVerify(factorId,code){
  if(!/^[0-9]{6}$/.test(code)||typeof factorId!=='string')throw Error('INVALID_MFA_CODE');
  const c=await client();const challenge=unwrap(await c.auth.mfa.challenge({factorId}));
  return unwrap(await c.auth.mfa.verify({factorId,challengeId:challenge.id,code}));
 }
 async function reset(email,redirectTo){return unwrap(await (await client()).auth.resetPasswordForEmail(email,{redirectTo}));}
 async function password(password){return unwrap(await (await client()).auth.updateUser({password}));}
 async function saveProject(row){return unwrap(await (await client()).from('portal_projects').insert(row).select().single());}
 async function capabilities({signal}={}){
  checkAbort(signal);const c=await client();checkAbort(signal);
  let query=c.rpc('portal_features');if(signal)query=query.abortSignal(signal);
  const result=await query;checkAbort(signal);
  if(result.error&&['PGRST202','42883'].includes(result.error.code))return {atomic_project_create:false,design_reviews:false,review_families:false};
  const data=unwrap(result);
  if(!data||['atomic_project_create','design_reviews','review_families'].some(key=>typeof data[key]!=='boolean'))throw Error('INVALID_CAPABILITIES');
  const base={atomic_project_create:data.atomic_project_create,design_reviews:data.design_reviews,review_families:data.review_families};
  // Workspace v3 is optional and separate: a legacy server keeps its existing contract.
  let workspaceQuery=c.rpc('portal_workspace_features');if(signal)workspaceQuery=workspaceQuery.abortSignal(signal);
  let workspace;try{workspace=await workspaceQuery;}catch{checkAbort(signal);return base;}checkAbort(signal);
  // An optional endpoint cannot break the legacy workflow or enable v3 on malformed data.
  if(workspace?.error||!workspace?.data||typeof workspace.data.project_workflow_v3!=='boolean')return base;
  return {...base,project_workflow_v3:base.atomic_project_create&&workspace.data.project_workflow_v3};
 }
 async function createProjectWithStages(project,stages,{requestId,workflowTemplate=2}={}){
  const id=requestId||project?.id;
  if(!project||!projectIdValid(id)||(project.id&&project.id!==id)||typeof project.name!=='string'||!project.name.trim()||project.name.length>160||(project.location!==undefined&&project.location!==null&&(typeof project.location!=='string'||project.location.length>1000)))throw Error('INVALID_PROJECT');
  const v3=workflowTemplate===3,count=v3?7:5;
  if(![2,3].includes(workflowTemplate))throw Error('INVALID_WORKFLOW_TEMPLATE');
  if(!Array.isArray(stages)||stages.length!==count)throw Error('INVALID_PROJECT_STAGES');
  const ids=new Set(),positions=new Set();
  const normalized=stages.map(stage=>{
   if(!stage||!projectIdValid(stage.id)||ids.has(stage.id)||typeof stage.title!=='string'||!stage.title.trim()||!Number.isInteger(stage.position)||stage.position<0||stage.position>=count||positions.has(stage.position))throw Error('INVALID_PROJECT_STAGES');
   ids.add(stage.id);positions.add(stage.position);
   return {id:stage.id,title:stage.title,position:stage.position};
  }).sort((a,b)=>a.position-b.position);
  const params={p_project_id:id,p_name:project.name,p_location:project.location||'',p_start_date:project.start_date||null,p_target_date:project.target_date||null,p_stages:normalized};
  if(v3){
   const installed=await capabilities();
   if(installed.project_workflow_v3!==true)throw Error('PROJECT_WORKFLOW_V3_NOT_INSTALLED');
   params.p_workflow_template=3;
  }
  // Never retry through sequential inserts, an older template, or another RPC after an uncertain result.
  const c=await client(),result=await c.rpc(v3?'portal_create_project_v3':'portal_create_project',params).single();
  if(result.error&&['PGRST202','42883'].includes(result.error.code))throw Error('PROJECT_CREATE_NOT_INSTALLED');
  const row=unwrap(result);if(!row||row.id!==id)throw Error('PROJECT_CREATE_UNCERTAIN');return row;
 }
 const QA_UPLOAD_PROJECT='e2e00000-0000-4000-8000-000000000001';
 const projectIdValid=value=>typeof value==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
 const projectUploadEnabled=projectId=>projectIdValid(projectId)&&projectId!==QA_UPLOAD_PROJECT&&config().projectUploadEnabled===true&&Array.isArray(config().projectUploadProjectIds)&&config().projectUploadProjectIds.includes(projectId);
 const guidedUploadEnabled=projectId=>projectUploadEnabled(projectId)||(config().guidedUploadEnabled===true&&projectId===QA_UPLOAD_PROJECT&&Array.isArray(config().guidedUploadProjectIds)&&config().guidedUploadProjectIds.includes(QA_UPLOAD_PROJECT));
 const uploadCodes=new Set(['UPLOAD_DISABLED','PROJECT_NOT_ENABLED','DRIVE_NOT_CONNECTED','DRIVE_ROOT_UNAVAILABLE','READY']);
 const uploadTypes=new Set(['application/pdf','image/png','image/jpeg','image/webp','model/gltf-binary','application/zip']);
 function checkedUploadStatus(data){
  const keys=['enabled','project_allowed','drive_ready','root_ready','ready'];
  if(!data||keys.some(key=>typeof data[key]!=='boolean')||!uploadCodes.has(data.code)||!Number.isInteger(data.max_bytes)||data.max_bytes<1||data.max_bytes>25*1024*1024||!Array.isArray(data.accepted_types)||!data.accepted_types.length||data.accepted_types.some(type=>!uploadTypes.has(type)))throw Error('INVALID_UPLOAD_STATUS');
  if(data.ready!== (data.enabled&&data.project_allowed&&data.drive_ready&&data.root_ready)||data.ready!==(data.code==='READY'))throw Error('INVALID_UPLOAD_STATUS');
  return {enabled:data.enabled,project_allowed:data.project_allowed,drive_ready:data.drive_ready,root_ready:data.root_ready,ready:data.ready,code:data.code,max_bytes:data.max_bytes,accepted_types:[...data.accepted_types]};
 }
 async function uploadFailure(result,uncertain=false){
  const status=result?.error?.context?.status;
  if(status===401)return Error('NOT_AUTHENTICATED');
  if(status===403)return Error('FORBIDDEN');
  let code=result?.data?.error;
  try{const response=result?.error?.context;if(response&&typeof response.clone==='function')code=(await response.clone().json())?.error;}catch{}
  if(uploadCodes.has(code)&&code!=='READY')return Error(code);
  if(status===413||code==='UPLOAD_TOO_LARGE')return Error('INVALID_UPLOAD');
  if(status===415)return Error('INVALID_UPLOAD');
  if(status===409)return Error('UPLOAD_DRAFT_CHANGED');
  return Error(uncertain?'UPLOAD_UNCERTAIN':'UPLOAD_CHECK_FAILED');
 }
 async function uploadStatus(projectId){
  if(!projectIdValid(projectId))throw Error('INVALID_PROJECT');
  const c=await client();let result;try{result=await c.functions.invoke('portal-drive',{body:{action:'upload_status',project_id:projectId}});}catch{throw Error('UPLOAD_CHECK_FAILED');}
  if(result.error)throw await uploadFailure(result);return checkedUploadStatus(result.data);
 }
 async function uploadEntry(entryId,file,projectId){
  if(!guidedUploadEnabled(projectId))throw Error('UPLOAD_NOT_INSTALLED');
  if(!projectIdValid(entryId)||!file||typeof file.size!=='number'||!file.size||file.size>25*1024*1024)throw Error('INVALID_UPLOAD');
  const status=await uploadStatus(projectId);if(!status.ready)throw Error(status.code);
  const c=await client(),form=new FormData();form.set('action','upload');form.set('entry_id',entryId);form.set('file',file);
  let result;try{result=await c.functions.invoke('portal-drive',{body:form});}catch{throw Error('UPLOAD_UNCERTAIN');}
  if(result.error)throw await uploadFailure(result,true);
  if(result.data?.ok!==true||result.data?.entry_id!==entryId||typeof result.data?.file_name!=='string')throw Error('UPLOAD_UNCERTAIN');return {ok:true,entry_id:entryId,file_name:result.data.file_name};
 }
 async function saveEntry(row,options){
  const guarded=options!==undefined&&!!row.id,expected=options?.expectedUpdatedAt;
  if(guarded&&(typeof expected!=='string'||!/^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}(?::?\d{2})?)$/.test(expected)||!Number.isFinite(Date.parse(expected))))throw Error('ENTRY_VERSION_REQUIRED');
  const c=await client();
  if(guarded){
   const payload={...row};delete payload.updated_at;
   const result=await c.from('portal_entries').update(payload).eq('id',row.id).eq('updated_at',expected).select().maybeSingle();
   const saved=unwrap(result);
   if(!saved)throw Object.assign(Error('ENTRY_CONFLICT'),{code:'ENTRY_CONFLICT'});
   return saved;
  }
  // Older integrations remain compatible. Editors in v2 provide the version.
  return unwrap(await (row.id?c.from('portal_entries').update(row).eq('id',row.id):c.from('portal_entries').insert(row)).select().single());
 }
 async function comment(row){return unwrap(await (await client()).from('portal_comments').insert(row).select().single());}
 async function decide(row){return unwrap(await (await client()).from('portal_decisions').upsert(row,{onConflict:'entry_id,user_id'}).select().single());}
 async function downloadEntry(entryId){
  if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(entryId))throw Error('INVALID_FILE');
  const c=await client();const {data,error}=await c.functions.invoke('portal-drive',{body:{action:'download',entry_id:entryId}});
  if(error)throw error;if(!(data instanceof Blob)||data.type.split(';')[0]!=='application/octet-stream'||!data.size||data.size>25*1024*1024)throw Error('INVALID_FILE_RESPONSE');
  return data;
 }
 async function personalFunction(endpoint,unavailable,body,{signal,guard,ownerId}={},maxBytes=65536){
  if(!configured()||!body||typeof body.action!=='string')throw Error(unavailable);
  const c=await client(),sessionResult=await c.auth.getSession();const session=unwrap(sessionResult).session;
  if(!session?.access_token)throw Error('AUTH_REQUIRED');
  if(typeof guard==='function'&&!guard()||ownerId&&session.user?.id!==ownerId)throw Object.assign(Error('OPERATION_STALE'),{code:'OPERATION_STALE'});
  const payload=JSON.stringify(body);if(new TextEncoder().encode(payload).length>maxBytes)throw Error('REQUEST_TOO_LARGE');
  const response=await fetch(config().supabaseUrl+'/functions/v1/'+endpoint,{method:'POST',headers:{Authorization:'Bearer '+session.access_token,apikey:config().publishableKey,'Content-Type':'application/json'},body:payload,signal,cache:'no-store',credentials:'omit',referrerPolicy:'no-referrer'});
  const data=await response.json().catch(()=>null);
  if(!response.ok){const raw=typeof data?.error==='string'?data.error:typeof data?.code==='string'?data.code:'';const code=/^[A-Z_]{2,60}$/.test(raw)?raw:unavailable;throw Object.assign(Error(code),{code,status:response.status});}
  if(!data||typeof data!=='object'||Array.isArray(data))throw Error(unavailable);return data;
 }
 const google=(body,options)=>personalFunction('portal-google-api','GOOGLE_UNAVAILABLE',body,options);
 const mailCollaboration=(body,options)=>personalFunction('portal-mail-collaboration','MAIL_COLLABORATION_UNAVAILABLE',body,options);
 const mailProjects=(body,options)=>personalFunction('portal-mail-projects','MAIL_PROJECTS_UNAVAILABLE',body,options);
 const settings=(body,options)=>personalFunction('portal-settings','SETTINGS_UNAVAILABLE',body,options,2*1024*1024);
 async function securityCapabilities(){try{const cfg=config(),response=await fetch(cfg.supabaseUrl+'/auth/v1/settings',{headers:{apikey:cfg.publishableKey},cache:'no-store',credentials:'omit',referrerPolicy:'no-referrer'});if(!response.ok)return {phoneUpdate:false};const value=await response.json();return {phoneUpdate:value?.external?.phone===true};}catch{return {phoneUpdate:false};}}
 async function admin(body){return unwrap(await (await client()).functions.invoke('portal-admin',{body}));}
 return {guidedUploadEnabled,projectUploadEnabled,uploadStatus,checkedUploadStatus,scopeProjectData,configured,client,live,projects,projectData,projectProfile,capabilities,createProjectWithStages,signIn,signOut,passwordFlow,clearPasswordFlow,mfaStatus,mfaEnroll,mfaVerify,reset,password,saveProject,saveEntry,uploadEntry,comment,decide,downloadEntry,admin,google,mailCollaboration,mailProjects,settings,securityCapabilities,safeUrl,driveUrl,fileUrl};
})();



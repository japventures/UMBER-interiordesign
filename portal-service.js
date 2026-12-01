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
 async function projects(){return unwrap(await (await client()).from('portal_projects').select('*').order('created_at',{ascending:false}));}
 function scopeProjectData(id,result){for(const name of ['entries','comments','decisions','members']){if(!Array.isArray(result[name])||result[name].some(row=>row.project_id!==id))throw Error('PROJECT_SCOPE_MISMATCH');}const ids=new Set(result.entries.map(row=>row.id));if(result.comments.some(row=>row.entry_id&&!ids.has(row.entry_id))||result.decisions.some(row=>!ids.has(row.entry_id)))throw Error('PROJECT_SCOPE_MISMATCH');return result;}
 async function projectData(id){const c=await client();const results=await Promise.all([c.from('portal_entries').select('*').eq('project_id',id).order('position').order('created_at'),c.from('portal_comments').select('*').eq('project_id',id).order('created_at'),c.from('portal_decisions').select('*').eq('project_id',id),c.from('portal_members').select('project_id,user_id,role').eq('project_id',id)]);return scopeProjectData(id,{entries:unwrap(results[0]),comments:unwrap(results[1]),decisions:unwrap(results[2]),members:unwrap(results[3])});}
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
 async function saveEntry(row){const c=await client();return unwrap(await (row.id?c.from('portal_entries').update(row).eq('id',row.id):c.from('portal_entries').insert(row)).select().single());}
 async function comment(row){return unwrap(await (await client()).from('portal_comments').insert(row).select().single());}
 async function decide(row){return unwrap(await (await client()).from('portal_decisions').upsert(row,{onConflict:'entry_id,user_id'}).select().single());}
 async function downloadEntry(entryId){
  if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(entryId))throw Error('INVALID_FILE');
  const c=await client();const {data,error}=await c.functions.invoke('portal-drive',{body:{action:'download',entry_id:entryId}});
  if(error)throw error;if(!(data instanceof Blob)||data.type.split(';')[0]!=='application/octet-stream'||!data.size||data.size>25*1024*1024)throw Error('INVALID_FILE_RESPONSE');
  return data;
 }
 async function admin(body){return unwrap(await (await client()).functions.invoke('portal-admin',{body}));}
 return {guidedUploadEnabled,projectUploadEnabled,uploadStatus,checkedUploadStatus,scopeProjectData,configured,client,live,projects,projectData,signIn,signOut,passwordFlow,clearPasswordFlow,mfaStatus,mfaEnroll,mfaVerify,reset,password,saveProject,saveEntry,uploadEntry,comment,decide,downloadEntry,admin,safeUrl,driveUrl,fileUrl};
})();



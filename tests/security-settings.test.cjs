const {test}=require('node:test');
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const read=name=>fs.readFileSync(path.join(__dirname,'..',name),'utf8'),uiSource=read('portal-security-settings.js'),apiSource=read('portal-security-api.js');
const tick=()=>new Promise(resolve=>setImmediate(resolve));async function settle(){for(let i=0;i<10;i++)await tick();}
const clone=value=>JSON.parse(JSON.stringify(value));
function fixture({phoneEnabled=false,aal='aal2',factors=null,routes={},accountPhone='',confirmedPhone=false}={}){
 const calls=[],state={user:{id:'ana',email:'ana@example.invalid',phone:accountPhone,phone_confirmed_at:confirmedPhone?'2026-12-07T12:00:00Z':null},aal,factors:factors||[{id:'old',factor_type:'totp',status:'verified',friendly_name:'Original app'}],pendingPhone:'',phoneEnabled};let next=0,valid=true;
 const ok=data=>({data,error:null}),bad=message=>({data:null,error:{message,code:message}});
 async function request(action,args,fallback){calls.push({action,args:clone(args||{})});return routes[action]?routes[action](args,state):fallback();}
 const sdk={auth:{getUser:()=>request('getUser',{},()=>ok({user:clone(state.user)})),mfa:{getAuthenticatorAssuranceLevel:()=>request('aal',{},()=>ok({currentLevel:state.aal,nextLevel:'aal2'})),listFactors:()=>request('list',{},()=>ok({all:clone(state.factors)})),enroll:args=>request('enroll',args,()=>{const id='new-'+(++next);state.factors.push({id,factor_type:'totp',status:'unverified',friendly_name:args.friendlyName});return ok({id,totp:{secret:'JBSWY3DPEHPK3PXP',qr_code:'<svg xmlns="http://www.w3.org/2000/svg"><path d="M0 0h1v1z"/></svg>',uri:'otpauth://totp/fixture'}});}),challenge:args=>request('challenge',args,()=>ok({id:'challenge-'+args.factorId})),verify:args=>request('verify',args,()=>{if(args.code!=='123456')return bad('INVALID_MFA_CODE');const factor=state.factors.find(f=>f.id===args.factorId);if(!factor)return bad('INVALID_FACTOR');factor.status='verified';return ok({verified:true});}),unenroll:args=>request('unenroll',args,()=>{state.factors=state.factors.filter(f=>f.id!==args.factorId);return ok({id:args.factorId});})},updateUser:args=>request('updatePhone',args,()=>{state.pendingPhone=args.phone;return ok({user:clone(state.user)});}),verifyOtp:args=>request('verifyPhone',args,()=>{if(args.token!=='123456'||args.phone!==state.pendingPhone)return bad('INVALID_PHONE_CODE');state.user.phone=args.phone;state.user.phone_confirmed_at='2026-12-07T12:00:00Z';return ok({user:clone(state.user)});})}};
 const context={window:{}};vm.runInNewContext(apiSource,context);const factory=context.window.UMBERPortalSecurityAPI;
 const api=factory.create({client:async()=>sdk,valid:()=>valid,userId:'ana',capabilities:async()=>({phoneUpdate:state.phoneEnabled})});
 return {api,sdk,calls,state,factory,invalidate(){valid=false;}};
}
async function harness(options={}){
 const f=fixture(options),listeners=new Map(),mount={innerHTML:''};let ctx,live=true;
 const document={addEventListener(type,handler){if(!listeners.has(type))listeners.set(type,[]);listeners.get(type).push(handler);}};
 const context={window:{},document,FormData:class{constructor(form){this.values=form.values||{};}entries(){return Object.entries(this.values);}}};vm.runInNewContext(uiSource,context);const module=context.window.UMBERSecuritySettings;
 ctx={user:{id:'ana'},mode:'live',lang:'en',valid:()=>live,securityAPI:f.api,redraw(){mount.innerHTML=module.render(ctx);module.activate(ctx);}};
 const decode=value=>String(value).replace(/&quot;/g,'"').replace(/&#39;/g,"'").replace(/&amp;/g,'&');
 function attrs(html){return Object.fromEntries([...html.matchAll(/data-us-security-([a-z-]+)="([^"]*)"/g)].map(([,key,value])=>['usSecurity'+key.replace(/(^|-)([a-z])/g,(_,dash,c)=>c.toUpperCase()),decode(value)]));}
 function node(dataset,values={}){return {dataset,values,closest(selector){if(selector==='#umber-portal')return mount;if(selector==='[data-us-security-action]'&&dataset.usSecurityAction)return this;return null;}};}
 function form(name,values){const tag=[...mount.innerHTML.matchAll(/<form\b[^>]*>/g)].map(m=>m[0]).find(tag=>tag.includes('data-us-security-form="'+name+'"'));if(!tag)throw Error('No form '+name);return node(attrs(tag),values);}
 async function dispatch(type,target){for(const handler of listeners.get(type)||[])await handler({target,preventDefault(){},stopImmediatePropagation(){}});await settle();}
 const h={...f,module,html:()=>mount.innerHTML,get ctx(){return ctx;},form,
  async click(action,factor=''){const tag=[...mount.innerHTML.matchAll(/<button\b[^>]*>/g)].map(m=>m[0]).find(tag=>tag.includes('data-us-security-action="'+action+'"')&&(!factor||tag.includes('data-us-security-factor="'+factor+'"')));if(!tag)throw Error('No button '+action+' '+factor);await dispatch('click',node(attrs(tag)));},
  submit(name,values){return dispatch('submit',form(name,values));},rawSubmit(form){return dispatch('submit',form);},
  setContext(next){ctx={...ctx,...next};ctx.redraw();},leave(){module.dispose();mount.innerHTML='';},invalidate(){live=false;f.invalidate();module.dispose();}
 };ctx.redraw();await settle();return h;
}
const writes=h=>h.calls.filter(c=>['enroll','verify','unenroll','updatePhone','verifyPhone'].includes(c.action));
test('Security activation reads the own account without enrolling, sending codes or changing factors',async()=>{
 const h=await harness();assert.match(h.html(),/Original app/);assert.doesNotMatch(h.html(),/Your account phone|SMS verification|JBSWY3DPEHPK3PXP|name="phone"|data-us-security-action="remove"/);assert.deepEqual(writes(h),[]);h.invalidate();
});
test('Adding TOTP requires an explicit action, a real challenge and verification before showing it active',async()=>{
 const h=await harness();await h.click('add');assert.equal(h.calls.filter(c=>c.action==='enroll').length,1);assert.match(h.html(),/JBSWY3DPEHPK3PXP/);assert.match(h.html(),/data:image\/svg\+xml/);assert.doesNotMatch(h.html(),/<svg xmlns=/);assert.equal(h.state.factors.find(f=>f.id==='new-1').status,'unverified');
 await h.submit('verify-totp',{code:'123456'});const challenge=h.calls.find(c=>c.action==='challenge'),verified=h.calls.find(c=>c.action==='verify');assert.equal(challenge.args.factorId,'new-1');assert.deepEqual(verified.args,{factorId:'new-1',challengeId:'challenge-new-1',code:'123456'});assert.equal(h.state.factors.find(f=>f.id==='new-1').status,'verified');assert.match(h.html(),/Authenticator verified/);assert.doesNotMatch(h.html(),/JBSWY3DPEHPK3PXP|us-security-qr/);assert.equal(h.calls.filter(c=>c.action==='unenroll').length,0);h.invalidate();
});
test('Replacing TOTP keeps the original until the new factor verifies and removal is explicitly confirmed',async()=>{
 const h=await harness();await h.click('replace','old');await h.submit('verify-totp',{code:'000000'});assert.match(h.html(),/code could not be verified/);assert.match(h.html(),/JBSWY3DPEHPK3PXP/);assert.ok(h.state.factors.some(f=>f.id==='old'&&f.status==='verified'));assert.equal(h.calls.filter(c=>c.action==='unenroll').length,0);
 await h.submit('verify-totp',{code:'123456'});assert.ok(h.state.factors.some(f=>f.id==='old'));assert.match(h.html(),/Confirm removal/);await h.submit('remove',{});assert.equal(h.calls.filter(c=>c.action==='unenroll').length,0);await h.submit('remove',{confirmed:'on'});assert.deepEqual(h.calls.find(c=>c.action==='unenroll').args,{factorId:'old'});assert.equal(h.state.factors.length,1);assert.equal(h.state.factors[0].id,'new-1');assert.equal(h.state.factors[0].status,'verified');h.invalidate();
});
test('The facade refuses the last verified TOTP even when a phone factor or unverified backup exists',async()=>{
 const h=fixture({factors:[{id:'old',factor_type:'totp',status:'verified'},{id:'pending',factor_type:'totp',status:'unverified'},{id:'phone',factor_type:'phone',status:'verified'}]});
 await assert.rejects(h.api.removeFactor({factorId:'old',keepFactorId:'pending'}),/LAST_FACTOR/);await assert.rejects(h.api.removeFactor({factorId:'old',keepFactorId:'phone'}),/LAST_FACTOR/);await assert.rejects(h.api.removeFactor({factorId:'old',keepFactorId:'old'}),/LAST_FACTOR/);assert.equal(h.calls.filter(c=>c.action==='unenroll').length,0);
});
test('Fresh factor checks block removal if the retained authenticator vanished after the dialog opened',async()=>{
 const h=await harness({factors:[{id:'old',factor_type:'totp',status:'verified'},{id:'backup',factor_type:'totp',status:'verified'}]});await h.click('remove','old');h.state.factors=h.state.factors.filter(f=>f.id!=='backup');await h.submit('remove',{confirmed:'on'});assert.equal(h.calls.filter(c=>c.action==='unenroll').length,0);assert.ok(h.state.factors.some(f=>f.id==='old'));assert.match(h.html(),/Unable to confirm/);h.invalidate();
});
test('An unverified leftover may be explicitly discarded while a verified TOTP is retained',async()=>{
 const h=await harness({factors:[{id:'old',factor_type:'totp',status:'verified'},{id:'pending',factor_type:'totp',status:'unverified'}]});await h.click('remove','pending');await h.submit('remove',{confirmed:'on'});assert.deepEqual(h.calls.find(c=>c.action==='unenroll').args,{factorId:'pending'});assert.equal(h.state.factors[0].id,'old');h.invalidate();
});
test('Phone SMS verification is capability-gated and confirmation, E164 and the correct OTP are mandatory',async()=>{
 const h=await harness({phoneEnabled:true});assert.match(h.html(),/name="phone"/);await h.submit('phone',{phone:'+525512345678'});assert.equal(h.calls.filter(c=>c.action==='updatePhone').length,0);await h.submit('phone',{phone:'bad',confirmed:'on'});assert.equal(h.calls.filter(c=>c.action==='updatePhone').length,0);
 await h.submit('phone',{phone:'+52 (55) 1234-5678',confirmed:'on'});assert.deepEqual(h.calls.find(c=>c.action==='updatePhone').args,{phone:'+525512345678'});assert.equal(h.state.user.phone_confirmed_at,null);assert.match(h.html(),/Enter the SMS code/);await h.submit('verify-phone',{code:'000000'});assert.match(h.html(),/code could not be verified/);assert.equal(h.state.user.phone_confirmed_at,null);
 await h.submit('verify-phone',{code:'123456'});assert.deepEqual(h.calls.filter(c=>c.action==='verifyPhone').at(-1).args,{phone:'+525512345678',token:'123456',type:'phone_change'});assert.match(h.html(),/Phone confirmed/);assert.match(h.html(),/does not replace your authenticator or enable password recovery by SMS/);assert.equal(h.state.factors[0].id,'old');h.invalidate();
});
test('Disabling SMS on the provider while a form is open prevents code delivery and verification',async()=>{
 const h=await harness({phoneEnabled:true});h.state.phoneEnabled=false;await h.submit('phone',{phone:'+525512345678',confirmed:'on'});assert.equal(h.calls.filter(c=>c.action==='updatePhone').length,0);assert.match(h.html(),/SMS verification is not enabled/);
 await assert.rejects(h.api.updatePhone({phone:'+525512345678'}),/PHONE_NOT_ENABLED/);await assert.rejects(h.api.verifyPhone({phone:'+525512345678',code:'123456'}),/PHONE_NOT_ENABLED/);assert.equal(h.calls.filter(c=>c.action==='verifyPhone').length,0);h.invalidate();
});
test('A phone OTP response alone cannot claim the phone is confirmed without authoritative user status',async()=>{
 const h=await harness({phoneEnabled:true,routes:{verifyPhone:()=>({data:{},error:null})}});await h.submit('phone',{phone:'+525512345678',confirmed:'on'});await h.submit('verify-phone',{code:'123456'});assert.doesNotMatch(h.html(),/Phone confirmed\./);assert.match(h.html(),/Unable to confirm/);h.invalidate();
});
test('Demo, missing APIs and AAL1 sessions never perform security writes',async()=>{
 const f=fixture({aal:'aal1'});await assert.rejects(f.api.status(),/AAL2_REQUIRED/);await assert.rejects(f.api.enrollTotp({friendlyName:'Backup'}),/AAL2_REQUIRED/);assert.deepEqual(writes(f),[]);
 const h=await harness();const before=h.calls.length;h.setContext({mode:'demo'});assert.match(h.html(),/verified session/);assert.equal(h.calls.length,before);h.setContext({mode:'live',securityAPI:null});assert.match(h.html(),/not available yet/);assert.equal(h.calls.length,before);h.invalidate();
});
test('Leaving Security drops QR secrets without silently deleting a pending factor',async()=>{
 const h=await harness();await h.click('add');const stale=h.form('verify-totp',{code:'123456'});h.leave();h.setContext({});await settle();assert.doesNotMatch(h.html(),/JBSWY3DPEHPK3PXP|us-security-qr/);await h.rawSubmit(stale);assert.equal(h.calls.filter(c=>c.action==='verify').length,0);assert.equal(h.calls.filter(c=>c.action==='unenroll').length,0);assert.ok(h.state.factors.some(f=>f.id==='new-1'&&f.status==='unverified'));h.invalidate();
});
test('Owner and authorization epoch changes reject late setup responses and stale forms',async()=>{
 let release;const h=await harness({routes:{enroll:()=>new Promise(resolve=>{release=()=>resolve({data:{id:'late',totp:{secret:'JBSWY3DPEHPK3PXP',qr_code:'<svg></svg>'}},error:null});})}});const pending=h.click('add');await tick();h.invalidate();release();await pending;h.setContext({user:{id:'bob'},valid:()=>true});await settle();assert.doesNotMatch(h.html(),/JBSWY3DPEHPK3PXP|us-security-qr/);assert.equal(h.calls.filter(c=>c.action==='unenroll').length,0);
 const f=fixture();f.state.user.id='bob';await assert.rejects(f.api.enrollTotp({friendlyName:'Backup'}),/OWNER_MISMATCH/);assert.equal(f.calls.filter(c=>c.action==='enroll').length,0);
});
test('A pending verification blocks duplicate submits and does not retry an uncertain enrollment automatically',async()=>{
 let release;const h=await harness({routes:{verify:args=>new Promise(resolve=>{release=()=>resolve({data:null,error:{code:'TEMPORARY',message:'Uncertain'}});})}});await h.click('add');const pending=h.submit('verify-totp',{code:'123456'});await tick();await h.submit('verify-totp',{code:'123456'});assert.equal(h.calls.filter(c=>c.action==='verify').length,1);release();await pending;assert.match(h.html(),/Unable to confirm/);assert.match(h.html(),/JBSWY3DPEHPK3PXP/);await settle();assert.equal(h.calls.filter(c=>c.action==='verify').length,1);h.invalidate();
});
test('Refreshing a verification completed despite a lost response removes the now-active setup secret',async()=>{
 const h=await harness();await h.click('add');h.state.factors.find(f=>f.id==='new-1').status='verified';await h.click('refresh');assert.doesNotMatch(h.html(),/JBSWY3DPEHPK3PXP|us-security-qr/);assert.equal(h.calls.filter(c=>c.action==='unenroll').length,0);h.invalidate();
});


test('Security preserves the compact account details and native password-change route in both languages',async()=>{
 const h=await harness();for(const [lang,base,expected,label] of [['en','','/portal/reset/','Change password'],['es','/umber','/umber/es/portal/reset/','Cambiar contraseña']]){h.setContext({lang,base,user:{id:'ana',email:'ana@example.invalid',user_metadata:{full_name:'Ana <Owner>'}}});await settle();const html=h.html();assert.match(html,/Ana &lt;Owner&gt;/);assert.match(html,/ana@example.invalid/);assert.ok(html.includes('href="'+expected+'" data-native>'+label));assert.ok(html.indexOf('My account')>=0||html.indexOf('Mi cuenta')>=0);assert.doesNotMatch(html,/<Owner>/);}
 assert.deepEqual(writes(h),[]);h.invalidate();
});
test('An existing account phone remains read-only when SMS is unavailable',async()=>{
 const h=await harness({accountPhone:'+525512345678',confirmedPhone:true});assert.match(h.html(),/Your account phone/);assert.match(h.html(),/\+525512345678 · Confirmed/);assert.doesNotMatch(h.html(),/name="phone"|Send code|Confirm phone/);assert.deepEqual(writes(h),[]);h.invalidate();
});

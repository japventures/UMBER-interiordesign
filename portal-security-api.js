/* Supabase Auth boundary for own-account settings. Never uses an admin key. */
window.UMBERPortalSecurityAPI=(()=>{
 'use strict';
 const error=code=>Object.assign(Error(code),{code});
 const unwrap=result=>{if(result?.error)throw result.error;return result?.data;};
 const canonicalPhone=value=>{const number=String(value||'').replace(/[\s()-]/g,'');return /^\+?[1-9]\d{7,14}$/.test(number)?'+'+number.replace(/^\+/,''):'';};
 function create({client,valid,capabilities=async()=>({phoneUpdate:false}),userId=''}){
  let owner=String(userId||'');
  const guard=()=>{if(typeof valid!=='function'||!valid())throw error('SESSION_EXPIRED');};
  async function own(c){guard();const result=unwrap(await c.auth.getUser());guard();const user=result?.user;if(!user?.id)throw error('SESSION_EXPIRED');if(!owner)owner=user.id;if(user.id!==owner)throw error('OWNER_MISMATCH');return user;}
  async function secure(){guard();const c=await client();guard();const user=await own(c),assurance=unwrap(await c.auth.mfa.getAuthenticatorAssuranceLevel());guard();if(assurance?.currentLevel!=='aal2')throw error('AAL2_REQUIRED');await own(c);return {c,user};}
  async function checked(c,promise){const result=unwrap(await promise);guard();await own(c);return result;}
  function factors(data){const rows=Array.isArray(data?.all)?data.all:[...(data?.totp||[]),...(data?.phone||[])];return [...new Map(rows.filter(f=>f&&typeof f.id==='string'&&['totp','phone'].includes(f.factor_type)&&['verified','unverified'].includes(f.status)).map(f=>[f.id,{id:f.id,type:f.factor_type,status:f.status,name:String(f.friendly_name||'').slice(0,100)}])).values()];}
  async function list(c){return factors(await checked(c,c.auth.mfa.listFactors()));}
  async function available(c){const result=await capabilities();guard();await own(c);return {totp:typeof c.auth.mfa.enroll==='function',phoneUpdate:result?.phoneUpdate===true};}
  async function status(){const {c}=await secure();const rows=await list(c),caps=await available(c),user=await own(c);return {userId:owner,aal:'aal2',factors:rows,phone:{number:canonicalPhone(user.phone),confirmed:!!user.phone_confirmed_at},capabilities:caps};}
  async function enrollTotp({friendlyName}={}){const {c}=await secure(),rows=await list(c);if(!rows.some(f=>f.type==='totp'&&f.status==='verified'))throw error('AAL2_REQUIRED');if(rows.length>=10)throw error('MFA_FACTOR_LIMIT');const name=String(friendlyName||'UMBER').trim();if(!name||name.length>100)throw error('INVALID_FACTOR_NAME');await own(c);return checked(c,c.auth.mfa.enroll({factorType:'totp',friendlyName:name,issuer:'UMBER Interior Design'}));}
  async function verifyTotp({factorId,code}={}){if(typeof factorId!=='string'||!/^\d{6}$/.test(String(code||'')))throw error('INVALID_MFA_CODE');const {c}=await secure(),rows=await list(c);if(!rows.some(f=>f.id===factorId&&f.type==='totp'&&f.status==='unverified'))throw error('INVALID_FACTOR');const challenge=await checked(c,c.auth.mfa.challenge({factorId}));if(!challenge?.id)throw error('INVALID_CHALLENGE');await own(c);return checked(c,c.auth.mfa.verify({factorId,challengeId:challenge.id,code:String(code)}));}
  async function removeFactor({factorId,keepFactorId}={}){if(typeof factorId!=='string'||typeof keepFactorId!=='string'||factorId===keepFactorId)throw error('LAST_FACTOR');const {c}=await secure(),rows=await list(c),target=rows.find(f=>f.id===factorId),keep=rows.find(f=>f.id===keepFactorId&&f.type==='totp'&&f.status==='verified');if(!target||!keep)throw error('LAST_FACTOR');await own(c);return checked(c,c.auth.mfa.unenroll({factorId}));}
  async function updatePhone({phone}={}){const number=canonicalPhone(phone);if(!number)throw error('INVALID_PHONE');const {c}=await secure();if(!(await available(c)).phoneUpdate)throw error('PHONE_NOT_ENABLED');await own(c);return checked(c,c.auth.updateUser({phone:number}));}
  async function verifyPhone({phone,code}={}){const number=canonicalPhone(phone);if(!number||!/^\d{6}$/.test(String(code||'')))throw error('INVALID_PHONE_CODE');const {c}=await secure();if(!(await available(c)).phoneUpdate)throw error('PHONE_NOT_ENABLED');await own(c);return checked(c,c.auth.verifyOtp({phone:number,token:String(code),type:'phone_change'}));}
  return Object.freeze({status,enrollTotp,verifyTotp,removeFactor,updatePhone,verifyPhone});
 }
 return Object.freeze({create});
})();

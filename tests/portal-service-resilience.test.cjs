// Offline regressions: synthetic sessions only, no SDK/network or stored credentials.
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
function fixture(window,hash='#type=recovery'){
 const context=vm.createContext({window,location:{hash},URL,URLSearchParams,atob});
 vm.runInContext(fs.readFileSync(path.join(__dirname,'../portal-service.js'),'utf8'),context);
 return context.window.UMBERPortalService;
}
const auth=(stopAutoRefresh=async()=>{})=>({auth:{signOut:async()=>({error:null}),stopAutoRefresh}});
test('refresh-shutdown failure does not prevent deleting every persisted session key',async()=>{
 const removed=[];
 const S=fixture({localStorage:{removeItem:key=>removed.push('local:'+key)},sessionStorage:{removeItem:key=>removed.push('session:'+key)}});
 const result=await S.signOut(auth(async()=>{throw Error('synthetic shutdown failure');}));
 assert.equal(removed.length,6);
 assert.equal(result.localCleanupFailed,true);
 assert.equal(result.localOnly,false);
 assert.equal(S.passwordFlow(),null);
});
test('a blocked localStorage getter does not prevent sessionStorage cleanup',async()=>{
 const removed=[],window={sessionStorage:{removeItem:key=>removed.push(key)}};
 Object.defineProperty(window,'localStorage',{get(){throw Error('synthetic privacy restriction');}});
 const S=fixture(window),result=await S.signOut(auth());
 assert.deepEqual(removed,['umber-portal-session','umber-portal-session-code-verifier','umber-portal-session-user']);
 assert.equal(result.localCleanupFailed,true);
});
test('one failed removeItem does not skip the remaining keys or other store',async()=>{
 const attempted=[];
 const storage=name=>({removeItem:key=>{attempted.push(name+':'+key);if(name==='local'&&key==='umber-portal-session')throw Error('synthetic removal failure');}});
 const S=fixture({localStorage:storage('local'),sessionStorage:storage('session')});
 const result=await S.signOut(auth());
 assert.equal(attempted.length,6);
 assert.equal(result.localCleanupFailed,true);
 assert.ok(attempted.includes('session:umber-portal-session-user'));
});
test('successful local cleanup and failed remote revocation are reported separately',async()=>{
 const S=fixture({localStorage:{removeItem(){}},sessionStorage:{removeItem(){}}});
 const c=auth();c.auth.signOut=async()=>{throw Error('synthetic offline response');};
 const result=await S.signOut(c);
 assert.equal(result.localOnly,true);
 assert.equal(result.localCleanupFailed,false);
 assert.equal(S.passwordFlow(),null);
});

test('session storage is still cleared when the SDK client cannot initialize',async()=>{
 const removed=[];
 const S=fixture({localStorage:{removeItem:key=>removed.push(key)},sessionStorage:{removeItem:key=>removed.push(key)}});
 const result=await S.signOut(); // No enabled config: client() throws before importing the SDK.
 assert.equal(removed.length,6);
 assert.equal(result.localOnly,true);
 assert.equal(result.localCleanupFailed,false);
 assert.equal(S.passwordFlow(),null);
});

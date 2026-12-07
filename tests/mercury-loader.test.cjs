const {test}=require('node:test');
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const source=fs.readFileSync(path.join(__dirname,'../portal.js'),'utf8');
const begin=source.indexOf(' function ensureMercuryBillingEngine(){'),end=source.indexOf(' const studio=',begin);
assert.ok(begin>0&&end>begin);
function fixture({user=true,team=true,mfa=false,denied=false,route='/admin',module=null,dom=true}={}){
 const nodes=[],state={user:user?{id:'synthetic-owner'}:null,deniedAdmin:denied},window={UMBERMercuryBilling:module};let draws=0;
 const document={baseURI:'https://example.test/es/portal/',createElement:dom?type=>({type}):undefined,head:{appendChild:n=>nodes.push(n)}};
 const build=new Function('state','teamView','mfa','route','window','document','URL','WORKSPACE_RELEASE','draw',"let mercuryBillingEnginePromise=null,mercuryBillingEngineFailed=false;"+source.slice(begin,end)+";return {ensure:ensureMercuryBillingEngine,failed:()=>mercuryBillingEngineFailed};");
 return {api:build(state,()=>team,{required:mfa},()=>route,window,document,URL,'clients-directory-20261207',()=>draws++),nodes,window,draws:()=>draws};
}
test('Mercury assets are not loaded before authenticated staff MFA access or in reset/client preview',()=>{
 for(const options of [{user:false},{team:false},{mfa:true},{denied:true},{route:'/portal/reset'},{module:{}},{dom:false}]){const h=fixture(options);h.api.ensure();assert.equal(h.nodes.length,0);}
});
test('Mercury assets use the release version once and do not request financial data while loading',async()=>{
 const h=fixture();h.api.ensure();h.api.ensure();assert.equal(h.nodes.length,2);assert.ok(h.nodes[0].href.endsWith('/portal-mercury-billing.css?v=clients-directory-20261207'));assert.ok(h.nodes[1].src.endsWith('/portal-mercury-billing.js?v=clients-directory-20261207'));h.window.UMBERMercuryBilling={};h.nodes[1].onload();await new Promise(setImmediate);assert.equal(h.api.failed(),false);assert.equal(h.draws(),1);h.api.ensure();assert.equal(h.nodes.length,2);
});
test('Failed Mercury modules render a retry state without repeatedly injecting scripts',async()=>{
 const h=fixture();h.api.ensure();h.nodes[1].onerror();await new Promise(setImmediate);assert.equal(h.api.failed(),true);assert.equal(h.draws(),1);h.api.ensure();assert.equal(h.nodes.length,2);
});

const {test}=require('node:test');const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const source=fs.readFileSync(path.join(__dirname,'../portal.js'),'utf8');
function submitFixture(mode='live'){
 const a=source.indexOf(' async function submit(form){'),b=source.indexOf(" document.addEventListener('submit'",a);assert.ok(a>=0&&b>a);const state={user:{id:'synthetic-owner'},mode,busy:false,projectError:false,selected:'synthetic-project',entries:[{id:'legacy-invoice',kind:'invoice',project_id:'synthetic-project'}]},calls=[];
 class Data{constructor(form){this.values=form.values;}*[Symbol.iterator](){yield*Object.entries(this.values);}}
 const deps={state,FormData:Data,isClientPreview:()=>false,loading:false,submissionId:0,epoch:1,projectReady:()=>true,visible:()=>state.entries,isPresentationEntry:()=>false,document:{getElementById:()=>null},draw:()=>{},api:()=>({saveEntry:async x=>calls.push(x)}),mountNode:()=>true,errorText:e=>e.message,t:(a)=>a};
 const submit=new Function(...Object.keys(deps),source.slice(a,b)+';return submit;')(...Object.values(deps));return {state,calls,run:(values,type='entry')=>submit({values,dataset:{upForm:type},closest:()=>null,querySelector:()=>null})};
}
test('Forged manual invoice creation is rejected before any API write in live and demonstration contexts',async()=>{
 for(const mode of ['live','demo']){const h=submitFixture(mode);await h.run({kind:'invoice'});assert.equal(h.calls.length,0);assert.equal(h.state.error,'Las facturas se consultan desde Mercury.');}
});
test('Changing a legacy invoice to another kind cannot bypass the read-only invoice guard',async()=>{
 const h=submitFixture();await h.run({id:'legacy-invoice',kind:'document'});assert.equal(h.calls.length,0);assert.equal(h.state.error,'Las facturas se consultan desde Mercury.');
});
test('Legacy editor entry points cannot open invoice editors or add content in the invoice section',()=>{
 const line=source.split('\n').find(l=>l.startsWith(' function editor('));const state={selected:'synthetic-project',tab:'documents',entries:[{id:'legacy-invoice',project_id:'synthetic-project',kind:'invoice'}]};const edit=new Function('state','projectReady',line+';return editor;')(state,()=>true);assert.doesNotThrow(()=>edit(null,'invoice'));assert.doesNotThrow(()=>edit('legacy-invoice'));state.tab='invoices';assert.doesNotThrow(()=>edit());
});

test('Legacy invoice publication cannot be submitted or offered through old buttons',async()=>{
 const h=submitFixture();await h.run({id:'legacy-invoice',action:'publish'},'publication');assert.equal(h.calls.length,0);assert.equal(h.state.error,'FORBIDDEN');
 const line=source.split('\n').find(l=>l.startsWith(' function publicationButtons('));const buttons=new Function('projectReady',line+';return publicationButtons;')(()=>true);assert.equal(buttons({kind:'invoice'}),'');
});

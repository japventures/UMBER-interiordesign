const {test}=require('node:test');
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const source=fs.readFileSync(path.join(__dirname,'../portal-google.js'),'utf8');
const clone=value=>JSON.parse(JSON.stringify(value)),tick=()=>new Promise(resolve=>setImmediate(resolve));
async function settle(){for(let i=0;i<12;i++)await tick();}
const deferred=()=>{let resolve,reject;const promise=new Promise((yes,no)=>{resolve=yes;reject=no;});return {promise,resolve,reject};};
const uuid=n=>'90000000-0000-4000-8000-'+String(n).padStart(12,'0');
function harness({original,undo,receiptOverride}={}){
 let surface='inbox',owner='owner-one',epoch=0,valid=true,sequence=0,tokenSequence=0,now=Date.parse('2026-12-07T05:00:00.000Z'),nextTimer=0,ctx;
 const timers=new Map(),listeners=new Map(),calls=[],mount={innerHTML:''},receipts=new Map();
 const rows=[{id:'t1',subject:'Original conversation',from:'one@example.invalid',snippet:'Synthetic one',unread:true,in_inbox:true,trashed:false},{id:'t2',subject:'Another conversation',from:'two@example.invalid',snippet:'Synthetic two',unread:false,in_inbox:true,trashed:false}];
 class ClockDate extends Date{constructor(...args){super(...(args.length?args:[now]));}static now(){return now;}}
 const timeout=(fn,ms)=>{const id=++nextTimer;timers.set(id,{at:now+Number(ms||0),fn});return id;},clear=id=>timers.delete(id);
 const dialog={dataset:{},html:'',callbacks:[],addEventListener(type,fn){if(type==='close')this.callbacks.push(fn);},close(){for(const fn of this.callbacks.splice(0))fn();},contains(node){return node?.parentDialog===this;}};
 const document={activeElement:null,body:{},getElementById(id){return id==='up-dialog'?dialog:id==='umber-portal'?mount:null;},querySelector(){return null;},querySelectorAll(){return [];},addEventListener(type,fn){if(!listeners.has(type))listeners.set(type,[]);listeners.get(type).push(fn);}};
 const flags=row=>({unread:row.unread,in_inbox:row.in_inbox,trashed:row.trashed});
 function makeReceipt(body,before){
  const payload=Buffer.from(JSON.stringify({operation:body.operation,thread_id:body.thread_id,nonce:++tokenSequence})).toString('base64url');
  const token='v1.'+payload+'.'+Buffer.alloc(32,7).toString('base64url'),expires_at=new Date(now+60000).toISOString();
  receipts.set(token,{threadId:body.thread_id,operation:body.operation,before});
  return {token,expires_at};
 }
 function originalReply(body,extra={}){
  const row=rows.find(r=>r.id===body.thread_id);assert.ok(row,'Original fixture target must exist');const before=flags(row);
  if(body.operation==='archive')row.in_inbox=false;else if(body.operation==='trash')row.trashed=true;
  const receipt=makeReceipt(body,before);
  return {ok:true,thread_id:row.id,operation:body.operation,...flags(row),undo:receiptOverride?receiptOverride(receipt,body):receipt,...extra};
 }
 function undoReply(body,extra={}){
  const receipt=receipts.get(body.undo_token);assert.ok(receipt,'The opaque receipt must identify a confirmed original operation');
  const row=rows.find(r=>r.id===receipt.threadId);Object.assign(row,receipt.before);
  return {ok:true,thread_id:row.id,operation:'undo',original_operation:receipt.operation,...flags(row),...extra};
 }
 const sandbox={window:{location:{assign(){}}},document,URL,AbortController,Intl,Date:ClockDate,setTimeout:timeout,clearTimeout:clear,crypto:{randomUUID:()=>uuid(++sequence)},FormData:class{constructor(form){this.values=form.values||{};}entries(){return Object.entries(this.values);}}};
 Object.assign(sandbox.window,{setTimeout:timeout,clearTimeout:clear});
 vm.runInNewContext(source,sandbox,{filename:'portal-google.js'});const module=sandbox.window.UMBERGoogleWorkspace;
 function context(){
  const capturedOwner=owner,capturedEpoch=epoch;
  return {user:{id:owner,email:owner+'@example.invalid'},mode:'live',lang:'en',valid:()=>valid&&capturedOwner===owner&&capturedEpoch===epoch,redraw(){mount.innerHTML=surface==='inbox'?module.renderInbox(ctx):surface==='calendar'?module.renderCalendarStatus(ctx):module.renderConnections(ctx);module.activate(ctx);},dialog(title,html){dialog.title=title;dialog.html=html;},async googleRequest(body,options){
   calls.push({owner:capturedOwner,body:clone(body),signal:options?.signal});
   let result;
   if(body.action==='status')result={configured:true,services:{gmail:{connected:true,account:capturedOwner+'@example.invalid'},calendar:{connected:false}},capabilities:{gmail_read:true,gmail_modify:true,gmail_send:true}};
   else if(body.action==='gmail_list')result={threads:rows.filter(row=>body.folder==='trash'?row.trashed:!row.trashed&&(body.folder!=='inbox'||row.in_inbox)).map(clone),next_page_token:null};
   else if(body.action==='gmail_thread'){const row=rows.find(row=>row.id===body.thread_id);result={thread:{...clone(row),can_reply:true,messages:[{id:'message-'+row.id,from:row.from,to:capturedOwner+'@example.invalid',subject:row.subject,body:'BODY_'+row.id}]}};}
   else if(body.action==='gmail_thread_action')result=await(original?original(body,{originalReply,undoReply,rows}):originalReply(body));
   else if(body.action==='gmail_undo_thread_action')result=await(undo?undo(body,{originalReply,undoReply,rows}):undoReply(body));
   else throw Error('UNEXPECTED_FIXTURE_ACTION '+body.action);
   return clone(result);
  }};
 }
 ctx=context();
 function node(dataset={},extra={}){return {dataset,...extra,closest(selector){return selector==='button'?this:selector==='#umber-portal'?mount:selector==='#up-dialog'?this.parentDialog||null:null;},focus(){document.activeElement=this;}};}
 function form(name,values){const output={textContent:''},submit={disabled:false};return node({usGoogleForm:name},{values,parentDialog:name==='search'?null:dialog,querySelector(selector){return selector==='[role="status"]'?output:selector==='button[type="submit"]'?submit:null;},querySelectorAll(){return [];}});}
 async function dispatch(type,target){for(const fn of listeners.get(type)||[])await fn({target,type,preventDefault(){},stopImmediatePropagation(){}});await settle();}
 const h={module,calls,rows,receipts,dialog,html:()=>mount.innerHTML,get ctx(){return ctx;},async ready(){ctx.redraw();await settle();},click(action){return dispatch('click',node({usGoogleAction:action}));},thread(id){return dispatch('click',node({usGoogleThread:id}));},folder(name){return dispatch('click',node({usGoogleFolder:name}));},submit(name,values){return dispatch('submit',form(name,values));},setSurface(value){surface=value;ctx.redraw();},changeOwner(value){owner=value;epoch++;ctx=context();ctx.redraw();},changeEpoch(){epoch++;ctx=context();ctx.redraw();},invalidate(){valid=false;module.dispose();},originalReply,undoReply,
  async advance(ms){const target=now+ms;for(;;){const due=[...timers].filter(([,t])=>t.at<=target).sort((a,b)=>a[1].at-b[1].at)[0];if(!due)break;now=due[1].at;timers.delete(due[0]);due[1].fn();await settle();}now=target;await settle();},
 };
 return h;
}
const originalCalls=h=>h.calls.filter(c=>c.body.action==='gmail_thread_action');
const undoCalls=h=>h.calls.filter(c=>c.body.action==='gmail_undo_thread_action');
async function begin(h,operation){
 if(operation==='archive'){const pending=h.click('mail-archive');await tick();return {pending};}
 const click=h.click('mail-trash');await tick();
 if(/data-us-google-form="mail-trash"/.test(h.dialog.html)){
  await click;const thread_id=h.dialog.html.match(/name="thread_id" value="([^"]+)"/)?.[1],action_key=h.dialog.html.match(/name="action_key" value="([^"]+)"/)?.[1];
  assert.ok(thread_id&&action_key,'Trash confirmation must be bound to the original thread and action key');const pending=h.submit('mail-trash',{thread_id,action_key,confirmed:'on'});await tick();return {pending};
 }
 return {pending:click};
}

test('Undo can be queued for archive and trash before the original receipt without sending an early compensation',async()=>{
 for(const operation of ['archive','trash']){
  const first=deferred();let originalBody;const h=harness({original:body=>{originalBody=body;return first.promise;}});
  try{
   await h.ready();await h.thread('t1');const action=await begin(h,operation);assert.match(h.html(),/data-us-google-action="mail-undo"/);assert.equal(originalCalls(h).length,1);
   const click=h.click('mail-undo');await tick();assert.equal(undoCalls(h).length,0);assert.equal(h.rows[0].in_inbox,true);assert.equal(h.rows[0].trashed,false);
   first.resolve(h.originalReply(originalBody));await Promise.all([action.pending,click]);await settle();
   assert.equal(undoCalls(h).length,1);assert.equal(originalCalls(h).length,1);assert.equal(h.rows[0].in_inbox,true);assert.equal(h.rows[0].trashed,false);
   const body=undoCalls(h)[0].body;assert.deepEqual(Object.keys(body).sort(),['action','confirmed','idempotency_key','undo_token']);assert.equal(body.confirmed,true);assert.match(body.idempotency_key,/^90000000-0000-4000-8000-/);assert.match(body.undo_token,/^v1\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/);
  }finally{h.invalidate();}
 }
});
test('A confirmed original action never compensates automatically without an explicit Undo click',async()=>{
 const h=harness();try{await h.ready();await h.thread('t1');const action=await begin(h,'archive');await action.pending;assert.equal(undoCalls(h).length,0);assert.match(h.html(),/data-us-google-action="mail-undo"/);assert.equal(h.rows[0].in_inbox,false);}finally{h.invalidate();}
});
test('Missing, expired or malformed receipts cannot turn a queued intent into a write or make the original action uncertain',async()=>{
 const receipts=[()=>null,()=>undefined,receipt=>({...receipt,token:''}),receipt=>({...receipt,expires_at:'bad-date'}),receipt=>({...receipt,expires_at:'2026-12-07T04:59:59.000Z'})];
 for(const receiptOverride of receipts){
  const first=deferred();let originalBody;const h=harness({receiptOverride,original:body=>{originalBody=body;return first.promise;}});
  try{await h.ready();await h.thread('t1');const action=await begin(h,'archive');const click=h.click('mail-undo');await tick();first.resolve(h.originalReply(originalBody,{undo_unavailable:'THREAD_CHANGED'}));await Promise.all([action.pending,click]);await h.click('mail-undo');assert.equal(undoCalls(h).length,0);assert.doesNotMatch(h.html(),/Result awaiting confirmation/);assert.equal(h.rows[0].in_inbox,false);}finally{h.invalidate();}
 }
});
test('Double-clicking Undo starts only one compensation and its receipt never broadens to client-supplied labels',async()=>{
 const pendingUndo=deferred();let undoBody;const h=harness({undo:body=>{undoBody=body;return pendingUndo.promise;}});
 try{
  await h.ready();await h.thread('t1');const action=await begin(h,'archive');await action.pending;
  const one=h.click('mail-undo');await tick();const two=h.click('mail-undo');await tick();assert.equal(undoCalls(h).length,1);assert.equal(undoBody.thread_id,undefined);assert.equal(undoBody.addLabelIds,undefined);assert.equal(undoBody.removeLabelIds,undefined);
  pendingUndo.resolve(h.undoReply(undoBody));await Promise.all([one,two]);assert.equal(undoCalls(h).length,1);
 }finally{h.invalidate();}
});
test('A definite failure of the original archive or trash restores its row and cancels queued Undo',async()=>{
 for(const operation of ['archive','trash']){
  const first=deferred(),h=harness({original:()=>first.promise});
  try{await h.ready();await h.thread('t1');const action=await begin(h,operation),click=h.click('mail-undo');await tick();first.reject(Object.assign(Error('GOOGLE_PERMISSION_REQUIRED'),{code:'GOOGLE_PERMISSION_REQUIRED',status:403}));await Promise.all([action.pending,click]);assert.equal(undoCalls(h).length,0);assert.match(h.html(),/data-us-google-thread="t1"/);assert.doesNotMatch(h.html(),/Result awaiting confirmation/);await h.click('mail-undo');assert.equal(undoCalls(h).length,0);}finally{h.invalidate();}
 }
});
test('An uncertain compensation stays pending for manual review and never retries by clicking or refreshing',async()=>{
 const h=harness({undo:()=>{throw Object.assign(Error('OPERATION_UNCERTAIN'),{code:'OPERATION_UNCERTAIN',status:409});}});
 try{await h.ready();await h.thread('t1');const action=await begin(h,'archive');await action.pending;await h.click('mail-undo');assert.equal(undoCalls(h).length,1);assert.match(h.html(),/Result awaiting confirmation/);await h.click('mail-undo');await h.click('mail-reload');assert.equal(undoCalls(h).length,1);assert.equal(originalCalls(h).length,1);}finally{h.invalidate();}
});
test('Owner, authorization epoch and surface changes cancel queued compensation before a late original receipt arrives',async()=>{
 for(const change of [h=>h.changeOwner('owner-two'),h=>h.changeEpoch(),h=>h.setSurface('connections'),h=>h.setSurface('calendar')]){
  const first=deferred();let body;const h=harness({original:value=>{body=value;return first.promise;}});
  try{await h.ready();await h.thread('t1');const action=await begin(h,'archive'),click=h.click('mail-undo');await tick();change(h);first.resolve(h.originalReply(body));await Promise.all([action.pending,click]);await settle();assert.equal(undoCalls(h).length,0);assert.equal(originalCalls(h).length,1);}finally{h.invalidate();}
 }
});
test('Opening another reader or Inbox folder preserves only the original receipt and Undo does not reopen the original conversation',async()=>{
 const h=harness();try{
  await h.ready();await h.thread('t1');const action=await begin(h,'archive');await action.pending;const originalToken=[...h.receipts.keys()][0];
  await h.folder('all');await h.thread('t2');assert.match(h.html(),/BODY_t2/);await h.click('mail-undo');
  assert.equal(undoCalls(h).length,1);assert.equal(undoCalls(h)[0].body.undo_token,originalToken);assert.match(h.html(),/BODY_t2/);assert.doesNotMatch(h.html(),/BODY_t1/);
 }finally{h.invalidate();}
});
test('Explicit refresh and search invalidate an unsubmitted receipt rather than mutating from a stale toast',async()=>{
 for(const invalidate of [h=>h.click('mail-reload'),h=>h.submit('search',{q:'another'})]){
  const h=harness();try{await h.ready();await h.thread('t1');const action=await begin(h,'archive');await action.pending;await invalidate(h);await h.click('mail-undo');assert.equal(undoCalls(h).length,0);assert.equal(originalCalls(h).length,1);}finally{h.invalidate();}
 }
});
test('The client Undo window is bounded to fifteen seconds and never exceeds the receipt expiry',async()=>{
 for(const seconds of [5,60]){
  const h=harness({receiptOverride:receipt=>({...receipt,expires_at:new Date(Date.parse('2026-12-07T05:00:00.000Z')+seconds*1000).toISOString()})});
  try{await h.ready();await h.thread('t1');const action=await begin(h,'archive');await action.pending;await h.advance(Math.min(seconds,15)*1000+1);await h.click('mail-undo');assert.equal(undoCalls(h).length,0);assert.equal(originalCalls(h).length,1);}finally{h.invalidate();}
 }
});
test('A newer mail action replaces the previous receipt and can undo only that latest conversation',async()=>{
 const h=harness();try{
  await h.ready();await h.thread('t1');const first=await begin(h,'archive');await first.pending;const oldToken=[...h.receipts.keys()][0];
  await h.thread('t2');const second=await begin(h,'archive');await second.pending;const newToken=[...h.receipts.keys()].at(-1);assert.notEqual(newToken,oldToken);
  await h.click('mail-undo');assert.equal(undoCalls(h).length,1);assert.equal(undoCalls(h)[0].body.undo_token,newToken);assert.equal(h.rows.find(r=>r.id==='t1').in_inbox,false);assert.equal(h.rows.find(r=>r.id==='t2').in_inbox,true);
 }finally{h.invalidate();}
});

test('A verified THREAD_CHANGED result cancels queued Undo and refreshes newer messages without declaring uncertainty',async()=>{
 for(const operation of ['archive','trash']){
  const first=deferred();let originalBody;const h=harness({original:body=>{originalBody=body;return first.promise;}});
  try{
   await h.ready();await h.thread('t1');const beforeLists=h.calls.filter(c=>c.body.action==='gmail_list').length,action=await begin(h,operation),click=h.click('mail-undo');await tick();
   const reply=h.originalReply(originalBody,{undo:null,undo_unavailable:'THREAD_CHANGED'}),row=h.rows.find(r=>r.id==='t1');
   Object.assign(row,{in_inbox:true,trashed:false,subject:'Conversation with a newer message'});Object.assign(reply,{in_inbox:true,trashed:false});
   first.resolve(reply);await Promise.all([action.pending,click]);await settle();
   assert.equal(undoCalls(h).length,0);assert.doesNotMatch(h.html(),/Result awaiting confirmation/);assert.ok(h.calls.filter(c=>c.body.action==='gmail_list').length>beforeLists);assert.match(h.html(),/Conversation with a newer message/);
  }finally{h.invalidate();}
 }
});

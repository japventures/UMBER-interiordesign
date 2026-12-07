const {test}=require('node:test');
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const source=fs.readFileSync(path.join(__dirname,'..','portal-google.js'),'utf8');
const clone=v=>JSON.parse(JSON.stringify(v)),tick=()=>new Promise(r=>setImmediate(r));
async function settle(){for(let i=0;i<9;i++)await tick();}
const configured=(calendarId='app-calendar',write=true)=>({configured:true,callback_url:'https://example.invalid/callback',services:{gmail:{connected:true,account:'ana@example.invalid'},calendar:{connected:true,account:'ana@example.invalid',calendar_id:calendarId}},capabilities:{gmail_read:true,gmail_send:true,calendar_read:true,calendar_write:write}});

function discussionFixture({id='d1',actor='staff-ana',threadId='t1',participants=['staff-ana','staff-mel'],comments=[],comments_truncated=false}={}){
 const names={'staff-ana':['Ana','ana@example.invalid'],'staff-mel':['Melissa','mel@example.invalid'],'staff-third':['Colleague','third@example.invalid']};
 return {discussion:{id,owner_id:'staff-ana',owner_name:'Ana',owner_email:'ana@example.invalid',subject:'Shared proposal',updated_at:'2026-12-06T12:00:00Z',snapshot_updated_at:'2026-12-05T18:00:00Z',is_owner:actor==='staff-ana',participants:[...new Set(participants)].map(user_id=>({user_id,name:names[user_id]?.[0]||user_id,email:names[user_id]?.[1]||'other@example.invalid'})),thread:{id:threadId,subject:'Shared proposal',can_reply:actor==='staff-ana',messages:[{id:'shared-message',from:'Client <client@example.invalid>',to:'ana@example.invalid',subject:'Shared proposal',date:'2026-12-05T18:00:00Z',body:'A shared &amp; readable &#xA0;mail body',attachment_count:0}]}},comments,comments_truncated};
}

const range={time_min:'2026-12-01T00:00:00Z',time_max:'2027-01-01T00:00:00Z'};
function harness({surface='inbox',mode='live',routes={},status=configured(),collaborationRoutes=null}={}){
 const listeners=new Map(),calls=[],collaborationCalls=[],dialogs=[],redirects=[],mount={innerHTML:''};let live=true,sequence=0,closed=0,ctx,noteDom=null;
 const dialog={dataset:{},listeners:[],html:'',addEventListener(type,f){if(type==='close')this.listeners.push(f);},close(){closed++;const list=this.listeners.splice(0);for(const f of list)f();},contains(node){return node?.parentDialog===this;}};
 const document={addEventListener(type,fn){if(!listeners.has(type))listeners.set(type,[]);listeners.get(type).push(fn);},getElementById(id){return id==='up-dialog'?dialog:id==='umber-portal'?mount:null;},body:{},activeElement:null,querySelector(selector){return selector==='[data-us-google-form="internal-comment"]'?noteDom:null;}};
 const defaults={
 status:()=>clone(status),
 gmail_list:()=>({threads:[{id:'t1',subject:'Subject <script>',from:'Client <client@example.invalid>',snippet:'<img src=x onerror=bad>',date:'2026-12-05T18:00:00Z',unread:true}],next_page_token:null}),
 gmail_thread:()=>({thread:{id:'t1',subject:'Subject <script>',can_reply:true,messages:[{id:'m1',subject:'Subject <script>',from:'Client <client@example.invalid>',to:'ana@example.invalid',date:'2026-12-05T18:00:00Z',body:'Private message <img src=x onerror=bad>',attachment_count:1}]}}),
 gmail_send:()=>({ok:true,message_id:'sent-id',thread_id:'t1'}),
 calendar_list:()=>({calendars:[{id:'primary-id',summary:'Personal',primary:true,can_edit:false},{id:'app-calendar',summary:'UMBER',primary:false,can_edit:true},{id:'shared-private',summary:'Other calendar',primary:false}],app_calendar_id:status.services?.calendar?.calendar_id}),
 calendar_events:body=>({calendar_id:body.calendar_id,events:[body.calendar_id==='primary-id'?{id:'all-day',summary:'All day',start:{date:'2026-12-07'},end:{date:'2026-12-08'},status:'confirmed',html_link:'https://calendar.google.com/calendar/event?eid=one',can_edit:false}:{id:'app-event',etag:'"version-one"',summary:'Project visit',description:'<b>literal text</b>',location:'Studio',start:{dateTime:'2026-12-07T15:00:00Z'},end:{dateTime:'2026-12-07T16:00:00Z'},status:'confirmed',can_edit:true,html_link:'https://www.google.com/calendar/event?eid=two',meet_url:'https://meet.google.com/abc-defg-hij',attendees:[]}],next_page_token:null}),
 calendar_create:()=>({ok:true,calendar:{id:'app-calendar',summary:'UMBER'}}),
 calendar_event_create:()=>({ok:true,event:{id:'new-event',meet_status:'pending'}}),
 calendar_event_update:()=>({ok:true,event:{id:'app-event'}}),
 disconnect:()=>({ok:true,disconnected:true,google_revocation_confirmed:true}),
 begin:()=>({authorization_url:'https://accounts.google.com/o/oauth2/v2/auth?state=synthetic'})
 };
 const clock={now:Date.now(),next:0,timers:new Map()};const fakeSetTimeout=(fn,delay)=>{const id=++clock.next;clock.timers.set(id,{at:clock.now+delay,fn});return id;},fakeClearTimeout=id=>clock.timers.delete(id);
 class FixtureDate extends Date{constructor(...args){super(...(args.length?args:[clock.now]));}static now(){return clock.now;}}
 const c={setTimeout:fakeSetTimeout,clearTimeout:fakeClearTimeout,window:{location:{assign(url){redirects.push(url);}}},document,URL,AbortController,Intl,Date:FixtureDate,crypto:{randomUUID(){return '00000000-0000-4000-8000-'+String(++sequence).padStart(12,'0');}},FormData:class{constructor(form){this.values=form.values;}entries(){return Object.entries(this.values).flatMap(([key,value])=>Array.isArray(value)?value.map(item=>[key,item]):[[key,value]]);}}};
 vm.runInNewContext(source,c,{filename:'portal-google.js'});const module=c.window.UMBERGoogleWorkspace;
 ctx={user:{id:'staff-ana',email:'ana@example.invalid'},mode,lang:'en',valid:()=>live,redraw(){mount.innerHTML=surface==='inbox'?module.renderInbox(ctx):surface==='calendar'?module.renderCalendarStatus(ctx):module.renderConnections(ctx);renderNoteDom();module.activate(ctx);},dialog(title,html){dialog.html=html;dialogs.push({title,html});},async googleRequest(body,options){calls.push({body:clone(body),signal:options?.signal});const fn=routes[body.action]||defaults[body.action];if(!fn)throw Error('UNEXPECTED_ACTION');const result=await fn(body,options);return clone(result);}};

 if(collaborationRoutes){const defaults={
  directory:()=>({enabled:true,members:[{user_id:'staff-ana',name:'Ana',email:'ana@example.invalid'},{user_id:'staff-mel',name:'Melissa',email:'mel@example.invalid'},{user_id:'staff-third',name:'Colleague',email:'third@example.invalid'}]}),
  ensure:body=>discussionFixture({actor:ctx.user.id,id:body.thread_id==='t2'?'d2':'d1',threadId:body.thread_id}),
  open:body=>discussionFixture({actor:ctx.user.id,id:body.discussion_id}),
  list:()=>({discussions:[{id:'d1',subject:'Shared proposal',from:'Client <client@example.invalid>',snippet:'Shared context',updated_at:'2026-12-06T12:00:00Z',unread_mentions:1}],next_cursor:null}),
  participants:body=>discussionFixture({actor:ctx.user.id,participants:['staff-ana',...body.participant_ids]}),
  comment:body=>discussionFixture({actor:ctx.user.id,id:body.discussion_id,comments:[{id:'note1',author_id:ctx.user.id,author_name:'Ana',body:body.body,mentions:body.mention_user_ids,created_at:'2026-12-06T12:00:00Z'}]})
 };ctx.collaborationRequest=async(body,options)=>{collaborationCalls.push({body:clone(body),signal:options?.signal});const fn=collaborationRoutes[body.action]||defaults[body.action];if(!fn)throw Error('UNEXPECTED_COLLABORATION_ACTION');return clone(await fn(body,options));};}
 function node(dataset={},extras={}){return {dataset,...extras,closest(selector){return selector==='button'?this:selector==='#umber-portal'?mount:selector==='#up-dialog'?this.parentDialog||null:null;}};}
 const unescape=value=>String(value||'').replace(/&quot;/g,'"').replace(/&#39;/g,"'").replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&amp;/g,'&');
 function noteAttrs(){const html=mount.innerHTML.match(/<form data-us-google-form="internal-comment"[^>]*>/)?.[0]||'';return Object.fromEntries([...html.matchAll(/data-us-mail-([a-z-]+)="([^"]*)"/g)].map(([,name,value])=>['usMail'+name.replace(/(^|-)([a-z])/g,(_,dash,c)=>c.toUpperCase()),unescape(value)]));}
 function form(name,values){const statusNode={textContent:''},submit={disabled:false},picker={innerHTML:'',hidden:true},attributes={};let field;const f=node({usGoogleForm:name,...(name==='internal-comment'?noteAttrs():{})},{values,parentDialog:['search','internal-comment'].includes(name)?null:dialog,querySelector(selector){return selector==='button[type="submit"]'?submit:selector==='[role="status"]'?statusNode:selector==='textarea[name="body"]'?field:selector==='[data-us-mail-mention-picker]'?picker:null;},statusNode,submit,picker});
  field={dataset:{},name:'body',value:String(values?.body||''),selectionStart:String(values?.body||'').length,selectionEnd:String(values?.body||'').length,style:{},scrollHeight:44,attributes,closest(selector){return selector==='[data-us-google-form="internal-comment"]'&&name==='internal-comment'?f:selector==='#umber-portal'?mount:null;},focus(){document.activeElement=field;},setSelectionRange(a,b){this.selectionStart=a;this.selectionEnd=b;},setAttribute(name,value){attributes[name]=String(value);},removeAttribute(name){delete attributes[name];}};f.field=field;return f;
 }
 function renderNoteDom(){const previous=noteDom;const text=mount.innerHTML.match(/<textarea[^>]*id="us-mail-note-input"[^>]*>([\s\S]*?)<\/textarea>/)?.[1];noteDom=text===undefined?null:form('internal-comment',{body:unescape(text)});if(previous&&document.activeElement===previous.field||document.activeElement?.portalControl)document.activeElement=document.body;}
 async function dispatch(type,target,extra={}){const event={type,target,defaultPrevented:false,...extra,preventDefault(){this.defaultPrevented=true;},stopImmediatePropagation(){}};for(const fn of listeners.get(type)||[])await fn(event);await settle();return event;}
 const h={get ctx(){return ctx;},module,calls,collaborationCalls,dialogs,redirects,dialog,html:()=>mount.innerHTML,closed:()=>closed,
 start(){ctx.redraw();},async ready(){h.start();await settle();},
 click(action,extra={}){return dispatch('click',node({usGoogleAction:action,...extra}));},
 thread(id){return dispatch('click',node({usGoogleThread:id}));},
 discussion(id){return dispatch('click',node({usMailDiscussion:id}));},mention(id){return dispatch('click',node({usMailMention:id}));},
 folder(name){return dispatch('click',node({usGoogleFolder:name}));},
 submit(name,values){return dispatch('submit',form(name,values));},
 async rawSubmit(form){await dispatch('submit',form);},form,
 get note(){return noteDom;},document,
 async input(body,caret=body.length){if(!noteDom)throw Error('No internal comment composer');const field=noteDom.field;field.value=body;field.selectionStart=field.selectionEnd=caret;field.focus();await dispatch('input',field);return field;},
 key(key,extra={}){return dispatch('keydown',noteDom?.field,{key,...extra});},keyOn(field,key,extra={}){return dispatch('keydown',field,{key,...extra});},
 caret(caret){noteDom.field.selectionStart=noteDom.field.selectionEnd=caret;return dispatch('keyup',noteDom.field,{key:'ArrowLeft'});},
 setUser(id){ctx={...ctx,user:{id,email:'second@example.invalid'}};ctx.redraw();},
 setContext(next){ctx={...ctx,...next};ctx.redraw();},
 setSurface(value){surface=value;ctx.redraw();},async advance(ms){const target=clock.now+ms;for(;;){const due=[...clock.timers].filter(([,t])=>t.at<=target).sort((a,b)=>a[1].at-b[1].at)[0];if(!due)break;clock.now=due[1].at;clock.timers.delete(due[0]);due[1].fn();}clock.now=target;await settle();},clock,invalidate(){live=false;module.dispose();}
 };
 return h;
}

test('demo sessions never request Google or display fabricated connected mailboxes',async()=>{const h=harness({mode:'demo'});await h.ready();assert.equal(h.calls.length,0);assert.match(h.html(),/demonstration does not access email or calendars/);assert.doesNotMatch(h.html(),/ana@example.invalid/);});
test('configuration and denied-session states provide the official setup path without collecting secrets',async()=>{const h=harness({status:{configured:false,services:{}}});await h.ready();assert.match(h.html(),/GOOGLE_PORTAL_OAUTH_CLIENT/);assert.match(h.html(),/portal-google-oauth\/callback/);assert.match(h.html(),/https:\/\/console.cloud.google.com\/auth\/clients/);assert.doesNotMatch(h.html(),/type="password"/);const denied=harness({routes:{status:()=>{throw Object.assign(Error('FORBIDDEN'),{status:403});}}});await denied.ready();assert.match(denied.html(),/Ana Paula and Melissa must use their own authorized session/);});
test('mail list and message bodies render literal text without remote HTML or images',async()=>{const h=harness();await h.ready();assert.match(h.html(),/Subject &lt;script&gt;/);assert.doesNotMatch(h.html(),/<img src=x/);await h.thread('t1');assert.match(h.html(),/Private message &lt;img src=x onerror=bad&gt;/);assert.match(h.html(),/attachments/);assert.doesNotMatch(h.html(),/<img src=x/);assert.equal(h.calls.filter(c=>c.body.action==='gmail_send').length,0);});
test('Inbox search and Sent selection issue bounded read requests and clear the previous thread',async()=>{const h=harness();await h.ready();await h.thread('t1');await h.submit('search',{q:'project visit'});assert.equal(h.calls.filter(c=>c.body.action==='gmail_list').at(-1).body.q,'project visit');assert.doesNotMatch(h.html(),/Private message/);await h.folder('sent');assert.equal(h.calls.filter(c=>c.body.action==='gmail_list').at(-1).body.folder,'sent');});
test('email is sent only after recipient review and explicit confirmation with an idempotency key',async()=>{const h=harness();await h.ready();await h.click('compose');await h.submit('mail-draft',{to:'client@example.invalid',subject:'A reviewed message',body:'Please review the proposal.'});assert.match(h.dialog.html,/I reviewed the recipients/);assert.equal(h.calls.filter(c=>c.body.action==='gmail_send').length,0);await h.submit('confirm-write',{});assert.equal(h.calls.filter(c=>c.body.action==='gmail_send').length,0);await h.submit('confirm-write',{confirmed:'on'});const sent=h.calls.find(c=>c.body.action==='gmail_send').body;assert.deepEqual(sent.to,['client@example.invalid']);assert.equal(sent.confirmed,true);assert.match(sent.idempotency_key,/^00000000-0000-4000-8000-/);assert.match(h.html(),/Email sent/);});
test('failed sends stay uncertain and cannot automatically resend or open another compose operation',async()=>{let attempts=0;const h=harness({routes:{gmail_send:()=>{attempts++;throw Error('OPERATION_UNCERTAIN');}}});await h.ready();await h.click('compose');await h.submit('mail-draft',{to:'client@example.invalid',subject:'Review',body:'Draft body'});await h.submit('confirm-write',{confirmed:'on'});assert.equal(attempts,1);assert.match(h.html(),/Result awaiting confirmation/);await h.submit('confirm-write',{confirmed:'on'});await h.click('compose');assert.equal(attempts,1);await h.click('acknowledge');await h.submit('acknowledge',{confirmed:'on'});assert.doesNotMatch(h.html(),/Result awaiting confirmation/);});
test('authorization redirects only to the official Google HTTPS host',async()=>{const h=harness({status:{configured:true,services:{}}});await h.ready();await h.click('connect',{usGoogleService:'gmail'});assert.equal(h.redirects.length,1);assert.match(h.redirects[0],/^https:\/\/accounts.google.com\//);const bad=harness({status:{configured:true,services:{}},routes:{begin:()=>({authorization_url:'https://example.invalid/steal'})}});await bad.ready();await bad.click('connect',{usGoogleService:'gmail'});assert.equal(bad.redirects.length,0);assert.match(bad.html(),/Unable to start authorization/);});
test('changing identity or disposing drops private thread data and aborts a late read',async()=>{let resolve;const h=harness({routes:{gmail_thread:()=>new Promise(r=>{resolve=r;})}});await h.ready();const read=h.thread('t1');await tick();h.invalidate();resolve({thread:{id:'t1',subject:'LATE_PRIVATE',messages:[{id:'m2',body:'LATE_PRIVATE'}]}});await read;assert.ok(h.calls.find(c=>c.body.action==='gmail_thread').signal.aborted);h.setUser('staff-mel');assert.doesNotMatch(h.html(),/LATE_PRIVATE|Private message/);});
test('calendar reads only primary and app calendars and retains all-day exclusive date fields',async()=>{const h=harness({surface:'connections'});await h.ready();const rows=await h.module.refreshCalendar(h.ctx,range);assert.deepEqual(h.calls.filter(c=>c.body.action==='calendar_events').map(c=>c.body.calendar_id),['primary-id','app-calendar']);assert.equal(rows.length,2);const day=rows.find(r=>r.data.google_id==='all-day');assert.equal(day.starts_at,'2026-12-07');assert.equal(day.ends_at,'2026-12-08');assert.equal(day.visibility,'private');const calls=h.calls.length;await h.module.refreshCalendar(h.ctx,range);assert.equal(h.calls.length,calls);h.invalidate();assert.equal(h.module.calendarRows(h.ctx).length,0);});
test('connected Calendar without an app calendar can explicitly create its dedicated calendar even when write capability is false',async()=>{const h=harness({surface:'connections',status:configured(null,false)});await h.ready();h.module.newCalendarEvent(h.ctx);assert.match(h.dialog.html,/I authorize creating my UMBER calendar/);assert.equal(h.calls.filter(c=>c.body.action==='calendar_create').length,0);await h.submit('calendar-create',{confirmed:'on'});assert.equal(h.calls.filter(c=>c.body.action==='calendar_create').length,1);assert.match(h.dialog.html,/data-us-google-form="calendar-draft"/);});
test('Calendar invitation checkbox is required for attendees and the complete draft is preserved on validation errors',async()=>{const h=harness({surface:'connections'});await h.ready();h.module.newCalendarEvent(h.ctx);await h.submit('calendar-draft',{summary:'Client presentation',start:'2026-12-07T09:00',end:'2026-12-07T10:00',attendees:'client@example.invalid',description:'Keep this draft',location:'Studio'});assert.match(h.dialog.html,/To add guests, select the option/);assert.match(h.dialog.html,/Keep this draft/);assert.match(h.dialog.html,/value="2026-12-07T09:00"/);assert.equal(h.calls.filter(c=>c.body.action==='calendar_event_create').length,0);});
test('Google event creation reviews Houston instants and sends invitations only after explicit user confirmation',async()=>{const h=harness({surface:'connections'});await h.ready();h.module.newCalendarEvent(h.ctx);await h.submit('calendar-draft',{summary:'Client presentation',start:'2026-12-07T09:00',end:'2026-12-07T10:00',attendees:'client@example.invalid',send_invitations:'on',make_meet:'on',description:'Plans',location:'Studio'});assert.match(h.dialog.html,/Will be sent after confirmation/);assert.equal(h.calls.filter(c=>c.body.action==='calendar_event_create').length,0);await h.submit('confirm-write',{confirmed:'on'});const sent=h.calls.find(c=>c.body.action==='calendar_event_create').body;assert.equal(sent.event.start,'2026-12-07T15:00:00.000Z');assert.equal(sent.event.end,'2026-12-07T16:00:00.000Z');assert.equal(sent.event.send_invitations,true);assert.equal(sent.event.make_meet,true);assert.equal(sent.confirmed,true);});
test('calendar details expose only safe provider links and keep personal calendars read-only',async()=>{const h=harness({surface:'connections'});await h.ready();const rows=await h.module.refreshCalendar(h.ctx,range);h.module.openCalendarEvent(h.ctx,rows.find(r=>r.data.google_id==='all-day').id);assert.doesNotMatch(h.dialog.html,/data-us-google-action="calendar-edit"/);h.module.openCalendarEvent(h.ctx,rows.find(r=>r.data.google_id==='app-event').id);assert.match(h.dialog.html,/Edit in UMBER/);assert.match(h.dialog.html,/https:\/\/meet.google.com\/abc-defg-hij/);assert.match(h.dialog.html,/&lt;b&gt;literal text&lt;\/b&gt;/);});
test('disconnect clears both personal services and their private cached data only after explicit confirmation',async()=>{const h=harness();await h.ready();await h.thread('t1');await h.click('disconnect');assert.equal(h.calls.filter(c=>c.body.action==='disconnect').length,0);await h.submit('disconnect',{confirmed:'on'});assert.equal(h.calls.filter(c=>c.body.action==='disconnect').length,1);assert.doesNotMatch(h.html(),/Private message/);assert.match(h.html(),/Google disconnected/);});

test('a calendar continuation waiting on status never starts reads for a replacement owner',async()=>{let release,checks=0;const h=harness({surface:'connections',routes:{status:()=>++checks===1?new Promise(resolve=>{release=resolve;}):configured()}});h.start();const old=h.module.refreshCalendar(h.ctx,range);await tick();h.setUser('staff-mel');await settle();release(configured());const rows=await old;await settle();assert.equal(rows.length,0);assert.equal(h.calls.filter(c=>['calendar_list','calendar_events'].includes(c.body.action)).length,0);assert.equal(checks,2);});
test('a stale status at the same owner retries in the new authorized epoch without continuing the old calendar read',async()=>{let release,checks=0,epoch=0;const h=harness({surface:'connections',routes:{status:()=>++checks===1?new Promise(resolve=>{release=resolve;}):configured()}});h.ctx.valid=()=>epoch===0;h.start();const old=h.module.refreshCalendar(h.ctx,range);await tick();epoch=1;h.setContext({valid:()=>epoch===1});release(configured());const rows=await old;await settle();assert.equal(rows.length,0);assert.equal(checks,2);assert.equal(h.calls.filter(c=>['calendar_list','calendar_events'].includes(c.body.action)).length,0);assert.match(h.html(),/Connected/);});

test('Reply selects the latest external sender when the most recent message was sent by the owner',async()=>{const h=harness({routes:{gmail_thread:()=>({thread:{id:'t1',subject:'Conversation',can_reply:true,messages:[{id:'m1',from:'Client <client@example.invalid>',to:'ana@example.invalid',body:'Original question'},{id:'m2',from:'UMBER <ana@example.invalid>',to:'client@example.invalid',body:'Owner reply'}]}})}});await h.ready();await h.thread('t1');await h.click('reply');assert.match(h.dialog.html,/name="to" type="text" value="client@example.invalid"/);assert.doesNotMatch(h.dialog.html,/name="to" type="text" value="ana@example.invalid"/);assert.equal(h.calls.filter(c=>c.body.action==='gmail_send').length,0);});
test('Reply to a sent-only thread uses one unambiguous recipient without implicit reply-all',async()=>{const h=harness({routes:{gmail_thread:()=>({thread:{id:'t1',subject:'Sent only',can_reply:true,messages:[{id:'m1',from:'ana@example.invalid',to:'Client <client@example.invalid>',body:'Sent email'}]}})}});await h.ready();await h.thread('t1');await h.click('reply');assert.match(h.dialog.html,/name="to" type="text" value="client@example.invalid"/);});
test('Reply leaves the recipient for review when a sent-only thread has multiple recipients',async()=>{const h=harness({routes:{gmail_thread:()=>({thread:{id:'t1',subject:'Sent to several',can_reply:true,messages:[{id:'m1',from:'ana@example.invalid',to:'Client <client@example.invalid>, Other <other@example.invalid>',body:'Sent email'}]}})}});await h.ready();await h.thread('t1');await h.click('reply');assert.match(h.dialog.html,/name="to" type="text" value="" required/);assert.equal(h.calls.filter(c=>c.body.action==='gmail_send').length,0);});

test('provider events beyond the editable field caps remain read-only instead of truncating saved details',async()=>{const cases=[{summary:'s'.repeat(201)},{description:'d'.repeat(2001)},{location:'l'.repeat(501)},{attendees:Array.from({length:21},(_,i)=>({email:'guest'+i+'@example.invalid'}))}];for(const excess of cases){const h=harness({surface:'connections',routes:{calendar_events:body=>({events:body.calendar_id==='app-calendar'?[{id:'large-event',etag:'v1',summary:'Title',description:'Description',location:'Studio',start:{dateTime:'2026-12-07T15:00:00Z'},end:{dateTime:'2026-12-07T16:00:00Z'},attendees:[],can_edit:true,html_link:'https://www.google.com/calendar/event?eid=large',...excess}]:[]})}});await h.ready();const rows=await h.module.refreshCalendar(h.ctx,range);assert.equal(rows.length,1);assert.equal(rows[0].data.can_edit,false);h.module.openCalendarEvent(h.ctx,rows[0].id);assert.doesNotMatch(h.dialog.html,/data-us-google-action="calendar-edit"/);assert.match(h.dialog.html,/Open in Google Calendar/);assert.equal(h.calls.filter(c=>c.body.action==='calendar_event_update').length,0);}});
test('an app event at the supported field caps remains editable without trimming its draft',async()=>{const h=harness({surface:'connections',routes:{calendar_events:body=>({events:body.calendar_id==='app-calendar'?[{id:'full-event',etag:'v1',summary:'s'.repeat(200),description:'d'.repeat(2000),location:'l'.repeat(500),start:{dateTime:'2026-12-07T15:00:00Z'},end:{dateTime:'2026-12-07T16:00:00Z'},attendees:Array.from({length:20},(_,i)=>({email:'guest'+i+'@example.invalid'})),can_edit:true}]:[]})}});await h.ready();const [row]=await h.module.refreshCalendar(h.ctx,range);assert.equal(row.data.can_edit,true);h.module.openCalendarEvent(h.ctx,row.id);await h.click('calendar-edit',{usGoogleEvent:row.id});assert.match(h.dialog.html,new RegExp('d{2000}'));assert.match(h.dialog.html,/guest19@example.invalid/);});

test('pending server installation is explicit and cannot begin authorization or read Google data',async()=>{const h=harness({status:{server_ready:false,configured:false,services:{gmail:{connected:false},calendar:{connected:false}}}});await h.ready();assert.match(h.html(),/The server connector installation is still pending. Accounts cannot be connected yet./);assert.match(h.html(),/data-us-google-service="gmail" disabled/);assert.match(h.html(),/portal-google-oauth\/callback/);await h.click('connect',{usGoogleService:'gmail'});const rows=await h.module.refreshCalendar(h.ctx,range);assert.equal(rows.length,0);assert.equal(h.calls.filter(c=>c.body.action!=='status').length,0);assert.equal(h.redirects.length,0);});

test('connected account label reads only the same authorized owner status without provider requests',async()=>{
 const status=configured();status.services.gmail.account='mail-owner@example.invalid';status.services.calendar.account='calendar-owner@example.invalid';
 const h=harness({surface:'connections',status});await h.ready();const before=h.calls.length;
 assert.equal(h.module.connectedAccount(h.ctx,'calendar'),'calendar-owner@example.invalid');
 assert.equal(h.module.connectedAccount(h.ctx,'gmail'),'mail-owner@example.invalid');
 assert.equal(h.module.connectedAccount(h.ctx,'drive'),'');
 assert.equal(h.module.connectedAccount({...h.ctx,user:{id:'different-owner'}},'calendar'),'');
 assert.equal(h.module.connectedAccount({...h.ctx,valid:()=>false},'calendar'),'');
 assert.equal(h.module.connectedAccount({...h.ctx,mode:'demo'},'calendar'),'');
 assert.equal(h.calls.length,before);h.invalidate();assert.equal(h.module.connectedAccount(h.ctx,'calendar'),'');
});
test('connected account label omits disconnected services and clears the previous owner while new status loads',async()=>{
 const status=configured();status.services.calendar={connected:false,account:'stale-account@example.invalid'};
 const disconnected=harness({surface:'connections',status});await disconnected.ready();assert.equal(disconnected.module.connectedAccount(disconnected.ctx,'calendar'),'');
 let release,checks=0;const h=harness({surface:'connections',routes:{status:()=>++checks===1?configured():new Promise(resolve=>{release=resolve;})}});
 await h.ready();const original=h.ctx;assert.equal(h.module.connectedAccount(original,'calendar'),'ana@example.invalid');
 h.setUser('staff-mel');await settle();assert.equal(h.module.connectedAccount(h.ctx,'calendar'),'');assert.equal(h.module.connectedAccount(original,'calendar'),'');
 const second=configured();second.services.calendar.account='mel@example.invalid';release(second);await settle();
 assert.equal(h.module.connectedAccount(h.ctx,'calendar'),'mel@example.invalid');assert.equal(h.module.connectedAccount(original,'calendar'),'');h.invalidate();disconnected.invalidate();
});

test('calendar omits connection controls while Settings retains the existing management card',async()=>{
 const h=harness({surface:'calendar'});await h.ready();
 assert.equal(h.html(),'');assert.deepEqual(h.calls.map(c=>c.body.action),['status']);
 assert.equal(h.module.connectedAccount(h.ctx,'calendar'),'ana@example.invalid');
 h.setSurface('connections');assert.match(h.html(),/data-us-google-action="disconnect"/);assert.match(h.html(),/data-us-google-action="calendar-new"/);
 h.setSurface('calendar');assert.equal(h.html(),'');h.invalidate();
});
test('calendar still displays event loading failures and a retry without the management card',async()=>{
 const h=harness({surface:'calendar',routes:{calendar_list:()=>{throw Error('TEMPORARY_PROVIDER_FAILURE');}}});await h.ready();await h.module.refreshCalendar(h.ctx,range);await settle();
 assert.match(h.html(),/Unable to load your Google events/);assert.match(h.html(),/data-us-google-action="calendar-reload"/);
 assert.doesNotMatch(h.html(),/data-us-google-action="(?:connect|disconnect|calendar-new)"/);h.invalidate();
});
test('calendar preserves uncertain operation feedback after removing its connection card',async()=>{
 let attempts=0;const h=harness({surface:'calendar',routes:{calendar_event_create:()=>{attempts++;throw Error('OPERATION_UNCERTAIN');}}});await h.ready();h.module.newCalendarEvent(h.ctx);
 await h.submit('calendar-draft',{summary:'Synthetic review',start:'2026-12-07T09:00',end:'2026-12-07T10:00',attendees:'',description:'Synthetic data',location:'QA'});
 await h.submit('confirm-write',{confirmed:'on'});assert.equal(attempts,1);assert.match(h.html(),/Result awaiting confirmation/);assert.match(h.html(),/data-us-google-action="acknowledge"/);
 assert.doesNotMatch(h.html(),/data-us-google-action="(?:connect|disconnect|calendar-new)"/);await h.submit('confirm-write',{confirmed:'on'});assert.equal(attempts,1);h.invalidate();
});

test('Calendar guest suggestions are optional and keep manual vendor addresses for explicit invitation review',async()=>{
 const h=harness({surface:'calendar'});h.setContext({guestSuggestions:[{email:'client@example.invalid',label:'Client <one>'},{email:'team@example.invalid',label:'Teammate'},{email:'CLIENT@example.invalid',label:'Duplicate'},{email:'invalid',label:'Invalid'}]});await h.ready();
 h.module.newCalendarEvent(h.ctx);assert.match(h.dialog.html,/type="email" multiple list="us-google-guest-suggestions"/);assert.match(h.dialog.html,/name="attendees"[^>]*value=""/);assert.match(h.dialog.html,/Client &lt;one&gt;/);assert.match(h.dialog.html,/value="team@example.invalid"/);assert.doesNotMatch(h.dialog.html,/value="CLIENT@example.invalid"|value="invalid"/);
 await h.submit('calendar-draft',{summary:'Design review',start:'2026-12-07T09:00',end:'2026-12-07T10:00',attendees:'client@example.invalid, team@example.invalid, vendor@example.invalid',send_invitations:'on',make_meet:'on',description:'Draft stays private until review',location:'Studio'});
 assert.match(h.dialog.html,/client@example.invalid, team@example.invalid, vendor@example.invalid/);assert.equal(h.calls.filter(c=>c.body.action==='calendar_event_create').length,0);
 await h.submit('confirm-write',{confirmed:'on'});const sent=h.calls.find(c=>c.body.action==='calendar_event_create').body;
 assert.deepEqual(sent.event.attendees,['client@example.invalid','team@example.invalid','vendor@example.invalid']);assert.equal(sent.event.send_invitations,true);assert.equal(sent.event.make_meet,true);assert.equal(sent.confirmed,true);h.invalidate();
});
test('Adding invited addresses still preserves the full draft when sending invitations has not been selected',async()=>{
 const h=harness({surface:'calendar'});await h.ready();h.module.newCalendarEvent(h.ctx);
 await h.submit('calendar-draft',{summary:'Keep this appointment',start:'2026-12-07T09:00',end:'2026-12-07T10:00',attendees:'vendor@example.invalid',description:'Keep the meeting notes',location:'Supplier showroom'});
 assert.match(h.dialog.html,/To add guests, select the option/);assert.match(h.dialog.html,/value="Keep this appointment"/);assert.match(h.dialog.html,/value="vendor@example.invalid"/);assert.match(h.dialog.html,/value="2026-12-07T09:00"/);assert.match(h.dialog.html,/Keep the meeting notes/);assert.equal(h.calls.filter(c=>c.body.action==='calendar_event_create').length,0);h.invalidate();
});


test('Inbox separates external email from persisted internal comments and mentions without sending email',async()=>{
 const h=harness({collaborationRoutes:{}});await h.ready();await h.thread('t1');
 assert.match(h.html(),/External email/);assert.match(h.html(),/Internal discussion/);assert.match(h.html(),/Reply by email/);assert.match(h.html(),/class="us-mail-note-input"/);assert.doesNotMatch(h.html(),/Post internal comment/);
 assert.deepEqual(h.collaborationCalls.filter(c=>c.body.action==='ensure').map(c=>c.body.thread_id),['t1']);
 await h.mention('staff-mel');await h.submit('internal-comment',{body:'@Melissa Please review the layout.'});
 const request=h.collaborationCalls.find(c=>c.body.action==='comment').body;assert.equal(request.discussion_id,'d1');assert.deepEqual(request.mention_user_ids,['staff-mel']);assert.match(request.client_request_id,/^00000000-/);
 assert.match(h.html(),/Internal comment posted. No email was sent/);assert.match(h.html(),/Please review the layout/);assert.equal(h.calls.filter(c=>c.body.action==='gmail_send').length,0);
});
test('Sharing a conversation requires owner participant confirmation and does not grant or email the mailbox',async()=>{
 const h=harness({collaborationRoutes:{}});await h.ready();await h.thread('t1');await h.click('mail-participants');
 assert.match(h.dialog.html,/does not share the rest of your mailbox/);assert.match(h.dialog.html,/name="discussion_id" value="d1"/);
 await h.submit('mail-participants',{discussion_id:'d1',participant_ids:['staff-mel']});assert.equal(h.collaborationCalls.filter(c=>c.body.action==='participants').length,0);
 await h.submit('mail-participants',{discussion_id:'d1',participant_ids:['staff-mel','staff-third'],confirmed:'on'});
 assert.deepEqual(h.collaborationCalls.find(c=>c.body.action==='participants').body,{action:'participants',discussion_id:'d1',participant_ids:['staff-mel','staff-third'],confirmed:true});
 assert.equal(h.calls.filter(c=>c.body.action==='gmail_send').length,0);
});
test('Staff without Gmail can read an explicitly shared snapshot and post notes but cannot reply externally',async()=>{
 const h=harness({routes:{status:()=>{throw Object.assign(Error('TEAM_ACCESS_REQUIRED'),{status:403});}},collaborationRoutes:{}});h.setUser('staff-mel');await h.ready();
 assert.match(h.html(),/Shared conversations/);await h.folder('shared');await h.discussion('d1');assert.match(h.html(),/Read-only shared copy/);assert.match(h.html(),/A shared &amp; readable  mail body/);assert.doesNotMatch(h.html(),/>Reply by email</);
 const before=h.calls.length;await h.click('reply');assert.equal(h.calls.length,before);await h.submit('internal-comment',{body:'Internal note by collaborator'});assert.match(h.html(),/Internal note by collaborator/);assert.equal(h.calls.filter(c=>c.body.action==='gmail_thread'||c.body.action==='gmail_send').length,0);
});
test('A failed internal save retains its draft and reuses the same idempotency key only after explicit retry',async()=>{
 let attempts=0;const h=harness({collaborationRoutes:{comment:body=>{attempts++;if(attempts===1)throw Error('TEMPORARY_FAILURE');return discussionFixture({comments:[{id:'retry-note',author_id:'staff-ana',author_name:'Ana',body:body.body,mentions:[],created_at:'2026-12-06T12:00:00Z'}]});}}});await h.ready();await h.thread('t1');await h.submit('internal-comment',{body:'Keep this private draft'});
 assert.match(h.html(),/Keep this private draft/);assert.match(h.html(),/Your draft is preserved/);assert.equal(attempts,1);await settle();assert.equal(attempts,1);
 await h.submit('internal-comment',{body:'Keep this private draft'});assert.equal(attempts,2);const sent=h.collaborationCalls.filter(c=>c.body.action==='comment');assert.equal(sent[0].body.client_request_id,sent[1].body.client_request_id);assert.equal(h.calls.filter(c=>c.body.action==='gmail_send').length,0);
});
test('A late note response cannot replace another thread wall and owner changes discard discussion state',async()=>{
 let release;const h=harness({routes:{gmail_list:()=>({threads:[{id:'t1',subject:'One'},{id:'t2',subject:'Two'}]}),gmail_thread:body=>({thread:{id:body.thread_id,subject:body.thread_id,messages:[]}})},collaborationRoutes:{comment:body=>new Promise(resolve=>{release=()=>resolve(discussionFixture({id:'d1',comments:[{id:'late',body:body.body,author_id:'staff-ana',author_name:'Ana'}]}));})}});
 await h.ready();await h.thread('t1');const pending=h.submit('internal-comment',{body:'Old thread note'});await tick();await h.thread('t2');assert.equal(typeof release,'function');release();await pending;
 assert.doesNotMatch(h.html(),/Old thread note/);h.setUser('staff-mel');await settle();assert.doesNotMatch(h.html(),/Old thread note|name="discussion_id" value="d1"/);h.invalidate();
});
test('Revoked shared access clears the displayed snapshot and notes while keeping personal mail untouched',async()=>{
 const h=harness({collaborationRoutes:{comment:()=>{throw Object.assign(Error('DISCUSSION_NOT_FOUND'),{status:404});}}});h.setUser('staff-mel');await h.ready();await h.folder('shared');await h.discussion('d1');assert.match(h.html(),/A shared/);await h.submit('internal-comment',{body:'A note after access changed'});
 assert.doesNotMatch(h.html(),/A shared &amp; readable|A note after access changed/);assert.match(h.html(),/no longer have access/);assert.equal(h.calls.filter(c=>c.body.action==='gmail_send').length,0);
});
test('Only current discussion participants can be mentioned and shared snapshot timestamp is distinct from note updates',async()=>{
 const h=harness({collaborationRoutes:{ensure:()=>discussionFixture({comments_truncated:true})}});await h.ready();await h.thread('t1');await h.mention('staff-third');await h.submit('internal-comment',{body:'No implicit new participant'});
 assert.deepEqual(h.collaborationCalls.find(c=>c.body.action==='comment').body.mention_user_ids,[]);assert.equal(h.collaborationCalls.filter(c=>c.body.action==='participants').length,0);
 assert.match(h.html(),/Internal comment posted/);await h.folder('mentions');await h.discussion('d1');assert.match(h.html(),/Shared email last updated/);assert.match(h.html(),/Dec 5, 2026/);
});

test('A shared response must match the requested discussion and temporary open failures remain retryable',async()=>{
 let reads=0;const h=harness({collaborationRoutes:{open:()=>discussionFixture({actor:'staff-mel',id:++reads===1?'unexpected-discussion':'d1'})}});
 h.setUser('staff-mel');await h.ready();await h.folder('shared');await h.discussion('d1');assert.doesNotMatch(h.html(),/A shared &amp; readable/);assert.match(h.html(),/Retry conversation/);
 await h.click('wall-reload');assert.match(h.html(),/Read-only shared copy/);assert.match(h.html(),/A shared &amp; readable/);h.invalidate();
});
test('Global mailbox refresh reloads comments while preserving an internal draft and explicit mentions',async()=>{
 const h=harness({collaborationRoutes:{}});await h.ready();await h.thread('t1');assert.doesNotMatch(h.html(),/>Refresh comments</);await h.mention('staff-mel');assert.match(h.note.field.value,/@Melissa/);
 await h.click('mail-reload');assert.equal(h.collaborationCalls.filter(c=>c.body.action==='ensure').length,2);assert.match(h.html(),/@Melissa/);
 await h.submit('internal-comment',{body:'@Melissa Draft after refresh'});assert.deepEqual(h.collaborationCalls.find(c=>c.body.action==='comment').body.mention_user_ids,['staff-mel']);assert.equal(h.calls.filter(c=>c.body.action==='gmail_send').length,0);h.invalidate();
});
test('Shared list session loss clears the snapshot and internal drafts without an automatic retry loop',async()=>{
 let lists=0;const h=harness({collaborationRoutes:{list:()=>{if(++lists>1)throw Object.assign(Error('SESSION_EXPIRED'),{status:401});return {discussions:[{id:'d1',subject:'Shared proposal'}]};}}});
 h.setUser('staff-mel');await h.ready();await h.folder('shared');await h.discussion('d1');assert.match(h.html(),/A shared/);await h.click('shared-reload');
 assert.doesNotMatch(h.html(),/A shared &amp; readable|Read-only shared copy/);assert.match(h.html(),/no longer have access to internal discussions/);await settle();assert.equal(lists,2);h.invalidate();
});
test('Losing internal access also clears the wall on an owned mail while preserving the separate email reader',async()=>{
 const h=harness({collaborationRoutes:{ensure:()=>discussionFixture({comments:[{id:'old-note',author_id:'staff-mel',author_name:'Melissa',body:'Old internal context',mentions:[],created_at:'2026-12-06T12:00:00Z'}]}),comment:()=>{throw Object.assign(Error('MFA_REQUIRED'),{status:403});}}});
 await h.ready();await h.thread('t1');assert.match(h.html(),/Old internal context/);await h.submit('internal-comment',{body:'Unsent internal note'});
 assert.doesNotMatch(h.html(),/Old internal context|Unsent internal note/);assert.match(h.html(),/Private message/);assert.match(h.html(),/no longer have access to internal discussions/);assert.equal(h.calls.filter(c=>c.body.action==='gmail_send').length,0);h.invalidate();
});

test('Participant update session loss closes its own dialog and clears the wall without emailing anyone',async()=>{
 const h=harness({collaborationRoutes:{ensure:()=>discussionFixture({comments:[{id:'old-note',author_id:'staff-mel',author_name:'Melissa',body:'Private prior discussion',mentions:[]}]}),participants:()=>{throw Object.assign(Error('MFA_REQUIRED'),{status:403});}}});await h.ready();await h.thread('t1');await h.click('mail-participants');const before=h.closed();
 await h.submit('mail-participants',{discussion_id:'d1',participant_ids:['staff-mel'],confirmed:'on'});assert.ok(h.closed()>before);assert.doesNotMatch(h.html(),/Private prior discussion/);assert.match(h.html(),/no longer have access to internal discussions/);assert.equal(h.calls.filter(c=>c.body.action==='gmail_send').length,0);h.invalidate();
});

test('An owner without Gmail can open Shared conversations and revoke participants from the read-only copy',async()=>{
 const h=harness({status:{configured:true,services:{}},collaborationRoutes:{}});await h.ready();assert.match(h.html(),/Shared conversations/);
 await h.folder('shared');await h.discussion('d1');assert.match(h.html(),/Read-only shared copy/);assert.match(h.html(),/data-us-google-action="mail-participants"/);assert.doesNotMatch(h.html(),/>Reply by email</);
 await h.click('mail-participants');assert.match(h.dialog.html,/name="discussion_id" value="d1"/);await h.submit('mail-participants',{discussion_id:'d1',participant_ids:[],confirmed:'on'});
 const changed=h.collaborationCalls.find(c=>c.body.action==='participants');assert.deepEqual(changed.body.participant_ids,[]);assert.match(h.html(),/Participants updated/);
 assert.equal(h.calls.filter(c=>c.body.action==='gmail_thread'||c.body.action==='gmail_send').length,0);h.invalidate();
});


// Gmail mailbox actions use synthetic provider state; no live network is available.
const modifyStatus=()=>{const s=configured();s.capabilities.gmail_modify=true;return s;};
const actionReply=(body,flags={})=>({ok:true,thread_id:body.thread_id,operation:body.operation,unread:body.operation!=='mark_read',in_inbox:!['archive','restore'].includes(body.operation),trashed:body.operation==='trash',...(['archive','trash'].includes(body.operation)?{undo:{token:'v1.'+body.idempotency_key.replace(/-/g,'')+'.fixture',expires_at:new Date(Date.now()+60000).toISOString()}}:{}),...flags});
function actionHarness({routes={},...options}={}){
 return harness({status:modifyStatus(),...options,routes:{
  gmail_list:()=>({threads:[{id:'t1',subject:'First message',from:'First <first@example.invalid>',snippet:'First snippet',unread:true,in_inbox:true,trashed:false},{id:'t2',subject:'Second message',from:'Second <second@example.invalid>',snippet:'Second snippet',unread:false,in_inbox:true,trashed:false}],next_page_token:null}),
  gmail_thread:body=>({thread:{id:body.thread_id,subject:body.thread_id==='t1'?'First message':'Second message',unread:body.thread_id==='t1',in_inbox:true,trashed:false,can_reply:true,messages:[{id:'m-'+body.thread_id,from:'Client <client@example.invalid>',to:'ana@example.invalid',body:'BODY_'+body.thread_id,attachment_count:0}]}}),
  gmail_thread_action:body=>actionReply(body),...routes
 }});
}
function trashValues(h){return {thread_id:h.dialog.html.match(/name="thread_id" value="([^"]+)"/)[1],action_key:h.dialog.html.match(/name="action_key" value="([^"]+)"/)[1],confirmed:'on'};}
test('mail action toolbar and unread marker render without modifying a thread on open',async()=>{
 const h=actionHarness();await h.ready();await h.thread('t1');
 assert.match(h.html(),/role="toolbar" aria-label="Conversation actions"/);
 for(const action of ['mail-archive','mail-mark-read','mail-trash','mail-menu'])assert.match(h.html(),new RegExp('data-us-google-action="'+action+'"'));
 assert.match(h.html(),/us-google-thread is-unread is-selected/);assert.match(h.html(),/us-mail-unread-marker/);
 assert.equal(h.calls.filter(c=>c.body.action==='gmail_thread_action').length,0);
 await h.click('mail-menu');assert.match(h.html(),/role="menu"/);assert.match(h.html(),/role="menuitem".*Open Gmail/);
 assert.doesNotMatch(h.html(),/Ask AI|Merge|Resend|mail-delete/);
 await h.click('reply');assert.doesNotMatch(h.html(),/role="menu"/);assert.match(h.dialog.html,/data-us-google-form="mail-draft"/);
});
test('read and unread are explicit confirmed idempotent actions and update flags only after success',async()=>{
 const h=actionHarness();await h.ready();await h.thread('t1');await h.click('mail-mark-read');
 let writes=h.calls.filter(c=>c.body.action==='gmail_thread_action');assert.equal(writes.length,1);
 assert.equal(writes[0].body.operation,'mark_read');assert.equal(writes[0].body.confirmed,true);assert.equal(writes[0].body.thread_id,'t1');assert.match(writes[0].body.idempotency_key,/^00000000-0000-4000-8000-/);
 assert.match(h.html(),/data-us-google-thread="t1"/);assert.match(h.html(),/data-us-google-action="mail-mark-unread"/);assert.doesNotMatch(h.html(),/class="us-google-thread is-unread is-selected"/);
 await h.click('mail-mark-unread');writes=h.calls.filter(c=>c.body.action==='gmail_thread_action');assert.equal(writes.length,2);assert.notEqual(writes[0].body.idempotency_key,writes[1].body.idempotency_key);assert.match(h.html(),/class="us-google-thread is-unread is-selected"/);
 assert.equal(h.calls.filter(c=>c.body.action==='gmail_send').length,0);
});
test('archive removes only the Inbox row and never removes an archived item from All mail',async()=>{
 const h=actionHarness();await h.ready();await h.thread('t1');await h.click('mail-archive');
 assert.doesNotMatch(h.html(),/data-us-google-thread="t1"|BODY_t1/);assert.match(h.html(),/data-us-google-thread="t2"/);
 await h.folder('all');assert.equal(h.calls.filter(c=>c.body.action==='gmail_list').at(-1).body.folder,'all');await h.thread('t1');await h.click('mail-archive');assert.match(h.html(),/data-us-google-thread="t1"/);assert.match(h.html(),/BODY_t1/);
});
test('Trash requires its own bound confirmation and offers a reversible restore route',async()=>{
 const h=actionHarness();await h.ready();await h.thread('t1');await h.click('mail-trash');
 assert.equal(h.calls.filter(c=>c.body.action==='gmail_thread_action').length,0);assert.match(h.dialog.html,/Shared copies and internal comments remain/);
 const values=trashValues(h);await h.submit('mail-trash',{...values,confirmed:''});assert.equal(h.calls.filter(c=>c.body.action==='gmail_thread_action').length,0);
 await h.submit('mail-trash',values);const write=h.calls.find(c=>c.body.action==='gmail_thread_action').body;assert.equal(write.operation,'trash');assert.equal(write.confirmed,true);assert.doesNotMatch(h.html(),/data-us-google-thread="t1"|BODY_t1/);assert.doesNotMatch(h.html(),/Moved to trash:|class="us-google-notice"/);
});
test('a stale Trash confirmation cannot trash a different reader or a new owner',async()=>{
 const h=actionHarness();await h.ready();await h.thread('t1');await h.click('mail-trash');const values=trashValues(h),form=h.form('mail-trash',values);
 await h.thread('t2');await h.rawSubmit(form);assert.equal(h.calls.filter(c=>c.body.action==='gmail_thread_action').length,0);assert.match(h.html(),/BODY_t2/);
 await h.click('mail-trash');const second=h.form('mail-trash',trashValues(h));h.setUser('staff-mel');await h.rawSubmit(second);assert.equal(h.calls.filter(c=>c.body.action==='gmail_thread_action').length,0);
});
test('restore removes the row from Trash without claiming it was moved to Inbox',async()=>{
 const h=actionHarness({routes:{gmail_thread:body=>({thread:{id:body.thread_id,subject:'Trashed message',unread:true,in_inbox:false,trashed:true,can_reply:true,messages:[{id:'m1',from:'x@example.invalid',to:'ana@example.invalid',body:'In trash'}]}})}});
 await h.ready();await h.folder('trash');assert.equal(h.calls.filter(c=>c.body.action==='gmail_list').at(-1).body.folder,'trash');await h.thread('t1');assert.match(h.html(),/data-us-google-action="mail-restore"/);assert.doesNotMatch(h.html(),/data-us-google-action="mail-trash"/);
 await h.click('mail-restore');assert.equal(h.calls.filter(c=>c.body.action==='gmail_thread_action').at(-1).body.operation,'restore');assert.doesNotMatch(h.html(),/data-us-google-thread="t1"|In trash/);assert.match(h.html(),/Restored from trash: Trashed message/);
});
test('missing modify permission disables actions and routes upgrade explicitly through Settings',async()=>{
 let settings=0;const status=modifyStatus();status.capabilities.gmail_modify=false;
 const h=actionHarness({status});h.setContext({openSettings(){settings++;}});await h.ready();await h.thread('t1');
 assert.match(h.html(),/data-us-google-action="mail-archive"[^>]*disabled/);await h.click('mail-archive');assert.equal(h.calls.filter(c=>c.body.action==='gmail_thread_action').length,0);assert.match(h.html(),/Enable Gmail actions in Settings/);
 await h.click('mail-settings');assert.equal(settings,1);await h.click('connect-modify');assert.equal(settings,2);assert.equal(h.calls.filter(c=>c.body.action==='begin').length,0);
 h.setSurface('connections');assert.match(h.html(),/Enable Gmail actions/);await h.click('connect-modify');const begin=h.calls.find(c=>c.body.action==='begin');assert.equal(begin.body.service,'gmail');assert.equal(begin.body.gmail_modify,true);assert.equal(h.redirects.length,1);
});
test('shared copies never expose or execute Gmail mailbox mutations',async()=>{
 const h=actionHarness({collaborationRoutes:{}});await h.ready();await h.folder('shared');await h.discussion('d1');
 assert.match(h.html(),/Read-only shared copy/);assert.doesNotMatch(h.html(),/data-us-google-action="mail-(?:archive|mark-read|mark-unread|trash|restore|menu)"/);
 for(const action of ['mail-archive','mail-mark-read','mail-mark-unread','mail-trash','mail-restore'])await h.click(action);
 assert.equal(h.calls.filter(c=>c.body.action==='gmail_thread_action').length,0);
});
test('a late action changes only its target row and cannot close a newer reader',async()=>{
 let release;const h=actionHarness({routes:{gmail_thread_action:body=>new Promise(resolve=>{release=()=>resolve(actionReply(body));})}});await h.ready();await h.thread('t1');
 const operation=h.click('mail-archive');await tick();await h.thread('t2');release();await operation;
 assert.match(h.html(),/BODY_t2/);assert.doesNotMatch(h.html(),/BODY_t1|data-us-google-thread="t1"/);assert.match(h.html(),/data-us-google-thread="t2"/);
});
test('a late action result is discarded after a mailbox owner change',async()=>{
 let release;const h=actionHarness({routes:{gmail_thread_action:body=>new Promise(resolve=>{release=()=>resolve(actionReply(body));})}});await h.ready();await h.thread('t1');
 const operation=h.click('mail-archive');await tick();h.setUser('staff-mel');release();await operation;
 assert.doesNotMatch(h.html(),/Archived:|BODY_t1/);assert.ok(h.calls.find(c=>c.body.action==='gmail_thread_action').signal.aborted);
});
test('uncertain Gmail action results block repeats, compose and reply until manual acknowledgement',async()=>{
 const h=actionHarness({routes:{gmail_thread_action:()=>{throw Error('OPERATION_UNCERTAIN');}}});await h.ready();await h.thread('t1');await h.click('mail-archive');
 assert.match(h.html(),/Result awaiting confirmation|This Gmail action will not be repeated automatically/);assert.doesNotMatch(h.html(),/data-us-google-thread="t1"/);
 await h.click('mail-mark-read');await h.click('reply');await h.click('compose');assert.equal(h.calls.filter(c=>c.body.action==='gmail_thread_action').length,1);assert.equal(h.calls.filter(c=>c.body.action==='gmail_send').length,0);assert.doesNotMatch(h.dialog.html,/data-us-google-form="mail-draft"/);
 await h.click('acknowledge');await h.submit('acknowledge',{confirmed:'on'});assert.equal(h.calls.filter(c=>c.body.action==='gmail_thread_action').length,1);assert.doesNotMatch(h.html(),/Result awaiting confirmation/);
});
test('an AbortError during an authorized write stays uncertain instead of re-enabling mutations',async()=>{
 const h=actionHarness({routes:{gmail_thread_action:()=>{throw Object.assign(Error('aborted after POST'),{name:'AbortError'});}}});await h.ready();await h.thread('t1');await h.click('mail-archive');await h.click('mail-mark-read');
 assert.match(h.html(),/This Gmail action will not be repeated automatically/);assert.equal(h.calls.filter(c=>c.body.action==='gmail_thread_action').length,1);
});
test('definitive provider permission failures do not change rows or create false success',async()=>{
 const h=actionHarness({routes:{gmail_thread_action:()=>{throw Object.assign(Error('GOOGLE_GMAIL_MODIFY_REQUIRED'),{code:'GOOGLE_GMAIL_MODIFY_REQUIRED',status:403});}}});await h.ready();await h.thread('t1');await h.click('mail-mark-read');
 assert.match(h.html(),/data-us-google-thread="t1"/);assert.match(h.html(),/us-google-thread is-unread is-selected/);assert.match(h.html(),/Authorize Gmail actions from Settings/);assert.doesNotMatch(h.html(),/Marked as read:|Result awaiting confirmation/);
 await h.click('mail-trash');assert.equal(h.calls.filter(c=>c.body.action==='gmail_thread_action').length,1);
});
test('mismatched or contradictory success payloads stay uncertain without reversing provisional removal',async()=>{
 for(const flags of [{thread_id:'other'},{operation:'trash'},{ok:false},{in_inbox:true}]){
  const h=actionHarness({routes:{gmail_thread_action:body=>({...actionReply(body),...flags})}});await h.ready();await h.thread('t1');await h.click('mail-archive');assert.match(h.html(),/Result awaiting confirmation/);assert.doesNotMatch(h.html(),/data-us-google-thread="t1"|Archived: First message/);h.invalidate();
 }
});
test('concurrent toolbar clicks do not issue multiple writes',async()=>{
 let release;const h=actionHarness({routes:{gmail_thread_action:body=>new Promise(resolve=>{release=()=>resolve(actionReply(body));})}});await h.ready();await h.thread('t1');
 const operation=h.click('mail-mark-read');await tick();await h.click('mail-mark-unread');await h.click('mail-trash');assert.equal(h.calls.filter(c=>c.body.action==='gmail_thread_action').length,1);release();await operation;
 assert.match(h.html(),/Marked as read: First message/);
});

test('a same-owner authorization epoch change retains an in-flight action as uncertain',async()=>{
 let release,epoch=0;const h=actionHarness({routes:{gmail_thread_action:body=>new Promise(resolve=>{release=()=>resolve(actionReply(body));})}});h.ctx.valid=()=>epoch===0;await h.ready();await h.thread('t1');
 const operation=h.click('mail-archive');await tick();epoch=1;h.setContext({valid:()=>epoch===1});release();await operation;
 assert.match(h.html(),/This Gmail action will not be repeated automatically/);assert.doesNotMatch(h.html(),/Archived: First message/);
 await h.click('mail-mark-read');assert.equal(h.calls.filter(c=>c.body.action==='gmail_thread_action').length,1);
});
test('a read started before an action finishes cannot overwrite its confirmed unread flag',async()=>{
 let writeDone,readDone,t1Reads=0;const h=actionHarness({routes:{
  gmail_thread:body=>{const thread={id:body.thread_id,subject:'Message '+body.thread_id,unread:true,in_inbox:true,trashed:false,can_reply:true,messages:[{id:'m-'+body.thread_id,from:'c@example.invalid',to:'ana@example.invalid',body:'BODY_'+body.thread_id}]};if(body.thread_id==='t1'&&++t1Reads>1)return new Promise(resolve=>{readDone=()=>resolve({thread});});return {thread};},
  gmail_thread_action:body=>new Promise(resolve=>{writeDone=()=>resolve(actionReply(body));})
 }});await h.ready();await h.thread('t1');const action=h.click('mail-mark-read');await tick();await h.thread('t2');const read=h.thread('t1');await tick();writeDone();await action;readDone();await read;
 assert.match(h.html(),/data-us-google-action="mail-mark-unread"/);assert.doesNotMatch(h.html(),/class="us-google-thread is-unread is-selected"/);
});


test('Inbox refresh rechecks a newly granted Gmail organization permission without another consent or mutation',async()=>{
 let checks=0;const h=harness({routes:{status:()=>{const status=configured();status.capabilities.gmail_modify=++checks>1;return status;}}});
 await h.ready();await h.thread('t1');assert.match(h.html(),/data-us-google-action="mail-archive"[^>]*disabled/);
 await h.click('mail-reload');assert.equal(checks,2);assert.equal(h.calls.filter(c=>c.body.action==='gmail_list').length,2);
 assert.doesNotMatch(h.html(),/data-us-google-action="mail-archive"[^>]*disabled/);assert.doesNotMatch(h.html(),/Enable Gmail actions in Settings/);
 assert.equal(h.calls.filter(c=>['begin','gmail_thread_action','gmail_send'].includes(c.body.action)).length,0);h.invalidate();
});
test('Inbox refresh disables organization actions when the current Gmail grant no longer includes modify',async()=>{
 let checks=0;const h=harness({routes:{status:()=>{const status=configured();status.capabilities.gmail_modify=++checks===1;return status;}}});
 await h.ready();await h.thread('t1');assert.doesNotMatch(h.html(),/data-us-google-action="mail-archive"[^>]*disabled/);
 await h.click('mail-reload');assert.equal(checks,2);assert.match(h.html(),/data-us-google-action="mail-archive"[^>]*disabled/);
 await h.click('mail-archive');assert.equal(h.calls.filter(c=>c.body.action==='gmail_thread_action').length,0);h.invalidate();
});
test('an Inbox refresh cannot continue after an owner change while status is pending',async()=>{
 let release,checks=0;const h=harness({routes:{status:()=>{const status=configured();status.capabilities.gmail_modify=true;return ++checks===2?new Promise(resolve=>{release=()=>resolve(status);}):status;}}});
 await h.ready();const pending=h.click('mail-reload');await tick();assert.equal(typeof release,'function');
 h.setUser('staff-mel');await settle();const before=h.calls.filter(c=>c.body.action==='gmail_list').length;
 release();await pending;await settle();assert.equal(h.calls.filter(c=>c.body.action==='gmail_list').length,before);h.invalidate();
});
test('an Inbox refresh cannot continue in a replacement authorization epoch of the same owner',async()=>{
 let release,checks=0,epoch=0;const h=harness({routes:{status:()=>{const status=configured();status.capabilities.gmail_modify=true;return ++checks===2?new Promise(resolve=>{release=()=>resolve(status);}):status;}}});
 h.ctx.valid=()=>epoch===0;await h.ready();const pending=h.click('mail-reload');await tick();assert.equal(typeof release,'function');
 epoch=1;h.setContext({valid:()=>epoch===1});await settle();const before=h.calls.filter(c=>c.body.action==='gmail_list').length;
 release();await pending;await settle();assert.equal(h.calls.filter(c=>c.body.action==='gmail_list').length,before);h.invalidate();
});


test('message headers stay compact while complete addressing remains escaped and expandable',async()=>{
 const from='"Lorena <one>" <lore@example.invalid>',to='"Design, Team" <team@example.invalid>, Ana <ana@example.invalid>, Client <client@example.invalid>';
 const h=harness({routes:{gmail_thread:()=>({thread:{id:'t1',subject:'Compact thread',messages:[{id:'old',from:'Melissa <mel@example.invalid>',to:'Ana <ana@example.invalid>',date:'2026-11-20T23:14:00Z',body:'Previous message'},{id:'latest',from,to,cc:'Vendor <vendor@example.invalid>',bcc:'Blind <blind@example.invalid>',date:'2026-12-04T23:30:00Z',body:'Latest message'}]}})}});
 await h.ready();await h.thread('t1');const html=h.html(),headers=[...html.matchAll(/<details class="us-google-message" (open)?><summary class="us-mail-message-summary">([\s\S]*?)<\/summary>/g)];
 assert.equal(headers.length,2);assert.equal(headers[0][1],undefined);assert.equal(headers[1][1],'open');
 const visible=headers[1][2].replace(/<[^>]+>/g,'');assert.match(visible,/Lorena &lt;one&gt;/);assert.match(visible,/To: Design, Team, Ana · \+1 more/);assert.doesNotMatch(visible,/@example.invalid/);
 assert.match(html,/<details class="us-mail-message-metadata"><summary>View recipients and details<\/summary>/);assert.match(html,/&quot;Design, Team&quot; &lt;team@example.invalid&gt;, Ana &lt;ana@example.invalid&gt;, Client &lt;client@example.invalid&gt;/);
 assert.equal((html.match(/<dt>CC<\/dt>/g)||[]).length,1);assert.equal((html.match(/<dt>BCC<\/dt>/g)||[]).length,1);assert.match(html,/<dd>Blind &lt;blind@example.invalid&gt;<\/dd>/);assert.doesNotMatch(html,/<one>/);
 assert.equal(h.calls.filter(c=>['gmail_thread_action','gmail_send','begin'].includes(c.body.action)).length,0);h.invalidate();
});
test('shared compact headers omit blind-copy addresses while preserving the separate internal wall',async()=>{
 const h=harness({collaborationRoutes:{open:()=>{const d=discussionFixture();d.discussion.thread.messages[0].bcc='Private <blind@example.invalid>';return d;}}});
 await h.ready();await h.folder('shared');await h.discussion('d1');assert.match(h.html(),/us-mail-message-summary/);assert.match(h.html(),/Internal discussion/);assert.match(h.html(),/Read-only shared copy/);assert.doesNotMatch(h.html(),/blind@example.invalid|<dt>BCC<\/dt>/);h.invalidate();
});


test('Internal chat contains only history and one compact input, with participants managed once in the toolbar',async()=>{
 const h=harness({collaborationRoutes:{}});await h.ready();await h.thread('t1');
 const wall=h.html().slice(h.html().indexOf('<section class="us-mail-wall is-chat"'));
 assert.match(wall,/rows="1"/);assert.match(wall,/enterkeyhint="send"/);assert.match(wall,/aria-label="Internal discussion"/);assert.match(wall,/class="us-mail-chat-label"/);
 assert.equal((h.html().match(/data-us-google-action="mail-participants"/g)||[]).length,1);
 assert.doesNotMatch(wall,/<h3|wall-heading|wall-help|wall-members|no-comments|<select|type="submit"|Refresh comments|Post internal comment|data-us-google-action="mail-participants"/);
 assert.equal(h.note.field.value,'');h.invalidate();
});
test('Enter posts only internal notes while Shift, modifiers, composition and repeated keys never post',async()=>{
 const h=harness({collaborationRoutes:{}});await h.ready();await h.thread('t1');
 await h.input('   ');await h.key('Enter');assert.equal(h.collaborationCalls.filter(c=>c.body.action==='comment').length,0);
 await h.input('First line');for(const extra of [{shiftKey:true},{ctrlKey:true},{metaKey:true},{altKey:true},{isComposing:true},{keyCode:229}]){const event=await h.key('Enter',extra);assert.equal(event.defaultPrevented,false);}
 assert.equal(h.collaborationCalls.filter(c=>c.body.action==='comment').length,0);assert.equal((await h.key('Enter',{repeat:true})).defaultPrevented,true);
 await h.input('First line\nSecond line');const event=await h.key('Enter');assert.equal(event.defaultPrevented,true);
 assert.equal(h.collaborationCalls.filter(c=>c.body.action==='comment').length,1);assert.equal(h.collaborationCalls.find(c=>c.body.action==='comment').body.body,'First line\nSecond line');assert.equal(h.note.field.value,'');assert.equal(h.document.activeElement,h.note.field);
 await h.click('compose');const draft=h.form('mail-draft',{body:'External draft must not post',to:'client@example.invalid'});await h.keyOn(draft.field,'Enter');
 assert.equal(h.collaborationCalls.filter(c=>c.body.action==='comment').length,1);assert.equal(h.calls.filter(c=>c.body.action==='gmail_send').length,0);h.invalidate();
});
test('The @ picker suggests current participants only and Enter chooses before the next Enter posts',async()=>{
 const h=harness({collaborationRoutes:{}});await h.ready();await h.thread('t1');await h.input('@');
 assert.equal(h.note.picker.hidden,false);assert.match(h.note.picker.innerHTML,/role="option"/);assert.match(h.note.picker.innerHTML,/aria-selected="true"/);assert.match(h.note.picker.innerHTML,/Melissa/);assert.doesNotMatch(h.note.picker.innerHTML,/Colleague|staff-third/);
 await h.key('ArrowDown');await h.key('ArrowUp');await h.key('Enter');assert.equal(h.note.field.value,'@Melissa ');assert.equal(h.note.picker.hidden,true);assert.equal(h.collaborationCalls.filter(c=>c.body.action==='comment').length,0);
 await h.key('Enter');assert.deepEqual(h.collaborationCalls.find(c=>c.body.action==='comment').body.mention_user_ids,['staff-mel']);assert.equal(h.collaborationCalls.filter(c=>c.body.action==='participants').length,0);assert.equal(h.calls.filter(c=>c.body.action==='gmail_send').length,0);h.invalidate();
});
test('Mention selection respects the caret, preserves suffix text and Escape leaves literal text without a notification',async()=>{
 const h=harness({collaborationRoutes:{}});await h.ready();await h.thread('t1');await h.input('Before @Me after',10);await h.key('Enter');
 assert.equal(h.note.field.value,'Before @Melissa  after');assert.equal(h.note.field.selectionStart,16);await h.key('Enter');
 assert.deepEqual(h.collaborationCalls.find(c=>c.body.action==='comment').body.mention_user_ids,['staff-mel']);
 await h.input('@Me');await h.key('Escape');assert.equal(h.note.picker.hidden,true);await h.key('Enter');
 const sent=h.collaborationCalls.filter(c=>c.body.action==='comment').at(-1).body;assert.equal(sent.body,'@Me');assert.deepEqual(sent.mention_user_ids,[]);h.invalidate();
});
test('Removing or editing a selected visible mention prunes its notification metadata on input and submit',async()=>{
 const h=harness({collaborationRoutes:{}});await h.ready();await h.thread('t1');await h.input('@Me');await h.key('Enter');await h.input('Just a private note');await h.key('Enter');
 assert.deepEqual(h.collaborationCalls.filter(c=>c.body.action==='comment').at(-1).body.mention_user_ids,[]);
 await h.input('@Me');await h.key('Enter');await h.submit('internal-comment',{body:'@MelissaElse is plain text'});
 assert.deepEqual(h.collaborationCalls.filter(c=>c.body.action==='comment').at(-1).body.mention_user_ids,[]);assert.equal(h.calls.filter(c=>c.body.action==='gmail_send').length,0);h.invalidate();
});
test('Mention pruning escapes participant display-name regex characters instead of accepting edited lookalikes',async()=>{
 const fixture=()=>{const d=discussionFixture();d.discussion.participants[1].name='Mel (Ops)+ [A]';return d;};
 const h=harness({collaborationRoutes:{ensure:fixture}});await h.ready();await h.thread('t1');await h.input('@Mel');await h.key('Enter');await h.submit('internal-comment',{body:'@Mel (Ops)+ [A] please review'});
 assert.deepEqual(h.collaborationCalls.filter(c=>c.body.action==='comment').at(-1).body.mention_user_ids,['staff-mel']);h.invalidate();
});
test('Pending Enter posts block duplicate submits and global refresh without stealing focus from another control',async()=>{
 let release;const h=harness({collaborationRoutes:{comment:body=>new Promise(resolve=>{release=()=>resolve(discussionFixture({comments:[{id:'posted',author_id:'staff-ana',author_name:'Ana',body:body.body,mentions:[]}]}));})}});await h.ready();await h.thread('t1');await h.input('One explicit post');
 const old=h.note.field,pending=h.key('Enter');await tick();const reads=h.calls.length,ensures=h.collaborationCalls.filter(c=>c.body.action==='ensure').length;
 await h.keyOn(old,'Enter');await h.submit('internal-comment',{body:'One explicit post'});await h.click('mail-reload');await h.click('shared-reload');
 assert.equal(h.collaborationCalls.filter(c=>c.body.action==='comment').length,1);assert.equal(h.calls.length,reads);assert.equal(h.collaborationCalls.filter(c=>c.body.action==='ensure').length,ensures);
 assert.match(h.module.renderInboxHeader(h.ctx),/data-us-google-action="mail-reload" disabled/);
 const elsewhere={portalControl:true};h.document.activeElement=elsewhere;release();await pending;assert.equal(h.document.activeElement,h.document.body);assert.match(h.html(),/One explicit post/);h.invalidate();
});
test('Failed Enter posts preserve the text and request key for an explicit retry',async()=>{
 let attempts=0;const h=harness({collaborationRoutes:{comment:body=>{if(++attempts===1)throw Error('TEMPORARY');return discussionFixture({comments:[{id:'retried',author_id:'staff-ana',author_name:'Ana',body:body.body,mentions:[]}]});}}});await h.ready();await h.thread('t1');await h.input('A recoverable note');await h.key('Enter');
 assert.equal(h.note.field.value,'A recoverable note');assert.match(h.html(),/Your draft is preserved/);assert.equal(attempts,1);await h.key('Enter');
 const calls=h.collaborationCalls.filter(c=>c.body.action==='comment');assert.equal(calls.length,2);assert.equal(calls[0].body.client_request_id,calls[1].body.client_request_id);assert.equal(h.note.field.value,'');h.invalidate();
});
test('A stale comment textarea or form cannot post into a different thread or account',async()=>{
 const h=actionHarness({collaborationRoutes:{}});await h.ready();await h.thread('t1');await h.input('Old draft');const old=h.note.field,form=h.note;
 await h.thread('t2');await h.keyOn(old,'Enter');await h.rawSubmit(form);assert.equal(h.collaborationCalls.filter(c=>c.body.action==='comment').length,0);
 await h.input('Second draft');const second=h.note.field;h.setUser('staff-mel');await settle();await h.keyOn(second,'Enter');assert.equal(h.collaborationCalls.filter(c=>c.body.action==='comment').length,0);h.invalidate();
});
test('Global shared refresh reloads comments and preserves the private draft without Gmail reads',async()=>{
 let opens=0;const h=harness({collaborationRoutes:{open:()=>{opens++;return discussionFixture({actor:'staff-mel',comments:opens>1?[{id:'new',author_id:'staff-ana',author_name:'Ana',body:'New shared note',mentions:[]}]:[]});}}});h.setUser('staff-mel');await h.ready();await h.folder('shared');await h.discussion('d1');await h.input('My unsent comment');const before=h.calls.length;
 await h.click('shared-reload');assert.equal(opens,2);assert.match(h.html(),/New shared note/);assert.equal(h.note.field.value,'My unsent comment');assert.equal(h.calls.length,before);assert.doesNotMatch(h.html(),/data-us-google-action="mail-participants"/);h.invalidate();
});
test('A mailbox refresh waiting on status cannot refresh notes after the reader changes',async()=>{
 let release,checks=0;const h=actionHarness({routes:{status:()=>++checks===1?modifyStatus():new Promise(resolve=>{release=resolve;})},collaborationRoutes:{}});await h.ready();await h.thread('t1');const pending=h.click('mail-reload');await tick();await h.thread('t2');const reads=h.collaborationCalls.filter(c=>c.body.action==='ensure').length;release(modifyStatus());await pending;
 assert.equal(h.collaborationCalls.filter(c=>c.body.action==='ensure').length,reads);assert.equal(h.note.dataset.usMailDiscussion,'d2');h.invalidate();
});

test('archive updates Inbox immediately while a single background request allows another reader and remains silent on success',async()=>{
 let release;const h=actionHarness({routes:{gmail_thread_action:body=>new Promise(resolve=>{release=()=>resolve(actionReply(body));})}});await h.ready();await h.thread('t1');
 const operation=h.click('mail-archive');await tick();assert.doesNotMatch(h.html(),/data-us-google-thread="t1"|BODY_t1|Archived:/);assert.match(h.html(),/data-us-google-thread="t2"/);assert.match(h.html(),/class="us-mail-action-status" role="status">Updating Gmail/);
 await h.thread('t2');assert.match(h.html(),/BODY_t2/);await h.click('mail-archive');assert.equal(h.calls.filter(c=>c.body.action==='gmail_thread_action').length,1);assert.equal(h.calls.find(c=>c.body.action==='gmail_thread_action').body.thread_id,'t1');
 release();await operation;assert.match(h.html(),/BODY_t2/);assert.doesNotMatch(h.html(),/Archived:|class="us-google-notice"|class="us-mail-action-status"/);h.invalidate();
});
test('confirmed Trash closes its dialog and removes the row before the provider replies',async()=>{
 let release;const h=actionHarness({routes:{gmail_thread_action:body=>new Promise(resolve=>{release=()=>resolve(actionReply(body));})}});await h.ready();await h.thread('t1');await h.click('mail-trash');assert.match(h.html(),/data-us-google-thread="t1"/);
 const values=trashValues(h),before=h.closed(),operation=h.submit('mail-trash',values);await tick();assert.ok(h.closed()>before);assert.doesNotMatch(h.html(),/data-us-google-thread="t1"|BODY_t1|Moved to trash:/);assert.match(h.html(),/data-us-google-thread="t2"/);await h.thread('t2');assert.match(h.html(),/BODY_t2/);
 release();await operation;assert.equal(h.calls.filter(c=>c.body.action==='gmail_thread_action').length,1);assert.match(h.html(),/BODY_t2/);assert.doesNotMatch(h.html(),/Moved to trash:|class="us-google-notice"/);h.invalidate();
});
test('definite pre-write failures restore only their unique original row without replacing the newer reader',async()=>{
 for(const operation of ['archive','trash'])for(const failure of [{code:'INVALID_REQUEST',status:400},{code:'GOOGLE_PERMISSION_REQUIRED',status:403}]){let reject;const h=actionHarness({routes:{gmail_thread_action:()=>new Promise((_,no)=>{reject=no;})}});await h.ready();await h.thread('t1');let pending;if(operation==='archive')pending=h.click('mail-archive');else{await h.click('mail-trash');pending=h.submit('mail-trash',trashValues(h));}await tick();assert.doesNotMatch(h.html(),/data-us-google-thread="t1"/);await h.thread('t2');reject(Object.assign(Error(failure.code),failure));await pending;
 assert.equal((h.html().match(/data-us-google-thread="t1"/g)||[]).length,1);assert.ok(h.html().indexOf('data-us-google-thread="t1"')<h.html().indexOf('data-us-google-thread="t2"'));assert.match(h.html(),/BODY_t2/);assert.doesNotMatch(h.html(),/BODY_t1|Archived:|Moved to trash:|Result awaiting confirmation/);assert.match(h.html(),/Unable to complete this Gmail action/);h.invalidate();}
});
test('archiving from All mail or Sent retains its row and reader throughout a deferred action',async()=>{
 for(const folder of ['all','sent']){let release;const h=actionHarness({routes:{gmail_thread_action:body=>new Promise(resolve=>{release=()=>resolve(actionReply(body));})}});await h.ready();await h.folder(folder);await h.thread('t1');const operation=h.click('mail-archive');await tick();assert.match(h.html(),/data-us-google-thread="t1"/);assert.match(h.html(),/BODY_t1/);release();await operation;assert.match(h.html(),/data-us-google-thread="t1"/);assert.match(h.html(),/BODY_t1/);assert.doesNotMatch(h.html(),/Archived:|class="us-google-notice"/);h.invalidate();}
});
test('unknown HTTP failures and explicit uncertain outcomes never produce a false rollback or automatic repeat',async()=>{
 for(const error of [Object.assign(Error('PROXY_FAILURE'),{status:400}),Object.assign(Error('PROXY_FAILURE'),{status:403}),Object.assign(Error('IDEMPOTENCY_CONFLICT'),{code:'IDEMPOTENCY_CONFLICT',status:409}),Object.assign(Error('OPERATION_UNCERTAIN'),{code:'OPERATION_UNCERTAIN',status:403}),Object.assign(Error('GOOGLE_REQUEST_UNCERTAIN'),{code:'GOOGLE_REQUEST_UNCERTAIN',status:422}),Object.assign(Error('OPERATION_PENDING'),{code:'OPERATION_PENDING',status:409})]){
  const h=actionHarness({routes:{gmail_thread_action:()=>{throw error;}}});await h.ready();await h.thread('t1');await h.click('mail-archive');assert.doesNotMatch(h.html(),/data-us-google-thread="t1"|Archived:/);assert.match(h.html(),/This Gmail action will not be repeated automatically/);await h.thread('t2');await h.click('mail-archive');await h.click('compose');assert.equal(h.calls.filter(c=>c.body.action==='gmail_thread_action').length,1);assert.equal(h.calls.filter(c=>c.body.action==='gmail_send').length,0);h.invalidate();
 }
});
test('manual acknowledgement reconciles an uncertain provisional removal from Gmail without replaying the write',async()=>{
 let lists=0;const h=actionHarness({routes:{gmail_list:()=>({threads:++lists===1?[{id:'t1',subject:'First',unread:true,in_inbox:true,trashed:false},{id:'t2',subject:'Second',in_inbox:true,trashed:false}]:[{id:'t2',subject:'Second',in_inbox:true,trashed:false}],next_page_token:null}),gmail_thread_action:()=>{throw Error('OPERATION_UNCERTAIN');}}});await h.ready();await h.thread('t1');await h.click('mail-archive');await h.click('acknowledge');await h.submit('acknowledge',{confirmed:'on'});
 assert.equal(h.calls.filter(c=>c.body.action==='gmail_thread_action').length,1);assert.equal(lists,2);assert.doesNotMatch(h.html(),/data-us-google-thread="t1"|Result awaiting confirmation/);assert.match(h.html(),/data-us-google-thread="t2"/);h.invalidate();
});
test('a failed old action cannot roll a removed row into another surface or authorization epoch',async()=>{
 for(const change of ['surface','epoch']){let reject,epoch=0;const h=actionHarness({routes:{gmail_thread_action:()=>new Promise((_,no)=>{reject=no;})}});h.ctx.valid=()=>epoch===0;await h.ready();await h.thread('t1');const pending=h.click('mail-archive');await tick();if(change==='surface')h.setSurface('connections');else{epoch++;h.setContext({valid:()=>epoch===1});}reject(Object.assign(Error('INVALID_REQUEST'),{code:'INVALID_REQUEST',status:400}));await pending;
 if(change==='surface'){h.setSurface('inbox');assert.doesNotMatch(h.html(),/data-us-google-thread="t1"/);}else assert.match(h.html(),/This Gmail action will not be repeated automatically/);assert.doesNotMatch(h.html(),/BODY_t1|Archived:/);h.invalidate();}
});
test('mail progress is announced outside the reader with an offscreen status that occupies no layout space',async()=>{
 const css=fs.readFileSync(path.join(__dirname,'..','portal-google.css'),'utf8'),block=css.match(/\.us-shell \.us-mail-action-status\{([\s\S]*?)\}/)?.[1]||'';assert.match(block,/position:absolute!important/);assert.match(block,/width:1px!important/);assert.match(block,/clip-path:inset\(50%\)!important/);assert.doesNotMatch(block,/background:|padding:8px/);
 let release;const h=actionHarness({routes:{gmail_thread_action:body=>new Promise(resolve=>{release=()=>resolve(actionReply(body));})}});await h.ready();await h.thread('t1');const pending=h.click('mail-archive');await tick();assert.match(h.html(),/class="us-mail-action-status" role="status">Updating Gmail/);assert.match(h.html(),/Select a conversation/);assert.doesNotMatch(h.html(),/class="us-google-notice"/);release();await pending;h.invalidate();
});

test('returning to Inbox after a definite failure on another surface refreshes its stale optimistic cache',async()=>{
 let reject,reload,reads=0;const rows=[{id:'t1',subject:'First',unread:true,in_inbox:true,trashed:false},{id:'t2',subject:'Second',in_inbox:true,trashed:false}];
 const h=actionHarness({routes:{gmail_list:()=>++reads===1?{threads:rows,next_page_token:null}:new Promise(resolve=>{reload=()=>resolve({threads:rows,next_page_token:null});}),gmail_thread_action:()=>new Promise((_,no)=>{reject=no;})}});await h.ready();await h.thread('t1');const pending=h.click('mail-archive');await tick();assert.doesNotMatch(h.html(),/data-us-google-thread="t1"/);h.setSurface('connections');reject(Object.assign(Error('INVALID_REQUEST'),{code:'INVALID_REQUEST',status:400}));await pending;assert.equal(reads,1);
 h.setSurface('inbox');await tick();assert.equal(reads,2);assert.doesNotMatch(h.html(),/data-us-google-thread="t1"|BODY_t1/);reload();await settle();assert.equal((h.html().match(/data-us-google-thread="t1"/g)||[]).length,1);assert.match(h.html(),/data-us-google-thread="t2"/);assert.doesNotMatch(h.html(),/BODY_t1|Archived:|Result awaiting confirmation/);assert.equal(h.calls.filter(c=>c.body.action==='gmail_thread_action').length,1);h.invalidate();
});

const undoReply=(original_operation='archive',flags={})=>({ok:true,thread_id:'t1',operation:'undo',original_operation,unread:true,in_inbox:true,trashed:false,...flags});
test('Undo appears immediately in a fixed accessible toast while its opaque receipt stays out of the DOM',async()=>{
 let release;const h=actionHarness({routes:{gmail_thread_action:body=>new Promise(resolve=>{release=()=>resolve(actionReply(body));})}});await h.ready();h.setContext({lang:'es'});await h.thread('t1');const original=h.click('mail-archive');await tick();assert.match(h.html(),/class="us-mail-undo-toast" role="status" aria-live="polite"/);assert.match(h.html(),/Archivando correo…/);assert.match(h.html(),/data-us-google-action="mail-undo" >Deshacer/);release();await original;assert.match(h.html(),/Correo archivado/);assert.doesNotMatch(h.html(),/v1\.[A-Za-z0-9_-]+\./);
 const css=fs.readFileSync(path.join(__dirname,'..','portal-google.css'),'utf8'),block=css.match(/\.us-shell \.us-mail-undo-toast\{([\s\S]*?)\}/)?.[1]||'';assert.match(block,/position:fixed/);assert.match(block,/width:max-content/);h.invalidate();assert.equal(h.clock.timers.size,0);
});
test('Undo refreshes the current mailbox and updates flags only on an unchanged original reader in All mail',async()=>{
 let undone=false;const h=actionHarness({routes:{gmail_list:()=>({threads:[{id:'t1',subject:'First message',unread:!undone,in_inbox:true,trashed:false},{id:'t2',subject:'Second',unread:false,in_inbox:true,trashed:false}],next_page_token:null}),gmail_undo_thread_action:()=>{undone=true;return undoReply('archive',{unread:false});}}});await h.ready();await h.folder('all');await h.thread('t1');await h.click('mail-archive');assert.match(h.html(),/BODY_t1/);await h.click('mail-undo');assert.match(h.html(),/BODY_t1/);assert.match(h.html(),/data-us-google-action="mail-mark-unread"/);assert.doesNotMatch(h.html(),/class="us-mail-undo-toast"/);assert.equal(h.calls.filter(c=>c.body.action==='gmail_undo_thread_action').length,1);assert.equal(h.calls.filter(c=>c.body.action==='gmail_list').at(-1).body.folder,'all');h.invalidate();
});
test('a definite Undo conflict remains visible without retrying or incorrectly blocking all future mail actions',async()=>{
 const h=actionHarness({routes:{gmail_undo_thread_action:()=>{throw Object.assign(Error('UNDO_CONFLICT'),{code:'UNDO_CONFLICT',status:409});}}});await h.ready();await h.thread('t1');await h.click('mail-archive');await h.click('mail-undo');assert.match(h.html(),/email changed and this action cannot be undone/);assert.doesNotMatch(h.html(),/Result awaiting confirmation|class="us-mail-undo-toast"/);await h.click('mail-undo');assert.equal(h.calls.filter(c=>c.body.action==='gmail_undo_thread_action').length,1);await h.thread('t2');await h.click('mail-mark-read');assert.equal(h.calls.filter(c=>c.body.action==='gmail_thread_action').length,2);h.invalidate();
});
test('disconnecting Google clears the active Undo receipt and all its expiry timers',async()=>{
 const h=actionHarness();await h.ready();await h.thread('t1');await h.click('mail-archive');assert.match(h.html(),/data-us-google-action="mail-undo"/);assert.equal(h.clock.timers.size,1);await h.click('disconnect');await h.submit('disconnect',{confirmed:'on'});assert.equal(h.clock.timers.size,0);assert.doesNotMatch(h.html(),/data-us-google-action="mail-undo"/);await h.click('mail-undo');assert.equal(h.calls.filter(c=>c.body.action==='gmail_undo_thread_action').length,0);h.invalidate();
});
test('a too-large-thread preflight failure restores provisional removal without enabling a false Undo',async()=>{
 const h=actionHarness({routes:{gmail_thread_action:()=>{throw Object.assign(Error('GMAIL_THREAD_TOO_LARGE'),{code:'GMAIL_THREAD_TOO_LARGE',status:413});}}});await h.ready();await h.thread('t1');await h.click('mail-archive');assert.match(h.html(),/data-us-google-thread="t1"/);assert.match(h.html(),/Unable to complete this Gmail action/);assert.doesNotMatch(h.html(),/Result awaiting confirmation|data-us-google-action="mail-undo"/);assert.equal(h.clock.timers.size,0);h.invalidate();
});

test('a queued Undo resumes once after an already-started internal comment finishes without retargeting either write',async()=>{
 let forwardDone,commentDone;const h=actionHarness({routes:{gmail_thread_action:body=>new Promise(resolve=>{forwardDone=()=>resolve(actionReply(body));}),gmail_undo_thread_action:()=>undoReply('archive')},collaborationRoutes:{comment:body=>new Promise(resolve=>{commentDone=()=>resolve(discussionFixture({id:'d2',threadId:'t2',comments:[{id:'queued-comment',author_id:'staff-ana',author_name:'Ana',body:body.body,mentions:[]}]}));})}});
 await h.ready();await h.thread('t1');const forward=h.click('mail-archive');await tick();await h.click('mail-undo');await h.thread('t2');await h.input('A separate internal note');const posting=h.key('Enter');await tick();assert.equal(h.collaborationCalls.filter(c=>c.body.action==='comment').length,1);forwardDone();await forward;assert.equal(h.calls.filter(c=>c.body.action==='gmail_undo_thread_action').length,0);commentDone();await posting;assert.equal(h.calls.filter(c=>c.body.action==='gmail_undo_thread_action').length,1);assert.match(h.html(),/BODY_t2/);assert.match(h.html(),/A separate internal note/);for(let i=0;i<3;i++)h.ctx.redraw();await settle();assert.equal(h.calls.filter(c=>c.body.action==='gmail_undo_thread_action').length,1);h.invalidate();
});

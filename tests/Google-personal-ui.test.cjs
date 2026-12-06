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
 const listeners=new Map(),calls=[],collaborationCalls=[],dialogs=[],redirects=[],mount={innerHTML:''};let live=true,sequence=0,closed=0,ctx;
 const dialog={dataset:{},listeners:[],html:'',addEventListener(type,f){if(type==='close')this.listeners.push(f);},close(){closed++;const list=this.listeners.splice(0);for(const f of list)f();},contains(node){return node?.parentDialog===this;}};
 const document={addEventListener(type,fn){if(!listeners.has(type))listeners.set(type,[]);listeners.get(type).push(fn);},getElementById(id){return id==='up-dialog'?dialog:id==='umber-portal'?mount:null;},querySelector(){return null;}};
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
 const c={window:{location:{assign(url){redirects.push(url);}}},document,URL,AbortController,Intl,Date,crypto:{randomUUID(){return '00000000-0000-4000-8000-'+String(++sequence).padStart(12,'0');}},FormData:class{constructor(form){this.values=form.values;}entries(){return Object.entries(this.values).flatMap(([key,value])=>Array.isArray(value)?value.map(item=>[key,item]):[[key,value]]);}}};
 vm.runInNewContext(source,c,{filename:'portal-google.js'});const module=c.window.UMBERGoogleWorkspace;
 ctx={user:{id:'staff-ana',email:'ana@example.invalid'},mode,lang:'en',valid:()=>live,redraw(){mount.innerHTML=surface==='inbox'?module.renderInbox(ctx):surface==='calendar'?module.renderCalendarStatus(ctx):module.renderConnections(ctx);module.activate(ctx);},dialog(title,html){dialog.html=html;dialogs.push({title,html});},async googleRequest(body,options){calls.push({body:clone(body),signal:options?.signal});const fn=routes[body.action]||defaults[body.action];if(!fn)throw Error('UNEXPECTED_ACTION');const result=await fn(body,options);return clone(result);}};

 if(collaborationRoutes){const defaults={
  directory:()=>({enabled:true,members:[{user_id:'staff-ana',name:'Ana',email:'ana@example.invalid'},{user_id:'staff-mel',name:'Melissa',email:'mel@example.invalid'},{user_id:'staff-third',name:'Colleague',email:'third@example.invalid'}]}),
  ensure:body=>discussionFixture({actor:ctx.user.id,id:body.thread_id==='t2'?'d2':'d1',threadId:body.thread_id}),
  open:body=>discussionFixture({actor:ctx.user.id,id:body.discussion_id}),
  list:()=>({discussions:[{id:'d1',subject:'Shared proposal',from:'Client <client@example.invalid>',snippet:'Shared context',updated_at:'2026-12-06T12:00:00Z',unread_mentions:1}],next_cursor:null}),
  participants:body=>discussionFixture({actor:ctx.user.id,participants:['staff-ana',...body.participant_ids]}),
  comment:body=>discussionFixture({actor:ctx.user.id,id:body.discussion_id,comments:[{id:'note1',author_id:ctx.user.id,author_name:'Ana',body:body.body,mentions:body.mention_user_ids,created_at:'2026-12-06T12:00:00Z'}]})
 };ctx.collaborationRequest=async(body,options)=>{collaborationCalls.push({body:clone(body),signal:options?.signal});const fn=collaborationRoutes[body.action]||defaults[body.action];if(!fn)throw Error('UNEXPECTED_COLLABORATION_ACTION');return clone(await fn(body,options));};}
 function node(dataset={},extras={}){return {dataset,...extras,closest(selector){return selector==='button'?this:selector==='#umber-portal'?mount:selector==='#up-dialog'?this.parentDialog||null:null;}};}
 async function dispatch(type,target){for(const fn of listeners.get(type)||[])await fn({target,preventDefault(){},stopImmediatePropagation(){}});await settle();}
 function form(name,values){const statusNode={textContent:''},submit={disabled:false};return node({usGoogleForm:name},{values,parentDialog:['search','internal-comment'].includes(name)?null:dialog,querySelector(selector){return selector==='button[type="submit"]'?submit:selector==='[role="status"]'?statusNode:null;},statusNode,submit});}
 const h={get ctx(){return ctx;},module,calls,collaborationCalls,dialogs,redirects,dialog,html:()=>mount.innerHTML,closed:()=>closed,
 start(){ctx.redraw();},async ready(){h.start();await settle();},
 click(action,extra={}){return dispatch('click',node({usGoogleAction:action,...extra}));},
 thread(id){return dispatch('click',node({usGoogleThread:id}));},
 discussion(id){return dispatch('click',node({usMailDiscussion:id}));},mention(id){return dispatch('click',node({usMailMention:id}));},
 folder(name){return dispatch('click',node({usGoogleFolder:name}));},
 submit(name,values){return dispatch('submit',form(name,values));},
 async rawSubmit(form){await dispatch('submit',form);},form,
 setUser(id){ctx={...ctx,user:{id,email:'second@example.invalid'}};ctx.redraw();},
 setContext(next){ctx={...ctx,...next};ctx.redraw();},
 setSurface(value){surface=value;ctx.redraw();},invalidate(){live=false;module.dispose();}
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
 assert.match(h.html(),/External email/);assert.match(h.html(),/Internal discussion/);assert.match(h.html(),/Reply by email/);assert.match(h.html(),/Post internal comment/);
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
test('Refresh comments is visible and preserves an internal draft and explicit mention selection',async()=>{
 const h=harness({collaborationRoutes:{}});await h.ready();await h.thread('t1');assert.match(h.html(),/>Refresh comments</);await h.mention('staff-mel');assert.match(h.html(),/@Melissa/);
 await h.click('wall-reload');assert.equal(h.collaborationCalls.filter(c=>c.body.action==='ensure').length,2);assert.match(h.html(),/@Melissa/);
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

const {test}=require('node:test');
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const source=fs.readFileSync(path.join(__dirname,'..','portal-studio.js'),'utf8');
const plain=v=>JSON.parse(JSON.stringify(v));
function model(){const c={window:{},URL,AbortController,Intl,Date};vm.runInNewContext(source,c);return c.window.UMBERStudioWorkspace.model.calendar;}
const event=(id,start,end,extra={})=>({id,project_id:'p1',kind:'event',title:id,starts_at:start,ends_at:end,...extra});
test('calendar uses Houston civil time in winter and summer regardless of host timezone',()=>{const m=model();assert.deepEqual(plain(m.point('2030-01-07T15:00:00Z')),{day:'2030-01-07',minute:540,dateOnly:false});assert.deepEqual(plain(m.point('2030-07-07T15:00:00Z')),{day:'2030-07-07',minute:600,dateOnly:false});assert.equal(m.point('invalid'),null);});
test('calendar navigation preserves Mondays and handles month/year/leap boundaries',()=>{const m=model();assert.equal(m.weekStart('2027-01-03'),'2026-12-28');assert.equal(m.addDays('2026-12-31',1),'2027-01-01');assert.equal(m.shiftMonth('2028-01-31',1),'2028-02-29');assert.equal(m.shiftMonth('2027-01-31',1),'2027-02-28');assert.equal(m.range('month','2026-12-05').length,42);assert.equal(m.range('week','2026-12-05')[0],'2026-11-30');assert.deepEqual(plain(m.range('day','2026-02-30')),[]);});
test('events crossing midnight are split and a midnight end excludes the following day',()=>{const m=model(),cross=event('night','2026-12-08T05:30:00Z','2026-12-08T07:00:00Z');let s=m.segments([cross],'2026-12-07')[0];assert.equal(s.from,1410);assert.equal(s.to,1440);s=m.segments([cross],'2026-12-08')[0];assert.equal(s.from,0);assert.equal(s.to,60);assert.equal(m.segments([event('exact','2026-12-07T23:00:00Z','2026-12-08T06:00:00Z')],'2026-12-08').length,0);});
test('multiweek stage bands remain visible when they begin outside the selected week',()=>{const m=model(),stage=event('stage','2026-11-10T15:00:00Z','2026-12-10T23:00:00Z',{kind:'stage'});const s=m.segments([stage],'2026-12-07')[0];assert.equal(s.band,true);assert.equal(s.row.id,'stage');assert.equal(m.segments([stage],'2026-12-11').length,0);});
test('events without an end receive a visual block without inventing a recorded end',()=>{const m=model(),row=event('open','2026-12-07T15:00:00Z',null),before=JSON.stringify(row),s=m.segments([row],'2026-12-07')[0];assert.equal(s.hasEnd,false);assert.equal(s.to-s.from,60);assert.equal(JSON.stringify(row),before);});
test('DST changes retain the correct Houston day and produce positive event geometry',()=>{const m=model();assert.equal(m.point('2024-03-10T07:30:00Z').minute,90);assert.equal(m.point('2024-03-10T08:30:00Z').minute,210);assert.equal(m.addDays('2024-03-09',1),'2024-03-10');const fall=m.segments([event('fall','2024-11-03T06:30:00Z','2024-11-03T07:30:00Z')],'2024-11-03')[0];assert.equal(fall.from,90);assert.ok(fall.to>fall.from);assert.equal(m.addDays('2024-11-03',1),'2024-11-04');});
test('overlapping appointments get separate lanes while adjacent appointments reuse space',()=>{const m=model(),rows=[event('a','2026-12-07T15:00:00Z','2026-12-07T16:00:00Z'),event('b','2026-12-07T15:30:00Z','2026-12-07T16:30:00Z'),event('c','2026-12-07T16:30:00Z','2026-12-07T17:00:00Z')],out=m.lanes(m.segments(rows,'2026-12-07'));assert.notEqual(out[0].lane,out[1].lane);assert.equal(out[0].lanes,2);assert.equal(out[1].lanes,2);assert.equal(out[2].lanes,1);});
const tick=()=>new Promise(r=>setImmediate(r));
async function harness({google=null,settings=null,mercury=null,page='calendar',lang='en',mode='live',user=null}={}){const listeners=new Map(),mount={innerHTML:''},calls={edits:[],dialogs:[],created:[],opened:[],projectData:[],settingsRendered:[],settingsActivated:[],settingsDeactivated:0,settingsDisposed:0};let ctx,live=true;const dialog={dataset:{},addEventListener(){},close(){},querySelector(){return null;}};const document={activeElement:null,addEventListener(k,f){if(!listeners.has(k))listeners.set(k,[]);listeners.get(k).push(f);},getElementById(id){return id==='umber-portal'?mount:id==='up-dialog'?dialog:null;},querySelector(){return null;},querySelectorAll(){return [];}};let settingsKey='';const globalSettings=settings||{render(ctx,key){settingsKey=key;calls.settingsRendered.push({key,user:ctx.user.id});return '<div data-global-settings="'+key+'" data-global-owner="'+ctx.user.id+'">'+(key==='security'?ctx.user.email:'Global '+key+' fixture')+'</div>';},activate(ctx){calls.settingsActivated.push({key:settingsKey,user:ctx.user.id});},deactivate(){calls.settingsDeactivated++;settingsKey='';},dispose(){calls.settingsDisposed++;settingsKey='';}};const c={window:{UMBERGoogleWorkspace:google,UMBERSettingsWorkspace:globalSettings,UMBERMercuryBilling:mercury},document,URL,AbortController,Intl,Date};vm.runInNewContext(source,c);const studio=c.window.UMBERStudioWorkspace;const a=event('recorded','2026-12-07T15:00:00Z','2026-12-07T16:00:00Z',{title:'Site visit <script>',description:'<img onerror=bad>',data:{location:'Studio'}}),b=event('other','2026-12-07T17:00:00Z',null,{project_id:'p2',title:'Second project appointment'});ctx={user:user||{id:'staff',email:'synthetic@example.invalid'},mode,lang,projects:[{id:'p1',name:'Project one'},{id:'p2',name:'Project two'}],selected:'p1',entries:[a],comments:[],decisions:[],members:[],valid:()=>live,api:{async projectData(id){calls.projectData.push(id);return {entries:id==='p2'?[b]:[a],comments:[],decisions:[],members:[]};}},redraw(){mount.innerHTML=studio.render(ctx);studio.activate(ctx);},dialog(title,html){calls.dialogs.push({title,html});},async openProject(id,tab){calls.opened.push([id,tab]);ctx.selected=id;ctx.entries=id==='p2'?[b]:[a];},editEntry(id){calls.edits.push(id);},newEntry(kind){calls.created.push(kind);}};
 function node(dataset,extra={}){return {dataset,...extra,matches(selector){return selector.split(',').some(s=>/^\[data-/.test(s)&&Object.hasOwn(dataset,s.slice(6,-1).replace(/-([a-z])/g,(_,c)=>c.toUpperCase())));},closest(s){return s==='button'?this:s==='#umber-portal'?mount:null;}};}
 async function dispatch(type,dataset,extra){for(const f of listeners.get(type)||[])await f({target:node(dataset,extra),preventDefault(){},stopImmediatePropagation(){}});for(let i=0;i<5;i++)await tick();}
 mount.innerHTML=studio.render(ctx);studio.navigate(page);mount.innerHTML=studio.render(ctx);studio.activate(ctx);for(let i=0;i<5;i++)await tick();if(page==='calendar')await dispatch('click',{usCalendarDay:'2026-12-07'});
 return {studio,calls,html:()=>mount.innerHTML,click:(dataset,extra={})=>dispatch('click',dataset,extra),change:(dataset,value,extra={})=>dispatch('change',dataset,{value,...extra}),get ctx(){return ctx;},setContext(next){ctx={...ctx,...next};ctx.redraw();},async activate(){studio.activate(ctx);for(let i=0;i<5;i++)await tick();},async navigate(page,tab){studio.navigate(page,tab);ctx.redraw();for(let i=0;i<5;i++)await tick();},invalidate(){live=false;studio.dispose();}};
}
test('week/day/month navigation and project filters work with existing recorded events',async()=>{const h=await harness();assert.ok(h.html().includes('us-cal-time-grid'));assert.ok(h.html().includes('Site visit &lt;script&gt;'));assert.ok(h.html().includes('Second project appointment'));await h.change({usCalendarView:''},'month');assert.ok(h.html().includes('us-cal-month-weekdays'));await h.change({usCalendarSelect:''},'p1');assert.ok(!h.html().includes('data-us-calendar-entry="other"'));assert.ok(h.html().includes('data-us-calendar-entry="recorded"'));await h.click({usCalendarDayView:'2026-12-07'});assert.ok(h.html().includes('--us-cal-days:1'));await h.click({usCalendarStep:'1'});assert.ok(!h.html().includes('data-us-calendar-entry="recorded"'));await h.click({usCalendarStep:'-1'});assert.ok(h.html().includes('data-us-calendar-entry="recorded"'));assert.deepEqual(h.calls.edits,[]);assert.deepEqual(h.calls.created,[]);});
test('event details are escaped and editing opens the existing project editor without saving or sending',async()=>{const h=await harness();await h.click({usCalendarEntry:'recorded',usProjectId:'p1'});assert.ok(h.calls.dialogs[0].html.includes('&lt;img onerror=bad&gt;'));assert.ok(!h.calls.dialogs[0].html.includes('<img onerror'));await h.click({usCalendarEntry:'other',usProjectId:'p2'});assert.ok(h.calls.dialogs.at(-1).html.includes('No end time recorded'));await h.click({usCalendarEdit:'other',usProjectId:'p2'});assert.deepEqual(h.calls.opened.at(-1),['p2','calendar']);assert.deepEqual(h.calls.edits,['other']);});
test('unknown projects and disposed sessions cannot open calendar records',async()=>{const h=await harness();await h.click({usCalendarEntry:'recorded',usProjectId:'foreign'});assert.equal(h.calls.dialogs.length,0);h.invalidate();await h.click({usCalendarEntry:'recorded',usProjectId:'p1'});await h.click({usCalendarEdit:'recorded',usProjectId:'p1'});assert.equal(h.calls.dialogs.length,0);assert.equal(h.calls.edits.length,0);});
test('short back-to-back appointments keep their minimum visible blocks in separate lanes',()=>{const m=model(),rows=[event('short-a','2026-12-07T15:00:00Z','2026-12-07T15:05:00Z'),event('short-b','2026-12-07T15:05:00Z','2026-12-07T15:10:00Z')],out=m.lanes(m.segments(rows,'2026-12-07'));assert.equal(out[0].lanes,2);assert.notEqual(out[0].lane,out[1].lane);assert.equal(out[0].to-out[0].from,5);});
test('an editor response from an invalidated calendar session is discarded after awaiting project load',async()=>{const h=await harness();let release;h.ctx.openProject=()=>new Promise(resolve=>{release=resolve;});const pending=h.click({usCalendarEdit:'other',usProjectId:'p2'});await tick();assert.equal(typeof release,'function');h.invalidate();release();await pending;assert.deepEqual(h.calls.edits,[]);});
test('Create chooses an authorized project and opens its normal event editor',async()=>{const h=await harness();await h.click({usAction:'new-event'});assert.ok(h.calls.dialogs.at(-1).html.includes('data-us-action="new-project-event"'));await h.click({usAction:'new-project-event'});assert.ok(h.calls.dialogs.at(-1).html.includes('data-us-choose-project="p1"'));await h.click({usChooseProject:'p1',usKind:'event'});assert.deepEqual(h.calls.created,['event']);});

test('Calendar offers an invited Google event and retains a separate project-date route',async()=>{
 const opened=[],google={connectedAccount(){return 'owner@example.invalid';},calendarRows(){return [];},renderCalendarStatus(){return '';},newCalendarEvent(ctx){opened.push(ctx);}};
 const h=await harness({google});h.ctx.user.email='anapaula@umberinteriordesign.com';h.ctx.entries.push({id:'profile',project_id:'p1',kind:'update',data:{category:'project_profile',client_name:'Client one',client_email:'client@example.invalid'}});h.studio.render(h.ctx);
 await h.click({usAction:'new-event'});assert.match(h.calls.dialogs.at(-1).html,/data-us-action="new-google-event"/);assert.match(h.calls.dialogs.at(-1).html,/data-us-action="new-project-event"/);assert.equal(opened.length,0);assert.deepEqual(h.calls.created,[]);
 await h.click({usAction:'new-google-event'});assert.equal(opened.length,1);assert.ok(opened[0].guestSuggestions.some(c=>c.email==='client@example.invalid'));assert.ok(opened[0].guestSuggestions.some(c=>c.email==='melissa@umberinteriordesign.com'));assert.ok(!opened[0].guestSuggestions.some(c=>c.email==='anapaula@umberinteriordesign.com'));assert.deepEqual(h.calls.created,[]);h.invalidate();
});
test('Calendar without a connected Google account routes to Settings without silently creating a local date',async()=>{
 let opened=0;const google={connectedAccount(){return '';},calendarRows(){return [];},renderCalendarStatus(){return '';},newCalendarEvent(){opened++;}};
 const h=await harness({google});await h.click({usAction:'new-event'});assert.match(h.calls.dialogs.at(-1).html,/data-us-action="calendar-settings"/);assert.doesNotMatch(h.calls.dialogs.at(-1).html,/data-us-action="new-google-event"/);
 await h.click({usAction:'calendar-settings'});assert.match(h.html(),/>Settings<\/h1>/);assert.equal(opened,0);assert.deepEqual(h.calls.created,[]);h.invalidate();
});

test('Google connection management stays in Settings and profile initials show APC',async()=>{
 const google={renderConnections(){return '<section data-only-settings>Google connections</section>';},renderCalendarStatus(){return '<p data-calendar-feedback>Calendar loading</p>';}};
 const h=await harness({google});
 h.ctx.user={id:'staff',email:'anapaula@umberinteriordesign.com',user_metadata:{full_name:'anapaula'}};
 h.studio.navigate('calendar');h.ctx.redraw();
 assert.match(h.html(),/>APC<\/button>/);assert.match(h.html(),/data-calendar-feedback/);
 assert.doesNotMatch(h.html(),/data-only-settings/);assert.doesNotMatch(h.html(),/us-cal-note|Houston time · Your events/);assert.match(h.html(),/>CALENDAR<\/h1>/);
 await h.click({usNav:'settings'});assert.doesNotMatch(h.html(),/data-only-settings/);assert.doesNotMatch(h.html(),/Change password/);assert.match(h.html(),/Choose a section/);
 await h.click({usSettingsSection:'mail-calendar'});assert.match(h.html(),/data-only-settings/);
 h.ctx.user.user_metadata.full_name='Ana Paula';h.ctx.redraw();assert.match(h.html(),/>APC<\/button>/);
 h.ctx.user.user_metadata.full_name='Ana Paula de la Cerda';h.ctx.redraw();
 assert.match(h.html(),/>APC<\/button>/);
 assert.equal(h.calls.created.length,0);
});

test('Inbox Settings callback navigates only for the current authorized owner',async()=>{
 let seen;
 const google={calendarRows(){return [];},renderCalendarStatus(ctx){seen=ctx;return '';},renderInbox(ctx){seen=ctx;return '<p>Inbox fixture</p>';}};
 const h=await harness({google});
 const first=seen;assert.equal(typeof first.openSettings,'function');
 first.openSettings();assert.match(h.html(),/>Settings<\/h1>/);assert.match(h.html(),/data-us-settings-panel="mail-calendar"/);assert.deepEqual(h.calls.created,[]);
 h.studio.navigate('inbox');h.ctx.redraw();const stale=seen;
 h.ctx.user={id:'replacement-owner',email:'replacement@example.invalid'};h.ctx.redraw();
 h.studio.navigate('inbox');h.ctx.redraw();const before=h.html();stale.openSettings();assert.equal(h.html(),before);
 const latest=seen;h.invalidate();assert.doesNotThrow(()=>latest.openSettings());
});


const settingsOrder=['company','team','stages','documents','security','mail-calendar','billing','notifications'];
const anaAccount={id:'staff',email:'anapaula@umberinteriordesign.com',user_metadata:{full_name:'Ana Paula de la Cerda'}};
const settingMenu=html=>[...html.matchAll(/<button\b[^>]*data-us-settings-section="([^"]+)"[^>]*>([\s\S]*?)<\/button>/g)].map(([,key,label])=>({key,label:label.replace(/<[^>]+>/g,'').trim()}));
const selectedSettings=html=>[...html.matchAll(/<button\b([^>]*data-us-settings-section="([^"]+)"[^>]*)>/g)].filter(([,attrs])=>/aria-current="page"/.test(attrs)).map(([,attrs,key])=>key);
const settingsPanel=html=>html.slice(html.indexOf('<section class="us-settings-panel"'));
test('APC Settings starts with eight ordered sections in Spanish and English and no eagerly visible private configuration',async()=>{
 const rendered=[],activated=[],google={renderConnections(ctx){rendered.push(ctx);return '<p data-settings-google>Google connections fixture</p>';},activate(ctx){activated.push(ctx);}};
 for(const lang of ['es','en']){
  const h=await harness({google,page:'settings',lang,user:anaAccount});const menu=settingMenu(h.html());assert.deepEqual(menu.map(item=>item.key),settingsOrder);
  const words=lang==='es'?['Empresa','Equipo','Etapas','Documentos','Seguridad','Correo y calendario','Billing','Notificaciones']:['Company','Team','Stages','Documents','Security','Mail and calendar','Billing','Notifications'];
  assert.deepEqual(menu.map(item=>item.label),words);
  assert.deepEqual(selectedSettings(h.html()),[]);assert.match(h.html(),/data-us-settings-panel=""/);assert.doesNotMatch(h.html(),/data-settings-google|Change password|Cambiar contraseña|data-us-google-action="(?:connect|disconnect)"/);
  assert.equal(h.calls.projectData.length,0);h.invalidate();
 }
 assert.equal(rendered.length,0);assert.equal(activated.length,0);
});
test('Only the selected settings section renders and selecting ordinary panels never activates Google or loads projects',async()=>{
 let rendered=0,activated=0;const google={renderConnections(){rendered++;return '<div data-settings-google>Connected fixture</div>';},activate(){activated++;}};
 const h=await harness({google,page:'settings',user:anaAccount});
 for(const key of settingsOrder.filter(key=>key!=='mail-calendar')){
  await h.click({usSettingsSection:key});assert.deepEqual(selectedSettings(h.html()),[key]);assert.equal((h.html().match(/class="us-settings-panel"/g)||[]).length,1);assert.match(h.html(),new RegExp('data-us-settings-panel="'+key+'"'));
  assert.doesNotMatch(h.html(),/data-settings-google/);if(key!=='security')assert.doesNotMatch(settingsPanel(h.html()),/Change password/);
 }
 assert.equal(rendered,0);assert.equal(activated,0);assert.equal(h.calls.projectData.length,0);
 await h.click({usSettingsSection:'mail-calendar'});assert.deepEqual(selectedSettings(h.html()),['mail-calendar']);assert.match(h.html(),/data-settings-google/);assert.ok(rendered>0);assert.ok(activated>0);assert.equal(h.calls.projectData.length,0);
 const before=activated;await h.click({usSettingsSection:'company'});assert.equal(activated,before);assert.doesNotMatch(h.html(),/data-settings-google/);h.invalidate();
});
test('Returning through APC resets the section instead of reopening connection or password settings',async()=>{
 const google={renderConnections(){return '<div data-settings-google>Connected fixture</div>';},renderInbox(){return '<p>Inbox fixture</p>';}};const h=await harness({google,page:'settings',user:anaAccount});
 await h.click({usSettingsSection:'mail-calendar'});assert.match(h.html(),/data-settings-google/);await h.click({usNav:'settings'});assert.deepEqual(selectedSettings(h.html()),[]);assert.doesNotMatch(h.html(),/data-settings-google|Change password/);
 await h.click({usSettingsSection:'security'});assert.match(h.html(),/data-global-settings="security"/);await h.navigate('inbox');await h.click({usNav:'settings'});assert.deepEqual(selectedSettings(h.html()),[]);assert.doesNotMatch(h.html(),/data-global-settings="security"/);h.invalidate();
});
test('Company, Team, Stage, Security, Billing and Notification settings delegate to the global editor',async()=>{
 const h=await harness({page:'settings'});assert.deepEqual(h.calls.settingsRendered,[]);assert.deepEqual(h.calls.settingsActivated,[]);
 for(const key of ['company','team','stages','security','billing','notifications']){
  await h.click({usSettingsSection:key});assert.match(h.html(),new RegExp('data-global-settings="'+key+'"'));assert.equal(h.calls.settingsRendered.at(-1).key,key);assert.equal(h.calls.settingsActivated.at(-1).key,key);
  if(['team','stages'].includes(key))assert.doesNotMatch(settingsPanel(h.html()),/data-us-project=|View and manage access within each project|Open a project to review its stages/);
 }
 assert.deepEqual(h.calls.opened,[]);assert.deepEqual(h.calls.created,[]);assert.equal(h.calls.projectData.length,0);h.invalidate();
});
test('Document settings preserve existing project file routes while Billing opens global configuration',async()=>{
 const h=await harness({page:'settings'});await h.click({usSettingsSection:'documents'});
 assert.match(h.html(),/data-us-nav="files"/);assert.match(h.html(),/data-us-action="new-document"/);assert.deepEqual(h.calls.created,[]);assert.equal(h.calls.projectData.length,0);assert.deepEqual(h.calls.settingsRendered,[]);
 await h.click({usAction:'new-document'});assert.match(h.calls.dialogs.at(-1).html,/data-us-choose-project="p1"/);assert.deepEqual(h.calls.created,[]);
 await h.click({usChooseProject:'p1',usKind:'document'});assert.deepEqual(h.calls.created,['document']);assert.deepEqual(h.calls.opened.at(-1),['p1','documents']);
 await h.navigate('settings');await h.click({usSettingsSection:'billing'});assert.match(h.html(),/data-global-settings="billing"/);assert.equal(h.calls.settingsActivated.at(-1).key,'billing');h.invalidate();
});
test('Leaving a delegated Settings panel deactivates its module without opening unrelated Google connections',async()=>{
 let googleActivations=0;const google={activate(){googleActivations++;}};const h=await harness({page:'settings',google});await h.click({usSettingsSection:'notifications'});assert.match(h.html(),/data-global-settings="notifications"/);const before=h.calls.settingsDeactivated;
 await h.click({usSettingsSection:'documents'});assert.ok(h.calls.settingsDeactivated>before);assert.doesNotMatch(h.html(),/data-global-settings="notifications"/);assert.equal(googleActivations,0);assert.equal(h.calls.projectData.length,0);h.invalidate();
});
test('Inbox and Calendar shortcuts open Mail and Calendar directly only while their owner and Google session remain valid',async()=>{
 let latest;const google={calendarRows(){return [];},renderCalendarStatus(ctx){latest=ctx;return '';},renderInbox(ctx){latest=ctx;return '<p>Inbox fixture</p>';},renderConnections(){return '<p data-settings-google>Google settings fixture</p>';}};
 const h=await harness({google,page:'inbox',user:anaAccount});let epoch=0;h.setContext({googleValid:()=>epoch===0});const first=latest;
 first.openSettings();assert.deepEqual(selectedSettings(h.html()),['mail-calendar']);assert.match(h.html(),/data-settings-google/);assert.equal(h.calls.projectData.length,0);
 await h.navigate('inbox');const stale=latest;epoch=1;h.setContext({googleValid:()=>epoch===1});await h.click({usNav:'settings'});const before=h.html();stale.openSettings();assert.equal(h.html(),before);
 await h.navigate('calendar');await h.click({usAction:'calendar-settings'});assert.deepEqual(selectedSettings(h.html()),['mail-calendar']);assert.match(h.html(),/data-settings-google/);
 await h.navigate('inbox');const oldOwner=latest;h.setContext({user:{id:'replacement',email:'replacement@example.invalid'}});await h.navigate('settings');const changed=h.html();oldOwner.openSettings();assert.equal(h.html(),changed);assert.deepEqual(selectedSettings(h.html()),[]);h.invalidate();assert.doesNotThrow(()=>oldOwner.openSettings());
});
test('Changing owner resets an open settings panel and does not carry over the previous account details',async()=>{
 const google={renderConnections(){return '<p data-settings-google>Old account connections</p>';}};const h=await harness({google,page:'settings',user:anaAccount});await h.click({usSettingsSection:'mail-calendar'});assert.match(h.html(),/data-settings-google/);
 h.setContext({user:{id:'new-owner',email:'new-owner@example.invalid',user_metadata:{full_name:'New Owner'}},projects:[],selected:null,entries:[]});await h.navigate('settings');
 assert.deepEqual(selectedSettings(h.html()),[]);assert.match(h.html(),/data-us-settings-panel=""/);assert.doesNotMatch(h.html(),/Old account connections|anapaula@umberinteriordesign.com/);await h.click({usSettingsSection:'security'});assert.match(h.html(),/new-owner@example.invalid/);assert.doesNotMatch(h.html(),/anapaula@umberinteriordesign.com/);h.invalidate();
});

test('Date-only template events retain their saved company civil day across timezone boundaries with an exclusive end',()=>{
 const m=model(),row=event('new-york-date','2026-12-07T05:00:00Z','2026-12-08T05:00:00Z',{data:{settings_date_only:true,planned_date:'2026-12-07',planned_end_date:'2026-12-08'}}),snapshot=JSON.stringify(row);
 assert.equal(m.point(row.starts_at).day,'2026-12-06');assert.equal(m.segments([row],'2026-12-06').length,0);const day=m.segments([row],'2026-12-07');assert.equal(day.length,1);assert.equal(day[0].band,true);assert.equal(day[0].from,0);assert.equal(day[0].to,1440);assert.equal(m.segments([row],'2026-12-08').length,0);assert.equal(JSON.stringify(row),snapshot);
});


test('global Billing has only Mercury tabs, never loads manual records and ignores removed tabs',async()=>{const rendered=[],activated=[],events=[];const mercury={render(ctx,tab){rendered.push(tab);return '<section data-mercury-fixture>Mercury invoices '+tab+'</section>';},activate(ctx){activated.push(ctx.user.id);},deactivate(){events.push('deactivate');},dispose(){events.push('dispose');}};const h=await harness({page:'billing',mercury});assert.match(h.html(),/data-mercury-fixture/);const tabs=[...h.html().matchAll(/data-us-context="([^"]+)"/g)].map(x=>x[1]);assert.deepEqual(tabs,['Dashboard','Invoices','Payments']);assert.equal(h.calls.projectData.length,0);await h.click({usContext:'Invoices'});assert.equal(rendered.at(-1),'Invoices');await h.click({usContext:'Payments'});assert.equal(rendered.at(-1),'Payments');assert.equal(h.calls.projectData.length,0);const before=rendered.length;for(const removed of ['Portal','Expenses','Credits','Statements'])await h.click({usContext:removed});assert.equal(rendered.length,before);assert.doesNotMatch(h.html(),/Manual portal records|Record invoice|new-invoice/);await h.navigate('projects');assert.ok(events.includes('deactivate'));h.invalidate();assert.ok(events.includes('dispose'));});
test('Billing demonstration is explicitly separate and never opens the Mercury module',async()=>{let rendered=0,activated=0;const h=await harness({page:'billing',mode:'demo',mercury:{render(){rendered++;return '';},activate(){activated++;},deactivate(){},dispose(){}}});assert.match(h.html(),/production account in the live portal/);assert.match(h.html(),/demonstration does not query financial data/);assert.doesNotMatch(h.html(),/Portal tab/);assert.equal(rendered,0);assert.equal(activated,0);assert.equal(h.calls.projectData.length,0);h.invalidate();});

test('failed Mercury loader explains the failure and retries only by explicit action',async()=>{const h=await harness({page:'billing'});let retries=0;h.setContext({mercuryBillingUnavailable:true,retryMercuryBilling(){retries++;}});assert.match(h.html(),/Unable to load the Mercury invoice view/);assert.match(h.html(),/data-us-action="mercury-billing-retry"/);assert.equal(retries,0);await h.click({usAction:'mercury-billing-retry'});assert.equal(retries,1);assert.equal(h.calls.projectData.length,0);h.invalidate();});


test('project Billing only points staff to Mercury and never delegates manual invoice rows or creation',async()=>{const h=await harness({page:'settings'});let projectViews=0;h.setContext({renderProject(){projectViews++;return 'MANUAL INVOICE ROW';},entries:[{id:'manual',project_id:'p1',kind:'invoice',title:'PRIVATE-MANUAL-INVOICE',data:{amount:999,currency:'USD'}}]});await h.navigate('project','invoices');assert.match(h.html(),/View invoices in Billing/);assert.match(h.html(),/data-us-nav="billing"/);assert.doesNotMatch(h.html(),/PRIVATE-MANUAL-INVOICE|MANUAL INVOICE ROW|Record invoice|Pagar|Pay/);assert.equal(projectViews,0);await h.click({usAction:'new-invoice'});await h.click({usChooseProject:'p1',usKind:'invoice'});assert.deepEqual(h.calls.created,[]);h.invalidate();});


test('client contexts never open global Mercury from project Billing or activate its API module',async()=>{let renders=0,activations=0;const h=await harness({page:'settings',mercury:{render(){renders++;return 'PRIVATE';},activate(){activations++;},deactivate(){},dispose(){}}});h.setContext({role:'client',isClient:true});await h.navigate('project','invoices');assert.doesNotMatch(h.html(),/data-us-nav="billing">Open Billing/);await h.navigate('billing');assert.match(h.html(),/Private team section/);assert.equal(renders,0);assert.equal(activations,0);h.invalidate();});

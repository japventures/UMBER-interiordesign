/* Mercury is the source of invoice amounts, references, statuses and payment links. */
window.UMBERMercuryBilling=(()=>{
 'use strict';
 const TABS=new Set(['Dashboard','Invoices','Payments']);
 const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
 const STATES=new Set(['Unpaid','Paid','Cancelled','Processing']);
 const esc=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const tr=(a,b)=>current?.lang==='en'?b:a;
 const freshBalances=()=>({attempted:false,loading:false,loaded:false,accounts:[],fetchedAt:null,error:''});
 const fresh=()=>({attempted:false,loading:false,loaded:false,invoices:[],next:null,seenCursors:new Set(),environment:null,connectionVersion:null,accountScope:null,fetchedAt:null,customersComplete:true,error:'',denied:false,balances:freshBalances()});
 let current=null,identity='',generation=0,tab='',state=fresh(),controller=null,balanceController=null,balanceGeneration=0,bound=false;
 const owner=ctx=>String(ctx?.user?.id||'')+'|'+String(ctx?.mode||'');
 const valid=()=>!!current?.user?.id&&current.mode==='live'&&typeof current.valid==='function'&&current.valid()&&typeof current.settingsRequest==='function'&&current.role!=='client'&&current.isClient!==true;
 const snapshot=()=>({identity,generation,ctx:current});
 const same=s=>s.identity===identity&&s.generation===generation&&s.ctx?.valid?.()&&valid()&&TABS.has(tab);
 const redraw=()=>{if(valid())current.redraw?.();};
 function clearBalances(){balanceGeneration++;balanceController?.abort();balanceController=null;state.balances=freshBalances();}
 function dispose(){generation++;controller?.abort();controller=null;clearBalances();current=null;identity='';tab='';state=fresh();}
 function deactivate(){dispose();}
 function adopt(ctx,next=tab){if(!ctx)return;if(owner(ctx)!==identity||current&&!current.valid?.()){dispose();identity=owner(ctx);}current=ctx;const nextTab=TABS.has(next)?next:'';if(tab==='Dashboard'&&nextTab!=='Dashboard')clearBalances();tab=nextTab;}
 function cents(value){if(typeof value!=='string'||!/^(?:0|[1-9]\d{0,23})\.\d{2}$/.test(value))throw Error('INVALID_MERCURY_RESPONSE');return BigInt(value.replace('.',''));}
 function signedCents(value){if(typeof value!=='string'||!/^-(?:[1-9]\d{0,23}\.\d{2}|0\.(?:0[1-9]|[1-9]\d))$|^(?:0|[1-9]\d{0,23})\.\d{2}$/.test(value))throw Error('INVALID_MERCURY_RESPONSE');return BigInt(value.replace('.',''));}
 function parseBalances(value,version){
  if(value?.environment!=='production'||value?.connection_version!==version)throw Object.assign(Error('BILLING_CONNECTION_CHANGED'),{code:'BILLING_CONNECTION_CHANGED',status:409});
  if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).some(key=>!['source','environment','scope','connection_version','fetched_at','accounts'].includes(key))||value.source!=='mercury'||value.scope!=='active_mercury_accounts'||!Number.isSafeInteger(value.connection_version)||value.connection_version<1||typeof value.fetched_at!=='string'||!Number.isFinite(Date.parse(value.fetched_at))||!Array.isArray(value.accounts)||value.accounts.length>1000)throw Error('INVALID_MERCURY_RESPONSE');
  const seen=new Set(),accounts=value.accounts.map(row=>{
   if(!row||typeof row!=='object'||Array.isArray(row)||Object.keys(row).some(key=>!['id','name','last4','currency','current_balance','available_balance'].includes(key))||!UUID.test(row.id||'')||seen.has(row.id.toLowerCase())||typeof row.name!=='string'||!row.name.trim()||row.name.length>120||/[\u0000-\u001f\u007f]/u.test(row.name)||row.last4!==null&&(typeof row.last4!=='string'||!/^\d{4}$/.test(row.last4))||row.currency!=='USD')throw Error('INVALID_MERCURY_RESPONSE');
   signedCents(row.current_balance);signedCents(row.available_balance);seen.add(row.id.toLowerCase());return {id:row.id,name:row.name,last4:row.last4,currency:row.currency,current_balance:row.current_balance,available_balance:row.available_balance};
  });return {accounts,fetchedAt:value.fetched_at};
 }
 function paymentUrl(value){if(typeof value!=='string'||value.length>2048)return null;try{const u=new URL(value);return u.protocol==='https:'&&u.hostname==='app.mercury.com'&&!u.port&&!u.username&&!u.password&&!u.search&&!u.hash&&/^\/pay\/[A-Za-z0-9_-]+$/.test(u.pathname)?u.href:null;}catch{return null;}}
 function civil(value){if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value)||!Number.isFinite(Date.parse(value+'T12:00:00Z'))||new Date(value+'T12:00:00Z').toISOString().slice(0,10)!==value)throw Error('INVALID_MERCURY_RESPONSE');return value;}
 const today=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'America/Chicago',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
 function accountScope(value){if(value===undefined)return null;if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).some(key=>!['name','last4'].includes(key))||typeof value.name!=='string'||!value.name.trim()||value.name.length>120||/[\u0000-\u001f\u007f]/u.test(value.name)||typeof value.last4!=='string'||!/^\d{4}$/.test(value.last4))throw Error('INVALID_MERCURY_RESPONSE');return {name:value.name,last4:value.last4};}
 function parse(value,cursor){
  if(value?.environment==='sandbox')throw Object.assign(Error('MERCURY_PRODUCTION_REQUIRED'),{code:'MERCURY_PRODUCTION_REQUIRED',status:409});
  if(value?.source!=='mercury'||!Number.isSafeInteger(value.connection_version)||value.connection_version<1||!['production','sandbox'].includes(value.environment)||typeof value.fetched_at!=='string'||!Number.isFinite(Date.parse(value.fetched_at))||!Array.isArray(value.invoices)||value.invoices.length>100||typeof value.customers_complete!=='boolean'||value.next_cursor!==null&&!UUID.test(value.next_cursor||''))throw Error('INVALID_MERCURY_RESPONSE');
  const scope=accountScope(value.account_scope);
  if(cursor&&(value.environment!==state.environment||value.connection_version!==state.connectionVersion||JSON.stringify(scope)!==JSON.stringify(state.accountScope)))throw Object.assign(Error('BILLING_CONNECTION_CHANGED'),{code:'BILLING_CONNECTION_CHANGED',status:409});
  if(cursor&&(value.next_cursor===cursor||value.next_cursor&&state.seenCursors.has(value.next_cursor)))throw Error('MERCURY_CURSOR_LOOP');
  const ids=new Set(),invoices=value.invoices.map(i=>{
   if(!UUID.test(i?.id||'')||ids.has(i.id)||typeof i.invoice_number!=='string'||i.invoice_number.length>299||i.customer_id!==null&&!UUID.test(i.customer_id||'')||i.customer_name!==null&&typeof i.customer_name!=='string'||typeof i.currency!=='string'||!/^[A-Z]{3}$/.test(i.currency)||!STATES.has(i.status)||i.payment_url!==null&&typeof i.payment_url!=='string')throw Error('INVALID_MERCURY_RESPONSE');
   ids.add(i.id);cents(i.amount);return {id:i.id,invoice_number:i.invoice_number,customer_id:i.customer_id,customer_name:i.customer_name===null?null:i.customer_name.slice(0,500),amount:i.amount,currency:i.currency,status:i.status,invoice_date:civil(i.invoice_date),due_date:i.due_date===null?null:civil(i.due_date),payment_url:paymentUrl(i.payment_url)};
  });
  if(value.next_cursor&&ids.has(value.next_cursor)&&cursor===value.next_cursor)throw Error('MERCURY_CURSOR_LOOP');
  return {invoices,next:value.next_cursor,environment:value.environment,connectionVersion:value.connection_version,accountScope:scope,fetchedAt:value.fetched_at,customersComplete:value.customers_complete};
 }
 function summary(invoices,day=today()){
  const groups=new Map();for(const i of invoices){if(i.status==='Cancelled')continue;let g=groups.get(i.currency);if(!g){g={currency:i.currency,unpaid:0n,paid:0n,processing:0n,overdue:0n,count:0};groups.set(i.currency,g);}const n=cents(i.amount);g.count++;if(i.status==='Paid')g.paid+=n;else if(i.status==='Processing')g.processing+=n;else if(i.status==='Unpaid'){g.unpaid+=n;if(i.due_date&&i.due_date<day)g.overdue+=n;}}
  return [...groups.values()].sort((a,b)=>a.currency.localeCompare(b.currency));
 }
 function money(value,currency){const amount=typeof value==='bigint'?value:cents(value),absolute=amount<0n?-amount:amount,whole=absolute/100n,decimals=String(absolute%100n).padStart(2,'0');const formatted=new Intl.NumberFormat(current?.lang==='en'?'en-US':'es-MX',{maximumFractionDigits:0}).format(whole);return esc(currency)+' '+(amount<0n?'−':'')+formatted+'.'+decimals;}
 function date(value){if(!value)return '—';try{return new Intl.DateTimeFormat(current?.lang==='en'?'en-US':'es-MX',{dateStyle:'medium',timeZone:'America/Chicago'}).format(new Date(value+'T12:00:00Z'));}catch{return '—';}}
 function instant(value){try{return new Intl.DateTimeFormat(current?.lang==='en'?'en-US':'es-MX',{dateStyle:'medium',timeStyle:'short',timeZone:'America/Chicago'}).format(new Date(value));}catch{return '';}}
 function stateName(value){return {Unpaid:tr('Pendiente','Unpaid'),Paid:tr('Pagada','Paid'),Cancelled:tr('Cancelada','Cancelled'),Processing:tr('En proceso','Processing')}[value]||value;}
 function button(label,action,disabled=state.loading||state.balances.loading){return '<button type="button" class="up-secondary" data-us-mercury-action="'+action+'" '+(disabled?'disabled':'')+'>'+esc(label)+'</button>';}
 function table(rows){if(!rows.length)return '<p class="us-mb-empty">'+tr(tab==='Payments'?'No hay facturas con estado Pagada entre las consultadas.':'No hay facturas Mercury en esta consulta.',tab==='Payments'?'No consulted invoices have Paid status.':'No Mercury invoices in this query.')+'</p>';return '<div class="us-mb-table-wrap"><table class="us-mb-table"><thead><tr><th>'+tr('Factura','Invoice')+'</th><th>'+tr('Cliente','Customer')+'</th><th>'+tr('Emisión','Invoice date')+'</th><th>'+tr('Vencimiento','Due date')+'</th><th>'+tr('Importe nominal','Invoice amount')+'</th><th>'+tr('Estado en Mercury','Mercury status')+'</th><th>'+tr('Enlace','Link')+'</th></tr></thead><tbody>'+rows.map(i=>'<tr><td><strong>'+esc(i.invoice_number||i.id)+'</strong></td><td>'+esc(i.customer_name||tr('Cliente Mercury','Mercury customer'))+'</td><td>'+esc(date(i.invoice_date))+'</td><td>'+esc(date(i.due_date))+'</td><td>'+money(i.amount,i.currency)+'</td><td><span class="us-mb-badge">'+esc(stateName(i.status))+'</span>'+(i.status==='Unpaid'&&i.due_date&&i.due_date<today()?'<small>'+tr('Vencida','Past due')+'</small>':'')+'</td><td>'+(i.payment_url?'<a class="us-mb-link" href="'+esc(i.payment_url)+'" target="_blank" rel="noopener noreferrer" referrerpolicy="no-referrer" data-native>'+tr('Ver factura en Mercury','View invoice in Mercury')+'</a>':'—')+'</td></tr>').join('')+'</tbody></table></div>';}
 function metrics(){return '<div class="us-mb-metrics">'+summary(state.invoices).map(g=>'<article class="us-mb-metric"><h3>'+esc(g.currency)+'</h3><dl><div><dt>'+tr('Pendiente · nominal','Unpaid · invoice amount')+'</dt><dd>'+money(g.unpaid,g.currency)+'</dd></div><div><dt>'+tr('Vencido · nominal','Past due · invoice amount')+'</dt><dd>'+money(g.overdue,g.currency)+'</dd></div><div><dt>'+tr('En proceso · nominal','Processing · invoice amount')+'</dt><dd>'+money(g.processing,g.currency)+'</dd></div><div><dt>'+tr('Pagadas · nominal','Paid · invoice amount')+'</dt><dd>'+money(g.paid,g.currency)+'</dd></div></dl></article>').join('')+'</div>';}
 function balances(){
  const b=state.balances;let html='<section class="us-mb-bank" aria-label="'+tr('Cuentas bancarias activas · USD','Active bank accounts · USD')+'"><h3>'+tr('Cuentas bancarias activas · USD','Active bank accounts · USD')+'</h3><p class="us-mb-note">'+tr('Saldos bancarios consultados en Mercury. No incluye Treasury ni tarjetas de crédito. No son los totales de las facturas.','Bank balances retrieved from Mercury. Excludes Treasury and credit cards. They are separate from invoice totals.')+'</p>';
  if(b.loading)html+='<p class="us-mb-status" role="status">'+tr('Consultando saldos…','Loading bank balances…')+'</p>';
  if(b.error)html+='<div class="us-mb-error" role="alert"><p>'+esc(b.error)+'</p><div class="us-mb-actions">'+button(tr('Reintentar saldos','Retry balances'),'balances')+'</div></div>';
  if(b.loaded){html+='<p class="us-mb-bank-time">'+tr('Consulta de saldos: ','Balances fetched: ')+esc(instant(b.fetchedAt))+'</p>';html+=b.accounts.length?'<div class="us-mb-metrics">'+b.accounts.map(a=>'<article class="us-mb-metric us-mb-account"><h4>'+esc(a.name)+(a.last4?' · •••• '+esc(a.last4):'')+'</h4><dl><div><dt>'+tr('Saldo actual','Current balance')+'</dt><dd>'+money(signedCents(a.current_balance),a.currency)+'</dd></div><div><dt>'+tr('Saldo disponible','Available balance')+'</dt><dd>'+money(signedCents(a.available_balance),a.currency)+'</dd></div></dl></article>').join('')+'</div>':'<p class="us-mb-empty">'+tr('Mercury no devolvió cuentas activas para esta conexión.','Mercury returned no active accounts for this connection.')+'</p>';}
  return html+'</section>';
 }
 function fatalSnapshot(e){
  generation++;controller?.abort();controller=null;clearBalances();state=fresh();state.attempted=true;state.denied=[401,403].includes(Number(e?.status));
  state.error=e?.code==='MERCURY_PRODUCTION_REQUIRED'?tr('Billing sólo muestra facturas reales de producción. Configura la cuenta de Mercury de producción en Settings > Billing.','Billing only shows real production invoices. Configure the production Mercury account in Settings > Billing.'):state.denied?tr('Tu cuenta no tiene permiso para consultar la facturación de Mercury.','Your account does not have permission to view Mercury invoices.'):tr('La conexión de Mercury cambió o no está disponible. Revisa Settings > Billing y actualiza la consulta.','The Mercury connection changed or is unavailable. Review Settings > Billing and refresh.');
  redraw();
 }
 async function loadBalances({retry=false}={}){
  if(!valid()||tab!=='Dashboard'||!state.loaded||state.loading||state.balances.loading||state.balances.attempted&&!retry)return;
  clearBalances();const b=state.balances,s=snapshot(),ticket=balanceGeneration,version=state.connectionVersion;
  const activeController=new AbortController();balanceController=activeController;b.loading=true;b.attempted=true;redraw();
  const currentRead=()=>!activeController.signal.aborted&&ticket===balanceGeneration&&same(s)&&tab==='Dashboard'&&state.balances===b;
  try{
   const value=await s.ctx.settingsRequest({action:'billing_mercury_accounts',expected_connection_version:version},{signal:activeController.signal});
   if(!currentRead())return;if(value?.error)throw Object.assign(Error(String(value.error)),{code:value.error,status:value.status});
   const result=parseBalances(value,version);b.accounts=result.accounts;b.fetchedAt=result.fetchedAt;b.loaded=true;
  }catch(e){if(currentRead()&&e?.name!=='AbortError'){
   if([401,403,409].includes(Number(e?.status))||/^(?:BILLING_NOT_CONFIGURED|BILLING_PROVIDER_NOT_CONNECTED|BILLING_PROVIDER_CREDENTIAL_REJECTED|BILLING_CREDENTIAL_CHANGED|BILLING_VERSION_CONFLICT|BILLING_CONNECTION_CHANGED)$/.test(e?.code||'')){
    fatalSnapshot(e);
   }else b.error=tr('No pudimos consultar los saldos bancarios. Puedes reintentarlo; las facturas conservan su propia consulta.','Unable to load bank balances. You can retry; invoices retain their separate query.');
  }}finally{if(ticket===balanceGeneration&&same(s)&&state.balances===b){b.loading=false;if(balanceController===activeController)balanceController=null;redraw();}else if(same(s))redraw();}
 }
 async function load({append=false}={}){
  if(!valid()||!TABS.has(tab)||state.loading||append&&!state.next)return;
  const cursor=append?state.next:null;
  if(cursor&&state.seenCursors.has(cursor)){state.error=tr('La paginación devolvió un cursor repetido. Actualiza para consultar de nuevo.','Pagination returned a repeated cursor. Refresh to query again.');state.next=null;redraw();return;}
  if(!append){clearBalances();state=fresh();}
  const s=snapshot();
  controller=new AbortController();const activeController=controller;state.loading=true;state.attempted=true;state.error='';state.denied=false;redraw();
  try{
   const value=await s.ctx.settingsRequest({action:'billing_mercury_invoices',...(cursor?{cursor,expected_connection_version:state.connectionVersion}:{})},{signal:activeController.signal});
   if(activeController.signal.aborted||!same(s))return;
   if(value?.error)throw Object.assign(Error(String(value.error)),{code:value.error,status:value.status});
   const result=parse(value,cursor);
   if(cursor){state.seenCursors.add(cursor);state.invoices=[...new Map([...state.invoices,...result.invoices].map(i=>[i.id,i])).values()];state.customersComplete=state.customersComplete&&result.customersComplete;}
   else{state.seenCursors=new Set();state.invoices=result.invoices;state.customersComplete=result.customersComplete;}
   state.environment=result.environment;state.connectionVersion=result.connectionVersion;state.accountScope=result.accountScope;state.fetchedAt=result.fetchedAt;state.next=result.next;state.loaded=true;
  }catch(e){if(!activeController.signal.aborted&&same(s)&&e?.name!=='AbortError'){
   if([401,403,409].includes(Number(e?.status))||/^(?:BILLING_NOT_CONFIGURED|BILLING_PROVIDER_NOT_CONNECTED|BILLING_PROVIDER_CREDENTIAL_REJECTED|BILLING_CREDENTIAL_CHANGED|BILLING_VERSION_CONFLICT)$/.test(e?.code||'')){fatalSnapshot(e);}
   else if(e?.code==='BILLING_NOT_CONFIGURED'||e?.code==='BILLING_PROVIDER_NOT_CONNECTED'){state.error=tr('Conecta Mercury desde Settings > Billing para consultar sus facturas.','Connect Mercury in Settings > Billing to view its invoices.');}
   else if(e?.message==='ACCESS_CHECK_TIMEOUT'||e?.code==='ACCESS_CHECK_TIMEOUT')state.error=tr('La consulta de Mercury tardó demasiado. Vuelve a intentar con Actualizar.','The Mercury query took too long. Try again using Refresh.');
   else state.error=tr('No pudimos consultar las facturas de Mercury. Vuelve a intentar con Actualizar.','Unable to load Mercury invoices. Try again using Refresh.');
  }}finally{if(same(s)){state.loading=false;if(controller===activeController)controller=null;redraw();}}
 }
 function render(ctx,next){adopt(ctx,next);bind();if(!valid()||!TABS.has(tab)){deactivate();return '';}
  let html='<header class="us-mb-header"><div><h2>'+tr('Facturas de Mercury','Mercury invoices')+'</h2><p>'+tr('Fuente: Mercury','Source: Mercury')+(state.environment?' · '+esc(state.environment==='sandbox'?'Sandbox':tr('Producción','Production')):'')+'</p>'+(state.accountScope?'<p>'+tr('Cuenta: ','Account: ')+esc(state.accountScope.name)+' · •••• '+esc(state.accountScope.last4)+'</p>':'')+'</div><div class="us-mb-actions">'+button(tr('Actualizar','Refresh'),'refresh')+'</div></header>';
  if(state.error)html+='<p class="us-mb-error" role="alert">'+esc(state.error)+'</p>';
  if(state.loading)html+='<p class="us-mb-status" role="status">'+tr('Consultando facturas…','Loading invoices…')+'</p>';
  if(state.loaded){html+='<p class="us-mb-status">'+state.invoices.length+' '+tr('facturas consultadas','invoices consulted')+(state.next?' · '+tr('Resultado parcial; carga las siguientes páginas para completar la consulta.','Partial result; load the next pages to complete the query.'):'')+(state.fetchedAt?' · '+tr('Consulta: ','Fetched: ')+esc(instant(state.fetchedAt)):'')+'</p><p class="us-mb-note">'+tr('Los importes son el total nominal de cada factura. No representan un saldo pendiente confirmado ni detallan abonos. Las canceladas se excluyen de los totales.','Amounts are each invoice’s total amount. They do not represent a confirmed remaining balance or partial payments. Cancelled invoices are excluded from totals.')+'</p>';
   if(!state.customersComplete)html+='<p class="us-mb-note">'+tr('Se consultó una parte del catálogo de clientes; pueden faltar nombres.','Only part of the customer catalogue was consulted; names may be missing.')+'</p>';
   if(tab==='Dashboard')html+=balances()+'<h3>'+tr('Resumen de facturas consultadas','Consulted invoice summary')+'</h3>'+metrics();
   if(tab==='Payments')html+='<p class="us-mb-note">'+tr('Facturas con estado Pagada en Mercury. Esta vista no es un historial de movimientos bancarios.','Invoices with Paid status in Mercury. This view is not a bank transaction ledger.')+'</p>';
   html+=table(state.invoices.filter(i=>tab!=='Payments'||i.status==='Paid'));
   if(state.next)html+='<div class="us-mb-actions">'+button(tr('Cargar más','Load more'),'more')+'</div>';
  }else if(!state.loading&&!state.error)html+='<p class="us-mb-status" role="status">'+tr('Preparando consulta de Mercury…','Preparing Mercury query…')+'</p>';
  return '<section class="us-mercury-billing" data-us-mercury-billing aria-busy="'+(state.loading||state.balances.loading)+'">'+html+'</section>';
 }
 function activate(ctx){if(ctx)adopt(ctx,tab);bind();if(valid()&&TABS.has(tab)&&!state.attempted)void load();else if(valid()&&tab==='Dashboard'&&state.loaded&&!state.loading&&!state.balances.attempted)void loadBalances();}
 function bind(){if(bound||typeof document==='undefined')return;bound=true;document.addEventListener('click',async event=>{if(!valid()||!TABS.has(tab))return;const b=event.target.closest?.('[data-us-mercury-action]');if(!b||b.disabled||!b.closest?.('#umber-portal')||!b.closest?.('[data-us-mercury-billing]'))return;event.preventDefault();if(b.dataset.usMercuryAction==='refresh')await load();else if(b.dataset.usMercuryAction==='more')await load({append:true});else if(b.dataset.usMercuryAction==='balances')await loadBalances({retry:true});});}
 return {render,activate,deactivate,dispose,model:{cents,signedCents,paymentUrl,summary}};
})();

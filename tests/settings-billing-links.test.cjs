const {test}=require('node:test');
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const text=fs.readFileSync(path.join(__dirname,'..','portal.js'),'utf8');
const start=text.indexOf(' const mercuryPaymentUrl='),end=text.indexOf(' const invoicePayment=e=>',start);
const c={URL};vm.runInNewContext(text.slice(start,end)+';this.parse=invoicePaymentUrl;',c);
test('invoice links preserve Mercury and allow only the three official Stripe payment hosts',()=>{for(const url of ['https://mercury.com/pay/example','https://invoice.mercury.com/example','https://buy.stripe.com/example','https://invoice.stripe.com/i/example','https://checkout.stripe.com/c/pay/example'])assert.equal(c.parse(url),url);});
test('invoice links reject credentialed, insecure, custom-port and look-alike payment URLs',()=>{for(const url of ['javascript:alert(1)','http://buy.stripe.com/x','https://buy.stripe.com.evil.example/x','https://evil.example/buy.stripe.com/x','https://user:pass@checkout.stripe.com/x','https://invoice.stripe.com:8443/x','https://checkout.stripe.com/'])assert.equal(c.parse(url),null,url);});

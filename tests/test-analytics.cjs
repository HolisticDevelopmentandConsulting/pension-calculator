const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const path=require('node:path');
const root=fs.existsSync(path.join(__dirname,'analytics.js'))?__dirname:path.resolve(__dirname,'..');
const originalPath=fs.existsSync(path.join(root,'index.original.html'))?path.join(root,'index.original.html'):path.join(__dirname,'fixtures/index.original.html');
const stats=require(path.join(root,'analytics.js'));
const input={chapter:3,sector:'gov',sex:'m',age:55,service:25,salary:1700,result:1350,resultType:'pension',eligible:true};
function fixture(config={},privacy={}){
 const sent=[],timers=new Map(),events={},elements={},pageEvents={};let id=0;
 elements.analyticsNotice={textContent:''};elements.analyticsOptOut={addEventListener:(k,f)=>events['opt:'+k]=f};
 const doc={readyState:'complete',getElementById:k=>elements[k],addEventListener:(k,f)=>events[k]=f};
 Object.defineProperty(doc,'cookie',{get(){throw Error('cookies forbidden');},set(){throw Error('cookies forbidden');}});
 const w={document:doc,navigator:privacy,PENSION_ANALYTICS_CONFIG:{enabled:true,projectUrl:'https://exampleproject.supabase.co',publishableKey:'sb_publishable_publictest',...config},
  fetch:(url,options)=>{sent.push({url,options});return Promise.resolve({ok:true});},
  setTimeout:f=>{timers.set(++id,f);return id;},clearTimeout:k=>timers.delete(k),addEventListener:(k,f)=>pageEvents[k]=f};
 for(const key of ['localStorage','sessionStorage']) Object.defineProperty(w,key,{get(){throw Error('persistent storage forbidden');}});
 const api=stats.install(w);
 return {w,api,sent,events,elements,pageEvents,mark:(target=true)=>events.input({isTrusted:true,target:{closest:()=>target?{}:null}}),flush:()=>{for(const [k,f]of [...timers]){timers.delete(k);f();}},calc:(x=input)=>api.record(x)};
}
test('payload contains bins and fixed fields, never raw inputs',()=>{
 const b=stats.bucket({...input,name:'do not transmit',phone:'99999999'});
 assert.deepEqual(Object.keys(b).sort(),['age','chapter','eligibility','kind','result','result_type','salary','sector','service','sex'].sort());
 assert.equal(b.salary,'1500-1999');assert.equal(b.age,'55-64');assert.equal(b.service,'25-29');assert.equal(b.result,'1000-1499');
 assert(!JSON.stringify(b).includes('1700'));assert(!JSON.stringify(b).includes('99999999'));
});
test('age bucket boundaries',()=>{for(const [n,label]of [[18,'18-24'],[24,'18-24'],[25,'25-34'],[35,'35-44'],[45,'45-54'],[55,'55-64'],[65,'65-80'],[80,'65-80']])assert.equal(stats.bucket({...input,age:n}).age,label);});
test('salary bucket boundaries',()=>{for(const [n,label]of [[0,'0-499'],[499.99,'0-499'],[500,'500-999'],[1000,'1000-1499'],[1500,'1500-1999'],[2000,'2000-2499'],[2500,'2500-3499'],[3500,'3500+']])assert.equal(stats.bucket({...input,salary:n}).salary,label);});
test('service bucket boundaries',()=>{for(const [n,label]of [[0,'0-4'],[5,'5-9'],[10,'10-14'],[15,'15-19'],[20,'20-24'],[25,'25-29'],[30,'30-34'],[35,'35-39'],[40,'40-45'],[45,'40-45']])assert.equal(stats.bucket({...input,service:n}).service,label);});
test('invalid numeric and category input omitted',()=>{for(const x of [{age:NaN},{age:17},{age:81},{service:46},{salary:-1},{result:Infinity},{sex:'x'},{chapter:9},{eligible:'yes'},{resultType:'anything'},{sector:'x'}])assert.equal(stats.bucket({...input,...x}),null);});
test('sector cannot carry arbitrary text for military/self-employed',()=>{assert.equal(stats.bucket({...input,chapter:4,sector:'secret'}).sector,'military');assert.equal(stats.bucket({...input,chapter:5,sector:'secret'}).sector,'self');});
test('gratuity and pension result ranges are separate',()=>{const b=stats.bucket({...input,resultType:'gratuity',result:21500,eligible:false});assert.equal(b.result,'20000-29999');assert.equal(b.eligibility,'gratuity');});
test('page visit counted once; initial default calculation not counted',()=>{const f=fixture();f.calc();f.flush();assert.equal(f.sent.length,1);assert.deepEqual(JSON.parse(f.sent[0].options.body),{payload:{kind:'visit'}});});
test('calculation waits for real interaction and debounce',()=>{const f=fixture();f.mark();f.calc();assert.equal(f.sent.length,1);f.calc({...input,salary:1750});f.flush();assert.equal(f.sent.length,2);});
test('identical redraws do not count twice',()=>{const f=fixture();f.mark();f.calc();f.flush();f.mark();f.calc();f.flush();assert.equal(f.sent.length,2);});
test('different calculations inside the same bins still count separately',()=>{const f=fixture();f.mark();f.calc();f.flush();f.mark();f.calc({...input,salary:1750});f.flush();assert.equal(f.sent.length,3);});
test('copy and unrelated clicks are not calculations',()=>{const f=fixture();f.mark(false);f.calc();f.flush();assert.equal(f.sent.length,1);});
test('synthetic scripted input is not counted',()=>{const f=fixture();f.events.input({isTrusted:false,target:{closest:()=>({})}});f.calc();f.flush();assert.equal(f.sent.length,1);});
test('privacy opt-out cancels pending events',()=>{const f=fixture();f.mark();f.calc();f.elements.analyticsOptOut.checked=true;f.events['opt:change']();f.flush();assert.equal(f.sent.length,1);});
test('browser DNT and global privacy control suppress all telemetry',()=>{for(const privacy of [{doNotTrack:'1'},{globalPrivacyControl:true}]){const f=fixture({},privacy);f.mark();f.calc();f.flush();assert.equal(f.sent.length,0);f.elements.analyticsOptOut.checked=false;f.events['opt:change']();assert.equal(f.sent.length,0);}});
test('unconfigured collector sends nothing without public operational messages',()=>{for(const config of [{enabled:false},{projectUrl:''},{publishableKey:''}]){const f=fixture(config);f.mark();f.calc();f.flush();assert.equal(f.sent.length,0);assert.doesNotMatch(f.elements.analyticsNotice.textContent,/غير مفعّل/);}});
test('no admin secret or foreign endpoint can be configured',()=>{for(const config of [{projectUrl:'http://exampleproject.supabase.co'},{projectUrl:'https://evil.example'},{projectUrl:'https://exampleproject.supabase.co/other'},{publishableKey:'sb_secret_NEVER'},{publishableKey:'legacy-jwt-admin-key'}])assert.equal(fixture(config).sent.length,0);});
test('transport omits identifiers, cookies, referrer and raw values',()=>{const f=fixture();f.mark();f.calc();f.flush();const x=f.sent[1];assert.equal(x.options.credentials,'omit');assert.equal(x.options.referrerPolicy,'no-referrer');assert.equal(x.options.cache,'no-store');assert.deepEqual(Object.keys(x.options.headers).sort(),['Content-Type','apikey'].sort());assert(!/phone|name|user_id|session|visitor|timestamp|1700|1350/.test(x.options.body));});
test('unknown send outcome is not automatically retried',()=>{const f=fixture();f.w.fetch=()=>Promise.reject(Error('unknown'));f.mark();f.calc();f.flush();f.mark();f.calc();f.flush();assert.equal(f.sent.length,1);});
test('analytics errors cannot stop calculator execution',()=>{const f=fixture();f.w.fetch=()=>{throw Error('blocked')};f.mark();assert.doesNotThrow(()=>{f.calc();f.flush();});});
test('pagehide flushes pending state once',()=>{const f=fixture();f.mark();f.calc();f.pageEvents.pagehide();f.flush();assert.equal(f.sent.length,2);});
test('public notice explicitly describes anonymized aggregate storage',()=>{const f=fixture();assert.match(f.elements.analyticsNotice.textContent,/مجمّعة/);assert.match(f.elements.analyticsNotice.textContent,/فئات/);assert.match(f.elements.analyticsNotice.textContent,/لا تُحفظ أسماء/);});
// Run the complete original calculator and instrumented calculator against the
// same minimal DOM, verifying deployment changes do not alter its outputs.
function runCalculator(html,chapter,sector,sex,values){
 const elements={},handlers={};
 function el(id){if(!elements[id])elements[id]={value:'',style:{},textContent:'',innerHTML:'',className:'',validity:{valid:true},children:[],addEventListener:(k,f)=>{handlers[id+':'+k]=f;},setAttribute(){},getAttribute(){return ''}};return elements[id];}
 for(const [id,value]of Object.entries({ageNum:'55',svcNum:'25',svcMonths:'0',salNum:'1700',suppNum:'0',family:'single',...values}))el(id).value=value;
 for(const id of ['ageRange','svcRange','salRange']){el(id).min='0';el(id).max='100000';}
 const chapters={addEventListener:(k,f)=>handlers.chapter=f};
 const document={getElementById:el,querySelector:()=>chapters,querySelectorAll:()=>[]};
 const context={document,window:{PensionStats:{record(){}}},navigator:{},setTimeout(){}};
 const script=[...html.matchAll(/<script>([\s\S]*?)<\/script>/g)][0][1];vm.runInNewContext(script,context);
 function button(value,attr){return{getAttribute:k=>k===attr?String(value):'',closest(){return this}};}
 handlers.chapter({target:button(chapter,'data-ch')});handlers['sectorSeg:click']({target:button(sector,'data-v')});handlers['sexSeg:click']({target:button(sex,'data-v')});
 return Object.fromEntries(['resCap','resBig','resPer','resLines','resVerdict','scenBody','howText'].map(id=>[id,{text:el(id).textContent,html:el(id).innerHTML}]));
}
test('all original calculator outputs preserved across 72 scenarios',()=>{
 const original=fs.readFileSync(originalPath,'utf8'),updated=fs.readFileSync(path.join(root,'index.html'),'utf8');
 for(const ch of [3,4,5])for(const sector of ['gov','priv'])for(const sex of ['m','f'])for(const [age,service]of [[30,5],[45,15],[50,20],[55,25],[60,30],[65,35]]){
  const v={ageNum:String(age),svcNum:String(service),salNum:'1700',suppNum:'120'};assert.deepEqual(runCalculator(updated,ch,sector,sex,v),runCalculator(original,ch,sector,sex,v));
 }
});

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
 let copied='';el('remunerationNote').textContent=(html.match(/id="remunerationNote"[^>]*>([^<]*)/)||[])[1]||'';
 const context={document,window:{PensionStats:{record(){}}},navigator:{clipboard:{writeText(text){copied=text;return{then(fn){fn();}};}}},setTimeout(){}};
 const script=[...html.matchAll(/<script>([\s\S]*?)<\/script>/g)][0][1];vm.runInNewContext(script,context);
 function button(value,attr){return{getAttribute:k=>k===attr?String(value):'',closest(){return this}};}
 handlers.chapter({target:button(chapter,'data-ch')});handlers['sectorSeg:click']({target:button(sector,'data-v')});handlers['sexSeg:click']({target:button(sex,'data-v')});
 el('resLines').children=[...el('resLines').innerHTML.matchAll(/<div>([\s\S]*?)<\/div>/g)].map(x=>({textContent:x[1].replace(/<[^>]+>/g,'')}));
 if(handlers['copyBtn:click'])handlers['copyBtn:click'].call(el('copyBtn'));
 const output=Object.fromEntries(['resCap','resBig','resPer','resLines','resVerdict','scenBody','howText','salaryImpact'].map(id=>[id,{text:el(id).textContent,html:el(id).innerHTML}]));output.copied=copied;output.copyDisabled=el('copyBtn').disabled===true;return output;
}
test('monthly pension and unrelated breakdown outputs preserved across 72 scenarios',()=>{
 const original=fs.readFileSync(originalPath,'utf8'),updated=fs.readFileSync(path.join(root,'index.html'),'utf8');
 for(const ch of [3,4,5])for(const sector of ['gov','priv'])for(const sex of ['m','f'])for(const [age,service]of [[30,5],[45,15],[50,20],[55,25],[60,30],[65,35]]){
  const v={ageNum:String(age),svcNum:String(service),salNum:'1700',suppNum:'120'};const a=runCalculator(updated,ch,sector,sex,v),b=runCalculator(original,ch,sector,sex,v);
  for(const k of ['howText','copied','salaryImpact','copyDisabled']){delete a[k];delete b[k];}
  for(const o of [a,b])o.resLines.html=o.resLines.html.replace(/<div><span>المكافأة المالية[\s\S]*?<\/b><\/div>/g,'');
  // Approved text-only wording correction; financial outputs must still match.
  const normalized=x=>JSON.parse(JSON.stringify(x).replaceAll('مبچر','مبكر').replaceAll('السن العادية','السن التالي'));
  assert.deepEqual(normalized(a),normalized(b));
 }
});

const current=()=>fs.readFileSync(path.join(root,'index.html'),'utf8');
test('low salaries produce changing basic figures with an explicit minimum explanation',()=>{
 const a=runCalculator(current(),3,'gov','m',{ageNum:'55',svcNum:'25',family:'married',salNum:'500'});
 const b=runCalculator(current(),3,'gov','m',{ageNum:'55',svcNum:'25',family:'married',salNum:'1290'});
 assert.match(a.resBig.html,/1,126/);assert.match(b.resBig.html,/1,126/);
 assert.match(a.resLines.html,/425 دينار/);assert.match(b.resLines.html,/1,097 دينار/);
 assert.match(a.salaryImpact.text,/الراتب المدخل: 500 دينار/);assert.match(a.salaryImpact.text,/قبل الرفع: 425 دينار/);assert.match(a.salaryImpact.text,/701 دينار/);assert.match(a.salaryImpact.text,/لذلك يبقى الإجمالي/);
 assert.notEqual(a.salaryImpact.text,b.salaryImpact.text);assert.equal(a.copyDisabled,false);
});
test('chapter five band500 shows pension425 with no minimum topup and responds below1290',()=>{
 const a=runCalculator(current(),5,'gov','m',{ageNum:'55',svcNum:'25',salNum:'500'});
 const b=runCalculator(current(),5,'gov','m',{ageNum:'55',svcNum:'25',salNum:'400'});
 assert.match(a.resBig.html,/425/);assert.match(b.resBig.html,/340/);assert.match(a.salaryImpact.text,/شريحة الاشتراك المدخلة: 500 دينار/);assert.match(a.salaryImpact.text,/لا يطبّق رفع الحد الأدنى/);assert.doesNotMatch(a.resLines.html,/رفع للحد الأدنى/);
});
test('empty zero negative and out-of-range salary never fabricate a pension or remuneration',()=>{
 for(const salNum of ['', '0','-1','10001','not a number']){const r=runCalculator(current(),3,'gov','m',{salNum});assert.equal(r.resBig.html,'—');assert.equal(r.resLines.html,'');assert.equal(r.scenBody.html,'');assert.equal(r.copyDisabled,true);assert.equal(r.copied,'');assert.match(r.salaryImpact.text,/لا يمكن عرض تقدير/);}
});
test('low fractional salary is accepted; below-minimum military figures remain explained',()=>{
 const a=runCalculator(current(),5,'gov','m',{ageNum:'55',svcNum:'25',salNum:'500.5'});assert.equal(a.copyDisabled,false);assert.match(a.resBig.html,/425/);
 const b=runCalculator(current(),4,'gov','m',{ageNum:'55',svcNum:'25',family:'married',salNum:'500'});assert.match(b.resLines.html,/475 دينار/);assert.match(b.salaryImpact.text,/651 دينار/);
});
function remuneration(ch,age,years,salary=1500,sex='m'){
 return runCalculator(current(),ch,'gov',sex,{ageNum:String(age),svcNum:String(years),salNum:String(salary),suppNum:'0'});
}
test('requested chapter five example: pension1045 and remuneration19800',()=>{
 const r=remuneration(5,55,30,1100);assert.match(r.resBig.html,/1,045/);assert.match(r.resLines.html,/المكافأة المالية عند التقاعد \(×18\)/);assert.match(r.resLines.html,/19,800 دينار مرة واحدة/);assert.match(r.copied,/19,800 دينار مرة واحدة/);
});
test('requested military example: remuneration27000 at45 and20years',()=>{
 const r=remuneration(4,45,20);assert.match(r.resLines.html,/27,000 دينار مرة واحدة/);assert.match(r.resLines.html,/المكافأة المالية عند التقاعد \(×18\)/);assert.match(r.copied,/27,000 دينار مرة واحدة/);
});
test('each eligible chapter displays and copies one remuneration line only',()=>{
 for(const ch of [3,4,5]){const r=remuneration(ch,55,30);assert.equal((r.resLines.html.match(/المكافأة المالية عند التقاعد/g)||[]).length,1);assert.equal((r.copied.match(/المكافأة المالية عند التقاعد/g)||[]).length,1);assert.match(r.copied,/24 شهر/);}
});
test('extended remuneration ceilings19to21 apply to every chapter and completed age',()=>{
 for(const ch of [3,4,5])for(const sex of ['m','f'])for(const [age,cap] of [[sex==='m'?56:51,19],[sex==='m'?57:52,20],[sex==='m'?58:53,21],[sex==='m'?56.5:51.5,19]]){
  const r=remuneration(ch,age,30,1500,sex);assert.match(r.resLines.html,new RegExp('×'+cap));if(ch===5 && age<55)assert.match(r.resLines.html,/تتطلب استحقاق معاش تقاعدي/);else assert.match(r.resLines.html,new RegExp((1500*cap).toLocaleString('en-US')+' دينار مرة واحدة'));
 }
});
test('increase200 is limited to1000 and salary base capped1500',()=>{
 for(const ch of [3,4,5])for(const [salary,bonus] of [[700,16200],[800,18000],[850,18000],[1000,18000],[1800,27000]])assert.match(remuneration(ch,55,30,salary).resLines.html,new RegExp(bonus.toLocaleString('en-US')+' دينار مرة واحدة'));
});
test('no pension entitlement is not a payable financial remuneration',()=>{
 for(const [ch,age,years]of [[5,45,20],[4,40,15],[3,30,15],[3,30,5]]){const r=remuneration(ch,age,years);assert.match(r.resLines.html,/تتطلب استحقاق معاش تقاعدي/);assert.doesNotMatch(r.resLines.html,/المكافأة المالية عند التقاعد[^<]*<\/span><b>[^<]*دينار مرة واحدة/);}
});
test('under18 credited years do not get age extension; cap stops21',()=>{
 assert.match(remuneration(3,60,17).resLines.html,/×17/);assert.match(remuneration(5,80,30).resLines.html,/×21/);
});
test('public scope distinguishes employer benefit and includes official amended law',()=>{
 const h=current();assert.match(h,/مكافأة نهاية الخدمة المستحقة من جهة العمل حسب قانون العمل غير محسوبة/);assert.match(h,/62 لسنة 2015 و10 لسنة 2019/);assert.match(h,/العجز الكامل/);assert.doesNotMatch(h,/مرتب|من بدري/);
});

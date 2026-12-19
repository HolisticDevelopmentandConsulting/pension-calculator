(function(root,factory){
  var api=factory();
  if(typeof module==='object'&&module.exports) module.exports=api;
  if(root&&root.document) root.PensionStats=api.install(root);
})(typeof window==='undefined'?null:window,function(){
  'use strict';
  function band(n,limits,labels){
    for(var i=0;i<limits.length;i++) if(n<limits[i]) return labels[i];
    return labels[labels.length-1];
  }
  function bucket(input){
    if(!input||![3,4,5].includes(input.chapter)||!['m','f'].includes(input.sex)) return null;
    if(![input.age,input.service,input.salary,input.result].every(Number.isFinite)) return null;
    if(input.age<18||input.age>80||input.service<0||input.service>45||input.salary<0||input.salary>100000||input.result<0||input.result>10000000) return null;
    if(input.chapter===3&&!['gov','priv'].includes(input.sector)) return null;
    if(!['pension','gratuity'].includes(input.resultType)||typeof input.eligible!=='boolean') return null;
    var lump=input.resultType==='gratuity';
    return {kind:'calculation',chapter:String(input.chapter),
      sector:input.chapter===4?'military':input.chapter===5?'self':input.sector,sex:input.sex,
      age:band(input.age,[25,35,45,55,65],['18-24','25-34','35-44','45-54','55-64','65-80']),
      service:band(input.service,[5,10,15,20,25,30,35,40],['0-4','5-9','10-14','15-19','20-24','25-29','30-34','35-39','40-45']),
      salary:band(input.salary,[500,1000,1500,2000,2500,3500],['0-499','500-999','1000-1499','1500-1999','2000-2499','2500-3499','3500+']),
      result:lump?band(input.result,[5000,10000,20000,30000,50000],['0-4999','5000-9999','10000-19999','20000-29999','30000-49999','50000+']):
        band(input.result,[500,1000,1500,2000,3000],['0-499','500-999','1000-1499','1500-1999','2000-2999','3000+']),
      result_type:input.resultType,eligibility:lump?'gratuity':input.eligible?'estimated_eligible':'conditions_not_met'};
  }
  function install(w){
    var config=w.PENSION_ANALYTICS_CONFIG||{},doc=w.document,nav=w.navigator||{};
    var endpoint='',pending=null,timer=null,dirty=false,last='',visited=false,disabled=false;
    var url;
    try{url=new URL(config.projectUrl);}catch(ignore){}
    var ready=config.enabled===true&&url&&url.protocol==='https:'&&/^[a-z0-9]+\.supabase\.co$/.test(url.hostname)&&url.pathname==='/'&&!url.search&&!url.hash&&
      typeof config.publishableKey==='string'&&/^sb_publishable_[A-Za-z0-9_-]+$/.test(config.publishableKey);
    // Respect browser privacy choices; never generate or persist visitor IDs.
    disabled=nav.globalPrivacyControl===true||nav.doNotTrack==='1';
    if(ready) endpoint=url.origin+'/rest/v1/rpc/pension_record';
    function post(payload){
      if(!ready||disabled) return;
      // Only bucketed allowlisted fields leave the browser, without cookies,
      // URL/referrer, client timestamp, raw input values, IP or user-agent fields.
      try{if(typeof w.fetch==='function') w.fetch(endpoint,{method:'POST',mode:'cors',credentials:'omit',cache:'no-store',referrerPolicy:'no-referrer',keepalive:true,
        headers:{'Content-Type':'application/json','apikey':config.publishableKey},body:JSON.stringify({payload:payload})}).catch(function(){});}catch(ignore){}
      // No automatic retry: unknown network outcomes must not double-count.
    }
    function flush(){
      timer=null;
      if(!pending||!dirty||disabled) return;
      var value=pending;pending=null;dirty=false;
      if(value.key===last) return;
      last=value.key;post(value.payload);
    }
    function record(input){
      var value=bucket(input);
      if(!ready||disabled||!dirty||!value) return;
      // Local, transient exact-state comparison avoids counting identical renders.
      // This key is never transmitted or written to browser storage.
      var key=JSON.stringify([input.chapter,input.sector,input.sex,input.age,input.service,input.salary,input.result,input.resultType,input.eligible]);
      pending={key:key,payload:value};
      if(timer!==null) w.clearTimeout(timer);
      timer=w.setTimeout(flush,1000);
    }
    function mark(event){
      if(event.isTrusted===false||disabled) return;
      var el=event.target;
      if(el&&el.closest&&el.closest('.chapters,#sectorSeg,#sexSeg,#ageNum,#ageRange,#svcNum,#svcRange,#svcMonths,#salNum,#salRange,#suppNum,#family')) dirty=true;
    }
    doc.addEventListener('input',mark,true);doc.addEventListener('click',mark,true);
    function start(){
      var notice=doc.getElementById('analyticsNotice'),opt=doc.getElementById('analyticsOptOut');
      if(notice) notice.textContent=ready?
        'للإحصاء فقط: تُحفظ أعداد فتح الصفحة والحسابات وتوزيعات المدخلات والنتائج بصورة مجمّعة، بعد تحويل العمر والراتب وسنوات الخدمة والنتيجة إلى فئات. لا تُحفظ أسماء أو أرقام هواتف أو القيم الدقيقة أو معرّفات تتبّع، ولا يُحفظ سجل شخصي يجمع بيانات حالتك.':
        'الإحصاء غير مفعّل في هذه النسخة؛ لا تُرسل المدخلات أو النتائج إلى خدمة الإحصاء.';
      if(opt){
        opt.checked=disabled;opt.disabled=!ready;
        opt.addEventListener('change',function(){
          disabled=opt.checked||nav.globalPrivacyControl===true||nav.doNotTrack==='1';
          if(disabled){if(timer!==null) w.clearTimeout(timer);timer=null;pending=null;dirty=false;}
          else if(!visited){visited=true;post({kind:'visit'});}
        });
      }
      if(ready&&!disabled&&!visited){visited=true;post({kind:'visit'});}
    }
    if(doc.readyState==='loading') doc.addEventListener('DOMContentLoaded',start,{once:true});else start();
    w.addEventListener('pagehide',flush);
    return {record:record};
  }
  return {bucket:bucket,install:install};
});

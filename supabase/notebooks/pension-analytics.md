# إحصائيات حاسبة التقاعد — لوحة المالك الخاصة

تُنفّذ هذه الاستعلامات داخل حساب مشروع Supabase الموثق فقط. لا تنشر نتيجتها، ولا تُنشئ سياسة قراءة عامة أو رابط مشاركة. لا يحتوي الموقع العام على مفتاح إداري أو صفحة تعرض الأرقام الخاصة.

## الإجماليات

```sql
select case event when 'visit' then 'مرات فتح الصفحة' else 'الحسابات' end as البيان,
       count as العدد
from pension_private.totals
order by event;
```

## الرسم اليومي

```sql
select day as اليوم,
       coalesce(sum(count) filter(where event='visit'),0) as الزيارات,
       coalesce(sum(count) filter(where event='calculation'),0) as الحسابات
from pension_private.daily_counts
where dimension='all'
group by day order by day;
```

## توزيع الحسابات

```sql
select case dimension
 when 'chapter' then 'الباب' when 'sector' then 'القطاع' when 'sex' then 'الجنس'
 when 'age' then 'شريحة العمر' when 'service' then 'شريحة سنوات الخدمة'
 when 'salary' then 'شريحة الراتب أو الاشتراك' when 'result' then 'شريحة النتيجة'
 when 'result_type' then 'نوع النتيجة' when 'eligibility' then 'الاستحقاق التقديري'
 end as البعد,
 bucket as الفئة,count as العدد
from pension_private.distributions
where event='calculation'
order by dimension,count desc,bucket;
```

الزيارات هي مرات فتح الصفحة المسموح بقياسها، وليست أشخاصًا فريدين. الحساب هو تغيير مستقر لمدة ثانية في مدخلات مكتملة؛ لا يُحتسب العرض الافتراضي أو الضغط على نسخ النتيجة. لا تعاد محاولة الإرسال غير المحسوم حتى لا يتكرر العد. احترام إعدادات الخصوصية وحجب الشبكة قد ينقص العد؛ الواجهة العامة قابلة للإرسال الآلي ولا تثبت أن كل حدث صادر من إنسان.

تُحفظ توزيعات منفصلة ولا توجد صفوف تجمع صفات الحالة الواحدة. لا تجمع أعداد الفئات عبر الأبعاد لاستخراج عدد الحالات؛ استخدم الإجمالي المخصص لذلك. شريحة النتيجة تبدأ بـpension للمعاش الشهري أو gratuity للمكافأة المقطوعة، حتى لا تختلط الوحدات.

القطاع gov حكومي، priv أهلي/نفطي، military عسكري، self صاحب عمل. الجنس m/f هو الاختيار المدخل في الحاسبة ولا يُستنتج من اسم أو ملف. حالة estimated_eligible نتيجة تقديرية من الحاسبة وليست اعتمادًا من مؤسسة التأمينات.

-- Run in the project SQL editor as the project owner. Everything rolls back.
begin;
do $$
declare before_visits bigint; after_visits bigint; p jsonb; bad jsonb;
begin
 if pg_catalog.has_schema_privilege('anon','pension_private','USAGE') or
    pg_catalog.has_schema_privilege('authenticated','pension_private','USAGE') or
    pg_catalog.has_table_privilege('anon','pension_private.daily_counts','SELECT') or
    pg_catalog.has_table_privilege('authenticated','pension_private.daily_counts','SELECT') or
    pg_catalog.has_table_privilege('anon','pension_private.totals','SELECT') or
    pg_catalog.has_table_privilege('authenticated','pension_private.distributions','SELECT') then
  raise exception 'Private statistics exposed';
 end if;
 if not pg_catalog.has_function_privilege('anon','public.pension_record(jsonb)','EXECUTE') or
    pg_catalog.has_function_privilege('authenticated','public.pension_record(jsonb)','EXECUTE') then
  raise exception 'Unexpected collector privileges';
 end if;
 select coalesce(sum(count),0) into before_visits from pension_private.daily_counts where event='visit' and dimension='all';
 perform public.pension_record('{"kind":"visit"}'::jsonb);
 select coalesce(sum(count),0) into after_visits from pension_private.daily_counts where event='visit' and dimension='all';
 if after_visits<>before_visits+1 then raise exception 'Visit not counted exactly once';end if;
 p='{"kind":"calculation","chapter":"3","sector":"gov","sex":"m","age":"55-64","service":"25-29","salary":"1500-1999","result":"1000-1499","result_type":"pension","eligibility":"estimated_eligible"}'::jsonb;
 perform public.pension_record(p);
 if not exists(select 1 from pension_private.daily_counts where dimension='result' and bucket='pension:1000-1499') then raise exception 'Result distribution missing';end if;
 for bad in select value from pg_catalog.jsonb_array_elements(pg_catalog.jsonb_build_array(
   '{"kind":"visit","phone":"99999999"}'::jsonb,
   '{"kind":"visit","visitor_id":"x"}'::jsonb,
   '{"kind":"other"}'::jsonb,
   p||'{"age":"55"}'::jsonb,
   p||'{"salary":1700}'::jsonb,
   p||'{"sector":"self"}'::jsonb,
   p||'{"name":"not permitted"}'::jsonb,
   p||'{"result_type":"gratuity"}'::jsonb,
   p-'chapter',
   'null'::jsonb,
   '[]'::jsonb)) loop
  begin
   perform public.pension_record(bad);
   raise exception 'Invalid event accepted';
  exception when sqlstate '22023' then null;
  end;
 end loop;
end;
$$;
rollback;

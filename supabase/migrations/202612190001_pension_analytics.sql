begin;
create schema if not exists pension_private;
revoke all on schema pension_private from public, anon, authenticated;
create table if not exists pension_private.daily_counts(
 day date not null,
 event text not null check(event in ('visit','calculation')),
 dimension text not null,
 bucket text not null,
 count bigint not null default 0 check(count>=0),
 primary key(day,event,dimension,bucket)
);
alter table pension_private.daily_counts enable row level security;
revoke all on pension_private.daily_counts from public, anon, authenticated;
-- Aggregate technical rate counter only; no IP, device, identifier or payload.
create table if not exists pension_private.minute_limits(
 minute timestamptz primary key,
 count integer not null check(count>0)
);
alter table pension_private.minute_limits enable row level security;
revoke all on pension_private.minute_limits from public, anon, authenticated;

create or replace function public.pension_record(payload jsonb)
returns void language plpgsql security definer set search_path=''
as $$
declare
 k text; v text; event_type text; dims jsonb; n integer;
 today date := (pg_catalog.clock_timestamp() at time zone 'Asia/Kuwait')::date;
 this_minute timestamptz := pg_catalog.date_trunc('minute',pg_catalog.clock_timestamp());
begin
 if pg_catalog.jsonb_typeof(payload) is distinct from 'object' or pg_catalog.octet_length(payload::text)>1024 then
  raise exception 'Invalid analytics event' using errcode='22023';
 end if;
 event_type=payload->>'kind';
 if event_type='visit' then
  if payload is distinct from '{"kind":"visit"}'::jsonb then raise exception 'Invalid analytics event' using errcode='22023';end if;
  dims='{"all":"all"}'::jsonb;
 elsif event_type='calculation' then
  if (select pg_catalog.count(*) from pg_catalog.jsonb_object_keys(payload))<>10 or
     exists(select 1 from pg_catalog.jsonb_each(payload) e where pg_catalog.jsonb_typeof(e.value)<>'string' or e.key<>all(array['kind','chapter','sector','sex','age','service','salary','result','result_type','eligibility'])) then
   raise exception 'Invalid analytics event' using errcode='22023';
  end if;
  if not(payload->>'chapter'=any(array['3','4','5'])) or
     not(payload->>'sex'=any(array['m','f'])) or
     not(payload->>'age'=any(array['18-24','25-34','35-44','45-54','55-64','65-80'])) or
     not(payload->>'service'=any(array['0-4','5-9','10-14','15-19','20-24','25-29','30-34','35-39','40-45'])) or
     not(payload->>'salary'=any(array['0-499','500-999','1000-1499','1500-1999','2000-2499','2500-3499','3500+'])) or
     not(payload->>'result_type'=any(array['pension','gratuity'])) or
     not(payload->>'eligibility'=any(array['estimated_eligible','conditions_not_met','gratuity'])) then
   raise exception 'Invalid analytics event' using errcode='22023';
  end if;
  if (payload->>'chapter'='3' and not(payload->>'sector'=any(array['gov','priv']))) or
     (payload->>'chapter'='4' and payload->>'sector'<>'military') or
     (payload->>'chapter'='5' and payload->>'sector'<>'self') or
     (payload->>'result_type'='gratuity' and (payload->>'eligibility'<>'gratuity' or not(payload->>'result'=any(array['0-4999','5000-9999','10000-19999','20000-29999','30000-49999','50000+'])))) or
     (payload->>'result_type'='pension' and (payload->>'eligibility'='gratuity' or not(payload->>'result'=any(array['0-499','500-999','1000-1499','1500-1999','2000-2999','3000+'])))) then
   raise exception 'Invalid analytics event' using errcode='22023';
  end if;
  dims=(payload-'kind')||'{"all":"all"}'::jsonb;
  -- Keep pension and lump-sum result buckets distinct without case-level rows.
  dims=pg_catalog.jsonb_set(dims,'{result}',pg_catalog.to_jsonb((payload->>'result_type')||':'||(payload->>'result')));
 else raise exception 'Invalid analytics event' using errcode='22023';
 end if;
 -- Global bounded ingestion. This is abuse limiting, not unique-visitor tracking.
 perform pg_catalog.pg_advisory_xact_lock(794213866);
 select count into n from pension_private.minute_limits where minute=this_minute;
 if coalesce(n,0)>=1000 then return;end if;
 insert into pension_private.minute_limits values(this_minute,1)
 on conflict(minute) do update set count=pension_private.minute_limits.count+1;
 delete from pension_private.minute_limits where minute<this_minute-interval '1 day';
 for k,v in select key,value from pg_catalog.jsonb_each_text(dims) loop
  insert into pension_private.daily_counts(day,event,dimension,bucket,count) values(today,event_type,k,v,1)
  on conflict(day,event,dimension,bucket) do update set count=pension_private.daily_counts.count+1;
 end loop;
end;
$$;
revoke all on function public.pension_record(jsonb) from public, anon, authenticated;
grant execute on function public.pension_record(jsonb) to anon;
comment on function public.pension_record(jsonb) is 'Anonymous aggregate counters only. No raw cases, identifiers, visitor IDs or public read access.';

-- Owner-only dashboard queries run through Supabase's authenticated project UI.
create or replace view pension_private.totals as
 select event,sum(count)::bigint as count from pension_private.daily_counts where dimension='all' group by event;
create or replace view pension_private.distributions as
 select event,dimension,bucket,sum(count)::bigint as count from pension_private.daily_counts where dimension<>'all' group by event,dimension,bucket;
revoke all on pension_private.totals,pension_private.distributions from public, anon, authenticated;
commit;

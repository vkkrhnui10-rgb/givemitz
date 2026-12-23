-- מה שיש בפרויקט Supabase ואין במסד זמני: Realtime (שליחה בלבד), והרשאות ברירת המחדל של התפקידים.
create schema if not exists realtime;
create table if not exists realtime.outbox(id bigserial primary key, topic text, event text, payload jsonb);
create or replace function realtime.send(payload jsonb, event text, topic text, private boolean default true) returns void language plpgsql security definer set search_path='' as $$
declare i bigint; begin insert into realtime.outbox(topic,event,payload) values(topic,event,payload) returning id into i; perform pg_notify('gm_realtime', i::text); end $$;
grant usage on schema realtime to service_role; grant execute on function realtime.send(jsonb,text,text,boolean) to service_role;
alter role service_role bypassrls;
alter role anon set statement_timeout='3s'; alter role authenticated set statement_timeout='8s';

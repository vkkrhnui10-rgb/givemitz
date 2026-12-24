-- DISPOSABLE PG ONLY (task 5, part 9 "time as the enemy"). After all migrations and candidates. Rolled back.
-- What it checks on the real server functions, with real clock time (pg_sleep, a few seconds):
--  T1  campaign-day bounds in Asia/Jerusalem across DST (26.3.2027 is 23h, 31.10.2027 is 25h), month end and year end, written
--      with the same expression the server uses (day::timestamp AT TIME ZONE tz). The client's zonedTime() must give the same
--      instants: tests/date-tz/time-enemy.test.ts asserts the very same ISO strings.
--  T2  "up to 1 a day" at the campaign's midnight: 2nd report refused before midnight, accepted right after it.
--  T3  the last second: accepted before ends_at, refused after it; a replay of an accepted report still answers after the end.
--  T4  extension in the middle: a run extended before its end keeps taking reports after the old end.
--  T5  (KNOWN GAP P9-1, reported as expected failure) a report made before midnight but delivered after it (offline queue)
--      is counted for the new day, so the same child's real report of the new day is refused.
--  T6  (KNOWN GAP P9-2, expected failure) a report made one second before the end but delivered one second after it is refused.
--  T7  (info) "N days" on the server is now()+N days in the SESSION time zone: across the autumn change a 30-day run ends one hour
--      earlier on the Israeli clock when the session is UTC, and a free 3-day run is cut to 72h when the session is Israel time.
-- The local midnight in T2/T5 is put a few seconds ahead by giving the campaign a POSIX zone ('<...>-hh:mm:ss'), which is a
-- valid campaigns.timezone value for the server functions; nothing else changes.
\set ON_ERROR_STOP 1
SET TIME ZONE 'UTC';
BEGIN;
INSERT INTO auth.users(id,email,email_confirmed_at) VALUES ('00000000-0000-4000-8000-00000009a0a1','p9owner@example.invalid',now());
INSERT INTO public.organizations(id,owner_id,display_name) VALUES ('00000000-0000-4000-8000-00000009a0b1','00000000-0000-4000-8000-00000009a0a1','ארגון זמן');
INSERT INTO public.campaigns(id,organization_id,slug,name,org_kind,status,timezone,duration_days) VALUES
 ('00000000-0000-4000-8000-00000009a0c1','00000000-0000-4000-8000-00000009a0b1','p9-time-a','זמן א','youth','FREE_ACTIVE','Asia/Jerusalem',3);
INSERT INTO public.campaign_runs(id,campaign_id,mode,starts_at,ends_at,scheduled_end_at,participant_limit,status,entitlement_kind,entitlement_activated_at,entitlement_deadline_at) VALUES
 ('00000000-0000-4000-8000-00000009a0d1','00000000-0000-4000-8000-00000009a0c1','FREE',now()-interval '1 hour',now()+interval '1 day',now()+interval '1 day',10,'ACTIVE','FREE',now()-interval '1 hour',now()+interval '71 hours');
UPDATE public.organizations SET free_campaign_id='00000000-0000-4000-8000-00000009a0c1',free_campaign_activated_at=now()-interval '1 hour' WHERE id='00000000-0000-4000-8000-00000009a0b1';
INSERT INTO public.participant_profiles(id,campaign_id,alias) VALUES
 ('00000000-0000-4000-8000-00000009a0e1','00000000-0000-4000-8000-00000009a0c1','חצות'),
 ('00000000-0000-4000-8000-00000009a0e2','00000000-0000-4000-8000-00000009a0c1','שנייה אחרונה'),
 ('00000000-0000-4000-8000-00000009a0e3','00000000-0000-4000-8000-00000009a0c1','תור לא מקוון');
INSERT INTO public.profile_credentials(profile_id,token_hash,expires_at) SELECT id,repeat(right(id::text,1),64),now()+interval '2 days' FROM public.participant_profiles WHERE campaign_id='00000000-0000-4000-8000-00000009a0c1';
INSERT INTO public.participations(run_id,profile_id,campaign_id) SELECT '00000000-0000-4000-8000-00000009a0d1',id,campaign_id FROM public.participant_profiles WHERE campaign_id='00000000-0000-4000-8000-00000009a0c1';
INSERT INTO public.missions(id,campaign_id,title,activity_key,impact_unit,step_size,points_per_step,entries_per_step,verify_mode,repeat_mode,daily_limit) VALUES
 ('00000000-0000-4000-8000-00000009a0f1','00000000-0000-4000-8000-00000009a0c1','עד 1 ביום','custom','פעולות',1,10,0,'MANUAL','DAILY',1),
 ('00000000-0000-4000-8000-00000009a0f2','00000000-0000-4000-8000-00000009a0c1','כמה שרוצים','custom','פעולות',1,10,0,'MANUAL','UNLIMITED',NULL);

-- one report through the real batch entry point; returns 'accepted' or the server's code
CREATE FUNCTION pg_temp.rep(p_profile uuid, p_mission uuid, p_req uuid DEFAULT gen_random_uuid()) RETURNS text LANGUAGE plpgsql AS $f$
DECLARE o jsonb;
BEGIN
 o:=public.gm_submit_batch(jsonb_build_array(jsonb_build_object('campaign_id','00000000-0000-4000-8000-00000009a0c1','run_id','00000000-0000-4000-8000-00000009a0d1',
   'mission_id',p_mission,'profile_id',p_profile,'credential_hash',repeat(right(p_profile::text,1),64),'client_request_id',p_req,'quantity',1,'answers',jsonb_build_object('quantity',1))));
 RETURN coalesce(o->0->>'code',o->0->>'status');
END $f$;
-- a POSIX zone whose local midnight is p_secs seconds from now (sign: POSIX west-positive)
CREATE FUNCTION pg_temp.zone_with_midnight_in(p_secs int) RETURNS text LANGUAGE plpgsql AS $f$
DECLARE e bigint:=floor(extract(epoch FROM clock_timestamp())); o bigint; s text;
BEGIN
 o:=((86400-p_secs)-(e%86400)+86400*2)%86400;           -- seconds east of UTC that make "now" = 24h - p_secs local
 IF o>43200 THEN o:=o-86400; END IF;
 s:=CASE WHEN o>=0 THEN '-' ELSE '+' END||lpad((abs(o)/3600)::text,2,'0')||':'||lpad((abs(o)%3600/60)::text,2,'0')||':'||lpad((abs(o)%60)::text,2,'0');
 RETURN '<P9>'||s;
END $f$;

-- T1: campaign-day bounds (same expression as gm_enforce_mission_schedule / gm_r29_daily_draw / snapshot daily challenge)
DO $$ DECLARE r record; want jsonb:=jsonb_build_object(
  '2027-03-26','2027-03-25T22:00:00Z|2027-03-26T21:00:00Z|23',
  '2027-03-27','2027-03-26T21:00:00Z|2027-03-27T21:00:00Z|24',
  '2027-10-30','2027-10-29T21:00:00Z|2027-10-30T21:00:00Z|24',
  '2027-10-31','2027-10-30T21:00:00Z|2027-10-31T22:00:00Z|25',
  '2027-02-28','2027-02-27T22:00:00Z|2027-02-28T22:00:00Z|24',
  '2027-12-31','2027-12-30T22:00:00Z|2027-12-31T22:00:00Z|24',
  '2028-02-29','2028-02-28T22:00:00Z|2028-02-29T22:00:00Z|24');
 got text;
BEGIN
 FOR r IN SELECT key::date d, value#>>'{}' w FROM jsonb_each(want) LOOP
  got:=to_char(r.d::timestamp AT TIME ZONE 'Asia/Jerusalem' AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS"Z"')||'|'||
       to_char((r.d+1)::timestamp AT TIME ZONE 'Asia/Jerusalem' AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS"Z"')||'|'||
       extract(epoch FROM ((r.d+1)::timestamp AT TIME ZONE 'Asia/Jerusalem')-(r.d::timestamp AT TIME ZONE 'Asia/Jerusalem'))::int/3600;
  IF got<>r.w THEN RAISE EXCEPTION 'T1 day % bounds %, want %',r.d,got,r.w; END IF;
 END LOOP;
 -- the day after 31.12 is 1.1 of the next year; a 23:59:59.999 instant still belongs to its own day
 IF (timestamptz '2027-12-31T21:59:59.999Z' AT TIME ZONE 'Asia/Jerusalem')::date<>'2027-12-31' OR (timestamptz '2027-12-31T22:00:00Z' AT TIME ZONE 'Asia/Jerusalem')::date<>'2028-01-01' THEN RAISE EXCEPTION 'T1 year end'; END IF;
 RAISE NOTICE 'T1 PASS (DST 23h/25h days, month and year end agree with the client values)';
END $$;

-- T2: daily limit at the campaign's midnight (midnight 4 seconds ahead)
UPDATE public.campaigns SET timezone=pg_temp.zone_with_midnight_in(4) WHERE id='00000000-0000-4000-8000-00000009a0c1';
DO $$ DECLARE a text; b text; c text; m uuid:='00000000-0000-4000-8000-00000009a0f1'; p uuid:='00000000-0000-4000-8000-00000009a0e1';
BEGIN
 a:=pg_temp.rep(p,m); b:=pg_temp.rep(p,m);
 PERFORM pg_sleep(5);
 c:=pg_temp.rep(p,m);
 IF a<>'accepted' OR b<>'DAILY_LIMIT_REACHED' OR c<>'accepted' THEN RAISE EXCEPTION 'T2 before/again/after midnight: % % %',a,b,c; END IF;
 RAISE NOTICE 'T2 PASS (second report refused before midnight, accepted after it)';
END $$;

-- T3: the last second before ends_at
UPDATE public.campaigns SET timezone='Asia/Jerusalem' WHERE id='00000000-0000-4000-8000-00000009a0c1';
UPDATE public.campaign_runs SET ends_at=v.x,scheduled_end_at=v.x FROM (SELECT clock_timestamp()+interval '2 seconds' x) v WHERE id='00000000-0000-4000-8000-00000009a0d1';
DO $$ DECLARE a text; b text; c text; m uuid:='00000000-0000-4000-8000-00000009a0f2'; p uuid:='00000000-0000-4000-8000-00000009a0e2'; q uuid:=gen_random_uuid();
BEGIN
 a:=pg_temp.rep(p,m,q);
 PERFORM pg_sleep(2.5);
 b:=pg_temp.rep(p,m); c:=pg_temp.rep(p,m,q);
 IF a<>'accepted' OR b<>'CAMPAIGN_NOT_ACTIVE' OR c<>'accepted' THEN RAISE EXCEPTION 'T3 before/after/replay: % % %',a,b,c; END IF;
 RAISE NOTICE 'T3 PASS (accepted before the end, refused after it, a replay still answers)';
END $$;

-- T4: extension in the middle (before the end), then a report after the old end
UPDATE public.campaign_runs SET ends_at=v.x,scheduled_end_at=v.x FROM (SELECT clock_timestamp()+interval '2 seconds' x) v WHERE id='00000000-0000-4000-8000-00000009a0d1';
DO $$ DECLARE x jsonb; a text;
BEGIN
 x:=public.gm_extend_free('00000000-0000-4000-8000-00000009a0a1','00000000-0000-4000-8000-00000009a0c1',clock_timestamp()+interval '1 hour');
 PERFORM pg_sleep(2.5);
 a:=pg_temp.rep('00000000-0000-4000-8000-00000009a0e2','00000000-0000-4000-8000-00000009a0f2');
 IF a<>'accepted' THEN RAISE EXCEPTION 'T4 after the old end: %',a; END IF;
 RAISE NOTICE 'T4 PASS (extended run takes reports after the old end)';
END $$;

-- T5 (expected failure P9-1): made before midnight, delivered after it
UPDATE public.campaigns SET timezone=pg_temp.zone_with_midnight_in(2) WHERE id='00000000-0000-4000-8000-00000009a0c1';
DO $$ DECLARE late text; today text; m uuid:='00000000-0000-4000-8000-00000009a0f1'; p uuid:='00000000-0000-4000-8000-00000009a0e3';
BEGIN
 -- the child taps "report" at 23:59:58 with no network; the phone sends it at 00:00:01 (the API has no "made at" field)
 PERFORM pg_sleep(3);
 late:=pg_temp.rep(p,m);     -- yesterday's report
 today:=pg_temp.rep(p,m);    -- today's real report
 IF late='accepted' AND today='accepted' THEN RAISE EXCEPTION 'T5 UNEXPECTED PASS: the server now counts a queued report by when it was made; turn this into a plain assertion';
 ELSIF late='accepted' AND today='DAILY_LIMIT_REACHED' THEN RAISE NOTICE 'T5 EXPECTED FAILURE P9-1: yesterday''s queued report used today''s "1 a day"; today''s report was refused';
 ELSE RAISE EXCEPTION 'T5 unexpected: % %',late,today; END IF;
END $$;

-- T6 (expected failure P9-2): made one second before the end, delivered one second after it
UPDATE public.campaign_runs SET ends_at=v.x,scheduled_end_at=v.x FROM (SELECT clock_timestamp()+interval '1 seconds' x) v WHERE id='00000000-0000-4000-8000-00000009a0d1';
DO $$ DECLARE a text;
BEGIN
 PERFORM pg_sleep(2);
 a:=pg_temp.rep('00000000-0000-4000-8000-00000009a0e3','00000000-0000-4000-8000-00000009a0f2');
 IF a='accepted' THEN RAISE EXCEPTION 'T6 UNEXPECTED PASS: a report made before the end is now accepted after it; turn this into a plain assertion';
 ELSIF a='CAMPAIGN_NOT_ACTIVE' THEN RAISE NOTICE 'T6 EXPECTED FAILURE P9-2: a report made in the last second but delivered after the end is refused';
 ELSE RAISE EXCEPTION 'T6 unexpected: %',a; END IF;
END $$;

-- T7 (info): "N days" depends on the session zone
DO $$ DECLARE s timestamptz:='2027-10-15T18:00:00Z'; -- 21:00 in Israel (summer)
 utc_end timestamptz; il_end timestamptz;
BEGIN
 PERFORM set_config('timezone','UTC',true); utc_end:=s+make_interval(days=>30);
 PERFORM set_config('timezone','Asia/Jerusalem',true); il_end:=s+make_interval(days=>30);
 PERFORM set_config('timezone','UTC',true);
 IF to_char(utc_end AT TIME ZONE 'Asia/Jerusalem','HH24:MI')<>'20:00' OR to_char(il_end AT TIME ZONE 'Asia/Jerusalem','HH24:MI')<>'21:00' THEN RAISE EXCEPTION 'T7 % %',utc_end,il_end; END IF;
 PERFORM set_config('timezone','Asia/Jerusalem',true);
 IF least(timestamptz '2027-10-29T19:00:00Z'+make_interval(days=>3),timestamptz '2027-10-29T19:00:00Z'+interval '72 hours')<>timestamptz '2027-10-29T19:00:00Z'+interval '72 hours' THEN RAISE EXCEPTION 'T7 free'; END IF;
 PERFORM set_config('timezone','UTC',true);
 RAISE NOTICE 'T7 INFO: a 30-day run started 15.10.2027 21:00 ends 14.11.2027 20:00 Israel time when the session is UTC (21:00 when it is Israel time)';
 RAISE NOTICE 'P9 PASS';
END $$;
ROLLBACK;

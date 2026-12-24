-- R106 CANDIDATE (business review 2026-12-23: findings 2, 3, 5, 7, 10, 11, 12, 13, 14, 15, 16). NOT APPLIED. Disposable PG first, then
-- staging after the owner's "כן". The numbers a campaign shows are the true ones, everywhere:
--  2  the shared goal: the label is free text ("מעשים טובים"), so it almost never equals a task unit and the goal stood at 0% for ever.
--     Now ONE function, gm_r106_measure: the label is a unit a task of the campaign really has -> that unit is summed; else approved reports.
--  3  a participant's device keeps working when the run is extended or renewed (the credential ended 24 hours after the FIRST end).
--  5  a removed participant holds no raffle tickets.
--  7  "today's challenge" is frozen into the report when it is sent; approving it later, after tasks changed, no longer changes its points.
-- 10  an approval after the end republishes the public page also when the end was more than 3 days ago.
-- 11  a shared-goal box is given to everybody or to nobody: goals crossed by late approvals are fanned out for 3 days after the end
--     (the same 3 days gm_adjust_score allows), and after that nobody gets one.
-- 12  one rule: a group keeps what was earned in it; a person keeps all their points; a removed participant's points stay in the totals,
--     and the person is in no count of people and in no list of names. (Public board, analytics, organization, group tasks, city board.)
-- 13  a Tehillim chapter somebody took on the site and left goes back to the pool also for a book request, and when the campaign moves to "book".
-- 14  "watch" automations work again after a renewal, and "before the end" fires again for the new end.
-- 15  a live quiz cannot start after the end. One that already started finishes and pays (gm_r72_commit is unchanged).
-- 16  daily raffle dates must be inside the run also without a final raffle; a date outside an existing run no longer blocks the results.
-- Also: streaks, the goal and its milestones can be switched on in every campaign whose structure fits. gm_set_campaign_modules treated
--     "off by default for this kind of organization" (R84) as "impossible", so a youth campaign with a goal could never turn them on.
-- Every change is an exact text replacement on the live body (each anchor must appear exactly once), so it applies with or without R105.
-- Guard: md5 of the body without comments and whitespace (staging lost some comment lines), except gm_r72_run_start and gm_r56_evaluate, which R105 may change.
BEGIN;
CREATE FUNCTION pg_temp.r106_sub(p_fn text, p_md5 text, VARIADIC p_pairs text[]) RETURNS void LANGUAGE plpgsql AS $h$
DECLARE f regprocedure:=to_regprocedure(p_fn); s text; i int; h text;
BEGIN
 IF f IS NULL THEN RAISE EXCEPTION 'R106_VERSION_DRIFT: % missing',p_fn USING errcode='55000'; END IF;
 SELECT md5(regexp_replace(regexp_replace(prosrc,'--[^\n]*','','g'),'\s+','','g')) INTO h FROM pg_proc WHERE oid=f;
 IF p_md5 IS NOT NULL AND h<>p_md5 THEN RAISE EXCEPTION 'R106_VERSION_DRIFT: % changed (%)',p_fn,h USING errcode='55000'; END IF;
 s:=pg_get_functiondef(f);
 FOR i IN 1..array_length(p_pairs,1) BY 2 LOOP
  IF length(s)-length(replace(s,p_pairs[i],''))<>length(p_pairs[i]) THEN RAISE EXCEPTION 'R106_VERSION_DRIFT: anchor % not found once in %',(i+1)/2,p_fn USING errcode='55000'; END IF;
  s:=replace(s,p_pairs[i],p_pairs[i+1]);
 END LOOP;
 EXECUTE s;
END $h$;
DO $guard$ BEGIN
 IF to_regprocedure('public.gm_r106_measure(uuid,uuid,text,uuid)') IS NOT NULL THEN RAISE EXCEPTION 'R106_VERSION_DRIFT: already applied' USING errcode='55000'; END IF;
END $guard$;

-- ---------------------------------------------------------------- 2: the goal
CREATE FUNCTION public.gm_r106_measure(p_campaign uuid, p_run uuid, p_label text, p_group uuid) RETURNS numeric
LANGUAGE sql STABLE SET search_path='' AS $f$
 SELECT CASE WHEN p_run IS NULL OR coalesce(btrim(p_label),'')='' THEN 0
  WHEN EXISTS(SELECT 1 FROM public.missions m WHERE m.campaign_id=p_campaign AND m.impact_unit=btrim(p_label)
    AND (m.is_active OR EXISTS(SELECT 1 FROM public.submissions s WHERE s.campaign_id=m.campaign_id AND s.mission_id=m.id)))
  THEN coalesce((SELECT sum(il.amount) FROM public.impact_ledger il WHERE il.run_id=p_run AND il.unit=btrim(p_label) AND (p_group IS NULL OR il.group_id=p_group)),0)
  ELSE (SELECT count(*) FROM public.score_ledger l WHERE l.run_id=p_run AND (p_group IS NULL OR l.group_id=p_group))::numeric END
$f$;
-- the campaign's own goal (0 when it has none)
CREATE FUNCTION public.gm_r106_goal_progress(p_campaign uuid, p_run uuid, p_group uuid) RETURNS numeric
LANGUAGE sql STABLE SET search_path='' AS $f$
 SELECT coalesce((SELECT public.gm_r106_measure(c.id,p_run,c.goal_unit,p_group) FROM public.campaigns c WHERE c.id=p_campaign),0)
$f$;

SELECT pg_temp.r106_sub('public.gm_public_snapshot_payload(uuid)','ed7028718497cdae6b960f9e76325d7e',
$a$  select coalesce(sum(amount),0) into v_impact from public.impact_ledger
    where run_id=r.id and c.goal_unit is not null and unit=c.goal_unit;$a$,
$a$  v_impact:=public.gm_r106_goal_progress(c.id,r.id,NULL);$a$);
SELECT pg_temp.r106_sub('public.gm_s43_studio(uuid,uuid,uuid)','7c44f819f810931fdb5db336efc84976',
$a$'goal_unit',CASE WHEN g IS NULL THEN c.goal_unit ELSE NULL END,$a$,
$a$'goal_unit',CASE WHEN g IS NULL THEN c.goal_unit ELSE NULL END,'goal_progress',CASE WHEN g IS NULL AND c.goal_unit IS NOT NULL THEN public.gm_r106_goal_progress(c.id,r.id,NULL) END,$a$);
SELECT pg_temp.r106_sub('public.gm_s50_mcp_read(uuid,uuid,uuid,text,uuid)','d3e5d7ac42c88fe70dd9c19992488938',
$a$'goal_unit',d->'goal_unit',$a$,$a$'goal_unit',d->'goal_unit','goal_progress',d->'goal_progress',$a$);
SELECT pg_temp.r106_sub('public.gm_r5_milestones(uuid,uuid,text,uuid)','46ca87d7b239d98843ee235b9b07892b',
$a$coalesce((d->'impact'->>key_unit)::numeric,0)*100$a$,$a$coalesce((d->>'goal_progress')::numeric,0)*100$a$,
$a$coalesce((d->'impact'->>metric_key)::numeric,0)*100>=threshold*goal$a$,$a$coalesce((d->>'goal_progress')::numeric,0)*100>=threshold*goal$a$,
$a$n:=coalesce((d->'impact'->>m.metric_key)::numeric,0)*100/goal;$a$,$a$n:=coalesce((d->>'goal_progress')::numeric,0)*100/goal;$a$);
SELECT pg_temp.r106_sub('public.gm_r58_facts(uuid,uuid)','00c43280585a1281eece996ee6a03ede',
$a$coalesce((SELECT sum(amount) FROM public.impact_ledger WHERE run_id=p_run AND unit=c.goal_unit),0)$a$,$a$public.gm_r106_goal_progress(c.id,p_run,NULL)$a$);

-- ---------------------------------------------------------------- 14 (and 2): automations
SELECT pg_temp.r106_sub('public.gm_r58_watch(public.gm_r58_queue,public.gm_r58_rules)','323735fea4220a746a622c103e53d398',
$a$SELECT coalesce(sum(amount),0) INTO v_prog FROM public.impact_ledger WHERE run_id=r.id AND unit=c.goal_unit;$a$,$a$v_prog:=public.gm_r106_goal_progress(c.id,r.id,NULL);$a$);
-- the key of "before the end" carries the end itself: a run with a new end gets a new occurrence. A watch the end had closed is opened again.
SELECT pg_temp.r106_sub('public.gm_r58_schedule(uuid)','6fbabae265027464d3b9d2097b8bd986',
$a$v_key:='end:'||r.id;$a$,$a$v_key:='end:'||r.id||':'||floor(extract(epoch FROM r.ends_at))::bigint;$a$,
$a$WHERE public.gm_r58_queue.status IN ('due','cancelled');$a$,
$a$WHERE public.gm_r58_queue.status IN ('due','cancelled') OR (public.gm_r58_queue.status='done' AND public.gm_r58_queue.last_code='CAMPAIGN_OVER');$a$);
SELECT pg_temp.r106_sub('public.gm_r58_on_run()','93fe1561743dc511e302438854460a62',
$a$trigger_kind IN ('campaign_start','campaign_end','specific_day') LOOP$a$,
$a$(trigger_kind IN ('campaign_start','campaign_end','specific_day')
   OR (trigger_kind IN ('goal_reached','new_record','activity_drop','ranking_change') AND NEW.status='ACTIVE' AND NEW.ends_at>clock_timestamp())) LOOP$a$);

-- ---------------------------------------------------------------- 12 (and 2): one rule for groups, people and removed participants
SELECT pg_temp.r106_sub('public.gm_public_snapshot_payload_v2(uuid)','ad15ebf11883811bf85bd541df003383',
$a$ AND l.campaign_id=c.id AND (group_count=0 OR l.group_id=p.group_id) WHERE$a$,$a$ AND l.campaign_id=c.id WHERE$a$);
SELECT pg_temp.r106_sub('public.gm_r58_run_totals(uuid,uuid,uuid)','3533d4ef5d4167a58b3987a4de4c4542',
$a$  SELECT s.profile_id,s.status,s.created_at FROM public.submissions s JOIN prof ON prof.id=s.profile_id WHERE s.run_id=p_run),$a$,
$a$  SELECT s.profile_id,s.status,s.created_at,p.archived_at IS NULL AS here FROM public.submissions s JOIN public.participant_profiles p ON p.id=s.profile_id AND p.campaign_id=p_campaign
  LEFT JOIN public.score_ledger sl ON sl.submission_id=s.id
  WHERE s.run_id=p_run AND (p.archived_at IS NULL OR s.status='APPROVED') AND (p_group IS NULL OR CASE WHEN s.status='APPROVED' THEN sl.group_id ELSE p.group_id END=p_group)),$a$,
$a$   SELECT sl.profile_id,sl.amount FROM public.score_ledger sl WHERE sl.run_id=p_run
   UNION ALL SELECT a.profile_id,a.delta FROM public.gm_score_adjustments a WHERE a.run_id=p_run) x JOIN prof ON prof.id=x.profile_id)$a$,
$a$   SELECT e.amount FROM public.gm_effective_score_ledger e WHERE e.run_id=p_run AND (p_group IS NULL OR e.group_id=p_group)) x)$a$,
$a$(SELECT count(DISTINCT profile_id) FROM s WHERE status<>'REJECTED')$a$,$a$(SELECT count(DISTINCT profile_id) FROM s WHERE status<>'REJECTED' AND here)$a$,
$a$FROM s WHERE status<>'REJECTED' GROUP BY profile_id$a$,$a$FROM s WHERE status<>'REJECTED' AND here GROUP BY profile_id$a$);
SELECT pg_temp.r106_sub('public.gm_r58_analytics(uuid,uuid,integer)','ee9f335170a8f81317479e9eaf08ae8c',
$a$  SELECT s.profile_id,s.mission_id,s.status,(s.created_at AT TIME ZONE tz) AS lt,p.group_id
  FROM public.submissions s JOIN public.participant_profiles p ON p.id=s.profile_id AND p.campaign_id=c.id
  WHERE s.run_id=r.id AND p.archived_at IS NULL AND (g IS NULL OR p.group_id=g)),$a$,
$a$  SELECT s.profile_id,s.mission_id,s.status,(s.created_at AT TIME ZONE tz) AS lt,CASE WHEN s.status='APPROVED' THEN sl.group_id ELSE p.group_id END AS group_id,p.archived_at IS NULL AS here
  FROM public.submissions s JOIN public.participant_profiles p ON p.id=s.profile_id AND p.campaign_id=c.id LEFT JOIN public.score_ledger sl ON sl.submission_id=s.id
  WHERE s.run_id=r.id AND (p.archived_at IS NULL OR s.status='APPROVED') AND (g IS NULL OR CASE WHEN s.status='APPROVED' THEN sl.group_id ELSE p.group_id END=g)),$a$,
$a$FROM s WHERE status<>'REJECTED' GROUP BY 1),$a$,$a$FROM s WHERE status<>'REJECTED' AND here GROUP BY 1),$a$,
$a$count(DISTINCT profile_id) FILTER (WHERE status<>'REJECTED') AS active$a$,$a$count(DISTINCT profile_id) FILTER (WHERE status<>'REJECTED' AND here) AS active$a$,
$a$count(DISTINCT profile_id) FILTER (WHERE status<>'REJECTED') p FROM s$a$,$a$count(DISTINCT profile_id) FILTER (WHERE status<>'REJECTED' AND here) p FROM s$a$,
$a$count(DISTINCT profile_id) FILTER (WHERE status<>'REJECTED') act FROM s$a$,$a$count(DISTINCT profile_id) FILTER (WHERE status<>'REJECTED' AND here) act FROM s$a$,
$a$ pts AS (SELECT p.group_id,sum(x.amount) pts FROM (SELECT profile_id,amount FROM public.score_ledger WHERE run_id=r.id
   UNION ALL SELECT profile_id,delta FROM public.gm_score_adjustments WHERE run_id=r.id) x
   JOIN public.participant_profiles p ON p.id=x.profile_id AND p.archived_at IS NULL AND p.group_id IS NOT NULL AND (g IS NULL OR p.group_id=g) GROUP BY 1)$a$,
$a$ pts AS (SELECT x.group_id,sum(x.amount) pts FROM public.gm_effective_score_ledger x WHERE x.run_id=r.id AND x.group_id IS NOT NULL AND (g IS NULL OR x.group_id=g) GROUP BY 1)$a$,
$a$ WITH daily AS (SELECT p.group_id,(x.created_at AT TIME ZONE tz)::date AS d,sum(x.amount) pts FROM (
    SELECT profile_id,amount,created_at FROM public.score_ledger WHERE run_id=r.id
    UNION ALL SELECT profile_id,delta,created_at FROM public.gm_score_adjustments WHERE run_id=r.id) x
   JOIN public.participant_profiles p ON p.id=x.profile_id AND p.archived_at IS NULL AND p.group_id IS NOT NULL AND (g IS NULL OR p.group_id=g) GROUP BY 1,2),$a$,
$a$ WITH daily AS (SELECT x.group_id,(x.created_at AT TIME ZONE tz)::date AS d,sum(x.amount) pts FROM public.gm_effective_score_ledger x
   WHERE x.run_id=r.id AND x.group_id IS NOT NULL AND (g IS NULL OR x.group_id=g) GROUP BY 1,2),$a$,
$a$FROM public.impact_ledger il JOIN public.participant_profiles p ON p.id=il.profile_id AND p.archived_at IS NULL
  WHERE il.run_id=r.id AND (g IS NULL OR p.group_id=g) GROUP BY$a$,
$a$FROM public.impact_ledger il
  WHERE il.run_id=r.id AND (g IS NULL OR il.group_id=g) GROUP BY$a$,
$a$coalesce((SELECT (x->>'amount')::numeric FROM jsonb_array_elements(impact) x WHERE x->>'unit'=c.goal_unit),0)$a$,$a$public.gm_r106_goal_progress(c.id,r.id,g)$a$);
SELECT pg_temp.r106_sub('public.gm_r58_org_overview(uuid)','3f35852801b525449774ee933534bded',
$a$     (SELECT coalesce(sum(il.amount),0) FROM public.impact_ledger il JOIN public.participant_profiles p ON p.id=il.profile_id AND p.archived_at IS NULL
      WHERE il.run_id=r.id AND il.unit=c.goal_unit) END),$a$,$a$     public.gm_r106_goal_progress(c.id,r.id,NULL) END),$a$,
$a$LEFT JOIN LATERAL (SELECT sum(il.amount) amount FROM public.impact_ledger il
       WHERE il.run_id=(public.gm_r58_latest_run(c.id)).id AND il.unit=gl.unit) x ON true$a$,
$a$LEFT JOIN LATERAL (SELECT public.gm_r106_measure(c.id,(public.gm_r58_latest_run(c.id)).id,gl.unit,NULL) amount) x ON true$a$);
-- group tasks (R59): what the group did stays the group's
SELECT pg_temp.r106_sub('public.gm_r59_complete(uuid,uuid,uuid,uuid)','148089500e9b088da29352f27f55987e',
$a$JOIN public.participant_profiles p ON p.id=s.profile_id AND p.campaign_id=s.campaign_id
   WHERE s.mission_id=p_mission AND s.run_id=p_run AND s.status='APPROVED' AND p.group_id=p_group)$a$,
$a$JOIN public.score_ledger l ON l.submission_id=s.id
   WHERE s.mission_id=p_mission AND s.run_id=p_run AND s.status='APPROVED' AND l.group_id=p_group)$a$);
SELECT pg_temp.r106_sub('public.gm_r59_participant_missions(uuid,uuid,text)','e9004ff191d80e66492521c7ce59ec1f',
$a$JOIN public.participant_profiles p ON p.id=s.profile_id AND p.campaign_id=s.campaign_id
      WHERE s.mission_id=r.mission_id AND s.run_id=p_run AND s.status='APPROVED' AND p.group_id=g)$a$,
$a$JOIN public.score_ledger l ON l.submission_id=s.id
      WHERE s.mission_id=r.mission_id AND s.run_id=p_run AND s.status='APPROVED' AND l.group_id=g)$a$);
SELECT pg_temp.r106_sub('public.gm_r59_admin_mission_rules(uuid,uuid)','54ebcb7bf2a1b1d0e2eddce33bcc5ed3',
$a$JOIN public.participant_profiles p ON p.id=s.profile_id AND p.campaign_id=s.campaign_id WHERE s.mission_id=r.mission_id AND s.run_id=v_run AND s.status='APPROVED' AND p.group_id=g.id)$a$,
$a$JOIN public.score_ledger l ON l.submission_id=s.id WHERE s.mission_id=r.mission_id AND s.run_id=v_run AND s.status='APPROVED' AND l.group_id=g.id)$a$);
-- the city board shows the same points as the campaign's own page (people are still counted without the removed ones)
SELECT pg_temp.r106_sub('public.gm_r67_reconcile(uuid)','eebe8d8d8993232e2eea7dbf0705ba9b',
$a$ JOIN live ON live.id=sl.profile_id$a$,'',$a$ JOIN live ON live.id=a.profile_id$a$,'',$a$ JOIN live ON live.id=s.profile_id$a$,'',$a$ JOIN live ON live.id=il.profile_id$a$,'');
SELECT pg_temp.r106_sub(f.fn,f.h,$a$ IF EXISTS(SELECT 1 FROM public.participant_profiles p WHERE p.id=NEW.profile_id AND p.archived_at IS NOT NULL) THEN RETURN NULL; END IF;$a$,'')
 FROM (VALUES ('public.gm_r67_on_points()','add9bb07e63a6fe968684cf9fe1d6fbf'),('public.gm_r67_on_report()','256a21e829e9ee1d7dc2435159c51daf'),('public.gm_r67_on_impact()','e90333722ecb8d9ae984bb97a074fb2a')) f(fn,h);
UPDATE public.gm_r67_counters SET needs_reconcile=true WHERE NOT needs_reconcile;

-- ---------------------------------------------------------------- 5: raffle tickets
SELECT pg_temp.r106_sub('public.gm_r37_raffle_entries(uuid,uuid,date,uuid[])','bbd63899f2df192a1153a5d73fc8f8e8',
$a$ FROM capped c WHERE c.w>0;$a$,$a$ FROM capped c WHERE c.w>0
  AND EXISTS(SELECT 1 FROM public.participant_profiles pp WHERE pp.id=c.profile_id AND pp.archived_at IS NULL);$a$);
SELECT pg_temp.r106_sub('public.gm_r75_my_tickets(uuid,uuid,uuid,text)','93ee58665fe873aae3417883507859cd',
$a$ INTO all_today FROM public.gm_daily_surprise_claims WHERE run_id=p_run AND campaign_day=d;$a$,
$a$ INTO all_today FROM public.gm_daily_surprise_claims dc WHERE dc.run_id=p_run AND dc.campaign_day=d
  AND EXISTS(SELECT 1 FROM public.participant_profiles pp WHERE pp.id=dc.profile_id AND pp.archived_at IS NULL);$a$);
SELECT pg_temp.r106_sub('public.gm_r75_ticket_table(uuid,uuid,uuid,date)','9f10ad75ff971476a472c91d07798b86',
$a$JOIN public.participant_profiles pp ON pp.id=c.profile_id$a$,$a$JOIN public.participant_profiles pp ON pp.id=c.profile_id AND pp.archived_at IS NULL$a$);
DELETE FROM public.gm_r97_pool_cache;

-- ---------------------------------------------------------------- 7: today's challenge is decided when the report is sent
CREATE FUNCTION public.gm_r106_freeze_challenge() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $f$
DECLARE c public.campaigns%ROWTYPE;
BEGIN
 -- runs after gm_mission_schedule_before_insert (triggers fire by name), which sets created_at
 SELECT * INTO c FROM public.campaigns WHERE id=NEW.campaign_id;
 NEW.rules_snapshot:=NEW.rules_snapshot||jsonb_build_object('challenge',c.daily_challenge_enabled
  AND NEW.mission_id IS NOT DISTINCT FROM public.gm_r54_challenge_mission(c.id,(NEW.created_at AT TIME ZONE c.timezone)::date));
 RETURN NEW;
END $f$;
CREATE TRIGGER gm_r106_freeze_challenge BEFORE INSERT ON public.submissions FOR EACH ROW EXECUTE FUNCTION public.gm_r106_freeze_challenge();
-- reports from before R106 carry no answer and are decided as they were
SELECT pg_temp.r106_sub('public.gm_r54_apply_daily_challenge()','b1728cb318c03d80fc768cbf3909ea87',
$a$DECLARE on_ boolean; tz text; sent timestamptz; mission uuid;$a$,$a$DECLARE on_ boolean; tz text; sent timestamptz; mission uuid; frozen boolean;$a$,
$a$ IF NOT coalesce(on_,false) THEN RETURN NEW; END IF;
 SELECT s.created_at,s.mission_id INTO sent,mission FROM$a$,
$a$ SELECT s.created_at,s.mission_id,(s.rules_snapshot->>'challenge')::boolean INTO sent,mission,frozen FROM$a$,
$a$ IF sent IS NOT NULL AND mission=public.gm_r54_challenge_mission(NEW.campaign_id,(sent AT TIME ZONE tz)::date) THEN$a$,
$a$ IF sent IS NOT NULL AND coalesce(frozen,coalesce(on_,false) AND mission=public.gm_r54_challenge_mission(NEW.campaign_id,(sent AT TIME ZONE tz)::date)) THEN$a$);

-- ---------------------------------------------------------------- 10: a late approval reaches the public page
SELECT pg_temp.r106_sub('public.gm_approve(uuid,uuid)','4ebbbf6521b8d7145211f75c7b2ff256',
$a$ return 'APPROVED';$a$,
$a$ update public.gm_public_snapshot_jobs set published_at=null,next_due_at='-infinity'::timestamptz,updated_at=clock_timestamp()
  where campaign_id=v_s.campaign_id and exists(select 1 from public.campaign_runs r where r.id=v_s.run_id and r.ends_at<=clock_timestamp());
 return 'APPROVED';$a$);

-- ---------------------------------------------------------------- 11: goal boxes, all or none
SELECT pg_temp.r106_sub('public.gm_r56_goal_fanout(integer,uuid)','6e9d39bdf5f236293f81287be66f8125',
$a$IF r.status<>'ACTIVE' OR r.ends_at<=clock_timestamp() THEN$a$,$a$IF r.status='CANCELLED' OR r.ends_at<=clock_timestamp()-interval '3 days' THEN$a$);
SELECT pg_temp.r106_sub('public.gm_r56_evaluate(uuid,uuid,uuid,uuid)',NULL,
$a$DECLARE b public.gm_r56_boxes%ROWTYPE;$a$,$a$DECLARE v_goal_open boolean:=EXISTS(SELECT 1 FROM public.campaign_runs cr WHERE cr.id=p_run AND cr.status<>'CANCELLED' AND cr.ends_at>clock_timestamp()-interval '3 days'); b public.gm_r56_boxes%ROWTYPE;$a$,
$a$ok:=p_group IS NOT NULL AND EXISTS(SELECT 1 FROM public.gm_r56_goal_reached x WHERE x.box_id=b.id AND x.run_id=p_run AND x.scope_id=p_group);$a$,
$a$ok:=v_goal_open AND p_group IS NOT NULL AND EXISTS(SELECT 1 FROM public.gm_r56_goal_reached x WHERE x.box_id=b.id AND x.run_id=p_run AND x.scope_id=p_group AND x.done_code IS DISTINCT FROM 'RUN_OVER');$a$,
$a$ok:=EXISTS(SELECT 1 FROM public.gm_r56_goal_reached x WHERE x.box_id=b.id AND x.run_id=p_run AND x.scope_id=p_run);$a$,
$a$ok:=v_goal_open AND EXISTS(SELECT 1 FROM public.gm_r56_goal_reached x WHERE x.box_id=b.id AND x.run_id=p_run AND x.scope_id=p_run AND x.done_code IS DISTINCT FROM 'RUN_OVER');$a$);

-- ---------------------------------------------------------------- modules: a default of the organization kind (R84) is only a default
-- what the campaign's structure allows: a goal, two groups that compete, two days or more (planned, or of the run and its package)
CREATE FUNCTION public.gm_r106_modules_fit(p_campaign uuid) RETURNS jsonb
LANGUAGE sql STABLE SET search_path='' AS $f$
 SELECT jsonb_build_object('goal_progress',c.goal_amount IS NOT NULL,
  'group_leaderboard',c.strategy IN ('competition','both') AND (SELECT count(*) FROM public.campaign_groups g WHERE g.campaign_id=c.id)>=2,
  'streaks',coalesce(c.duration_days,0)>=2 OR EXISTS(SELECT 1 FROM public.campaign_runs r WHERE r.campaign_id=c.id AND greatest(r.ends_at,r.entitlement_deadline_at)-r.starts_at>interval '24 hours'))
 FROM public.campaigns c WHERE c.id=p_campaign
$f$;
SELECT pg_temp.r106_sub('public.gm_set_campaign_modules(uuid,uuid,jsonb)','1bc34a82e199bc0197b283e8dcfad240',
$a$p_patch->>v_key='true' AND (v_defaults->>v_key)::boolean=false THEN$a$,$a$p_patch->>v_key='true' AND (public.gm_r106_modules_fit(p_campaign)->>v_key)::boolean IS NOT TRUE THEN$a$);
SELECT pg_temp.r106_sub('public.gm_effective_campaign_modules(uuid)','5dce6365e5cb8cef5e6b75a7703072e6',
$a$declare v_defaults jsonb;v_overrides jsonb;v_effective jsonb;$a$,$a$declare v_defaults jsonb;v_overrides jsonb;v_effective jsonb;v_fit jsonb:=public.gm_r106_modules_fit(p_campaign);$a$,
$a$if (v_defaults->>'group_leaderboard')::boolean=false then$a$,$a$if (v_fit->>'group_leaderboard')::boolean=false then$a$,
$a$if (v_defaults->>'goal_progress')::boolean=false then$a$,$a$if (v_fit->>'goal_progress')::boolean=false then$a$,
$a$if (v_defaults->>'streaks')::boolean=false then$a$,$a$if (v_fit->>'streaks')::boolean=false then$a$);

-- ---------------------------------------------------------------- 13: Tehillim chapters nobody reads
SELECT pg_temp.r106_sub('public.gm_r73_book(uuid,uuid,uuid,text,integer[])','dfcb38ba5027ee050ada56f25bfe4630',
$a$ WITH pick AS (SELECT chapter FROM public.gm_r73_chapters$a$,
$a$ UPDATE public.gm_r73_chapters SET status='free',holder=NULL,held_at=NULL
  WHERE (campaign_id,round,chapter) IN (SELECT campaign_id,round,chapter FROM public.gm_r73_chapters
   WHERE campaign_id=p_campaign AND round=t.round AND status='claimed' AND held_at<now()-interval '30 minutes' FOR UPDATE SKIP LOCKED);
 WITH pick AS (SELECT chapter FROM public.gm_r73_chapters$a$);
-- "book only": nobody can finish a chapter on the site any more, so what was taken there goes back (a trigger: gm_r73_save stays R105's)
CREATE FUNCTION public.gm_r106_tehillim_mode() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $f$
BEGIN
 UPDATE public.gm_r73_chapters SET status='free',holder=NULL,held_at=NULL WHERE campaign_id=NEW.campaign_id AND status='claimed';
 RETURN NULL;
END $f$;
CREATE TRIGGER gm_r106_tehillim_mode AFTER UPDATE OF mode ON public.gm_r73_tehillim FOR EACH ROW
 WHEN (NEW.mode='book' AND OLD.mode<>'book') EXECUTE FUNCTION public.gm_r106_tehillim_mode();
UPDATE public.gm_r73_chapters ch SET status='free',holder=NULL,held_at=NULL FROM public.gm_r73_tehillim t
 WHERE t.campaign_id=ch.campaign_id AND t.mode='book' AND ch.status='claimed';

-- ---------------------------------------------------------------- 15: no live quiz after the end
SELECT pg_temp.r106_sub('public.gm_r72_run_start(uuid,uuid,uuid,integer,boolean,jsonb,jsonb,jsonb)',NULL,
$a$ IF c.status NOT IN ('FREE_ACTIVE','LIVE','TRIAL') THEN RAISE EXCEPTION 'Campaign not active' USING errcode='23514'; END IF;$a$,
$a$ IF c.status NOT IN ('FREE_ACTIVE','LIVE','TRIAL') THEN RAISE EXCEPTION 'Campaign not active' USING errcode='23514'; END IF;
 IF EXISTS(SELECT 1 FROM (SELECT status,ends_at FROM public.campaign_runs WHERE campaign_id=c.id ORDER BY created_at DESC,id DESC LIMIT 1) lr
   WHERE lr.status<>'ACTIVE' OR lr.ends_at<=clock_timestamp()) THEN RAISE EXCEPTION 'Campaign not active' USING errcode='23514'; END IF;$a$);

-- ---------------------------------------------------------------- 16: daily raffle dates
SELECT pg_temp.r106_sub('public.gm_r36_guard_run_insert()','426d73a355c69e98e2fe86ff308ef27b',
$a$THEN RAISE EXCEPTION 'Final plan permits one run only' USING errcode='23514';END IF;$a$,
$a$THEN RAISE EXCEPTION 'Final plan permits one run only' USING errcode='23514';END IF;
 END IF;
 IF EXISTS(SELECT 1 FROM public.gm_r29_daily_plans WHERE campaign_id=NEW.campaign_id) THEN$a$);
SELECT pg_temp.r106_sub('public.gm_r21_result_snapshot(uuid,uuid)','8c591df4d051eef907780245f54c8f01',
$a$WHERE d.campaign_id=c.id AND NOT EXISTS($a$,
$a$WHERE d.campaign_id=c.id AND (k.day::date::timestamp AT TIME ZONE c.timezone)<r.ends_at AND ((k.day::date+1)::timestamp AT TIME ZONE c.timezone)>r.starts_at AND NOT EXISTS($a$);

-- ---------------------------------------------------------------- 3: a device lives as long as the run
CREATE FUNCTION public.gm_r106_extend_credentials() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $f$
BEGIN
 UPDATE public.profile_credentials pc SET expires_at=NEW.ends_at+interval '24 hours'
  FROM public.participations pa JOIN public.participant_profiles pp ON pp.id=pa.profile_id AND pp.archived_at IS NULL
  WHERE pa.run_id=NEW.id AND pc.profile_id=pa.profile_id AND pc.revoked_at IS NULL AND pc.expires_at<NEW.ends_at+interval '24 hours';
 RETURN NULL;
END $f$;
CREATE TRIGGER gm_r106_extend_credentials AFTER UPDATE OF ends_at ON public.campaign_runs FOR EACH ROW
 WHEN (NEW.ends_at>OLD.ends_at) EXECUTE FUNCTION public.gm_r106_extend_credentials();
UPDATE public.profile_credentials pc SET expires_at=r.ends_at+interval '24 hours'
 FROM public.campaign_runs r JOIN public.participations pa ON pa.run_id=r.id JOIN public.participant_profiles pp ON pp.id=pa.profile_id AND pp.archived_at IS NULL
 WHERE r.status='ACTIVE' AND r.ends_at>clock_timestamp() AND pc.profile_id=pa.profile_id AND pc.revoked_at IS NULL AND pc.expires_at<r.ends_at+interval '24 hours';

-- watches that an earlier end closed, in campaigns that run again now
SELECT count(public.gm_r58_schedule(ru.id)::text) FROM public.gm_r58_rules ru JOIN public.campaigns c ON c.id=ru.campaign_id AND c.status IN ('FREE_ACTIVE','LIVE')
 WHERE ru.active AND ru.archived_at IS NULL AND EXISTS(SELECT 1 FROM public.gm_r58_queue q WHERE q.rule_id=ru.id AND q.occurrence_key='watch:'||ru.version AND q.status='done' AND q.last_code='CAMPAIGN_OVER')
  AND (public.gm_r58_latest_run(c.id)).ends_at>clock_timestamp();

REVOKE ALL ON FUNCTION public.gm_r106_modules_fit(uuid),public.gm_r106_measure(uuid,uuid,text,uuid),public.gm_r106_goal_progress(uuid,uuid,uuid),public.gm_r106_freeze_challenge(),
 public.gm_r106_tehillim_mode(),public.gm_r106_extend_credentials() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.gm_r106_modules_fit(uuid),public.gm_r106_measure(uuid,uuid,text,uuid),public.gm_r106_goal_progress(uuid,uuid,uuid) TO service_role;
DROP FUNCTION pg_temp.r106_sub(text,text,text[]);
COMMIT;

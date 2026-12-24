-- R67 city campaigns. DISPOSABLE PG ONLY, after all base migrations and candidates through R67. Rolled back.
-- Covers: capability, create/update validation, invites (hash only, kind per mode, one-use vs multi-use + city approval), the
-- two-step consent flow (owner only, explicit versioned consent, replay, one open city per campaign), isolation (the city owner
-- gets no read path into a unit: analytics / school / roster refused; no alias, profile id or group in any city answer),
-- incremental aggregates (deltas only for active members; fold == direct recount of the same definitions; archived participant
-- recounted; window), normalisation (per participant with minimum, per capita with declared population, none, no ranking in
-- city_goal), leaving / removal (aggregation stops, counters and deltas deleted, badge withdrawn, audited), snapshot claim /
-- payload / ack (throttle, lease, no PII keys, badges), messages, end, function and table privileges.
\set ON_ERROR_STOP on
BEGIN;
ALTER TABLE public.campaign_runs DROP CONSTRAINT gm_free_entitlement_bounds;
INSERT INTO auth.users(id,email,email_confirmed_at) VALUES
 ('c6700000-0000-4000-8000-000000000001','r67city@example.invalid',now()),
 ('c6700000-0000-4000-8000-000000000002','r67schoola@example.invalid',now()),
 ('c6700000-0000-4000-8000-000000000003','r67schoolb@example.invalid',now()),
 ('c6700000-0000-4000-8000-000000000004','r67schoolc@example.invalid',now()),
 ('c6700000-0000-4000-8000-000000000005','r67stranger@example.invalid',now());
CREATE TEMP TABLE t67(k text PRIMARY KEY, v uuid);
CREATE FUNCTION pg_temp.v(k text) RETURNS uuid LANGUAGE sql AS $$ SELECT v FROM t67 WHERE t67.k=$1 $$;

-- fixture: three schools of three different owners; A 6 participants, B 3, C 10. Each participant reports; some are approved.
DO $fx$ DECLARE own uuid[]:=ARRAY['c6700000-0000-4000-8000-000000000002','c6700000-0000-4000-8000-000000000003','c6700000-0000-4000-8000-000000000004']::uuid[];
 sizes int[]:=ARRAY[6,3,10]; nm text[]:=ARRAY['A','B','C']; c uuid; r uuid; ms uuid[]; g uuid; p uuid; k int; u int; tok text; s uuid;
BEGIN
 FOR u IN 1..3 LOOP
  c:=public.gm_create_campaign_s39(own[u],jsonb_build_object('name','R67 בית ספר '||nm[u],'org_kind','school','competition','group','duration_hours',72,'start_mode','now',
   'groups',jsonb_build_array(jsonb_build_object('name','כיתה','color','sky'),jsonb_build_object('name','כיתה ב','color','sun')),
   'tasks','[{"kind":"custom","title":"קראתי","points":7,"repeat":"unlimited"},{"kind":"custom","title":"עזרתי","points":3,"repeat":"unlimited"}]'::jsonb));
  r:=(public.gm_activate_free(own[u],c)->>'run_id')::uuid;
  UPDATE public.campaign_runs SET participant_limit=1000 WHERE id=r;
  SELECT array_agg(id ORDER BY title) INTO ms FROM public.missions WHERE campaign_id=c;
  SELECT id INTO g FROM public.campaign_groups WHERE campaign_id=c AND name='כיתה';
  INSERT INTO t67 VALUES ('c'||nm[u],c),('r'||nm[u],r),('m1'||nm[u],ms[1]),('m2'||nm[u],ms[2]);
  FOR k IN 1..sizes[u] LOOP
   tok:=md5('t67'||u||k)||md5(k||'t67'||u);
   p:=(public.gm_enroll_idempotent(c,r,'תלמיד '||nm[u]||k,g,md5('rq67'||u||k)||md5('rq67b'||u||k),tok,md5('rc67'||u||k)||md5('rc67b'||u||k))->>'profile_id')::uuid;
   INSERT INTO t67 VALUES ('p'||nm[u]||k,p);
   s:=public.gm_submit(c,r,ms[1+(k%2)],p,tok,gen_random_uuid(),1,'{"quantity":1}'::jsonb);
   IF k%3<>0 THEN PERFORM public.gm_approve(own[u],s); END IF;
  END LOOP;
 END LOOP;
END $fx$;

DO $qa$ DECLARE city_o uuid:='c6700000-0000-4000-8000-000000000001'; oa uuid:='c6700000-0000-4000-8000-000000000002'; ob uuid:='c6700000-0000-4000-8000-000000000003';
 oc uuid:='c6700000-0000-4000-8000-000000000004'; x uuid:='c6700000-0000-4000-8000-000000000005';
 ca uuid:=pg_temp.v('cA'); cb uuid:=pg_temp.v('cB'); cc uuid:=pg_temp.v('cC'); j jsonb; k jsonb; cid uuid; ver int; t1 text:=repeat('1',64); t2 text:=repeat('2',64); t3 text:=repeat('3',64);
 base jsonb; mb uuid; mc uuid; n int; s uuid; tok text; txt text; q record;
BEGIN
 -- 1. capability + create validation (city owner owns no campaign at all)
 j:=public.gm_r67_city_admin(city_o,'capability','{}');
 IF j->>'capability'<>'city_v1' OR j->>'consent_version'<>'city-consent-v1' THEN RAISE EXCEPTION '1 capability %',j; END IF;
 base:=jsonb_build_object('name','מבצע חנוכה העירוני','city_name','בית שמש','mode','schools','metric','approved','normalization','per_participant','min_participants',4,
  'goal_amount',100,'starts_at',now()-interval '1 day','ends_at',now()+interval '7 days','description','כל בתי הספר בעיר');
 FOR k IN SELECT value FROM jsonb_array_elements(jsonb_build_array(base||'{"mode":"bad"}',base||'{"name":"<b>x</b>"}',base||'{"city_name":"0521234567"}',
   base||'{"mode":"city_goal","goal_amount":null}',base||'{"metric":"impact"}',base||'{"normalization":"magic"}',base||'{"min_participants":0}',
   base||jsonb_build_object('ends_at',now()-interval '2 days'),base||jsonb_build_object('ends_at',now()+interval '400 days'))) LOOP
  BEGIN PERFORM public.gm_r67_city_admin(city_o,'create',k); RAISE EXCEPTION '1 accepted bad city %',k USING errcode='55000';
  EXCEPTION WHEN invalid_parameter_value OR invalid_datetime_format THEN NULL; END;
 END LOOP;
 j:=public.gm_r67_city_admin(city_o,'create',base);
 cid:=(j->'city'->>'id')::uuid; ver:=(j->'city'->>'version')::int;
 IF j->'city'->>'status'<>'DRAFT' OR j->'city'->>'slug' !~ '^city-[a-z0-9]{10}$' OR NOT EXISTS(SELECT 1 FROM public.organizations WHERE owner_id=city_o)
  OR NOT EXISTS(SELECT 1 FROM public.audit_events WHERE action='city.created' AND subject_id=cid) THEN RAISE EXCEPTION '1 create %',j; END IF;
 INSERT INTO t67 VALUES ('city',cid);
 IF jsonb_array_length(public.gm_r67_city_admin(city_o,'list','{}')->'cities')<>1 THEN RAISE EXCEPTION '1 list'; END IF;
 BEGIN PERFORM public.gm_r67_city_admin(x,'get',jsonb_build_object('city_id',cid)); RAISE EXCEPTION '1 stranger get' USING errcode='55000'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN PERFORM public.gm_r67_city_admin(oa,'get',jsonb_build_object('city_id',cid)); RAISE EXCEPTION '1 unit owner get' USING errcode='55000'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;

 -- 2. invites: only the hash is stored; kind must match the mode; stranger cannot invite
 BEGIN PERFORM public.gm_r67_city_admin(city_o,'invite',jsonb_build_object('city_id',cid,'token_hash',t1,'label','תנועה','kind','movement')); RAISE EXCEPTION '2 movement in schools' USING errcode='55000'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
 BEGIN PERFORM public.gm_r67_city_admin(city_o,'invite',jsonb_build_object('city_id',cid,'token_hash','abc','label','x','kind','school')); RAISE EXCEPTION '2 bad hash' USING errcode='55000'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
 BEGIN PERFORM public.gm_r67_city_admin(x,'invite',jsonb_build_object('city_id',cid,'token_hash',t1,'label','x','kind','school')); RAISE EXCEPTION '2 stranger invite' USING errcode='55000'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 j:=public.gm_r67_city_admin(city_o,'invite',jsonb_build_object('city_id',cid,'token_hash',t1,'label','בית ספר א','kind','school'));
 IF (j->'invite'->>'max_uses')::int<>1 OR j->'invite' ? 'token_hash' THEN RAISE EXCEPTION '2 invite %',j; END IF;
 PERFORM public.gm_r67_city_admin(city_o,'invite',jsonb_build_object('city_id',cid,'token_hash',t2,'label','קוד לכל בתי הספר','kind','school','max_uses',5,'days',30));

 -- 3. two-step consent: preview (no city detail for a wrong token), consent required, owner only, replay, one city per campaign
 BEGIN PERFORM public.gm_r67_unit(oa,'preview',jsonb_build_object('token_hash',repeat('9',64))); RAISE EXCEPTION '3 wrong token' USING errcode='55000'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 j:=public.gm_r67_unit(oa,'preview',jsonb_build_object('token_hash',t1));
 IF j->'city'->>'city_name'<>'בית שמש' OR j->'invite'->>'needs_approval'<>'false' OR jsonb_array_length(j->'campaigns')<>1 OR (j->'campaigns'->0->>'id')::uuid<>ca THEN RAISE EXCEPTION '3 preview %',j; END IF;
 BEGIN PERFORM public.gm_r67_unit(oa,'join',jsonb_build_object('token_hash',t1,'campaign_id',ca,'consent_version','city-consent-v1')); RAISE EXCEPTION '3 no consent' USING errcode='55000'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
 BEGIN PERFORM public.gm_r67_unit(oa,'join',jsonb_build_object('token_hash',t1,'campaign_id',ca,'consent',true,'consent_version','v0')); RAISE EXCEPTION '3 old consent' USING errcode='55000'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
 BEGIN PERFORM public.gm_r67_unit(oa,'join',jsonb_build_object('token_hash',t1,'campaign_id',cb,'consent',true,'consent_version','city-consent-v1')); RAISE EXCEPTION '3 not owner' USING errcode='55000'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN PERFORM public.gm_r67_unit(city_o,'join',jsonb_build_object('token_hash',t1,'campaign_id',ca,'consent',true,'consent_version','city-consent-v1')); RAISE EXCEPTION '3 city joins unit' USING errcode='55000'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 j:=public.gm_r67_unit(oa,'join',jsonb_build_object('token_hash',t1,'campaign_id',ca,'consent',true,'consent_version','city-consent-v1','display_name','אולפנת הדר'));
 IF j->>'status'<>'active' OR j->>'replayed'<>'false' THEN RAISE EXCEPTION '3 join %',j; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.audit_events a JOIN public.campaigns c ON c.organization_id=a.organization_id WHERE c.id=ca AND a.campaign_id=ca AND a.action='city.unit.consented' AND a.metadata->>'consent_version'='city-consent-v1')
  OR NOT EXISTS(SELECT 1 FROM public.audit_events WHERE action='city.member.joined') THEN RAISE EXCEPTION '3 consent audit'; END IF;
 -- the one-use invite is used up: same answer as an unknown token
 BEGIN PERFORM public.gm_r67_unit(ob,'preview',jsonb_build_object('token_hash',t1)); RAISE EXCEPTION '3 used invite' USING errcode='55000'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 -- multi-use code: needs the city's approval; per_participant city: population optional
 j:=public.gm_r67_unit(ob,'join',jsonb_build_object('token_hash',t2,'campaign_id',cb,'consent',true,'consent_version','city-consent-v1','population',40));
 IF j->>'status'<>'requested' THEN RAISE EXCEPTION '3 requested %',j; END IF;
 j:=public.gm_r67_unit(ob,'join',jsonb_build_object('token_hash',t2,'campaign_id',cb,'consent',true,'consent_version','city-consent-v1'));
 IF j->>'replayed'<>'true' THEN RAISE EXCEPTION '3 replay %',j; END IF;
 j:=public.gm_r67_unit(oc,'join',jsonb_build_object('token_hash',t2,'campaign_id',cc,'consent',true,'consent_version','city-consent-v1','population',250));
 SELECT id INTO mb FROM public.gm_r67_members WHERE campaign_id=cb; SELECT id INTO mc FROM public.gm_r67_members WHERE campaign_id=cc;
 -- a requested unit is not aggregated yet: no counters, no deltas
 IF EXISTS(SELECT 1 FROM public.gm_r67_counters WHERE campaign_id IN (cb,cc)) THEN RAISE EXCEPTION '3 requested counted'; END IF;
 PERFORM public.gm_r67_city_admin(city_o,'member-decline',jsonb_build_object('city_id',cid,'member_id',mc));
 PERFORM public.gm_r67_city_admin(city_o,'member-approve',jsonb_build_object('city_id',cid,'member_id',mb));
 -- a declined unit may ask again (a new open request)
 j:=public.gm_r67_unit(oc,'join',jsonb_build_object('token_hash',t2,'campaign_id',cc,'consent',true,'consent_version','city-consent-v1','population',250));
 SELECT id INTO mc FROM public.gm_r67_members WHERE campaign_id=cc AND status='requested';
 PERFORM public.gm_r67_city_admin(city_o,'member-approve',jsonb_build_object('city_id',cid,'member_id',mc));
 IF (SELECT count(*) FROM public.gm_r67_members WHERE city_id=cid AND status='active')<>3 OR (SELECT uses FROM public.gm_r67_invites WHERE token_hash=t2)<>3 THEN RAISE EXCEPTION '3 members'; END IF;
 -- a second city cannot take a campaign that is already in one
 j:=public.gm_r67_city_admin(x,'create',base||'{"name":"עיר אחרת","city_name":"אחרת"}');
 PERFORM public.gm_r67_city_admin(x,'invite',jsonb_build_object('city_id',(j->'city'->>'id')::uuid,'token_hash',t3,'label','x','kind','school'));
 BEGIN PERFORM public.gm_r67_unit(oa,'join',jsonb_build_object('token_hash',t3,'campaign_id',ca,'consent',true,'consent_version','city-consent-v1')); RAISE EXCEPTION '3 two cities' USING errcode='55000'; EXCEPTION WHEN unique_violation THEN NULL; END;
 IF (public.gm_r67_unit(oa,'status',jsonb_build_object('campaign_id',ca))->'membership'->'city'->>'slug') IS NOT NULL THEN RAISE EXCEPTION '3 draft slug leaked'; END IF;
 BEGIN PERFORM public.gm_r67_unit(ob,'status',jsonb_build_object('campaign_id',ca)); RAISE EXCEPTION '3 status other' USING errcode='55000'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $qa$;

-- 4. aggregates: the fold (counters + deltas) equals a direct recount with the same definitions (gm_r58_run_totals for the run)
DO $agg$ DECLARE city_o uuid:='c6700000-0000-4000-8000-000000000001'; oa uuid:='c6700000-0000-4000-8000-000000000002'; oc uuid:='c6700000-0000-4000-8000-000000000004';
 cid uuid:=pg_temp.v('city'); j jsonb; uu jsonb; tot jsonb; nm text; c uuid; r uuid; k int; s uuid; tok text; ap int; pts bigint; n int;
BEGIN
 -- new activity AFTER the units joined: goes through the delta log only (one insert per event, no counter row touched)
 FOR k IN 1..10 LOOP
  tok:=md5('t67'||3||k)||md5(k||'t67'||3);
  s:=public.gm_submit(pg_temp.v('cC'),pg_temp.v('rC'),pg_temp.v('m1C'),pg_temp.v('pC'||k),tok,gen_random_uuid(),1,'{"quantity":1}'::jsonb);
  IF k<=8 THEN PERFORM public.gm_approve(oc,s); END IF;
 END LOOP;
 IF (SELECT count(*) FROM public.gm_r67_deltas WHERE campaign_id=pg_temp.v('cC'))<>16 THEN RAISE EXCEPTION '4 deltas %',(SELECT count(*) FROM public.gm_r67_deltas WHERE campaign_id=pg_temp.v('cC')); END IF;
 -- a campaign outside any city writes no delta at all
 IF EXISTS(SELECT 1 FROM public.gm_r67_deltas d WHERE NOT EXISTS(SELECT 1 FROM public.gm_r67_members m WHERE m.campaign_id=d.campaign_id AND m.status='active')) THEN RAISE EXCEPTION '4 foreign delta'; END IF;
 j:=public.gm_r67_city_admin(city_o,'get',jsonb_build_object('city_id',cid));
 IF EXISTS(SELECT 1 FROM public.gm_r67_deltas) THEN RAISE EXCEPTION '4 not folded'; END IF;
 FOR uu IN SELECT value FROM jsonb_array_elements(j->'board'->'units') LOOP
  SELECT m.campaign_id INTO c FROM public.gm_r67_members m WHERE m.id=(uu->>'key')::uuid;
  SELECT id INTO r FROM public.campaign_runs WHERE campaign_id=c ORDER BY created_at DESC LIMIT 1;
  SELECT count(*) INTO ap FROM public.submissions WHERE campaign_id=c AND status='APPROVED';
  IF (uu->>'approved')::int<>ap OR (uu->>'participants')::int<>(public.gm_r58_run_totals(c,r,NULL)->>'participants')::int
   OR (uu->>'points')::bigint<>(public.gm_r58_run_totals(c,r,NULL)->>'points')::bigint OR (uu->>'value')::numeric<>ap THEN
   RAISE EXCEPTION '4 unit % vs direct (approved %, totals %)',uu,ap,public.gm_r58_run_totals(c,r,NULL); END IF;
 END LOOP;
 -- normalisation per participant with min 4: B (3 participants) is shown but not ranked; A=4/6 → 0.67, C=(7+8)/10 → 1.50
 IF (SELECT u->>'rank' FROM jsonb_array_elements(j->'board'->'units') u WHERE u->>'name' LIKE '%B') IS NOT NULL
  OR (SELECT (u->>'score')::numeric FROM jsonb_array_elements(j->'board'->'units') u WHERE u->>'name'='אולפנת הדר')<>0.67
  OR (SELECT (u->>'score')::numeric FROM jsonb_array_elements(j->'board'->'units') u WHERE u->>'name' LIKE '%C')<>1.50
  OR (j->'board'->'units'->0->>'rank')::int<>1 OR j->'board'->'units'->0->>'name' NOT LIKE '%C' THEN RAISE EXCEPTION '4 normalisation %',j->'board'; END IF;
 tot:=j->'board'->'totals';
 IF (tot->>'units')::int<>3 OR (tot->>'participants')::int<>19 OR (tot->>'approved')::int<>(SELECT count(*) FROM public.submissions WHERE campaign_id IN (pg_temp.v('cA'),pg_temp.v('cB'),pg_temp.v('cC')) AND status='APPROVED')
  OR (j->'board'->'goal'->>'value')::numeric<>(tot->>'approved')::numeric OR jsonb_array_length(j->'board'->'goal'->'milestones')<>4 THEN RAISE EXCEPTION '4 totals %',j->'board'; END IF;
 -- an archived (removed) participant leaves the count of people after the next fold; since R106 what they did stays in the unit's totals
 UPDATE public.participant_profiles SET archived_at=now() WHERE id=pg_temp.v('pC1');
 IF NOT (SELECT needs_reconcile FROM public.gm_r67_counters WHERE campaign_id=pg_temp.v('cC')) THEN RAISE EXCEPTION '4 archive flag'; END IF;
 j:=public.gm_r67_city_admin(city_o,'get',jsonb_build_object('city_id',cid));
 SELECT x.value INTO uu FROM jsonb_array_elements(j->'board'->'units') x WHERE x.value->>'name' LIKE '%C';
 IF (uu->>'participants')::int<>9 OR (uu->>'approved')::int<>(SELECT count(*) FROM public.submissions WHERE campaign_id=pg_temp.v('cC') AND status='APPROVED' AND (to_regprocedure('public.gm_r106_measure(uuid,uuid,text,uuid)') IS NOT NULL OR profile_id<>pg_temp.v('pC1'))) THEN RAISE EXCEPTION '4 archived %',uu; END IF;
 -- normalisation none / per_capita (declared population) and the metric change are transparent and recounted
 j:=public.gm_r67_city_admin(city_o,'get',jsonb_build_object('city_id',cid));
 j:=public.gm_r67_city_admin(city_o,'update',(SELECT jsonb_build_object('city_id',cid,'version',(j->'city'->>'version')::int,'name',j->'city'->>'name','city_name',j->'city'->>'city_name','mode','schools',
   'metric','points','normalization','per_capita','min_participants',4,'goal_amount',1000,'starts_at',j->'city'->>'starts_at','ends_at',j->'city'->>'ends_at')));
 j:=public.gm_r67_city_admin(city_o,'get',jsonb_build_object('city_id',cid));
 IF j->'city'->>'normalization'<>'per_capita' OR (SELECT u->>'score' FROM jsonb_array_elements(j->'board'->'units') u WHERE u->>'name'='אולפנת הדר') IS NOT NULL
  OR (SELECT (u->>'score')::numeric FROM jsonb_array_elements(j->'board'->'units') u WHERE u->>'name' LIKE '%B')<>round((SELECT (u->>'points')::numeric FROM jsonb_array_elements(j->'board'->'units') u WHERE u->>'name' LIKE '%B')/40,2)
  THEN RAISE EXCEPTION '4 per capita %',j->'board'; END IF;
 BEGIN PERFORM public.gm_r67_city_admin(city_o,'update',jsonb_build_object('city_id',cid,'version',1,'name','x x x','city_name','yy','mode','schools','starts_at',now(),'ends_at',now()+interval '1 day')); RAISE EXCEPTION '4 stale version' USING errcode='55000'; EXCEPTION WHEN serialization_failure THEN NULL; END;
 BEGIN PERFORM public.gm_r67_city_admin(city_o,'update',jsonb_build_object('city_id',cid,'version',(j->'city'->>'version')::int,'name',j->'city'->>'name','city_name','בית שמש','mode','movements','goal_amount',5,'starts_at',now()-interval '1 day','ends_at',now()+interval '1 day')); RAISE EXCEPTION '4 mode after join' USING errcode='55000'; EXCEPTION WHEN check_violation THEN NULL; END;
 -- window: a start after every event counts nothing (recount of every unit)
 j:=public.gm_r67_city_admin(city_o,'update',(SELECT jsonb_build_object('city_id',cid,'version',(j->'city'->>'version')::int,'name',j->'city'->>'name','city_name',j->'city'->>'city_name','mode','schools',
   'metric','approved','normalization','none','min_participants',4,'goal_amount',100,'starts_at',now()+interval '1 hour','ends_at',now()+interval '3 days')));
 j:=public.gm_r67_city_admin(city_o,'get',jsonb_build_object('city_id',cid));
 IF (j->'board'->'totals'->>'approved')::int<>0 OR (j->'board'->'totals'->>'points')::int<>0 OR (j->'board'->'totals'->>'participants')::int<>18 THEN RAISE EXCEPTION '4 window %',j->'board'->'totals'; END IF;
 j:=public.gm_r67_city_admin(city_o,'update',(SELECT jsonb_build_object('city_id',cid,'version',(j->'city'->>'version')::int,'name',j->'city'->>'name','city_name',j->'city'->>'city_name','mode','schools',
   'metric','approved','normalization','per_participant','min_participants',4,'goal_amount',100,'starts_at',now()-interval '1 day','ends_at',now()+interval '7 days')));
 j:=public.gm_r67_city_admin(city_o,'get',jsonb_build_object('city_id',cid));
 IF (j->'board'->'totals'->>'approved')::int=0 THEN RAISE EXCEPTION '4 window back'; END IF;
END $agg$;

-- 5. isolation: the city owner has no read path into a unit; no city answer carries a name, alias, group or profile id
DO $iso$ DECLARE city_o uuid:='c6700000-0000-4000-8000-000000000001'; cid uuid:=pg_temp.v('city'); j jsonb; txt text; c uuid;
BEGIN
 FOREACH c IN ARRAY ARRAY[pg_temp.v('cA'),pg_temp.v('cB'),pg_temp.v('cC')] LOOP
  BEGIN PERFORM public.gm_r58_analytics(city_o,c,31); RAISE EXCEPTION '5 analytics' USING errcode='55000'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN PERFORM public.gm_r58_participants(city_o,c,'{}'); RAISE EXCEPTION '5 participants' USING errcode='55000'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN PERFORM public.gm_r63_admin(city_o,c,'state','{}'); RAISE EXCEPTION '5 school' USING errcode='55000'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  IF public.gm_s42_owner(city_o,c) OR EXISTS(SELECT 1 FROM public.gm_campaign_staff WHERE campaign_id=c AND user_id=city_o) THEN RAISE EXCEPTION '5 role'; END IF;
 END LOOP;
 txt:=public.gm_r67_city_admin(city_o,'get',jsonb_build_object('city_id',cid))::text||public.gm_r67_city_admin(city_o,'export',jsonb_build_object('city_id',cid))::text;
 IF txt LIKE '%תלמיד%' OR txt LIKE '%כיתה%' OR EXISTS(SELECT 1 FROM public.participant_profiles p WHERE p.campaign_id IN (pg_temp.v('cA'),pg_temp.v('cB'),pg_temp.v('cC')) AND (txt LIKE '%'||p.id||'%' OR txt LIKE '%'||p.alias||'%'))
  OR txt LIKE '%'||pg_temp.v('cA')||'%' OR txt LIKE '%profile%' OR txt LIKE '%alias%' THEN RAISE EXCEPTION '5 private data in city answer'; END IF;
END $iso$;

-- 6. snapshot: draft never published; publish → claim → payload (aggregates only) → ack; throttle; lease; badges
DO $snap$ DECLARE city_o uuid:='c6700000-0000-4000-8000-000000000001'; cid uuid:=pg_temp.v('city'); j jsonb; q record; uu jsonb; ok boolean; n int; badges jsonb;
BEGIN
 IF EXISTS(SELECT 1 FROM public.gm_r67_claim_city_snapshots(20)) THEN RAISE EXCEPTION '6 draft claimed'; END IF;
 j:=public.gm_r67_city_admin(city_o,'publish',jsonb_build_object('city_id',cid));
 IF j->'city'->>'status'<>'LIVE' OR (SELECT count(*) FROM public.gm_r67_badges WHERE city_id=cid AND op='put' AND pending)<>3 THEN RAISE EXCEPTION '6 publish %',j; END IF;
 IF public.gm_r67_city_admin(city_o,'publish',jsonb_build_object('city_id',cid))->>'replayed'<>'true' THEN RAISE EXCEPTION '6 publish replay'; END IF;
 PERFORM public.gm_r67_city_admin(city_o,'message-add',jsonb_build_object('city_id',cid,'text','מחר ב-10:00 עצרת סיום בכיכר העירייה'));
 BEGIN PERFORM public.gm_r67_city_admin(city_o,'message-add',jsonb_build_object('city_id',cid,'text','התקשרו 0521234567')); RAISE EXCEPTION '6 phone in message' USING errcode='55000'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
 SELECT * INTO q FROM public.gm_r67_claim_city_snapshots(20);
 IF q.city_id IS DISTINCT FROM cid THEN RAISE EXCEPTION '6 claim'; END IF;
 BEGIN PERFORM public.gm_r67_city_snapshot_payload(cid,gen_random_uuid()); RAISE EXCEPTION '6 payload without lease' USING errcode='55001'; EXCEPTION WHEN SQLSTATE '55000' THEN NULL; END;
 j:=public.gm_r67_city_snapshot_payload(cid,q.claim_token);
 IF j->>'version'<>'1' OR j->>'slug'<>q.slug OR jsonb_array_length(j->'units')<>3 OR jsonb_array_length(j->'messages')<>1 OR jsonb_array_length(j->'badges')<>3 THEN RAISE EXCEPTION '6 payload %',j; END IF;
 FOR uu IN SELECT value FROM jsonb_array_elements(j->'units') LOOP
  IF EXISTS(SELECT 1 FROM jsonb_object_keys(uu) kk WHERE kk NOT IN ('key','name','kind','participants','value','score','rank','population')) OR uu->'population'<>'null'::jsonb THEN RAISE EXCEPTION '6 unit keys %',uu; END IF;
 END LOOP;
 IF (j-'badges')::text LIKE '%'||pg_temp.v('cA')||'%' OR j::text LIKE '%תלמיד%' OR EXISTS(SELECT 1 FROM public.participant_profiles p WHERE j::text LIKE '%'||p.alias||'%') THEN RAISE EXCEPTION '6 PII in payload'; END IF;
 badges:=(SELECT jsonb_agg(jsonb_build_object('campaign_id',b->>'campaign_id','version',(b->>'version')::int)) FROM jsonb_array_elements(j->'badges') b);
 IF NOT public.gm_r67_complete_city_snapshot(cid,q.claim_token,true,(j->>'generated_at')::timestamptz,badges) THEN RAISE EXCEPTION '6 ack'; END IF;
 IF public.gm_r67_complete_city_snapshot(cid,q.claim_token,true,(j->>'generated_at')::timestamptz,'[]') THEN RAISE EXCEPTION '6 double ack'; END IF;
 IF EXISTS(SELECT 1 FROM public.gm_r67_badges WHERE city_id=cid AND pending) THEN RAISE EXCEPTION '6 badges pending'; END IF;
 -- throttle: right after a publish nothing is due, even with new deltas
 PERFORM public.gm_approve('c6700000-0000-4000-8000-000000000004',public.gm_submit(pg_temp.v('cC'),pg_temp.v('rC'),pg_temp.v('m2C'),pg_temp.v('pC2'),md5('t67'||3||2)||md5(2||'t67'||3),gen_random_uuid(),1,'{"quantity":1}'::jsonb));
 IF EXISTS(SELECT 1 FROM public.gm_r67_claim_city_snapshots(20)) THEN RAISE EXCEPTION '6 throttle'; END IF;
 UPDATE public.gm_r67_snapshot_jobs SET next_due_at=clock_timestamp()-interval '1 second' WHERE city_id=cid;
 IF NOT EXISTS(SELECT 1 FROM public.gm_r67_claim_city_snapshots(20)) THEN RAISE EXCEPTION '6 due with deltas'; END IF;
 IF EXISTS(SELECT 1 FROM public.gm_r67_claim_city_snapshots(20)) THEN RAISE EXCEPTION '6 lease'; END IF;
END $snap$;

-- 7. leaving (unit) and removal (city): aggregation stops at once, counters and deltas deleted, badge withdrawn, audited
DO $leave$ DECLARE city_o uuid:='c6700000-0000-4000-8000-000000000001'; oa uuid:='c6700000-0000-4000-8000-000000000002'; ob uuid:='c6700000-0000-4000-8000-000000000003';
 cid uuid:=pg_temp.v('city'); ca uuid:=pg_temp.v('cA'); j jsonb; s uuid; mb uuid;
BEGIN
 BEGIN PERFORM public.gm_r67_unit(ob,'leave',jsonb_build_object('campaign_id',ca)); RAISE EXCEPTION '7 other leaves' USING errcode='55000'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 j:=public.gm_r67_unit(oa,'leave',jsonb_build_object('campaign_id',ca));
 IF j->>'ok'<>'true' OR EXISTS(SELECT 1 FROM public.gm_r67_counters WHERE campaign_id=ca) OR EXISTS(SELECT 1 FROM public.gm_r67_deltas WHERE campaign_id=ca)
  OR (SELECT op FROM public.gm_r67_badges WHERE campaign_id=ca)<>'remove' OR NOT EXISTS(SELECT 1 FROM public.audit_events WHERE campaign_id=ca AND action='city.unit.left') THEN RAISE EXCEPTION '7 leave'; END IF;
 IF public.gm_r67_unit(oa,'leave',jsonb_build_object('campaign_id',ca))->>'replayed'<>'true' THEN RAISE EXCEPTION '7 leave replay'; END IF;
 s:=public.gm_submit(ca,pg_temp.v('rA'),pg_temp.v('m1A'),pg_temp.v('pA1'),md5('t67'||1||1)||md5(1||'t67'||1),gen_random_uuid(),1,'{"quantity":1}'::jsonb);
 PERFORM public.gm_approve(oa,s);
 IF EXISTS(SELECT 1 FROM public.gm_r67_deltas WHERE campaign_id=ca) THEN RAISE EXCEPTION '7 counted after leaving'; END IF;
 j:=public.gm_r67_city_admin(city_o,'get',jsonb_build_object('city_id',cid));
 IF (j->'board'->'totals'->>'units')::int<>2 OR EXISTS(SELECT 1 FROM jsonb_array_elements(j->'board'->'units') u WHERE u->>'name'='אולפנת הדר') THEN RAISE EXCEPTION '7 board after leave'; END IF;
 IF public.gm_r67_unit(oa,'status',jsonb_build_object('campaign_id',ca))->'membership'<>'null'::jsonb THEN RAISE EXCEPTION '7 status after leave'; END IF;
 SELECT id INTO mb FROM public.gm_r67_members WHERE campaign_id=pg_temp.v('cB') AND status='active';
 PERFORM public.gm_r67_city_admin(city_o,'member-remove',jsonb_build_object('city_id',cid,'member_id',mb));
 IF EXISTS(SELECT 1 FROM public.gm_r67_counters WHERE campaign_id=pg_temp.v('cB')) OR NOT EXISTS(SELECT 1 FROM public.audit_events WHERE campaign_id=pg_temp.v('cB') AND action='city.unit.removed_by_city') THEN RAISE EXCEPTION '7 remove'; END IF;
 -- the city can end; requests are declined, invites revoked, counting stops at the end
 PERFORM public.gm_r67_city_admin(city_o,'invite',jsonb_build_object('city_id',cid,'token_hash',repeat('4',64),'label','עוד אחד','kind','school'));
 j:=public.gm_r67_city_admin(city_o,'end',jsonb_build_object('city_id',cid));
 IF j->'city'->>'status'<>'ENDED' OR EXISTS(SELECT 1 FROM public.gm_r67_invites WHERE city_id=cid AND revoked_at IS NULL) THEN RAISE EXCEPTION '7 end %',j; END IF;
 BEGIN PERFORM public.gm_r67_unit(oa,'preview',jsonb_build_object('token_hash',repeat('4',64))); RAISE EXCEPTION '7 invite after end' USING errcode='55000'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $leave$;

-- 8. city_goal mode: no ranking at all; message limit; privileges
DO $priv$ DECLARE x uuid:='c6700000-0000-4000-8000-000000000005'; j jsonb; cid uuid; k int;
BEGIN
 j:=public.gm_r67_city_admin('c6700000-0000-4000-8000-000000000001','create',jsonb_build_object('name','כל העיר ליעד','city_name','בית שמש','mode','city_goal','goal_amount',5000,
  'starts_at',now()-interval '1 hour','ends_at',now()+interval '30 days'));
 cid:=(j->'city'->>'id')::uuid;
 PERFORM public.gm_r67_city_admin('c6700000-0000-4000-8000-000000000001','invite',jsonb_build_object('city_id',cid,'token_hash',repeat('5',64),'label','כולם','kind','movement','max_uses',1));
 PERFORM public.gm_r67_unit('c6700000-0000-4000-8000-000000000002','join',jsonb_build_object('token_hash',repeat('5',64),'campaign_id',pg_temp.v('cA'),'consent',true,'consent_version','city-consent-v1'));
 j:=public.gm_r67_city_admin('c6700000-0000-4000-8000-000000000001','get',jsonb_build_object('city_id',cid));
 IF EXISTS(SELECT 1 FROM jsonb_array_elements(j->'board'->'units') u WHERE u->'rank'<>'null'::jsonb) OR jsonb_array_length(j->'board'->'units')<>1 THEN RAISE EXCEPTION '8 city goal ranks %',j->'board'; END IF;
 FOR k IN 1..5 LOOP PERFORM public.gm_r67_city_admin('c6700000-0000-4000-8000-000000000001','message-add',jsonb_build_object('city_id',cid,'text','הודעה '||k)); END LOOP;
 BEGIN PERFORM public.gm_r67_city_admin('c6700000-0000-4000-8000-000000000001','message-add',jsonb_build_object('city_id',cid,'text','שישית')); RAISE EXCEPTION '8 message cap' USING errcode='55000'; EXCEPTION WHEN check_violation THEN NULL; END;
 IF has_function_privilege('authenticated','public.gm_r67_city_admin(uuid,text,jsonb)','EXECUTE') OR has_function_privilege('anon','public.gm_r67_unit(uuid,text,jsonb)','EXECUTE')
  OR has_function_privilege('authenticated','public.gm_r67_claim_city_snapshots(integer)','EXECUTE') OR has_function_privilege('anon','public.gm_r67_fold(uuid)','EXECUTE')
  OR has_function_privilege('service_role','public.gm_r67_fold(uuid)','EXECUTE') OR NOT has_function_privilege('service_role','public.gm_r67_city_admin(uuid,text,jsonb)','EXECUTE')
  OR has_table_privilege('authenticated','public.gm_r67_members','SELECT') OR has_table_privilege('service_role','public.gm_r67_counters','SELECT')
  OR has_table_privilege('anon','public.gm_r67_cities','SELECT') THEN RAISE EXCEPTION '8 privileges'; END IF;
END $priv$;

SELECT 'R67_DB_QA_PASS';
ROLLBACK;

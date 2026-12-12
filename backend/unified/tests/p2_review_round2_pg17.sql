-- Phase 2 review round 2 (independent reviewer, 2026-12-12). DISPOSABLE PG ONLY, after all base migrations and every candidate
-- in release order (through R67). Rolled back. Prints P2_REVIEW_R2_CLEAN when every server finding below is fixed.
--  P2-R2-01 (Medium, R63): removing a student ("name and everything identifying is erased") left the name in rows that COPIED it
--           at the time: the greeting of an R56 box grant ("כל הכבוד {שם}") and the 'people' list of an R58 certificate draft.
--  P2-R2-02 (Medium, R67 + snapshot curation): a unit's window points can be NEGATIVE (a correction inside the city window for
--           points earned before it). The SQL board is right to report it; the Edge curation refused any negative number, so the
--           whole city board stopped publishing. This file proves the state is reachable; tests/p2-review-round2.test.mjs proves
--           the curation now publishes it.
\set ON_ERROR_STOP on
BEGIN;
INSERT INTO auth.users(id,email,email_confirmed_at) VALUES
 ('c7200000-0000-4000-8000-000000000001','rv2owner@example.invalid',now()),
 ('c7200000-0000-4000-8000-000000000002','rv2city@example.invalid',now());

DO $qa$ DECLARE o uuid:='c7200000-0000-4000-8000-000000000001'; city_o uuid:='c7200000-0000-4000-8000-000000000002';
 c uuid; r uuid; g uuid; m uuid; p uuid; p2 uuid; s uuid; box uuid; j jsonb; tok text:=repeat('a1',32); tok2 text:=repeat('b2',32); cid uuid; v numeric; n int;
BEGIN
 c:=public.gm_create_campaign_s39(o,jsonb_build_object('name','RV2 בית ספר','org_kind','school','competition','group','duration_hours',72,'start_mode','now',
  'groups',jsonb_build_array(jsonb_build_object('name','א1','color','sky'),jsonb_build_object('name','ב2','color','sun')),
  'tasks','[{"kind":"custom","title":"קראתי","points":40,"repeat":"unlimited"}]'::jsonb));
 r:=(public.gm_activate_free(o,c)->>'run_id')::uuid;
 SELECT id INTO g FROM public.campaign_groups WHERE campaign_id=c AND name='א1'; SELECT id INTO m FROM public.missions WHERE campaign_id=c;
 p:=(public.gm_enroll_idempotent(c,r,'נועה כהן',g,md5('rv2a')||md5('rv2b'),tok,md5('rv2c')||md5('rv2d'))->>'profile_id')::uuid;
 p2:=(public.gm_enroll_idempotent(c,r,'יוסי לוי',g,md5('rv2e')||md5('rv2f'),tok2,md5('rv2g')||md5('rv2h'))->>'profile_id')::uuid;

 -- ---------- P2-R2-01 ----------
 box:=(public.gm_r56_box_save(o,c,NULL,NULL,'{"design":"gift","title":"ברכה","rewards":[{"kind":"greeting","text":"כל הכבוד {שם}!"},{"kind":"points","amount":5}],"trigger":{"kind":"manual"}}')->'box'->>'id')::uuid;
 PERFORM public.gm_r56_box_grant(o,c,box,p,gen_random_uuid());
 PERFORM public.gm_r56_box_grant(o,c,box,p2,gen_random_uuid());
 IF NOT EXISTS(SELECT 1 FROM public.gm_r56_box_grants WHERE profile_id=p AND content::text LIKE '%נועה כהן%') THEN RAISE EXCEPTION 'R2-01 fixture: greeting without the name'; END IF;
 -- a certificate draft as gm_r58 writes it (alias, group, points); written directly: only the stored shape matters here
 INSERT INTO public.gm_r58_drafts(campaign_id,kind,title,body,data) VALUES(c,'certificates','תעודות','תעודות למצטיינים',
  jsonb_build_object('facts','{}'::jsonb,'people',jsonb_build_array(jsonb_build_object('alias','נועה כהן','group','א1','points',45),jsonb_build_object('alias','יוסי לוי','group','א1','points',5))));
 j:=public.gm_r63_admin(o,c,'remove-student',jsonb_build_object('profile_id',p));
 RAISE NOTICE 'P2-R2-01 remove-student=% ; name left in box grants=% ; name left in certificate drafts=% ; other student untouched=%', j->>'removed',
  (SELECT count(*) FROM public.gm_r56_box_grants WHERE campaign_id=c AND content::text LIKE '%נועה כהן%'),
  (SELECT count(*) FROM public.gm_r58_drafts WHERE campaign_id=c AND data::text LIKE '%נועה כהן%'),
  (SELECT count(*) FROM public.gm_r56_box_grants WHERE profile_id=p2 AND content::text LIKE '%יוסי לוי%')=1 AND (SELECT count(*) FROM public.gm_r58_drafts WHERE campaign_id=c AND data::text LIKE '%יוסי לוי%')=1;
 IF EXISTS(SELECT 1 FROM public.gm_r56_box_grants WHERE campaign_id=c AND content::text LIKE '%נועה כהן%') THEN RAISE EXCEPTION 'P2-R2-01 OPEN: removed student''s name still in a box greeting'; END IF;
 IF EXISTS(SELECT 1 FROM public.gm_r58_drafts WHERE campaign_id=c AND data::text LIKE '%נועה כהן%') THEN RAISE EXCEPTION 'P2-R2-01 OPEN: removed student''s name still in a certificate draft'; END IF;
 -- nothing else changed: the other student keeps the greeting and the draft entry; points rows stay (immutable ledger)
 IF (SELECT count(*) FROM public.gm_r56_box_grants WHERE profile_id=p2 AND content::text LIKE '%יוסי לוי%')<>1
  OR (SELECT count(*) FROM public.gm_r58_drafts WHERE campaign_id=c AND data::text LIKE '%יוסי לוי%')<>1
  OR (SELECT jsonb_array_length(content) FROM public.gm_r56_box_grants WHERE profile_id=p)<>2
  OR NOT EXISTS(SELECT 1 FROM public.gm_r56_box_grants WHERE profile_id=p AND content @> '[{"kind":"points","amount":5}]') THEN
  RAISE EXCEPTION 'P2-R2-01 scrub touched more than the removed name'; END IF;

 -- ---------- P2-R2-02 ----------
 -- Yossi earns 40 points BEFORE the city window starts; the owner corrects -30 INSIDE the window.
 s:=public.gm_submit(c,r,m,p2,tok2,gen_random_uuid(),1,'{"quantity":1}'::jsonb);
 PERFORM public.gm_approve(o,s);
 PERFORM pg_sleep(0.01);
 j:=public.gm_r67_city_admin(city_o,'create',jsonb_build_object('name','מבצע עירוני RV2','city_name','בית שמש','mode','schools','metric','points','normalization','none',
  'starts_at',clock_timestamp(),'ends_at',clock_timestamp()+interval '7 days'));
 cid:=(j->'city'->>'id')::uuid;
 PERFORM public.gm_r67_city_admin(city_o,'invite',jsonb_build_object('city_id',cid,'token_hash',repeat('7',64),'label','בית ספר','kind','school'));
 j:=public.gm_r67_unit(o,'join',jsonb_build_object('token_hash',repeat('7',64),'campaign_id',c,'consent',true,'consent_version','city-consent-v1'));
 IF j->>'status'<>'active' THEN RAISE EXCEPTION 'R2-02 fixture join %',j; END IF;
 PERFORM public.gm_adjust_score(o,c,r,p2,gen_random_uuid(),-30,'תיקון ניקוד של המארגן');
 PERFORM public.gm_r67_city_admin(city_o,'publish',jsonb_build_object('city_id',cid));
 j:=public.gm_r67_city_admin(city_o,'get',jsonb_build_object('city_id',cid));
 v:=(j->'board'->'units'->0->>'value')::numeric;
 RAISE NOTICE 'P2-R2-02 unit window points (board value)=% ; totals.value=% ; run balance stays >= 0: %', v, j->'board'->'totals'->>'value',
  (SELECT sum(amount) FROM public.gm_effective_score_ledger WHERE run_id=r AND profile_id=p2);
 IF v IS NULL OR v>=0 THEN RAISE EXCEPTION 'R2-02 repro: expected a negative window value, got %',v; END IF;
 -- the public payload carries the same negative value: the curation must accept it (node test)
 SELECT count(*) INTO n FROM public.gm_r67_claim_city_snapshots(10) q WHERE q.city_id=cid;
 IF n<>1 THEN RAISE EXCEPTION 'R2-02 claim'; END IF;
 j:=public.gm_r67_city_snapshot_payload(cid,(SELECT claim_token FROM public.gm_r67_snapshot_jobs WHERE city_id=cid));
 RAISE NOTICE 'P2-R2-02 public payload unit value=% score=%', j->'units'->0->>'value', j->'units'->0->>'score';
 IF (j->'units'->0->>'value')::numeric>=0 THEN RAISE EXCEPTION 'R2-02 payload'; END IF;
 RAISE NOTICE 'P2_REVIEW_R2_CLEAN';
END $qa$;
SELECT 'P2_REVIEW_R2_CLEAN_PASS';
ROLLBACK;

-- Disposable-PG acceptance for R95 (finish 3, L12: Tehillim book requests are decided and listed within the reviewer's own group).
-- Fails without R95: a guide of group A approves a request from group B, and a read-only guide decides at all.
\set ON_ERROR_STOP 1
BEGIN;
INSERT INTO auth.users(id,email,email_confirmed_at) VALUES ('00000000-0000-0000-0000-0000000095a1','owner95@test',now()),
 ('00000000-0000-0000-0000-0000000095a2','guidea95@test',now()),('00000000-0000-0000-0000-0000000095a3','viewer95@test',now());
DO $t$
DECLARE O uuid:='00000000-0000-0000-0000-0000000095a1'; GU uuid:='00000000-0000-0000-0000-0000000095a2'; V uuid:='00000000-0000-0000-0000-0000000095a3';
 c uuid; r uuid; ga uuid; gb uuid; pa uuid; pb uuid; qa uuid; qb uuid; j jsonb; ok boolean;
BEGIN
 c:=public.gm_create_campaign_s39(O,'{"name":"R95 QA","org_kind":"youth","competition":"group","duration_hours":72,"start_mode":"now","groups":[{"name":"A","color":"sky"},{"name":"B","color":"sun"}],"tasks":[{"kind":"custom","title":"Ten","points":10,"repeat":"unlimited"}]}');
 SELECT id INTO ga FROM public.campaign_groups WHERE campaign_id=c AND name='A'; SELECT id INTO gb FROM public.campaign_groups WHERE campaign_id=c AND name='B';
 INSERT INTO public.gm_campaign_staff(campaign_id,user_id,role,group_id,permissions) VALUES (c,GU,'guide',ga,ARRAY['read','review']),(c,V,'guide',ga,ARRAY['read']);
 r:=(public.gm_activate_free(O,c)->>'run_id')::uuid;
 pa:=public.gm_enroll_with_recovery(c,r,'אלפא',ga,repeat('a',64),repeat('d',64));
 pb:=public.gm_enroll_with_recovery(c,r,'בטא',gb,repeat('b',64),repeat('e',64));
 PERFORM public.gm_r73_save(O,c,'{"enabled":true,"mode":"both"}');
 qa:=(public.gm_r73_book(c,r,pa,repeat('a',64),ARRAY[1,2])->>'request_id')::uuid;
 qb:=(public.gm_r73_book(c,r,pb,repeat('b',64),ARRAY[3])->>'request_id')::uuid;
 -- the group A guide sees only group A's request
 j:=public.gm_r73_get(GU,c);
 IF jsonb_array_length(j->'pending')<>1 OR j->'pending'->0->>'name'<>'אלפא' THEN RAISE EXCEPTION 'L12: guide A pending list %',j->'pending'; END IF;
 -- a read-only guide sees no names and cannot decide
 IF jsonb_array_length(public.gm_r73_get(V,c)->'pending')<>0 THEN RAISE EXCEPTION 'L12: read-only guide sees pending names'; END IF;
 ok:=false; BEGIN PERFORM public.gm_r73_decide(V,c,qa,true); EXCEPTION WHEN insufficient_privilege THEN ok:=true; END;
 IF NOT ok THEN RAISE EXCEPTION 'L12: read-only guide decided'; END IF;
 -- the group A guide cannot decide group B's request, can decide group A's
 ok:=false; BEGIN PERFORM public.gm_r73_decide(GU,c,qb,true); EXCEPTION WHEN insufficient_privilege THEN ok:=true; END;
 IF NOT ok THEN RAISE EXCEPTION 'L12: guide of group A approved a request from group B'; END IF;
 IF (SELECT status FROM public.gm_r73_book_requests WHERE id=qb)<>'PENDING' THEN RAISE EXCEPTION 'L12: group B request changed'; END IF;
 PERFORM public.gm_r73_decide(GU,c,qa,true);
 IF (SELECT status FROM public.gm_r73_book_requests WHERE id=qa)='PENDING' THEN RAISE EXCEPTION 'guide A could not decide its own group'; END IF;
 -- the owner still sees and decides everything
 IF jsonb_array_length(public.gm_r73_get(O,c)->'pending')<>1 THEN RAISE EXCEPTION 'owner pending list'; END IF;
 PERFORM public.gm_r73_decide(O,c,qb,false);
 IF (SELECT status FROM public.gm_r73_book_requests WHERE id=qb)='PENDING' THEN RAISE EXCEPTION 'owner could not decide'; END IF;
 IF has_function_privilege('anon','public.gm_r95_can_review(uuid,uuid,uuid)','EXECUTE') OR has_function_privilege('authenticated','public.gm_r95_can_review(uuid,uuid,uuid)','EXECUTE') THEN
  RAISE EXCEPTION 'helper open to browser roles'; END IF;
 RAISE NOTICE 'R95 PASS';
END $t$;
ROLLBACK;

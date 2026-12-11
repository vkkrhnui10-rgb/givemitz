-- W1 round 2, R55: gm_approve_batch gives the same per-item results and the same ledger as before (DISPOSABLE DB).
-- Per campaign: 20 pending reports in reverse id order, plus one duplicate-campaign foreign id, one rejected and one
-- unknown id, approved by the owner; then by the group guide (rows outside the guide's group are REJECTED).
\set ON_ERROR_STOP on
CREATE TEMP TABLE out(k text, v text);
DO $a$ DECLARE c record; ids uuid[]; res jsonb; foreign_id uuid; rej uuid; g uuid;
BEGIN
 FOR c IN SELECT ca.id,o.owner_id,right(o.owner_id::text,2) n FROM public.campaigns ca JOIN public.organizations o ON o.id=ca.organization_id ORDER BY o.owner_id LOOP
  SELECT s.id INTO foreign_id FROM public.submissions s WHERE s.campaign_id<>c.id AND s.status='PENDING' ORDER BY s.id LIMIT 1;
  SELECT s.id INTO rej FROM public.submissions s WHERE s.campaign_id=c.id AND s.status='REJECTED' ORDER BY s.id LIMIT 1;
  SELECT array_agg(id ORDER BY id DESC) INTO ids FROM (SELECT s.id FROM public.submissions s WHERE s.campaign_id=c.id AND s.status='PENDING' ORDER BY s.id LIMIT 17) x;
  ids:=ids||foreign_id||rej||'00000000-0000-4000-8000-000000000000'::uuid;
  res:=public.gm_approve_batch(c.owner_id,ids);
  INSERT INTO out VALUES ('c'||c.n||' approve_batch.owner',res::text);
  FOR g IN SELECT user_id FROM public.gm_campaign_staff WHERE campaign_id=c.id LOOP
   SELECT array_agg(id ORDER BY id) INTO ids FROM (SELECT s.id FROM public.submissions s WHERE s.campaign_id=c.id AND s.status='PENDING' ORDER BY s.id LIMIT 20) x;
   INSERT INTO out VALUES ('c'||c.n||' approve_batch.guide',public.gm_approve_batch(g,ids)::text);
  END LOOP;
 END LOOP;
 INSERT INTO out SELECT 'state.submissions',string_agg(id||':'||status||':'||coalesce(decided_by::text,''),',' ORDER BY id) FROM public.submissions;
 INSERT INTO out SELECT 'state.score_ledger',string_agg(submission_id||':'||amount||':'||coalesce(group_id::text,''),',' ORDER BY submission_id) FROM public.score_ledger;
 INSERT INTO out SELECT 'state.impact_ledger',string_agg(submission_id||':'||amount||':'||unit,',' ORDER BY submission_id) FROM public.impact_ledger;
 INSERT INTO out SELECT 'state.reward_ledger',string_agg(submission_id||':'||amount,',' ORDER BY submission_id) FROM public.reward_ledger;
END $a$;
SELECT k||'|'||md5(v)||'|'||CASE WHEN k LIKE 'state%' THEN 'rows='||(length(v)-length(replace(v,',',''))+1) ELSE (SELECT string_agg(st||'='||n,' ' ORDER BY st) FROM (SELECT e->>'status' st,count(*) n FROM jsonb_array_elements(v::jsonb) e GROUP BY 1) z) END FROM out ORDER BY k;

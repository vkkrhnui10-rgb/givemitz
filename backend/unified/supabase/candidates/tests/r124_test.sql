-- R124: the 31st draft is refused, a published campaign frees a place, another owner is not affected, and the designs have a ceiling.
\set ON_ERROR_STOP 1
BEGIN;
INSERT INTO auth.users(id,email,email_confirmed_at) VALUES ('00000000-0000-0000-0000-00000000a241','owner124@test',now()),('00000000-0000-0000-0000-00000000a242','other124@test',now());
DO $t$
DECLARE O uuid:='00000000-0000-0000-0000-00000000a241'; P uuid:='00000000-0000-0000-0000-00000000a242'; c uuid; c2 uuid; ok boolean; big text; k int;
 d jsonb:='{"name":"R124 QA","org_kind":"youth","competition":"none","duration_hours":72,"start_mode":"now","tasks":[{"kind":"custom","title":"Ten","points":10,"repeat":"unlimited"}]}';
BEGIN
 FOR k IN 1..30 LOOP c:=public.gm_create_campaign_s39(O,d); END LOOP;
 ok:=false; BEGIN PERFORM public.gm_create_campaign_s39(O,d); EXCEPTION WHEN check_violation THEN ok:=SQLERRM='Draft limit reached'; END;
 IF NOT ok THEN RAISE EXCEPTION 'draft 31 was not refused'; END IF;
 PERFORM public.gm_create_campaign_s39(P,d);
 SET LOCAL session_replication_role=replica; UPDATE public.campaigns SET status='ENDED' WHERE id=c; SET LOCAL session_replication_role=origin;
 c2:=public.gm_create_campaign_s39(O,d);
 -- designs: random text does not compress, so its size on disk is its length
 SELECT string_agg(encode(sha256(convert_to(g::text||random()::text,'UTF8')),'hex'),'') INTO big FROM generate_series(1,31250) g; -- 2 MB
 ok:=false;
 FOR k IN 1..32 LOOP
  BEGIN INSERT INTO public.gm_studio_documents(id,campaign_id,author_id,name,document) VALUES(gen_random_uuid(),c2,O,'QA'||k,jsonb_build_object('x',big));
  EXCEPTION WHEN check_violation THEN IF SQLERRM<>'Studio storage limit reached' OR k<29 THEN RAISE EXCEPTION 'refused at % with %',k,SQLERRM; END IF; ok:=true; EXIT; END;
 END LOOP;
 IF NOT ok THEN RAISE EXCEPTION 'storage limit did not hold'; END IF;
 -- a full account can still make a design smaller
 UPDATE public.gm_studio_documents SET document='{"x":"small"}'::jsonb WHERE campaign_id=c2 AND name='QA1';
 RAISE NOTICE 'R124 PASS';
END $t$;
ROLLBACK;
\echo PASS

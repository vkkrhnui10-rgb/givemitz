-- R58 EXPLAIN fixture (DISPOSABLE local PG16 only, never staging): campaigns :from..:to, 120 participants each in 6 groups,
-- 4 tasks, ~4 reports per participant spread over 5 local days and all hours, ~70% approved, some rejected.
-- Same approach as tools/w5_load/seed_all.sql (W5/W1 load fixtures).
INSERT INTO auth.users(id,email,email_confirmed_at) SELECT ('d5800000-0000-4000-8000-'||lpad(i::text,12,'0'))::uuid,'r58load'||i||'@example.invalid',now() FROM generate_series(:from,:to) i ON CONFLICT DO NOTHING;
CREATE OR REPLACE FUNCTION pg_temp.seed(i int) RETURNS void LANGUAGE plpgsql AS $$ DECLARE o uuid; c uuid; r uuid; ms uuid[]; g uuid[]; p uuid; k int; j int; s uuid[]; tok text;
BEGIN
  o:=('d5800000-0000-4000-8000-'||lpad(i::text,12,'0'))::uuid;
  c:=public.gm_create_campaign_s39(o,('{"name":"עומס R58 '||i||'","org_kind":"youth","competition":"group","duration_hours":72,"start_mode":"now","groups":[{"name":"א","color":"spark"},{"name":"ב","color":"sky"},{"name":"ג","color":"sun"},{"name":"ד","color":"coral"},{"name":"ה","color":"spark"},{"name":"ו","color":"sky"}],"tasks":[{"kind":"custom","title":"א","points":3,"repeat":"unlimited"},{"kind":"custom","title":"ב","points":5,"repeat":"unlimited"},{"kind":"custom","title":"ג","points":2,"repeat":"unlimited"},{"kind":"custom","title":"ד","points":8,"repeat":"unlimited"}]}')::jsonb);
  r:=(public.gm_activate_free(o,c)->>'run_id')::uuid;
  UPDATE public.campaign_runs SET participant_limit=1000,starts_at=now()-interval '5 days',ends_at=now()+interval '2 days' WHERE id=r;
  SELECT array_agg(id ORDER BY title) INTO ms FROM public.missions WHERE campaign_id=c;
  SELECT array_agg(id ORDER BY name) INTO g FROM public.campaign_groups WHERE campaign_id=c;
  FOR k IN 1..120 LOOP
   tok:=md5(i||':r58:'||k)||md5(k||':r58:'||i);
   p:=(public.gm_enroll_idempotent(c,r,'משתתף '||k,g[1+(k%6)],md5('rq58'||i||':'||k)||md5('rq58b'||i||':'||k),tok,md5('rc58'||i||':'||k)||md5('rc58b'||i||':'||k))->>'profile_id')::uuid;
   FOR j IN 1..(1+(k%7)) LOOP PERFORM public.gm_submit(c,r,ms[1+((k+j)%4)],p,tok,gen_random_uuid(),1,'{"quantity":1}'); END LOOP;
  END LOOP;
  SELECT array_agg(id ORDER BY id) INTO s FROM public.submissions WHERE campaign_id=c AND status='PENDING';
  FOR k IN 0..(floor(array_length(s,1)*0.7)::int-1)/20 LOOP PERFORM public.gm_approve_batch(o,s[k*20+1:least(k*20+20,floor(array_length(s,1)*0.7)::int)]); END LOOP;
  FOR k IN floor(array_length(s,1)*0.7)::int+1..floor(array_length(s,1)*0.75)::int LOOP PERFORM public.gm_reject_submission(o,s[k],'R58 load reject'); END LOOP;
  -- spread report times over the last 5 local days and every hour
  UPDATE public.submissions SET created_at=now()-((abs(hashtext(id::text))%(5*24*60))*interval '1 minute') WHERE campaign_id=c;
END $$;
SELECT format($q$SELECT pg_temp.seed(%s)$q$, i) FROM generate_series(:from,:to) i \gexec

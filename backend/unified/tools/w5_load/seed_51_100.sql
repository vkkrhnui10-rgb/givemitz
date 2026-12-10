INSERT INTO auth.users(id,email,email_confirmed_at) SELECT ('d0000000-0000-4000-8000-'||lpad(i::text,12,'0'))::uuid,'load'||i||'@example.invalid',now() FROM generate_series(51,100) i ON CONFLICT DO NOTHING;
CREATE OR REPLACE FUNCTION pg_temp.seed(i int) RETURNS void LANGUAGE plpgsql AS $$ DECLARE o uuid; c uuid; r uuid; m uuid; g uuid[]; p uuid; k int; j int; s uuid[]; tok text;
BEGIN
  o:=('d0000000-0000-4000-8000-'||lpad(i::text,12,'0'))::uuid;
  c:=public.gm_create_campaign_s39(o,('{"name":"עומס '||i||'","org_kind":"youth","competition":"group","duration_hours":72,"start_mode":"now","groups":[{"name":"א","color":"spark"},{"name":"ב","color":"sky"},{"name":"ג","color":"sun"},{"name":"ד","color":"coral"},{"name":"ה","color":"spark"},{"name":"ו","color":"sky"}],"tasks":[{"kind":"custom","title":"פרק תהילים","points":1,"repeat":"unlimited"}]}')::jsonb);
  r:=(public.gm_activate_free(o,c)->>'run_id')::uuid;
  UPDATE public.campaign_runs SET participant_limit=1000 WHERE id=r;
  SELECT id INTO m FROM public.missions WHERE campaign_id=c LIMIT 1;
  SELECT array_agg(id ORDER BY created_at) INTO g FROM public.campaign_groups WHERE campaign_id=c;
  FOR k IN 1..120 LOOP
   tok:=md5(i||':'||k)||md5(k||':'||i);
   p:=(public.gm_enroll_idempotent(c,r,'משתתף '||k,g[1+(k%6)],md5('rq'||i||':'||k)||md5('rq2'||i||':'||k),tok,md5('rc'||i||':'||k)||md5('rc2'||i||':'||k))->>'profile_id')::uuid;
   FOR j IN 1..4 LOOP PERFORM public.gm_submit(c,r,m,p,tok,gen_random_uuid(),1,'{"quantity":1}'); END LOOP;
  END LOOP;
  SELECT array_agg(id) INTO s FROM public.submissions WHERE campaign_id=c AND status='PENDING';
  FOR k IN 0..(coalesce(array_length(s,1),0)-1)/20 LOOP PERFORM public.gm_approve_batch(o,s[k*20+1:k*20+20]); END LOOP;
END $$;
\timing on
SELECT format($q$SELECT pg_temp.seed(%s)$q$, i) FROM generate_series(51,100) i \gexec

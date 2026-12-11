-- Review P2-R1-07 perf fixture (DISPOSABLE local cluster only): 1 campaign, 2 groups, 2,000 participants x 10 approved reports
-- (20,000 score_ledger rows) + 300 pending reports (one each on 300 participants) for the measured approvals. Committed on purpose,
-- in chunks of 100 participants (the measurement needs real COMMITs); run it only on a throwaway database copied from gm_tpl.
ALTER TABLE public.campaign_runs DROP CONSTRAINT gm_free_entitlement_bounds;
INSERT INTO auth.users(id,email,email_confirmed_at) VALUES ('c5600000-0000-4000-8000-0000000000c1','perf@example.invalid',now());
CREATE TABLE public.perf_q(id uuid PRIMARY KEY, n serial);
CREATE TABLE public.perf_meta(c uuid, r uuid, m uuid, g uuid[]);
DO $s$ DECLARE o uuid:='c5600000-0000-4000-8000-0000000000c1'; c uuid; r uuid; m uuid; g uuid[]; BEGIN
 c:=public.gm_create_campaign_s39(o,'{"name":"perf","org_kind":"youth","competition":"group","duration_hours":72,"start_mode":"now","groups":[{"name":"A","color":"sky"},{"name":"B","color":"sun"}],"tasks":[{"kind":"custom","title":"T","points":10,"repeat":"unlimited"}]}');
 SELECT id INTO m FROM public.missions WHERE campaign_id=c; UPDATE public.missions SET verify_mode='MANUAL' WHERE id=m;
 SELECT array_agg(id ORDER BY name) INTO g FROM public.campaign_groups WHERE campaign_id=c;
 r:=(public.gm_activate_free(o,c)->>'run_id')::uuid;
 UPDATE public.campaign_runs SET participant_limit=5000 WHERE id=r;
 INSERT INTO public.perf_meta VALUES(c,r,m,g);
END $s$;
DO $s$ DECLARE o uuid:='c5600000-0000-4000-8000-0000000000c1'; x public.perf_meta%ROWTYPE; p uuid; k int; i int; s uuid; t text; BEGIN
 SELECT * INTO x FROM public.perf_meta;
 FOR k IN 1..100 LOOP
  t:=lpad(to_hex(k),64,'0');
  p:=public.gm_enroll_with_recovery(x.c,x.r,'P'||k,x.g[1+(k%2)],t,lpad(to_hex(k+100000),64,'0'));
  FOR i IN 1..10 LOOP s:=public.gm_submit(x.c,x.r,x.m,p,t,gen_random_uuid(),1,'{"quantity":1}'); PERFORM public.gm_approve(o,s); END LOOP;
  IF k<=300 THEN INSERT INTO public.perf_q(id) VALUES(public.gm_submit(x.c,x.r,x.m,p,t,gen_random_uuid(),1,'{"quantity":1}')); END IF;
 END LOOP;
END $s$;
DO $s$ DECLARE o uuid:='c5600000-0000-4000-8000-0000000000c1'; x public.perf_meta%ROWTYPE; p uuid; k int; i int; s uuid; t text; BEGIN
 SELECT * INTO x FROM public.perf_meta;
 FOR k IN 101..200 LOOP
  t:=lpad(to_hex(k),64,'0');
  p:=public.gm_enroll_with_recovery(x.c,x.r,'P'||k,x.g[1+(k%2)],t,lpad(to_hex(k+100000),64,'0'));
  FOR i IN 1..10 LOOP s:=public.gm_submit(x.c,x.r,x.m,p,t,gen_random_uuid(),1,'{"quantity":1}'); PERFORM public.gm_approve(o,s); END LOOP;
  IF k<=300 THEN INSERT INTO public.perf_q(id) VALUES(public.gm_submit(x.c,x.r,x.m,p,t,gen_random_uuid(),1,'{"quantity":1}')); END IF;
 END LOOP;
END $s$;
DO $s$ DECLARE o uuid:='c5600000-0000-4000-8000-0000000000c1'; x public.perf_meta%ROWTYPE; p uuid; k int; i int; s uuid; t text; BEGIN
 SELECT * INTO x FROM public.perf_meta;
 FOR k IN 201..300 LOOP
  t:=lpad(to_hex(k),64,'0');
  p:=public.gm_enroll_with_recovery(x.c,x.r,'P'||k,x.g[1+(k%2)],t,lpad(to_hex(k+100000),64,'0'));
  FOR i IN 1..10 LOOP s:=public.gm_submit(x.c,x.r,x.m,p,t,gen_random_uuid(),1,'{"quantity":1}'); PERFORM public.gm_approve(o,s); END LOOP;
  IF k<=300 THEN INSERT INTO public.perf_q(id) VALUES(public.gm_submit(x.c,x.r,x.m,p,t,gen_random_uuid(),1,'{"quantity":1}')); END IF;
 END LOOP;
END $s$;
DO $s$ DECLARE o uuid:='c5600000-0000-4000-8000-0000000000c1'; x public.perf_meta%ROWTYPE; p uuid; k int; i int; s uuid; t text; BEGIN
 SELECT * INTO x FROM public.perf_meta;
 FOR k IN 301..400 LOOP
  t:=lpad(to_hex(k),64,'0');
  p:=public.gm_enroll_with_recovery(x.c,x.r,'P'||k,x.g[1+(k%2)],t,lpad(to_hex(k+100000),64,'0'));
  FOR i IN 1..10 LOOP s:=public.gm_submit(x.c,x.r,x.m,p,t,gen_random_uuid(),1,'{"quantity":1}'); PERFORM public.gm_approve(o,s); END LOOP;
  IF k<=300 THEN INSERT INTO public.perf_q(id) VALUES(public.gm_submit(x.c,x.r,x.m,p,t,gen_random_uuid(),1,'{"quantity":1}')); END IF;
 END LOOP;
END $s$;
DO $s$ DECLARE o uuid:='c5600000-0000-4000-8000-0000000000c1'; x public.perf_meta%ROWTYPE; p uuid; k int; i int; s uuid; t text; BEGIN
 SELECT * INTO x FROM public.perf_meta;
 FOR k IN 401..500 LOOP
  t:=lpad(to_hex(k),64,'0');
  p:=public.gm_enroll_with_recovery(x.c,x.r,'P'||k,x.g[1+(k%2)],t,lpad(to_hex(k+100000),64,'0'));
  FOR i IN 1..10 LOOP s:=public.gm_submit(x.c,x.r,x.m,p,t,gen_random_uuid(),1,'{"quantity":1}'); PERFORM public.gm_approve(o,s); END LOOP;
  IF k<=300 THEN INSERT INTO public.perf_q(id) VALUES(public.gm_submit(x.c,x.r,x.m,p,t,gen_random_uuid(),1,'{"quantity":1}')); END IF;
 END LOOP;
END $s$;
DO $s$ DECLARE o uuid:='c5600000-0000-4000-8000-0000000000c1'; x public.perf_meta%ROWTYPE; p uuid; k int; i int; s uuid; t text; BEGIN
 SELECT * INTO x FROM public.perf_meta;
 FOR k IN 501..600 LOOP
  t:=lpad(to_hex(k),64,'0');
  p:=public.gm_enroll_with_recovery(x.c,x.r,'P'||k,x.g[1+(k%2)],t,lpad(to_hex(k+100000),64,'0'));
  FOR i IN 1..10 LOOP s:=public.gm_submit(x.c,x.r,x.m,p,t,gen_random_uuid(),1,'{"quantity":1}'); PERFORM public.gm_approve(o,s); END LOOP;
  IF k<=300 THEN INSERT INTO public.perf_q(id) VALUES(public.gm_submit(x.c,x.r,x.m,p,t,gen_random_uuid(),1,'{"quantity":1}')); END IF;
 END LOOP;
END $s$;
DO $s$ DECLARE o uuid:='c5600000-0000-4000-8000-0000000000c1'; x public.perf_meta%ROWTYPE; p uuid; k int; i int; s uuid; t text; BEGIN
 SELECT * INTO x FROM public.perf_meta;
 FOR k IN 601..700 LOOP
  t:=lpad(to_hex(k),64,'0');
  p:=public.gm_enroll_with_recovery(x.c,x.r,'P'||k,x.g[1+(k%2)],t,lpad(to_hex(k+100000),64,'0'));
  FOR i IN 1..10 LOOP s:=public.gm_submit(x.c,x.r,x.m,p,t,gen_random_uuid(),1,'{"quantity":1}'); PERFORM public.gm_approve(o,s); END LOOP;
  IF k<=300 THEN INSERT INTO public.perf_q(id) VALUES(public.gm_submit(x.c,x.r,x.m,p,t,gen_random_uuid(),1,'{"quantity":1}')); END IF;
 END LOOP;
END $s$;
DO $s$ DECLARE o uuid:='c5600000-0000-4000-8000-0000000000c1'; x public.perf_meta%ROWTYPE; p uuid; k int; i int; s uuid; t text; BEGIN
 SELECT * INTO x FROM public.perf_meta;
 FOR k IN 701..800 LOOP
  t:=lpad(to_hex(k),64,'0');
  p:=public.gm_enroll_with_recovery(x.c,x.r,'P'||k,x.g[1+(k%2)],t,lpad(to_hex(k+100000),64,'0'));
  FOR i IN 1..10 LOOP s:=public.gm_submit(x.c,x.r,x.m,p,t,gen_random_uuid(),1,'{"quantity":1}'); PERFORM public.gm_approve(o,s); END LOOP;
  IF k<=300 THEN INSERT INTO public.perf_q(id) VALUES(public.gm_submit(x.c,x.r,x.m,p,t,gen_random_uuid(),1,'{"quantity":1}')); END IF;
 END LOOP;
END $s$;
DO $s$ DECLARE o uuid:='c5600000-0000-4000-8000-0000000000c1'; x public.perf_meta%ROWTYPE; p uuid; k int; i int; s uuid; t text; BEGIN
 SELECT * INTO x FROM public.perf_meta;
 FOR k IN 801..900 LOOP
  t:=lpad(to_hex(k),64,'0');
  p:=public.gm_enroll_with_recovery(x.c,x.r,'P'||k,x.g[1+(k%2)],t,lpad(to_hex(k+100000),64,'0'));
  FOR i IN 1..10 LOOP s:=public.gm_submit(x.c,x.r,x.m,p,t,gen_random_uuid(),1,'{"quantity":1}'); PERFORM public.gm_approve(o,s); END LOOP;
  IF k<=300 THEN INSERT INTO public.perf_q(id) VALUES(public.gm_submit(x.c,x.r,x.m,p,t,gen_random_uuid(),1,'{"quantity":1}')); END IF;
 END LOOP;
END $s$;
DO $s$ DECLARE o uuid:='c5600000-0000-4000-8000-0000000000c1'; x public.perf_meta%ROWTYPE; p uuid; k int; i int; s uuid; t text; BEGIN
 SELECT * INTO x FROM public.perf_meta;
 FOR k IN 901..1000 LOOP
  t:=lpad(to_hex(k),64,'0');
  p:=public.gm_enroll_with_recovery(x.c,x.r,'P'||k,x.g[1+(k%2)],t,lpad(to_hex(k+100000),64,'0'));
  FOR i IN 1..10 LOOP s:=public.gm_submit(x.c,x.r,x.m,p,t,gen_random_uuid(),1,'{"quantity":1}'); PERFORM public.gm_approve(o,s); END LOOP;
  IF k<=300 THEN INSERT INTO public.perf_q(id) VALUES(public.gm_submit(x.c,x.r,x.m,p,t,gen_random_uuid(),1,'{"quantity":1}')); END IF;
 END LOOP;
END $s$;
DO $s$ DECLARE o uuid:='c5600000-0000-4000-8000-0000000000c1'; x public.perf_meta%ROWTYPE; p uuid; k int; i int; s uuid; t text; BEGIN
 SELECT * INTO x FROM public.perf_meta;
 FOR k IN 1001..1100 LOOP
  t:=lpad(to_hex(k),64,'0');
  p:=public.gm_enroll_with_recovery(x.c,x.r,'P'||k,x.g[1+(k%2)],t,lpad(to_hex(k+100000),64,'0'));
  FOR i IN 1..10 LOOP s:=public.gm_submit(x.c,x.r,x.m,p,t,gen_random_uuid(),1,'{"quantity":1}'); PERFORM public.gm_approve(o,s); END LOOP;
  IF k<=300 THEN INSERT INTO public.perf_q(id) VALUES(public.gm_submit(x.c,x.r,x.m,p,t,gen_random_uuid(),1,'{"quantity":1}')); END IF;
 END LOOP;
END $s$;
DO $s$ DECLARE o uuid:='c5600000-0000-4000-8000-0000000000c1'; x public.perf_meta%ROWTYPE; p uuid; k int; i int; s uuid; t text; BEGIN
 SELECT * INTO x FROM public.perf_meta;
 FOR k IN 1101..1200 LOOP
  t:=lpad(to_hex(k),64,'0');
  p:=public.gm_enroll_with_recovery(x.c,x.r,'P'||k,x.g[1+(k%2)],t,lpad(to_hex(k+100000),64,'0'));
  FOR i IN 1..10 LOOP s:=public.gm_submit(x.c,x.r,x.m,p,t,gen_random_uuid(),1,'{"quantity":1}'); PERFORM public.gm_approve(o,s); END LOOP;
  IF k<=300 THEN INSERT INTO public.perf_q(id) VALUES(public.gm_submit(x.c,x.r,x.m,p,t,gen_random_uuid(),1,'{"quantity":1}')); END IF;
 END LOOP;
END $s$;
DO $s$ DECLARE o uuid:='c5600000-0000-4000-8000-0000000000c1'; x public.perf_meta%ROWTYPE; p uuid; k int; i int; s uuid; t text; BEGIN
 SELECT * INTO x FROM public.perf_meta;
 FOR k IN 1201..1300 LOOP
  t:=lpad(to_hex(k),64,'0');
  p:=public.gm_enroll_with_recovery(x.c,x.r,'P'||k,x.g[1+(k%2)],t,lpad(to_hex(k+100000),64,'0'));
  FOR i IN 1..10 LOOP s:=public.gm_submit(x.c,x.r,x.m,p,t,gen_random_uuid(),1,'{"quantity":1}'); PERFORM public.gm_approve(o,s); END LOOP;
  IF k<=300 THEN INSERT INTO public.perf_q(id) VALUES(public.gm_submit(x.c,x.r,x.m,p,t,gen_random_uuid(),1,'{"quantity":1}')); END IF;
 END LOOP;
END $s$;
DO $s$ DECLARE o uuid:='c5600000-0000-4000-8000-0000000000c1'; x public.perf_meta%ROWTYPE; p uuid; k int; i int; s uuid; t text; BEGIN
 SELECT * INTO x FROM public.perf_meta;
 FOR k IN 1301..1400 LOOP
  t:=lpad(to_hex(k),64,'0');
  p:=public.gm_enroll_with_recovery(x.c,x.r,'P'||k,x.g[1+(k%2)],t,lpad(to_hex(k+100000),64,'0'));
  FOR i IN 1..10 LOOP s:=public.gm_submit(x.c,x.r,x.m,p,t,gen_random_uuid(),1,'{"quantity":1}'); PERFORM public.gm_approve(o,s); END LOOP;
  IF k<=300 THEN INSERT INTO public.perf_q(id) VALUES(public.gm_submit(x.c,x.r,x.m,p,t,gen_random_uuid(),1,'{"quantity":1}')); END IF;
 END LOOP;
END $s$;
DO $s$ DECLARE o uuid:='c5600000-0000-4000-8000-0000000000c1'; x public.perf_meta%ROWTYPE; p uuid; k int; i int; s uuid; t text; BEGIN
 SELECT * INTO x FROM public.perf_meta;
 FOR k IN 1401..1500 LOOP
  t:=lpad(to_hex(k),64,'0');
  p:=public.gm_enroll_with_recovery(x.c,x.r,'P'||k,x.g[1+(k%2)],t,lpad(to_hex(k+100000),64,'0'));
  FOR i IN 1..10 LOOP s:=public.gm_submit(x.c,x.r,x.m,p,t,gen_random_uuid(),1,'{"quantity":1}'); PERFORM public.gm_approve(o,s); END LOOP;
  IF k<=300 THEN INSERT INTO public.perf_q(id) VALUES(public.gm_submit(x.c,x.r,x.m,p,t,gen_random_uuid(),1,'{"quantity":1}')); END IF;
 END LOOP;
END $s$;
DO $s$ DECLARE o uuid:='c5600000-0000-4000-8000-0000000000c1'; x public.perf_meta%ROWTYPE; p uuid; k int; i int; s uuid; t text; BEGIN
 SELECT * INTO x FROM public.perf_meta;
 FOR k IN 1501..1600 LOOP
  t:=lpad(to_hex(k),64,'0');
  p:=public.gm_enroll_with_recovery(x.c,x.r,'P'||k,x.g[1+(k%2)],t,lpad(to_hex(k+100000),64,'0'));
  FOR i IN 1..10 LOOP s:=public.gm_submit(x.c,x.r,x.m,p,t,gen_random_uuid(),1,'{"quantity":1}'); PERFORM public.gm_approve(o,s); END LOOP;
  IF k<=300 THEN INSERT INTO public.perf_q(id) VALUES(public.gm_submit(x.c,x.r,x.m,p,t,gen_random_uuid(),1,'{"quantity":1}')); END IF;
 END LOOP;
END $s$;
DO $s$ DECLARE o uuid:='c5600000-0000-4000-8000-0000000000c1'; x public.perf_meta%ROWTYPE; p uuid; k int; i int; s uuid; t text; BEGIN
 SELECT * INTO x FROM public.perf_meta;
 FOR k IN 1601..1700 LOOP
  t:=lpad(to_hex(k),64,'0');
  p:=public.gm_enroll_with_recovery(x.c,x.r,'P'||k,x.g[1+(k%2)],t,lpad(to_hex(k+100000),64,'0'));
  FOR i IN 1..10 LOOP s:=public.gm_submit(x.c,x.r,x.m,p,t,gen_random_uuid(),1,'{"quantity":1}'); PERFORM public.gm_approve(o,s); END LOOP;
  IF k<=300 THEN INSERT INTO public.perf_q(id) VALUES(public.gm_submit(x.c,x.r,x.m,p,t,gen_random_uuid(),1,'{"quantity":1}')); END IF;
 END LOOP;
END $s$;
DO $s$ DECLARE o uuid:='c5600000-0000-4000-8000-0000000000c1'; x public.perf_meta%ROWTYPE; p uuid; k int; i int; s uuid; t text; BEGIN
 SELECT * INTO x FROM public.perf_meta;
 FOR k IN 1701..1800 LOOP
  t:=lpad(to_hex(k),64,'0');
  p:=public.gm_enroll_with_recovery(x.c,x.r,'P'||k,x.g[1+(k%2)],t,lpad(to_hex(k+100000),64,'0'));
  FOR i IN 1..10 LOOP s:=public.gm_submit(x.c,x.r,x.m,p,t,gen_random_uuid(),1,'{"quantity":1}'); PERFORM public.gm_approve(o,s); END LOOP;
  IF k<=300 THEN INSERT INTO public.perf_q(id) VALUES(public.gm_submit(x.c,x.r,x.m,p,t,gen_random_uuid(),1,'{"quantity":1}')); END IF;
 END LOOP;
END $s$;
DO $s$ DECLARE o uuid:='c5600000-0000-4000-8000-0000000000c1'; x public.perf_meta%ROWTYPE; p uuid; k int; i int; s uuid; t text; BEGIN
 SELECT * INTO x FROM public.perf_meta;
 FOR k IN 1801..1900 LOOP
  t:=lpad(to_hex(k),64,'0');
  p:=public.gm_enroll_with_recovery(x.c,x.r,'P'||k,x.g[1+(k%2)],t,lpad(to_hex(k+100000),64,'0'));
  FOR i IN 1..10 LOOP s:=public.gm_submit(x.c,x.r,x.m,p,t,gen_random_uuid(),1,'{"quantity":1}'); PERFORM public.gm_approve(o,s); END LOOP;
  IF k<=300 THEN INSERT INTO public.perf_q(id) VALUES(public.gm_submit(x.c,x.r,x.m,p,t,gen_random_uuid(),1,'{"quantity":1}')); END IF;
 END LOOP;
END $s$;
DO $s$ DECLARE o uuid:='c5600000-0000-4000-8000-0000000000c1'; x public.perf_meta%ROWTYPE; p uuid; k int; i int; s uuid; t text; BEGIN
 SELECT * INTO x FROM public.perf_meta;
 FOR k IN 1901..2000 LOOP
  t:=lpad(to_hex(k),64,'0');
  p:=public.gm_enroll_with_recovery(x.c,x.r,'P'||k,x.g[1+(k%2)],t,lpad(to_hex(k+100000),64,'0'));
  FOR i IN 1..10 LOOP s:=public.gm_submit(x.c,x.r,x.m,p,t,gen_random_uuid(),1,'{"quantity":1}'); PERFORM public.gm_approve(o,s); END LOOP;
  IF k<=300 THEN INSERT INTO public.perf_q(id) VALUES(public.gm_submit(x.c,x.r,x.m,p,t,gen_random_uuid(),1,'{"quantity":1}')); END IF;
 END LOOP;
END $s$;
SELECT count(*) AS ledger_rows FROM public.score_ledger;

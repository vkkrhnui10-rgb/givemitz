-- Disposable PG17 only; run after R33 candidate. Not executed in R33.
-- Rollback-only configuration tests. Full positive award E2E uses separate transactions
-- as submissions.created_at uses server transaction time.
BEGIN;
INSERT INTO auth.users(id,email,email_confirmed_at) VALUES ('c3300000-0000-4000-8000-000000000001','r33owner@example.invalid',now()),('c3300000-0000-4000-8000-000000000002','r33foreign@example.invalid',now());
SET LOCAL ROLE service_role;
DO $$ DECLARE o uuid:='c3300000-0000-4000-8000-000000000001'; f uuid:='c3300000-0000-4000-8000-000000000002'; c uuid; w jsonb; a jsonb; r uuid; t timestamptz:=clock_timestamp()+interval '1 hour';
BEGIN
 c:=public.gm_create_campaign_s39(o,'{"name":"R33 QA","org_kind":"community","competition":"none","duration_hours":72,"start_mode":"now","tasks":[{"kind":"custom","title":"QA task","points":10,"repeat":"unlimited"}]}');
 w:=jsonb_build_array(jsonb_build_object('starts_at',to_char(t AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),'ends_at',to_char((t+interval '1 hour') AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')));
 a:=public.gm_r33_bonus_config(o,c,'read',NULL,NULL);
 IF a->>'version'<>'0' OR a->'windows'<>'[]'::jsonb OR a->>'editable'<>'true' THEN RAISE EXCEPTION 'Unexpected default' USING errcode='55000'; END IF;
 BEGIN PERFORM public.gm_r33_bonus_config(f,c,'read',NULL,NULL); RAISE EXCEPTION 'Foreign read allowed' USING errcode='55000'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN PERFORM public.gm_r33_bonus_config(o,c,'save',0,w||w); RAISE EXCEPTION 'Overlap allowed' USING errcode='55000'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
 a:=public.gm_r33_bonus_config(o,c,'save',0,w);
 IF a->>'version'<>'1' OR a->'windows' IS DISTINCT FROM w THEN RAISE EXCEPTION 'Bad readback' USING errcode='55000'; END IF;
 BEGIN PERFORM public.gm_r33_bonus_config(o,c,'save',0,'[]'); RAISE EXCEPTION 'Stale overwrite allowed' USING errcode='55000'; EXCEPTION WHEN unique_violation THEN NULL; END;
 r:=(public.gm_activate_free(o,c)->>'run_id')::uuid;
 a:=public.gm_r33_bonus_config(o,c,'read',NULL,NULL);
 IF r IS NULL OR a->>'editable'<>'false' THEN RAISE EXCEPTION 'Not frozen' USING errcode='55000'; END IF;
 BEGIN PERFORM public.gm_r33_bonus_config(o,c,'save',1,'[]'); RAISE EXCEPTION 'Active overwrite allowed' USING errcode='55000'; EXCEPTION WHEN check_violation THEN NULL; END;
 IF has_function_privilege('anon','public.gm_r33_bonus_config(uuid,uuid,text,integer,jsonb)','EXECUTE') OR has_function_privilege('authenticated','public.gm_r33_bonus_config(uuid,uuid,text,integer,jsonb)','EXECUTE') THEN RAISE EXCEPTION 'Unexpected RPC grants' USING errcode='55000'; END IF;
END $$;
RESET ROLE;
ROLLBACK;

-- R119: flyer templates. Only a template editor writes; a campaign's people see the active ones; no logo inside.
\set ON_ERROR_STOP 1
BEGIN;
INSERT INTO auth.users(id,email,email_confirmed_at) VALUES ('00000000-0000-0000-0000-00000000a191','editor119@test',now()),('00000000-0000-0000-0000-00000000a192','owner119@test',now());
DO $t$
DECLARE E uuid:='00000000-0000-0000-0000-00000000a191'; O uuid:='00000000-0000-0000-0000-00000000a192'; T uuid:='11111111-1111-4111-8111-111111111119';
 ce uuid; co uuid; r jsonb; d jsonb; spec jsonb:='{"name":"R119 QA","org_kind":"youth","competition":"none","duration_hours":72,"start_mode":"now","tasks":[{"kind":"custom","title":"Ten","points":10,"repeat":"unlimited"}]}'; n integer;
BEGIN
 ce:=public.gm_create_campaign_s39(E,spec); co:=public.gm_create_campaign_s39(O,spec);
 INSERT INTO public.gm_template_editors(user_id) VALUES(E);
 SELECT jsonb_build_object('schema',2,'assets','[]'::jsonb,'scene',jsonb_build_array(jsonb_build_object('id','u-a','kind','shape','x',.5,'y',.5,'w',.5,'h',.5,'rotation',0,'opacity',1,'visible',true,'locked',false,'shape','rect','fill','#112233','stroke','#112233','strokeWidth',0,'radius',0,'gradient',null)),
  'base',jsonb_build_object('schema',1,'type','achievement','theme','youth','format','square','content','{"title":"a","headline":"b","footer":"","badge":""}'::jsonb,'palette','{"bg":"#112233","accent":"#ffffff"}'::jsonb,'fontId',null,'numberFontId',null,'background',null,'logo',null,
  'layers',(SELECT jsonb_agg(jsonb_build_object('id',i,'x',.5,'y',.5,'w',.5,'h',.1,'size',40,'color','#ffffff','align','center','weight',700,'visible',true)) FROM unnest(ARRAY['title','headline','value','unit','second','third','footer','badge','logo']) i))) INTO d;
 IF NOT public.gm_r4_pro_valid(d) THEN RAISE EXCEPTION 'the test document itself is invalid'; END IF;
 -- a campaign owner who is not an editor cannot write
 BEGIN PERFORM public.gm_r119_template(O,co,'save',T,0,'x','daily',true,d); RAISE EXCEPTION 'open write'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 r:=public.gm_r119_template(E,ce,'save',T,0,' ראשונה ','daily',false,d);
 IF r->>'name'<>'ראשונה' OR (r->>'version')::int<>1 THEN RAISE EXCEPTION 'save answer %',r; END IF;
 -- repeated request is the same save
 IF (public.gm_r119_template(E,ce,'save',T,0,'ראשונה','daily',false,d)->>'version')::int<>1 THEN RAISE EXCEPTION 'retry'; END IF;
 -- hidden: the editor sees it, another campaign does not
 IF jsonb_array_length(public.gm_r119_template(E,ce,'list',null,null,null,null,null,null)->'items')<>1 THEN RAISE EXCEPTION 'editor list'; END IF;
 r:=public.gm_r119_template(O,co,'list',null,null,null,null,null,null);
 IF (r->>'can_edit')::boolean OR jsonb_array_length(r->'items')<>0 THEN RAISE EXCEPTION 'a hidden template is listed'; END IF;
 BEGIN PERFORM public.gm_r119_template(O,co,'get',T,null,null,null,null,null); RAISE EXCEPTION 'hidden is readable'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 -- publish without sending the document again
 IF (public.gm_r119_template(E,ce,'save',T,1,'ראשונה','daily',true,null)->>'version')::int<>2 THEN RAISE EXCEPTION 'publish'; END IF;
 r:=public.gm_r119_template(O,co,'get',T,null,null,null,null,null);
 IF r->'document' IS DISTINCT FROM d THEN RAISE EXCEPTION 'the document changed'; END IF;
 IF public.gm_r119_template(O,co,'list',null,null,null,null,null,null)::text LIKE '%author%' THEN RAISE EXCEPTION 'author leaked'; END IF;
 -- stale edit, a logo inside, a bad document, a foreign campaign
 BEGIN PERFORM public.gm_r119_template(E,ce,'save',T,1,'אחרת','daily',true,d); RAISE EXCEPTION 'stale edit'; EXCEPTION WHEN check_violation THEN NULL; END;
 BEGIN PERFORM public.gm_r119_template(E,ce,'save',T,2,'x','daily',true,jsonb_set(d,'{base,logo}','"data:image/png;base64,iVBORw0KGgo="')); RAISE EXCEPTION 'a logo was kept'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
 BEGIN PERFORM public.gm_r119_template(E,ce,'save',T,2,'x','daily',true,'{"schema":2}'); RAISE EXCEPTION 'bad document'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
 BEGIN PERFORM public.gm_r119_template(E,ce,'save',T,2,'x','other',true,d); RAISE EXCEPTION 'bad category'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
 BEGIN PERFORM public.gm_r119_template(O,ce,'list',null,null,null,null,null,null); RAISE EXCEPTION 'foreign campaign'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 -- the limit
 INSERT INTO public.gm_flyer_templates(id,name,moment,document) SELECT gen_random_uuid(),'x','daily',d FROM generate_series(1,59);
 BEGIN PERFORM public.gm_r119_template(E,ce,'save',gen_random_uuid(),0,'x','daily',true,d); RAISE EXCEPTION 'no limit'; EXCEPTION WHEN check_violation THEN NULL; END;
 -- a removed permission closes writing at once
 UPDATE public.gm_template_editors SET active=false WHERE user_id=E;
 BEGIN PERFORM public.gm_r119_template(E,ce,'delete',T,2,null,null,null,null); RAISE EXCEPTION 'still an editor'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 UPDATE public.gm_template_editors SET active=true WHERE user_id=E;
 IF public.gm_r119_template(E,ce,'delete',T,2,null,null,null,null)->>'deleted'<>'true' THEN RAISE EXCEPTION 'delete'; END IF;
 SELECT count(*) INTO n FROM public.gm_operator_audit WHERE actor_id=E AND action LIKE 'template.%';
 IF n<>3 THEN RAISE EXCEPTION 'audit rows %',n; END IF;
 IF has_function_privilege('authenticated','public.gm_r119_template(uuid,uuid,text,uuid,integer,text,text,boolean,jsonb)','execute') OR has_table_privilege('authenticated','public.gm_flyer_templates','select') OR has_table_privilege('anon','public.gm_template_editors','select') THEN RAISE EXCEPTION 'open to clients'; END IF;
 RAISE NOTICE 'R119 PASS';
END $t$;
ROLLBACK;
\echo PASS

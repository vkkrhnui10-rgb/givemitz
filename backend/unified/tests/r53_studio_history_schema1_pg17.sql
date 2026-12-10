-- R53 (studio history for schema-1 documents). DISPOSABLE PG ONLY, after all base migrations and candidates through R53. Rolled back.
-- Proves: schema-1 versions are archived and served (list + get), 5 kept per document, author + group scope unchanged,
-- stranger / other guide / owner-of-another-doc refused, deleting a document drops its history, schema-2 path untouched (r28_history_pg17).
\set ON_ERROR_STOP on
BEGIN;
INSERT INTO auth.users(id,email,email_confirmed_at) VALUES ('c5300000-0000-4000-8000-000000000001','r53owner@example.invalid',now()),
 ('c5300000-0000-4000-8000-000000000002','r53guidea@example.invalid',now()),('c5300000-0000-4000-8000-000000000003','r53guideb@example.invalid',now()),
 ('c5300000-0000-4000-8000-000000000004','r53stranger@example.invalid',now());
SET LOCAL ROLE service_role;
DO $qa$ DECLARE o uuid:='c5300000-0000-4000-8000-000000000001'; ga_u uuid:='c5300000-0000-4000-8000-000000000002'; gb_u uuid:='c5300000-0000-4000-8000-000000000003';
 x uuid:='c5300000-0000-4000-8000-000000000004'; c uuid; ga uuid; gb uuid; did uuid:=gen_random_uuid(); oid uuid:=gen_random_uuid(); j jsonb; doc jsonb; d2 jsonb; i int;
BEGIN
 c:=public.gm_create_campaign_s39(o,'{"name":"R53 QA","org_kind":"youth","competition":"group","duration_hours":24,"start_mode":"now","groups":[{"name":"A","color":"sky"},{"name":"B","color":"sun"}],"tasks":[{"kind":"custom","title":"QA task","points":1,"repeat":"unlimited"}]}');
 SELECT id INTO ga FROM public.campaign_groups WHERE campaign_id=c AND name='A'; SELECT id INTO gb FROM public.campaign_groups WHERE campaign_id=c AND name='B';
 PERFORM public.gm_s42_team(o,'invite',c,jsonb_build_object('email','r53guidea@example.invalid','role','guide','group_id',ga,'permissions',jsonb_build_array('read','studio'),'token_hash',repeat('a',64)));
 PERFORM public.gm_s42_team(ga_u,'accept',NULL,jsonb_build_object('token_hash',repeat('a',64)));
 PERFORM public.gm_s42_team(o,'invite',c,jsonb_build_object('email','r53guideb@example.invalid','role','guide','group_id',gb,'permissions',jsonb_build_array('read','studio'),'token_hash',repeat('b',64)));
 PERFORM public.gm_s42_team(gb_u,'accept',NULL,jsonb_build_object('token_hash',repeat('b',64)));
 doc:=$d${"schema":1,"type":"achievement","theme":"youth","format":"square","content":{"title":"E2E","headline":"E2E","footer":"כל מעשה נחשב","badge":""},"palette":{"bg":"#1427a5","accent":"#00d1e8"},"fontId":null,"numberFontId":null,"background":null,"logo":null,"layers":[{"id":"title","x":0.5,"y":0.12,"w":0.82,"h":0.075,"size":54,"color":"#ffffff","align":"center","weight":700,"visible":true},{"id":"headline","x":0.5,"y":0.26,"w":0.86,"h":0.13,"size":100,"color":"#ffffff","align":"center","weight":900,"visible":true},{"id":"value","x":0.5,"y":0.48,"w":0.88,"h":0.25,"size":240,"color":"#00d1e8","align":"center","weight":900,"visible":true},{"id":"unit","x":0.5,"y":0.65,"w":0.85,"h":0.085,"size":65,"color":"#ffffff","align":"center","weight":900,"visible":true},{"id":"second","x":0.5,"y":0.755,"w":0.82,"h":0.065,"size":49,"color":"#ffffff","align":"center","weight":900,"visible":true},{"id":"third","x":0.5,"y":0.83,"w":0.82,"h":0.065,"size":49,"color":"#ffffff","align":"center","weight":900,"visible":true},{"id":"footer","x":0.5,"y":0.93,"w":0.88,"h":0.07,"size":46,"color":"#ffffff","align":"center","weight":700,"visible":true},{"id":"badge","x":0.83,"y":0.07,"w":0.24,"h":0.055,"size":35,"color":"#00d1e8","align":"center","weight":900,"visible":true},{"id":"logo","x":0.14,"y":0.075,"w":0.17,"h":0.1,"size":40,"color":"#ffffff","align":"center","weight":900,"visible":true}]}$d$;
 IF doc->>'schema'<>'1' OR NOT public.gm_s47_design_valid(doc) THEN RAISE EXCEPTION 'fixture is not a valid schema-1 design'; END IF;
 -- guide A saves 8 versions of one schema-1 flyer (headline changes each time)
 FOR i IN 0..7 LOOP
  d2:=jsonb_set(doc,'{content,headline}',to_jsonb('גרסה '||i));
  PERFORM public.gm_s47_document(ga_u,c,'save',did,i,'flyer v'||(i+1),d2);
 END LOOP;
 j:=public.gm_r28_studio_history_read(ga_u,c,did,NULL);
 IF j->>'current_version'<>'8' OR jsonb_array_length(j->'revisions')<>5 OR j->'revisions'->0->>'version'<>'7' OR j->'revisions'->4->>'version'<>'3' THEN RAISE EXCEPTION 'retention wrong: %',j; END IF;
 j:=public.gm_r28_studio_history_read(ga_u,c,did,5);
 IF j->>'version'<>'5' OR j->>'name'<>'flyer v5' OR j->'document'->'content'->>'headline'<>'גרסה 4' OR j->'document'->>'schema'<>'1' THEN RAISE EXCEPTION 'get version wrong: %',j->'document'->'content'; END IF;
 BEGIN PERFORM public.gm_r28_studio_history_read(ga_u,c,did,2); RAISE EXCEPTION 'trimmed version served' USING errcode='55000'; EXCEPTION WHEN check_violation THEN NULL; END;
 BEGIN PERFORM public.gm_r28_studio_history_read(ga_u,c,did,8); RAISE EXCEPTION 'current version served as history' USING errcode='55000'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
 BEGIN PERFORM public.gm_r28_studio_history_read(ga_u,c,did,0); RAISE EXCEPTION 'version 0 served' USING errcode='55000'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
 -- scope: other guide, owner (not the author), stranger: refused
 BEGIN PERFORM public.gm_r28_studio_history_read(gb_u,c,did,NULL); RAISE EXCEPTION 'other group guide read history' USING errcode='55000'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN PERFORM public.gm_r28_studio_history_read(o,c,did,NULL); RAISE EXCEPTION 'non-author read history' USING errcode='55000'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN PERFORM public.gm_r28_studio_history_read(x,c,did,NULL); RAISE EXCEPTION 'stranger read history' USING errcode='55000'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN PERFORM public.gm_r28_studio_history_read(ga_u,c,gen_random_uuid(),NULL); RAISE EXCEPTION 'unknown document' USING errcode='55000'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 -- guide moved to group B loses the group-A document and its history
 PERFORM public.gm_s42_team(o,'revoke',c,jsonb_build_object('user_id',ga_u));
 BEGIN PERFORM public.gm_r28_studio_history_read(ga_u,c,did,NULL); RAISE EXCEPTION 'revoked guide read history' USING errcode='55000'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 -- owner's own schema-1 document: 1 save = no history yet, 2nd save = 1 revision; delete removes history rows
 PERFORM public.gm_s47_document(o,c,'save',oid,0,'owner flyer',doc);
 IF jsonb_array_length(public.gm_r28_studio_history_read(o,c,oid,NULL)->'revisions')<>0 THEN RAISE EXCEPTION 'history before 2nd save'; END IF;
 PERFORM public.gm_s47_document(o,c,'save',oid,1,'owner flyer',jsonb_set(doc,'{content,title}','"2"'));
 IF jsonb_array_length(public.gm_r28_studio_history_read(o,c,oid,NULL)->'revisions')<>1 THEN RAISE EXCEPTION 'history after 2nd save'; END IF;
 -- an identical retry (lost response) does not add a version
 PERFORM public.gm_s47_document(o,c,'save',oid,1,'owner flyer',jsonb_set(doc,'{content,title}','"2"'));
 IF jsonb_array_length(public.gm_r28_studio_history_read(o,c,oid,NULL)->'revisions')<>1 THEN RAISE EXCEPTION 'idempotent retry archived'; END IF;
 PERFORM public.gm_s47_document(o,c,'delete',oid,2,NULL,NULL);
 IF EXISTS(SELECT 1 FROM public.gm_r28_studio_history WHERE document_id=oid) THEN RAISE EXCEPTION 'history outlived its document'; END IF;
 -- the table still refuses anything but schema 1/2, and stays private
 BEGIN INSERT INTO public.gm_r28_studio_history(document_id,version,name,document,saved_at) VALUES(did,99,'x','{"schema":3}',now()); RAISE EXCEPTION 'schema 3 stored' USING errcode='55000'; EXCEPTION WHEN check_violation THEN NULL; END;
 IF has_table_privilege('anon','public.gm_r28_studio_history','SELECT') OR has_table_privilege('authenticated','public.gm_r28_studio_history','SELECT')
  OR has_function_privilege('authenticated','public.gm_r28_studio_history_read(uuid,uuid,uuid,integer)','EXECUTE') THEN RAISE EXCEPTION 'history not private'; END IF;
END $qa$;
RESET ROLE;
SELECT 'R53_DB_QA_PASS' AS result;
ROLLBACK;

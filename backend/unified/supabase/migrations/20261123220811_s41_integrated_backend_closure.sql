-- Candidate tested in a rolled-back PG17 transaction; do not deploy independently.
CREATE FUNCTION public.gm_s38_cursor(p_cursor text,OUT before_at timestamptz,OUT before_id uuid)
LANGUAGE plpgsql STABLE SET search_path='' AS $f$
BEGIN
 IF p_cursor IS NULL THEN RETURN; END IF;
 IF length(p_cursor)>100 OR split_part(p_cursor,'|',1)='' OR split_part(p_cursor,'|',2)='' OR length(p_cursor)-length(replace(p_cursor,'|',''))<>1 THEN RAISE EXCEPTION 'Invalid cursor' USING errcode='22023'; END IF;
 BEGIN
  IF split_part(p_cursor,'|',1) !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}\.[0-9]{6}Z$' THEN RAISE EXCEPTION 'Invalid cursor timestamp' USING errcode='22023'; END IF;
  before_at:=split_part(p_cursor,'|',1)::timestamptz;
  before_id:=split_part(p_cursor,'|',2)::uuid;
  IF NOT isfinite(before_at) THEN RAISE EXCEPTION 'Invalid cursor' USING errcode='22023'; END IF;
 EXCEPTION WHEN invalid_datetime_format OR datetime_field_overflow OR invalid_text_representation THEN RAISE EXCEPTION 'Invalid cursor' USING errcode='22023';
 END;
END $f$;
CREATE FUNCTION public.gm_admin_list_participants(p_owner uuid,p_campaign uuid,p_cursor text,p_limit integer,p_group uuid,p_q text)
RETURNS jsonb LANGUAGE plpgsql STABLE SET search_path='' AS $f$
DECLARE t timestamptz; i uuid; result jsonb; q text:=btrim(coalesce(p_q,''));
BEGIN
 IF p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 100 OR length(q)>80 THEN RAISE EXCEPTION 'Invalid participant query' USING errcode='22023'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.campaigns c JOIN public.organizations o ON o.id=c.organization_id WHERE c.id=p_campaign AND o.owner_id=p_owner) THEN RAISE EXCEPTION 'Campaign unavailable' USING errcode='42501'; END IF;
 SELECT before_at,before_id INTO t,i FROM public.gm_s38_cursor(p_cursor);
 WITH candidates AS MATERIALIZED (
 SELECT pp.id,pp.alias,pp.group_id,pp.created_at FROM public.participant_profiles pp
 WHERE pp.campaign_id=p_campaign AND pp.archived_at IS NULL AND (p_group IS NULL OR pp.group_id=p_group)
 AND (q='' OR left(lower(pp.alias),length(q))=lower(q))
 AND (t IS NULL OR (pp.created_at,pp.id)<(t,i))
 ORDER BY pp.created_at DESC,pp.id DESC LIMIT p_limit+1
 ), page AS (
 SELECT * FROM candidates ORDER BY created_at DESC,id DESC LIMIT p_limit
 ), rows AS (
 SELECT pp.id,pp.created_at,jsonb_build_object('profile_id',pp.id,'alias',pp.alias,'group_id',pp.group_id,
 'approved_points',coalesce((SELECT sum(l.amount) FROM public.gm_effective_score_ledger l WHERE l.campaign_id=p_campaign AND l.profile_id=pp.id),0),
 'approved_reports',a.approved,'pending_reports',a.pending,'last_report_at',a.last_at,'created_at',pp.created_at) item
 FROM page pp CROSS JOIN LATERAL (SELECT count(*) FILTER (WHERE s.status='APPROVED') approved,count(*) FILTER(WHERE s.status='PENDING') pending,max(s.created_at) last_at FROM public.submissions s WHERE s.campaign_id=p_campaign AND s.profile_id=pp.id) a
 )
 SELECT jsonb_build_object('participants',coalesce(jsonb_agg(item ORDER BY created_at DESC,id DESC),'[]'::jsonb),
 'next_cursor',CASE WHEN (SELECT count(*) FROM candidates)>p_limit THEN (SELECT to_char(created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"')||'|'||id::text FROM page ORDER BY created_at,id LIMIT 1) ELSE NULL END) INTO result FROM rows;
 RETURN result;
END $f$;
CREATE FUNCTION public.gm_participant_report_history(p_campaign uuid,p_profile uuid,p_credential_hash text,p_cursor text,p_limit integer)
RETURNS jsonb LANGUAGE plpgsql STABLE SET search_path='' AS $f$
DECLARE t timestamptz;i uuid;result jsonb;
BEGIN
 IF p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 100 THEN RAISE EXCEPTION 'Invalid report query' USING errcode='22023'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.participant_profiles pp JOIN public.profile_credentials pc ON pc.profile_id=pp.id WHERE pp.id=p_profile AND pp.campaign_id=p_campaign AND pp.archived_at IS NULL AND pc.token_hash=p_credential_hash AND pc.revoked_at IS NULL AND pc.expires_at>statement_timestamp()) THEN RAISE EXCEPTION 'Unauthorized profile' USING errcode='42501'; END IF;
 SELECT before_at,before_id INTO t,i FROM public.gm_s38_cursor(p_cursor);
 WITH candidates AS MATERIALIZED (
 SELECT s.id,s.client_request_id,s.mission_id,m.title,s.quantity,s.status,s.decision_reason,s.created_at,s.decided_at
 FROM public.submissions s JOIN public.missions m ON m.id=s.mission_id AND m.campaign_id=s.campaign_id
 WHERE s.campaign_id=p_campaign AND s.profile_id=p_profile AND (t IS NULL OR (s.created_at,s.id)<(t,i))
 ORDER BY s.created_at DESC,s.id DESC LIMIT p_limit+1
 ), page AS (SELECT * FROM candidates ORDER BY created_at DESC,id DESC LIMIT p_limit),
 rows AS (SELECT pp.id,pp.created_at,jsonb_build_object('submission_id',pp.id,'client_request_id',pp.client_request_id,'mission_id',pp.mission_id,'mission_title',pp.title,'quantity',pp.quantity,'status',pp.status,
 'points',CASE WHEN pp.status='APPROVED' THEN coalesce((SELECT sum(l.amount) FROM public.score_ledger l WHERE l.campaign_id=p_campaign AND l.profile_id=p_profile AND l.submission_id=pp.id),0) ELSE 0 END,
 'reason',CASE WHEN pp.status='REJECTED' THEN pp.decision_reason ELSE NULL END,'created_at',pp.created_at,'decided_at',pp.decided_at) item FROM page pp)
 SELECT jsonb_build_object('reports',coalesce(jsonb_agg(item ORDER BY created_at DESC,id DESC),'[]'::jsonb),
 'next_cursor',CASE WHEN (SELECT count(*) FROM candidates)>p_limit THEN (SELECT to_char(created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"')||'|'||id::text FROM page ORDER BY created_at,id LIMIT 1) ELSE NULL END) INTO result FROM rows;
 RETURN result;
END $f$;
CREATE FUNCTION public.gm_reject_submissions_batch(p_owner uuid,p_submission_ids uuid[],p_reason text)
RETURNS jsonb LANGUAGE plpgsql SET search_path='' AS $f$
DECLARE i uuid; v text; results jsonb:='{}'; reason text:=btrim(coalesce(p_reason,''));
BEGIN
 IF p_owner IS NULL OR p_submission_ids IS NULL OR cardinality(p_submission_ids) NOT BETWEEN 1 AND 50 OR array_position(p_submission_ids,NULL) IS NOT NULL OR (SELECT count(DISTINCT x) FROM unnest(p_submission_ids) x)<>cardinality(p_submission_ids) OR length(reason) NOT BETWEEN 3 AND 300 THEN RAISE EXCEPTION 'Invalid rejection batch' USING errcode='22023'; END IF;
 FOR i IN SELECT x FROM unnest(p_submission_ids) x ORDER BY x LOOP
 BEGIN
  v:=public.gm_reject_submission(p_owner,i,reason);
 EXCEPTION WHEN insufficient_privilege THEN v:='FORBIDDEN'; WHEN check_violation THEN v:='NOT_PENDING';
 END;
 results:=results||jsonb_build_object(i::text,v);
 END LOOP;
 RETURN (SELECT jsonb_agg(jsonb_build_object('submission_id',x,'result',results->>x::text) ORDER BY ord) FROM unnest(p_submission_ids) WITH ORDINALITY u(x,ord));
END $f$;
REVOKE ALL ON FUNCTION public.gm_s38_cursor(text),public.gm_admin_list_participants(uuid,uuid,text,integer,uuid,text),public.gm_participant_report_history(uuid,uuid,text,text,integer),public.gm_reject_submissions_batch(uuid,uuid[],text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.gm_s38_cursor(text),public.gm_admin_list_participants(uuid,uuid,text,integer,uuid,text),public.gm_participant_report_history(uuid,uuid,text,text,integer),public.gm_reject_submissions_batch(uuid,uuid[],text) TO service_role;

-- Candidate only: do not deploy until full remote/source reconciliation and concurrent gate.
-- Apply inside a transaction. SHA fingerprints from live S37 pg_get_functiondef.
DO $guard$
BEGIN
 IF md5(pg_get_functiondef('public.gm_enforce_mission_schedule()'::regprocedure)) <> '2709c1fa74ac2f5b1fb8460ea3132418'
 OR md5(pg_get_functiondef('public.gm_submit_batch(jsonb)'::regprocedure)) <> '589ad3e8f2e6a36168530622ba45c21b' THEN
 RAISE EXCEPTION 'S38_SOURCE_DRIFT' USING errcode='55000';
 END IF;
END $guard$;
CREATE OR REPLACE FUNCTION public.gm_enforce_mission_schedule()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public','pg_temp'
AS $fn$
DECLARE m public.missions%ROWTYPE; v_zone text; v_now timestamptz; v_today date; v_start timestamptz; v_end timestamptz;
BEGIN
 PERFORM pg_advisory_xact_lock(hashtextextended('givemitz:submit-budget:'||NEW.run_id::text||':'||NEW.profile_id::text,34571));
 -- Additional campaign/profile fence preserves recurrence through run transitions.
 PERFORM pg_advisory_xact_lock(hashtextextended('givemitz:recurrence:'||NEW.campaign_id::text||':'||NEW.profile_id::text||':'||NEW.mission_id::text,38038));
 SELECT * INTO m FROM public.missions WHERE id=NEW.mission_id AND campaign_id=NEW.campaign_id;
 IF NOT FOUND THEN RAISE EXCEPTION 'Mission unavailable' USING errcode='42501'; END IF;
 SELECT timezone INTO v_zone FROM public.campaigns WHERE id=NEW.campaign_id;
 v_now:=clock_timestamp();
 NEW.created_at:=v_now;
 IF m.scheduled_from IS NOT NULL AND v_now<m.scheduled_from THEN RAISE EXCEPTION 'Mission not started' USING errcode='P2103'; END IF;
 IF m.repeat_mode='UNLIMITED' THEN RETURN NEW; END IF;
 IF m.repeat_mode='ONCE' THEN
  IF EXISTS(SELECT 1 FROM public.submissions s WHERE s.campaign_id=NEW.campaign_id AND s.profile_id=NEW.profile_id AND s.mission_id=NEW.mission_id AND s.status<>'REJECTED')
  THEN RAISE EXCEPTION 'Mission already submitted' USING errcode='P2101'; END IF;
 ELSIF m.repeat_mode='DAILY' THEN
  v_today:=(v_now AT TIME ZONE v_zone)::date;
  v_start:=v_today::timestamp AT TIME ZONE v_zone;
  v_end:=(v_today+1)::timestamp AT TIME ZONE v_zone;
  IF (SELECT count(*) FROM public.submissions s WHERE s.campaign_id=NEW.campaign_id AND s.profile_id=NEW.profile_id AND s.mission_id=NEW.mission_id AND s.status<>'REJECTED' AND s.created_at>=v_start AND s.created_at<v_end)>=coalesce(m.daily_limit,1)
  THEN RAISE EXCEPTION 'Mission daily limit reached' USING errcode='P2102'; END IF;
 ELSE RAISE EXCEPTION 'Invalid repeat mode' USING errcode='22023';
 END IF;
 RETURN NEW;
END $fn$;
CREATE OR REPLACE FUNCTION public.gm_submit_batch(p_reports jsonb)
RETURNS jsonb LANGUAGE plpgsql SET search_path TO ''
AS $fn$
DECLARE v_report jsonb; v_output jsonb:='[]'::jsonb; v_submission uuid; v_state text; v_message text; v_request text; v_code text; v_retry boolean;
BEGIN
 IF jsonb_typeof(p_reports) IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'Invalid report batch' USING errcode='22023'; END IF;
 IF jsonb_array_length(p_reports) NOT BETWEEN 1 AND 20 THEN RAISE EXCEPTION 'Invalid report batch size' USING errcode='22023'; END IF;
 FOR v_report IN SELECT value FROM jsonb_array_elements(p_reports) LOOP
  v_request:=v_report->>'client_request_id';
  BEGIN
   v_submission:=public.gm_submit((v_report->>'campaign_id')::uuid,(v_report->>'run_id')::uuid,(v_report->>'mission_id')::uuid,(v_report->>'profile_id')::uuid,v_report->>'credential_hash',v_request::uuid,(v_report->>'quantity')::numeric,v_report->'answers');
   v_output:=v_output||jsonb_build_array(jsonb_build_object('client_request_id',v_request,'status','accepted','submission_id',v_submission));
  EXCEPTION WHEN OTHERS THEN
   GET STACKED DIAGNOSTICS v_state=RETURNED_SQLSTATE,v_message=MESSAGE_TEXT;
   v_code:=CASE
     WHEN v_state IN ('P2101','P2102') THEN 'DAILY_LIMIT_REACHED'
     WHEN v_state='P2103' OR (v_state IN ('22023','23514') AND v_message IN ('Campaign run not active','Campaign no longer accepts reports','Mission unavailable')) THEN 'CAMPAIGN_NOT_ACTIVE'
     WHEN v_state='42501' THEN 'FORBIDDEN'
     WHEN v_state='23514' AND v_message='Participant capacity full' THEN 'CAPACITY_FULL'
     WHEN v_state='23505' THEN 'IDEMPOTENCY_CONFLICT'
     WHEN v_state='P0001' AND v_message='GIVEMITZ_REPORT_RATE_LIMIT' THEN 'RATE_LIMITED'
     WHEN v_state IN ('P0001','22023','22P02','23502','23514','22003') THEN 'INVALID_INPUT'
     ELSE 'UNAVAILABLE' END;
   v_retry:=v_code IN ('UNAVAILABLE','RATE_LIMITED');
   v_output:=v_output||jsonb_build_array(jsonb_build_object('client_request_id',v_request,'status',CASE WHEN v_retry THEN 'retry' ELSE 'rejected' END,'code',v_code,'error','הדיווח לא הושלם; בדקו את פרטי הדיווח ונסו שוב בהתאם להודעה.'));
  END;
 END LOOP;
 RETURN v_output;
END $fn$;
CREATE INDEX gm_submissions_recurrence_active_idx ON public.submissions(campaign_id,profile_id,mission_id,created_at) WHERE status<>'REJECTED';

-- S39 A1: change only unclassified raises in the six currently deployed functions.
DO $s39$
DECLARE f record; src text; rec record; target text; changed integer:=0; n integer;
BEGIN
 FOR f IN SELECT * FROM (VALUES
 ('public.gm_activate_free(uuid,uuid)','2c2e89e0164b67cd404444533b1d7c24'),
 ('public.gm_approve(uuid,uuid)','df69a3d3ad279185c269c1b905c2b718'),
 ('public.gm_create_campaign(uuid,jsonb)','8a6bf8f85fd02a533dde0e2a5a469435'),
 ('public.gm_enroll(uuid,uuid,text,uuid,text)','0faa6f29d3b915a00ed3ce17ff91849c'),
 ('public.gm_extend_free(uuid,uuid,timestamptz)','2bbb02346f9e20cd0bff743cbc3ce953'),
 ('public.gm_submit(uuid,uuid,uuid,uuid,text,uuid,numeric,jsonb)','d51c7707c2eadbc6e02961ba7dc519b3')
 ) v(signature,md5_expected) LOOP
  src:=pg_get_functiondef(f.signature::regprocedure);
  IF md5(src)<>f.md5_expected THEN RAISE EXCEPTION 'S39 A1 source drift: %',f.signature USING errcode='55000'; END IF;
  FOR rec IN SELECT DISTINCT m[1] AS stmt,m[2] AS msg FROM regexp_matches(src,$re$(raise\s+exception\s+'((?:[^']|'')*)')\s*;$re$,'gi') m LOOP
   target:=CASE
    WHEN rec.msg IN ('Free campaign history missing','Submission not pending','Campaign does not accept participants','Campaign run not active','Group is not enabled','Participant capacity full','Campaign is not free active','Mission unavailable','Invalid rule snapshot','Invalid reward') THEN '23514'
    WHEN rec.msg='Submission missing' THEN '42501'
    WHEN rec.msg='Idempotency key reused with different payload' THEN '23505'
    WHEN rec.msg='Conflicting report retry; please retry' THEN '40001'
    WHEN rec.msg IN ('Competition requires 2-40 groups','Custom activity name required','Invalid activities','Invalid activity','Invalid campaign name','Invalid draft','Invalid duration','Invalid goal','Invalid group name','Invalid organization type','Invalid start mode','Invalid strategy','Invalid theme','Need two groups','Group is required','Invalid alias','Invalid credential','Invalid group','Invalid mission choice','Invalid mission field schema','Invalid mission field','Invalid quantity','Invalid report data','Mission field type mismatch','Mission number outside bounds','Mission text too long','Quantity mismatch','Required mission field missing','Unknown mission field') THEN '22023'
    ELSE NULL END;
   IF target IS NULL THEN RAISE EXCEPTION 'Unclassified exception in %',f.signature USING errcode='55000'; END IF;
   n:=(length(src)-length(replace(src,rec.stmt||';','')))/length(rec.stmt||';');
   src:=replace(src,rec.stmt||';',rec.stmt||' using errcode='||quote_literal(target)||';');changed:=changed+n;
  END LOOP;
  EXECUTE src;
 END LOOP;
 IF changed<>43 THEN RAISE EXCEPTION 'S39 A1 unexpected patch count: %',changed USING errcode='55000'; END IF;
 IF EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace JOIN pg_language l ON l.oid=p.prolang CROSS JOIN LATERAL regexp_matches(p.prosrc,$re$(raise\s+exception\s+'(?:[^']|'')*'(?:[^;]*));$re$,'gi') m WHERE n.nspname='public' AND l.lanname='plpgsql' AND m[1] !~* '(errcode|sqlstate)') THEN RAISE EXCEPTION 'Unclassified public function exception remains' USING errcode='55000'; END IF;
END $s39$;

-- A3: keep config_revision as the single concurrency counter (API alias: version).
ALTER TABLE public.campaigns ADD COLUMN cover_url text, ADD COLUMN logo_url text,
 ADD COLUMN competition_mode text NOT NULL DEFAULT 'none' CHECK(competition_mode IN ('none','personal','group','both'));
UPDATE public.campaigns SET competition_mode=CASE strategy WHEN 'both' THEN 'both' WHEN 'competition' THEN 'group' ELSE 'none' END;
ALTER TABLE public.campaigns DROP CONSTRAINT gm_campaign_description_limit;
ALTER TABLE public.campaigns ADD CONSTRAINT gm_campaign_description_limit CHECK(char_length(description)<=600);
ALTER TABLE public.campaign_groups ADD COLUMN color text NOT NULL DEFAULT 'spark' CHECK(color IN ('spark','sky','coral','sun'));

CREATE FUNCTION public.gm_admin_campaign_record(p_owner uuid,p_campaign uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SET search_path='' AS $f$
DECLARE c public.campaigns%ROWTYPE; r public.campaign_runs%ROWTYPE; e jsonb; g jsonb;
BEGIN
 SELECT ca.* INTO c FROM public.campaigns ca JOIN public.organizations o ON o.id=ca.organization_id WHERE ca.id=p_campaign AND o.owner_id=p_owner;
 IF NOT FOUND THEN RAISE EXCEPTION 'Campaign unavailable' USING errcode='42501'; END IF;
 SELECT * INTO r FROM public.campaign_runs WHERE campaign_id=c.id ORDER BY created_at DESC,id DESC LIMIT 1;
 e:=jsonb_build_object('plan_code',c.plan_code,'participant_limit',r.participant_limit,'starts_at',r.starts_at,'ends_at',r.ends_at,'run_id',r.id,'run_status',r.status);
 SELECT coalesce(jsonb_agg(jsonb_build_object('id',id,'name',name,'color',color) ORDER BY created_at,id),'[]') INTO g FROM public.campaign_groups WHERE campaign_id=c.id;
 RETURN jsonb_build_object('id',c.id,'slug',c.slug,'name',c.name,'status',c.status,'org_kind',c.org_kind,'plan_code',c.plan_code,'goal_unit',c.goal_unit,'goal_amount',c.goal_amount,'strategy',c.strategy,'competition',c.competition_mode,'theme_key',c.theme_key,'description',c.description,'cover_url',c.cover_url,'logo_url',c.logo_url,'name_privacy',c.name_privacy,'config_revision',c.config_revision,'version',c.config_revision,'revision',c.config_revision,'created_at',c.created_at,'duration_days',c.duration_days,'duration_hours',c.duration_days*24,'start_mode',c.start_mode,'requested_start_date',c.requested_start_date,'groups',g,'entitlement',e)||e;
END $f$;
CREATE FUNCTION public.gm_admin_list_campaigns(p_owner uuid) RETURNS jsonb LANGUAGE sql STABLE SET search_path='' AS $f$
 SELECT coalesce(jsonb_agg(public.gm_admin_campaign_record(p_owner,c.id) ORDER BY c.created_at DESC,c.id),'[]') FROM (SELECT ca.id,ca.created_at FROM public.campaigns ca JOIN public.organizations o ON o.id=ca.organization_id WHERE o.owner_id=p_owner ORDER BY ca.created_at DESC,ca.id LIMIT 100) c
$f$;
-- A campaign asset is attachable only if its signed-upload object actually exists,
-- the canonical public URL belongs to that campaign and size/type match the slot.
CREATE FUNCTION public.gm_s39_validate_media(p_campaign uuid,p_kind text,p_url text)
RETURNS text LANGUAGE plpgsql STABLE SET search_path='' AS $f$
DECLARE prefix text; bucket text; path text; meta jsonb; max_bytes integer;
BEGIN
 IF p_url IS NULL THEN RETURN NULL; END IF;
 bucket:=CASE p_kind WHEN 'logo' THEN 'givemitz-campaign-logos' ELSE 'givemitz-campaign-media' END;
 prefix:='https://npzqmbtnmmdonupjpvlz.supabase.co/storage/v1/object/public/'||bucket||'/';
 IF p_kind NOT IN ('cover','logo') OR left(p_url,length(prefix))<>prefix THEN RAISE EXCEPTION 'Invalid media URL' USING errcode='22023'; END IF;
 path:=substr(p_url,length(prefix)+1);
 IF path !~ ('^campaigns/'||p_campaign::text||'/'||p_kind||'-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(webp|jpg|png)$') THEN RAISE EXCEPTION 'Invalid media path' USING errcode='22023'; END IF;
 SELECT metadata INTO meta FROM storage.objects WHERE bucket_id=bucket AND name=path;
 max_bytes:=CASE p_kind WHEN 'cover' THEN 2097152 ELSE 524288 END;
 IF NOT FOUND OR (meta->>'size') IS NULL OR (meta->>'size')::bigint NOT BETWEEN 1 AND max_bytes OR (meta->>'mimetype') IS DISTINCT FROM (CASE split_part(path,'.',2) WHEN 'webp' THEN 'image/webp' WHEN 'jpg' THEN 'image/jpeg' WHEN 'png' THEN 'image/png' END) THEN RAISE EXCEPTION 'Uploaded media unavailable or invalid' USING errcode='22023'; END IF;
 RETURN p_url;
END $f$;
CREATE FUNCTION public.gm_update_campaign_s39(p_owner uuid,p_campaign uuid,p_expected_version integer,p_patch jsonb)
RETURNS jsonb LANGUAGE plpgsql SET search_path='' AS $f$
DECLARE c public.campaigns%ROWTYPE; x jsonb; ids uuid[]:='{}'; gid uuid; gname text; gcolor text; current_group public.campaign_groups%ROWTYPE; v_goal numeric; v_unit text; v_strategy text; v_start text; v_date date; v_duration integer; v_privacy text; v_name text; v_desc text; v_theme text; v_cover text; v_logo text; v_comp text; v_version integer;
BEGIN
 IF p_expected_version IS NULL OR p_expected_version<1 OR jsonb_typeof(p_patch) IS DISTINCT FROM 'object' OR octet_length(p_patch::text)>16000 OR p_patch='{}' OR EXISTS(SELECT 1 FROM jsonb_object_keys(p_patch) k WHERE k NOT IN ('name','description','cover_url','logo_url','theme_key','name_privacy','goal_unit','goal_amount','groups','strategy','competition','duration_days','start_mode')) THEN RAISE EXCEPTION 'Invalid campaign patch' USING errcode='22023'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('givemitz:campaign:'||p_campaign::text,16016));
 SELECT ca.* INTO c FROM public.campaigns ca JOIN public.organizations o ON o.id=ca.organization_id WHERE ca.id=p_campaign AND o.owner_id=p_owner FOR UPDATE OF ca;
 IF NOT FOUND THEN RAISE EXCEPTION 'Campaign unavailable' USING errcode='42501'; END IF;
 IF c.status NOT IN ('DRAFT','FREE_ACTIVE','LIVE') THEN RAISE EXCEPTION 'Campaign locked' USING errcode='P2301'; END IF;
 IF c.config_revision<>p_expected_version THEN RAISE EXCEPTION 'Campaign version conflict' USING errcode='P2201'; END IF;
 IF c.status<>'DRAFT' AND p_patch ?| ARRAY['goal_unit','goal_amount','strategy','competition','duration_days','start_mode'] THEN RAISE EXCEPTION 'Campaign locked' USING errcode='P2301'; END IF;
 IF EXISTS(SELECT 1 FROM jsonb_each(p_patch) j WHERE j.key IN ('name','description','theme_key','name_privacy','strategy','competition','start_mode') AND jsonb_typeof(j.value)<>'string') OR EXISTS(SELECT 1 FROM jsonb_each(p_patch) j WHERE j.key IN ('cover_url','logo_url','goal_unit') AND jsonb_typeof(j.value) NOT IN ('string','null')) OR EXISTS(SELECT 1 FROM jsonb_each(p_patch) j WHERE j.key IN ('goal_amount','duration_days') AND jsonb_typeof(j.value) NOT IN ('number','null')) THEN RAISE EXCEPTION 'Invalid campaign field type' USING errcode='22023'; END IF;
 v_name:=coalesce(btrim(p_patch->>'name'),c.name);v_desc:=coalesce(btrim(p_patch->>'description'),c.description);v_theme:=coalesce(p_patch->>'theme_key',c.theme_key);v_privacy:=coalesce(p_patch->>'name_privacy',c.name_privacy);
 IF length(v_name) NOT BETWEEN 3 AND 100 OR length(v_desc)>600 OR v_theme NOT IN ('midnight','mint','sunrise','branch','happy','night','luxury','garden','blank') OR v_privacy NOT IN ('hidden','initials','full') THEN RAISE EXCEPTION 'Invalid campaign branding' USING errcode='22023'; END IF;
 v_cover:=CASE WHEN p_patch?'cover_url' THEN public.gm_s39_validate_media(c.id,'cover',p_patch->>'cover_url') ELSE c.cover_url END;
 v_logo:=CASE WHEN p_patch?'logo_url' THEN public.gm_s39_validate_media(c.id,'logo',p_patch->>'logo_url') ELSE c.logo_url END;
 v_goal:=CASE WHEN p_patch?'goal_amount' THEN (p_patch->>'goal_amount')::numeric ELSE c.goal_amount END;v_unit:=CASE WHEN p_patch?'goal_unit' THEN nullif(btrim(p_patch->>'goal_unit'),'') ELSE c.goal_unit END;
 IF (v_goal IS NULL)<>(v_unit IS NULL) OR v_goal<=0 OR v_goal>100000000 OR length(v_unit)>60 THEN RAISE EXCEPTION 'Invalid goal' USING errcode='22023'; END IF;
 v_comp:=coalesce(p_patch->>'competition',CASE p_patch->>'strategy' WHEN 'together' THEN 'none' WHEN 'competition' THEN 'group' WHEN 'both' THEN 'both' ELSE NULL END,c.competition_mode);
 IF v_comp NOT IN ('none','personal','group','both') OR (p_patch?'strategy' AND p_patch->>'strategy' NOT IN ('together','competition','both')) THEN RAISE EXCEPTION 'Invalid strategy' USING errcode='22023'; END IF;
 v_strategy:=CASE v_comp WHEN 'group' THEN 'competition' WHEN 'both' THEN 'both' ELSE 'together' END;
 IF p_patch?'strategy' AND p_patch->>'strategy'<>v_strategy THEN RAISE EXCEPTION 'Conflicting strategy' USING errcode='22023'; END IF;
 v_start:=coalesce(p_patch->>'start_mode',c.start_mode);v_date:=c.requested_start_date;
 IF v_start='now' THEN v_start:='today';END IF;
 IF v_start ~ '^\d{4}-\d{2}-\d{2}$' THEN v_date:=v_start::date;v_start:='date';END IF;
 IF v_start NOT IN ('today','tomorrow','date') OR (v_start='date' AND v_date IS NULL) THEN RAISE EXCEPTION 'Invalid start mode' USING errcode='22023'; END IF;
 IF v_start<>'date' THEN v_date:=NULL;END IF;
 v_duration:=coalesce((p_patch->>'duration_days')::integer,c.duration_days);IF v_duration NOT BETWEEN 1 AND 30 THEN RAISE EXCEPTION 'Invalid duration' USING errcode='22023';END IF;
 IF p_patch?'groups' THEN
  IF jsonb_typeof(p_patch->'groups')<>'array' OR jsonb_array_length(p_patch->'groups')>40 THEN RAISE EXCEPTION 'Invalid groups' USING errcode='22023'; END IF;
  FOR x IN SELECT value FROM jsonb_array_elements(p_patch->'groups') LOOP
   IF jsonb_typeof(x)<>'object' OR EXISTS(SELECT 1 FROM jsonb_object_keys(x) k WHERE k NOT IN ('id','name','color')) THEN RAISE EXCEPTION 'Invalid group' USING errcode='22023'; END IF;
   gid:=(x->>'id')::uuid;gname:=btrim(x->>'name');gcolor:=coalesce(x->>'color','spark');
   IF gname IS NULL OR length(gname) NOT BETWEEN 1 AND 80 OR gcolor NOT IN ('spark','sky','coral','sun') THEN RAISE EXCEPTION 'Invalid group' USING errcode='22023';END IF;
   IF gid IS NULL THEN
    IF c.status<>'DRAFT' THEN RAISE EXCEPTION 'Campaign groups locked' USING errcode='P2301';END IF;
    INSERT INTO public.campaign_groups(campaign_id,name,color) VALUES(c.id,gname,gcolor) RETURNING id INTO gid;
   ELSE
    SELECT * INTO current_group FROM public.campaign_groups WHERE id=gid AND campaign_id=c.id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Group unavailable' USING errcode='42501';END IF;
    IF NOT x?'color' THEN gcolor:=current_group.color;END IF;
    UPDATE public.campaign_groups SET name=gname,color=gcolor WHERE id=gid AND campaign_id=c.id;
   END IF;
   IF gid=ANY(ids) THEN RAISE EXCEPTION 'Duplicate group' USING errcode='22023';END IF;ids:=array_append(ids,gid);
  END LOOP;
  IF c.status='DRAFT' THEN DELETE FROM public.campaign_groups WHERE campaign_id=c.id AND NOT(id=ANY(ids));END IF;
 END IF;
 IF v_comp IN ('group','both') AND (SELECT count(*) FROM public.campaign_groups WHERE campaign_id=c.id)<2 THEN RAISE EXCEPTION 'Need two groups' USING errcode='22023';END IF;
 UPDATE public.campaigns SET name=v_name,description=v_desc,theme_key=v_theme,name_privacy=v_privacy,cover_url=v_cover,logo_url=v_logo,goal_unit=v_unit,goal_amount=v_goal,strategy=v_strategy,competition_mode=v_comp,start_mode=v_start,requested_start_date=v_date,duration_days=v_duration,config_revision=config_revision+1,updated_at=clock_timestamp() WHERE id=c.id RETURNING config_revision INTO v_version;
 INSERT INTO public.audit_events(organization_id,campaign_id,actor_id,action,subject_id,metadata) VALUES(c.organization_id,c.id,p_owner,'campaign.updated',c.id,jsonb_build_object('revision',v_version,'changed_keys',(SELECT jsonb_agg(key ORDER BY key) FROM jsonb_object_keys(p_patch) key)));
 UPDATE public.gm_public_snapshot_jobs SET next_due_at=clock_timestamp(),published_at=NULL,config_hash=NULL,updated_at=clock_timestamp() WHERE campaign_id=c.id;
 RETURN public.gm_admin_campaign_record(p_owner,c.id)||jsonb_build_object('unchanged',false);
END $f$;
REVOKE ALL ON FUNCTION public.gm_admin_campaign_record(uuid,uuid),public.gm_admin_list_campaigns(uuid),public.gm_s39_validate_media(uuid,text,text),public.gm_update_campaign_s39(uuid,uuid,integer,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.gm_admin_campaign_record(uuid,uuid),public.gm_admin_list_campaigns(uuid),public.gm_s39_validate_media(uuid,text,text),public.gm_update_campaign_s39(uuid,uuid,integer,jsonb) TO service_role;

-- A4: compatibility storage uses uppercase repeat_mode; normalize new wire values.
ALTER TABLE public.missions ADD COLUMN task_kind text NOT NULL DEFAULT 'custom' CHECK(task_kind IN ('tehillim','torah','good-deed','volunteer','quiz','group','event','custom'));
UPDATE public.missions SET task_kind=CASE activity_key WHEN 'tehillim' THEN 'tehillim' WHEN 'study' THEN 'torah' WHEN 'kindness' THEN 'good-deed' WHEN 'volunteer' THEN 'volunteer' WHEN 'riddle' THEN 'quiz' WHEN 'class' THEN 'group' WHEN 'homework' THEN 'event' ELSE 'custom' END;
ALTER TABLE public.missions DROP CONSTRAINT gm_mission_description_bounds, DROP CONSTRAINT gm_mission_repeat_contract;
ALTER TABLE public.missions ALTER COLUMN daily_limit TYPE smallint;
ALTER TABLE public.missions ADD CONSTRAINT gm_mission_description_bounds CHECK(char_length(description)<=400), ADD CONSTRAINT gm_mission_repeat_contract CHECK(repeat_mode IN ('ONCE','DAILY','UNLIMITED') AND ((repeat_mode='DAILY' AND (daily_limit IS NULL OR daily_limit BETWEEN 1 AND 50)) OR (repeat_mode IN ('ONCE','UNLIMITED') AND daily_limit IS NULL)));
CREATE FUNCTION public.gm_save_mission_s39(p_owner uuid,p_campaign uuid,p_mission uuid,p_expected_version integer,p_spec jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_org uuid;v_existing public.missions%ROWTYPE;v_title text;v_activity text;
 v_unit text;v_step numeric;v_points integer;v_entries integer;v_schema jsonb;
 v_field jsonb;v_id text;v_type text;v_seen text[]:='{}';v_active boolean;
 v_version integer;v_status text;v_exists boolean;v_description text;v_kind text;v_repeat text;v_daily integer;v_scheduled timestamptz;v_special boolean;v_merged jsonb;v_same boolean;
BEGIN
 IF p_owner IS NULL OR p_campaign IS NULL OR p_mission IS NULL OR p_expected_version IS NULL OR p_expected_version<0 OR jsonb_typeof(p_spec) IS DISTINCT FROM 'object' OR octet_length(p_spec::text)>12000 OR EXISTS(SELECT 1 FROM jsonb_object_keys(p_spec) k WHERE k NOT IN ('title','activity_key','impact_unit','step_size','points_per_step','entries_per_step','field_schema','verify_mode','is_active','description','task_kind','repeat_mode','daily_limit','scheduled_from','is_special')) THEN RAISE EXCEPTION 'Invalid mission request' USING errcode='22023'; END IF;
 -- Same campaign fence as gm_submit, before row locks, so a new report cannot
 -- race a scoring-rule edit. Existing active report history remains immutable.
 PERFORM pg_advisory_xact_lock(hashtextextended('givemitz:campaign:'||p_campaign::text,16016));
 SELECT c.organization_id,c.status INTO v_org,v_status FROM public.campaigns c JOIN public.organizations o ON o.id=c.organization_id WHERE c.id=p_campaign AND o.owner_id=p_owner FOR UPDATE OF c;
 IF NOT FOUND THEN RAISE EXCEPTION 'Campaign unavailable' USING errcode='42501'; END IF;
 IF v_status NOT IN ('DRAFT','FREE_ACTIVE','LIVE') THEN RAISE EXCEPTION 'Campaign locked' USING errcode='P2301'; END IF;
 SELECT * INTO v_existing FROM public.missions WHERE id=p_mission AND campaign_id=p_campaign FOR UPDATE;
 v_exists:=FOUND;
 IF p_expected_version>0 AND NOT v_exists THEN RAISE EXCEPTION 'Mission not found' USING errcode='42501';END IF;
 IF v_exists AND p_expected_version>0 AND v_existing.version<>p_expected_version THEN RAISE EXCEPTION 'Mission changed by another editor' USING errcode='40001';END IF;
 IF v_exists THEN
  v_merged:=jsonb_build_object('title',v_existing.title,'activity_key',v_existing.activity_key,'impact_unit',v_existing.impact_unit,'step_size',v_existing.step_size,'points_per_step',v_existing.points_per_step,'entries_per_step',v_existing.entries_per_step,'field_schema',v_existing.field_schema,'verify_mode',v_existing.verify_mode,'is_active',v_existing.is_active,'description',v_existing.description,'task_kind',v_existing.task_kind,'repeat_mode',v_existing.repeat_mode,'daily_limit',v_existing.daily_limit,'scheduled_from',v_existing.scheduled_from,'is_special',v_existing.is_special)||p_spec;
 ELSE v_merged:='{"activity_key":"custom","impact_unit":"פעולות","step_size":1,"points_per_step":10,"entries_per_step":0,"field_schema":[{"id":"quantity","type":"number","required":true}],"verify_mode":"MANUAL","is_active":true,"description":"","task_kind":"custom","repeat_mode":"UNLIMITED","daily_limit":null,"scheduled_from":null,"is_special":false}'::jsonb||p_spec;END IF;
 IF jsonb_typeof(v_merged->'description') IS DISTINCT FROM 'string' OR jsonb_typeof(v_merged->'task_kind') IS DISTINCT FROM 'string' OR jsonb_typeof(v_merged->'repeat_mode') IS DISTINCT FROM 'string' OR jsonb_typeof(v_merged->'is_special') IS DISTINCT FROM 'boolean' OR jsonb_typeof(v_merged->'daily_limit') NOT IN ('number','null') OR jsonb_typeof(v_merged->'scheduled_from') NOT IN ('string','null') THEN RAISE EXCEPTION 'Invalid mission metadata' USING errcode='22023'; END IF;
 v_description:=btrim(v_merged->>'description');v_kind:=v_merged->>'task_kind';v_repeat:=upper(v_merged->>'repeat_mode');v_daily:=(v_merged->>'daily_limit')::integer;v_special:=(v_merged->>'is_special')::boolean;
 IF v_repeat<>'DAILY' AND NOT p_spec?'daily_limit' THEN v_daily:=NULL;END IF;
 IF v_repeat='DAILY' THEN v_daily:=coalesce(v_daily,1);END IF;
 IF length(v_description)>400 OR v_kind NOT IN ('tehillim','torah','good-deed','volunteer','quiz','group','event','custom') OR v_repeat NOT IN ('ONCE','DAILY','UNLIMITED') OR (v_repeat='DAILY' AND v_daily NOT BETWEEN 1 AND 50) OR (v_repeat<>'DAILY' AND v_daily IS NOT NULL) THEN RAISE EXCEPTION 'Invalid mission recurrence or metadata' USING errcode='22023';END IF;
 IF v_merged->>'scheduled_from' IS NOT NULL THEN
  IF (v_merged->>'scheduled_from') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}(:[0-9]{2})?(\.[0-9]+)?(Z|[+-][0-9]{2}:[0-9]{2})$' THEN RAISE EXCEPTION 'Schedule needs timezone' USING errcode='22023';END IF;
  v_scheduled:=(v_merged->>'scheduled_from')::timestamptz;
 END IF;
 p_spec:=v_merged-'description'-'task_kind'-'repeat_mode'-'daily_limit'-'scheduled_from'-'is_special';
 IF (SELECT count(*) FROM jsonb_object_keys(p_spec))>9 OR EXISTS(
  SELECT 1 FROM jsonb_object_keys(p_spec) AS k(key)
  WHERE key NOT IN ('title','activity_key','impact_unit','step_size',
    'points_per_step','entries_per_step','field_schema','verify_mode','is_active')
 ) THEN RAISE EXCEPTION 'Unsupported mission property' USING errcode='22023';END IF;
 v_title:=btrim(coalesce(p_spec->>'title',''));
 v_activity:=btrim(coalesce(p_spec->>'activity_key',''));
 v_unit:=btrim(coalesce(p_spec->>'impact_unit',''));
 IF char_length(v_title) NOT BETWEEN 1 AND 120 OR
    char_length(v_activity) NOT BETWEEN 1 AND 50 OR
    v_activity !~ '^[a-z][a-z0-9_]{0,49}$' OR
    char_length(v_unit) NOT BETWEEN 1 AND 60 THEN
  RAISE EXCEPTION 'Invalid mission metadata' USING errcode='22023';END IF;
 v_step:=(p_spec->>'step_size')::numeric;
 v_points:=(p_spec->>'points_per_step')::integer;
 v_entries:=(p_spec->>'entries_per_step')::integer;
 IF v_step IS NULL OR v_step<=0 OR v_step>5000 OR
    v_points IS NULL OR v_points NOT BETWEEN 0 AND 100000 OR
    v_entries IS NULL OR v_entries NOT BETWEEN 0 AND 100000 OR
    coalesce(p_spec->>'verify_mode','')<>'MANUAL' OR
    jsonb_typeof(p_spec->'is_active')<>'boolean' THEN
   RAISE EXCEPTION 'Invalid mission scoring or review mode' USING errcode='22023';END IF;
 v_active:=(p_spec->>'is_active')::boolean;
 v_schema:=p_spec->'field_schema';
 IF jsonb_typeof(v_schema)<>'array' OR jsonb_array_length(v_schema) NOT BETWEEN 1 AND 25
 THEN RAISE EXCEPTION 'Invalid field count' USING errcode='22023';END IF;
 FOR v_field IN SELECT value FROM jsonb_array_elements(v_schema) LOOP
   IF jsonb_typeof(v_field)<>'object' OR
      (SELECT count(*) FROM jsonb_object_keys(v_field))>7 OR EXISTS(
        SELECT 1 FROM jsonb_object_keys(v_field) k(key)
        WHERE key NOT IN ('id','type','required','min','max','options','maxLength'))
   THEN RAISE EXCEPTION 'Unsafe mission field' USING errcode='22023';END IF;
   v_id:=v_field->>'id';v_type:=v_field->>'type';
   IF v_id IS NULL OR v_id !~ '^[a-zA-Z][a-zA-Z0-9_]{0,49}$' OR
      (v_type IS NULL OR v_type NOT IN ('number','text','choice','boolean')) OR v_id=ANY(v_seen)
   THEN RAISE EXCEPTION 'Invalid or duplicate field' USING errcode='22023';END IF;
   v_seen:=array_append(v_seen,v_id);
   IF v_field?'required' AND jsonb_typeof(v_field->'required')<>'boolean'
   THEN RAISE EXCEPTION 'Invalid required marker' USING errcode='22023';END IF;
   IF v_type='choice' AND (jsonb_typeof(v_field->'options') IS DISTINCT FROM 'array' OR
       CASE WHEN jsonb_typeof(v_field->'options')='array'
         THEN jsonb_array_length(v_field->'options') NOT BETWEEN 1 AND 50
         ELSE true END)
   THEN RAISE EXCEPTION 'Invalid choices' USING errcode='22023';END IF;
   IF v_type='choice' AND EXISTS (SELECT 1 FROM jsonb_array_elements(v_field->'options') opt
       WHERE jsonb_typeof(opt.value)<>'string' OR char_length(opt.value#>>'{}')>200)
   THEN RAISE EXCEPTION 'Invalid choice text' USING errcode='22023';END IF;
   IF v_type='text' AND v_field?'maxLength' AND
       (v_field->>'maxLength')::integer NOT BETWEEN 1 AND 1000
   THEN RAISE EXCEPTION 'Invalid field length' USING errcode='22023';END IF;
 END LOOP;
 IF v_exists THEN
  v_same:=v_existing.title=v_title AND v_existing.activity_key=v_activity AND v_existing.impact_unit=v_unit AND v_existing.step_size=v_step AND v_existing.points_per_step=v_points AND v_existing.entries_per_step=v_entries AND v_existing.field_schema=v_schema AND v_existing.verify_mode='MANUAL' AND v_existing.is_active=v_active AND v_existing.description=v_description AND v_existing.task_kind=v_kind AND v_existing.repeat_mode=v_repeat AND v_existing.daily_limit IS NOT DISTINCT FROM v_daily AND v_existing.scheduled_from IS NOT DISTINCT FROM v_scheduled AND v_existing.is_special=v_special;
  IF p_expected_version=0 THEN
   IF v_existing.version=1 AND v_same THEN RETURN jsonb_build_object('mission_id',p_mission,'version',1,'created',false,'unchanged',true);END IF;
   RAISE EXCEPTION 'Mission create ID already used' USING errcode='23505';
  END IF;
  IF v_status<>'DRAFT' AND EXISTS(SELECT 1 FROM public.submissions WHERE campaign_id=p_campaign AND mission_id=p_mission) AND (v_existing.step_size IS DISTINCT FROM v_step OR v_existing.points_per_step IS DISTINCT FROM v_points OR v_existing.entries_per_step IS DISTINCT FROM v_entries OR v_existing.field_schema IS DISTINCT FROM v_schema OR v_existing.repeat_mode IS DISTINCT FROM v_repeat OR v_existing.daily_limit IS DISTINCT FROM v_daily OR v_existing.impact_unit IS DISTINCT FROM v_unit OR v_existing.activity_key IS DISTINCT FROM v_activity OR v_existing.task_kind IS DISTINCT FROM v_kind OR v_existing.scheduled_from IS DISTINCT FROM v_scheduled OR v_existing.is_special IS DISTINCT FROM v_special) THEN RAISE EXCEPTION 'Mission rules locked' USING errcode='P2301';END IF;
  IF v_same THEN RETURN jsonb_build_object('mission_id',p_mission,'version',v_existing.version,'created',false,'unchanged',true);END IF;
  UPDATE public.missions SET title=v_title,activity_key=v_activity,impact_unit=v_unit,step_size=v_step,points_per_step=v_points,entries_per_step=v_entries,field_schema=v_schema,verify_mode='MANUAL',is_active=v_active,description=v_description,task_kind=v_kind,repeat_mode=v_repeat,daily_limit=v_daily,scheduled_from=v_scheduled,is_special=v_special,version=version+1 WHERE id=p_mission AND campaign_id=p_campaign RETURNING version INTO v_version;
 ELSE
  IF (SELECT count(*) FROM public.missions WHERE campaign_id=p_campaign)>=100 THEN RAISE EXCEPTION 'Mission capacity reached' USING errcode='23514';END IF;
  INSERT INTO public.missions(id,campaign_id,title,activity_key,impact_unit,step_size,points_per_step,entries_per_step,field_schema,verify_mode,is_active,description,task_kind,repeat_mode,daily_limit,scheduled_from,is_special) VALUES(p_mission,p_campaign,v_title,v_activity,v_unit,v_step,v_points,v_entries,v_schema,'MANUAL',v_active,v_description,v_kind,v_repeat,v_daily,v_scheduled,v_special);
  v_version:=1;
 END IF;
 INSERT INTO public.audit_events(organization_id,campaign_id,actor_id,action,subject_id,metadata) VALUES(v_org,p_campaign,p_owner,CASE WHEN v_exists THEN 'mission.updated' ELSE 'mission.created' END,p_mission,jsonb_build_object('version',v_version));
 UPDATE public.gm_public_snapshot_jobs SET next_due_at=clock_timestamp(),config_hash=NULL,published_at=NULL,updated_at=clock_timestamp() WHERE campaign_id=p_campaign;
 RETURN jsonb_build_object('mission_id',p_mission,'version',v_version,'created',NOT v_exists,'unchanged',false);
END $$;
REVOKE ALL ON FUNCTION public.gm_save_mission_s39(uuid,uuid,uuid,integer,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.gm_save_mission_s39(uuid,uuid,uuid,integer,jsonb) TO service_role;
CREATE OR REPLACE FUNCTION public.gm_admin_mission_catalog(
 p_owner uuid, p_campaign uuid
) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path=public,pg_temp AS $$
DECLARE v_status text; v_rows jsonb;
BEGIN
 SELECT c.status INTO v_status FROM public.campaigns c
 JOIN public.organizations o ON o.id=c.organization_id
 WHERE c.id=p_campaign AND o.owner_id=p_owner;
 IF NOT FOUND THEN RAISE EXCEPTION 'Campaign not found or unauthorized' USING errcode='42501'; END IF;
 SELECT coalesce(jsonb_agg(jsonb_build_object(
  'id',m.id,'title',m.title,'activity_key',m.activity_key,
  'impact_unit',m.impact_unit,'step_size',m.step_size,
  'points_per_step',m.points_per_step,'entries_per_step',m.entries_per_step,
  'verify_mode',m.verify_mode,'is_active',m.is_active,'version',m.version,
  'field_schema',m.field_schema,'description',m.description,'task_kind',m.task_kind,
  'repeat_mode',m.repeat_mode,'daily_limit',m.daily_limit,
  'scheduled_from',m.scheduled_from,'is_special',m.is_special,
  'created_at',m.created_at
 ) ORDER BY m.created_at,m.id),'[]'::jsonb) INTO v_rows
 FROM public.missions m WHERE m.campaign_id=p_campaign;
 RETURN jsonb_build_object('campaign_id',p_campaign,'campaign_status',v_status,
    'editable',v_status IN ('DRAFT','FREE_ACTIVE','LIVE'),'missions',v_rows);
END $$;


REVOKE ALL ON FUNCTION public.gm_admin_mission_catalog(uuid,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.gm_admin_mission_catalog(uuid,uuid) TO service_role;

-- New wizard shape is translated into the existing creation transaction, without
-- changing the legacy draft action's envelope or the established entitlement policy.
CREATE FUNCTION public.gm_create_campaign_s39(p_owner uuid,p_draft jsonb)
RETURNS uuid LANGUAGE plpgsql SET search_path='' AS $f$
DECLARE d jsonb:=p_draft; c uuid; tasks jsonb; g jsonb; t jsonb; patch jsonb:='{}'; comp text; dur integer; st text; k text; act text; points integer; groups jsonb;
BEGIN
 IF jsonb_typeof(d) IS DISTINCT FROM 'object' OR octet_length(d::text)>16000 THEN RAISE EXCEPTION 'Invalid draft' USING errcode='22023'; END IF;
 IF d?'org_kind' THEN d:=d||jsonb_build_object('orgKind',d->>'org_kind'); END IF;
 IF d?'theme_key' THEN d:=d||jsonb_build_object('theme',d->>'theme_key'); END IF;
 comp:=coalesce(d->>'competition',CASE d->>'strategy' WHEN 'competition' THEN 'group' WHEN 'both' THEN 'both' ELSE 'none' END);
 IF comp NOT IN ('none','personal','group','both') THEN RAISE EXCEPTION 'Invalid competition' USING errcode='22023';END IF;
 IF d?'competition' THEN d:=d||jsonb_build_object('strategy',CASE comp WHEN 'group' THEN 'competition' WHEN 'both' THEN 'both' ELSE 'together' END);END IF;
 IF d?'duration_hours' THEN
  IF jsonb_typeof(d->'duration_hours')<>'number' OR (d->>'duration_hours')::numeric NOT IN (24,48,72) THEN RAISE EXCEPTION 'Invalid duration' USING errcode='22023';END IF;
  dur:=(d->>'duration_hours')::int/24;d:=d||jsonb_build_object('duration',dur::text);
 END IF;
 IF d?'start_mode' THEN
  st:=d->>'start_mode';IF st='now' THEN d:=d||'{"start":"today"}'::jsonb; ELSIF st ~ '^\d{4}-\d{2}-\d{2}$' THEN d:=d||jsonb_build_object('start','date','startDate',st); ELSE RAISE EXCEPTION 'Invalid start mode' USING errcode='22023'; END IF;
 END IF;
 IF d?'goal' THEN
  IF d->'goal'='null'::jsonb THEN d:=d||'{"goalEnabled":false}'::jsonb;
  ELSIF jsonb_typeof(d->'goal')='object' AND jsonb_typeof(d->'goal'->'label')='string' AND jsonb_typeof(d->'goal'->'target')='number' AND length(btrim(d->'goal'->>'label')) BETWEEN 1 AND 60 THEN d:=d||jsonb_build_object('goalEnabled',true,'goalUnit',d->'goal'->>'label','goalAmount',d->'goal'->'target');
  ELSE RAISE EXCEPTION 'Invalid goal' USING errcode='22023';END IF;
 END IF;
 IF d?'groups' AND jsonb_typeof(d->'groups')='array' AND EXISTS(SELECT 1 FROM jsonb_array_elements(d->'groups') x WHERE jsonb_typeof(x)='object') THEN
  groups:=d->'groups'; IF EXISTS(SELECT 1 FROM jsonb_array_elements(groups) x WHERE jsonb_typeof(x)<>'object' OR jsonb_typeof(x->'name') IS DISTINCT FROM 'string' OR length(btrim(x->>'name')) NOT BETWEEN 1 AND 80 OR coalesce(x->>'color','spark') NOT IN ('spark','sky','coral','sun')) THEN RAISE EXCEPTION 'Invalid groups' USING errcode='22023';END IF;
  d:=d||jsonb_build_object('groups',(SELECT coalesce(jsonb_agg(x->>'name'),'[]') FROM jsonb_array_elements(groups) x));
 END IF;
 IF d?'tasks' THEN
  tasks:=d->'tasks';IF jsonb_typeof(tasks)<>'array' OR jsonb_array_length(tasks) NOT BETWEEN 1 AND 12 THEN RAISE EXCEPTION 'Invalid tasks' USING errcode='22023';END IF;
  d:=d||'{"activities":["custom"],"customActivity":"Initial draft mission"}'::jsonb;
 END IF;
 c:=public.gm_create_campaign(p_owner,d);
 -- Only newly created rows in this transaction; never delete an existing mission.
 IF tasks IS NOT NULL THEN
  DELETE FROM public.missions WHERE campaign_id=c;
  FOR t IN SELECT value FROM jsonb_array_elements(tasks) LOOP
   IF jsonb_typeof(t)<>'object' OR EXISTS(SELECT 1 FROM jsonb_object_keys(t) key WHERE key NOT IN ('kind','title','description','points','repeat','daily_limit','approval','special','scheduled_from')) OR jsonb_typeof(t->'title') IS DISTINCT FROM 'string' OR jsonb_typeof(t->'points') IS DISTINCT FROM 'number' OR upper(coalesce(t->>'approval','MANUAL'))<>'MANUAL' THEN RAISE EXCEPTION 'Invalid task' USING errcode='22023';END IF;
   k:=coalesce(t->>'kind','custom');act:=CASE k WHEN 'tehillim' THEN 'tehillim' WHEN 'torah' THEN 'study' WHEN 'good-deed' THEN 'kindness' WHEN 'volunteer' THEN 'volunteer' WHEN 'quiz' THEN 'riddle' WHEN 'group' THEN 'class' WHEN 'event' THEN 'homework' ELSE 'custom' END;
   points:=(t->>'points')::integer;
   PERFORM public.gm_save_mission_s39(p_owner,c,gen_random_uuid(),0,jsonb_build_object('title',t->>'title','activity_key',act,'task_kind',k,'description',coalesce(t->>'description',''),'points_per_step',points,'impact_unit',CASE k WHEN 'tehillim' THEN 'פרקים' WHEN 'torah' THEN 'דקות' WHEN 'volunteer' THEN 'שעות' ELSE 'פעולות' END,'repeat_mode',coalesce(t->>'repeat','unlimited'),'daily_limit',t->'daily_limit','is_special',coalesce(t->'special','false'::jsonb),'scheduled_from',t->'scheduled_from'));
  END LOOP;
 ELSE UPDATE public.missions SET task_kind=CASE activity_key WHEN 'tehillim' THEN 'tehillim' WHEN 'study' THEN 'torah' WHEN 'kindness' THEN 'good-deed' WHEN 'volunteer' THEN 'volunteer' WHEN 'riddle' THEN 'quiz' WHEN 'class' THEN 'group' WHEN 'homework' THEN 'event' ELSE 'custom' END WHERE campaign_id=c;END IF;
 IF groups IS NOT NULL THEN
  -- The legacy create produced groups for group/both. Associate the color by unique name.
  FOR g IN SELECT value FROM jsonb_array_elements(groups) LOOP
   UPDATE public.campaign_groups SET color=coalesce(g->>'color','spark') WHERE campaign_id=c AND name=btrim(g->>'name');
  END LOOP;
 END IF;
 UPDATE public.campaigns SET competition_mode=comp WHERE id=c;
 FOR k IN SELECT unnest(ARRAY['description','cover_url','logo_url','name_privacy']) LOOP IF p_draft?k THEN patch:=patch||jsonb_build_object(k,p_draft->k);END IF;END LOOP;
 IF patch<>'{}' THEN PERFORM public.gm_update_campaign_s39(p_owner,c,1,patch);END IF;
 RETURN c;
END $f$;
REVOKE ALL ON FUNCTION public.gm_create_campaign_s39(uuid,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.gm_create_campaign_s39(uuid,jsonb) TO service_role;

-- Group attribution is written once at approval/correction time. The profile
-- row lock serializes group assignment against both physical ledger inserts.
DO $f$
DECLARE tbl text;
BEGIN
 FOREACH tbl IN ARRAY ARRAY['score_ledger','impact_ledger','gm_score_adjustments'] LOOP
  EXECUTE format('ALTER TABLE public.%I ADD COLUMN group_id uuid',tbl);
  EXECUTE format('ALTER TABLE public.%I DISABLE TRIGGER %I',tbl,'immutable_'||tbl);
  EXECUTE format('UPDATE public.%I l SET group_id=p.group_id FROM public.participant_profiles p WHERE p.id=l.profile_id AND p.campaign_id=l.campaign_id',tbl);
  EXECUTE format('ALTER TABLE public.%I ENABLE TRIGGER %I',tbl,'immutable_'||tbl);
  EXECUTE format('ALTER TABLE public.%I ADD FOREIGN KEY(group_id,campaign_id) REFERENCES public.campaign_groups(id,campaign_id) ON DELETE RESTRICT',tbl);
  EXECUTE format('CREATE INDEX ON public.%I(run_id,group_id)',tbl);
 END LOOP;
END $f$;
CREATE FUNCTION public.gm_stamp_ledger_group() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $f$
BEGIN
 SELECT group_id INTO NEW.group_id FROM public.participant_profiles WHERE id=NEW.profile_id AND campaign_id=NEW.campaign_id FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Profile unavailable for ledger' USING errcode='42501';END IF;
 RETURN NEW;
END $f$;
REVOKE ALL ON FUNCTION public.gm_stamp_ledger_group() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER gm_score_ledger_group BEFORE INSERT ON public.score_ledger FOR EACH ROW EXECUTE FUNCTION public.gm_stamp_ledger_group();
CREATE TRIGGER gm_impact_ledger_group BEFORE INSERT ON public.impact_ledger FOR EACH ROW EXECUTE FUNCTION public.gm_stamp_ledger_group();
CREATE TRIGGER gm_adjustments_group BEFORE INSERT ON public.gm_score_adjustments FOR EACH ROW EXECUTE FUNCTION public.gm_stamp_ledger_group();
CREATE OR REPLACE VIEW public.gm_effective_score_ledger WITH (security_invoker=true) AS
 SELECT id,submission_id,campaign_id,run_id,profile_id,amount,created_at,group_id FROM public.score_ledger
 UNION ALL SELECT id,NULL::uuid,campaign_id,run_id,profile_id,delta,created_at,group_id FROM public.gm_score_adjustments;
REVOKE ALL ON public.gm_effective_score_ledger FROM PUBLIC,anon,authenticated;
GRANT SELECT ON public.gm_effective_score_ledger TO service_role;
CREATE FUNCTION public.gm_group_totals(p_campaign uuid,p_run uuid) RETURNS jsonb LANGUAGE sql STABLE SET search_path='' AS $f$
 WITH scores AS (SELECT group_id,sum(amount) AS points FROM public.gm_effective_score_ledger WHERE campaign_id=p_campaign AND run_id=p_run GROUP BY group_id),
 members AS (SELECT p.group_id,count(*) AS participants FROM public.participations pa JOIN public.participant_profiles p ON p.id=pa.profile_id AND p.campaign_id=pa.campaign_id WHERE pa.campaign_id=p_campaign AND pa.run_id=p_run AND p.archived_at IS NULL GROUP BY p.group_id),
 impacts AS (SELECT group_id,jsonb_agg(jsonb_build_object('unit',unit,'amount',amount) ORDER BY unit) impact FROM (SELECT group_id,unit,sum(amount) amount FROM public.impact_ledger WHERE campaign_id=p_campaign AND run_id=p_run GROUP BY group_id,unit) a GROUP BY group_id)
 SELECT coalesce(jsonb_agg(jsonb_build_object('id',g.id,'name',g.name,'color',g.color,'points',coalesce(s.points,0),'participants',coalesce(m.participants,0),'impact_by_unit',coalesce(i.impact,'[]')) ORDER BY coalesce(s.points,0) DESC,g.name,g.id),'[]') FROM public.campaign_groups g LEFT JOIN scores s ON s.group_id=g.id LEFT JOIN members m ON m.group_id=g.id LEFT JOIN impacts i ON i.group_id=g.id WHERE g.campaign_id=p_campaign
$f$;
CREATE FUNCTION public.gm_admin_assign_group(p_owner uuid,p_campaign uuid,p_profile uuid,p_group uuid) RETURNS jsonb LANGUAGE plpgsql SET search_path='' AS $f$
DECLARE org uuid; old_group uuid;
BEGIN
 SELECT c.organization_id INTO org FROM public.campaigns c JOIN public.organizations o ON o.id=c.organization_id WHERE c.id=p_campaign AND o.owner_id=p_owner;
 IF NOT FOUND THEN RAISE EXCEPTION 'Campaign unavailable' USING errcode='42501';END IF;
 IF p_group IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.campaign_groups WHERE id=p_group AND campaign_id=p_campaign) THEN RAISE EXCEPTION 'Group unavailable' USING errcode='42501';END IF;
 SELECT group_id INTO old_group FROM public.participant_profiles WHERE id=p_profile AND campaign_id=p_campaign AND archived_at IS NULL FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Profile unavailable' USING errcode='42501';END IF;
 IF old_group IS DISTINCT FROM p_group THEN
  UPDATE public.participant_profiles SET group_id=p_group WHERE id=p_profile AND campaign_id=p_campaign;
  INSERT INTO public.audit_events(organization_id,campaign_id,actor_id,action,subject_id,metadata) VALUES(org,p_campaign,p_owner,'participant.group.assigned',p_profile,jsonb_build_object('old_group_id',old_group,'group_id',p_group));
  UPDATE public.gm_public_snapshot_jobs SET next_due_at=clock_timestamp(),published_at=NULL,updated_at=clock_timestamp() WHERE campaign_id=p_campaign;
 END IF;
 RETURN jsonb_build_object('profile_id',p_profile,'group_id',p_group,'unchanged',old_group IS NOT DISTINCT FROM p_group);
END $f$;
-- Source-guarded update of the real S37 snapshot; it already reads the effective
-- ledger for total points, so replace only the group attribution subquery.
DO $f$
DECLARE src text; new_src text; start_marker text:=$x$  select coalesce(jsonb_agg(jsonb_build_object('name',t.name,'points',t.points)$x$; end_marker text:=$x$  select coalesce(jsonb_agg(jsonb_build_object('kind','approved_task',$x$; a integer;b integer;
BEGIN
 src:=pg_get_functiondef('public.gm_public_snapshot_payload(uuid)'::regprocedure);
 a:=strpos(src,start_marker);b:=strpos(src,end_marker);
 IF a=0 OR b<=a OR strpos(substr(src,a,b-a),'left join public.participant_profiles p on p.campaign_id=c.id and p.group_id=g.id')=0 THEN RAISE EXCEPTION 'S39 group aggregate source drift' USING errcode='55000';END IF;
 new_src:=substr(src,1,a-1)||'  v_groups:=public.gm_group_totals(c.id,r.id);'||chr(10)||substr(src,b);
 EXECUTE new_src;
END $f$;
-- Existing analytics has no group aggregation; add the same historical helper.
DO $f$
DECLARE src text; anchor text:=$x$'top_missions',v_missions,'impact_by_unit',v_impact,$x$;
BEGIN
 src:=pg_get_functiondef('public.gm_admin_campaign_analytics(uuid,uuid)'::regprocedure);
 IF (length(src)-length(replace(src,anchor,'')))<>length(anchor) THEN RAISE EXCEPTION 'S39 analytics source drift' USING errcode='55000';END IF;
 EXECUTE replace(src,anchor,anchor||$x$'groups',public.gm_group_totals(c.id,r.id),$x$);
END $f$;
REVOKE ALL ON FUNCTION public.gm_group_totals(uuid,uuid),public.gm_admin_assign_group(uuid,uuid,uuid,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.gm_group_totals(uuid,uuid),public.gm_admin_assign_group(uuid,uuid,uuid,uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.gm_admin_submission_queue(
 p_owner uuid,p_campaign uuid,p_status text DEFAULT 'PENDING',
 p_before_at timestamptz DEFAULT NULL,p_before_id uuid DEFAULT NULL,
 p_limit integer DEFAULT 20
) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path=public,pg_temp AS $$
DECLARE v_data jsonb;v_count integer;v_last jsonb;v_more boolean;
BEGIN
 IF p_campaign IS NULL OR p_owner IS NULL OR p_status IS NULL OR
    p_status NOT IN ('ALL','PENDING','APPROVED','REJECTED') OR
    p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 50 OR
    ((p_before_at IS NULL) <> (p_before_id IS NULL)) THEN
  RAISE EXCEPTION 'Invalid report query' USING errcode='22023';
 END IF;
 IF NOT EXISTS(SELECT 1 FROM public.campaigns c JOIN public.organizations o
    ON o.id=c.organization_id WHERE c.id=p_campaign AND o.owner_id=p_owner) THEN
  RAISE EXCEPTION 'Campaign not found or unauthorized' USING errcode='42501';
 END IF;
 WITH page AS MATERIALIZED (
  SELECT s.id,s.run_id,s.mission_id,s.profile_id,s.status,s.quantity,
   s.answers,s.created_at,s.decided_at,s.decision_reason,
   m.title AS mission_title,p.alias AS participant_alias,
   g.name AS group_name,g.id AS group_id, floor(s.quantity/nullif((s.rules_snapshot->>'step_size')::numeric,0))*(s.rules_snapshot->>'points_per_step')::numeric AS points
  FROM public.submissions s
  JOIN public.missions m ON m.id=s.mission_id AND m.campaign_id=s.campaign_id
  JOIN public.participant_profiles p ON p.id=s.profile_id AND p.campaign_id=s.campaign_id
  LEFT JOIN public.score_ledger sl ON sl.submission_id=s.id AND sl.campaign_id=s.campaign_id
  LEFT JOIN public.campaign_groups g ON g.id=CASE WHEN s.status='APPROVED' THEN sl.group_id ELSE p.group_id END AND g.campaign_id=s.campaign_id
  WHERE s.campaign_id=p_campaign AND (p_status='ALL' OR s.status=p_status)
   AND (p_before_at IS NULL OR (s.created_at,s.id)<(p_before_at,p_before_id))
  ORDER BY s.created_at DESC,s.id DESC LIMIT (p_limit+1)
 ), numbered AS (
   SELECT row_number() OVER (ORDER BY created_at DESC,id DESC) AS n,* FROM page
 )
 SELECT coalesce(jsonb_agg(jsonb_build_object(
     'id',id,'run_id',run_id,'mission_id',mission_id,'mission_title',mission_title,
     'profile_id',profile_id,'participant_alias',participant_alias,'group_name',group_name,
     'submission_id',id,'alias',participant_alias,'group_id',group_id,'points',points,'reason',decision_reason,
     'status',status,'quantity',quantity,'answers',answers,
     'created_at',created_at,'decided_at',decided_at,'decision_reason',decision_reason
   ) ORDER BY created_at DESC,id DESC) FILTER (WHERE n<=p_limit),'[]'::jsonb),
   count(*)::integer INTO v_data,v_count FROM numbered;
 v_more:=v_count>p_limit;
 IF v_more THEN v_last:=jsonb_build_object(
   'before_at',v_data->-1->>'created_at','before_id',v_data->-1->>'id');
 END IF;
 RETURN jsonb_build_object('campaign_id',p_campaign,'status_filter',p_status,
   'submissions',v_data,'has_more',v_more,'next_cursor',v_last,
   'page_limit',p_limit);
END $$;


-- Public read only; direct writes require a signed upload URL issued after owner RPC.
INSERT INTO storage.buckets(id,name,public,file_size_limit,allowed_mime_types) VALUES('givemitz-campaign-media','givemitz-campaign-media',true,2097152,ARRAY['image/webp','image/jpeg','image/png']) ON CONFLICT(id) DO NOTHING;
INSERT INTO storage.buckets(id,name,public,file_size_limit,allowed_mime_types) VALUES('givemitz-campaign-logos','givemitz-campaign-logos',true,524288,ARRAY['image/webp','image/jpeg','image/png']) ON CONFLICT(id) DO NOTHING;
DO $f$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM storage.buckets WHERE id='givemitz-campaign-media' AND public AND file_size_limit=2097152 AND allowed_mime_types @> ARRAY['image/webp','image/jpeg','image/png'] AND cardinality(allowed_mime_types)=3) OR NOT EXISTS(SELECT 1 FROM storage.buckets WHERE id='givemitz-campaign-logos' AND public AND file_size_limit=524288 AND allowed_mime_types @> ARRAY['image/webp','image/jpeg','image/png'] AND cardinality(allowed_mime_types)=3) THEN RAISE EXCEPTION 'Campaign media bucket configuration mismatch' USING errcode='55000'; END IF;
END $f$;
CREATE FUNCTION public.gm_admin_media_path(p_owner uuid,p_campaign uuid,p_kind text,p_content_type text,p_bytes integer) RETURNS text LANGUAGE plpgsql SET search_path='' AS $f$
DECLARE ext text;
BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.campaigns c JOIN public.organizations o ON o.id=c.organization_id WHERE c.id=p_campaign AND o.owner_id=p_owner) THEN RAISE EXCEPTION 'Campaign unavailable' USING errcode='42501';END IF;
 ext:=CASE p_content_type WHEN 'image/webp' THEN 'webp' WHEN 'image/jpeg' THEN 'jpg' WHEN 'image/png' THEN 'png' END;
 IF p_kind IS NULL OR p_kind NOT IN ('cover','logo') OR ext IS NULL OR p_bytes IS NULL OR p_bytes NOT BETWEEN 1 AND (CASE WHEN p_kind='logo' THEN 524288 ELSE 2097152 END) THEN RAISE EXCEPTION 'Invalid media request' USING errcode='22023';END IF;
 RETURN 'campaigns/'||p_campaign::text||'/'||p_kind||'-'||gen_random_uuid()::text||'.'||ext;
END $f$;
REVOKE ALL ON FUNCTION public.gm_admin_media_path(uuid,uuid,text,text,integer) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.gm_admin_media_path(uuid,uuid,text,text,integer) TO service_role;

-- Public V2 is a separate live object: never place participant names in the
-- immutable V1 config. 120-second approved activity delay is unchanged.
CREATE FUNCTION public.gm_public_snapshot_payload_v2(p_campaign uuid) RETURNS jsonb LANGUAGE plpgsql STABLE SET search_path='' AS $f$
DECLARE c public.campaigns%ROWTYPE;r public.campaign_runs%ROWTYPE; base jsonb; v_groups jsonb; v_missions jsonb; v_feed jsonb; v_people jsonb:='[]'; flags jsonb; privacy text; v_now timestamptz:=clock_timestamp(); group_count integer;
BEGIN
 SELECT * INTO c FROM public.campaigns WHERE id=p_campaign AND status IN ('FREE_ACTIVE','LIVE','ENDED'); IF NOT FOUND THEN RETURN NULL;END IF;
 SELECT * INTO r FROM public.campaign_runs WHERE campaign_id=c.id ORDER BY created_at DESC,id DESC LIMIT 1; IF NOT FOUND THEN RETURN NULL;END IF;
 base:=public.gm_public_snapshot_payload(c.id); IF base IS NULL THEN RETURN NULL;END IF;
 flags:=public.gm_effective_campaign_modules(c.id); IF flags IS NULL THEN RETURN NULL;END IF;
 privacy:=CASE WHEN c.name_privacy IN ('full','initials') THEN c.name_privacy ELSE 'hidden' END;
 SELECT coalesce(jsonb_agg(jsonb_build_object('id',g->'id','name',g->'name','color',g->'color','points',g->'points','participants',g->'participants')),'[]') INTO v_groups FROM jsonb_array_elements(base->'groups') g;
 SELECT coalesce(jsonb_agg(jsonb_build_object('id',m.id,'title',m.title,'description',m.description,'impact_unit',m.impact_unit,'task_kind',m.task_kind,'repeat_mode',lower(m.repeat_mode),'daily_limit',m.daily_limit,'is_special',m.is_special,'scheduled_from',m.scheduled_from,'verify_mode',m.verify_mode,'field_schema',m.field_schema) ORDER BY m.created_at,m.id),'[]') INTO v_missions FROM (SELECT * FROM public.missions WHERE campaign_id=c.id AND is_active ORDER BY created_at,id LIMIT 100) m;
 IF coalesce((flags->>'approved_activity_feed')::boolean,false) THEN
  SELECT coalesce(jsonb_agg(jsonb_build_object('mission',f.title,'points',f.amount,'group_id',f.group_id,'minute',f.event_minute)||CASE WHEN privacy='hidden' THEN '{}'::jsonb ELSE jsonb_build_object('name',CASE privacy WHEN 'initials' THEN left(f.alias,1)||'.' ELSE f.alias END) END ORDER BY f.created_at DESC,f.id DESC),'[]') INTO v_feed FROM (
   SELECT l.id,l.created_at,date_trunc('minute',l.created_at) AS event_minute,l.amount,l.group_id,m.title,p.alias FROM public.score_ledger l JOIN public.submissions s ON s.id=l.submission_id AND s.campaign_id=l.campaign_id AND s.status='APPROVED' JOIN public.missions m ON m.id=s.mission_id AND m.campaign_id=c.id JOIN public.participant_profiles p ON p.id=l.profile_id AND p.campaign_id=c.id AND p.archived_at IS NULL WHERE l.campaign_id=c.id AND l.run_id=r.id AND l.created_at<=v_now-interval '120 seconds' ORDER BY l.created_at DESC,l.id DESC LIMIT 12
  ) f;
 ELSE v_feed:='[]';END IF;
 IF privacy<>'hidden' AND coalesce((flags->>'individual_leaderboard')::boolean,false) THEN
  SELECT count(*) INTO group_count FROM public.campaign_groups WHERE campaign_id=c.id;
  WITH scores AS (SELECT p.id,p.alias,p.group_id,coalesce(sum(l.amount),0) points FROM public.participations pa JOIN public.participant_profiles p ON p.id=pa.profile_id AND p.campaign_id=pa.campaign_id AND p.archived_at IS NULL LEFT JOIN public.gm_effective_score_ledger l ON l.profile_id=p.id AND l.run_id=r.id AND l.campaign_id=c.id AND (group_count=0 OR l.group_id=p.group_id) WHERE pa.run_id=r.id AND pa.campaign_id=c.id AND (group_count=0 OR p.group_id IS NOT NULL) GROUP BY p.id,p.alias,p.group_id), ranked AS (SELECT *,row_number() OVER(PARTITION BY group_id ORDER BY points DESC,id) rn FROM scores)
  SELECT coalesce(jsonb_agg(jsonb_build_object('name',CASE privacy WHEN 'initials' THEN left(alias,1)||'.' ELSE alias END,'group_id',group_id,'points',points) ORDER BY group_id NULLS FIRST,points DESC,id),'[]') INTO v_people FROM ranked WHERE rn<=CASE WHEN group_count=0 THEN 20 WHEN group_count>10 THEN 5 ELSE 8 END;
 END IF;
 RETURN jsonb_build_object('version',2,'slug',c.slug,'generated_at',base->'generated_at','campaign',jsonb_build_object('id',c.id,'name',c.name,'description',c.description,'org_kind',c.org_kind,'theme_key',CASE c.theme_key WHEN 'midnight' THEN 'night' WHEN 'mint' THEN 'garden' WHEN 'sunrise' THEN 'happy' ELSE c.theme_key END,'cover_url',c.cover_url,'logo_url',c.logo_url,'status',base->'campaign'->'status','starts_at',r.starts_at,'end_at',r.ends_at,'goal',c.goal_amount,'goal_unit',c.goal_unit,'name_privacy',privacy),'totals',base->'totals','groups',v_groups,'missions',v_missions,'feed',v_feed,'people',v_people,'modules',flags,'story',public.gm_public_campaign_story(c.id));
END $f$;
REVOKE ALL ON FUNCTION public.gm_public_snapshot_payload_v2(uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.gm_public_snapshot_payload_v2(uuid) TO service_role;

-- Staging draw flag remains OFF. This explicit database lock is intentionally
-- stricter than an Edge-only environment flag; enabling raffles requires a future
-- authorized migration as well as an explicit Edge flag (out of S39 scope).
UPDATE public.gm_campaign_modules SET overrides=overrides||'{"daily_surprise_button":false,"random_raffle":false,"raffle_tickets":false}'::jsonb WHERE overrides @> '{"random_raffle":true}' OR overrides @> '{"raffle_tickets":true}' OR overrides @> '{"daily_surprise_button":true}';
ALTER TABLE public.gm_campaign_modules ADD CONSTRAINT gm_s39_raffle_locked CHECK(NOT (overrides @> '{"random_raffle":true}' OR overrides @> '{"raffle_tickets":true}' OR overrides @> '{"daily_surprise_button":true}'));
CREATE OR REPLACE FUNCTION public.gm_default_campaign_modules(p_campaign uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 SELECT jsonb_build_object(
  'countdown',true,'mission_cards',true,
  'goal_progress',c.goal_amount IS NOT NULL,
  'group_leaderboard',c.strategy IN ('competition','both') AND
    (SELECT count(*) FROM public.campaign_groups g WHERE g.campaign_id=c.id)>=2,
  'approved_activity_feed',true,'private_progress',true,
  'personal_levels',true,'streaks',coalesce(c.duration_days,0)>=2,
  'daily_surprise_button',false,
  -- Never start a campaign with a chance draw silently enabled.
  'random_raffle',false,
  'leader_change_alert',false,'campaign_finish',true,
  'big_screen_mode',false,'share_buttons',true,
  'campaign_rules',false,'campaign_notifications',false,
  'prize_gallery',false,'dynamic_mission_spotlight',false,
  'individual_leaderboard',false,'raffle_tickets',false,
  'team_challenges',false
 ) FROM public.campaigns c WHERE c.id=p_campaign
$$;

create or replace function public.gm_effective_campaign_modules(p_campaign uuid)
returns jsonb language plpgsql stable security definer set search_path=public,pg_temp as $$
declare v_defaults jsonb;v_overrides jsonb;v_effective jsonb;
begin
 v_defaults:=public.gm_default_campaign_modules(p_campaign);
 if v_defaults is null then return null;end if;
 select coalesce(m.overrides,'{}'::jsonb) into v_overrides
 from public.gm_campaign_modules m where m.campaign_id=p_campaign;
 v_effective:=v_defaults||coalesce(v_overrides,'{}'::jsonb);
 -- Campaign structure can change after a setting was saved. Never publish an
 -- impossible group scoreboard or goal after groups/goal have been removed.
 if (v_defaults->>'group_leaderboard')::boolean=false then
  v_effective:=jsonb_set(v_effective,'{group_leaderboard}','false'::jsonb);
 end if;
 if (v_defaults->>'goal_progress')::boolean=false then
  v_effective:=jsonb_set(v_effective,'{goal_progress}','false'::jsonb);
 end if;
 -- A disabled personal progress card cannot leak achievement details.
 if (v_effective->>'private_progress')::boolean=false then
  v_effective:=v_effective||'{"personal_levels":false,"streaks":false,"individual_leaderboard":false,"raffle_tickets":false}'::jsonb;
 end if;
 if (v_defaults->>'streaks')::boolean=false then
  v_effective:=jsonb_set(v_effective,'{streaks}','false'::jsonb);
 end if;
 -- An unsupported group structure or owner-disabled group board must NEVER
 -- permit a rank alert to be public. This rule also handles previously saved
 -- overrides if the campaign group list later changes.
 if (v_effective->>'group_leaderboard')::boolean is distinct from true then
  v_effective:=jsonb_set(v_effective,'{leader_change_alert}','false'::jsonb);
  v_effective:=jsonb_set(v_effective,'{team_challenges}','false'::jsonb);
 end if;
 return v_effective||'{"daily_surprise_button":false,"random_raffle":false,"raffle_tickets":false}'::jsonb;
end $$;

create or replace function public.gm_get_campaign_modules(p_owner uuid,p_campaign uuid)
returns jsonb language plpgsql stable security definer set search_path=public,pg_temp as $$
declare v_status text;v_override jsonb;v_revision integer;
begin
 select c.status,m.overrides,m.revision into v_status,v_override,v_revision
 from public.campaigns c
 join public.organizations o on o.id=c.organization_id
 left join public.gm_campaign_modules m on m.campaign_id=c.id
 where c.id=p_campaign and o.owner_id=p_owner;
 if not found then raise exception 'Campaign not found or unauthorized' using errcode='42501';end if;
 return jsonb_build_object('version',1,'campaign_id',p_campaign,'status',v_status,
   'revision',coalesce(v_revision,0),'overrides',coalesce(v_override,'{}'::jsonb),
   'defaults',public.gm_default_campaign_modules(p_campaign),
   'effective',public.gm_effective_campaign_modules(p_campaign),'module_status',(SELECT jsonb_object_agg(key,jsonb_build_object('enabled',value,'locked',key IN ('daily_surprise_button','random_raffle','raffle_tickets'),'lock_reason',CASE WHEN key IN ('daily_surprise_button','random_raffle','raffle_tickets') THEN 'RAFFLE_DISABLED' ELSE NULL END)) FROM jsonb_each(public.gm_effective_campaign_modules(p_campaign))));
end $$;
CREATE OR REPLACE FUNCTION public.gm_set_campaign_modules(
 p_owner uuid,p_campaign uuid,p_patch jsonb
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_campaign public.campaigns%rowtype;v_previous jsonb;v_next jsonb;
 v_defaults jsonb;v_key text;
BEGIN
 IF p_owner IS NULL OR p_campaign IS NULL OR p_patch IS NULL OR
    jsonb_typeof(p_patch)<>'object' OR octet_length(p_patch::text)>1024 THEN
  RAISE EXCEPTION 'Invalid module configuration' USING errcode='22023';END IF;
 IF (SELECT count(*) FROM jsonb_object_keys(p_patch))>21 THEN
  RAISE EXCEPTION 'Too many module overrides' USING errcode='22023';END IF;
 SELECT c.* INTO v_campaign FROM public.campaigns c
 JOIN public.organizations o ON o.id=c.organization_id
 WHERE c.id=p_campaign AND o.owner_id=p_owner FOR UPDATE OF c;
 IF NOT FOUND THEN RAISE EXCEPTION 'Campaign not found or unauthorized' USING errcode='42501';END IF;
 IF EXISTS(SELECT 1 FROM jsonb_each(p_patch) j WHERE j.key IN ('daily_surprise_button','random_raffle','raffle_tickets') AND j.value='true'::jsonb) THEN RAISE EXCEPTION 'Raffle modules locked' USING errcode='P2302';END IF;
 IF v_campaign.status NOT IN ('DRAFT','FREE_ACTIVE','LIVE') THEN
  RAISE EXCEPTION 'Campaign settings are read-only' USING errcode='23514';END IF;
 v_defaults:=public.gm_default_campaign_modules(p_campaign);
 FOR v_key IN SELECT jsonb_object_keys(p_patch) LOOP
  IF v_key NOT IN ('countdown','mission_cards','goal_progress','group_leaderboard',
                   'approved_activity_feed','private_progress','personal_levels',
                   'streaks','daily_surprise_button','random_raffle',
                   'leader_change_alert','campaign_finish','big_screen_mode','share_buttons',
                   'campaign_rules','campaign_notifications',
                   'prize_gallery','dynamic_mission_spotlight',
                   'individual_leaderboard','raffle_tickets','team_challenges') OR
     jsonb_typeof(p_patch->v_key)<>'boolean' THEN
   RAISE EXCEPTION 'Module unavailable or blocked' USING errcode='22023';END IF;
  IF v_key IN ('goal_progress','group_leaderboard','streaks') AND
      p_patch->>v_key='true' AND (v_defaults->>v_key)::boolean=false THEN
   RAISE EXCEPTION 'Module incompatible with campaign' USING errcode='23514';END IF;
 END LOOP;
 SELECT overrides INTO v_previous FROM public.gm_campaign_modules WHERE campaign_id=p_campaign;
 v_previous:=coalesce(v_previous,'{}'::jsonb);
 v_next:=v_previous||p_patch;
 -- Cross-module contract: a leader change cannot be announced when the
 -- aggregate group board is disabled by campaign settings or structure.
 IF coalesce((v_next->>'leader_change_alert')::boolean,false) AND
    coalesce((v_next->>'group_leaderboard')::boolean,
             (v_defaults->>'group_leaderboard')::boolean) IS NOT TRUE THEN
  RAISE EXCEPTION 'Leader alerts require group leaderboard' USING errcode='23514';
 END IF;
 IF coalesce((v_next->>'team_challenges')::boolean,false) AND
    (v_defaults->>'group_leaderboard')::boolean IS NOT TRUE THEN
  RAISE EXCEPTION 'Team challenges require two eligible groups' USING errcode='23514';
 END IF;
 IF coalesce((v_next->>'team_challenges')::boolean,false) AND
    coalesce((v_next->>'group_leaderboard')::boolean,
             (v_defaults->>'group_leaderboard')::boolean) IS NOT TRUE THEN
  RAISE EXCEPTION 'Team challenges require group leaderboard' USING errcode='23514';
 END IF;
 IF v_next IS DISTINCT FROM v_previous THEN
  INSERT INTO public.gm_campaign_modules(campaign_id,overrides,updated_by)
  VALUES(p_campaign,v_next,p_owner)
  ON CONFLICT(campaign_id) DO UPDATE
   SET overrides=excluded.overrides,updated_by=excluded.updated_by,
       revision=public.gm_campaign_modules.revision+1,updated_at=clock_timestamp();
  INSERT INTO public.audit_events(organization_id,campaign_id,actor_id,action,subject_id,metadata)
  VALUES(v_campaign.organization_id,p_campaign,p_owner,'campaign.modules.updated',p_campaign,
   jsonb_build_object('version',1,'changed_keys',(SELECT jsonb_agg(key ORDER BY key)
    FROM jsonb_object_keys(p_patch) AS k(key))));
  UPDATE public.gm_public_snapshot_jobs
   SET next_due_at='-infinity'::timestamptz,config_hash=NULL,published_at=NULL,
       updated_at=clock_timestamp()
   WHERE campaign_id=p_campaign;
 END IF;
 RETURN public.gm_get_campaign_modules(p_owner,p_campaign);
END $$;


-- Additive, service-only checkout ledger; no live payment capability is enabled by SQL.
ALTER TABLE public.payment_orders ADD COLUMN grow_request_id uuid,
 ADD COLUMN grow_link_id text, ADD COLUMN grow_checkout_url text;
CREATE UNIQUE INDEX gm_grow_request_unique ON public.payment_orders(campaign_id,grow_request_id) WHERE grow_request_id IS NOT NULL;
CREATE UNIQUE INDEX gm_grow_link_unique ON public.payment_orders(grow_link_id) WHERE grow_link_id IS NOT NULL;
CREATE UNIQUE INDEX gm_grow_pending_unique ON public.payment_orders(campaign_id) WHERE grow_request_id IS NOT NULL AND state='PENDING';
CREATE TABLE public.gm_grow_checkout_requests(campaign_id uuid NOT NULL REFERENCES public.campaigns(id) ON DELETE RESTRICT,request_id uuid NOT NULL,order_id uuid NOT NULL REFERENCES public.payment_orders(id) ON DELETE RESTRICT,PRIMARY KEY(campaign_id,request_id));
ALTER TABLE public.gm_grow_checkout_requests ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.gm_grow_checkout_requests FROM PUBLIC,anon,authenticated;
GRANT SELECT,INSERT ON public.gm_grow_checkout_requests TO service_role;
CREATE FUNCTION public.gm_prepare_grow_order(p_owner uuid,p_campaign uuid,p_request uuid,p_plan text,p_upgrade boolean) RETURNS jsonb
LANGUAGE plpgsql SET search_path='' AS $f$
DECLARE c public.campaigns%ROWTYPE; o public.payment_orders%ROWTYPE; amount integer;
BEGIN
 IF p_request IS NULL OR p_plan IS NULL OR p_plan NOT IN ('regular','extended') OR p_upgrade IS NULL THEN RAISE EXCEPTION 'Invalid checkout' USING errcode='22023'; END IF;
 SELECT ca.* INTO c FROM public.campaigns ca JOIN public.organizations org ON org.id=ca.organization_id WHERE ca.id=p_campaign AND org.owner_id=p_owner FOR UPDATE OF ca;
 IF NOT FOUND THEN RAISE EXCEPTION 'Campaign unavailable' USING errcode='42501'; END IF;
 amount:=CASE WHEN p_upgrade THEN 10000 WHEN p_plan='regular' THEN 24900 ELSE 34900 END;
 SELECT po.* INTO o FROM public.payment_orders po JOIN public.gm_grow_checkout_requests req ON req.order_id=po.id AND req.campaign_id=po.campaign_id WHERE req.campaign_id=p_campaign AND req.request_id=p_request;
 IF FOUND THEN
  IF o.plan_code<>p_plan OR o.amount_agorot<>amount THEN RAISE EXCEPTION 'Checkout request conflict' USING errcode='23505'; END IF;
 ELSE
  IF c.status NOT IN ('DRAFT','FREE_ACTIVE','LIVE','ENDED') OR (c.status='LIVE' AND c.plan_code='extended' AND p_plan='regular') THEN RAISE EXCEPTION 'Campaign cannot purchase plan' USING errcode='23514'; END IF;
  IF p_upgrade AND (p_plan<>'extended' OR c.status<>'LIVE' OR c.plan_code IS DISTINCT FROM 'regular' OR NOT EXISTS(SELECT 1 FROM public.campaign_runs r WHERE r.campaign_id=c.id AND r.mode='LIVE' AND r.status='ACTIVE' AND r.entitlement_deadline_at>statement_timestamp())) THEN RAISE EXCEPTION 'Invalid upgrade' USING errcode='23514'; END IF;
  SELECT po.* INTO o FROM public.payment_orders po WHERE po.campaign_id=p_campaign AND po.grow_request_id IS NOT NULL AND (po.state='PENDING' OR (po.state='VERIFIED' AND NOT EXISTS(SELECT 1 FROM public.gm_paid_redemptions r WHERE r.order_id=po.id))) ORDER BY po.created_at,po.id LIMIT 1 FOR UPDATE OF po;
  IF FOUND THEN
   IF o.plan_code<>p_plan OR o.amount_agorot<>amount THEN RAISE EXCEPTION 'Pending checkout exists' USING errcode='23505'; END IF;
  ELSE
   INSERT INTO public.payment_orders(campaign_id,plan_code,amount_agorot,grow_request_id) VALUES(p_campaign,p_plan,amount,p_request) RETURNING * INTO o;
  END IF;
 END IF;
 INSERT INTO public.gm_grow_checkout_requests(campaign_id,request_id,order_id) VALUES(p_campaign,p_request,o.id) ON CONFLICT(campaign_id,request_id) DO NOTHING;
 RETURN jsonb_build_object('order_id',o.id,'amount_agorot',o.amount_agorot,'plan_code',o.plan_code,'state',o.state,'link_id',o.grow_link_id,'checkout_url',o.grow_checkout_url);
END $f$;
CREATE FUNCTION public.gm_bind_grow_link(p_owner uuid,p_campaign uuid,p_order uuid,p_link text,p_url text) RETURNS jsonb
LANGUAGE plpgsql SET search_path='' AS $f$
DECLARE o public.payment_orders%ROWTYPE;
BEGIN
 IF p_link IS NULL OR p_link !~ '^[A-Za-z0-9_-]{1,100}$' OR p_url IS NULL OR length(p_url)>2000 OR p_url !~ '^https://[^[:space:]]+$' THEN RAISE EXCEPTION 'Invalid checkout link' USING errcode='22023'; END IF;
 SELECT po.* INTO o FROM public.payment_orders po JOIN public.campaigns c ON c.id=po.campaign_id JOIN public.organizations org ON org.id=c.organization_id WHERE po.id=p_order AND c.id=p_campaign AND org.owner_id=p_owner AND po.grow_request_id IS NOT NULL FOR UPDATE OF po;
 IF NOT FOUND THEN RAISE EXCEPTION 'Order unavailable' USING errcode='42501'; END IF;
 IF o.grow_link_id IS NOT NULL AND (o.grow_link_id<>p_link OR o.grow_checkout_url IS DISTINCT FROM p_url) THEN RAISE EXCEPTION 'Checkout link conflict' USING errcode='23505'; END IF;
 IF o.state<>'PENDING' THEN RAISE EXCEPTION 'Order not pending' USING errcode='23514'; END IF;
 UPDATE public.payment_orders SET grow_link_id=p_link,grow_checkout_url=p_url WHERE id=o.id;
 RETURN jsonb_build_object('order_id',o.id,'checkout_url',p_url,'amount_agorot',o.amount_agorot,'state',o.state);
END $f$;
CREATE FUNCTION public.gm_accept_grow_payment(p_order uuid,p_link text,p_transaction text,p_amount integer,p_currency text) RETURNS jsonb
LANGUAGE plpgsql SET search_path='' AS $f$
DECLARE o public.payment_orders%ROWTYPE; owner_id uuid; ref text;
BEGIN
 IF p_order IS NULL OR p_link IS NULL OR p_link !~ '^[A-Za-z0-9_-]{1,100}$' OR p_transaction IS NULL OR p_transaction !~ '^[A-Za-z0-9_-]{1,100}$' OR p_amount IS NULL OR p_currency IS DISTINCT FROM 'ILS' THEN RAISE EXCEPTION 'Invalid verified receipt' USING errcode='22023'; END IF;
 SELECT * INTO o FROM public.payment_orders WHERE id=p_order AND grow_request_id IS NOT NULL FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Order unavailable' USING errcode='42501'; END IF;
 IF o.amount_agorot<>p_amount THEN RAISE EXCEPTION 'Receipt mismatch' USING errcode='23514'; END IF;
 IF o.grow_link_id IS NULL AND o.state='PENDING' THEN RAISE EXCEPTION 'Checkout binding pending' USING errcode='40001'; END IF;
 IF o.grow_link_id IS DISTINCT FROM p_link THEN RAISE EXCEPTION 'Receipt mismatch' USING errcode='23514'; END IF;
 ref:='grow:'||p_transaction;
 IF o.state='VERIFIED' THEN
  IF o.provider_reference IS DISTINCT FROM ref THEN RAISE EXCEPTION 'Transaction conflict' USING errcode='23505'; END IF;
 ELSIF o.state='PENDING' THEN
  UPDATE public.payment_orders SET state='VERIFIED',provider_reference=ref,verified_at=clock_timestamp() WHERE id=o.id;
 ELSE RAISE EXCEPTION 'Order not payable' USING errcode='23514'; END IF;
 SELECT org.owner_id INTO owner_id FROM public.campaigns c JOIN public.organizations org ON org.id=c.organization_id WHERE c.id=o.campaign_id;
 RETURN jsonb_build_object('order_id',o.id,'owner_id',owner_id,'campaign_id',o.campaign_id,'state','VERIFIED','replayed',o.state='VERIFIED');
END $f$;
CREATE FUNCTION public.gm_grow_order_status(p_owner uuid,p_order uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SET search_path='' AS $f$
DECLARE o public.payment_orders%ROWTYPE; activated boolean;
BEGIN
 SELECT po.* INTO o FROM public.payment_orders po JOIN public.campaigns c ON c.id=po.campaign_id JOIN public.organizations org ON org.id=c.organization_id WHERE po.id=p_order AND org.owner_id=p_owner AND po.grow_request_id IS NOT NULL;
 IF NOT FOUND THEN RAISE EXCEPTION 'Order unavailable' USING errcode='42501'; END IF;
 SELECT EXISTS(SELECT 1 FROM public.gm_paid_redemptions WHERE order_id=o.id) INTO activated;
 RETURN jsonb_build_object('order_id',o.id,'state',o.state,'amount_agorot',o.amount_agorot,'plan_code',o.plan_code,'activated',activated,'checkout_url',CASE WHEN o.state='PENDING' THEN o.grow_checkout_url ELSE NULL END);
END $f$;
REVOKE ALL ON FUNCTION public.gm_prepare_grow_order(uuid,uuid,uuid,text,boolean),public.gm_bind_grow_link(uuid,uuid,uuid,text,text),public.gm_accept_grow_payment(uuid,text,text,integer,text),public.gm_grow_order_status(uuid,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.gm_prepare_grow_order(uuid,uuid,uuid,text,boolean),public.gm_bind_grow_link(uuid,uuid,uuid,text,text),public.gm_accept_grow_payment(uuid,text,text,integer,text),public.gm_grow_order_status(uuid,uuid) TO service_role;

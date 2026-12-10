-- S45 additive to deployed S44 (39 migrations). Never replay S43/S44.
CREATE FUNCTION public.gm_s45_permissions_valid(p_role text,p_group uuid,p_permissions text[]) RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path='' AS $$
 SELECT coalesce(p_role IN ('manager','guide','viewer') AND cardinality(p_permissions) BETWEEN 1 AND 6 AND array_position(p_permissions,NULL) IS NULL AND 'read'=ANY(p_permissions) AND p_permissions <@ ARRAY['read','review','studio','coach','missions','participants']::text[] AND (p_role<>'viewer' OR p_permissions=ARRAY['read']) AND (p_role<>'guide' OR p_group IS NOT NULL) AND (p_group IS NULL OR NOT(p_permissions && ARRAY['coach','missions','participants']::text[])) AND (p_role='manager' OR NOT(p_permissions && ARRAY['missions','participants']::text[])),false)
$$;
ALTER TABLE public.gm_campaign_staff DROP CONSTRAINT gm_campaign_staff_permissions_check;
ALTER TABLE public.gm_campaign_staff ADD CONSTRAINT gm_campaign_staff_permissions_check CHECK(public.gm_s45_permissions_valid(role,group_id,permissions));
-- Expired legacy invitations are retained; the same validation is applied when accepting.
DO $$ DECLARE s text; f regprocedure; anchor text; replacement text; BEGIN
 FOR f,anchor,replacement IN VALUES
 ('public.gm_s42_scope(uuid,uuid,text)'::regprocedure,$a$p_permission NOT IN ('read','review','studio','coach')$a$,$a$p_permission NOT IN ('read','review','studio','coach','missions','participants')$a$),
 ('public.gm_s42_team(uuid,text,uuid,jsonb)'::regprocedure,$a$role_name IS NULL OR role_name NOT IN ('manager','guide','viewer') OR NOT ('read'=ANY(perms)) OR NOT (perms <@ ARRAY['read','review','studio','coach']::text[]) OR (role_name='viewer' AND perms<>ARRAY['read']) OR (role_name='guide' AND g IS NULL)$a$,$a$NOT public.gm_s45_permissions_valid(role_name,g,perms)$a$),
 ('public.gm_s42_team(uuid,text,uuid,jsonb)'::regprocedure,$a$OR public.gm_s42_owner(p_actor,i.campaign_id) THEN$a$,$a$OR public.gm_s42_owner(p_actor,i.campaign_id) OR NOT public.gm_s45_permissions_valid(i.role,i.group_id,i.permissions) THEN$a$),
 ('public.gm_s44_team_update(uuid,uuid,uuid,text,uuid,text[])'::regprocedure,$a$p_role IS NULL OR p_role NOT IN ('manager','guide','viewer') OR p_permissions IS NULL OR array_position(p_permissions,NULL) IS NOT NULL OR NOT ('read'=ANY(perms)) OR NOT (perms <@ ARRAY['read','review','studio','coach']::text[]) OR (p_role='viewer' AND perms<>ARRAY['read']) OR (p_role='guide' AND p_group IS NULL)$a$,$a$NOT public.gm_s45_permissions_valid(p_role,p_group,p_permissions)$a$),
 ('public.gm_s42_queue(uuid,uuid,timestamptz,uuid)'::regprocedure,$a$scope:=public.gm_s42_scope(p_actor,p_campaign,'read');$a$,$a$scope:=public.gm_s42_scope(p_actor,p_campaign,'review');$a$)
 LOOP s:=pg_get_functiondef(f);IF (length(s)-length(replace(s,anchor,'')))/length(anchor)<>1 THEN RAISE EXCEPTION 'S45 source drift: %',f;END IF;EXECUTE replace(s,anchor,replacement);END LOOP;
END $$;
CREATE FUNCTION public.gm_s45_manage_allowed(p_actor uuid,p_campaign uuid,p_permission text) RETURNS boolean LANGUAGE plpgsql SET search_path='' AS $$
DECLARE s jsonb;
BEGIN
 IF p_permission NOT IN ('missions','participants') THEN RETURN false;END IF;
 s:=public.gm_s42_scope(p_actor,p_campaign,p_permission);RETURN s->>'role' IN ('owner','manager') AND s->>'group_id' IS NULL;
EXCEPTION WHEN insufficient_privilege THEN RETURN false;
END $$;
DO $$ DECLARE s text; f regprocedure; anchor text:='WHERE c.id=p_campaign AND o.owner_id=p_owner'; permission text; BEGIN
 FOR f,permission IN VALUES ('public.gm_save_mission_s39(uuid,uuid,uuid,integer,jsonb)'::regprocedure,'missions'),('public.gm_admin_assign_group(uuid,uuid,uuid,uuid)'::regprocedure,'participants') LOOP
 s:=pg_get_functiondef(f);IF (length(s)-length(replace(s,anchor,'')))/length(anchor)<>1 THEN RAISE EXCEPTION 'S45 management source drift: %',f;END IF;EXECUTE replace(s,anchor,format('WHERE c.id=p_campaign AND public.gm_s45_manage_allowed(p_owner,p_campaign,%L)',permission));END LOOP;
END $$;
CREATE FUNCTION public.gm_s45_team_dashboard(p_actor uuid,p_campaign uuid) RETURNS jsonb LANGUAGE plpgsql SET search_path='' AS $$
DECLARE sc jsonb;g uuid;c public.campaigns%ROWTYPE;r public.campaign_runs%ROWTYPE;
BEGIN
 sc:=public.gm_s42_scope(p_actor,p_campaign,'read');g:=(sc->>'group_id')::uuid;
 SELECT * INTO c FROM public.campaigns WHERE id=p_campaign;SELECT * INTO r FROM public.campaign_runs WHERE campaign_id=c.id ORDER BY created_at DESC,id DESC LIMIT 1;
 RETURN jsonb_build_object('id',c.id,'name',c.name,'slug',c.slug,'role',sc->>'role','group_id',g,'status',c.status,'starts_at',r.starts_at,'ends_at',r.ends_at,'permissions',CASE WHEN sc->>'role'='owner' THEN '["read","review","studio","coach","missions","participants"]'::jsonb ELSE (SELECT to_jsonb(permissions) FROM public.gm_campaign_staff WHERE campaign_id=c.id AND user_id=p_actor AND active) END,'participants',(SELECT count(*) FROM public.participations a JOIN public.participant_profiles p ON p.id=a.profile_id AND p.campaign_id=a.campaign_id WHERE a.run_id=r.id AND (g IS NULL OR p.group_id=g)),'pending',(SELECT count(*) FROM public.submissions s JOIN public.participant_profiles p ON p.id=s.profile_id AND p.campaign_id=s.campaign_id WHERE s.run_id=r.id AND s.status='PENDING' AND (g IS NULL OR p.group_id=g)),'impact',(SELECT coalesce(jsonb_object_agg(unit,total),'{}') FROM (SELECT unit,sum(amount) total FROM public.impact_ledger WHERE run_id=r.id AND (g IS NULL OR group_id=g) GROUP BY unit) x),'points',(SELECT coalesce(sum(amount),0) FROM public.gm_effective_score_ledger WHERE run_id=r.id AND (g IS NULL OR group_id=g)));
END $$;
CREATE FUNCTION public.gm_s45_team_participants(p_actor uuid,p_campaign uuid,p_before timestamptz,p_before_id uuid) RETURNS jsonb LANGUAGE plpgsql SET search_path='' AS $$
DECLARE sc jsonb;g uuid;
BEGIN
 sc:=public.gm_s42_scope(p_actor,p_campaign,'read');g:=(sc->>'group_id')::uuid;
 IF sc->>'role'<>'owner' AND NOT EXISTS(SELECT 1 FROM public.gm_campaign_staff WHERE campaign_id=p_campaign AND user_id=p_actor AND active AND permissions && ARRAY['review','participants']::text[]) THEN RAISE EXCEPTION 'Forbidden' USING errcode='42501';END IF;
 IF (p_before IS NULL)<>(p_before_id IS NULL) THEN RAISE EXCEPTION 'Invalid cursor' USING errcode='22023';END IF;
 RETURN (SELECT coalesce(jsonb_agg(to_jsonb(q) ORDER BY q.created_at DESC,q.id DESC),'[]') FROM (SELECT p.id,p.alias,p.group_id,p.created_at FROM public.participant_profiles p WHERE p.campaign_id=p_campaign AND p.archived_at IS NULL AND (g IS NULL OR p.group_id=g) AND (p_before IS NULL OR (p.created_at,p.id)<(p_before,p_before_id)) ORDER BY p.created_at DESC,p.id DESC LIMIT 50) q);
END $$;
CREATE FUNCTION public.gm_s45_team_missions(p_actor uuid,p_campaign uuid) RETURNS jsonb LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
 PERFORM public.gm_s42_scope(p_actor,p_campaign,'read');
 RETURN (SELECT coalesce(jsonb_agg(to_jsonb(q) ORDER BY q.created_at,q.id),'[]') FROM (SELECT id,title,description,activity_key,task_kind,version,impact_unit,step_size,points_per_step,entries_per_step,field_schema,verify_mode,is_active,repeat_mode,daily_limit,scheduled_from,is_special,created_at FROM public.missions WHERE campaign_id=p_campaign ORDER BY created_at,id LIMIT 100) q);
END $$;
CREATE FUNCTION public.gm_s45_control_campaign(p_actor uuid,p_campaign uuid) RETURNS jsonb LANGUAGE plpgsql SET search_path='' AS $$
DECLARE c public.campaigns%ROWTYPE;r public.campaign_runs%ROWTYPE;
BEGIN
 PERFORM 1 FROM public.gm_platform_operators WHERE user_id=p_actor AND active FOR SHARE;IF NOT FOUND THEN RAISE EXCEPTION 'Forbidden' USING errcode='42501';END IF;
 SELECT * INTO c FROM public.campaigns WHERE id=p_campaign;IF NOT FOUND THEN RAISE EXCEPTION 'Campaign unavailable' USING errcode='42501';END IF;
 SELECT * INTO r FROM public.campaign_runs WHERE campaign_id=c.id ORDER BY created_at DESC,id DESC LIMIT 1;
 RETURN jsonb_build_object('id',c.id,'name',c.name,'slug',c.slug,'status',c.status,'plan_code',c.plan_code,'org_kind',c.org_kind,'run_id',r.id,'ends_at',r.ends_at,'deadline_at',r.entitlement_deadline_at,'capacity',r.participant_limit,'pending',(SELECT count(*) FROM public.submissions WHERE campaign_id=c.id AND status='PENDING'),'staff',(SELECT count(*) FROM public.gm_campaign_staff WHERE campaign_id=c.id AND active),'paid_agorot',(SELECT coalesce(sum(amount_agorot),0) FROM public.payment_orders WHERE campaign_id=c.id AND state='VERIFIED'),'ai_requests',(SELECT count(*) FROM public.gm_studio_usage WHERE campaign_id=c.id));
END $$;
CREATE FUNCTION public.gm_s45_control_extend(p_actor uuid,p_campaign uuid,p_end timestamptz,p_reason text) RETURNS jsonb LANGUAGE plpgsql SET search_path='' AS $$
DECLARE c public.campaigns%ROWTYPE;r public.campaign_runs%ROWTYPE;
BEGIN
 PERFORM 1 FROM public.gm_platform_operators WHERE user_id=p_actor AND active FOR SHARE;IF NOT FOUND THEN RAISE EXCEPTION 'Forbidden' USING errcode='42501';END IF;
 IF p_end IS NULL OR p_reason IS NULL OR length(btrim(p_reason)) NOT BETWEEN 5 AND 300 THEN RAISE EXCEPTION 'Invalid extension' USING errcode='22023';END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('givemitz:campaign:'||p_campaign::text,16016));
 SELECT * INTO c FROM public.campaigns WHERE id=p_campaign FOR UPDATE;IF NOT FOUND OR c.status<>'LIVE' THEN RAISE EXCEPTION 'Campaign unavailable' USING errcode='42501';END IF;
 SELECT * INTO r FROM public.campaign_runs WHERE campaign_id=c.id ORDER BY created_at DESC,id DESC LIMIT 1 FOR UPDATE;
 IF NOT FOUND OR r.status<>'ACTIVE' OR r.entitlement_kind<>'PAID' OR r.entitlement_deadline_at IS NULL OR p_end<=greatest(r.ends_at,clock_timestamp()) OR p_end>r.entitlement_deadline_at THEN RAISE EXCEPTION 'Extension exceeds entitlement' USING errcode='23514';END IF;
 UPDATE public.campaign_runs SET ends_at=p_end,scheduled_end_at=p_end WHERE id=r.id;
 UPDATE public.gm_public_snapshot_jobs SET next_due_at=clock_timestamp(),config_hash=NULL,published_at=NULL,updated_at=clock_timestamp() WHERE campaign_id=c.id;
 INSERT INTO public.gm_operator_audit(actor_id,action,metadata) VALUES(p_actor,'campaign.extended',jsonb_build_object('campaign_id',c.id,'run_id',r.id,'old_end',r.ends_at,'new_end',p_end,'reason',btrim(p_reason)));
 RETURN jsonb_build_object('run_id',r.id,'ends_at',p_end,'deadline_at',r.entitlement_deadline_at);
END $$;
REVOKE ALL ON FUNCTION public.gm_s45_permissions_valid(text,uuid,text[]),public.gm_s45_manage_allowed(uuid,uuid,text),public.gm_s45_team_dashboard(uuid,uuid),public.gm_s45_team_participants(uuid,uuid,timestamptz,uuid),public.gm_s45_team_missions(uuid,uuid),public.gm_s45_control_campaign(uuid,uuid),public.gm_s45_control_extend(uuid,uuid,timestamptz,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.gm_s45_permissions_valid(text,uuid,text[]),public.gm_s45_manage_allowed(uuid,uuid,text),public.gm_s45_team_dashboard(uuid,uuid),public.gm_s45_team_participants(uuid,uuid,timestamptz,uuid),public.gm_s45_team_missions(uuid,uuid),public.gm_s45_control_campaign(uuid,uuid),public.gm_s45_control_extend(uuid,uuid,timestamptz,text) TO service_role;

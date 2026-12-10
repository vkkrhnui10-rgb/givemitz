-- S42 additive team/control foundation; apply only after transaction QA.
CREATE TABLE public.gm_campaign_staff (
 campaign_id uuid NOT NULL REFERENCES public.campaigns(id) ON DELETE CASCADE,
 user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
 role text NOT NULL CHECK(role IN ('manager','guide','viewer')),
 group_id uuid, permissions text[] NOT NULL,
 active boolean NOT NULL DEFAULT true, created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(campaign_id,user_id), FOREIGN KEY(group_id,campaign_id) REFERENCES public.campaign_groups(id,campaign_id) ON DELETE RESTRICT,
 CHECK(cardinality(permissions) BETWEEN 1 AND 4 AND permissions <@ ARRAY['read','review','studio','coach']::text[]),
 CHECK(role<>'viewer' OR permissions=ARRAY['read']::text[]),
 CHECK(role<>'guide' OR group_id IS NOT NULL)
);
CREATE TABLE public.gm_staff_invites (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), campaign_id uuid NOT NULL REFERENCES public.campaigns(id) ON DELETE CASCADE,
 email text NOT NULL CHECK(length(email) BETWEEN 3 AND 254), token_hash text NOT NULL UNIQUE CHECK(token_hash ~ '^[a-f0-9]{64}$'),
 role text NOT NULL CHECK(role IN ('manager','guide','viewer')), group_id uuid, permissions text[] NOT NULL,
 expires_at timestamptz NOT NULL DEFAULT now()+interval '48 hours', consumed_at timestamptz, revoked_at timestamptz,
 FOREIGN KEY(group_id,campaign_id) REFERENCES public.campaign_groups(id,campaign_id) ON DELETE RESTRICT
);
CREATE TABLE public.gm_platform_operators (user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE RESTRICT, active boolean NOT NULL DEFAULT true);
CREATE TABLE public.gm_coach_progress (campaign_id uuid NOT NULL REFERENCES public.campaigns(id) ON DELETE CASCADE, task_key text NOT NULL CHECK(task_key ~ '^[a-z0-9_-]{1,80}$'), completed boolean NOT NULL, updated_by uuid NOT NULL REFERENCES auth.users(id), updated_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(campaign_id,task_key));
CREATE TABLE public.gm_operator_audit (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), actor_id uuid NOT NULL REFERENCES auth.users(id), action text NOT NULL, metadata jsonb NOT NULL, created_at timestamptz NOT NULL DEFAULT now());
ALTER TABLE public.gm_operator_audit ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.gm_operator_audit FROM PUBLIC,anon,authenticated;
GRANT SELECT,INSERT ON public.gm_operator_audit TO service_role;
CREATE TABLE public.gm_platform_settings (key text PRIMARY KEY CHECK(key IN ('studio_enabled','studio_campaign_limit','studio_model')), value jsonb NOT NULL, updated_by uuid NOT NULL REFERENCES auth.users(id), updated_at timestamptz NOT NULL DEFAULT now());
ALTER TABLE public.gm_campaign_staff ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.gm_staff_invites ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.gm_platform_operators ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.gm_coach_progress ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.gm_platform_settings ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.gm_campaign_staff,public.gm_staff_invites,public.gm_platform_operators,public.gm_coach_progress,public.gm_platform_settings FROM PUBLIC,anon,authenticated;
GRANT SELECT,INSERT,UPDATE,DELETE ON public.gm_campaign_staff,public.gm_staff_invites,public.gm_coach_progress,public.gm_platform_settings TO service_role;
GRANT SELECT ON public.gm_platform_operators TO service_role;
CREATE FUNCTION public.gm_s42_owner(p_actor uuid,p_campaign uuid) RETURNS boolean LANGUAGE sql STABLE SET search_path='' AS $$ SELECT EXISTS(SELECT 1 FROM public.campaigns c JOIN public.organizations o ON o.id=c.organization_id WHERE c.id=p_campaign AND o.owner_id=p_actor) $$;
CREATE FUNCTION public.gm_s42_scope(p_actor uuid,p_campaign uuid,p_permission text) RETURNS jsonb LANGUAGE plpgsql SET search_path='' AS $$
DECLARE s public.gm_campaign_staff%ROWTYPE;
BEGIN
 IF p_permission NOT IN ('read','review','studio','coach') THEN RAISE EXCEPTION 'Forbidden' USING errcode='42501'; END IF;
 IF public.gm_s42_owner(p_actor,p_campaign) THEN RETURN '{"role":"owner","group_id":null}'::jsonb; END IF;
 SELECT * INTO s FROM public.gm_campaign_staff WHERE campaign_id=p_campaign AND user_id=p_actor AND active AND p_permission=ANY(permissions) FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Forbidden' USING errcode='42501'; END IF;
 RETURN jsonb_build_object('role',s.role,'group_id',s.group_id);
END $$;
CREATE FUNCTION public.gm_s42_review_allowed(p_actor uuid,p_campaign uuid,p_profile uuid) RETURNS boolean LANGUAGE plpgsql SET search_path='' AS $$
DECLARE scope jsonb; g uuid;
BEGIN
 scope:=public.gm_s42_scope(p_actor,p_campaign,'review');
 SELECT group_id INTO g FROM public.participant_profiles WHERE id=p_profile AND campaign_id=p_campaign FOR UPDATE;
 RETURN FOUND AND coalesce((scope->>'group_id' IS NULL OR g=(scope->>'group_id')::uuid),false);
EXCEPTION WHEN insufficient_privilege THEN RETURN false;
END $$;
-- Preserve the original ledger and audit path, but authorize the actual reviewer.
DO $$ DECLARE s text; a text:='if not exists(select 1 from public.organizations where id=v_org and owner_id=p_owner) then'; b text:='WHERE c.id=v_s.campaign_id AND o.owner_id=p_owner;'; BEGIN
 s:=pg_get_functiondef('public.gm_approve(uuid,uuid)'::regprocedure);
 IF strpos(s,a)=0 THEN RAISE EXCEPTION 'approve source drift'; END IF;
 EXECUTE replace(s,a,'if not public.gm_s42_review_allowed(p_owner,v_s.campaign_id,v_s.profile_id) then');
 s:=pg_get_functiondef('public.gm_reject_submission(uuid,uuid,text)'::regprocedure);
 IF strpos(s,b)=0 THEN RAISE EXCEPTION 'reject source drift'; END IF;
 EXECUTE replace(s,b,'WHERE c.id=v_s.campaign_id AND public.gm_s42_review_allowed(p_owner,v_s.campaign_id,v_s.profile_id);');
END $$;
CREATE FUNCTION public.gm_s42_verified_email(p_user uuid) RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$ SELECT lower(email) FROM auth.users WHERE id=p_user AND email_confirmed_at IS NOT NULL $$;
REVOKE ALL ON FUNCTION public.gm_s42_verified_email(uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.gm_s42_verified_email(uuid) TO service_role;
CREATE FUNCTION public.gm_s42_team(p_actor uuid,p_action text,p_campaign uuid,p_args jsonb) RETURNS jsonb LANGUAGE plpgsql SET search_path='' AS $$
DECLARE i public.gm_staff_invites%ROWTYPE; scope jsonb; g uuid; role_name text; perms text[]; target uuid; org uuid; verified_email text; result jsonb;
BEGIN
 IF p_actor IS NULL OR jsonb_typeof(p_args) IS DISTINCT FROM 'object' OR octet_length(p_args::text)>8000 THEN RAISE EXCEPTION 'Invalid request' USING errcode='22023'; END IF;
 IF p_action='accept' THEN
  verified_email:=public.gm_s42_verified_email(p_actor);
  SELECT campaign_id INTO target FROM public.gm_staff_invites WHERE token_hash=p_args->>'token_hash';
  PERFORM 1 FROM public.campaigns WHERE id=target FOR UPDATE;
  SELECT * INTO i FROM public.gm_staff_invites WHERE token_hash=p_args->>'token_hash' FOR UPDATE;
  IF NOT FOUND OR verified_email IS NULL OR i.email IS DISTINCT FROM verified_email OR i.revoked_at IS NOT NULL OR i.consumed_at IS NOT NULL OR i.expires_at<=now() OR public.gm_s42_owner(p_actor,i.campaign_id) THEN RAISE EXCEPTION 'Invite unavailable' USING errcode='42501'; END IF;
  INSERT INTO public.gm_campaign_staff(campaign_id,user_id,role,group_id,permissions) VALUES(i.campaign_id,p_actor,i.role,i.group_id,i.permissions) ON CONFLICT(campaign_id,user_id) DO UPDATE SET role=excluded.role,group_id=excluded.group_id,permissions=excluded.permissions,active=true;
  UPDATE public.gm_staff_invites SET consumed_at=clock_timestamp() WHERE id=i.id;
  SELECT organization_id INTO org FROM public.campaigns WHERE id=i.campaign_id;
  INSERT INTO public.audit_events(organization_id,campaign_id,actor_id,action,subject_id) VALUES(org,i.campaign_id,p_actor,'team.accepted',p_actor);
  RETURN jsonb_build_object('campaign_id',i.campaign_id,'role',i.role);
 END IF;
 IF p_action='my-campaigns' THEN
  RETURN (SELECT coalesce(jsonb_agg(jsonb_build_object('id',c.id,'name',c.name,'slug',c.slug,'role',s.role,'permissions',s.permissions,'group_id',s.group_id) ORDER BY c.created_at DESC),'[]') FROM public.gm_campaign_staff s JOIN public.campaigns c ON c.id=s.campaign_id WHERE s.user_id=p_actor AND s.active);
 END IF;
 IF p_action='scope' THEN RETURN public.gm_s42_scope(p_actor,p_campaign,'read'); END IF;
 IF NOT public.gm_s42_owner(p_actor,p_campaign) THEN RAISE EXCEPTION 'Forbidden' USING errcode='42501'; END IF;
 SELECT organization_id INTO org FROM public.campaigns WHERE id=p_campaign FOR UPDATE;
 IF p_action='list' THEN
  RETURN jsonb_build_object('staff',(SELECT coalesce(jsonb_agg(to_jsonb(s) ORDER BY s.created_at),'[]') FROM public.gm_campaign_staff s WHERE s.campaign_id=p_campaign),'invites',(SELECT coalesce(jsonb_agg(to_jsonb(i)-'token_hash' ORDER BY i.expires_at),'[]') FROM public.gm_staff_invites i WHERE i.campaign_id=p_campaign AND i.consumed_at IS NULL AND i.revoked_at IS NULL AND i.expires_at>now()));
 ELSIF p_action='invite' THEN
  role_name:=p_args->>'role';g:=(p_args->>'group_id')::uuid;
  perms:=ARRAY(SELECT DISTINCT value FROM jsonb_array_elements_text(p_args->'permissions') ORDER BY value);
  IF role_name IS NULL OR role_name NOT IN ('manager','guide','viewer') OR NOT ('read'=ANY(perms)) OR NOT (perms <@ ARRAY['read','review','studio','coach']::text[]) OR (role_name='viewer' AND perms<>ARRAY['read']) OR (role_name='guide' AND g IS NULL) OR (g IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.campaign_groups WHERE id=g AND campaign_id=p_campaign)) OR lower(btrim(p_args->>'email')) !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' THEN RAISE EXCEPTION 'Invalid staff invite' USING errcode='22023'; END IF;
  IF (SELECT count(*) FROM public.gm_campaign_staff WHERE campaign_id=p_campaign AND active)+(SELECT count(*) FROM public.gm_staff_invites WHERE campaign_id=p_campaign AND consumed_at IS NULL AND revoked_at IS NULL AND expires_at>now())>=50 THEN RAISE EXCEPTION 'Team capacity' USING errcode='23514'; END IF;
  INSERT INTO public.gm_staff_invites(campaign_id,email,token_hash,role,group_id,permissions) VALUES(p_campaign,lower(btrim(p_args->>'email')),p_args->>'token_hash',role_name,g,perms) RETURNING * INTO i; target:=i.id;
 ELSIF p_action='revoke' THEN
  target:=(p_args->>'user_id')::uuid; UPDATE public.gm_campaign_staff SET active=false WHERE campaign_id=p_campaign AND user_id=target;
  IF NOT FOUND THEN RAISE EXCEPTION 'Staff unavailable' USING errcode='42501'; END IF;
  UPDATE public.gm_staff_invites SET revoked_at=clock_timestamp() WHERE campaign_id=p_campaign AND email=public.gm_s42_verified_email(target) AND consumed_at IS NULL AND revoked_at IS NULL;
 ELSIF p_action='cancel-invite' THEN
  target:=(p_args->>'invite_id')::uuid; UPDATE public.gm_staff_invites SET revoked_at=clock_timestamp() WHERE id=target AND campaign_id=p_campaign AND consumed_at IS NULL AND revoked_at IS NULL;
  IF NOT FOUND THEN RAISE EXCEPTION 'Invite unavailable' USING errcode='42501'; END IF;
 ELSE RAISE EXCEPTION 'Invalid action' USING errcode='22023'; END IF;
 INSERT INTO public.audit_events(organization_id,campaign_id,actor_id,action,subject_id) VALUES(org,p_campaign,p_actor,'team.'||p_action,target);
 RETURN jsonb_build_object('id',target,'ok',true);
END $$;
CREATE FUNCTION public.gm_s42_queue(p_actor uuid,p_campaign uuid,p_before timestamptz,p_before_id uuid) RETURNS jsonb LANGUAGE plpgsql SET search_path='' AS $$
DECLARE scope jsonb; result jsonb; g uuid;
BEGIN
 scope:=public.gm_s42_scope(p_actor,p_campaign,'read');g:=(scope->>'group_id')::uuid;
 IF (p_before IS NULL)<>(p_before_id IS NULL) THEN RAISE EXCEPTION 'Invalid cursor' USING errcode='22023'; END IF;
 SELECT coalesce(jsonb_agg(to_jsonb(q) ORDER BY q.created_at DESC,q.id DESC),'[]') INTO result FROM (SELECT s.id,s.status,s.quantity,s.answers,s.created_at,m.title mission_title,p.alias participant_alias,p.group_id FROM public.submissions s JOIN public.participant_profiles p ON p.id=s.profile_id AND p.campaign_id=s.campaign_id JOIN public.missions m ON m.id=s.mission_id AND m.campaign_id=s.campaign_id WHERE s.campaign_id=p_campaign AND s.status='PENDING' AND (g IS NULL OR p.group_id=g) AND (p_before IS NULL OR (s.created_at,s.id)<(p_before,p_before_id)) ORDER BY s.created_at DESC,s.id DESC LIMIT 50) q;
 RETURN result;
END $$;
CREATE FUNCTION public.gm_s42_control(p_actor uuid,p_action text,p_args jsonb) RETURNS jsonb LANGUAGE plpgsql SET search_path='' AS $$
DECLARE k text; v jsonb;
BEGIN
 PERFORM 1 FROM public.gm_platform_operators WHERE user_id=p_actor AND active FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Forbidden' USING errcode='42501'; END IF;
 IF p_action='overview' THEN RETURN jsonb_build_object('campaigns',(SELECT count(*) FROM public.campaigns),'active',(SELECT count(*) FROM public.campaigns WHERE status IN ('LIVE','FREE_ACTIVE')),'organizations',(SELECT count(*) FROM public.organizations),'verified_amount_agorot',(SELECT coalesce(sum(amount_agorot),0) FROM public.payment_orders WHERE state='VERIFIED'),'pending_reports',(SELECT count(*) FROM public.submissions WHERE status='PENDING'),'settings',(SELECT coalesce(jsonb_object_agg(key,value),'{}') FROM public.gm_platform_settings));
 ELSIF p_action='campaigns' THEN RETURN (SELECT coalesce(jsonb_agg(to_jsonb(q) ORDER BY q.created_at DESC),'[]') FROM (SELECT id,name,status,plan_code,created_at FROM public.campaigns ORDER BY created_at DESC,id DESC LIMIT 100) q);
 ELSIF p_action='setting' THEN k:=p_args->>'key';v:=p_args->'value';
  IF NOT coalesce((k='studio_enabled' AND jsonb_typeof(v)='boolean') OR (k='studio_campaign_limit' AND jsonb_typeof(v)='number' AND v::text ~ '^[0-9]{1,3}$' AND (v::text)::integer BETWEEN 0 AND 250) OR (k='studio_model' AND v IN ('"gemini"','"openai"')),false) THEN RAISE EXCEPTION 'Invalid setting' USING errcode='22023'; END IF;
  INSERT INTO public.gm_platform_settings(key,value,updated_by) VALUES(k,v,p_actor) ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_by=p_actor,updated_at=clock_timestamp(); INSERT INTO public.gm_operator_audit(actor_id,action,metadata) VALUES(p_actor,'setting.changed',jsonb_build_object('key',k,'value',v)); RETURN jsonb_build_object('ok',true);
 END IF; RAISE EXCEPTION 'Invalid action' USING errcode='22023';
END $$;
CREATE FUNCTION public.gm_s42_coach(p_actor uuid,p_campaign uuid,p_key text DEFAULT NULL,p_done boolean DEFAULT NULL) RETURNS jsonb LANGUAGE plpgsql SET search_path='' AS $$
DECLARE scope jsonb; c public.campaigns%ROWTYPE; g uuid; r public.campaign_runs%ROWTYPE;
BEGIN
 scope:=public.gm_s42_scope(p_actor,p_campaign,'coach');g:=(scope->>'group_id')::uuid;
 IF g IS NOT NULL THEN RAISE EXCEPTION 'Campaign-wide coach forbidden' USING errcode='42501'; END IF;
 SELECT * INTO c FROM public.campaigns WHERE id=p_campaign;
 SELECT * INTO r FROM public.campaign_runs WHERE campaign_id=p_campaign ORDER BY created_at DESC,id DESC LIMIT 1;
 IF p_key IS NOT NULL THEN
  IF p_done IS NULL OR p_key NOT IN ('teaser','team','launch','daily-review','daily-summary','final-push','thank-you') THEN RAISE EXCEPTION 'Invalid checklist task' USING errcode='22023'; END IF;
  INSERT INTO public.gm_coach_progress(campaign_id,task_key,completed,updated_by) VALUES(p_campaign,p_key,p_done,p_actor) ON CONFLICT(campaign_id,task_key) DO UPDATE SET completed=excluded.completed,updated_by=p_actor,updated_at=clock_timestamp();
 END IF;
 RETURN jsonb_build_object('campaign_id',c.id,'name',c.name,'slug',c.slug,'org_kind',c.org_kind,'status',c.status,'competition',c.competition_mode,'starts_at',r.starts_at,'ends_at',r.ends_at,'goal',c.goal_amount,'goal_unit',c.goal_unit,'pending',(SELECT count(*) FROM public.submissions WHERE campaign_id=c.id AND run_id=r.id AND status='PENDING'),'approved',(SELECT count(*) FROM public.submissions WHERE campaign_id=c.id AND run_id=r.id AND status='APPROVED'),'participants',(SELECT count(*) FROM public.participations WHERE run_id=r.id),'impact',(SELECT coalesce(jsonb_object_agg(unit,total),'{}') FROM (SELECT unit,sum(amount) total FROM public.impact_ledger WHERE run_id=r.id GROUP BY unit) x),'completed',(SELECT coalesce(jsonb_object_agg(task_key,completed),'{}') FROM public.gm_coach_progress WHERE campaign_id=c.id));
END $$;
REVOKE ALL ON FUNCTION public.gm_s42_owner(uuid,uuid),public.gm_s42_scope(uuid,uuid,text),public.gm_s42_review_allowed(uuid,uuid,uuid),public.gm_s42_team(uuid,text,uuid,jsonb),public.gm_s42_queue(uuid,uuid,timestamptz,uuid),public.gm_s42_control(uuid,text,jsonb),public.gm_s42_coach(uuid,uuid,text,boolean) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.gm_s42_owner(uuid,uuid),public.gm_s42_scope(uuid,uuid,text),public.gm_s42_review_allowed(uuid,uuid,uuid),public.gm_s42_team(uuid,text,uuid,jsonb),public.gm_s42_queue(uuid,uuid,timestamptz,uuid),public.gm_s42_control(uuid,text,jsonb),public.gm_s42_coach(uuid,uuid,text,boolean) TO service_role;
CREATE TABLE public.gm_studio_usage (campaign_id uuid NOT NULL REFERENCES public.campaigns(id), request_id uuid NOT NULL, actor_id uuid NOT NULL REFERENCES auth.users(id), created_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(campaign_id,request_id));
ALTER TABLE public.gm_studio_usage ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.gm_studio_usage FROM PUBLIC,anon,authenticated;
GRANT SELECT,INSERT ON public.gm_studio_usage TO service_role;
CREATE INDEX gm_studio_usage_date ON public.gm_studio_usage(campaign_id,created_at);
CREATE FUNCTION public.gm_s43_studio(p_actor uuid,p_campaign uuid,p_request uuid DEFAULT NULL) RETURNS jsonb LANGUAGE plpgsql SET search_path='' AS $$
DECLARE s jsonb;g uuid;c public.campaigns%ROWTYPE;r public.campaign_runs%ROWTYPE;lim integer;used integer;provider text;
BEGIN
 SELECT * INTO c FROM public.campaigns WHERE id=p_campaign FOR UPDATE;
 s:=public.gm_s42_scope(p_actor,p_campaign,'studio');g:=(s->>'group_id')::uuid;
 SELECT * INTO r FROM public.campaign_runs WHERE campaign_id=p_campaign ORDER BY created_at DESC,id DESC LIMIT 1;
 IF p_request IS NOT NULL THEN
  IF NOT coalesce((SELECT value='true'::jsonb FROM public.gm_platform_settings WHERE key='studio_enabled'),false) THEN RAISE EXCEPTION 'AI disabled' USING errcode='P2301'; END IF;
  lim:=least(CASE c.plan_code WHEN 'regular' THEN 100 WHEN 'extended' THEN 250 ELSE 5 END,coalesce((SELECT (value::text)::integer FROM public.gm_platform_settings WHERE key='studio_campaign_limit'),5));
  SELECT count(*) INTO used FROM public.gm_studio_usage WHERE campaign_id=c.id;
  IF used>=lim OR EXISTS(SELECT 1 FROM public.gm_studio_usage WHERE campaign_id=c.id AND request_id=p_request) THEN RAISE EXCEPTION 'AI quota or replay' USING errcode='23514'; END IF;
  INSERT INTO public.gm_studio_usage(campaign_id,request_id,actor_id) VALUES(c.id,p_request,p_actor);
 END IF;
 provider:=coalesce((SELECT value#>>'{}' FROM public.gm_platform_settings WHERE key='studio_model'),'gemini');
 RETURN jsonb_build_object('campaign_id',c.id,'name',c.name,'slug',c.slug,'org_kind',c.org_kind,'status',c.status,'competition',c.competition_mode,'starts_at',r.starts_at,'ends_at',r.ends_at,'group_scoped',g IS NOT NULL,'goal',CASE WHEN g IS NULL THEN c.goal_amount ELSE NULL END,'goal_unit',CASE WHEN g IS NULL THEN c.goal_unit ELSE NULL END,'participants',(SELECT count(*) FROM public.participations a JOIN public.participant_profiles p ON p.id=a.profile_id AND p.campaign_id=a.campaign_id WHERE a.run_id=r.id AND (g IS NULL OR p.group_id=g)),'impact',(SELECT coalesce(jsonb_object_agg(unit,total),'{}') FROM (SELECT unit,sum(amount) total FROM public.impact_ledger WHERE run_id=r.id AND (g IS NULL OR group_id=g) GROUP BY unit) x),'today_impact',(SELECT coalesce(jsonb_object_agg(unit,total),'{}') FROM (SELECT unit,sum(amount) total FROM public.impact_ledger WHERE run_id=r.id AND (g IS NULL OR group_id=g) AND (created_at AT TIME ZONE c.timezone)::date=(now() AT TIME ZONE c.timezone)::date GROUP BY unit) x),'provider',provider);
END $$;
REVOKE ALL ON FUNCTION public.gm_s43_studio(uuid,uuid,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.gm_s43_studio(uuid,uuid,uuid) TO service_role;

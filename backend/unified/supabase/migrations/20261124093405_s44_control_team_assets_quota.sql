-- Additive S44: operator-only management, explicit team changes, global AI quota.
CREATE TABLE public.gm_studio_assets (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), kind text NOT NULL CHECK(kind IN ('font','tip','message')),
 name text NOT NULL CHECK(length(name) BETWEEN 1 AND 100), spec jsonb NOT NULL CHECK(jsonb_typeof(spec)='object' AND octet_length(spec::text)<=12000),
 active boolean NOT NULL DEFAULT true, version integer NOT NULL DEFAULT 1, updated_by uuid NOT NULL REFERENCES auth.users(id), updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.gm_studio_assets ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.gm_studio_assets FROM PUBLIC,anon,authenticated;
GRANT SELECT,INSERT,UPDATE ON public.gm_studio_assets TO service_role;
CREATE INDEX gm_studio_assets_active ON public.gm_studio_assets(kind,active);
CREATE INDEX gm_studio_usage_global_date ON public.gm_studio_usage(created_at);
ALTER TABLE public.gm_platform_settings DROP CONSTRAINT gm_platform_settings_key_check;
ALTER TABLE public.gm_platform_settings ADD CONSTRAINT gm_platform_settings_key_check CHECK(key IN ('studio_enabled','studio_campaign_limit','studio_model','studio_daily_limit'));
-- Reuse the S43 reservation, preserving campaign limits. Serialize daily reservations across campaigns.
DO $$ DECLARE s text; anchor text:='IF p_request IS NOT NULL THEN'; BEGIN
 s:=pg_get_functiondef('public.gm_s43_studio(uuid,uuid,uuid)'::regprocedure);
 IF (length(s)-length(replace(s,anchor,'')))/length(anchor)<>1 THEN RAISE EXCEPTION 'S43 reservation source drift'; END IF;
 EXECUTE replace(s,anchor,anchor||'
  PERFORM pg_advisory_xact_lock(449931042);
  IF (SELECT count(*) FROM public.gm_studio_usage WHERE created_at>=date_trunc(''day'',now() AT TIME ZONE ''UTC'') AT TIME ZONE ''UTC'')>=coalesce((SELECT (value::text)::integer FROM public.gm_platform_settings WHERE key=''studio_daily_limit''),100) THEN RAISE EXCEPTION ''Platform AI quota'' USING errcode=''23514''; END IF;');
END $$;
CREATE FUNCTION public.gm_s44_team_update(p_actor uuid,p_campaign uuid,p_user uuid,p_role text,p_group uuid,p_permissions text[]) RETURNS jsonb LANGUAGE plpgsql SET search_path='' AS $$
DECLARE old public.gm_campaign_staff%ROWTYPE; org uuid; perms text[];
BEGIN
 IF NOT public.gm_s42_owner(p_actor,p_campaign) THEN RAISE EXCEPTION 'Forbidden' USING errcode='42501'; END IF;
 SELECT organization_id INTO org FROM public.campaigns WHERE id=p_campaign FOR UPDATE;
 SELECT * INTO old FROM public.gm_campaign_staff WHERE campaign_id=p_campaign AND user_id=p_user AND active FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Staff unavailable' USING errcode='42501'; END IF;
 perms:=ARRAY(SELECT DISTINCT x FROM unnest(p_permissions) x ORDER BY x);
 IF p_role IS NULL OR p_role NOT IN ('manager','guide','viewer') OR p_permissions IS NULL OR array_position(p_permissions,NULL) IS NOT NULL OR NOT ('read'=ANY(perms)) OR NOT (perms <@ ARRAY['read','review','studio','coach']::text[]) OR (p_role='viewer' AND perms<>ARRAY['read']) OR (p_role='guide' AND p_group IS NULL) OR (p_group IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.campaign_groups WHERE id=p_group AND campaign_id=p_campaign)) THEN RAISE EXCEPTION 'Invalid role or scope' USING errcode='22023'; END IF;
 UPDATE public.gm_campaign_staff SET role=p_role,group_id=p_group,permissions=perms WHERE campaign_id=p_campaign AND user_id=p_user;
 UPDATE public.gm_staff_invites SET revoked_at=clock_timestamp() WHERE campaign_id=p_campaign AND email=public.gm_s42_verified_email(p_user) AND consumed_at IS NULL AND revoked_at IS NULL;
 INSERT INTO public.audit_events(organization_id,campaign_id,actor_id,action,subject_id) VALUES(org,p_campaign,p_actor,'team.updated',p_user);
 RETURN jsonb_build_object('ok',true,'user_id',p_user,'role',p_role,'group_id',p_group,'permissions',perms);
END $$;
CREATE FUNCTION public.gm_s44_control(p_actor uuid,p_action text,p_args jsonb) RETURNS jsonb LANGUAGE plpgsql SET search_path='' AS $$
DECLARE lim integer; offst integer; result jsonb; k text; v jsonb; a public.gm_studio_assets%ROWTYPE; aid uuid; ver integer; kind_arg text; label_arg text; enabled boolean;
BEGIN
 PERFORM 1 FROM public.gm_platform_operators WHERE user_id=p_actor AND active FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Forbidden' USING errcode='42501'; END IF;
 IF jsonb_typeof(p_args) IS DISTINCT FROM 'object' OR octet_length(p_args::text)>16000 THEN RAISE EXCEPTION 'Invalid request' USING errcode='22023'; END IF;
 lim:=coalesce((p_args->>'limit')::integer,50);offst:=coalesce((p_args->>'offset')::integer,0);
 IF lim NOT BETWEEN 1 AND 100 OR offst NOT BETWEEN 0 AND 100000 THEN RAISE EXCEPTION 'Invalid page' USING errcode='22023'; END IF;
 CASE p_action
 WHEN 'overview' THEN RETURN public.gm_s42_control(p_actor,'overview','{}')||jsonb_build_object('ai_requests_today',(SELECT count(*) FROM public.gm_studio_usage WHERE created_at>=date_trunc('day',now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC'),'ai_daily_limit',coalesce((SELECT (value::text)::integer FROM public.gm_platform_settings WHERE key='studio_daily_limit'),100));
 WHEN 'campaigns-page' THEN SELECT coalesce(jsonb_agg(to_jsonb(q) ORDER BY q.created_at DESC,q.id DESC),'[]') INTO result FROM (SELECT id,organization_id,name,status,plan_code,created_at FROM public.campaigns ORDER BY created_at DESC,id DESC LIMIT lim OFFSET offst) q;
 WHEN 'organizations-page' THEN SELECT coalesce(jsonb_agg(to_jsonb(q) ORDER BY q.created_at DESC,q.id DESC),'[]') INTO result FROM (SELECT id,display_name,created_at,verified_at FROM public.organizations ORDER BY created_at DESC,id DESC LIMIT lim OFFSET offst) q;
 WHEN 'orders-page' THEN SELECT coalesce(jsonb_agg(to_jsonb(q) ORDER BY q.created_at DESC,q.id DESC),'[]') INTO result FROM (SELECT id,campaign_id,plan_code,amount_agorot,state,verified_at,created_at FROM public.payment_orders ORDER BY created_at DESC,id DESC LIMIT lim OFFSET offst) q;
 WHEN 'audit-page' THEN SELECT coalesce(jsonb_agg(to_jsonb(q) ORDER BY q.created_at DESC,q.id DESC),'[]') INTO result FROM (SELECT id,actor_id,action,metadata,created_at FROM public.gm_operator_audit ORDER BY created_at DESC,id DESC LIMIT lim OFFSET offst) q;
 WHEN 'assets-page' THEN SELECT coalesce(jsonb_agg(to_jsonb(q) ORDER BY q.updated_at DESC,q.id DESC),'[]') INTO result FROM (SELECT id,kind,name,spec,active,version,updated_at FROM public.gm_studio_assets ORDER BY updated_at DESC,id DESC LIMIT lim OFFSET offst) q;
 WHEN 'setting' THEN
  k:=p_args->>'key';v:=p_args->'value';
  IF k IS DISTINCT FROM 'studio_daily_limit' THEN RETURN public.gm_s42_control(p_actor,'setting',p_args); END IF;
  IF NOT coalesce(jsonb_typeof(v)='number' AND v::text ~ '^[0-9]{1,4}$' AND (v::text)::integer BETWEEN 0 AND 5000,false) THEN RAISE EXCEPTION 'Invalid daily quota' USING errcode='22023'; END IF;
  PERFORM pg_advisory_xact_lock(449931042);
  INSERT INTO public.gm_platform_settings(key,value,updated_by) VALUES(k,v,p_actor) ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_by=p_actor,updated_at=clock_timestamp();
  INSERT INTO public.gm_operator_audit(actor_id,action,metadata) VALUES(p_actor,'setting.changed',jsonb_build_object('key',k,'value',v));RETURN jsonb_build_object('ok',true);
 WHEN 'asset-save' THEN
  kind_arg:=p_args->>'kind';label_arg:=btrim(p_args->>'name');v:=p_args->'spec';aid:=(p_args->>'id')::uuid;ver:=(p_args->>'version')::integer;enabled:=coalesce((p_args->>'active')::boolean,true);
  IF kind_arg IS NULL OR kind_arg NOT IN ('font','tip','message') OR label_arg IS NULL OR length(label_arg) NOT BETWEEN 1 AND 100 OR jsonb_typeof(v) IS DISTINCT FROM 'object' THEN RAISE EXCEPTION 'Invalid asset' USING errcode='22023'; END IF;
  IF kind_arg='font' THEN
   -- Registry only: operator supplies an already licensed, locally hosted WOFF2 file with SHA-256. No remote arbitrary URL.
   IF NOT coalesce(v->>'path' ~ '^/studio-fonts/[a-zA-Z0-9_-]{1,100}\.woff2$' AND v->>'sha256' ~ '^[a-f0-9]{64}$' AND length(v->>'license') BETWEEN 3 AND 500 AND v->'redistribution_approved'='true'::jsonb AND v->>'family' ~ '^[A-Za-z0-9_-]{1,60}$',false) THEN RAISE EXCEPTION 'Invalid font metadata' USING errcode='22023'; END IF;
   v:=jsonb_build_object('path',v->>'path','sha256',v->>'sha256','license',v->>'license','redistribution_approved',true,'family',v->>'family');
  ELSE
   IF NOT coalesce(v->>'org_kind' IN ('youth','school','community','nonprofit','other','all') AND length(v->>'text') BETWEEN 1 AND 800,false) THEN RAISE EXCEPTION 'Invalid content' USING errcode='22023'; END IF;
   v:=jsonb_build_object('org_kind',v->>'org_kind','text',v->>'text');
  END IF;
  IF aid IS NULL THEN INSERT INTO public.gm_studio_assets(kind,name,spec,active,updated_by) VALUES(kind_arg,label_arg,v,enabled,p_actor) RETURNING * INTO a;
  ELSE UPDATE public.gm_studio_assets SET name=label_arg,spec=v,active=enabled,version=version+1,updated_by=p_actor,updated_at=clock_timestamp() WHERE id=aid AND kind=kind_arg AND version=ver RETURNING * INTO a; IF NOT FOUND THEN RAISE EXCEPTION 'Asset version conflict' USING errcode='23514';END IF; END IF;
  INSERT INTO public.gm_operator_audit(actor_id,action,metadata) VALUES(p_actor,'asset.saved',jsonb_build_object('id',a.id,'kind',a.kind,'version',a.version,'active',a.active));RETURN jsonb_build_object('id',a.id,'version',a.version);
 ELSE RAISE EXCEPTION 'Invalid action' USING errcode='22023';
 END CASE;
 RETURN jsonb_build_object('items',result,'next_offset',CASE WHEN jsonb_array_length(result)=lim THEN offst+lim ELSE NULL END);
END $$;
CREATE FUNCTION public.gm_s44_assets(p_actor uuid,p_campaign uuid) RETURNS jsonb LANGUAGE plpgsql SET search_path='' AS $$
DECLARE k text;
BEGIN
 PERFORM public.gm_s42_scope(p_actor,p_campaign,'studio');SELECT org_kind INTO k FROM public.campaigns WHERE id=p_campaign;
 RETURN (SELECT coalesce(jsonb_agg(jsonb_build_object('id',id,'kind',kind,'name',name,'spec',spec,'version',version) ORDER BY kind,name,id),'[]') FROM (SELECT * FROM public.gm_studio_assets WHERE active AND (kind='font' OR spec->>'org_kind' IN (k,'all')) ORDER BY kind,name,id LIMIT 100) x);
END $$;
REVOKE ALL ON FUNCTION public.gm_s44_control(uuid,text,jsonb),public.gm_s44_team_update(uuid,uuid,uuid,text,uuid,text[]),public.gm_s44_assets(uuid,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.gm_s44_control(uuid,text,jsonb),public.gm_s44_team_update(uuid,uuid,uuid,text,uuid,text[]),public.gm_s44_assets(uuid,uuid) TO service_role;

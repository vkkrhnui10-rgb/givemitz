-- S50: narrow delegated authorization. Never enable OAuth merely by applying this migration.
CREATE SCHEMA IF NOT EXISTS gm_internal;
REVOKE ALL ON SCHEMA gm_internal FROM PUBLIC,anon,authenticated;
GRANT USAGE ON SCHEMA gm_internal TO service_role;
-- Narrow definer bridge: check consent/session only, no auth rows or secrets returned.
CREATE FUNCTION gm_internal.mcp_session_ok(p_actor uuid,p_client uuid,p_session uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT EXISTS(SELECT 1 FROM auth.sessions s JOIN auth.users u ON u.id=s.user_id
 JOIN auth.oauth_clients c ON c.id=s.oauth_client_id
 WHERE s.id=p_session AND s.user_id=p_actor AND s.oauth_client_id=p_client
 AND (s.not_after IS NULL OR s.not_after>statement_timestamp()) AND u.email_confirmed_at IS NOT NULL
 AND (u.banned_until IS NULL OR u.banned_until<=statement_timestamp()) AND c.deleted_at IS NULL
 AND EXISTS(SELECT 1 FROM auth.oauth_consents a WHERE a.user_id=s.user_id AND a.client_id=c.id AND a.revoked_at IS NULL))
$$;
REVOKE ALL ON FUNCTION gm_internal.mcp_session_ok(uuid,uuid,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION gm_internal.mcp_session_ok(uuid,uuid,uuid) TO service_role;
CREATE FUNCTION public.gm_s50_mcp_read(p_actor uuid,p_client uuid,p_session uuid,p_action text,p_campaign uuid DEFAULT NULL) RETURNS jsonb
LANGUAGE plpgsql SET search_path='' AS $$
DECLARE d jsonb;
BEGIN
 IF NOT public.gm_s46_actor_allowed(p_actor) OR NOT gm_internal.mcp_session_ok(p_actor,p_client,p_session) THEN RAISE EXCEPTION 'Forbidden' USING errcode='42501'; END IF;
 IF p_action='authorize' AND p_campaign IS NULL THEN RETURN '{"ok":true}'::jsonb; END IF;
 IF p_action='list' AND p_campaign IS NULL THEN
  RETURN (SELECT coalesce(jsonb_agg(to_jsonb(q) ORDER BY q.created_at DESC,q.id),'[]') FROM (
   SELECT c.id,c.name,c.status,c.created_at,CASE WHEN o.owner_id=p_actor THEN 'owner' ELSE s.role END AS role
   FROM public.campaigns c JOIN public.organizations o ON o.id=c.organization_id
   LEFT JOIN public.gm_campaign_staff s ON s.campaign_id=c.id AND s.user_id=p_actor AND s.active AND 'read'=ANY(s.permissions)
   WHERE o.owner_id=p_actor OR s.user_id IS NOT NULL ORDER BY c.created_at DESC,c.id LIMIT 100) q);
 END IF;
 IF p_action='summary' AND p_campaign IS NOT NULL THEN
  d:=public.gm_s45_team_dashboard(p_actor,p_campaign);
  RETURN jsonb_build_object('campaign_id',d->'id','name',d->'name','status',d->'status','role',d->'role','group_scoped',d->>'group_id' IS NOT NULL,'participants',d->'participants','pending',d->'pending','impact',d->'impact','points',d->'points','starts_at',d->'starts_at','ends_at',d->'ends_at');
 END IF;
 IF p_action='draft' AND p_campaign IS NOT NULL THEN
  d:=public.gm_s43_studio(p_actor,p_campaign,NULL);
  RETURN jsonb_build_object('campaign_id',d->'campaign_id','name',d->'name','org_kind',d->'org_kind','status',d->'status','starts_at',d->'starts_at','ends_at',d->'ends_at','group_scoped',d->'group_scoped','goal',d->'goal','goal_unit',d->'goal_unit','participants',d->'participants','impact',d->'impact','today_impact',d->'today_impact');
 END IF;
 RAISE EXCEPTION 'Invalid MCP action' USING errcode='22023';
END $$;
REVOKE ALL ON FUNCTION public.gm_s50_mcp_read(uuid,uuid,uuid,text,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.gm_s50_mcp_read(uuid,uuid,uuid,text,uuid) TO service_role;

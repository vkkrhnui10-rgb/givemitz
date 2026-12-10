-- S37 owner-only campaign branding and safe name privacy configuration.
-- No untrusted remote image URLs. Media requires a separate verified asset pipeline.
ALTER TABLE public.campaigns
  ADD COLUMN description text NOT NULL DEFAULT '',
  ADD COLUMN name_privacy text NOT NULL DEFAULT 'hidden',
  ADD COLUMN config_revision integer NOT NULL DEFAULT 1;
ALTER TABLE public.campaigns ADD CONSTRAINT gm_campaign_description_limit
  CHECK (char_length(description)<=1500);
ALTER TABLE public.campaigns ADD CONSTRAINT gm_campaign_name_privacy
  CHECK (name_privacy IN ('full','initials','hidden'));
ALTER TABLE public.campaigns ADD CONSTRAINT gm_campaign_config_revision
  CHECK (config_revision>=1);
-- Keep the historical theme IDs valid for existing campaigns.
ALTER TABLE public.campaigns DROP CONSTRAINT campaigns_theme_key_check;
ALTER TABLE public.campaigns ADD CONSTRAINT campaigns_theme_key_check
  CHECK (theme_key IN ('midnight','mint','sunrise',
     'branch','happy','night','luxury','garden','blank'));
ALTER TABLE public.campaigns DROP CONSTRAINT campaigns_org_kind_check;
ALTER TABLE public.campaigns ADD CONSTRAINT campaigns_org_kind_check
  CHECK (org_kind IN ('youth','school','community','nonprofit','other','family'));

-- Existing wizard must allow the new values; refuse to patch an unknown version.
DO $patch$
DECLARE src text;
BEGIN
 src:=pg_get_functiondef('public.gm_create_campaign(uuid,jsonb)'::regprocedure);
 IF md5(src)<>'0aae0e5e42b14f00e022b30adef739b2' OR
    (length(src)-length(replace(src,$a$v_kind not in('youth','school','community','nonprofit','other')$a$,'')))<>
    length($a$v_kind not in('youth','school','community','nonprofit','other')$a$) OR
    (length(src)-length(replace(src,$a$v_theme not in('midnight','mint','sunrise')$a$,'')))<>
    length($a$v_theme not in('midnight','mint','sunrise')$a$) THEN
  RAISE EXCEPTION 'S37_CREATE_CAMPAIGN_VERSION_DRIFT' USING errcode='55000';END IF;
 src:=replace(src,$a$v_kind not in('youth','school','community','nonprofit','other')$a$,
                  $a$v_kind not in('youth','school','community','nonprofit','other','family')$a$);
 src:=replace(src,$a$v_theme not in('midnight','mint','sunrise')$a$,
                  $a$v_theme not in('midnight','mint','sunrise','branch','happy','night','luxury','garden','blank')$a$);
 EXECUTE src;
END $patch$;
REVOKE ALL ON FUNCTION public.gm_create_campaign(uuid,jsonb) FROM PUBLIC,anon,authenticated;

CREATE OR REPLACE FUNCTION public.gm_update_campaign_brand(
 p_owner uuid,p_campaign uuid,p_expected_revision integer,p_patch jsonb
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE c public.campaigns%ROWTYPE;v_name text;v_description text;v_theme text;
 v_privacy text;v_diff boolean;v_revision integer;
BEGIN
 IF p_owner IS NULL OR p_campaign IS NULL OR p_expected_revision IS NULL OR
   p_expected_revision<1 OR p_patch IS NULL OR jsonb_typeof(p_patch)<>'object' OR
   octet_length(p_patch::text)>2500 OR
   (SELECT count(*) FROM jsonb_object_keys(p_patch)) NOT BETWEEN 1 AND 4 OR
   EXISTS(SELECT 1 FROM jsonb_object_keys(p_patch) k(key)
     WHERE key NOT IN ('name','description','theme_key','name_privacy')) THEN
  RAISE EXCEPTION 'Invalid campaign branding' USING errcode='22023';END IF;
 IF EXISTS(SELECT 1 FROM jsonb_each(p_patch) p(key,val)
   WHERE jsonb_typeof(val)<>'string') THEN
  RAISE EXCEPTION 'Brand values must be plain text' USING errcode='22023';END IF;
 SELECT ca.* INTO c FROM public.campaigns ca JOIN public.organizations o
   ON o.id=ca.organization_id WHERE ca.id=p_campaign AND o.owner_id=p_owner
   FOR UPDATE OF ca;
 IF NOT FOUND THEN RAISE EXCEPTION 'Campaign unavailable' USING errcode='42501';END IF;
 IF c.status NOT IN ('DRAFT','FREE_ACTIVE','LIVE') THEN
  RAISE EXCEPTION 'Campaign branding locked' USING errcode='23514';END IF;
 v_name:=CASE WHEN p_patch?'name' THEN btrim(p_patch->>'name') ELSE c.name END;
 v_description:=CASE WHEN p_patch?'description' THEN btrim(p_patch->>'description') ELSE c.description END;
 v_theme:=coalesce(p_patch->>'theme_key',c.theme_key);
 v_privacy:=coalesce(p_patch->>'name_privacy',c.name_privacy);
 IF char_length(v_name) NOT BETWEEN 3 AND 100 OR
    char_length(v_description)>1500 OR
    v_theme NOT IN ('midnight','mint','sunrise','branch','happy','night','luxury','garden','blank') OR
    v_privacy NOT IN ('full','initials','hidden') THEN
   RAISE EXCEPTION 'Invalid branding values' USING errcode='22023';END IF;
 v_diff:=v_name IS DISTINCT FROM c.name OR v_description IS DISTINCT FROM c.description OR
   v_theme IS DISTINCT FROM c.theme_key OR v_privacy IS DISTINCT FROM c.name_privacy;
 IF NOT v_diff THEN
  RETURN jsonb_build_object('campaign_id',p_campaign,'name',c.name,
   'description',c.description,'theme_key',c.theme_key,'name_privacy',c.name_privacy,
   'revision',c.config_revision,'unchanged',true);
 END IF;
 IF c.config_revision<>p_expected_revision THEN
   RAISE EXCEPTION 'Campaign modified elsewhere' USING errcode='P2201';END IF;
 UPDATE public.campaigns SET name=v_name,description=v_description,theme_key=v_theme,
   name_privacy=v_privacy,config_revision=config_revision+1,updated_at=clock_timestamp()
 WHERE id=p_campaign RETURNING config_revision INTO v_revision;
 INSERT INTO public.audit_events(organization_id,campaign_id,actor_id,action,subject_id,metadata)
 VALUES(c.organization_id,p_campaign,p_owner,'campaign.brand.updated',p_campaign,
  jsonb_build_object('changed_keys',(SELECT jsonb_agg(key ORDER BY key)
   FROM jsonb_object_keys(p_patch) k(key)),'revision',v_revision));
 IF c.status IN ('FREE_ACTIVE','LIVE') THEN
  UPDATE public.gm_public_snapshot_jobs SET
   next_due_at=clock_timestamp(),updated_at=clock_timestamp()
  WHERE campaign_id=p_campaign;
 END IF;
 RETURN jsonb_build_object('campaign_id',p_campaign,'name',v_name,
   'description',v_description,'theme_key',v_theme,'name_privacy',v_privacy,
   'revision',v_revision,'unchanged',false);
END $$;
REVOKE ALL ON FUNCTION public.gm_update_campaign_brand(uuid,uuid,integer,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.gm_update_campaign_brand(uuid,uuid,integer,jsonb) TO service_role;

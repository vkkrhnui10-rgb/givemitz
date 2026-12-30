-- R122 CANDIDATE, not applied. The platform's emergency switch: the war's name, read by the public pages and set by a platform
-- operator (the edge route also requires two-factor). One row, service role only. Free tier: one tiny table, no job.
BEGIN;
DO $guard$ BEGIN
 IF to_regclass('public.gm_platform_operators') IS NULL OR to_regclass('public.gm_operator_audit') IS NULL OR to_regclass('public.gm_emergency') IS NOT NULL THEN
  RAISE EXCEPTION 'R122: unexpected state';
 END IF;
END $guard$;
CREATE TABLE public.gm_emergency (
 one boolean PRIMARY KEY DEFAULT true CHECK (one),
 war_name text NOT NULL CHECK (length(war_name)<=40),
 updated_by uuid NOT NULL REFERENCES auth.users(id),
 updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.gm_emergency ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.gm_emergency FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION public.gm_r122_emergency_get() RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS
 $f$ SELECT coalesce((SELECT war_name FROM public.gm_emergency),'') $f$;
CREATE FUNCTION public.gm_r122_emergency_set(p_actor uuid,p_name text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $f$
DECLARE n text:=btrim(coalesce(p_name,''));
BEGIN
 PERFORM 1 FROM public.gm_platform_operators WHERE user_id=p_actor AND active FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Forbidden' USING errcode='42501'; END IF;
 IF length(n)>40 OR n ~ '[[:cntrl:]]' THEN RAISE EXCEPTION 'Invalid name' USING errcode='22023'; END IF;
 INSERT INTO public.gm_emergency(one,war_name,updated_by) VALUES(true,n,p_actor)
  ON CONFLICT(one) DO UPDATE SET war_name=excluded.war_name,updated_by=excluded.updated_by,updated_at=clock_timestamp();
 INSERT INTO public.gm_operator_audit(actor_id,action,metadata) VALUES(p_actor,'emergency.changed',jsonb_build_object('name',n));
 RETURN jsonb_build_object('ok',true,'name',n);
END $f$;
REVOKE ALL ON FUNCTION public.gm_r122_emergency_get(),public.gm_r122_emergency_set(uuid,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.gm_r122_emergency_get(),public.gm_r122_emergency_set(uuid,text) TO service_role;
COMMIT;

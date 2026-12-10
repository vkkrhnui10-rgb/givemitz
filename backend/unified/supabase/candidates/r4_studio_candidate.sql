-- Candidate; apply only after PG17 acceptance. Existing storage, quotas, ACL and RPC remain unchanged.
BEGIN;
CREATE FUNCTION public.gm_r4_legacy_design_valid(d jsonb) RETURNS boolean LANGUAGE plpgsql STABLE SET search_path='' AS $$
DECLARE l jsonb;k text;ids text[]:=ARRAY[]::text[];x numeric;y numeric;w numeric;h numeric;sz numeric;
BEGIN
 IF jsonb_typeof(d) IS DISTINCT FROM 'object' OR octet_length(d::text)>2430000 OR NOT(d ?& ARRAY['schema','type','theme','format','content','palette','fontId','numberFontId','background','logo','layers']) OR (SELECT count(*) FROM jsonb_object_keys(d))<>11 OR d->'schema'<>'1'::jsonb OR d->>'type' NOT IN ('teaser','launch','encourage','daily-summary','achievement','countdown','goal','thanks') OR d->>'theme' NOT IN ('youth','torah','community','school','premium','bright','minimal','night') OR d->>'format' NOT IN ('square','portrait','story') THEN RETURN false; END IF;
 IF d->>'type' IS NULL OR d->>'theme' IS NULL OR d->>'format' IS NULL THEN RETURN false;END IF;
 IF jsonb_typeof(d->'content') IS DISTINCT FROM 'object' OR NOT (d->'content' ?& ARRAY['title','headline','footer','badge']) OR (SELECT count(*) FROM jsonb_object_keys(d->'content'))<>4 THEN RETURN false; END IF;
 FOREACH k IN ARRAY ARRAY['title','headline','footer','badge'] LOOP
 IF jsonb_typeof(d->'content'->k) IS DISTINCT FROM 'string' OR length(d->'content'->>k)>(CASE k WHEN 'headline' THEN 160 WHEN 'badge' THEN 40 ELSE 100 END) THEN RETURN false; END IF;
 END LOOP;
 IF jsonb_typeof(d->'palette') IS DISTINCT FROM 'object' OR (SELECT count(*) FROM jsonb_object_keys(d->'palette'))<>2 OR NOT coalesce(d->'palette'->>'bg' ~ '^#[0-9a-fA-F]{6}$' AND d->'palette'->>'accent' ~ '^#[0-9a-fA-F]{6}$',false) THEN RETURN false; END IF;
 FOREACH k IN ARRAY ARRAY['fontId','numberFontId'] LOOP
 IF d->k<>'null'::jsonb AND (jsonb_typeof(d->k) IS DISTINCT FROM 'string' OR NOT EXISTS(SELECT 1 FROM public.gm_studio_assets WHERE id=(d->>k)::uuid AND kind='font' AND active)) THEN RETURN false; END IF;
 END LOOP;
 IF NOT public.gm_s47_image_valid(d->'background') OR NOT public.gm_s47_image_valid(d->'logo') THEN RETURN false; END IF;
 IF jsonb_typeof(d->'layers') IS DISTINCT FROM 'array' OR jsonb_array_length(d->'layers')<>9 THEN RETURN false; END IF;
 FOR l IN SELECT value FROM jsonb_array_elements(d->'layers') LOOP
 IF jsonb_typeof(l) IS DISTINCT FROM 'object' OR NOT(l ?& ARRAY['id','x','y','w','h','size','color','align','weight','visible']) OR (SELECT count(*) FROM jsonb_object_keys(l))<>10 OR NOT coalesce(l->>'id' IN ('title','headline','value','unit','second','third','footer','badge','logo') AND l->>'align' IN ('left','right','center') AND l->>'color' ~ '^#[0-9a-fA-F]{6}$' AND l->'weight' IN ('400'::jsonb,'700'::jsonb,'900'::jsonb) AND jsonb_typeof(l->'visible')='boolean',false) OR l->>'id'=ANY(ids) THEN RETURN false; END IF;
 ids:=array_append(ids,l->>'id');
 FOREACH k IN ARRAY ARRAY['x','y','w','h','size'] LOOP IF jsonb_typeof(l->k) IS DISTINCT FROM 'number' THEN RETURN false; END IF;END LOOP;
 x:=(l->>'x')::numeric;y:=(l->>'y')::numeric;w:=(l->>'w')::numeric;h:=(l->>'h')::numeric;sz:=(l->>'size')::numeric;
 IF NOT (w BETWEEN .08 AND 1 AND h BETWEEN .025 AND .6 AND x BETWEEN w/2-.00000001 AND 1-w/2+.00000001 AND y BETWEEN h/2-.00000001 AND 1-h/2+.00000001 AND sz BETWEEN 18 AND 360) THEN RETURN false; END IF;
 END LOOP;
 RETURN true;
EXCEPTION WHEN invalid_parameter_value OR invalid_text_representation OR numeric_value_out_of_range THEN RETURN false;
END $$;
CREATE FUNCTION public.gm_r4_keys(v jsonb,k text[]) RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path='' AS $$ SELECT CASE WHEN jsonb_typeof(v)='object' THEN v ?& k AND (SELECT count(*) FROM jsonb_object_keys(v))=cardinality(k) ELSE false END $$;
CREATE FUNCTION public.gm_r4_num(v jsonb,lo numeric,hi numeric) RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path='' AS $$ SELECT CASE WHEN jsonb_typeof(v)='number' THEN (v#>>'{}')::numeric BETWEEN lo AND hi ELSE false END $$;
CREATE FUNCTION public.gm_r4_hex(v jsonb) RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path='' AS $$ SELECT coalesce(jsonb_typeof(v)='string' AND (v#>>'{}') ~ '^#[0-9a-fA-F]{6}$',false) $$;
CREATE FUNCTION public.gm_r13_color(v jsonb) RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path='' AS $$ SELECT public.gm_r4_hex(v) OR coalesce(jsonb_typeof(v)='string' AND (v#>>'{}') IN ('@bg','@accent','@fg','@onAccent','@highlight'),false) $$;
CREATE FUNCTION public.gm_r4_pro_valid(d jsonb) RETURNS boolean LANGUAGE plpgsql STABLE SET search_path='' AS $$
DECLARE l jsonb;a jsonb;g jsonb;s jsonb;ids text[]:=ARRAY[]::text[];assets text[]:=ARRAY['logo','background'];common text[]:=ARRAY['id','kind','x','y','w','h','rotation','opacity','visible','locked'];extra text[];k text;m jsonb;image_bytes bigint;
BEGIN
 IF NOT coalesce((public.gm_r4_keys(d,ARRAY['schema','base','scene','assets']) OR public.gm_r4_keys(d,ARRAY['schema','base','scene','assets','meta'])) AND d->'schema'='2'::jsonb AND octet_length(d::text)<=2430000 AND public.gm_r4_legacy_design_valid(d->'base'),false) THEN RETURN false;END IF;
 IF d ? 'meta' THEN
  IF NOT coalesce(public.gm_r4_keys(d->'meta',ARRAY['mode','milestone']) AND d->'meta'->>'mode' IN ('legacy','photo-hero','editorial','split','minimal'),false) THEN RETURN false;END IF;
  m:=d->'meta'->'milestone';
  IF m<>'null'::jsonb THEN
   IF NOT coalesce(public.gm_r4_keys(m,ARRAY['id','kind','threshold','unit','observed_at']) AND jsonb_typeof(m->'id')='string' AND m->>'id'~*'^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$' AND m->>'kind' IN ('amount','percent','participants') AND public.gm_r4_num(m->'threshold',1,9007199254740991) AND (m->>'threshold')::numeric=trunc((m->>'threshold')::numeric) AND (m->>'kind'<>'percent' OR (m->>'threshold')::numeric<=100) AND jsonb_typeof(m->'unit')='string' AND length(m->>'unit') BETWEEN 1 AND 60 AND jsonb_typeof(m->'observed_at')='string' AND m->>'observed_at'~'^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}([.][0-9]{1,6})?(Z|[+-][0-9]{2}:[0-9]{2})$' AND d->'base'->>'type'='achievement',false) THEN RETURN false; END IF;
   PERFORM (m->>'observed_at')::timestamptz;
  END IF;
 END IF;
 IF jsonb_typeof(d->'scene') IS DISTINCT FROM 'array' OR jsonb_typeof(d->'assets') IS DISTINCT FROM 'array' THEN RETURN false;END IF;
 IF jsonb_array_length(d->'scene')>60 OR jsonb_array_length(d->'assets')>12 THEN RETURN false;END IF;
 image_bytes:=coalesce(length(d->'base'->>'logo'),0)+coalesce(length(d->'base'->>'background'),0);
 FOR a IN SELECT value FROM jsonb_array_elements(d->'assets') LOOP
 IF NOT coalesce(public.gm_r4_keys(a,ARRAY['id','data']) AND jsonb_typeof(a->'id')='string' AND a->>'id' ~ '^[a-zA-Z0-9_-]{1,50}$' AND NOT(a->>'id'=ANY(assets)) AND a->'data'<>'null'::jsonb AND public.gm_s47_image_valid(a->'data'),false) THEN RETURN false;END IF;assets:=array_append(assets,a->>'id');image_bytes:=image_bytes+length(a->>'data');END LOOP;
 IF d ? 'meta' AND image_bytes>2200000 THEN RETURN false;END IF;
 FOR l IN SELECT value FROM jsonb_array_elements(d->'scene') LOOP
 k:=l->>'kind';extra:=CASE k WHEN 'text' THEN ARRAY['binding','text','color','size','weight','align','direction','font','spacing','lineHeight','shadow','gradient'] WHEN 'image' THEN ARRAY['source','fit','cropX','cropY','zoom','radius'] WHEN 'shape' THEN ARRAY['shape','fill','stroke','strokeWidth','radius','gradient'] ELSE NULL END;
 IF extra IS NULL OR NOT coalesce((public.gm_r4_keys(l,common||extra) OR (k='text' AND public.gm_r4_keys(l,common||extra||ARRAY['scrim']) AND jsonb_typeof(l->'scrim')='boolean')) AND jsonb_typeof(l->'id')='string' AND l->>'id' ~ '^[a-zA-Z0-9_-]{1,50}$' AND NOT(l->>'id'=ANY(ids)) AND public.gm_r4_num(l->'x',-1,2) AND public.gm_r4_num(l->'y',-1,2) AND public.gm_r4_num(l->'w',.005,2) AND public.gm_r4_num(l->'h',.005,2) AND public.gm_r4_num(l->'rotation',-180,180) AND public.gm_r4_num(l->'opacity',0,1) AND jsonb_typeof(l->'visible')='boolean' AND jsonb_typeof(l->'locked')='boolean',false) THEN RETURN false;END IF;ids:=array_append(ids,l->>'id');
 IF k='text' THEN
 IF l->>'binding'='milestoneHeadline' AND (m IS NULL OR m='null'::jsonb) THEN RETURN false;END IF;
 IF NOT coalesce((l->'binding'='null'::jsonb OR (jsonb_typeof(l->'binding')='string' AND l->>'binding' IN ('title','headline','footer','badge','value','unit','second','third','milestoneHeadline') AND l->>'text'='')) AND jsonb_typeof(l->'text')='string' AND length(l->>'text')<=500 AND public.gm_r13_color(l->'color') AND public.gm_r4_num(l->'size',10,600) AND l->'weight' IN ('400'::jsonb,'700'::jsonb,'900'::jsonb) AND l->>'align' IN ('left','center','right') AND l->>'direction' IN ('rtl','ltr','auto') AND l->>'font' IN ('brand','number') AND public.gm_r4_num(l->'spacing',0,16) AND public.gm_r4_num(l->'lineHeight',.85,2),false) THEN RETURN false;END IF;
 s:=l->'shadow';IF s<>'null'::jsonb AND NOT coalesce(public.gm_r4_keys(s,ARRAY['color','blur','x','y']) AND public.gm_r13_color(s->'color') AND public.gm_r4_num(s->'blur',0,40) AND public.gm_r4_num(s->'x',-40,40) AND public.gm_r4_num(s->'y',-40,40),false) THEN RETURN false;END IF;
 g:=l->'gradient';IF g<>'null'::jsonb AND NOT coalesce(public.gm_r4_keys(g,ARRAY['from','to','angle','fromOpacity','toOpacity']) AND public.gm_r13_color(g->'from') AND public.gm_r13_color(g->'to') AND public.gm_r4_num(g->'angle',0,360) AND public.gm_r4_num(g->'fromOpacity',0,1) AND public.gm_r4_num(g->'toOpacity',0,1),false) THEN RETURN false;END IF;
 ELSIF k='image' THEN
 IF NOT coalesce(l->>'source'=ANY(assets) AND l->>'fit' IN ('cover','contain') AND public.gm_r4_num(l->'cropX',0,1) AND public.gm_r4_num(l->'cropY',0,1) AND public.gm_r4_num(l->'zoom',1,5) AND public.gm_r4_num(l->'radius',0,.5),false) THEN RETURN false;END IF;
 ELSE
 IF l->>'shape'='progress-ring' AND (m->>'kind' IS DISTINCT FROM 'percent') THEN RETURN false;END IF;
 IF NOT coalesce(l->>'shape' IN ('rect','ellipse','line','progress-ring') AND public.gm_r13_color(l->'fill') AND public.gm_r13_color(l->'stroke') AND public.gm_r4_num(l->'strokeWidth',0,50) AND public.gm_r4_num(l->'radius',0,.5),false) THEN RETURN false;END IF;
 g:=l->'gradient';IF g<>'null'::jsonb AND NOT coalesce(public.gm_r4_keys(g,ARRAY['from','to','angle','fromOpacity','toOpacity']) AND public.gm_r13_color(g->'from') AND public.gm_r13_color(g->'to') AND public.gm_r4_num(g->'angle',0,360) AND public.gm_r4_num(g->'fromOpacity',0,1) AND public.gm_r4_num(g->'toOpacity',0,1),false) THEN RETURN false;END IF;
 END IF;
 END LOOP;RETURN true;
EXCEPTION WHEN invalid_parameter_value OR invalid_text_representation OR numeric_value_out_of_range OR invalid_datetime_format OR datetime_field_overflow THEN RETURN false;
END $$;
CREATE OR REPLACE FUNCTION public.gm_s47_design_valid(d jsonb) RETURNS boolean LANGUAGE plpgsql STABLE SET search_path='' AS $$ BEGIN IF d->'schema'='2'::jsonb THEN RETURN public.gm_r4_pro_valid(d); END IF;RETURN public.gm_r4_legacy_design_valid(d); END $$;
REVOKE ALL ON FUNCTION public.gm_r4_legacy_design_valid(jsonb),public.gm_r4_keys(jsonb,text[]),public.gm_r4_num(jsonb,numeric,numeric),public.gm_r4_hex(jsonb),public.gm_r13_color(jsonb),public.gm_r4_pro_valid(jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.gm_r4_legacy_design_valid(jsonb),public.gm_r4_keys(jsonb,text[]),public.gm_r4_num(jsonb,numeric,numeric),public.gm_r4_hex(jsonb),public.gm_r13_color(jsonb),public.gm_r4_pro_valid(jsonb) TO service_role;
COMMIT;

-- R130 CANDIDATE (2.1.2027). Registers the 20 faces the flyer editor offers in the demo but not on a real campaign: Polin
-- (the face of the five approved flyers) and the 17 free Google faces. Data only: no table, function or grant changes.
-- The files are already served by the site from /studio-fonts/. Attributed to the oldest account; an empty database gets none.
BEGIN;
DO $g$ BEGIN
 IF to_regclass('public.gm_studio_assets') IS NULL OR to_regclass('auth.users') IS NULL
  OR EXISTS(SELECT 1 FROM public.gm_studio_assets WHERE kind='font' AND spec->>'path' IN ('/studio-fonts/Polin-Black.woff2','/studio-fonts/Heebo.woff2')) THEN
  RAISE EXCEPTION 'R130_VERSION_DRIFT' USING errcode='55000'; END IF;
END $g$;
INSERT INTO public.gm_studio_assets(id,kind,name,spec,active,updated_by)
SELECT f.id::uuid,'font',f.name,jsonb_build_object('path',f.path,'sha256',f.sha,'license',f.lic,'redistribution_approved',true,'family',f.family),true,u.id
FROM (VALUES
  ('0f2c7a1e-6b1d-4c43-9a55-2d0b7e3f1a01','פלוני רגיל','/studio-fonts/Polin-Regular.woff2','e761db14e89e88eb9f3114816b7683ab2df8a73c1c768d8381d8a68d83b592b3','polin-regular','Hafontia. Owner''s statement 13.12.2026: has permission to publish the Polin font'),
  ('0f2c7a1e-6b1d-4c43-9a55-2d0b7e3f1a02','פלוני מודגש','/studio-fonts/Polin-Bold.woff2','028c2403904c6ceb8daafd38a38f70d7c1af4f02fb24fe590e9d9ae2ecfe96c7','polin-bold','Hafontia. Owner''s statement 13.12.2026: has permission to publish the Polin font'),
  ('0f2c7a1e-6b1d-4c43-9a55-2d0b7e3f1a03','פלוני שחור','/studio-fonts/Polin-Black.woff2','fa0a462a32bd4c4d6a4b13a943ebd246415f4adaeeccff1dd8f4571f4ffe0ec8','polin-black','Hafontia. Owner''s statement 13.12.2026: has permission to publish the Polin font'),
  ('c3194137-6d35-475a-8a40-fd7d5567d86a','Heebo','/studio-fonts/Heebo.woff2','e3796007d2d4c0817c3e24552cada6745e8024e1b12818186c5b1476d76f933f','Heebo','SIL Open Font License 1.1'),
  ('3198e1df-70ce-4c7a-8c93-e99a652c4e8e','Rubik','/studio-fonts/Rubik.woff2','a4960738eb013ff47c80886886a6c137658331f851c02bb3886c4163da11b538','Rubik','SIL Open Font License 1.1'),
  ('384bb88f-bbd5-432e-8e28-58b50ff4d9e7','Assistant','/studio-fonts/Assistant.woff2','ae5dece5e0f394861793d4731017f40f248e86a1fee84961f12f32262e1d52a3','Assistant','SIL Open Font License 1.1'),
  ('cfd3d87c-207f-428c-83d7-25e011d3d4c3','Secular One','/studio-fonts/SecularOne.woff2','f1e8adbb4db9e22b1639fefaeebf5df214dc8867eab386fb7467f1cdfc85cb09','SecularOne','SIL Open Font License 1.1'),
  ('fb8cc666-567b-4fac-8c88-a2b2e9a83db3','Suez One','/studio-fonts/SuezOne.woff2','4edf9db48d632c16c918aa728fe6f1f65d321b37694d0b58c5f89e85dc13a753','SuezOne','SIL Open Font License 1.1'),
  ('e8690b60-8d42-435a-847b-adef3d1ab1e0','Frank Ruhl Libre','/studio-fonts/FrankRuhlLibre.woff2','c6e3cecb20ffcd0cb3dd419629aa0aec1df024464528668e37806784d4707adf','FrankRuhlLibre','SIL Open Font License 1.1'),
  ('99488b7a-4483-4e3d-85fc-15a506d4129a','Fredoka','/studio-fonts/Fredoka.woff2','f7e0b7f45e5b69ed1da2efbf9b1c7e299c9a379b57846e46fce98a6515086625','Fredoka','SIL Open Font License 1.1'),
  ('04df70af-8e12-47c4-8e84-a8119bbf9ff8','Varela Round','/studio-fonts/VarelaRound.woff2','c51897890f9be8d6f47fb132d3a53d078caeff85041838029054d7932ef87f00','VarelaRound','SIL Open Font License 1.1'),
  ('2f83b635-da19-4d40-8f22-109558ef02f4','Miriam Libre','/studio-fonts/MiriamLibre.woff2','a97afa7e8ea3358b20c1cc43403359452a81d2b1d32680c8a3d18a81d0c56b79','MiriamLibre','SIL Open Font License 1.1'),
  ('25e99af9-3ca3-4bcc-8530-db497dad6ab6','Karantina','/studio-fonts/Karantina.woff2','b612336a17de318f6d6fb32dd516895310a60eaa351d57971213605e695e9f06','Karantina','SIL Open Font License 1.1'),
  ('593b2de3-733d-4c97-8cda-b7730beafbd6','Amatic SC','/studio-fonts/AmaticSC.woff2','36d454f7e20fe8266e34c8c086a0b080bbb3dbf8ba76b0cb4a3d33582355e679','AmaticSC','SIL Open Font License 1.1'),
  ('f8ca91ef-7572-42e4-82fd-321405ff6a25','Playpen Sans Hebrew','/studio-fonts/PlaypenSansHebrew.woff2','fc42e6b085516350a39048379f0efcb8b021bfc72d943ddc1acfcebe0c5fc0f6','PlaypenSansHebrew','SIL Open Font License 1.1'),
  ('b5148d75-0031-4841-806b-3854c24f8aee','Bellefair','/studio-fonts/Bellefair.woff2','184ff618dc326afa518f933f461dc884ae7d4bce329e53cfbb8d21f37dd45143','Bellefair','SIL Open Font License 1.1'),
  ('e31759ec-1e83-4d63-8fbc-72992db1ea10','David Libre','/studio-fonts/DavidLibre.woff2','4e7d135af2bf3865dc018d61fe79f6c612ccf46466c75807105b398f314a6e9a','DavidLibre','SIL Open Font License 1.1'),
  ('8a6757f0-9f41-4761-8ecb-7ca25b12f20e','Noto Serif Hebrew','/studio-fonts/NotoSerifHebrew.woff2','756ede64879299d1410d7735b6f196e538150242122e2da821eeb90d23003774','NotoSerifHebrew','SIL Open Font License 1.1'),
  ('3d186868-3d14-4c54-8e01-cde589a31e2e','Noto Sans Hebrew','/studio-fonts/NotoSansHebrew.woff2','82cc24de0adcddcb4a144775656e490cb0e45f4dcdfcc03a6595c37bb3487c33','NotoSansHebrew','SIL Open Font License 1.1'),
  ('7fc983ae-74f5-4b89-86a9-84da424fd77a','Alef','/studio-fonts/Alef.woff2','b3481c29929bf45f13fca5a5056719c4ac3ba7a6c74595b10f101ec77619f9ca','Alef','SIL Open Font License 1.1')
 ) f(id,name,path,sha,family,lic)
CROSS JOIN (SELECT id FROM auth.users ORDER BY created_at,id LIMIT 1) u;
COMMIT;

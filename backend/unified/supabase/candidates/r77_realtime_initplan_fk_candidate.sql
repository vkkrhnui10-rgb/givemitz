-- R77 candidate: performance only (no behaviour change). NOT APPLIED. Disposable PG first, then staging only after Hillel's "כן".
-- 2026-12-15, Claude. Found by the Supabase performance advisor after R72/R76 were applied to staging:
--  * auth_rls_initplan: the three quiz Realtime policies called auth.jwt() once PER ROW. Wrapped in (select ...) it runs once per
--    statement. Same conditions, word for word otherwise.
--  * unindexed_foreign_keys on the new tables where a participant profile is deleted (ON DELETE CASCADE / SET NULL scans):
--    gm_r72_players.profile_id, gm_r73_chapters.holder, gm_r74_spins.profile_id, gm_r73_book_requests.profile_id (already partial),
--    gm_r74_spins.run_id/campaign_id. Small partial or plain btree indexes; nothing else changes.
BEGIN;
DO $guard$ BEGIN
 IF to_regclass('public.gm_r72_players') IS NULL OR to_regclass('public.gm_r73_chapters') IS NULL OR to_regclass('public.gm_r74_spins') IS NULL THEN
  RAISE EXCEPTION 'R77_VERSION_DRIFT: R72/R73/R74 missing' USING errcode='55000'; END IF;
 IF to_regclass('public.gm_r77_players_profile') IS NOT NULL THEN RAISE EXCEPTION 'R77_VERSION_DRIFT: already applied' USING errcode='55000'; END IF;
END $guard$;

CREATE INDEX gm_r77_players_profile ON public.gm_r72_players(profile_id);
CREATE INDEX gm_r77_chapters_holder_fk ON public.gm_r73_chapters(holder) WHERE holder IS NOT NULL;
CREATE INDEX gm_r77_spins_profile ON public.gm_r74_spins(profile_id);
CREATE INDEX gm_r77_spins_run ON public.gm_r74_spins(run_id, campaign_id);
CREATE INDEX gm_r77_book_run ON public.gm_r73_book_requests(run_id, campaign_id);

DO $rt$ BEGIN
 IF to_regclass('realtime.messages') IS NOT NULL THEN
  DROP POLICY IF EXISTS gm_r72_quiz_listen ON realtime.messages;
  DROP POLICY IF EXISTS gm_r76_reactions_send ON realtime.messages;
  DROP POLICY IF EXISTS gm_r76_reactions_listen ON realtime.messages;
  EXECUTE $p$CREATE POLICY gm_r72_quiz_listen ON realtime.messages FOR SELECT TO authenticated
   USING (realtime.messages.extension='broadcast' AND (select realtime.topic()) = 'quiz:' || coalesce((select auth.jwt())->>'quiz_run',''))$p$;
  EXECUTE $p$CREATE POLICY gm_r76_reactions_send ON realtime.messages FOR INSERT TO authenticated
   WITH CHECK (realtime.messages.extension='broadcast' AND (select realtime.topic()) = 'quizrx:' || coalesce((select auth.jwt())->>'quiz_run','')
    AND coalesce((select auth.jwt())->>'quiz_role','')='player')$p$;
  EXECUTE $p$CREATE POLICY gm_r76_reactions_listen ON realtime.messages FOR SELECT TO authenticated
   USING (realtime.messages.extension='broadcast' AND (select realtime.topic()) = 'quizrx:' || coalesce((select auth.jwt())->>'quiz_run','')
    AND coalesce((select auth.jwt())->>'quiz_role','') IN ('host','screen'))$p$;
 END IF;
END $rt$;
COMMIT;

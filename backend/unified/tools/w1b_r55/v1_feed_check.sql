-- W1 round 2, R55: the v1 feed (6 newest approved tasks: minute + mission title) before and after.
-- Rows that share created_at (one approval batch) were returned in plan order before R55, so "identical" is checked as:
--  admissible = the output is a correct "6 newest" answer: it holds every row newer than the 6th newest time, the rest
--               come from rows AT that time, minutes never increase;
--  exact_ref  = the output equals the deterministic answer (created_at desc, id desc), which R55 returns.
\set ON_ERROR_STOP on
WITH c AS (SELECT ca.id,right(o.owner_id::text,2) n,(SELECT r.id FROM public.campaign_runs r WHERE r.campaign_id=ca.id ORDER BY created_at DESC LIMIT 1) run
           FROM public.campaigns ca JOIN public.organizations o ON o.id=ca.organization_id),
rows AS (SELECT c.n,l.created_at,l.id,date_trunc('minute',l.created_at) mi,m.title,row_number() OVER (PARTITION BY c.n ORDER BY l.created_at DESC,l.id DESC) rn
         FROM c JOIN public.score_ledger l ON l.run_id=c.run JOIN public.submissions s ON s.id=l.submission_id JOIN public.missions m ON m.id=s.mission_id
         WHERE l.created_at<=clock_timestamp()-interval '120 seconds'),
cut AS (SELECT n,created_at FROM rows WHERE rn=6),
out AS (SELECT c.n,f.ord,(f.e->>'minute')::timestamptz mi,f.e->>'mission' title FROM c CROSS JOIN LATERAL jsonb_array_elements(public.gm_public_snapshot_payload(c.id)->'feed') WITH ORDINALITY f(e,ord)),
chk AS (SELECT c.n,
  (SELECT count(*) FROM out WHERE out.n=c.n) items,
  (SELECT count(*) FROM rows WHERE rows.n=c.n AND rows.created_at=(SELECT created_at FROM cut WHERE cut.n=c.n))>1 AND (SELECT count(*) FROM rows WHERE rows.n=c.n AND rows.created_at>=(SELECT created_at FROM cut WHERE cut.n=c.n))>6 boundary_tie,
  -- every row strictly newer than the cutoff appears (multiset), the others are drawn from rows at the cutoff time
  NOT EXISTS(SELECT 1 FROM rows w WHERE w.n=c.n AND w.created_at>(SELECT created_at FROM cut WHERE cut.n=c.n) GROUP BY w.mi,w.title
             HAVING count(*)>(SELECT count(*) FROM out o WHERE o.n=c.n AND o.mi=w.mi AND o.title=w.title))
  AND NOT EXISTS(SELECT o.mi,o.title FROM out o WHERE o.n=c.n GROUP BY 1,2 HAVING count(*)>(SELECT count(*) FROM rows WHERE rows.n=c.n AND rows.mi=o.mi AND rows.title=o.title AND rows.created_at>=(SELECT created_at FROM cut WHERE cut.n=c.n)))
  AND NOT EXISTS(SELECT 1 FROM out a JOIN out b ON a.n=b.n AND b.ord=a.ord+1 WHERE a.n=c.n AND b.mi>a.mi) admissible,
  (SELECT string_agg(mi||'/'||title,',' ORDER BY ord) FROM out WHERE out.n=c.n)=(SELECT string_agg(mi||'/'||title,',' ORDER BY rn) FROM rows WHERE rows.n=c.n AND rn<=6) exact_ref
 FROM c)
SELECT 'c'||n||' v1_feed items='||items||' boundary_tie='||boundary_tie||' admissible='||admissible||' exact_ref='||exact_ref FROM chk ORDER BY n;

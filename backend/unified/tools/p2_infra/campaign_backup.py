#!/usr/bin/env python3
"""GiveMitz per-campaign backup and restore (ws-infra, phase 2, package 5). Standard library only; talks to Postgres
through `psql`.

Supabase Free has no point-in-time recovery and its daily backups cannot be downloaded, so the owner keeps their own
copies. Two layers (see docs/BACKUP_RESTORE_HE.md):
  1. a full logical dump with pg_dump (whole database, weekly / before every release), and
  2. this tool: ONE campaign as a JSON file, to restore a single campaign without touching the others.

  export  : python3 campaign_backup.py export  <campaign-uuid> <out.json>
  restore : python3 campaign_backup.py restore <in.json>          (into the database the environment points to)
  verify  : python3 campaign_backup.py verify  <a.json> <b.json>   (same rows? exit 0 / 1)

Connection: ONLY from the environment (never an argument, never printed): GM_BACKUP_DB_URL, or the usual PGHOST /
PGPORT / PGUSER / PGDATABASE (+ PGPASSWORD or ~/.pgpass). The export runs in ONE read-only, repeatable-read transaction
(a consistent snapshot; nothing is written to the source). Restore refuses to run unless GM_RESTORE_CONFIRM=<campaign
uuid> is set, runs in one transaction (all or nothing), and never overwrites a row that exists (ON CONFLICT DO NOTHING).

What is in the file: every row of every public table that belongs to the campaign, found by walking the foreign keys
from public.campaigns (plus tables that carry a campaign_id column), its organization row, and the ids/emails of the
auth users it references (so a restore into an empty project can satisfy the foreign keys). Participant aliases and
credential HASHES are included (a restore must let participants continue); no raw credential exists in the database.
The file is personal data of minors: store it encrypted, share it with nobody, delete it when no longer needed.
"""
import hashlib
import json
import os
import subprocess
import sys
from collections import deque

UUID_CHARS = set('0123456789abcdef-')
SKIP_TABLES = {'zz_load_map'}  # load-test helper tables, never product data


def psql(sql, *, single=True):
    url = os.environ.get('GM_BACKUP_DB_URL')
    cmd = ['psql', '-X', '-q', '-At', '-v', 'ON_ERROR_STOP=1']
    if url:
        cmd += ['-d', url]
    if single:
        cmd.append('-1')
    r = subprocess.run(cmd, input=sql, capture_output=True, text=True)
    if r.returncode != 0:
        # psql errors never contain the password; still, do not echo the connection string
        sys.stderr.write('psql failed: ' + r.stderr.strip().replace(url or '\0', '<GM_BACKUP_DB_URL>') + '\n')
        sys.exit(2)
    return r.stdout


def lit(s):
    return "'" + str(s).replace("'", "''") + "'"


def schema():
    """Foreign keys between public tables (single and multi column), primary keys, and campaign_id columns."""
    rows = psql("""
SELECT json_build_object(
 'fks', coalesce((SELECT json_agg(json_build_object('child',c.conrelid::regclass::text,'parent',c.confrelid::regclass::text,
     'cols',(SELECT json_agg(a.attname ORDER BY k.n) FROM unnest(c.conkey) WITH ORDINALITY k(att,n) JOIN pg_attribute a ON a.attrelid=c.conrelid AND a.attnum=k.att),
     'pcols',(SELECT json_agg(a.attname ORDER BY k.n) FROM unnest(c.confkey) WITH ORDINALITY k(att,n) JOIN pg_attribute a ON a.attrelid=c.confrelid AND a.attnum=k.att)))
   FROM pg_constraint c WHERE c.contype='f' AND c.connamespace='public'::regnamespace),'[]'),
 'tables', coalesce((SELECT json_agg(c.oid::regclass::text) FROM pg_class c WHERE c.relnamespace='public'::regnamespace AND c.relkind IN ('r','p')),'[]'),
 'campaign_col', coalesce((SELECT json_agg(DISTINCT (table_schema||'.'||table_name)) FROM information_schema.columns
   WHERE table_schema='public' AND column_name='campaign_id'),'[]'),
 'auth_fks', coalesce((SELECT json_agg(json_build_object('child',c.conrelid::regclass::text,
     'col',(SELECT a.attname FROM pg_attribute a WHERE a.attrelid=c.conrelid AND a.attnum=c.conkey[1])))
   FROM pg_constraint c WHERE c.contype='f' AND c.connamespace='public'::regnamespace AND c.confrelid='auth.users'::regclass AND array_length(c.conkey,1)=1),'[]'))
""")
    return json.loads(rows)


def norm(t):
    return t if t.startswith('public.') else 'public.' + t


def plan(s):
    """For every table that belongs to a campaign: a WHERE clause (alias t) that selects the campaign's rows.
    Breadth-first from campaigns along child foreign keys; a direct campaign_id column wins when present."""
    tables = {norm(t) for t in s['tables']} - {'public.' + x for x in SKIP_TABLES}
    with_cid = {norm(t) for t in s['campaign_col']} & tables
    fks = [dict(f, child=norm(f['child']), parent=norm(f['parent'])) for f in s['fks']]
    # conditions are templates over the alias {a}; nested EXISTS get their own alias per depth (p1, p2, ...)
    cond = {'public.campaigns': "{a}.id = :cid"}
    depth = {'public.campaigns': 0}
    for t in with_cid:
        if t != 'public.campaigns':
            cond[t] = "{a}.campaign_id = :cid"
            depth[t] = 1
    q = deque(sorted(cond))
    while q:
        parent = q.popleft()
        for f in fks:
            if f['parent'] != parent or f['child'] in cond or f['child'] not in tables:
                continue
            d = depth[parent] + 1
            pa = f'p{d}'
            pairs = ' AND '.join(f"{pa}.{pc} = {{a}}.{cc}" for cc, pc in zip(f['cols'], f['pcols']))
            inner = cond[parent].replace('{a}', pa).replace('{', '{{').replace('}', '}}')
            cond[f['child']] = f"EXISTS (SELECT 1 FROM {parent} {pa} WHERE {pairs} AND {inner})"
            depth[f['child']] = d
            q.append(f['child'])
    # parents of the campaign that the restore needs (organization), never other campaigns' rows
    cond['public.organizations'] = "{a}.id = (SELECT organization_id FROM public.campaigns WHERE id = :cid)"
    depth['public.organizations'] = -1
    return cond, depth, fks


def restore_order(names, fks):
    """Parents before children (Kahn); cycles (if any) keep the BFS order."""
    names = list(names)
    deps = {n: set() for n in names}
    for f in fks:
        if f['child'] in deps and f['parent'] in deps and f['child'] != f['parent']:
            deps[f['child']].add(f['parent'])
    out, ready = [], [n for n in names if not deps[n]]
    while ready:
        n = ready.pop(0)
        out.append(n)
        for m in names:
            if n in deps[m]:
                deps[m].discard(n)
                if not deps[m] and m not in out and m not in ready:
                    ready.append(m)
    return out + [n for n in names if n not in out]


def export(cid, out_path):
    if not (len(cid) == 36 and set(cid.lower()) <= UUID_CHARS):
        sys.exit('campaign id must be a uuid')
    cid = cid.lower()
    s = schema()
    cond, depth, fks = plan(s)
    order = restore_order(sorted(cond, key=lambda t: (depth[t], t)), fks)
    parts = ["BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;"]
    for t in order:
        where = cond[t].format(a='t').replace(':cid', lit(cid) + '::uuid')
        parts.append(f"SELECT json_build_object('table',{lit(t)},'rows',coalesce((SELECT json_agg(to_jsonb(t) ORDER BY to_jsonb(t)::text) FROM {t} t WHERE {where}),'[]'));")
    users = ' UNION '.join(f"SELECT t.{a['col']} FROM {norm(a['child'])} t WHERE {cond[norm(a['child'])].format(a='t').replace(':cid', lit(cid) + '::uuid')}"
                           for a in s['auth_fks'] if norm(a['child']) in cond)
    if users:
        parts.append(f"SELECT json_build_object('table','auth.users','rows',coalesce((SELECT json_agg(json_build_object('id',u.id,'email',u.email) ORDER BY u.id) FROM auth.users u WHERE u.id IN ({users})),'[]'));")
    parts.append("COMMIT;")
    lines = [json.loads(x) for x in psql('\n'.join(parts), single=False).splitlines() if x.startswith('{')]
    data = {x['table']: x['rows'] for x in lines}
    if not data.get('public.campaigns'):
        sys.exit('campaign not found')
    doc = {'format': 'givemitz-campaign-backup', 'version': 1, 'campaign_id': cid,
           'order': ['auth.users'] + order if 'auth.users' in data else order, 'tables': data,
           'counts': {t: len(r) for t, r in data.items()}}
    doc['sha256'] = digest(doc)
    with open(out_path, 'w', encoding='utf-8') as f:
        json.dump(doc, f, ensure_ascii=False, sort_keys=True)
    os.chmod(out_path, 0o600)
    print(json.dumps({'campaign_id': cid, 'tables': sum(1 for r in data.values() if r), 'rows': sum(len(r) for r in data.values()), 'sha256': doc['sha256']}))


def digest(doc):
    body = json.dumps({'campaign_id': doc['campaign_id'], 'tables': doc['tables']}, ensure_ascii=False, sort_keys=True)
    return hashlib.sha256(body.encode()).hexdigest()


def load(path):
    with open(path, encoding='utf-8') as f:
        doc = json.load(f)
    if doc.get('format') != 'givemitz-campaign-backup' or doc.get('version') != 1:
        sys.exit('not a GiveMitz campaign backup')
    if digest(doc) != doc.get('sha256'):
        sys.exit('backup file is damaged (sha256 mismatch)')
    return doc


def restore(path):
    doc = load(path)
    cid = doc['campaign_id']
    if os.environ.get('GM_RESTORE_CONFIRM') != cid:
        sys.exit(f'refusing: set GM_RESTORE_CONFIRM={cid} to restore this campaign into the database the environment points to')
    sql = ["SET LOCAL session_replication_role = replica;  -- no triggers: rows come back exactly as they were (no re-scoring, no automations)"]
    for t in doc['order']:
        rows = doc['tables'].get(t) or []
        if not rows:
            continue
        payload = lit(json.dumps(rows, ensure_ascii=False))
        if t == 'auth.users':
            sql.append(f"INSERT INTO auth.users(id,email) SELECT (x->>'id')::uuid, x->>'email' FROM jsonb_array_elements({payload}::jsonb) x ON CONFLICT DO NOTHING;")
            continue
        # Only real, writable columns (no generated columns); identity columns keep their stored values. Afterwards every
        # row of the file must be in the table, identical (by primary key): a row skipped by another unique key (e.g. a
        # slug now used by another campaign) or an existing row with other content fails the whole restore.
        sql.append(f"""DO $r$ DECLARE cols text; pk text; gen text[]; bad bigint; BEGIN
 SELECT string_agg(quote_ident(attname), ',' ORDER BY attnum) INTO cols FROM pg_attribute
  WHERE attrelid={lit(t)}::regclass AND attnum>0 AND NOT attisdropped AND attgenerated='';
 SELECT coalesce(array_agg(attname::text),'{{}}') INTO gen FROM pg_attribute WHERE attrelid={lit(t)}::regclass AND attnum>0 AND NOT attisdropped AND attgenerated<>'';
 EXECUTE format('INSERT INTO %s (%s) OVERRIDING SYSTEM VALUE SELECT %s FROM jsonb_populate_recordset(NULL::%s, $1) ON CONFLICT DO NOTHING', {lit(t)}, cols, cols, {lit(t)}) USING {payload}::jsonb;
 SELECT string_agg(format('t.%1$I = x.%1$I', a.attname), ' AND ') INTO pk FROM pg_index i JOIN pg_attribute a ON a.attrelid=i.indrelid AND a.attnum=ANY(i.indkey)
  WHERE i.indrelid={lit(t)}::regclass AND i.indisprimary;
 IF pk IS NOT NULL THEN
  EXECUTE format('SELECT count(*) FROM jsonb_populate_recordset(NULL::%1$s, $1) x LEFT JOIN %1$s t ON %2$s WHERE t IS NULL OR (to_jsonb(t) - $2) IS DISTINCT FROM (to_jsonb(x) - $2)', {lit(t)}, pk)
   INTO bad USING {payload}::jsonb, gen;
  IF bad > 0 THEN RAISE EXCEPTION 'RESTORE_CONFLICT in %: % row(s) differ from the backup (nothing was restored)', {lit(t)}, bad; END IF;
 END IF;
END $r$;""")
    psql('\n'.join(sql), single=True)
    print(json.dumps({'restored': cid, 'rows': sum(len(r or []) for r in doc['tables'].values())}))


def verify(a, b):
    x, y = load(a), load(b)
    same = x['campaign_id'] == y['campaign_id'] and x['tables'] == y['tables']
    if not same:
        for t in sorted(set(x['tables']) | set(y['tables'])):
            if x['tables'].get(t) != y['tables'].get(t):
                print(f'DIFF {t}: {len(x["tables"].get(t) or [])} vs {len(y["tables"].get(t) or [])} rows')
    print('SAME' if same else 'DIFFERENT')
    sys.exit(0 if same else 1)


if __name__ == '__main__':
    a = sys.argv[1:]
    if len(a) == 3 and a[0] == 'export':
        export(a[1], a[2])
    elif len(a) == 2 and a[0] == 'restore':
        restore(a[1])
    elif len(a) == 3 and a[0] == 'verify':
        verify(a[1], a[2])
    else:
        sys.exit(__doc__)

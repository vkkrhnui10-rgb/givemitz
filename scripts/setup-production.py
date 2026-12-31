#!/usr/bin/env python3
"""Builds the production Supabase project: schema, schedulers, server settings, sign-in addresses.
Runs only in CI (setup-production.yml). Safe to run again: applied SQL files are recorded and skipped,
and secrets that already exist are never replaced. No secret value is ever printed."""
import hashlib, json, os, re, secrets, sys, urllib.request, urllib.error

PROD = 'kqrfssfhtetmgdoebzyg'
STAGING = 'npzqmbtnmmdonupjpvlz'
SITE = os.environ.get('SITE_ORIGIN', 'https://givemitz.pages.dev')
TOKEN = os.environ['SUPABASE_ACCESS_TOKEN']
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'backend')
SB = os.path.join(ROOT, 'unified', 'supabase')
# Not approved by the owner (R99 waits for its own approval and is only for a database built in another order; R121 has no screen).
SKIP = ('r99_r77_after_r90_candidate.sql', 'r121_group_unit_candidate.sql')


def api(method, path, body=None):
    req = urllib.request.Request('https://api.supabase.com/v1' + path, method=method,
                                 data=None if body is None else json.dumps(body).encode(),
                                 headers={'Authorization': 'Bearer ' + TOKEN, 'Content-Type': 'application/json',
                                          'User-Agent': 'givemitz-setup/1.0'})
    try:
        with urllib.request.urlopen(req, timeout=180) as r:
            raw = r.read().decode()
            return json.loads(raw) if raw.strip() else None
    except urllib.error.HTTPError as e:
        # The request body may hold a secret; only the server's message is shown, cut short.
        msg = e.read().decode(errors='replace')[:400]
        raise SystemExit(f'::error::{method} {path} -> {e.code} {msg}')


def sql(query):
    return api('POST', f'/projects/{PROD}/database/query', {'query': query})


def read(path):
    with open(path, encoding='utf-8') as f:
        return f.read().replace(STAGING, PROD)


def schema_files():
    mig = os.path.join(SB, 'migrations')
    cand = os.path.join(SB, 'candidates')
    out = [os.path.join(mig, n) for n in sorted(os.listdir(mig)) if n.endswith('.sql')]
    names = [n for n in os.listdir(cand) if re.match(r'r\d+_.*\.sql$', n) and n not in SKIP]
    out += [os.path.join(cand, n) for n in sorted(names, key=lambda n: int(re.match(r'r(\d+)', n).group(1)))]
    return out


def apply_once(key, text):
    if sql(f"select 1 as x from givemitz_setup.applied where name='{key}'"):
        return False
    try:
        sql(text)
    except SystemExit:
        print(f'::error::failed on {key}')
        raise
    sql(f"insert into givemitz_setup.applied(name) values('{key}')")
    return True


def apply_schema():
    sql('create schema if not exists givemitz_setup; revoke all on schema givemitz_setup from public, anon, authenticated;'
        'create table if not exists givemitz_setup.applied(name text primary key, at timestamptz not null default now());'
        'alter table givemitz_setup.applied enable row level security;')
    done = 0
    files = schema_files()
    for path in files:
        done += apply_once(os.path.basename(path), read(path))
    print(f'schema: {done} files applied now, {len(files) - done} were already there')


def server_secrets():
    have = {s['name'] for s in api('GET', f'/projects/{PROD}/secrets')}
    staging = {s['name']: s['value'] for s in api('GET', f'/projects/{STAGING}/secrets')}
    new = {}
    # On/off switches are copied from staging. The API returns a digest of each value, so match against known ones.
    known = {}
    for v in ('true', '1', 'false', '0', 'on', 'memory', 'off'):
        known[v] = v
        known[hashlib.sha256(v.encode()).hexdigest()] = v
    closed = ('GIVEMITZ_GROW', 'GIVEMITZ_MAKE', 'GIVEMITZ_MCP', 'GIVEMITZ_PHONE', 'GIVEMITZ_R2_', 'GIVEMITZ_AI_',
              'GIVEMITZ_PRIVATE_PROOF', 'GIVEMITZ_QUIZ_MEDIA', 'GIVEMITZ_QUIZ_VIDEO')
    for name, value in staging.items():
        if not name.startswith('GIVEMITZ_') or name.startswith(closed):
            continue
        if re.search(r'(_ENABLED|_ENABLE_[A-Z_]+|ENABLE_RAFFLE_DRAWS|R62_RATE_LIMIT)$', name) and value in known:
            new[name] = known[value]
    new['GIVEMITZ_ALLOWED_ORIGINS'] = SITE
    new['GIVEMITZ_ENVIRONMENT'] = 'production'
    for name in ('GIVEMITZ_RECOVERY_DERIVATION_SECRET', 'GIVEMITZ_RATE_LIMIT_SECRET'):
        if name not in have:
            new[name] = secrets.token_urlsafe(48)
    # The snapshot clock needs the same value in the database vault and in the server secrets.
    in_vault = sql("select 1 as x from vault.secrets where name='givemitz_snapshot_job_secret'")
    if not in_vault or 'GIVEMITZ_SNAPSHOT_JOB_SECRET' not in have:
        job = secrets.token_urlsafe(48)
        print(f'::add-mask::{job}')
        if in_vault:
            sql("select vault.update_secret(id, '%s') from vault.secrets where name='givemitz_snapshot_job_secret'" % job)
        else:
            sql("select vault.create_secret('%s','givemitz_snapshot_job_secret')" % job)
        new['GIVEMITZ_SNAPSHOT_JOB_SECRET'] = job
    api('POST', f'/projects/{PROD}/secrets', [{'name': k, 'value': v} for k, v in sorted(new.items())])
    print('server settings written:', ', '.join(sorted(new)))


def schedulers():
    ops = os.path.join(ROOT, 'operations')
    fresh = not sql("select 1 as x from givemitz_setup.applied where name='r17_scheduler_install_candidate.sql'")
    if fresh:
        apply_once('r15_network_acl_candidate.sql', read(os.path.join(ops, 'r15_network_acl_candidate.sql')))
        apply_once('r17_scheduler_install_candidate.sql', read(os.path.join(ops, 'r17_scheduler_install_candidate.sql')))
    apply_once('r102_db_clock_install.sql', read(os.path.join(ops, 'r102_db_clock_install.sql')))
    sql("select cron.alter_job(jobid, active:=true) from cron.job where jobname='givemitz-snapshot-r17' and not active")
    jobs = sql('select jobname, active from cron.job order by jobname')
    print('clocks:', ', '.join(f"{j['jobname']}={'on' if j['active'] else 'off'}" for j in jobs))


def sign_in_settings():
    src = api('GET', f'/projects/{STAGING}/config/auth')
    body = {'site_url': SITE, 'uri_allow_list': f'{SITE},{SITE}/**'}
    for k in ('password_min_length', 'password_required_characters', 'mailer_autoconfirm'):
        if src.get(k) is not None:
            body[k] = src[k]
    api('PATCH', f'/projects/{PROD}/config/auth', body)
    print('sign-in addresses set for', SITE)


def check():
    r = sql("select (select count(*) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname like 'gm\\_%') as functions,"
            " (select count(*) from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relkind='r') as tables,"
            " (select count(*) from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relkind='r' and not c.relrowsecurity) as open_tables,"
            " (select count(*) from storage.buckets) as buckets, (select count(*) from public.campaigns) as campaigns")[0]
    print('check:', json.dumps(r))
    if r['open_tables']:
        raise SystemExit('::error::a public table has no row level security')


if __name__ == '__main__':
    steps = {'schema': apply_schema, 'secrets': server_secrets, 'clocks': schedulers, 'auth': sign_in_settings, 'check': check}
    for name in sys.argv[1:] or list(steps):
        steps[name]()

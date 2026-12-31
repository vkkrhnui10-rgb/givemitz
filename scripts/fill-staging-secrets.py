"""Creates, on the test server only, random values for settings the functions need and that are not there yet. Existing values are
never read or replaced. Then says, by name only, which settings are present on the test server and in production. No value is printed."""
import json, os, secrets, urllib.request

STAGING, PROD = 'npzqmbtnmmdonupjpvlz', 'kqrfssfhtetmgdoebzyg'
MAKE = ('GIVEMITZ_RECOVERY_DERIVATION_SECRET',)
NEED = MAKE + ('GIVEMITZ_TURNSTILE_SECRET',)


def api(method, ref, body=None):
    req = urllib.request.Request(f'https://api.supabase.com/v1/projects/{ref}/secrets', method=method, data=json.dumps(body).encode() if body else None,
                                 headers={'Authorization': 'Bearer ' + os.environ['SUPABASE_ACCESS_TOKEN'], 'Content-Type': 'application/json', 'User-Agent': 'givemitz-setup'})
    with urllib.request.urlopen(req, timeout=60) as r:
        t = r.read()
    return json.loads(t) if t.strip() else None


def names(ref):
    return {s['name'] for s in api('GET', ref)}


have = names(STAGING)
new = [n for n in MAKE if n not in have]
if new:
    api('POST', STAGING, [{'name': n, 'value': secrets.token_urlsafe(48)} for n in new])
print('created on staging:', ', '.join(new) or 'nothing was missing')
for label, ref in (('staging', STAGING), ('production', PROD)):
    there = names(ref)
    for n in NEED:
        print(f'{label}: {n} =', 'present' if n in there else 'MISSING')

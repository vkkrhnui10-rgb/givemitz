// Finish 3, part ד: scripts/check-secrets.mjs finds secret-looking values and passes on the repository as it is.
// The fake secrets are assembled at run time, so this file itself never contains one.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const ROOT=fileURLToPath(new URL('../../../',import.meta.url));
const run=args=>spawnSync(process.execPath,[path.join(ROOT,'scripts/check-secrets.mjs'),...args],{cwd:ROOT,encoding:'utf8'});
const b64=o=>Buffer.from(JSON.stringify(o)).toString('base64url');
const jwt=role=>`${b64({alg:'HS256',typ:'JWT'})}.${b64({iss:'supabase',role})}.${'s'.repeat(43)}`;

test('every kind of secret is found, and only file, line and kind are printed',()=>{
 const d=mkdtempSync(path.join(tmpdir(),'secrets-'));
 const cases={
  'a.ts':`const k='${'sb_'+'secret_'+'x'.repeat(30)}'`,
  'b.ts':`const s='${jwt('service_role')}'`,
  'c.pem':`-----BEGIN ${'PRIVATE'} KEY-----\nabc`,
  'd.env':`SUPABASE_SERVICE_ROLE_KEY=${'z'.repeat(40)}`,
  'e.md':`postgres://admin:${'p'.repeat(12)}@db.example.com:5432/x`,
  'f.ts':`const t='${'gh'+'p_'+'A'.repeat(36)}'`,
  'g.ts':`const a='${'AKIA'+'B'.repeat(16)}'`,
 };
 for(const [n,t] of Object.entries(cases))writeFileSync(path.join(d,n),t);
 const r=run(Object.keys(cases).map(n=>path.join(d,n)));
 rmSync(d,{recursive:true,force:true});
 assert.equal(r.status,1,r.stdout);
 for(const n of Object.keys(cases))assert.match(r.stdout,new RegExp(n.replace('.','\\.')+':1: '),n);
 assert.doesNotMatch(r.stdout,/x{30}|z{40}|p{12}|A{36}/,'the secret value itself is never printed');
});
test('public values pass: publishable key, anon JWT, project URL, local test database',()=>{
 const d=mkdtempSync(path.join(tmpdir(),'secrets-'));
 const f=path.join(d,'ok.ts');
 writeFileSync(f,[`const pk='${'sb_'+'publishable_'+'x'.repeat(30)}'`,`const anon='${jwt('anon')}'`,'const u="https://npzqmbtnmmdonupjpvlz.supabase.co"','DB=postgres://postgres:postgres@localhost:5432/x'].join('\n'));
 const r=run([f]);rmSync(d,{recursive:true,force:true});
 assert.equal(r.status,0,r.stdout);
});
test('the repository has no secret',()=>{
 const r=run([]);
 assert.equal(r.status,0,r.stdout);assert.match(r.stdout,/secrets: OK/);
});

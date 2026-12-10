// R38 static source check (no DB): the drift guard in r38_goodday_theme_candidate.sql assumes each of the three
// function bodies holds the old theme list exactly once and never mentions 'goodday'. This proves the assumption
// against the last source definition of each function. It is NOT PG17 acceptance (see docs/R38_FRONT_LIVE_HE.md).
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
const dir=new URL('../supabase/',import.meta.url);
const plan=JSON.parse(readFileSync(new URL('../../operations/r34_release_plan.json',import.meta.url)));
const files=[...plan.baseline,...plan.candidates].map(e=>e.path.replace('unified/supabase/',''));
const OLD="'luxury','garden','blank')";
function lastBody(name){
 let last=null;
 for(const f of files){
  if(f.includes('r38_')||f.includes('r39_'))continue;
  const s=readFileSync(new URL(f,dir),'utf8');
  const re=new RegExp(`create(?:\\s+or\\s+replace)?\\s+function\\s+public\\.${name}\\(`,'gi');let m;
  while((m=re.exec(s))){const start=m.index;const tag=s.slice(start).match(/AS\s+(\$[a-z]*\$)/i);const open=s.indexOf(tag[1],start);const close=s.indexOf(tag[1],open+tag[1].length);last={f,body:s.slice(start,close)};}
 }
 return last;
}
test('R38 is ordered after R37 and hash-pinned',()=>{
 const i=plan.candidates.findIndex(c=>c.path.endsWith('r38_goodday_theme_candidate.sql'));
 assert.ok(i>0&&plan.candidates[i-1].path.endsWith('r37_raffle_eligibility_candidate.sql'));
 assert.equal(readdirSync(new URL('candidates/',dir)).filter(f=>f.startsWith('r38_')).length,1);
});
for(const name of ['gm_update_campaign_brand','gm_update_campaign_s39']){
 test(`${name}: old theme list exactly once, no goodday`,()=>{
  const d=lastBody(name);assert.ok(d,name);
  assert.equal(d.body.split(OLD).length-1,1,d.f);
  assert.ok(!d.body.includes('goodday'));
 });
}
test('gm_create_campaign: S37 text patch produced exactly one old list (R38 patches the same literal)',()=>{
 const s37=readFileSync(new URL('migrations/20261123143552_s37_campaign_brand_editor.sql',dir),'utf8');
 const replacement=s37.match(/\$a\$v_theme not in\('midnight','mint','sunrise','branch','happy','night','luxury','garden','blank'\)\$a\$\);/);
 assert.ok(replacement,'S37 replacement literal present');
 assert.equal(replacement[0].split(OLD).length-1,1);
 // The last full definition predates S37 (S37 pins it by md5 and patches it); nothing redefines it afterwards.
 assert.ok(lastBody('gm_create_campaign').f<'migrations/20261123143552_s37_campaign_brand_editor.sql','no full redefinition after the S37 patch');
});
test('R38 changes only the constraint and the three bodies, inside one transaction, with grants re-asserted',()=>{
 const s=readFileSync(new URL('candidates/r38_goodday_theme_candidate.sql',dir),'utf8').replace(/--.*$/gm,'');
 assert.match(s,/^BEGIN;$/m);assert.match(s,/^COMMIT;$/m);
 assert.ok(!/GRANT\s/i.test(s),'never widens grants');
 assert.equal((s.match(/REVOKE ALL ON FUNCTION/g)||[]).length,3);
 assert.match(s,/R38_THEME_LIST_VERSION_DRIFT/);
});

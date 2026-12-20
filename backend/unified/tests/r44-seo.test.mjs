// R44 static + unit checks (no DB, no network). NOT PG17 acceptance.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {buildSeo,injectHead,sitemapXml,robotsTxt,clip,TITLE_MAX,DESC_MAX} from '../supabase/functions/_shared/seo-core.mjs';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
const sql=read('supabase/candidates/r44_campaign_search_candidate.sql'), code=sql.replace(/--.*$/gm,'');
const fn=read('supabase/functions/campaign-seo/index.ts'), api=read('supabase/functions/campaign-api/index.ts');
const O='https://givemitz.example';

test('limits, hyphen, canonical and robots match the SEO checker rules',()=>{
 const s=buildSeo({name:'שם '.repeat(40)+'—',description:'תיאור '.repeat(60),slug:'siyeret-clavia',indexable:false,origin:O+'/'});
 assert.ok(s.title.length<=TITLE_MAX&&s.description.length<=DESC_MAX);
 assert.doesNotMatch(s.title+s.description,/[–—]/);
 assert.equal(s.canonical,`${O}/c/siyeret-clavia`);
 assert.equal(s.robots,'noindex, nofollow');
 assert.equal(buildSeo({name:'x',description:'',slug:'abcdef',indexable:true,origin:O}).robots,'index, follow, max-image-preview:large');
 assert.doesNotMatch(JSON.stringify(s.jsonld),/"Event"|"Person"|FAQPage|HowTo|SearchAction|aggregateRating/);
});
test('same fixture as the front end (campaign-platform/tests/seo.test.ts) gives the same title and description',()=>{
 const s=buildSeo({name:'סיירת עם כלביא',description:'קמפיין של סניף',slug:'siyeret-clavia',indexable:false,origin:O});
 assert.equal(s.title,'סיירת עם כלביא - קמפיין מעשים טובים | GiveMitz');
 assert.equal(s.description,'קמפיין של סניף');
});
test('injectHead replaces generic tags, escapes user text, makes assets absolute',()=>{
 const shell='<html><head><link rel="icon" href="./favicon.svg"><title>generic</title><meta name="description" content="generic"><script type="module" src="./assets/a.js"></script></head><body></body></html>';
 const html=injectHead(shell,buildSeo({name:'<script>alert(1)</script> "x"',description:'a & b',slug:'abcdef',indexable:true,origin:O}),O);
 assert.ok(!html.includes('generic')); assert.ok(!html.includes('<script>alert'));
 assert.match(html,/src="https:\/\/givemitz\.example\/assets\/a\.js"/);
 assert.equal((html.match(/<title>/g)||[]).length,1);
 assert.match(html,/rel="canonical" href="https:\/\/givemitz\.example\/c\/abcdef"/);
});
test('sitemap lists only valid slugs with a real lastmod; robots allows all and points to the sitemap',()=>{
 const x=sitemapXml(O,[{slug:'abcdef',lastmod:'2026-12-01T10:00:00Z'},{slug:'BAD SLUG',lastmod:'2026-12-01T10:00:00Z'}]);
 assert.match(x,/<loc>https:\/\/givemitz\.example\/c\/abcdef<\/loc><lastmod>2026-12-01<\/lastmod>/); assert.ok(!x.includes('BAD'));
 assert.match(robotsTxt(O),/Allow: \/\n[\s\S]*Sitemap: https:\/\/givemitz\.example\/sitemap\.xml/); assert.doesNotMatch(robotsTxt(O),/Disallow/);
});
test('SQL: opt-in default off, owner-only, public statuses only, service_role only, drift guard, own column (not public_listing)',()=>{
 assert.match(code,/search_indexable boolean NOT NULL DEFAULT false/);
 assert.match(code,/o\.owner_id=p_owner/); assert.match(code,/NOT p_on OR c\.status IN \('FREE_ACTIVE','LIVE','ENDED'\)/);
 assert.match(code,/R44_VERSION_DRIFT/); assert.doesNotMatch(code,/public_listing/);
 assert.equal((code.match(/SECURITY INVOKER SET search_path=''/g)||[]).length,3); assert.doesNotMatch(code,/SECURITY DEFINER/);
 assert.match(code,/REVOKE ALL ON FUNCTION[\s\S]*FROM PUBLIC, anon, authenticated/); assert.match(code,/GRANT EXECUTE ON FUNCTION[\s\S]*TO service_role/);
 assert.doesNotMatch(code,/participants|profiles|submissions|ledger/i);
});
test('Edge: real 404, noindex for opted-out, no secrets in output, GET/HEAD only',()=>{
 assert.match(fn,/404/); assert.match(fn,/x-robots-tag/); assert.match(fn,/method!=='GET'&&req\.method!=='HEAD'/);
 assert.doesNotMatch(fn,/console\.log|SERVICE_ROLE_KEY\)\s*\)\s*$/m);
 assert.match(api,/admin-set-search[\s\S]*gm_set_campaign_search/);
});
test('clip cuts on a word boundary',()=>{assert.ok(clip('אחת שתיים שלוש ארבע חמש',14).endsWith('…'));});
test('injectHead keeps a campaign name with $-patterns literal (no copied HTML, no lost text)',()=>{
 const shell='<html><head><title>g</title></head><body><p>BODY</p></body></html>';
 for(const name of ['a $& b','a $` b',"a $' b",'a $1 b','$$']){
  const html=injectHead(shell,buildSeo({name,description:'d',slug:'abcdef',indexable:true,origin:O}),O);
  assert.equal(html.split('<body>').length,2,name);
  assert.equal(html.split('</head>').length,2,name);
  assert.ok(html.includes(name.replace(/\$\$/,'$$')),name);
 }
});

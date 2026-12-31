/** R44 campaign-seo (candidate, not deployed). Serves /c/<slug>, /sitemap.xml and /robots.txt with real head tags.
 * Route it from the CDN (Cloudflare) for those three paths only. Everything else stays on the static site.
 * Env: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY (server only), GM_PUBLIC_ORIGIN (e.g. https://givemitz.example), GM_SHELL_URL (default <origin>/index.html).
 */
import {createClient} from 'https://esm.sh/@supabase/supabase-js@2.57.4';
import {buildSeo,injectHead,sitemapXml,robotsTxt,SLUG_RE} from '../_shared/seo-core.mjs';
// The first allowed origin is the site's own address (scripts/setup-production.py), so no extra setting is needed.
const ORIGIN=(Deno.env.get('GM_PUBLIC_ORIGIN')||(Deno.env.get('GIVEMITZ_ALLOWED_ORIGINS')||'').split(',')[0].trim()).replace(/\/+$/,'');
const SHELL=Deno.env.get('GM_SHELL_URL')||(ORIGIN?`${ORIGIN}/index.html`:'');
const api=createClient(Deno.env.get('SUPABASE_URL')||'https://localhost.invalid',Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')||'not-configured',{auth:{persistSession:false,autoRefreshToken:false}});
const text=(body:string,type:string,status=200,extra:Record<string,string>={})=>new Response(body,{status,headers:{'content-type':type,'x-content-type-options':'nosniff',...extra}});
// The SPA shell changes only on a site deploy: keep it in memory for 5 minutes per isolate, so a burst of
// /c/<slug> requests (or random slugs) does not turn into one outbound fetch each. Bounded, with a timeout.
let shellCache:{at:number;html:string}|null=null;
async function shell(){
 if(shellCache&&Date.now()-shellCache.at<300_000)return shellCache.html;
 const r=await fetch(SHELL,{headers:{accept:'text/html'},redirect:'error',signal:AbortSignal.timeout(5000)});
 if(!r.ok)throw new Error('shell unavailable');
 const html=await r.text();if(html.length>200_000)throw new Error('shell too large');
 shellCache={at:Date.now(),html};return html;
}
Deno.serve(async req=>{
 try{
  if(req.method!=='GET'&&req.method!=='HEAD')return text('Method not allowed','text/plain',405,{allow:'GET, HEAD'});
  if(!ORIGIN)return text('Not configured','text/plain',503);
  const path=new URL(req.url).pathname.replace(/^\/campaign-seo(?=\/|$)/,'').replace(/\/+$/,'')||'/';
  if(path==='/robots.txt')return text(robotsTxt(ORIGIN),'text/plain; charset=utf-8',200,{'cache-control':'public, max-age=3600'});
  if(path==='/sitemap.xml'){
   const {data,error}=await api.rpc('gm_public_search_listing',{p_limit:5000});
   if(error)throw error;
   return text(sitemapXml(ORIGIN,(data||[]).map((x:{slug:string;lastmod:string})=>x)),'application/xml; charset=utf-8',200,{'cache-control':'public, max-age=3600'});
  }
  const m=/^\/c\/([^/]+)$/.exec(path);
  if(!m||!SLUG_RE.test(m[1]))return text('Not found','text/plain; charset=utf-8',404,{'x-robots-tag':'noindex'});
  const {data,error}=await api.rpc('gm_public_search_page',{p_slug:m[1]});
  if(error)throw error;
  const base=await shell();
  // Unknown or unpublished campaign: a REAL 404 (not a soft 404), still serving the app so a person sees the normal screen.
  // L2: the server repeats the rule too, so an older database function cannot turn an unpublished campaign into a 200
  const published=!!data&&['FREE_ACTIVE','LIVE','ENDED'].includes(String(data.status));
  if(!published)return text(injectHead(base,buildSeo({name:'',description:'',slug:m[1],indexable:false,origin:ORIGIN}),ORIGIN),'text/html; charset=utf-8',404,{'x-robots-tag':'noindex','cache-control':'no-store'});
  const seo=buildSeo({name:data.name,description:data.description,slug:data.slug,indexable:!!data.indexable,origin:ORIGIN});
  return text(injectHead(base,seo,ORIGIN),'text/html; charset=utf-8',200,{...(seo.indexable?{}:{'x-robots-tag':'noindex, nofollow'}),'cache-control':'public, max-age=300'});
 }catch(_e){return text('Service unavailable','text/plain; charset=utf-8',503,{'cache-control':'no-store'});}
});

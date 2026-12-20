// R44 "Google appearance": pure helpers shared by the campaign-seo function and its tests. No I/O.
// Mirrors campaign-platform/src/lib/seo.ts; tests/r44-seo.test.mjs checks both give the same title/description/robots.
export const TITLE_MAX=60, DESC_MAX=155;
const SUFFIX=' - קמפיין מעשים טובים | GiveMitz';
const FALLBACK_DESC='קמפיין מעשים טובים בקהילה. מצטרפים, עושים טוב וצוברים נקודות ביחד.';
export const PUBLIC_STATUSES=['FREE_ACTIVE','LIVE','ENDED'];
export const SLUG_RE=/^[a-z0-9-]{6,100}$/;
export const clean=s=>String(s??'').replace(/[–—‒―]/g,'-').replace(/\s+/g,' ').trim();
export function clip(s,max){const t=clean(s);if(t.length<=max)return t;const cut=t.slice(0,max-1);const sp=cut.lastIndexOf(' ');return `${(sp>max*0.6?cut.slice(0,sp):cut).replace(/[\s,.;:-]+$/,'')}…`;}
export const esc=s=>String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
export function buildSeo({name,description,slug,indexable,origin}){
  const o=String(origin).replace(/\/+$/,'');
  const n=clean(name)||'קמפיין מעשים טובים';
  const room=TITLE_MAX-SUFFIX.length;
  const title=n.length<=room?`${n}${SUFFIX}`:`${clip(n,room)}${SUFFIX}`;
  const desc=clip(clean(description)?description:FALLBACK_DESC,DESC_MAX);
  const canonical=`${o}/c/${slug}`;
  const robots=indexable?'index, follow, max-image-preview:large':'noindex, nofollow';
  const jsonld={'@context':'https://schema.org','@graph':[
    {'@type':'WebPage','@id':`${canonical}#page`,url:canonical,name:title,description:desc,inLanguage:'he',isPartOf:{'@type':'WebSite',name:'GiveMitz',url:o}},
    {'@type':'BreadcrumbList',itemListElement:[{'@type':'ListItem',position:1,name:'GiveMitz',item:o},{'@type':'ListItem',position:2,name:n,item:canonical}]},
    {'@type':'Organization',name:'GiveMitz',url:o}]};
  return {title,description:desc,canonical,robots,indexable:!!indexable,jsonld};
}
/** Head tags inserted into the SPA shell so crawlers that do not run scripts still see them. */
export function headTags(seo){
  const ld=JSON.stringify(seo.jsonld).replace(/</g,'\\u003c');
  return [`<title>${esc(seo.title)}</title>`,
   `<meta name="description" content="${esc(seo.description)}">`,
   `<meta name="robots" content="${esc(seo.robots)}">`,
   `<link rel="canonical" href="${esc(seo.canonical)}">`,
   `<meta property="og:type" content="website"><meta property="og:locale" content="he_IL"><meta property="og:site_name" content="GiveMitz">`,
   `<meta property="og:title" content="${esc(seo.title)}"><meta property="og:description" content="${esc(seo.description)}"><meta property="og:url" content="${esc(seo.canonical)}">`,
   `<meta name="twitter:card" content="summary">`,
   `<script type="application/ld+json">${ld}</script>`].join('\n    ');
}
/** Replaces the shell's generic title/description, makes asset paths absolute (the page is served from /c/<slug>), adds the tags. */
export function injectHead(shell,seo,origin){
  const o=String(origin).replace(/\/+$/,'');
  let html=String(shell)
   .replace(/<title>[\s\S]*?<\/title>/i,'')
   .replace(/<meta\s+name="description"[\s\S]*?>/i,'')
   .replace(/<meta\s+name="robots"[\s\S]*?>/i,'')
   .replace(/(\s(?:href|src)=")\.\//g,`$1${o}/`);
  const tags=headTags(seo);
  return html.replace(/<\/head>/i,()=>`    ${tags}\n  </head>`);
}
export function sitemapXml(origin,rows){
  const o=String(origin).replace(/\/+$/,'');
  const urls=rows.filter(r=>SLUG_RE.test(r.slug)).map(r=>`  <url><loc>${esc(`${o}/c/${r.slug}`)}</loc><lastmod>${new Date(r.lastmod).toISOString().slice(0,10)}</lastmod></url>`);
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.join('\n')}\n</urlset>\n`;
}
// ws-commerce: the static landing pages (/for/<slug>/) are listed in /sitemap-pages.xml, written by the web build.
export const robotsTxt=origin=>`User-agent: *\nAllow: /\n\nSitemap: ${String(origin).replace(/\/+$/,'')}/sitemap.xml\nSitemap: ${String(origin).replace(/\/+$/,'')}/sitemap-pages.xml\n`;

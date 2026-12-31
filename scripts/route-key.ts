// Used by vite.config.ts (route-preload plugin) and tests/perf-routes.test.tsx. No imports: plain data.
/** ES5 source, inlined in index.html: (hash, pathname) -> [route key, slug]. Kept equal to router.parse + initialHash by tests/perf-routes.test.tsx.
 *  part 12: /for/<slug>/ (the static landing pages) is the audience page, so it preloads that page and not the home page. */
export const ROUTE_KEY_JS = "function(h,path){var m=/\\/c\\/([a-z0-9-]{1,100}(?:\\/g\\/[A-Za-z0-9_-]{1,64})?)\\/?$/.exec(path),q=/\\/(pricing|features|schools|branches|help|terms|privacy|accessibility)\\/?(?:index\\.html)?$/.exec(path),f=/\\/for\\/([a-z-]{3,40})\\/?(?:index\\.html)?$/.exec(path);if(h.indexOf('#/')!==0&&m)h='#/c/'+m[1];else if(h.indexOf('#/')!==0&&f)h='#/for/'+f[1];else if(h.indexOf('#/')!==0&&q)h='#/'+q[1];"
  + "if(h.indexOf('#/')!==0)return['home',''];var p=h.slice(2).split('?')[0].split('/');try{p=p.map(decodeURIComponent)}catch(e){return['','']}"
  + "if(p[0]==='')return['home',''];if(p[0]==='for'&&p[1])return/^[a-z]+(?:-[a-z]+){0,4}$/.test(p[1])?['audience',p[1]]:['',''];if(p[0]==='c'&&p[1])return[p[2]==='g'&&p[3]?'group':p[2]==='tv'?'screen':'campaign',p[1]];return['','']}"

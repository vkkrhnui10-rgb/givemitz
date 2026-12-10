// Used by vite.config.ts (route-preload plugin) and tests/perf-routes.test.tsx. No imports: plain data.
/** ES5 source, inlined in index.html: (hash, pathname) -> [route key, slug]. Kept equal to router.parse by tests/perf-routes.test.tsx. */
export const ROUTE_KEY_JS = "function(h,path){var m=/^\\/c\\/([a-z0-9-]{6,100})\\/?$/.exec(path);if(h.indexOf('#/')!==0&&m)h='#/c/'+m[1];"
  + "if(h.indexOf('#/')!==0)return['home',''];var p=h.slice(2).split('?')[0].split('/');try{p=p.map(decodeURIComponent)}catch(e){return['','']}"
  + "if(p[0]==='')return['home',''];if(p[0]==='c'&&p[1])return[p[2]==='g'&&p[3]?'group':p[2]==='tv'?'screen':'campaign',p[1]];return['','']}"

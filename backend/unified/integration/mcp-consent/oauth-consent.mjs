// GiveMitz S50: consent page adapter. Use the existing browser Supabase client.
// Requires a Supabase JS release exposing auth.oauth (including skipBrowserRedirect).
export function validateClient(details, clients) {
  const c=clients.find(x=>x.id===details?.client?.id);
  if(!c || !c.callbacks.includes(details.redirect_uri)) throw new Error('UNAPPROVED_CLIENT');
  const u=new URL(details.redirect_uri);
  if(u.protocol!=='https:'||u.username||u.password||u.hash) throw new Error('INVALID_CALLBACK');
  const scopes=String(details.scope||'').trim().split(/\s+/).filter(Boolean);
  if(scopes.some(s=>!c.scopes.includes(s))) throw new Error('UNAPPROVED_SCOPE');
  return {name:c.name,callback:details.redirect_uri,scopes};
}
export function checkedRedirect(url, callbacks) {
  const u=new URL(url);
  if(u.protocol!=='https:'||u.username||u.password||u.hash) throw new Error('INVALID_CALLBACK');
  const allowed=callbacks.some(raw=>{
    const c=new URL(raw);
    if(c.origin!==u.origin||c.pathname!==u.pathname||c.hash||c.username||c.password) return false;
    for(const k of new Set(c.searchParams.keys())) if(JSON.stringify(c.searchParams.getAll(k))!==JSON.stringify(u.searchParams.getAll(k))) return false;
    return [...u.searchParams.keys()].every(k=>c.searchParams.has(k)||['code','state','error','error_description','error_uri','iss'].includes(k)) && ['code','state','error','error_description','error_uri','iss'].every(k=>u.searchParams.getAll(k).length<=1);
  });
  if(!allowed) throw new Error('UNAPPROVED_CALLBACK');
  return u.href;
}
const value=async p=>{const r=await p;if(r.error||!r.data)throw new Error('AUTH_REQUEST_FAILED');return r.data;};
export async function mountOAuthConsent(root,{supabase,clients,loginPath='/login',location=window.location}){
  const el=(tag,text)=>{const node=document.createElement(tag);if(text!==undefined)node.textContent=text;return node;};
  root.replaceChildren();root.dir='rtl';
  const heading=el('h1','חיבור GiveMitz לעוזר AI');const status=el('p','בודק את בקשת החיבור…');status.setAttribute('role','status');root.append(heading,status);
  try{
    const url=new URL(location.href);const ids=url.searchParams.getAll('authorization_id');
    if(ids.length!==1||!ids[0]||ids[0].length>512||!clients.length)throw new Error('INVALID_REQUEST');
    const id=ids[0];const first=await supabase.auth.getUser();
    if(first.error||!first.data?.user){const l=new URL(loginPath,url.origin);if(l.origin!==url.origin)throw new Error('INVALID_LOGIN');l.searchParams.set('redirect','/oauth/consent?'+new URLSearchParams({authorization_id:id}));location.assign(l.href);return;}
    const user=first.data.user;if(!user.email_confirmed_at)throw new Error('UNVERIFIED_EMAIL');
    const detail=await value(supabase.auth.oauth.getAuthorizationDetails(id));
    if(!('authorization_id' in detail)){location.assign(checkedRedirect(detail.redirect_url,clients.flatMap(c=>c.callbacks)));return;}
    if(detail.authorization_id!==id)throw new Error('REQUEST_CHANGED');
    const info=validateClient(detail,clients);
    status.textContent=`היישום ${info.name} מבקש גישה לחשבון שלך.`;
    root.append(el('p','החיבור מאפשר קריאת קמפיינים ונתונים מצטברים ויצירת טיוטות הודעות. אין הרשאה לשלוח הודעות, לשנות ניקוד, לבצע תשלום או לשנות קמפיין.'),el('p','כתובת החזרה: '+info.callback),el('p','הרשאות זהות מבוקשות: '+(info.scopes.join(', ')||'ללא')));
    const approve=el('button','אישור החיבור');const deny=el('button','דחייה');approve.type=deny.type='button';root.append(approve,deny);
    let busy=false;
    const decide=async yes=>{if(busy)return;busy=true;approve.disabled=deny.disabled=true;try{
      const now=await supabase.auth.getUser();if(now.error||now.data?.user?.id!==user.id||!now.data.user.email_confirmed_at)throw new Error('SESSION_CHANGED');
      const fresh=await value(supabase.auth.oauth.getAuthorizationDetails(id));if(fresh.authorization_id!==id)throw new Error('REQUEST_CHANGED');
      const current=validateClient(fresh,clients);if(current.callback!==info.callback||fresh.client.id!==detail.client.id||JSON.stringify(current.scopes)!==JSON.stringify(info.scopes))throw new Error('REQUEST_CHANGED');
      const method=yes?'approveAuthorization':'denyAuthorization';const result=await value(supabase.auth.oauth[method](id,{skipBrowserRedirect:true}));location.assign(checkedRedirect(result.redirect_url,[info.callback]));
    }catch{status.textContent='לא ניתן להשלים את החיבור. פתחו בקשת חיבור חדשה.';}};
    approve.onclick=()=>decide(true);deny.onclick=()=>decide(false);
  }catch{status.textContent='בקשת החיבור אינה תקינה, אינה מאושרת או שפג תוקפה.';}
}

import { lazy, Suspense, useEffect, useMemo, useState } from 'react'
import { CalendarClock, Copy, ExternalLink, FolderOpen, LayoutDashboard, LifeBuoy, LogOut, MoreHorizontal, Plus, RefreshCw, Share2, ShoppingBag, Smartphone, Users, CopyPlus, Layers, MessageSquareText, Wand2 } from 'lucide-react'
import { generatorApi, NO_CAPS } from '../../api/generator' // ---- ws-generator ----
import { api } from '../../api'
import type { Campaign, CampaignState } from '../../domain/app'
import { STATE_LABEL, TEMPLATE_LABEL } from '../../domain/app'
import { planById } from '../../config/plans'
import { AppBar, tplClass } from '../../components/app/common'
import { ProfileMenu } from '../../components/app/ProfileMenu'
import { Badge, Btn, DemoBadge, Empty, IconBtn, Seg, Skel, StateScreen, copyText, useToast, waHref } from '../../components/ui/kit'
import { errorText } from '../../lib/errors'
import { link } from '../../lib/router'
import { useAsync } from '../../lib/useAsync'
import { ROLE_LABEL } from '../../domain/team'
import './misc.css'
const ClaudeDrafts = lazy(() => import('../../features/mcp/ClaudeDrafts').then((m) => ({ default: m.ClaudeDrafts }))) // ws-mcp

type Filter = 'all' | 'drafts' | 'active' | 'ended'
const inFilter = (f: Filter, s: CampaignState) => f === 'all' || (f === 'drafts' && (s === 'draft' || s === 'ready')) || (f === 'active' && s === 'active') || (f === 'ended' && (s === 'results' || s === 'cancelled'))
const tone: Record<CampaignState, 'neutral' | 'spark' | 'sun' | 'ink' | 'coral'> = { draft: 'neutral', ready: 'sun', active: 'spark', results: 'ink', cancelled: 'coral' }

function left(c: Campaign) {
  if (!c.entitlement.expiresAt) return null
  const h = Math.round((Date.parse(c.entitlement.expiresAt) - Date.now()) / 36e5)
  if (h <= 0) return null
  return h < 48 ? `עוד ${h} שעות` : `עוד ${Math.round(h / 24)} ימים`
}

export function CampaignsPage() {
  const toast = useToast()
  const acc = useAsync(() => api.auth.current(), [])
  const list = useAsync(() => api.campaigns.list(), [])
  const staff = useAsync(() => api.team.mine().catch(() => []), [])
  const genCaps = useAsync(() => generatorApi()?.capabilities().catch(() => NO_CAPS) ?? Promise.resolve(NO_CAPS), []) // ---- ws-generator ----
  const [f, setF] = useState<Filter>('all')
  const rows = useMemo(() => (list.data ?? []).filter((c) => inFilter(f, c.state)), [list.data, f])
  const count = (x: Filter) => (list.data ?? []).filter((c) => inFilter(x, c.state)).length

  if (!acc.loading && !acc.data) {
    return <StateScreen icon={<LayoutDashboard />} color="sky" title="צריך להתחבר" actions={<><Btn variant="dark" href="#/login">התחברות</Btn><Btn variant="ghost" href="#/start">פתיחת קמפיין חדש</Btn></>}>הקמפיינים שלכם שמורים בחשבון. התחברו כדי לראות ולנהל אותם.</StateScreen>
  }

  return (
    <div className="mx">
      <AppBar>
        {api.commerce?.available() && <Btn size="sm" variant="ghost" href="#/purchases" aria-label="רכישות"><ShoppingBag aria-hidden="true" /><span className="mx__lbl">רכישות</span></Btn>}
        <InstallBtn /><Btn size="sm" variant="ghost" href="#/help" aria-label="מרכז הדרכה"><LifeBuoy aria-hidden="true" /><span className="mx__lbl">מרכז הדרכה</span></Btn>
        {acc.data ? <ProfileMenu name={acc.data.name} email={acc.data.email} /> : <IconBtn label="התנתקות" onClick={async () => { await api.auth.signOut(); window.location.hash = '#' }}><LogOut /></IconBtn>}
      </AppBar>
      <main className="container mx__list">
        <header className="mx__lh">
          <div>
            <h1>הקמפיינים שלי</h1>
            <p className="mx__sub">{acc.data ? `שלום ${acc.data.name}. ` : ''}כל קמפיין עם קישור, חבילה ונתונים משלו.</p>
          </div>
          <div className="mx__new"><Btn variant="primary" size="lg" href="#/start"><Plus /> קמפיין חדש</Btn><Btn variant="ghost" size="lg" href="#/new"><Wand2 /> העוזר החכם: מתארים ומקבלים קמפיין</Btn></div>
        </header>
        {(list.data?.length ?? 0) > 3 && <Seg label="סינון קמפיינים" value={f} onChange={setF} items={[
          { id: 'all', label: `הכול (${count('all')})` },
          { id: 'active', label: `פעילים (${count('active')})` },
          { id: 'drafts', label: `טיוטות (${count('drafts')})` },
          { id: 'ended', label: `הסתיימו (${count('ended')})` },
        ]} />}

        {list.error ? (
          <div className="ui-card"><Empty icon={<RefreshCw />} title="לא הצלחנו לטעון את הקמפיינים" action={<Btn variant="dark" onClick={list.reload}>לנסות שוב</Btn>}>בדקו את החיבור לאינטרנט ונסו שוב.</Empty></div>
        ) : list.loading ? (
          <div className="mx__grid" aria-busy="true">{[0, 1, 2].map((i) => <div key={i} className="ui-card mx__cc"><Skel h={96} r={14} /><Skel w="70%" h={20} /><Skel w="40%" /></div>)}</div>
        ) : rows.length === 0 ? (
          <div className="ui-card"><Empty icon={<FolderOpen />} title={f === 'all' ? 'עוד אין קמפיינים' : 'אין כאן קמפיינים'} action={<Btn variant="dark" href="#/start"><Plus /> פתיחת קמפיין</Btn>}>{f === 'all' ? 'ארבע שאלות קצרות, ויש לכם קמפיין עם קישור לשיתוף.' : 'נסו סינון אחר, או פתחו קמפיין חדש.'}</Empty></div>
        ) : (
          <ul className={`mx__grid${rows.length === 1 ? ' mx__grid--one' : ''}`}>
            {rows.map((c) => {
              const p = planById(c.entitlement.plan)
              const url = link.shareUrl(c.slug)
              return (
                <li key={c.id} className="ui-card mx__cc">
                  <a href={link.dashboard(c.id)} className={`mx__cover ${tplClass(c.template)}`} aria-label={`ניהול ${c.name}`}>
                    <span className="mx__state"><Badge tone={tone[c.state]} live={c.state === 'active'}>{STATE_LABEL[c.state]}</Badge>{c.id === 'demo' && <DemoBadge>לדוגמה</DemoBadge>}</span>
                    <b>{c.name}</b>
                  </a>
                  <dl className="mx__meta">
                    <div><dt><Users size={15} /></dt><dd>{p.name} · עד <span className="num">{c.entitlement.maxParticipants}</span></dd></div>
                    <div><dt><CalendarClock size={15} /></dt><dd>{c.state === 'active' ? left(c) ?? 'פעיל' : c.state === 'results' ? 'הזכאות הסתיימה' : c.state === 'cancelled' ? 'בוטל' : `תבנית ${TEMPLATE_LABEL[c.template]}`}</dd></div>
                  </dl>
                  <div className="mx__acts">
                    <Btn size="sm" variant="dark" href={link.dashboard(c.id)}><LayoutDashboard /> ניהול</Btn>
                    <Btn size="sm" variant="ghost" href={link.campaign(c.slug)}><ExternalLink /> דף הקמפיין</Btn>
                    <a className="ui-btn ui-btn--ghost ui-btn--sm" href={waHref(`הצטרפו לקמפיין "${c.name}": ${url}`)} target="_blank" rel="noopener noreferrer"><Share2 aria-hidden="true" /> שיתוף</a>
                    <details className="mx__more">
                      <summary className="ui-icon-btn" aria-label={`עוד פעולות ל${c.name}`} title="עוד פעולות"><MoreHorizontal /></summary>
                      <div className="mx__menu" role="menu">
                        <button type="button" role="menuitem" onClick={async () => toast((await copyText(url)) ? 'הקישור הועתק' : 'לא הצלחנו להעתיק', 'ok')}><Copy /> העתקת הקישור</button>
                        <button type="button" role="menuitem" onClick={async () => {
                          try { const full = await api.campaigns.get(c.id); if (!full) throw new Error('missing'); (await import('../start/cloneDraft')).startClone(full) } catch (x) { toast(errorText(x), 'err') }
                        }}><CopyPlus /> שכפול לקמפיין חדש</button>
                        {genCaps.data?.duplicate && <a role="menuitem" href={`#/duplicate/${c.id}`}><Layers /> שכפול מתקדם</a>}
                        <a role="menuitem" href={`#/pack/${c.id}`}><MessageSquareText /> הודעות ותעודות</a>
                      </div>
                    </details>
                  </div>
                </li>
              )
            })}
          </ul>
        )}
        {acc.data && <Suspense fallback={null}><ClaudeDrafts /></Suspense>}{/* ws-mcp: new-campaign drafts from Claude, after the user's own campaigns */}
        {!!staff.data?.length && (
          <section className="mx__team" aria-labelledby="mx-team">
            <h2 id="mx-team">קמפיינים שאני בצוות שלהם</h2>
            <ul>{staff.data.map((s) => (
              <li key={s.id} className="ui-card"><div><b>{s.name}</b> <Badge tone="sky">{ROLE_LABEL[s.role].t}</Badge></div><Btn size="sm" variant="dark" href={`#/staff/${s.id}`}>פתיחה</Btn></li>
            ))}</ul>
          </section>
        )}
        {api.mode === 'demo' && <p className="mx__fine">מצב הדגמה: הנתונים נשמרים בדפדפן הזה בלבד.</p>}
      </main>
    </div>
  )
}

/** "Install as an app": Chrome/Edge offer it through beforeinstallprompt; elsewhere the button explains the manual way. */
function InstallBtn() {
  const toast = useToast()
  const [ev, setEv] = useState<(Event & { prompt: () => Promise<void> }) | null>(null)
  useEffect(() => { const h = (e: Event) => { e.preventDefault(); setEv(e as Event & { prompt: () => Promise<void> }) }; window.addEventListener('beforeinstallprompt', h); return () => window.removeEventListener('beforeinstallprompt', h) }, [])
  return <Btn size="sm" variant="ghost" aria-label="התקנה כאפליקציה" onClick={() => { if (ev) void ev.prompt(); else toast('להתקנה: בכרום בתפריט ⋮ בוחרים "התקנת GiveMitz". באייפון: שיתוף ← הוספה למסך הבית.', 'ok') }}><Smartphone aria-hidden="true" /><span className="mx__lbl">אפליקציה</span></Btn>
}

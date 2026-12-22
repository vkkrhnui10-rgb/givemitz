/**
 * ws-mcp: connecting Claude to a GiveMitz account (Supabase Auth OAuth 2.1 server consent step) and the list of connected
 * Claude clients with "disconnect". Reached from Supabase's Authorization Path (?authorization_id=…, router.ts) or #/connect/claude.
 * The consent text states exactly what the connector can and cannot do. Nothing is approved without the person's click;
 * after a decision the browser goes back to the client only through an https (or loopback) redirect.
 */
import { useEffect, useState } from 'react'
import { Bot, Check, Lock, ShieldCheck, X } from 'lucide-react'
import { api, type Account } from '../../api'
import { mcpDraftsAccount, type McpConsentDetails } from '../../api/mcpDrafts'
import { errorText } from '../../lib/errors'
import { AppBar } from '../../components/app/common'
import { Btn, Empty, Skel, StateScreen } from '../../components/ui/kit'
import './mcp.css'

const CAN = ['לקרוא נתונים מצטברים של הקמפיינים שאתם מנהלים, כמו שאתם רואים באפליקציה (בלי שמות משתתפים)', 'להכין טיוטות: קמפיין חדש, אוטומציות, תיבות הפתעה, תקצירי פליירים והודעות וואטסאפ']
const CANNOT = ['לפרסם משהו או להפעיל קמפיין', 'לאשר או לדחות דיווחים', 'לתת נקודות או תיבות הפתעה', 'לשלוח הודעות למישהו', 'לשלם או לרכוש']

export function ClaudeConnectPage({ authorizationId }: { authorizationId?: string }) {
  const consent = mcpDraftsAccount()?.consent ?? null
  const [acc, setAcc] = useState<Account | null | undefined>(undefined)
  const [d, setD] = useState<McpConsentDetails | null>(null)
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState<'approve' | 'deny' | null>(null)
  const [grants, setGrants] = useState<{ clientId: string; clientName: string; grantedAt: string }[] | null>(null)
  useEffect(() => { api.auth.current().then(setAcc, () => setAcc(null)) }, [])
  useEffect(() => {
    if (!consent || !acc) return
    if (authorizationId) consent.details(authorizationId).then((x) => (x.kind === 'redirect' ? location.assign(x.url) : setD(x)), (e) => setErr(errorText(e)))
    else consent.grants().then(setGrants, (e) => setErr(errorText(e)))
  }, [consent, acc, authorizationId])

  if (!consent) return <StateScreen icon={<Bot />} color="sky" title="חיבור Claude לא פעיל כאן">החיבור ל-Claude נפתח רק בגרסה המחוברת, אחרי שבעל המערכת מפעיל אותו. גם כשהוא פעיל, Claude רק קורא נתונים מצטברים ומכין טיוטות שמחכות לאישור שלכם.</StateScreen>
  if (acc === undefined) return <StateScreen icon={<Bot />} title="רגע…">בודקים את החשבון.</StateScreen>
  if (!acc) return <StateScreen icon={<Lock />} color="sky" title="צריך להתחבר" actions={<Btn variant="dark" href="#/login">התחברות</Btn>}>כדי לחבר את Claude, התחברו קודם לחשבון GiveMitz שלכם. אחרי ההתחברות חזרו ל-Claude ולחצו שוב על חיבור.</StateScreen>
  if (err) return <StateScreen alert icon={<X />} color="coral" title="לא הצלחנו להמשיך" actions={<Btn variant="ghost" href="#/campaigns">לקמפיינים שלי</Btn>}>{err} אפשר לחזור ל-Claude ולנסות לחבר שוב.</StateScreen>

  const decide = async (op: 'approve' | 'deny') => {
    if (!d) return
    setBusy(op)
    try { location.assign(op === 'approve' ? await consent.approve(d.authorizationId) : await consent.deny(d.authorizationId)) } catch (e) { setErr(errorText(e)); setBusy(null) }
  }
  return (
    <>
      <AppBar home="#/campaigns" />
      <main className="ui-page ui-page--narrow mcp-cn">
        {authorizationId ? (!d ? <div aria-busy="true"><Skel h={28} w="60%" /><Skel h={160} /></div> : (
          <section className="mcp-cn__card" aria-labelledby="mcp-cn-h">
            <header className="ui-page-head"><div className="ui-page-head__t"><span className="ui-page-head__eyebrow">חיבור Claude</span><h1 id="mcp-cn-h"><ShieldCheck aria-hidden="true" /> לחבר את {d.clientName || 'Claude'} לחשבון שלכם?</h1></div></header>
            <div className="ui-card ui-stack">
            <p>החשבון: <b dir="ltr">{d.email || acc.email}</b>{d.redirectHost && <> · חוזרים אל <b dir="ltr">{d.redirectHost}</b></>}</p>
            <h2 className="ui-h3">מה {d.clientName || 'Claude'} יוכל לעשות</h2>
            <ul className="mcp-cn__ok">{CAN.map((t) => <li key={t}><Check aria-hidden="true" /> {t}</li>)}</ul>
            <h2 className="ui-h3">מה הוא לא יכול לעשות</h2>
            <ul className="mcp-cn__no">{CANNOT.map((t) => <li key={t}><X aria-hidden="true" /> {t}</li>)}</ul>
            <p className="ui-fine">כל טיוטה מחכה לכם בדשבורד, ב"טיוטות מ-Claude", ונכנסת לקמפיין רק כשתלחצו עליה. כל פעולה של החיבור נרשמת. אפשר לנתק בכל רגע בכתובת ‎#/connect/claude.</p>
            {d.scopes.length > 0 && <p className="ui-fine">הרשאות מבוקשות: <span dir="ltr">{d.scopes.join(' ')}</span></p>}
            <div className="mcp__acts">
              <Btn variant="primary" onClick={() => void decide('approve')} busy={busy === 'approve'} disabled={!!busy}>אישור החיבור</Btn>
              <Btn variant="ghost" onClick={() => void decide('deny')} busy={busy === 'deny'} disabled={!!busy}>ביטול</Btn>
            </div>
            </div>
          </section>
        )) : (
          <section className="mcp-cn__card" aria-labelledby="mcp-cn-h">
            <header className="ui-page-head"><div className="ui-page-head__t"><span className="ui-page-head__eyebrow">חיבור Claude</span><h1 id="mcp-cn-h"><Bot aria-hidden="true" /> החיבורים שלכם ל-Claude</h1><p className="ui-page-head__sub">Claude מכין טיוטות בלבד. כל טיוטה מחכה לאישור שלכם בדשבורד.</p></div></header>
            <div className="ui-card">
            {!grants ? <Skel h={60} /> : grants.length === 0 ? <Empty icon={<Bot />} title="אין כרגע חיבורים פעילים">כשתחברו את Claude לחשבון, החיבור יופיע כאן ותוכלו לנתק אותו בכל רגע.</Empty> : (
              <ul className="mcp-cn__list">{grants.map((g) => (
                <li key={g.clientId}><span><b>{g.clientName || 'Claude'}</b><small> מחובר מאז {new Date(g.grantedAt).toLocaleDateString('he-IL')}</small></span>
                  <Btn size="sm" variant="ghost" onClick={async () => { try { await consent.revoke(g.clientId); setGrants(grants.filter((x) => x.clientId !== g.clientId)) } catch (e) { setErr(errorText(e)) } }}>ניתוק</Btn></li>
              ))}</ul>
            )}
            </div>
          </section>
        )}
      </main>
    </>
  )
}

/**
 * Student entry (ws-schools), #/claim/<slug>. Two ways in, both binding THIS device like the existing join/recovery flow:
 *  - a personal card (?k=…): the card's key is a recovery key; the existing recover-profile flow binds the device and rotates it.
 *  - a class code (?code=… or typed): pick your name from the class list (only names nobody has taken yet), confirm.
 * The key is removed from the address bar at once, so it does not stay in the browser history.
 */
import { useEffect, useRef, useState } from 'react'
import { business } from '../../config/business'
import { GraduationCap, KeyRound, LogIn, ShieldCheck } from 'lucide-react'
import { api, ForbiddenError, isLiveBuild, RejectedError, UncertainError } from '../../api'
import { PRIVACY_NOTE, schoolsFor, validClassCode, type ClassListing } from '../../api/schools'
import { COLORS, type Profile } from '../../domain/app'
import { useAsync } from '../../lib/useAsync'
import { link } from '../../lib/router'
import { AppBar } from '../../components/app/common'
import { Banner, Btn, StateScreen, Skel } from '../../components/ui/kit'
import { Turnstile } from '../../components/app/Turnstile'
import { schoolErrorText } from './text'
import { KeepCode } from '../participant/KeepCode'
import './schools.css'

const param = (k: string) => new URLSearchParams(location.hash.split('?')[1] ?? '').get(k)
/** Demo: the device store the campaign page reads (live: the adapter already stored the credential). */
function rememberDemo(cid: string, p: Profile) {
  const k = `givemitz:device:${cid}`
  let s: { profiles: Profile[]; activeId?: string } = { profiles: [] }
  try { s = JSON.parse(localStorage.getItem(k) ?? 'null') ?? s } catch { /* fresh */ }
  localStorage.setItem(k, JSON.stringify({ profiles: [...s.profiles.filter((x) => x.id !== p.id), p], activeId: p.id }))
}

export function ClaimPage({ slug }: { slug: string }) {
  const c = useAsync(() => api.campaigns.bySlug(slug), [slug])
  const key = useRef(param('k'))
  const [codeIn, setCodeIn] = useState(param('code') ?? '')
  useEffect(() => { if (location.hash.includes('?')) history.replaceState(null, '', `#/claim/${slug}`) }, [slug])
  const [done, setDone] = useState<string | null>(null)
  const [code, setCode] = useState<string | null>(null)
  const [sure, setSure] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [list, setList] = useState<ClassListing | null>(null)
  const [pick, setPick] = useState<string>('')
  const [human, setHuman] = useState<string | null>(null)
  const [nonce, setNonce] = useState(0)
  const camp = c.data
  const live = !!camp && !camp.demo && isLiveBuild
  const sch = camp ? schoolsFor(camp) : null

  // personal card: one attempt on load, through the existing recovery flow
  useEffect(() => {
    if (!camp || !key.current) return
    const k = key.current; key.current = null
    setBusy(true)
    api.profiles.restore(camp.id, k).then((p) => {
      if (!p) { setErr(camp.orgKind === 'school' ? 'הכרטיס לא תקף. אולי הודפס כרטיס חדש במקומו. בקשו מהמורה כרטיס חדש או קוד כיתה.' : 'הקישור כבר נוצל, או שהוכן קישור חדש במקומו. בקשו מהמארגנים קישור חדש.'); return }
      if (camp.demo) rememberDemo(camp.id, p)
      setDone(p.name)
    }, (e) => setErr(e instanceof UncertainError ? 'לא בטוח שהכניסה הושלמה. סרקו את הכרטיס שוב.' : schoolErrorText(e))).finally(() => setBusy(false))
  }, [camp])

  if (c.error || (c.data === null && !c.loading)) return <StateScreen alert icon={<GraduationCap />} color="coral" title="לא מצאנו את הקמפיין" actions={<Btn variant="ghost" href="#/">לדף הבית</Btn>}>בדקו את הקישור או בקשו מהמורה קישור חדש.</StateScreen>
  if (!camp) return <div className="sch"><AppBar /><main className="ui-page ui-page--narrow sch__main"><Skel h={40} /><Skel h={120} /></main></div>
  if (done) return (
    <StateScreen icon={<LogIn />} color="spark" title={`ברוכים הבאים, ${done}!`} actions={<div className="sch-claim__keep">
      <Btn size="lg" block href={link.campaign(camp.slug)}>לקמפיין</Btn>
      {code && <><p>מחליפים טלפון? עם הקוד הזה חוזרים לפרופיל. שמרו אותו עכשיו, הוא רק שלכם.</p><KeepCode code={code} who={done} campaign={camp.name} /></>}
    </div>}>המכשיר הזה מחובר עכשיו לפרופיל שלכם. {camp.orgKind === 'school' ? 'מכאן מדווחים על שיעורים ומטלות.' : 'כל הנקודות שלכם כאן.'}</StateScreen>
  )

  const find = async (e: React.FormEvent) => {
    e.preventDefault(); if (!sch) return
    setErr(null); setBusy(true)
    try { const l = await sch.classList(camp.id, codeIn); setList(l); setPick('') } catch (x) { setErr(x instanceof ForbiddenError || (x instanceof RejectedError && x.code === 'FORBIDDEN') ? 'הקוד לא נמצא. בדקו אותו עם המורה.' : schoolErrorText(x)) } finally { setBusy(false) }
  }
  const claim = async () => {
    if (!sch || !list || !pick) return
    setErr(null); setBusy(true)
    try {
      const r = await sch.claim(camp.id, codeIn, pick, { challenge: human ?? undefined })
      if (camp.demo) rememberDemo(camp.id, { id: r.profileId, name: r.alias, groupId: r.groupId ?? undefined, color: COLORS[0], restoreCode: r.recoveryKey })
      setCode(r.recoveryKey); setDone(r.alias)
    } catch (x) { setErr(x instanceof UncertainError ? 'לא בטוח שהכניסה הושלמה. נסו שוב: זה בטוח.' : schoolErrorText(x)); setHuman(null); setNonce((n) => n + 1) }
    finally { setBusy(false) }
  }
  return (
    <div className="sch">
      <AppBar />
      <main className="ui-page ui-page--narrow sch__main sch-claim" aria-busy={busy}>
        <header className="ui-page-head"><div className="ui-page-head__t">
          <h1><GraduationCap aria-hidden="true" /> כניסה לתלמידים</h1>
          <p className="ui-page-head__sub">{camp.name}</p>
        </div></header>
        {err && <Banner tone="danger">{err}</Banner>}
        {!sch ? <Banner tone="info">הכניסה עם קוד כיתה עוד לא פתוחה בקמפיין הזה. היכנסו מדף הקמפיין.</Banner> : !list ? (
          <form className="ui-card ui-stack" onSubmit={find}>
            <label className="ui-field"><span className="ui-field__label">קוד הכיתה מהמורה</span>
              <input className="ui-input ui-input--ltr num sch-claim__code" value={codeIn} onChange={(e) => setCodeIn(e.target.value.toUpperCase())} maxLength={14} autoComplete="off" spellCheck={false} required inputMode="text" aria-describedby="code-hint" /></label>
            <small id="code-hint" className="sch__hint">8 אותיות ומספרים. יש לכם כרטיס עם QR? פשוט סורקים אותו.</small>
            <Btn type="submit" size="lg" block busy={busy} disabled={!validClassCode(codeIn)}><KeyRound /> המשך</Btn>
          </form>
        ) : (
          <div className="ui-card ui-stack">
            <fieldset className="sch-names"><legend>כיתה {list.groupName}: מי אתם?</legend>
              {!list.students.length ? <p>כל השמות בכיתה כבר נבחרו. אם שמכם לא מופיע, פנו למורה.</p> : list.students.map((s) => (
                <label key={s.id} className={`sch-names__item${pick === s.id ? ' is-on' : ''}`}><input type="radio" name="me" value={s.id} checked={pick === s.id} onChange={() => { setPick(s.id); setSure(false) }} /> {s.alias}</label>
              ))}
            </fieldset>
            {live && pick && <Turnstile onToken={setHuman} nonce={nonce} />}
            {!sure ? <Btn size="lg" block disabled={!pick} onClick={() => setSure(true)}><LogIn /> זה אני</Btn> : (
              <div className="sch-claim__sure" role="group" aria-label="אישור השם">
                <b>השם שלך: {list.students.find((s) => s.id === pick)?.alias}?</b>
                <Btn size="lg" block busy={busy} disabled={live && !human} onClick={claim}>כן, זה השם שלי</Btn>
                <Btn variant="ghost" block disabled={busy} onClick={() => { setSure(false); setPick('') }}>לא, לבחור שם אחר</Btn>
              </div>
            )}
            <button type="button" className="ui-link" onClick={() => setList(null)}>קוד אחר</button>
            <small className="sch__hint">בחרו רק את השם שלכם. אחרי הבחירה השם נעלם מהרשימה. השם שלכם לא כאן, או החלפתם טלפון? בקשו מהמורה קישור חזרה.</small>
          </div>
        )}
        <details className="sch-claim__privacy"><summary><ShieldCheck aria-hidden="true" /> מה נשמר עליי?</summary><p>{PRIVACY_NOTE.stored}</p><p>{PRIVACY_NOTE.deletion}</p><p>מפעיל השירות: {business.owner}, {business.phone}. אפשר לבקש לראות, לתקן או למחוק. <a href="#/privacy" target="_blank" rel="noopener">מדיניות הפרטיות</a></p></details>
      </main>
    </div>
  )
}

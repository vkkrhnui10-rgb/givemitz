/**
 * Real raffle draws for the campaign owner (live; R29/R36/R79). Before launch: the plan is written into the campaign
 * rules and waits for GiveMitz approval, which freezes the rules. After launch: one draw per closed day, then the final.
 * The server picks the winners; this screen only asks, once, with a request id that is reused after an uncertain answer.
 */
import { count } from '../../lib/count'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { useReportAddon } from '../addons/report'
import { CalendarDays, CheckCircle2, Clock3, Lock, ShieldCheck, Trophy } from 'lucide-react'
import type { Campaign } from '../../domain/app'
import type { RaffleAward, RaffleDrawState, RaffleDrawsApi, RaffleReview } from '../../api/raffleDraws'
import { UnavailableError, UncertainError } from '../../api/contracts'
import { Badge, Banner, Btn, Modal, Skel, Toggle, useToast } from '../../components/ui/kit'
import { errorText } from '../../lib/errors'
import { buildRules, campaignDays, displayRules, hasPlan, parseRules, planProblems, type RafflePlan } from '../../domain/rafflePlan'

const DEFAULT_INTRO = 'הגרלה בין משתתפי הקמפיין. כל כרטיס הוא סיכוי אחד. ההגרלה נעשית פעם אחת לכל יום ופעם אחת בסוף הקמפיין, והזוכים מקבלים הודעה מהמארגנים.'
const toList = (s: string) => s.split(/[,،\n]/).map((x) => x.trim()).filter(Boolean)
const israelDay = (t = Date.now()) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem', year: 'numeric', month: '2-digit', day: '2-digit' }).format(t)
const dayLabel = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString('he-IL', { weekday: 'short', day: 'numeric', month: 'numeric' })
const reqKey = (cid: string, what: string) => `gm:raffle-draw:v1:${cid}:${what}`
function requestId(cid: string, what: string): string {
  try { const k = reqKey(cid, what), old = localStorage.getItem(k); if (old) return old; const v = crypto.randomUUID(); localStorage.setItem(k, v); return v } catch { return crypto.randomUUID() }
}
const settle = (cid: string, what: string) => { try { localStorage.removeItem(reqKey(cid, what)) } catch { /* storage off */ } }

export function RaffleDrawsOwner({ c, r, save }: { c: Campaign; r: RaffleDrawsApi; save: (patch: Partial<Campaign>, msg?: string) => Promise<void> }) {
  const [rev, setRev] = useState<RaffleReview | null>(null)
  const [err, setErr] = useState<unknown>(null)
  const load = useCallback(() => { setErr(null); r.review(c.id).then(setRev, setErr) }, [c.id, r])
  useEffect(load, [load, c.rules])
  const prelaunch = c.state === 'draft' || c.state === 'ready'
  useReportAddon(rev ? { key: 'raffle', on: !!rev.approval, status: rev.approval ? 'התקנון אושר, ההגרלות פעילות' : hasPlan(parseRules(rev.rules)) ? 'התקנון מחכה לאישור' : undefined } : null)
  return (
    <section aria-labelledby="ft-draws">
      <h2 id="ft-draws" className="ft__h">הגרלה בקמפיין</h2>
      <article className={`ui-card ft rd${rev?.approval ? ' is-on' : ''}`} style={{ ['--c' as string]: 'var(--sun)' }}>
        <div className="ft__top"><span className="ft__ico" aria-hidden="true"><Trophy /></span>
          {rev?.approval ? <Badge tone="spark"><ShieldCheck size={12} /> התקנון אושר</Badge> : rev && hasPlan(parseRules(rev.rules)) ? <Badge><Clock3 size={12} /> ממתין לאישור</Badge> : null}
        </div>
        <h3>הגרלה יומית והגרלה סופית</h3>
        {err ? (err instanceof UnavailableError ? <p className="ft__note">ההגרלה עוד לא פתוחה בקמפיין הזה.</p> : <><p className="ft__note">{errorText(err)}</p><Btn size="sm" variant="ghost" onClick={load}>לנסות שוב</Btn></>)
          : !rev ? <Skel h={120} />
          : rev.approval ? (prelaunch || !c.runId ? <Approved rev={rev} c={c} /> : <Draws c={c} r={r} rev={rev} />)
          : prelaunch && !rev.hasRun ? <PlanEditor c={c} rev={rev} save={save} />
          : <Banner tone="info">ההגרלה לא אושרה לפני שהקמפיין יצא לדרך, ולכן אי אפשר להגריל בקמפיין הזה. בקמפיין הבא מגדירים את ההגרלה כאן לפני ההפעלה.</Banner>}
      </article>
    </section>
  )
}

function PlanEditor({ c, rev, save }: { c: Campaign; rev: RaffleReview; save: (patch: Partial<Campaign>, msg?: string) => Promise<void> }) {
  const saved = useMemo(() => parseRules(rev.rules ?? c.rules), [rev.rules, c.rules])
  const days = useMemo(() => campaignDays(c.startsAt, c.durationHours), [c.startsAt, c.durationHours])
  const [intro, setIntro] = useState(saved.intro || DEFAULT_INTRO)
  const [daily, setDaily] = useState<Record<string, string>>(() => Object.fromEntries(Object.entries(saved.daily).map(([d, p]) => [d, p.join(', ')])))
  const [all, setAll] = useState('')
  const [final, setFinal] = useState(saved.final.join(', '))
  const [allTickets, setAllTickets] = useState(hasPlan(saved) ? saved.allTickets : true)
  const [busy, setBusy] = useState(false)
  const plan: RafflePlan = { intro, daily: Object.fromEntries(Object.entries(daily).map(([d, s]) => [d, toList(s)]).filter(([, p]) => p.length)), final: toList(final), allTickets }
  const text = buildRules(plan), probs = planProblems(plan)
  const unchanged = hasPlan(saved) && text === (rev.rules ?? '').trim()
  const outside = Object.keys(plan.daily).filter((d) => !days.includes(d))
  const fillAll = () => { if (!all.trim()) return; setDaily(Object.fromEntries(days.map((d) => [d, all]))) }
  // a raffle nobody has tickets for: when no mission gives any, every report gives one (it can be changed in each mission)
  const noTickets = c.tasks.length > 0 && !c.tasks.some((t) => t.active && (t.tickets ?? 0) > 0)
  const submit = async () => { setBusy(true); try { await save({ rules: text, ...(noTickets ? { tasks: c.tasks.map((t) => (t.active ? { ...t, tickets: 1 } : t)) } : {}) }, 'התקנון נשמר. עכשיו הוא ממתין לאישור צוות GiveMitz.') } finally { setBusy(false) } }
  return (
    <div className="ui-stack rd__edit">
      <p className="ft__note">מגדירים כאן, לפני ההפעלה, אילו פרסים מוגרלים בכל יום ובסוף. הכול נכתב לתקנון הקמפיין שהמשתתפים רואים. צוות GiveMitz מאשר את התקנון, ואחרי האישור הוא ננעל ואי אפשר לשנות אותו.</p>
      {!rev.privateProgress && <Banner tone="warn">בקמפיין הזה ההתקדמות האישית לא מוגדרת כפרטית, ולכן אי אפשר לאשר בו הגרלה. פנו לצוות GiveMitz.</Banner>}
      <label className="ui-field"><span className="ui-field__label">מה כתוב בתקנון על ההגרלה</span>
        <textarea className="ui-textarea" rows={4} maxLength={1200} value={intro} onChange={(e) => setIntro(e.target.value.replace(/[<>]/g, ''))} /></label>

      <fieldset className="rd__days"><legend><CalendarDays size={16} aria-hidden="true" /> הגרלה יומית (לא חובה)</legend>
        <p className="ui-field__hint">פרסים לכל יום, מופרדים בפסיק, לפי סדר ההגרלה. בכל יום כל משתתף יכול לזכות פעם אחת. עד 5 פרסים ביום.</p>
        {days.length > 1 && <div className="rd__fill"><input className="ui-input" value={all} onChange={(e) => setAll(e.target.value)} placeholder="אותו פרס לכל הימים, למשל: שובר לחנות ספרים" aria-label="פרס לכל הימים" /><Btn size="sm" variant="ghost" onClick={fillAll} disabled={!all.trim()}>מילוי לכל הימים</Btn></div>}
        <ul className="rd__list">{days.map((d) => (
          <li key={d}><span className="num">{dayLabel(d)}</span><input className="ui-input" value={daily[d] ?? ''} onChange={(e) => setDaily((x) => ({ ...x, [d]: e.target.value }))} placeholder="בלי הגרלה ביום הזה" aria-label={`פרסים ל-${dayLabel(d)}`} /></li>
        ))}</ul>
        {!days.length && <p className="ui-field__hint">קבעו תאריך התחלה ומשך בכללים ותאריכים, והימים יופיעו כאן.</p>}
      </fieldset>

      <fieldset className="rd__days"><legend><Trophy size={16} aria-hidden="true" /> הגרלה סופית (לא חובה)</legend>
        <label className="ui-field"><span className="ui-field__label">פרסים, מופרדים בפסיק, מהגדול לקטן (לפחות 2)</span>
          <input className="ui-input" value={final} onChange={(e) => setFinal(e.target.value)} placeholder="למשל: אופניים, קסדה, ספר" /></label>
        <div className="ft__row"><Toggle checked={allTickets} label="כל הכרטיסים משתתפים בסופית" onChange={setAllTickets} /><span>בסופית משתתפים כל הכרטיסים: הפתעה יומית, משימות ומתנות מהמנהל. כבוי: רק כרטיסי ההפתעה היומית.</span></div>
      </fieldset>

      {noTickets && <Banner tone="info">עכשיו אף משימה לא נותנת כרטיסי הגרלה. בשמירה כל דיווח שמאושר ייתן <b>כרטיס אחד</b>. אפשר לשנות בכל משימה.</Banner>}
      {outside.length > 0 && <Banner tone="warn">יש פרסים בימים שמחוץ לתאריכי הקמפיין: {outside.join(', ')}. ימים כאלה לא יאושרו.</Banner>}
      {probs.length > 0 && <ul className="rd__probs" role="alert">{probs.map((p) => <li key={p}>{p}</li>)}</ul>}
      <details className="rd__preview"><summary>כך המשתתפים יראו את התקנון</summary><pre dir="rtl">{displayRules(text)}</pre></details>
      {unchanged ? <Banner tone="info"><b>נשמר בתקנון וממתין לאישור.</b> צוות GiveMitz בודק ומאשר. אפשר לשנות עד האישור.</Banner>
        : <Btn variant="dark" busy={busy} disabled={probs.length > 0 || outside.length > 0} onClick={submit}>שמירה בתקנון ושליחה לאישור</Btn>}
      <p className="ui-field__hint">אחרי האישור צריך להפעיל את הקמפיין כך שכל ימי ההגרלה יהיו בתוכו. אם ההפעלה מאוחרת מהיום הראשון, ההפעלה תיחסם.</p>
    </div>
  )
}

function Approved({ rev, c }: { rev: RaffleReview; c: Campaign }) {
  const days = Object.keys(rev.daily ?? {}).sort()
  return (
    <div className="ui-stack">
      {!c.tasks.some((t) => t.active && (t.tickets ?? 0) > 0) && <Banner tone="warn">אף משימה לא נותנת כרטיסי הגרלה, ולכן יהיו רק כרטיסים של ההפתעה היומית. בלשונית המשימות אפשר לקבוע כמה כרטיסים נותן כל דיווח.</Banner>}
      <p className="rd__ok"><CheckCircle2 aria-hidden="true" /> התקנון אושר וננעל. ההגרלות ייפתחו אחרי ההפעלה.</p>
      {days.length > 0 && <p className="ft__note">הגרלה יומית ב-<b className="num">{days.length}</b> ימים, מ-{dayLabel(days[0])} עד {dayLabel(days[days.length - 1])}. כדי שההפעלה תעבור, הפעילו את הקמפיין עד {dayLabel(days[0])}.</p>}
      {rev.final && <p className="ft__note">בסוף הקמפיין: {rev.final.join(', ')}.</p>}
      {c.state === 'cancelled' && <Banner tone="danger">הקמפיין בוטל.</Banner>}
    </div>
  )
}

function Winners({ awards }: { awards: RaffleAward[] }) {
  return <ul className="rd__win">{awards.map((a, i) => <li key={i}><span>{a.prize}</span>{a.awarded ? <b>{a.winner ?? 'משתתף/ת'}</b> : <small className="ui-muted">לא הוענק: לא היו מספיק כרטיסים</small>}{a.tickets != null && <small className="ui-muted num">מתוך {count(a.tickets, 'כרטיס אחד', 'כרטיסים')}</small>}</li>)}</ul>
}

function Draws({ c, r, rev }: { c: Campaign; r: RaffleDrawsApi; rev: RaffleReview }) {
  const toast = useToast()
  const [st, setSt] = useState<RaffleDrawState | null>(null)
  const [err, setErr] = useState<unknown>(null)
  const [ask, setAsk] = useState<{ what: string; label: string } | null>(null)
  const [busy, setBusy] = useState(false)
  const run = c.runId!
  const load = useCallback(() => { setErr(null); r.state(c.id, run).then(setSt, setErr) }, [c.id, r, run])
  useEffect(load, [load])
  const today = israelDay()
  const ended = c.state === 'results' || !!st?.final.closed
  const draw = async () => {
    if (!ask) return
    setBusy(true)
    const what = ask.what, req = requestId(c.id, what)
    try {
      const res = what === 'final' ? await r.drawFinal(c.id, run, req) : await r.drawDay(c.id, run, what, req)
      settle(c.id, what)
      toast(res.already ? 'ההגרלה כבר נעשתה קודם. אלה הזוכים.' : 'ההגרלה נעשתה. הזוכים נשמרו.', 'ok')
      setAsk(null); load()
    } catch (e) {
      // an uncertain answer keeps the request id: pressing again returns the same receipt, never a second draw
      if (!(e instanceof UncertainError)) settle(c.id, what)
      toast(errorText(e), e instanceof UncertainError ? 'info' : 'err')
    } finally { setBusy(false) }
  }
  if (err) return <><p className="ft__note">{errorText(err)}</p><Btn size="sm" variant="ghost" onClick={load}>לנסות שוב</Btn></>
  if (!st) return <Skel h={140} />
  const days = Object.keys(st.daily.schedule ?? rev.daily ?? {}).sort()
  return (
    <div className="ui-stack">
      {days.length > 0 && (
        <div className="rd__block"><h4><CalendarDays size={16} aria-hidden="true" /> הגרלות יומיות</h4>
          <ul className="rd__dlist">{days.map((d) => {
            const done = st.daily.results[d], closed = d < today
            return (
              <li key={d}><span className="rd__d num">{dayLabel(d)}</span>
                {done ? <Winners awards={done} />
                  : closed ? <Btn size="sm" onClick={() => setAsk({ what: d, label: `ההגרלה של ${dayLabel(d)}` })}>הגרלה</Btn>
                  : <small className="ui-muted"><Lock size={12} aria-hidden="true" /> {d === today ? 'נפתח בחצות, כשהיום נגמר' : 'עוד לא הגיע'}</small>}
              </li>
            )
          })}</ul>
        </div>
      )}
      {st.final.prizes && (
        <div className="rd__block"><h4><Trophy size={16} aria-hidden="true" /> הגרלה סופית</h4>
          {st.final.result ? <Winners awards={st.final.result} />
            : ended ? <Btn onClick={() => setAsk({ what: 'final', label: 'ההגרלה הסופית' })}><Trophy /> הגרלה סופית</Btn>
            : <p className="ft__note"><Lock size={12} aria-hidden="true" /> נפתחת אחרי סוף הקמפיין. פרסים: {st.final.prizes.join(', ')}.</p>}
        </div>
      )}
      <Modal open={!!ask} onClose={() => !busy && setAsk(null)} title={ask ? `לבצע את ${ask.label}?` : ''} width={420}
        foot={<><Btn variant="ghost" disabled={busy} onClick={() => setAsk(null)}>ביטול</Btn><Btn variant="dark" busy={busy} onClick={draw}>כן, להגריל</Btn></>}>
        <p>המערכת מגרילה את הזוכים מתוך כל הכרטיסים, פעם אחת בלבד. אי אפשר לבטל או להגריל שוב, והתוצאה נשמרת עם קבלה.</p>
      </Modal>
    </div>
  )
}

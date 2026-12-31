import { count } from '../../lib/count'
import { Ticket as TicketIcon } from 'lucide-react'
/**
 * Raffle tickets on a LIVE campaign (server R78). A ticket comes from the daily surprise, from an approved task (the manager sets how many
 * tickets each task gives) or straight from the manager as a reward. The numbers and the odds are the server's: the page only shows them.
 */
import { useCallback, useEffect, useState } from 'react'
import type { Campaign } from '../../domain/app'
import { Btn, Toggle, useToast } from '../../components/ui/kit'
import { errorText } from '../../lib/errors'
import type { ExtrasApi, MyTickets, TicketTable } from '../../api/extras'
import './raffle.css'

const word = (n: number) => (n === 1 ? 'כרטיס אחד' : `${n.toLocaleString('he-IL')} כרטיסים`)

/** Campaign page: "your tickets", where they came from, and your odds. Renders nothing before a profile is chosen. */
export function TicketsLiveCard({ c, x, pid }: { c: Campaign; x: ExtrasApi; pid?: string }) {
  const [t, setT] = useState<MyTickets | null>(null)
  useEffect(() => { setT(null); if (pid) x.myTickets(c.id, pid).then(setT, () => setT(null)) }, [c.id, pid, x])
  if (!pid || !t || (t.total === 0 && !t.wins?.length)) return null
  return (
    <section className="cp__card rfp" aria-labelledby="cp-tix">
      <div className="cp__cardh"><h2 id="cp-tix">🎟️ הכרטיסים שלך להגרלה</h2></div>
      {t.wins?.map((w, i) => <p key={i} className="rfp__won" role="status">🎉 <b>זכית ב{w.day ? 'הגרלה היומית' : 'הגרלה הסופית'}!</b> הפרס: {w.prize}. פנו למארגנים כדי לקבל אותו.</p>)}
      <p className="rfp__mine"><b className="num">{t.total.toLocaleString('he-IL')}</b> {t.total === 1 ? 'כרטיס' : 'כרטיסים'}{t.finalPool > 0 && <>, סיכוי של <b className="num">{t.chancePct.toLocaleString('he-IL')}%</b> בהגרלה הסופית</>}</p>
      <ul className="rfp__ppl" aria-label="מאיפה הכרטיסים">
        {t.daily > 0 && <li>🎁 הפתעה יומית · {t.daily}</li>}
        {t.tasks > 0 && <li>✅ משימות · {t.tasks.toLocaleString('he-IL')}</li>}
        {t.manager > 0 && <li>⭐ מהמנהל · {t.manager.toLocaleString('he-IL')}</li>}
      </ul>
      {!t.countsInFinal && (t.tasks > 0 || t.manager > 0) && <p className="ft__note">כרטיסי משימות וכרטיסים מהמנהל נכנסים להגרלה הסופית רק אם החוקים שאושרו קובעים זאת. כרטיסי ההפתעה היומית תמיד נכנסים.</p>}
      {t.grants.length > 0 && <ul className="rf__hist" aria-label="כרטיסים מהמנהל">{t.grants.slice(0, 5).map((g, i) => <li key={i}>⭐ {word(g.tickets)}: {g.reason}</li>)}</ul>}
    </section>
  )
}

const newId = () => (crypto.randomUUID ? crypto.randomUUID() : '10000000-1000-4000-8000-100000000000'.replace(/[018]/g, (d) => (Number(d) ^ (crypto.getRandomValues(new Uint8Array(1))[0] & (15 >> (Number(d) / 4)))).toString(16)))

/** Dashboard: everyone's tickets by source, and a form to give tickets to one person with a reason. */
export function TicketsLiveOwner({ c, x }: { c: Campaign; x: ExtrasApi }) {
  const toast = useToast()
  const [tb, setTb] = useState<TicketTable | null>(null)
  const [err, setErr] = useState('')
  const [who, setWho] = useState('')
  const [n, setN] = useState(5)
  const [why, setWhy] = useState('')
  const [busy, setBusy] = useState(false)
  const [req, setReq] = useState(newId)
  const [q, setQ] = useState('')
  const run = c.runId
  const load = useCallback(() => { if (!run) return; x.ticketTable(c.id, run, q).then((v) => { setTb(v); setErr('') }, (e) => setErr(errorText(e))) }, [c.id, run, x, q])
  useEffect(() => { const t = setTimeout(load, q ? 300 : 0); return () => clearTimeout(t) }, [load, q])
  const give = async () => {
    if (!run || !who || busy) return
    setBusy(true)
    try {
      const r = await x.grantTickets(c.id, { runId: run, profileId: who, tickets: n, reason: why, requestId: req })
      toast(r.alreadyGranted ? 'הכרטיסים כבר נרשמו' : r.tickets === 1 ? 'נוסף כרטיס אחד' : `נוספו ${word(r.tickets)}`)
      setWhy(''); setReq(newId()); load()
    } catch (e) { toast(errorText(e), 'err') } finally { setBusy(false) }
  }
  return (
    <section aria-labelledby="ft-tix"><h2 id="ft-tix" className="ft__h">כרטיסי הגרלה</h2>
      <article className="ui-card ft rf is-on" style={{ ['--c' as string]: 'var(--sun)' }}>
        <div className="ft__top"><span className="ft__ico" aria-hidden="true"><TicketIcon /></span></div>
        <h3>מי קיבל כמה כרטיסים</h3>
        <p>כרטיס אפשר לקבל מכל משימה (קובעים כמה כרטיסים נותנת כל משימה בעריכת המשימה, והם נרשמים כשהדיווח מאושר), מההפתעה היומית, או ישירות ממכם כתגמול על כל דבר שתרצו.</p>
        {err ? <p className="ft__note" role="alert">{err}</p> : !run ? <p className="ft__note">הטבלה תופיע כשיש ריצה פעילה של הקמפיין.</p> : !tb ? <p className="ft__note">טוען…</p> : (
          <>
            <div className="rf__nums"><span><b>{count(tb.tickets, 'כרטיס אחד', 'כרטיסים')}</b></span><span><b>{count(tb.people, 'משתתף אחד', 'משתתפים')}</b></span></div>
            {!tb.countsInFinal && <p className="ft__note">כרטיסי משימות וכרטיסים מכם נספרים בהגרלה הסופית רק אחרי שאישרתם חוקי הגרלה סופית עם האפשרות הזאת. כרטיסי ההפתעה היומית תמיד נספרים.</p>}
            <label className="ui-field"><span className="ui-field__label">חיפוש לפי שם</span><input className="ui-input" type="search" maxLength={40} value={q} onChange={(e) => setQ(e.target.value)} placeholder="האותיות הראשונות של השם" /></label>
            {tb.people > tb.rows.length && <p className="ft__note">מוצגים {tb.rows.length} הראשונים מתוך {tb.people.toLocaleString('he-IL')}. אפשר לחפש לפי שם.</p>}
            {tb.rows.length > 0 ? (
              <div className="rf__scroll" role="region" tabIndex={0} aria-label="טבלת הכרטיסים"><table className="rf__tbl"><thead><tr><th>שם</th><th>הפתעה</th><th>משימות</th><th>מהמנהל</th><th>סך הכול</th></tr></thead>
                <tbody>{tb.rows.map((r) => <tr key={r.profileId}><td>{r.name}</td><td className="num">{r.daily}</td><td className="num">{r.tasks.toLocaleString('he-IL')}</td><td className="num">{r.manager.toLocaleString('he-IL')}</td><td className="num"><b>{r.total.toLocaleString('he-IL')}</b></td></tr>)}</tbody></table></div>
            ) : <p className="ft__note">עוד אין כרטיסים. הם יופיעו כשדיווחים יאושרו או כשתתנו כרטיסים.</p>}
            <fieldset className="rf__give" disabled={busy}><legend>לתת כרטיסים</legend>
              <label className="ui-field"><span className="ui-field__label">למי</span>
                <select className="ui-input ui-select" value={who} onChange={(e) => setWho(e.target.value)}><option value="">{tb.rows.length ? 'בחרו משתתף' : 'אין משתתפים להצגה'}</option>{tb.rows.map((r) => <option key={r.profileId} value={r.profileId}>{r.name}</option>)}</select></label>
              <label className="ui-field"><span className="ui-field__label">כמה כרטיסים (1 עד 100)</span>
                <input className="ui-input num" type="number" min={1} max={100} value={n} onChange={(e) => setN(Math.max(1, Math.min(100, Math.round(Number(e.target.value) || 1))))} /></label>
              <label className="ui-field"><span className="ui-field__label">על מה (יוצג למשתתף)</span>
                <input className="ui-input" maxLength={120} value={why} onChange={(e) => setWhy(e.target.value)} placeholder="למשל: עזרה בארגון האירוע" /></label>
              <Btn size="sm" onClick={give} disabled={!who || !why.trim() || busy}>מתן כרטיסים</Btn>
              <p className="ft__note">אי אפשר לבטל מתן כרטיסים, ואפשר לתת עד 1,000 כרטיסים לאדם. המתן נרשם ביומן הפעולות.</p>
            </fieldset>
          </>
        )}
        <StaffSwitch c={c} x={x} />
      </article>
    </section>
  )
}

/** R80: the owner (or a co-manager) lets guides and teachers give a few tickets to their own group. Off by default. */
function StaffSwitch({ c, x }: { c: Campaign; x: ExtrasApi }) {
  const toast = useToast()
  const [on, setOn] = useState<boolean | null>(null)
  const [busy, setBusy] = useState(false)
  useEffect(() => { Promise.resolve().then(() => x.staffTicketsOn(c.id)).then(setOn, () => setOn(null)) }, [c.id, x])
  if (on === null) return null
  const set = async (v: boolean) => {
    setBusy(true)
    try { setOn(await x.setStaffTickets(c.id, v)); toast(v ? 'מורים ומדריכים יכולים לתת כרטיסים לקבוצה שלהם' : 'מורים ומדריכים כבר לא יכולים לתת כרטיסים') }
    catch (e) { toast(errorText(e), 'err') } finally { setBusy(false) }
  }
  return (
    <div className="ft__row rf__staff"><Toggle checked={on} disabled={busy} label="מורים ומדריכים נותנים כרטיסים לקבוצה שלהם" onChange={set} />
      <span><b>מורים ומדריכים נותנים כרטיסים.</b> כל אחד רק לקבוצה שלו: 1 עד 5 כרטיסים בכל פעם, עד 5 ביום לאותו משתתף ועד 30 ביום בסך הכול. כל מתן נרשם ביומן עם השם של מי שנתן.</span></div>
  )
}

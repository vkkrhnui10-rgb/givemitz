/**
 * The city organiser's dashboard (#/city/<id>): board, units (invites by code/link, join requests, removal), city-level messages,
 * settings, consolidated CSV, publish / end. Aggregates only: nothing here can show a participant of a unit.
 */
import { useEffect, useState } from 'react'
import { ArrowRight, Check, Copy, Download, Landmark, Megaphone, MonitorPlay, Plus, RefreshCw, Send, Share2, Trash2, UserCheck, X } from 'lucide-react'
import type { CityState, NewInvite, UnitKind } from '../../api/city'
import { KINDS_FOR, KIND_LABEL, METRIC_LABEL, MODE_LABEL, NORM_LABEL, cityApi, cityLink, cityShareUrl, metricName, plainOk, toPublic } from '../../api/city'
import { AppBar } from '../../components/app/common'
import { Qr } from '../../components/app/Qr'
import { Badge, Banner, Btn, DemoBadge, Empty, Field, IconBtn, Modal, Skel, StateScreen, SubTabs, copyText, num, useToast, waHref } from '../../components/ui/kit'
import { downloadCsv, toCsv } from '../../lib/csv'
import { CityForm } from './CityForm'
import { Fairness, GoalMeter, KindIcon, UnitBoard } from './parts'
import { cityErrorText, day, score, when } from './text'
import './city.css'

type Sub = 'board' | 'units' | 'messages' | 'settings'
const MEMBER_STATUS = { requested: 'מחכה לאישור', active: 'פעיל', declined: 'נדחה', left: 'עזב', removed: 'הוסר' } as const

export function boardCsv(s: Pick<CityState, 'city' | 'board'>): string {
  const c = s.city
  return toCsv(['מקום', 'יחידה', 'סוג', 'משתתפים', 'רשומים', 'דיווחים מאושרים', 'נקודות', c.impactUnit ? `השפעה (${c.impactUnit})` : 'השפעה', `ציון (${NORM_LABEL[c.normalization]})`],
    s.board.units.map((u) => [u.rank ?? '', u.name, KIND_LABEL[u.kind], u.participants, u.population ?? '', u.approved, u.points, u.impact, u.score ?? '']))
}

export function CityManagePage({ id }: { id: string }) {
  const city = cityApi()
  const toast = useToast()
  const [st, setSt] = useState<{ data?: CityState; error?: unknown; loading: boolean }>({ loading: true })
  const [sub, setSub] = useState<Sub>('board')
  const [busy, setBusy] = useState<string | null>(null)
  const load = () => { if (!city) return; setSt((x) => ({ ...x, loading: true })); city.get(id).then((data) => setSt({ data, loading: false }), (error) => setSt({ error, loading: false })) }
  useEffect(load, [id])
  useEffect(() => { if (st.data) document.title = `${st.data.city.name} · מבצע עירוני` }, [st.data])
  if (!city) return <StateScreen icon={<Landmark />} color="sky" title="מבצע עירוני עוד לא מחובר בשרת הזה" actions={<Btn variant="ghost" href={cityLink.hub}>חזרה</Btn>}>כשהעדכון יופעל, הניהול יופיע כאן.</StateScreen>
  if (st.loading && !st.data) return <div className="cty"><main className="container cty__main" aria-busy="true" aria-label="טוען"><Skel h={40} w="50%" /><Skel h={160} /><Skel h={260} /></main></div>
  if (st.error || !st.data) return <StateScreen icon={<RefreshCw />} title="לא הצלחנו לטעון את המבצע" actions={<><Btn variant="dark" onClick={load}>לנסות שוב</Btn><Btn variant="ghost" href={cityLink.hub}>לכל המבצעים</Btn></>}>{cityErrorText(st.error)}</StateScreen>
  const s = st.data, c = s.city
  const act = async (k: string, f: () => Promise<unknown>, ok: string) => { setBusy(k); try { await f(); toast(ok); load() } catch (e) { toast(cityErrorText(e), 'err') } finally { setBusy(null) } }
  const requests = s.members.filter((m) => m.status === 'requested').length
  const published = c.status !== 'DRAFT'
  const share = cityShareUrl(c.slug)
  return (
    <div className="cty">
      <AppBar><Btn size="sm" variant="ghost" href={cityLink.hub}><ArrowRight aria-hidden="true" /> כל המבצעים</Btn></AppBar>
      <main className="container cty__main" id="main">
        <header className="cty__head">
          <div>
            <p className="cty__kick"><Landmark size={16} aria-hidden="true" /> {c.cityName} · {MODE_LABEL[c.mode]} {s.demo && <DemoBadge />}</p>
            <h1>{c.name}</h1>
            <p className="cty__sub">{when(c.startsAt)} עד {when(c.endsAt)} · <Badge tone={c.status === 'LIVE' ? 'spark' : c.status === 'ENDED' ? 'ink' : 'neutral'} live={c.status === 'LIVE' && c.phase === 'RUNNING'}>{c.status === 'DRAFT' ? 'טיוטה, לא פורסם' : c.status === 'LIVE' ? (c.phase === 'UPCOMING' ? 'פורסם, עוד לא התחיל' : c.phase === 'RUNNING' ? 'פעיל' : 'הזמן נגמר') : 'הסתיים'}</Badge></p>
          </div>
          <div className="cty__acts">
            {c.status === 'DRAFT' && <Btn busy={busy === 'pub'} onClick={() => act('pub', () => city.publish(c.id), 'המבצע פורסם. הלוח הציבורי מתעדכן בדקות הקרובות.')}><Send aria-hidden="true" /> פרסום הלוח העירוני</Btn>}
            {published && <Btn variant="ghost" href={cityLink.view(c.slug)}><Share2 aria-hidden="true" /> הלוח הציבורי</Btn>}
            {published && <Btn variant="ghost" href={cityLink.screen(c.slug)}><MonitorPlay aria-hidden="true" /> מסך גדול</Btn>}
            <Btn variant="ghost" busy={busy === 'csv'} onClick={() => act('csv', async () => { const x = await city.exportBoard(c.id); downloadCsv(`${c.name} - דוח עירוני`, boardCsv(x)) }, 'הדוח ירד')}><Download aria-hidden="true" /> דוח מאוחד</Btn>
          </div>
        </header>
        {s.demo && <Banner tone="demo">הדגמה: המבצע שמור בדפדפן הזה בלבד. היחידות הן קמפייני הדגמה שלכם, והמספרים שלהם מההדגמה.</Banner>}
        {published && <div className="cty__share"><span>קישור ללוח: </span><a href={cityLink.view(c.slug)} dir="ltr">{share.replace(/^https?:\/\//, '')}</a><IconBtn label="העתקת הקישור ללוח" onClick={async () => { await copyText(share); toast('הקישור הועתק') }}><Copy /></IconBtn></div>}

        <SubTabs label="ניהול המבצע העירוני" value={sub} onChange={setSub} items={[{ id: 'board', label: 'הלוח' }, { id: 'units', label: requests ? `יחידות (${requests} מחכות)` : 'יחידות' }, { id: 'messages', label: 'הודעות לעיר' }, { id: 'settings', label: 'הגדרות' }]} />

        {sub === 'board' && (
          <div className="ui-stack">
            <div className="cty__stats">
              <div className="ui-stat"><span className="ui-stat__v num">{num(s.board.totals.units)}</span><span className="ui-stat__l">יחידות פעילות</span></div>
              <div className="ui-stat"><span className="ui-stat__v num">{num(s.board.totals.participants)}</span><span className="ui-stat__l">משתתפים בכל העיר</span></div>
              <div className="ui-stat"><span className="ui-stat__v num">{num(Math.round(s.board.totals.value))}</span><span className="ui-stat__l">{metricName(c)}</span></div>
            </div>
            {s.board.goal && <section className="ui-card"><GoalMeter value={s.board.goal.value} amount={s.board.goal.amount} label={metricName(c)} milestones={s.board.goal.milestones} /></section>}
            <section className="ui-card ui-stack" aria-labelledby="cty-b-h">
              <h2 id="cty-b-h" className="ui-card__title">{c.mode === 'city_goal' ? 'מה כל יחידה תרמה' : 'הדירוג העירוני'}</h2>
              <Fairness c={c} />
              <UnitBoard c={c} units={toPublic(s.board, c.normalization)} />
              {s.board.units.some((u) => u.pending) && <p className="ui-muted cty__small">חלק מהיחידות נספרות מחדש ברגעים אלה (אחרי הצטרפות או שינוי הגדרות). המספרים יתעדכנו בטעינה הבאה.</p>}
              <p className="ui-muted cty__small">רק מספרים מסוכמים. שמות משתתפים, כיתות ודיווחים נשארים אצל כל יחידה. עודכן {when(s.generatedAt)}{published ? `, הלוח הציבורי מתעדכן כל דקה וחצי לכל היותר` : ''}.</p>
            </section>
          </div>
        )}
        {sub === 'units' && <UnitsTab s={s} reload={load} />}
        {sub === 'messages' && <MessagesTab s={s} reload={load} />}
        {sub === 'settings' && (
          <div className="ui-stack">
            {c.status === 'ENDED' ? <Banner tone="info">המבצע הסתיים. ההגדרות נעולות, והלוח הציבורי נשאר זמין לשבוע.</Banner> : (
              <section className="ui-card">
                <h2 className="ui-card__title">הגדרות</h2>
                <CityForm key={c.version} initial={c} submitLabel="שמירה" busy={busy === 'save'} lockMode={s.members.some((m) => m.status === 'active' || m.status === 'requested')}
                  onSubmit={(spec) => act('save', () => city.update(c.id, c.version, spec), 'נשמר. היחידות נספרות מחדש לפי ההגדרות החדשות.')} />
              </section>
            )}
            {c.status !== 'ENDED' && (
              <section className="ui-card">
                <h2 className="ui-card__title">סיום המבצע</h2>
                <p className="ui-muted">הספירה נעצרת עכשיו, קודים פתוחים מבוטלים ובקשות שמחכות נדחות. הלוח נשאר עם התוצאות.</p>
                <Btn variant="danger" busy={busy === 'end'} onClick={() => { if (confirm('לסיים את המבצע העירוני עכשיו? אי אפשר לחזור מזה.')) void act('end', () => city.end(c.id), 'המבצע הסתיים') }}>סיום המבצע עכשיו</Btn>
              </section>
            )}
            <section className="ui-card"><h2 className="ui-card__title">מה נמדד</h2><p className="ui-muted">{METRIC_LABEL[c.metric]}{c.impactUnit ? ` (${c.impactUnit})` : ''} · {NORM_LABEL[c.normalization]}</p><Fairness c={c} /></section>
          </div>
        )}
      </main>
    </div>
  )
}

function UnitsTab({ s, reload }: { s: CityState; reload: () => void }) {
  const city = cityApi()!
  const toast = useToast()
  const c = s.city
  const kinds = KINDS_FOR[c.mode]
  const [label, setLabel] = useState('')
  const [kind, setKind] = useState<UnitKind>(kinds[0])
  const [shared, setShared] = useState(false)
  const [uses, setUses] = useState(20)
  const [made, setMade] = useState<NewInvite | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const okLabel = plainOk(label, 1, 60)
  const make = async () => {
    setBusy('inv')
    try { setMade(await city.invite(c.id, { label: label.trim(), kind, maxUses: shared ? uses : 1, days: shared ? 30 : 14 })); setLabel(''); reload() }
    catch (e) { toast(cityErrorText(e), 'err') } finally { setBusy(null) }
  }
  const decide = async (key: string, d: 'approve' | 'decline' | 'remove', name: string) => {
    if (d === 'remove' && !confirm(`להוציא את "${name}" מהמבצע? הספירה שלה תיעצר והסיכומים שלה יימחקו מהלוח.`)) return
    setBusy(key + d)
    try { await city.decide(c.id, key, d); toast(d === 'approve' ? 'היחידה אושרה ונכנסה ללוח' : d === 'decline' ? 'הבקשה נדחתה' : 'היחידה הוצאה מהמבצע'); reload() }
    catch (e) { toast(cityErrorText(e), 'err') } finally { setBusy(null) }
  }
  const req = s.members.filter((m) => m.status === 'requested'), active = s.members.filter((m) => m.status === 'active'), past = s.members.filter((m) => !['requested', 'active'].includes(m.status))
  return (
    <div className="ui-stack">
      {c.status !== 'ENDED' && (
        <section className="ui-card ui-stack" aria-labelledby="cty-inv-h">
          <h2 id="cty-inv-h" className="ui-card__title"><Plus size={18} aria-hidden="true" /> הזמנת יחידה</h2>
          <p className="ui-muted">שולחים לכל בית ספר או סניף קוד או קישור. הבעלים של הקמפיין שם נכנס, בוחר את הקמפיין שלו ומאשר בעצמו מה משותף. בלי האישור שלו שום דבר לא נספר.</p>
          <div className="cty__two">
            <Field label="למי ההזמנה (רק אתם רואים)">{(id) => <input id={id} className="ui-input" value={label} maxLength={60} onChange={(e) => setLabel(e.target.value)} placeholder="למשל: בית ספר אורות" />}</Field>
            {kinds.length > 1 && <Field label="סוג היחידה">{(id) => <select id={id} className="ui-select" value={kind} onChange={(e) => setKind(e.target.value as UnitKind)}>{kinds.map((k) => <option key={k} value={k}>{KIND_LABEL[k]}</option>)}</select>}</Field>}
          </div>
          <fieldset className="cty__choice">
            <legend>איך מזמינים</legend>
            <label className={`cty__opt${!shared ? ' is-on' : ''}`}><input type="radio" name="cty-share" checked={!shared} onChange={() => setShared(false)} /><span><b>קוד אישי ליחידה אחת</b><small>היחידה נכנסת ללוח מיד כשהבעלים מאשרים. תקף לשבועיים.</small></span></label>
            <label className={`cty__opt${shared ? ' is-on' : ''}`}><input type="radio" name="cty-share" checked={shared} onChange={() => setShared(true)} /><span><b>קוד אחד לכמה יחידות</b><small>למשל לקבוצת וואטסאפ של מנהלי בתי הספר. כל הצטרפות מחכה לאישור שלכם. תקף לחודש.</small></span></label>
            {shared && <Field label="כמה יחידות לכל היותר">{(id) => <input id={id} className="ui-input cty__num" type="number" min={2} max={200} value={uses} onChange={(e) => setUses(Math.max(2, Math.min(200, Math.round(Number(e.target.value) || 2))))} />}</Field>}
          </fieldset>
          <Btn disabled={!okLabel} busy={busy === 'inv'} onClick={make}>יצירת קוד הצטרפות</Btn>
        </section>
      )}

      <section className="ui-card ui-stack" aria-labelledby="cty-req-h">
        <h2 id="cty-req-h" className="ui-card__title"><UserCheck size={18} aria-hidden="true" /> יחידות ({num(active.length)} פעילות{req.length ? `, ${num(req.length)} מחכות` : ''})</h2>
        {!active.length && !req.length && <p className="ui-muted">עוד אף יחידה לא הצטרפה. צרו קוד ושלחו אותו.</p>}
        {req.length > 0 && <ul className="cty__members" aria-label="מחכות לאישור">{req.map((m) => (
          <li key={m.key} className="is-req"><KindIcon kind={m.kind} /><span><b>{m.name}</b><small>{KIND_LABEL[m.kind]}{m.population ? ` · ${num(m.population)} רשומים` : ''} · ביקשו {when(m.consentedAt)}{m.invite ? ` · קוד: ${m.invite}` : ''}</small></span>
            <span className="cty__macts"><Btn size="sm" busy={busy === m.key + 'approve'} onClick={() => decide(m.key, 'approve', m.name)}><Check aria-hidden="true" /> אישור</Btn><Btn size="sm" variant="ghost" busy={busy === m.key + 'decline'} onClick={() => decide(m.key, 'decline', m.name)}><X aria-hidden="true" /> דחייה</Btn></span></li>
        ))}</ul>}
        {active.length > 0 && <ul className="cty__members" aria-label="יחידות פעילות">{active.map((m) => {
          const b = s.board.units.find((u) => u.key === m.key)
          return (
            <li key={m.key}><KindIcon kind={m.kind} /><span><b>{m.name}</b><small>{KIND_LABEL[m.kind]} · <span className="num">{num(b?.participants ?? 0)}</span> משתתפים · <span className="num">{num(b?.approved ?? 0)}</span> דיווחים מאושרים{m.population ? ` · ${num(m.population)} רשומים` : ''} · הצטרפו {day(m.activatedAt)}</small></span>
              <span className="cty__macts"><span className="cty__score num" title="ציון">{score(b?.score ?? null)}</span><IconBtn label={`הוצאת ${m.name} מהמבצע`} onClick={() => decide(m.key, 'remove', m.name)}><Trash2 /></IconBtn></span></li>
          )
        })}</ul>}
        {past.length > 0 && <details className="cty__past"><summary>היסטוריה ({num(past.length)})</summary><ul className="cty__members">{past.map((m) => <li key={m.key}><KindIcon kind={m.kind} /><span><b>{m.name}</b><small>{MEMBER_STATUS[m.status]} {when(m.endedAt)}</small></span></li>)}</ul></details>}
      </section>

      <section className="ui-card ui-stack" aria-labelledby="cty-codes-h">
        <h2 id="cty-codes-h" className="ui-card__title">קודים שנוצרו</h2>
        {!s.invites.length ? <p className="ui-muted">עוד לא נוצרו קודים.</p> : (
          <ul className="cty__members">{s.invites.map((i) => (
            <li key={i.id}><span><b>{i.label}</b><small>{KIND_LABEL[i.kind]} · נוצלו <span className="num">{i.uses}</span> מתוך <span className="num">{i.maxUses}</span> · {i.revoked ? 'בוטל' : i.open ? `בתוקף עד ${day(i.expiresAt)}` : 'לא בתוקף'}</small></span>
              {i.open && <span className="cty__macts"><Btn size="sm" variant="ghost" busy={busy === 'rv' + i.id} onClick={async () => { setBusy('rv' + i.id); try { await city.revokeInvite(c.id, i.id); toast('הקוד בוטל'); reload() } catch (e) { toast(cityErrorText(e), 'err') } finally { setBusy(null) } }}>ביטול הקוד</Btn></span>}</li>
          ))}</ul>
        )}
        <p className="ui-muted cty__small">הקוד עצמו מוצג פעם אחת בלבד, כשיוצרים אותו. אצלנו נשמר רק קוד מוצפן חד־כיווני, ולכן קוד שאבד מבטלים ויוצרים חדש.</p>
      </section>

      <Modal open={!!made} onClose={() => setMade(null)} title="קוד ההצטרפות מוכן" sub="שמרו או שלחו אותו עכשיו: הוא מוצג פעם אחת בלבד." foot={<Btn onClick={() => setMade(null)}>סיימתי</Btn>}>
        {made && (
          <div className="ui-stack cty__made">
            <p className="cty__codebig" dir="ltr">{made.code}</p>
            <div className="cty__row">
              <Btn variant="ghost" onClick={async () => { await copyText(made.link); toast('הקישור הועתק') }}><Copy aria-hidden="true" /> העתקת קישור</Btn>
              <Btn variant="wa" href={waHref(`הוזמנתם להצטרף למבצע העירוני "${c.name}". הבעלים של הקמפיין שלכם נכנסים לקישור, בוחרים את הקמפיין ומאשרים: ${made.link}`)}>שליחה בוואטסאפ</Btn>
            </div>
            <Qr value={made.link} label={`קוד QR להצטרפות ${made.invite.label} למבצע העירוני`} fileName="givemitz-city-invite" />
            <p className="ui-muted cty__small">{made.invite.maxUses > 1 ? `עד ${made.invite.maxUses} יחידות, כל אחת מחכה לאישור שלכם.` : 'ליחידה אחת. היחידה נכנסת ללוח כשהבעלים מאשרים.'}</p>
          </div>
        )}
      </Modal>
    </div>
  )
}

function MessagesTab({ s, reload }: { s: CityState; reload: () => void }) {
  const city = cityApi()!
  const toast = useToast()
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const ok = plainOk(text, 2, 200)
  return (
    <section className="ui-card ui-stack" aria-labelledby="cty-msg-h">
      <h2 id="cty-msg-h" className="ui-card__title"><Megaphone size={18} aria-hidden="true" /> הודעות לכל העיר</h2>
      <p className="ui-muted">מוצגות בלוח הציבורי ובמסך הגדול (עד 5 בכל רגע). לא נשלחות לאף אחד: אין כאן וואטסאפ, מייל או SMS.</p>
      {s.city.status !== 'ENDED' && (
        <form className="cty__row" onSubmit={async (e) => { e.preventDefault(); if (!ok) return; setBusy(true); try { await city.addMessage(s.city.id, text); setText(''); toast('ההודעה נוספה'); reload() } catch (x) { toast(cityErrorText(x), 'err') } finally { setBusy(false) } }}>
          <Field label="הודעה חדשה" hint={`${text.trim().length}/200`}>{(id, d) => <input id={id} aria-describedby={d} className="ui-input" value={text} maxLength={200} onChange={(e) => setText(e.target.value)} placeholder="למשל: ביום חמישי בשש הדלקת נרות עירונית בכיכר" />}</Field>
          <Btn type="submit" disabled={!ok || s.messages.length >= 5} busy={busy}>הוספה</Btn>
        </form>
      )}
      {!s.messages.length ? <Empty icon={<Megaphone />} title="אין הודעות">הודעה קצרה לכל העיר, למשל על אירוע סיום.</Empty> : (
        <ul className="cty__members">{s.messages.map((m) => (
          <li key={m.id}><span><b>{m.text}</b><small>{when(m.createdAt)}</small></span><span className="cty__macts"><IconBtn label="מחיקת ההודעה" onClick={async () => { try { await city.removeMessage(s.city.id, m.id); reload() } catch (x) { toast(cityErrorText(x), 'err') } }}><Trash2 /></IconBtn></span></li>
        ))}</ul>
      )}
    </section>
  )
}

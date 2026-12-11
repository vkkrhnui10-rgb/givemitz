/**
 * A unit owner joins a city campaign (#/city-join/<code>): code → what the city is and what will be shared → choose one of MY
 * campaigns → name shown to the city, registered population (when the board needs it) → explicit consent → done.
 * The code stays in this browser (hash part of the link); only its one-way hash goes to the server.
 */
import { useEffect, useState } from 'react'
import { ArrowRight, CheckCircle2, EyeOff, KeyRound, Landmark, ShieldCheck } from 'lucide-react'
import { api } from '../../api'
import { KIND_LABEL, MODE_LABEL, cityApi, cityLink, fairnessLine, normalizeInviteCode, plainOk, validInviteCode, type JoinPreview } from '../../api/city'
import { AppBar } from '../../components/app/common'
import { Banner, Btn, DemoBadge, Field, Skel, StateScreen, useToast } from '../../components/ui/kit'
import { link } from '../../lib/router'
import { useAsync } from '../../lib/useAsync'
import { CONSENT, cityErrorText, day } from './text'
import './city.css'

export function CityJoinPage({ code: initial }: { code?: string }) {
  const city = cityApi()
  const toast = useToast()
  const acc = useAsync(() => api.auth.current(), [])
  const [code, setCode] = useState(initial ? normalizeInviteCode(initial) : '')
  const [entered, setEntered] = useState(initial && validInviteCode(initial) ? normalizeInviteCode(initial) : '')
  const [pv, setPv] = useState<{ data?: JoinPreview; error?: unknown; loading: boolean }>({ loading: false })
  const [campaignId, setCampaignId] = useState('')
  const [name, setName] = useState('')
  const [pop, setPop] = useState('')
  const [agree, setAgree] = useState(false)
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState<{ status: 'requested' | 'active'; campaignId: string } | null>(null)
  useEffect(() => { document.title = 'הצטרפות למבצע עירוני · GiveMitz' }, [])
  useEffect(() => {
    if (!city || !entered || !acc.data) return
    setPv({ loading: true })
    city.preview(entered).then((data) => { setPv({ data, loading: false }); const first = data.campaigns.find((x) => !x.inCity); if (first) { setCampaignId(first.id); setName(first.name.slice(0, 60)) } }, (error) => setPv({ error, loading: false }))
  }, [entered, !!acc.data])

  if (!city) return <StateScreen icon={<Landmark />} color="sky" title="מבצע עירוני עוד לא מחובר בשרת הזה" actions={<Btn variant="ghost" href="#/campaigns">לקמפיינים שלי</Btn>}>כשהעדכון יופעל, אפשר יהיה להצטרף כאן עם הקוד.</StateScreen>
  if (!acc.loading && !acc.data) return <StateScreen icon={<KeyRound />} color="sky" title="צריך להתחבר" actions={<Btn variant="dark" href="#/login">התחברות</Btn>}>רק הבעלים של קמפיין יכולים לצרף אותו למבצע עירוני. התחברו עם החשבון של הקמפיין, ואז פתחו שוב את הקישור.</StateScreen>

  const p = pv.data
  const needPop = p?.city.normalization === 'per_capita'
  const popN = pop === '' ? null : Math.round(Number(pop))
  const popOk = popN === null ? !needPop : Number.isFinite(popN) && popN >= 1 && popN <= 200000
  const nameOk = plainOk(name, 2, 60)
  const can = !!p && !!campaignId && nameOk && popOk && agree
  const join = async () => {
    if (!can) return
    setBusy(true)
    try { const r = await city.join(entered, { campaignId, displayName: name.trim(), population: popN }); setDone({ status: r.status, campaignId }) }
    catch (e) { toast(cityErrorText(e), 'err') } finally { setBusy(false) }
  }

  return (
    <div className="cty">
      <AppBar><Btn size="sm" variant="ghost" href="#/campaigns"><ArrowRight aria-hidden="true" /> הקמפיינים שלי</Btn></AppBar>
      <main className="container cty__main cty__main--narrow" id="main">
        <h1><Landmark aria-hidden="true" /> הצטרפות למבצע עירוני {city.mode === 'demo' && <DemoBadge />}</h1>
        {done ? (
          <section className="ui-card ui-stack cty__done" aria-live="polite">
            <CheckCircle2 size={40} aria-hidden="true" />
            <h2>{done.status === 'active' ? 'הצטרפתם! הקמפיין שלכם נספר במבצע העירוני.' : 'הבקשה נשלחה. מארגני העיר יאשרו אותה בקרוב.'}</h2>
            <p className="ui-muted">אפשר לראות את המצב, ולעזוב בכל רגע, בדשבורד של הקמפיין: נתונים › מבצע עירוני.</p>
            <Btn href={link.dashboard(done.campaignId, 'insights/city')}>לדשבורד של הקמפיין</Btn>
          </section>
        ) : !entered ? (
          <form className="ui-card ui-stack" onSubmit={(e) => { e.preventDefault(); if (validInviteCode(code)) setEntered(normalizeInviteCode(code)) }}>
            <p>הקלידו את הקוד שקיבלתם ממארגני המבצע העירוני.</p>
            <Field label="קוד הצטרפות">{(id) => <input id={id} className="ui-input ui-input--ltr cty__code" value={code} onChange={(e) => setCode(e.target.value)} autoComplete="off" spellCheck={false} placeholder="XXXXX-XXXXX-XXXXX-XXXXX" />}</Field>
            <Btn type="submit" disabled={!validInviteCode(code)}>המשך</Btn>
          </form>
        ) : pv.loading || (!p && !pv.error) ? (
          <div className="ui-stack" aria-busy="true" aria-label="טוען"><Skel h={120} /><Skel h={200} /></div>
        ) : pv.error || !p ? (
          <section className="ui-card ui-stack"><Banner tone="warn">{cityErrorText(pv.error)}</Banner><Btn variant="ghost" onClick={() => { setEntered(''); setPv({ loading: false }) }}>להקליד קוד אחר</Btn></section>
        ) : (
          <div className="ui-stack">
            <section className="ui-card ui-stack" aria-labelledby="cty-j-city">
              <p className="cty__kick">{p.city.cityName} · {MODE_LABEL[p.city.mode]}</p>
              <h2 id="cty-j-city">{p.city.name}</h2>
              {p.city.description && <p>{p.city.description}</p>}
              <p className="ui-muted">{day(p.city.startsAt)} עד {day(p.city.endsAt)} · מוזמנים בתור: {KIND_LABEL[p.invite.kind]}{p.invite.needsApproval ? ' · ההצטרפות תחכה לאישור מארגני העיר' : ''}</p>
              <p className="ui-muted">{fairnessLine(p.city)}</p>
            </section>

            <section className="ui-card ui-stack" aria-labelledby="cty-j-pick">
              <h2 id="cty-j-pick" className="ui-card__title">איזה קמפיין מצטרף?</h2>
              {!p.campaigns.length ? <p className="ui-muted">אין לכם קמפיין בחשבון הזה. פותחים קמפיין, ואז חוזרים לקישור.</p> : (
                <fieldset className="cty__choice"><legend className="cty__sr">בחירת קמפיין</legend>
                  {p.campaigns.map((x) => (
                    <label key={x.id} className={`cty__opt${campaignId === x.id ? ' is-on' : ''}${x.inCity ? ' is-off' : ''}`}>
                      <input type="radio" name="cty-camp" disabled={x.inCity} checked={campaignId === x.id} onChange={() => { setCampaignId(x.id); setName(x.name.slice(0, 60)) }} />
                      <span><b>{x.name}</b><small>{x.inCity ? 'כבר משתתף במבצע עירוני' : ''}</small></span>
                    </label>
                  ))}
                </fieldset>
              )}
              <Field label="השם שיופיע בלוח העירוני" hint="למשל שם בית הספר או הסניף. בלי שמות של אנשים." error={name && !nameOk ? '2 עד 60 תווים, בלי סימנים מיוחדים, מספרי טלפון או מייל.' : undefined}>
                {(id, d) => <input id={id} aria-describedby={d} className="ui-input" value={name} maxLength={60} onChange={(e) => setName(e.target.value)} />}
              </Field>
              <Field label={needPop ? 'כמה תלמידים או חניכים רשומים ביחידה' : 'כמה תלמידים או חניכים רשומים (לא חובה)'} hint={needPop ? 'הדירוג במבצע הזה לפי המספר הזה, והוא מוצג בלוח.' : 'עוזר לעיר להבין את הגודל. לא מוצג בלוח.'} error={pop && !popOk ? 'מספר בין 1 ל־200,000' : undefined}>
                {(id, d) => <input id={id} aria-describedby={d} className="ui-input cty__num" type="number" inputMode="numeric" min={1} max={200000} value={pop} onChange={(e) => setPop(e.target.value)} />}
              </Field>
            </section>

            <section className="ui-card ui-stack cty__consent" aria-labelledby="cty-j-consent">
              <h2 id="cty-j-consent" className="ui-card__title"><ShieldCheck size={18} aria-hidden="true" /> {CONSENT.title}</h2>
              <div className="cty__cols">
                <div><h3>מה העיר תראה</h3><ul>{CONSENT.shared.map((x) => <li key={x}>{x}</li>)}</ul></div>
                <div><h3><EyeOff size={16} aria-hidden="true" /> מה העיר לא תראה אף פעם</h3><ul>{CONSENT.notShared.map((x) => <li key={x}>{x}</li>)}</ul></div>
              </div>
              <p>{CONSENT.control}</p>
              <label className="cty__agree"><input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} /><span>{CONSENT.checkbox}</span></label>
              <Btn size="lg" disabled={!can} busy={busy} onClick={join}>{p.invite.needsApproval ? 'שליחת בקשת הצטרפות' : 'הצטרפות למבצע העירוני'}</Btn>
              <p className="ui-muted cty__small">גרסת הסכמה: {CONSENT.version}. נשמרת ביומן יחד עם מי אישר ומתי.</p>
            </section>
            <p><a href={cityLink.join()} onClick={(e) => { e.preventDefault(); setEntered(''); setPv({ loading: false }); setCode('') }}>זה לא הקוד הנכון?</a></p>
          </div>
        )}
      </main>
    </div>
  )
}

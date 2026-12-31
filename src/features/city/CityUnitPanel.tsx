/**
 * The unit side, in a campaign's dashboard (נתונים › מבצע עירוני; ws-city): is this campaign part of a city campaign, what
 * the city sees, leave at any time (owner), or join with a code. Organising a city campaign lives at #/city.
 */
import { useState } from 'react'
import { DoorOpen, Eye, KeyRound, Landmark, RefreshCw } from 'lucide-react'
import { KIND_LABEL, MODE_LABEL, cityForCampaign, cityLink, normalizeInviteCode, validInviteCode } from '../../api/city'
import { Badge, Banner, Btn, Empty, Field, Skel, useToast } from '../../components/ui/kit'
import { useDash } from '../../pages/dashboard/ctx'
import { go } from '../../lib/router'
import { useAsync } from '../../lib/useAsync'
import { CONSENT, cityErrorText, day } from './text'
import './city.css'

export function CityUnitPanel() {
  const { c } = useDash()
  const city = cityForCampaign(c)
  const toast = useToast()
  const st = useAsync(() => (city ? city.status(c.id) : Promise.resolve(null)), [c.id, !!city])
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)
  if (!city) return <Empty icon={<Landmark />} title="מבצע עירוני עוד לא זמין">כשהעדכון יופעל, הקמפיין יוכל להצטרף למבצע של העיר, באישור שלכם.</Empty>
  if (st.loading && st.data === undefined) return <div className="ui-stack" aria-busy="true" aria-label="טוען"><Skel h={120} /></div>
  if (st.error) return <Empty alert icon={<RefreshCw />} title="לא הצלחנו לטעון" action={<Btn variant="dark" onClick={st.reload}>לנסות שוב</Btn>}>{cityErrorText(st.error)}</Empty>
  const m = st.data
  const leave = async () => {
    if (!confirm('לעזוב את המבצע העירוני? מהרגע הזה הקמפיין לא נספר יותר, והסיכומים שלו יימחקו מהלוח העירוני.')) return
    setBusy(true)
    try { await city.leave(c.id); toast('עזבתם את המבצע העירוני'); st.reload() } catch (e) { toast(cityErrorText(e), 'err') } finally { setBusy(false) }
  }
  return (
    <div className="ui-stack">
      {m ? (
        <section className="ui-card ui-stack" aria-labelledby="cty-u-h">
          <div className="ui-card__head">
            <div><h3 id="cty-u-h" className="ui-card__title"><Landmark size={18} aria-hidden="true" /> {m.city.name}</h3><p className="ui-card__sub">{m.city.cityName} · {MODE_LABEL[m.city.mode]}</p></div>
            <Badge tone={m.status === 'active' ? 'spark' : 'sun'}>{m.status === 'active' ? 'משתתפים' : 'מחכה לאישור העיר'}</Badge>
          </div>
          <p>הקמפיין מופיע בלוח העירוני בשם <b>{m.displayName}</b> ({KIND_LABEL[m.kind]}){m.population ? `, עם ${m.population} רשומים` : ''}. אישרתם ב־{day(m.consentedAt)}.</p>
          <div className="cty__cols">
            <div><h4><Eye size={16} aria-hidden="true" /> מה העיר רואה</h4><ul>{CONSENT.shared.map((x) => <li key={x}>{x}</li>)}</ul></div>
            <div><h4>מה העיר לא רואה</h4><ul>{CONSENT.notShared.map((x) => <li key={x}>{x}</li>)}</ul></div>
          </div>
          <div className="cty__row">
            {m.city.slug && <Btn variant="ghost" href={cityLink.view(m.city.slug)}>ללוח העירוני</Btn>}
            <Btn variant="danger" busy={busy} onClick={leave}><DoorOpen aria-hidden="true" /> עזיבת המבצע העירוני</Btn>
          </div>
          <p className="ui-muted cty__small">רק הבעלים של הקמפיין יכולים לעזוב. העזיבה נרשמת ביומן.</p>
        </section>
      ) : (
        <section className="ui-card ui-stack" aria-labelledby="cty-u-join">
          <h3 id="cty-u-join" className="ui-card__title"><KeyRound size={18} aria-hidden="true" /> הצטרפות למבצע עירוני</h3>
          <p className="ui-muted">העירייה או הרשת שלחה לכם קוד? הקמפיין שלכם נשאר שלכם: העיר רואה רק מספרים מסוכמים, ואפשר לעזוב בכל רגע.</p>
          <form className="cty__row" onSubmit={(e) => { e.preventDefault(); if (validInviteCode(code)) go(cityLink.join(normalizeInviteCode(code))) }}>
            <Field label="קוד הצטרפות">{(id) => <input id={id} className="ui-input ui-input--ltr cty__code" value={code} onChange={(e) => setCode(e.target.value)} autoComplete="off" spellCheck={false} placeholder="XXXXX-XXXXX-XXXXX-XXXXX" />}</Field>
            <Btn type="submit" variant="dark" disabled={!validInviteCode(code)}>המשך</Btn>
          </form>
        </section>
      )}
      <Banner tone="info" action={<Btn size="sm" variant="ghost" href="#/for/municipalities">איך זה עובד</Btn>}>מארגנים מבצע לכל העיר? פותחים קמפיין אחד, וכל בית ספר או סניף הוא קבוצה בתוכו.</Banner>
    </div>
  )
}

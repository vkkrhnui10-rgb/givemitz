/** City campaigns (ws-city): the settings form (create and edit). Every choice is explained in plain words. */
import { useState } from 'react'
import type { CityMetric, CityMode, CityNorm, CitySpec } from '../../api/city'
import { METRIC_LABEL, MODE_LABEL, NORM_LABEL, plainOk } from '../../api/city'
import { Btn, Field } from '../../components/ui/kit'
import { METRIC_HINT, MODE_HINT, NORM_HINT } from './text'

const MODES: CityMode[] = ['schools', 'movements', 'open', 'city_goal']
const METRICS: CityMetric[] = ['approved', 'points', 'impact']
const NORMS: CityNorm[] = ['per_participant', 'per_capita', 'none']
const localInput = (iso: string) => { const d = new Date(iso); return Number.isFinite(d.getTime()) ? new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16) : '' }
const fromLocal = (v: string) => (v ? new Date(v).toISOString() : '')

export function defaultSpec(over: Partial<CitySpec> = {}): CitySpec {
  const start = new Date(); start.setMinutes(0, 0, 0); start.setHours(start.getHours() + 1)
  return { name: '', cityName: '', mode: 'schools', metric: 'approved', impactUnit: null, normalization: 'per_participant', minParticipants: 5, goalAmount: null, description: '', startsAt: start.toISOString(), endsAt: new Date(start.getTime() + 7 * 864e5).toISOString(), ...over }
}
export function specErrors(s: CitySpec): Partial<Record<keyof CitySpec, string>> {
  const e: Partial<Record<keyof CitySpec, string>> = {}
  if (!plainOk(s.name, 3, 80)) e.name = 'שם בין 3 ל־80 תווים, בלי סימנים מיוחדים, מספרי טלפון או מייל.'
  if (!plainOk(s.cityName, 2, 40)) e.cityName = 'שם העיר או המועצה (2 עד 40 תווים).'
  if (s.description && !plainOk(s.description, 2, 400)) e.description = 'עד 400 תווים, בלי סימנים מיוחדים, מספרי טלפון או מייל.'
  if (s.metric === 'impact' && !(s.impactUnit && plainOk(s.impactUnit, 1, 40))) e.impactUnit = 'כתבו את היחידה בדיוק כמו במשימות של היחידות, למשל "פרקי תהילים".'
  if (s.mode === 'city_goal' && !(s.goalAmount && s.goalAmount > 0)) e.goalAmount = 'ביעד עירוני משותף צריך יעד.'
  if (s.goalAmount !== null && !(s.goalAmount > 0 && s.goalAmount <= 1e12)) e.goalAmount = 'יעד חיובי.'
  if (!(s.minParticipants >= 1 && s.minParticipants <= 500)) e.minParticipants = 'בין 1 ל־500.'
  const a = Date.parse(s.startsAt), b = Date.parse(s.endsAt)
  if (!Number.isFinite(a) || !Number.isFinite(b) || b <= a) e.endsAt = 'הסיום צריך להיות אחרי ההתחלה.'
  else if (b - a > 366 * 864e5) e.endsAt = 'מבצע עירוני יכול להימשך עד שנה.'
  return e
}

export function CityForm({ initial, submitLabel, busy, onSubmit, lockMode }: { initial: CitySpec; submitLabel: string; busy?: boolean; onSubmit: (s: CitySpec) => void; lockMode?: boolean }) {
  const [s, setS] = useState<CitySpec>(initial)
  const [tried, setTried] = useState(false)
  const errs = specErrors(s)
  const err = (k: keyof CitySpec) => (tried ? errs[k] : undefined)
  const set = <K extends keyof CitySpec>(k: K, v: CitySpec[K]) => setS((x) => ({ ...x, [k]: v }))
  return (
    <form className="cty__form" noValidate onSubmit={(e) => { e.preventDefault(); setTried(true); if (!Object.keys(errs).length) onSubmit(s) }}>
      <Field label="שם המבצע העירוני" error={err('name')}>{(id, d) => <input id={id} aria-describedby={d} className="ui-input" value={s.name} maxLength={80} onChange={(e) => set('name', e.target.value)} placeholder="למשל: מבצע חנוכה העירוני" />}</Field>
      <Field label="עיר או מועצה" error={err('cityName')}>{(id, d) => <input id={id} aria-describedby={d} className="ui-input" value={s.cityName} maxLength={40} onChange={(e) => set('cityName', e.target.value)} placeholder="למשל: בית שמש" />}</Field>

      <fieldset className="cty__choice" disabled={lockMode}>
        <legend>סוג המבצע</legend>
        {lockMode && <p className="ui-muted">יחידות כבר הצטרפו לפי הסוג הזה, אז אי אפשר להחליף אותו.</p>}
        {MODES.map((m) => (
          <label key={m} className={`cty__opt${s.mode === m ? ' is-on' : ''}`}>
            <input type="radio" name="cty-mode" checked={s.mode === m} onChange={() => set('mode', m)} />
            <span><b>{MODE_LABEL[m]}</b><small>{MODE_HINT[m]}</small></span>
          </label>
        ))}
      </fieldset>

      <fieldset className="cty__choice">
        <legend>מה סופרים</legend>
        <p className="ui-muted">{METRIC_HINT}</p>
        <div className="cty__chips">{METRICS.map((m) => <label key={m} className={`cty__chip${s.metric === m ? ' is-on' : ''}`}><input type="radio" name="cty-metric" checked={s.metric === m} onChange={() => set('metric', m)} />{METRIC_LABEL[m]}</label>)}</div>
        {s.metric === 'impact' && <Field label="יחידת ההשפעה" error={err('impactUnit')}>{(id, d) => <input id={id} aria-describedby={d} className="ui-input" value={s.impactUnit ?? ''} maxLength={40} onChange={(e) => set('impactUnit', e.target.value)} placeholder="פרקי תהילים" />}</Field>}
      </fieldset>

      {s.mode !== 'city_goal' && (
        <fieldset className="cty__choice">
          <legend>איך משווים בין יחידות קטנות וגדולות</legend>
          {NORMS.map((m) => (
            <label key={m} className={`cty__opt${s.normalization === m ? ' is-on' : ''}`}>
              <input type="radio" name="cty-norm" checked={s.normalization === m} onChange={() => set('normalization', m)} />
              <span><b>{NORM_LABEL[m]}</b><small>{NORM_HINT[m]}</small></span>
            </label>
          ))}
          {s.normalization === 'per_participant' && <Field label="מינימום משתתפים כדי להיכנס לדירוג" error={err('minParticipants')}>{(id, d) => <input id={id} aria-describedby={d} className="ui-input cty__num" type="number" inputMode="numeric" min={1} max={500} value={s.minParticipants} onChange={(e) => set('minParticipants', Math.round(Number(e.target.value) || 0))} />}</Field>}
        </fieldset>
      )}

      <Field label={s.mode === 'city_goal' ? 'היעד העירוני' : 'יעד עירוני משותף (לא חובה)'} hint="נספר מכל היחידות יחד, באותה יחידת מדידה." error={err('goalAmount')}>
        {(id, d) => <input id={id} aria-describedby={d} className="ui-input cty__num" type="number" inputMode="numeric" min={1} value={s.goalAmount ?? ''} onChange={(e) => set('goalAmount', e.target.value === '' ? null : Number(e.target.value))} />}
      </Field>
      <div className="cty__two">
        <Field label="התחלה">{(id) => <input id={id} className="ui-input" type="datetime-local" value={localInput(s.startsAt)} onChange={(e) => set('startsAt', fromLocal(e.target.value))} />}</Field>
        <Field label="סיום" error={err('endsAt')}>{(id, d) => <input id={id} aria-describedby={d} className="ui-input" type="datetime-local" value={localInput(s.endsAt)} onChange={(e) => set('endsAt', fromLocal(e.target.value))} />}</Field>
      </div>
      <p className="ui-muted cty__small">נספרים רק דיווחים שאושרו בין ההתחלה לסיום, מכל היחידות שהצטרפו.</p>
      <Field label="כמה מילים על המבצע (מוצג בעמוד הציבורי)" error={err('description')}>{(id, d) => <textarea id={id} aria-describedby={d} className="ui-textarea" rows={3} maxLength={400} value={s.description} onChange={(e) => set('description', e.target.value)} />}</Field>
      <Btn type="submit" size="lg" busy={busy}>{submitLabel}</Btn>
    </form>
  )
}

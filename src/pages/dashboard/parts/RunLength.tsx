/** How long the campaign runs: chosen when a paid package is activated, and moved later up to the last day of the package. */
import { useState } from 'react'
import { api } from '../../../api'
import type { Campaign } from '../../../domain/app'
import { errorText } from '../../../lib/errors'
import { Btn, Field, Modal, useToast } from '../../../components/ui/kit'
import { fmtDate } from '../ctx'

const DAY = 864e5
export const dayCount = (d: number) => (d === 1 ? 'יום אחד' : d === 2 ? 'יומיים' : `${d} ימים`)
const DAYS = [30, 21, 14, 7, 3, 2, 1]

/** The length of a paid package from its activation. The whole period comes first. */
export function PaidDays({ value, onChange }: { value: number; onChange: (days: number) => void }) {
  return (
    <Field label="כמה זמן הקמפיין יימשך?" hint="אפשר להאריך גם אחר כך, עד סוף החבילה.">
      {(id, h) => <select id={id} aria-describedby={h} className="ui-input ui-select" value={value} onChange={(e) => onChange(Number(e.target.value))}>
        {[...new Set([...DAYS, value])].sort((a, b) => b - a).map((d) => <option key={d} value={d}>{d === 30 ? 'כל החבילה, 30 ימים' : dayCount(d)}</option>)}
      </select>}
    </Field>
  )
}

/** Continue the campaign inside the package that is already there: no payment. */
export function ExtendModal({ c, onClose, onDone }: { c: Campaign; onClose: () => void; onDone: (c: Campaign) => void }) {
  const toast = useToast()
  const [from] = useState(() => Math.max(Date.now(), Date.parse(c.entitlement.expiresAt ?? '') || 0))
  const last = c.entitlement.deadlineAt!, room = Date.parse(last) - from
  const [end, setEnd] = useState(last)
  const [busy, setBusy] = useState(false)
  const over = c.state === 'results'
  const save = async () => {
    setBusy(true)
    try { onDone(await api.campaigns.extend(c.id, end)); toast(over ? 'הקמפיין ממשיך!' : 'הקמפיין הוארך'); onClose() }
    catch (x) { toast(errorText(x), 'err'); setBusy(false) }
  }
  return (
    <Modal open onClose={onClose} title={over ? 'להמשיך את הקמפיין?' : 'להאריך את הקמפיין?'} sub={<>החבילה שלכם בתוקף עד {fmtDate(last)}, ולכן אין תשלום נוסף. הקישור, המשתתפים והנקודות נשארים.</>} width={460}
      foot={<><Btn variant="ghost" onClick={onClose}>לא עכשיו</Btn><Btn variant="dark" busy={busy} onClick={save}>{over ? 'כן, להמשיך' : 'הארכה'}</Btn></>}>
      <Field label="עד מתי?">{(id) => <select id={id} className="ui-input ui-select" value={end} onChange={(e) => setEnd(e.target.value)}>
        <option value={last}>עד סוף החבילה, {fmtDate(last)}</option>
        {DAYS.filter((d) => d * DAY < room).map((d) => { const at = new Date(from + d * DAY).toISOString(); return <option key={d} value={at}>{d === 1 ? 'עוד יום' : `עוד ${dayCount(d)}`}, {fmtDate(at)}</option> })}
      </select>}</Field>
    </Modal>
  )
}

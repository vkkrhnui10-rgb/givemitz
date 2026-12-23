/** R84: the operator decides which add-ons are recommended for each kind of organization (and start on for new campaigns). */
import { useState } from 'react'
import { Banner, Btn, Skel, useToast } from '../../components/ui/kit'
import { errorText } from '../../lib/errors'
import { useAsync } from '../../lib/useAsync'
import type { KindDefault, OperatorViewApi } from '../../api/operatorView'
import { useSensitive } from './admin/Sensitive'
import { ADDON_CHOICES, KIND_LABEL, KIND_ORDER, MAX_RECOMMENDED } from '../../features/addons/kinds'

const same = (a: string[], b: string[]) => a.length === b.length && a.every((x) => b.includes(x))

function KindCard({ row, x, onSaved }: { row: KindDefault; x: OperatorViewApi; onSaved: (k: KindDefault) => void }) {
  const toast = useToast(); const sensitive = useSensitive()
  const [pick, setPick] = useState<string[]>(row.addons)
  const [busy, setBusy] = useState(false)
  const dirty = !same(pick, row.addons), full = pick.length >= MAX_RECOMMENDED
  const flip = (id: string) => setPick((p) => (p.includes(id) ? p.filter((y) => y !== id) : p.length >= MAX_RECOMMENDED ? p : [...p, id]))
  const save = async () => {
    setBusy(true)
    try { let r!: { addons: string[]; changed: boolean }; if (!(await sensitive(async () => { r = await x.setKindDefaults(row.kind, pick) }))) return; onSaved({ ...row, addons: r.addons }); setPick(r.addons); toast(r.changed ? 'נשמר. חל על קמפיינים חדשים' : 'לא היה שינוי', 'ok') }
    catch (e) { toast(errorText(e), 'err') } finally { setBusy(false) }
  }
  return (
    <section className="ui-card kd" aria-labelledby={`kd-${row.kind}`}>
      <div className="kd__head"><h3 id={`kd-${row.kind}`}>{KIND_LABEL[row.kind] ?? row.kind}</h3><span className="kd__n" aria-live="polite">{pick.length} מתוך {MAX_RECOMMENDED}</span></div>
      <div className="kd__chips" role="group" aria-label={`תוספות מומלצות: ${KIND_LABEL[row.kind] ?? row.kind}`}>
        {ADDON_CHOICES.map((a) => {
          const on = pick.includes(a.id)
          return <button key={a.id} type="button" className="ui-chip kd__chip" aria-pressed={on} disabled={!on && full} onClick={() => flip(a.id)}>{a.label}{a.starts ? <i aria-hidden="true">●</i> : null}</button>
        })}
      </div>
      <div className="kd__foot"><Btn size="sm" onClick={save} disabled={!dirty || busy}>{busy ? 'שומר…' : 'שמירה'}</Btn>{dirty && <Btn size="sm" variant="ghost" onClick={() => setPick(row.addons)}>ביטול</Btn>}</div>
    </section>
  )
}

export function KindDefaults({ x }: { x: OperatorViewApi }) {
  const d = useAsync(() => x.kindDefaults(), [x])
  if (d.loading) return <Skel h={160} />
  if (d.error || !d.data) return <Banner tone="danger" action={<Btn size="sm" variant="ghost" onClick={d.reload}>לנסות שוב</Btn>}>{errorText(d.error)}</Banner>
  const rows = [...d.data].sort((a, b) => KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind))
  return (
    <div className="kd__wrap">
      <p className="kd__lead">לכל סוג ארגון בוחרים עד {MAX_RECOMMENDED} תוספות מומלצות. הן מוצגות בראש מסך "להוסיף" אצל המנהל.</p>
      <p className="kd__lead"><i aria-hidden="true">●</i> סימון נקודה: נדלקת מעצמה בקמפיין חדש. שאר התוספות (הגרלות, תהילים, גלגל מזל ועוד) רק מומלצות, והמנהל מפעיל אותן בעצמו.</p>
      <p className="kd__lead">שינוי חל רק על קמפיינים שייפתחו מעכשיו. קמפיינים קיימים לא משתנים. כל שמירה נרשמת ביומן הפעולות.</p>
      <div className="kd__grid">{rows.map((r) => <KindCard key={r.kind} row={r} x={x} onSaved={(k) => d.set(d.data!.map((y) => (y.kind === k.kind ? k : y)))} />)}</div>
    </div>
  )
}

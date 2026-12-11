/**
 * ws-glue: box picker for the automation "give a box" action. Lists this campaign's active boxes (R56 owner list, or the demo
 * store). The server checks again that the box belongs to this campaign (R58 gm_r58_validate).
 */
import { useEffect, useState } from 'react'
import type { Campaign } from '../../domain/app'
import { boxesFor, type BoxDef } from '../../api/boxes'

export function BoxPick({ c, value, onChange }: { c: Campaign; value: string; onChange: (id: string) => void }) {
  const api = boxesFor(c)
  const [boxes, setBoxes] = useState<BoxDef[] | null>(null)
  const [err, setErr] = useState(false)
  useEffect(() => {
    if (!api) return
    let live = true
    api.list(c.id).then((d) => live && setBoxes(d.boxes.filter((b) => b.active)), () => live && setErr(true))
    return () => { live = false }
  }, [api, c.id])
  if (!api) return <p className="ui-field__hint">קופסאות ההפתעה עוד לא מחוברות בקמפיין הזה.</p>
  if (err) return <p className="ui-field__hint" role="alert">לא הצלחנו לטעון את הקופסאות.</p>
  if (!boxes) return <p className="ui-field__hint" aria-busy="true">טוענים קופסאות…</p>
  if (!boxes.length) return <p className="ui-field__hint">עוד אין קופסה פעילה. יוצרים קופסאות ב&quot;פיצ׳רים והפתעות&quot;.</p>
  return (
    <label className="ui-field"><span className="ui-field__label">איזו קופסה לתת</span>
      <select className="ui-input ui-select" value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="">בחרו קופסה</option>
        {boxes.map((b) => <option key={b.id} value={b.id}>{b.title}</option>)}
      </select>
      <small className="ui-field__hint">כל משתתף מקבל אותה פעם אחת לכל אירוע. התוכן קבוע מראש, בלי הגרלה.</small>
    </label>
  )
}

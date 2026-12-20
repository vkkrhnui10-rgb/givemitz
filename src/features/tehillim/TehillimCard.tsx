/** Owner card: turn the Tehillim campaign on, see how many chapters/books were read. DEMO ONLY until the server supports it. */
import type { Campaign } from '../../domain/app'
import { useState } from 'react'
import { useReportAddon } from '../addons/report'
import { BookOpen } from 'lucide-react'
import { Clock3 } from 'lucide-react'
import { Badge, Btn, DemoBadge, Toggle } from '../../components/ui/kit'
import { booksDone, emptyTehillim, gem, inProgress, markRead, saveTehillim, useTehillim, type Mode } from './store'
import './tehillim.css'
import { PeekButton } from '../peek/FeaturePeek'
import { extrasFor } from '../../api/extras'
import { TehillimLiveOwner } from './TehillimLive'

export function TehillimFeatureCard({ c }: { c: Campaign }) {
  const x = extrasFor(c)
  if (x) return <TehillimLiveOwner c={c} x={x} />
  return <TehillimDemoOwner c={c} />
}

function TehillimDemoOwner({ c }: { c: Campaign }) {
  const [st, setSt] = useTehillim(c.id)
  const [sure, setSure] = useState(false)
  useReportAddon(c.demo ? { key: 'tehillim', on: st.on, status: `${st.reads.reduce((a, b) => a + b, 0)} פרקים נקראו` } : null)
  if (!c.demo) {
    return (
      <section aria-labelledby="ft-th"><h2 id="ft-th" className="ft__h">מבצע תהילים</h2>
        <article className="ui-card ft is-locked" style={{ ['--c' as string]: 'var(--sky)' }}><div className="ft__top"><span className="ft__ico" aria-hidden="true"><BookOpen /></span><Badge><Clock3 size={12} /> בקרוב</Badge></div>
          <h3>קוראים תהילים ביחד</h3>
          <p>כל משתתף מקבל פרק, קורא אותו באתר ולוחץ "קראתי". המערכת סופרת פרקים, ספר תהילים שלם וכמה ספרים סיימתם.</p>
</article>
      </section>
    )
  }
  const total = st.reads.reduce((a, b) => a + b, 0)
  return (
    <section aria-labelledby="ft-th"><h2 id="ft-th" className="ft__h">מבצע תהילים</h2>
      <article className={`ui-card ft th${st.on ? ' is-on' : ''}`} style={{ ['--c' as string]: 'var(--sky)' }}>
        <div className="ft__top"><span className="ft__ico" aria-hidden="true"><BookOpen /></span><span className="ft__topr"><DemoBadge /><Toggle checked={st.on} label="מבצע תהילים פעיל" onChange={(v) => setSt({ ...st, on: v })} /></span></div>
        <h3>פרק תהילים עם כפתור "קראתי"</h3>
        <p>בעמוד הקמפיין יופיע פרק אמיתי מספר תהילים. אחרי הקריאה לוחצים "קראתי", והמערכת עוקבת אחרי ספר שלם ואחרי כמה ספרים סיימנו.</p>
        <label className="ui-field"><span className="ui-field__label">איך קוראים</span><select className="ui-input ui-select" value={st.mode} onChange={(e) => setSt({ ...st, mode: e.target.value as Mode })}><option value="both">באתר או בספר (מומלץ)</option><option value="site">רק באתר</option><option value="book">רק בספר, עם אישור שלי</option></select></label>
        <p className="th__muted">כדי שלא יישבו כל היום על הטלפון, אפשר שיקראו בספר ויסמנו כאן אילו פרקים. אתם מאשרים.</p>
        {st.pending.length > 0 && (
          <div><h4>ממתינים לאישור ({st.pending.length})</h4>
            <ul className="th__ap">{st.pending.map((p) => <li key={p.id}><b>{p.name}</b> · פרקים {p.chapters.map(gem).join(', ')}
              <Btn variant="primary" size="sm" onClick={() => { const n = markRead(st, p.chapters); n.pending = st.pending.filter((x) => x.id !== p.id); setSt(n) }}>אישור</Btn>
              <Btn variant="ghost" size="sm" onClick={() => setSt({ ...st, pending: st.pending.filter((x) => x.id !== p.id) })}>דחייה</Btn></li>)}</ul></div>
        )}
        <div className="th__meta"><span>ספרים שהושלמו: <b>{booksDone(st.reads)}</b></span><span>בספר הנוכחי: <b>{inProgress(st.reads)}/150</b></span><span>סה״כ פרקים שנקראו: <b>{total}</b></span></div>
        <div className="th__acts"><PeekButton id="tehillim" c={c} />{sure ? <><Btn variant="danger" onClick={() => { saveTehillim(c.id, { ...emptyTehillim(), on: st.on, mode: st.mode }); setSure(false) }}>כן, לאפס הכול</Btn><Btn variant="ghost" onClick={() => setSure(false)}>ביטול</Btn></> : <Btn variant="ghost" onClick={() => setSure(true)}>איפוס ספירה</Btn>}</div>
      </article>
    </section>
  )
}

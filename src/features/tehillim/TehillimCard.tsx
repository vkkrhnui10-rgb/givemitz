/** Owner card: turn the Tehillim campaign on, see how many chapters/books were read. DEMO ONLY until the server supports it. */
import type { Campaign } from '../../domain/app'
import { Btn } from '../../components/ui/kit'
import { booksDone, inProgress, saveTehillim, useTehillim } from './store'
import './tehillim.css'

export function TehillimFeatureCard({ c }: { c: Campaign }) {
  const [st, setSt] = useTehillim(c.id)
  if (!c.demo) {
    return (
      <section aria-labelledby="ft-th"><h2 id="ft-th" className="ft__h">מבצע תהילים</h2>
        <article className="ui-card ft"><div className="ft__top"><span className="ft__ico" aria-hidden="true">📖</span></div>
          <h3>קוראים תהילים ביחד</h3>
          <p>כל משתתף מקבל פרק, קורא אותו באתר ולוחץ "קראתי". המערכת סופרת פרקים, ספר תהילים שלם וכמה ספרים סיימתם.</p>
          <p className="ft__note">יופיע כאן אחרי שהשרת יעודכן ואישרתם את ההפעלה.</p></article>
      </section>
    )
  }
  const total = st.reads.reduce((a, b) => a + b, 0)
  return (
    <section aria-labelledby="ft-th"><h2 id="ft-th" className="ft__h">מבצע תהילים</h2>
      <article className="ui-card ft th">
        <div className="ft__top"><span className="ft__ico" aria-hidden="true">📖</span></div>
        <h3>פרק תהילים עם כפתור "קראתי"</h3>
        <p>בעמוד הקמפיין יופיע פרק אמיתי מספר תהילים. אחרי הקריאה לוחצים "קראתי", והמערכת עוקבת אחרי ספר שלם ואחרי כמה ספרים סיימנו.</p>
        <label className="rf__on"><input type="checkbox" checked={st.on} onChange={(e) => setSt({ ...st, on: e.target.checked })} /> מבצע תהילים פעיל (הדגמה)</label>
        <div className="th__meta"><span>ספרים שהושלמו: <b>{booksDone(st.reads)}</b></span><span>בספר הנוכחי: <b>{inProgress(st.reads)}/150</b></span><span>סה״כ פרקים שנקראו: <b>{total}</b></span></div>
        <div className="th__acts"><Btn variant="ghost" onClick={() => { if (window.confirm('לאפס את כל הספירה?')) saveTehillim(c.id, { on: st.on, reads: Array(150).fill(0), mine: 0 }) }}>איפוס ספירה</Btn></div>
      </article>
    </section>
  )
}

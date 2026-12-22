/** What a live quiz is, for an owner who has not seen one yet: the reasons, and a small quiz that plays by itself. */
import { useEffect, useState } from 'react'
import { Play } from 'lucide-react'
import { Btn } from '../../components/ui/kit'
import { Avatar } from './avatars'
import './pitch.css'

export function Pitch({ onPlay, busy }: { onPlay: () => void; busy: boolean }) {
  return (
      <section className="qt__pitch" aria-labelledby="qt-pitch">
      <span className="qt__pitchtag">חדש ב-GiveMitz</span>
      <h2 id="qt-pitch">חידון חי שהוא חלק מהקמפיין שלכם</h2>
      <p className="qt__pitchlead">רגע לפני שהחידון מתחיל, כולם בחדר מחזיקים טלפון, מסך גדול מדליק את האווירה, ואתם מנחים הכול ממסך אחד. מי ששלט בחומר ומי שהיה מהיר ביותר עולה לפודיום, ומרוויח נקודות אמיתיות לקמפיין.</p>
      <PitchScene onPlay={onPlay} busy={busy} />
      <ul className="qt__pitchgrid">
        <li><b>🔗 אותו חשבון, אותו קמפיין</b><span>המשתתפים נכנסים עם הפרופיל שכבר יש להם. הנקודות מהחידון זורמות ישר לדירוג של הקמפיין. בלי הרשמה נוספת ובלי אפליקציה.</span></li>
        <li><b>⚡ כיף בכל שאלה</b><span>סאונד, מוזיקה וצבעים שמשתנים עם כל שאלה. מהר יותר זה יותר נקודות, ותשובה שנפתחת על המסך מחזיקה את כולם על קצה הכיסא.</span></li>
        <li><b>🎛️ אתם שולטים בהכול</b><span>מתחילים, עוצרים, מקריינים בקול ומתקדמים ברווח. רואים בדיוק מה המשתתפים רואים, בזמן אמת.</span></li>
        <li><b>🏆 פרס אחרי החידון</b><span>מחליטים כמה נקודות מקבלים כל המשתתפים, או רק הזוכים הגדולים. אפשר גם קופסת הפתעה לשלושת הראשונים.</span></li>
        <li><b>🚀 מצטרפים בגללו</b><span>חידון חי הוא סיבה מצוינת להזמין חברים לקמפיין. מי שבא בשביל הכיף נשאר בשביל המעשים הטובים.</span></li>
      </ul>
    </section>
  )
}

/** A looping demo on a monitor frame: a real Hanukkah quiz plays by itself (simulated players, labelled as such). */
const DEMO_Q: { q: string; o: string[]; ok: number }[] = [
  { q: 'כמה נרות מדליקים בסך הכול בשמונת ימי חנוכה, כולל השמש בכל לילה?', o: ['36', '44', '8', '28'], ok: 1 },
  { q: 'איזו אות כתובה על הסביבון בארץ ישראל?', o: ['ש', 'פ', 'ה', 'ג'], ok: 1 },
  { q: 'כמה ימים דלק פך השמן?', o: ['יום אחד', 'שלושה', 'שבעה', 'שמונה'], ok: 3 },
  { q: 'מי עמד בראש המרד נגד היוונים?', o: ['שמשון', 'דוד המלך', 'יהודה המכבי', 'שאול המלך'], ok: 2 },
]
const DSHAPES = ['▲', '◆', '●', '■']
const PPL: [string, string][] = [['נועה', 'cat.3.0'], ['דוד', 'fox.0.3'], ['שירה', 'bunny.5.5'], ['יוסי', 'bear.2.0'], ['מיכל', 'owl.4.4'], ['אורי', 'robot.1.0'], ['תמר', 'frog.6.0'], ['איתי', 'penguin.7.1']]
const TICKS = 9 // 0-5 question open, 6-7 reveal, 8 standings

function PitchScene({ onPlay, busy }: { onPlay: () => void; busy: boolean }) {
  const [t, setT] = useState(0)
  const still = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches
  useEffect(() => { if (still) { setT(6); return }; const id = setInterval(() => setT((x) => x + 1), 1100); return () => clearInterval(id) }, [still])
  const qi = Math.floor(t / TICKS) % DEMO_Q.length
  const ph = t % TICKS
  const q = DEMO_Q[qi]!
  const reveal = ph >= 6 && ph < 8
  const board = ph === 8
  const answered = ph >= 6 ? PPL.length : Math.min(PPL.length, Math.max(0, ph * 2 - 1))
  const names = PPL.slice(0, answered).slice(-3)
  return (
    <figure className="qt__scene" aria-label="הדגמה חיה: חידון חנוכה על מסך המחשב של המנחה">
      <div className="qt__mon">
        <div className="qt__screen">
          <div className="qt__bar"><span>🕎 חידון חנוכה</span><span className="qt__livetag">● שידור חי</span><span>קוד <b className="num">482913</b></span></div>
          {board ? (
            <div className="qt__stand"><b>🏆 המובילים אחרי שאלה {qi + 1}</b>{PPL.slice(0, 3).map((p, k) => <div key={p[0]}><span>{['🥇', '🥈', '🥉'][k]}</span><Avatar a={p[1]} size={34} /><span>{p[0]}</span><b className="num">{(3 - k) * 800 + (qi + 1) * 120}</b></div>)}</div>
          ) : (
            <div className="qt__qbox">
              <small>שאלה {qi + 1} מתוך {DEMO_Q.length}</small>
              <b>{q.q}</b>
              <div className="qt__opts">{q.o.map((o, k) => <span key={o} className={reveal ? (k === q.ok ? 'is-ok' : 'is-no') : ''}>{DSHAPES[k]} {o}{reveal && k === q.ok ? ' ✓' : ''}</span>)}</div>
              <div className="qt__meter"><i style={{ width: `${reveal ? 100 : (ph / 6) * 100}%` }} /></div>
              {reveal ? <div className="qt__sum" key={qi}><span className="is-y">✓ צדקו 6</span><span className="is-n">✗ טעו 2</span></div> : <small>{`✍️ ענו ${answered} מתוך ${PPL.length}`}</small>}
              {!reveal && <div className="qt__pops">{names.map((p) => <span key={p[0] + ph}><Avatar a={p[1]} size={22} />{p[0]}</span>)}</div>}
            </div>
          )}
        </div>
        <div className="qt__neck" aria-hidden="true" />
        <div className="qt__foot" aria-hidden="true" />
      </div>
      <div className="qt__play"><Btn onClick={onPlay} busy={busy}><Play /> הפעלת חידון חנוכה אמיתי, אני המנחה</Btn><small>נפתח לכם חדר בקרה אמיתי: מתקדמים ברווח, משתתפים מדומים (עם שמות) מצטרפים ועונים, והכול בדיוק כמו חידון חי. אפשר לצאת בכל רגע.</small></div>
      <div className="qt__home">{PPL.map((p) => <div key={p[0]} className="qt__tile"><Avatar a={p[1]} size={40} /><span>{p[0]}</span><i aria-hidden="true">🏠</i></div>)}</div>
      <figcaption>תצוגה מקדימה. כך נראה המסך שלכם בחידון חי: כל אחד מהבית שלו, המשתתפים בהדגמה מדומים, והנקודות הולכות לקמפיין של כולם.</figcaption>
    </figure>
  )
}

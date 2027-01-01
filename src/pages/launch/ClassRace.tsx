/** Four classes and a few deeds to press. Every press moves the visitor's class, and another class answers back: the whole idea in ten seconds. */
import { useState } from 'react'
import { Crown, Plus } from 'lucide-react'
import { fmt } from '../places/shared'
import './class-race.css'

const DEEDS: [string, number][] = [['הכנתי שיעורי בית', 20], ['עזרתי לחבר ללמוד', 25], ['קראתי עשרים דקות', 15], ['עזרתי בבית', 15]]
const START = { 'ו׳1': 1290, 'ו׳2': 1245, 'ה׳1': 1180, 'ה׳2': 1095 }
type Kita = keyof typeof START
const MINE: Kita = 'ו׳2', RIVAL: Kita = 'ו׳1'
const order = (p: Record<Kita, number>) => (Object.keys(p) as Kita[]).sort((a, b) => p[b] - p[a])

export function ClassRace() {
  const [pts, setPts] = useState<Record<Kita, number>>(START)
  const [n, setN] = useState(0)
  const [say, setSay] = useState('ו׳2 במקום השני. חסרות לה 45 נקודות בלבד.')
  const rank = order(pts), top = Math.max(...Object.values(pts)) * 1.06
  const press = (add: number) => {
    const before = order(pts).indexOf(MINE), k = n + 1
    const next = { ...pts, [MINE]: pts[MINE] + add }
    const after = order(next).indexOf(MINE), gap = next[RIVAL] - next[MINE]
    // the other class does not give up: every third deed it answers
    const answers = k % 3 === 0 && gap <= 0
    if (answers) next[RIVAL] = next[MINE] + 10
    setPts(next); setN(k)
    setSay(answers ? 'ו׳1 לא מוותרת ועוקפת בחזרה! עוד מעשה אחד?' : after < before ? 'ו׳2 עקפה את ו׳1 ועלתה למקום הראשון!' : gap > 0 ? `עוד ${gap} נקודות, וו׳2 עוקפת.` : 'ו׳2 מובילה. ו׳1 כבר מגיבה…')
  }
  return (
    <div className="crc">
      <div className="crc__do">
        <p>אתם בכיתה ו׳2. מה עשיתם היום?</p>
        <div>{DEEDS.map(([t, p]) => <button key={t} type="button" onClick={() => press(p)}><Plus aria-hidden="true" /><span>{t}</span><b className="num">{p}</b></button>)}</div>
      </div>
      <div className="crc__board">
        <ol>{(Object.keys(START) as Kita[]).map((c) => { const at = rank.indexOf(c); return (
          <li key={c} className={c === MINE ? 'is-mine' : undefined} style={{ ['--at' as string]: at, ['--w' as string]: `${(pts[c] / top) * 100}%`, order: at }}>
            <b>{c}{at === 0 && <Crown aria-hidden="true" />}</b><span className="num">{fmt(pts[c])}</span><i aria-hidden="true" />
          </li>) })}</ol>
        <p role="status" key={n}>{say}</p>
      </div>
    </div>
  )
}

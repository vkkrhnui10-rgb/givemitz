/**
 * #/q: the game code from the big screen. One field and one button. The code is checked here, so a typing mistake is
 * answered on the spot. Who is playing comes from the campaign: a participant goes straight in under the same name,
 * and someone new gets the campaign's short join first (PlayPage).
 */
import { useRef, useState } from 'react'
import { quizForCode } from '../../api/quiz'
import { LogoMark } from '../../components/ui/Logo'
import { go, link } from '../../lib/router'
import { quizErr } from './text'
import { Stage } from './ui'
import './join.css'

export function JoinPage() {
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const field = useRef<HTMLInputElement>(null)
  const enter = async () => {
    if (busy) return
    const wrong = (m: string) => { setErr(m); field.current?.focus(); field.current?.select() }
    if (!/^[1-9][0-9]{5}$/.test(code)) return wrong('בקוד יש 6 ספרות. הוא נמצא בהודעה מהמנחה או על המסך.')
    setBusy(true); setErr('')
    try {
      const found = await quizForCode(code)?.lookup(code)
      if (found) { go(link.quiz(code)); return }
      wrong('לא מצאנו חידון עם הקוד הזה. בדקו את הספרות ונסו שוב.')
    } catch (e) { wrong(quizErr(e)) } finally { setBusy(false) }
  }
  return (
    <Stage theme="classic" className="jn">
      <main className="jn__main">
        <LogoMark tone="light" className="jn__logo" />
        <h1>נכנסים לחידון</h1>
        <form className="jn__card" noValidate onSubmit={(e) => { e.preventDefault(); void enter() }}>
          <label htmlFor="qz-code">קוד המשחק</label>
          <input ref={field} id="qz-code" className="num" inputMode="numeric" autoComplete="off" enterKeyHint="go" placeholder="123 456" value={code.length > 3 ? `${code.slice(0, 3)} ${code.slice(3)}` : code} aria-invalid={!!err} aria-describedby="qz-code-msg"
            onChange={(e) => { setCode(e.target.value.replace(/\D/g, '').slice(0, 6)); setErr('') }} autoFocus />
          <button type="submit" aria-busy={busy}>{busy ? 'בודקים…' : 'כניסה'}</button>
          <p id="qz-code-msg" className={err ? 'is-err' : ''} role={err ? 'alert' : undefined}>{err || 'הקוד נמצא בהודעה מהמנחה, או על המסך הגדול באירוע.'}</p>
        </form>
        <ul className="jn__who">
          <li><b>כבר בקמפיין?</b> נכנסים ישר, בשם שלכם.</li>
          <li><b>עוד לא?</b> בוחרים שם וקבוצה, ומשחקים.</li>
        </ul>
      </main>
    </Stage>
  )
}

/** #/q: type the 6-digit game code shown on the projector or sent by the host. */
import { useState } from 'react'
import { Stage } from './ui'
import { link } from '../../lib/router'

export function JoinPage() {
  const [code, setCode] = useState('')
  const ok = /^[1-9][0-9]{5}$/.test(code)
  return (
    <Stage theme="classic">
      <main className="qz-main">
        <form className="qz-join" onSubmit={(e) => { e.preventDefault(); if (ok) location.hash = link.quiz(code) }}>
          <span aria-hidden="true" style={{ fontSize: 56 }}>🎮</span>
          <h1 className="qz-h1">כניסה לחידון</h1>
          <label htmlFor="qz-code" className="qz-sub">הקלידו את קוד המשחק (6 ספרות)</label>
          <input id="qz-code" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))} autoFocus />
          <button className="qz-btn" type="submit" disabled={!ok}>יאללה</button>
          <p className="qz-sub" style={{ fontSize: 'var(--fs-sm)' }}>משתתפי הקמפיין נכנסים בלי להירשם שוב. אין צורך באפליקציה.</p>
        </form>
      </main>
    </Stage>
  )
}

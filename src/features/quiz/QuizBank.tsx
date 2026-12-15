/** The ready-quiz library: filter by age, level and topic (or just "challenges" / "long"), preview the questions, then use one. */
import { useEffect, useMemo, useState } from 'react'
import { AGE_LABEL, BANK, LEVEL_LABEL, type Age, type BankItem, type Level } from './bank'
import type { Quiz } from './engine'
import './bank.css'

const LONG = 12
type Use = (q: Omit<Quiz, 'id' | 'campaignId' | 'version' | 'updatedAt'>) => void

export function QuizBank({ onUse, onClose }: { onUse: Use; onClose: () => void }) {
  const [age, setAge] = useState<Age | ''>('')
  const [level, setLevel] = useState<Level | ''>('')
  const [topic, setTopic] = useState('')
  const [kind, setKind] = useState<'' | 'challenge' | 'long'>('')
  const [view, setView] = useState<BankItem | null>(null)
  const topics = useMemo(() => [...new Set(BANK.map((b) => b.topic))], [])
  const rows = BANK.filter((b) => (!age || b.age === age || b.age === 'all') && (!level || b.level === level) && (!topic || b.topic === topic)
    && (kind !== 'challenge' || b.challenge) && (kind !== 'long' || b.quiz.questions.length >= LONG))
  useEffect(() => { try { window.scrollTo({ top: 0 }) } catch { /* jsdom */ } }, [view])
  const chip = <T extends string>(cur: T | '', set: (v: T | '') => void, v: T, l: string) => (
    <button type="button" key={v} aria-pressed={cur === v} className={`qb__chip${cur === v ? ' is-on' : ''}`} onClick={() => set(cur === v ? '' : v)}>{l}</button>
  )
  const any = !!(age || level || topic || kind)
  if (view) return <Preview b={view} onBack={() => setView(null)} onUse={() => { onUse(structuredClone(view.quiz)); setView(null) }} />
  return (
    <section className="qb__page">
      <header className="qb__head">
        <button type="button" className="qb__back" onClick={onClose}>→ חזרה לחידונים</button>
        <h2>📚 מאגר חידונים מוכנים</h2>
        <p>{BANK.length} חידונים מוכנים. בוחרים, מסתכלים על השאלות, ומשתמשים. אפשר לשנות כל שאלה אחר כך.</p>
      </header>
      <div className="qb__filters">
        <div className="qb__f" role="group" aria-label="סוג"><b>סוג</b><div className="qb__chips">{chip(kind, setKind, 'challenge', '🔥 אתגרים')}{chip(kind, setKind, 'long', `📏 ארוכים (${LONG}+ שאלות)`)}</div></div>
        <div className="qb__f" role="group" aria-label="גיל"><b>גיל</b><div className="qb__chips">{(Object.keys(AGE_LABEL) as Age[]).filter((a) => a !== 'all').map((a) => chip(age, setAge, a, AGE_LABEL[a]))}</div></div>
        <div className="qb__f" role="group" aria-label="רמה"><b>רמה</b><div className="qb__chips">{(Object.keys(LEVEL_LABEL) as Level[]).map((a) => chip(level, setLevel, a, LEVEL_LABEL[a]))}</div></div>
        <div className="qb__f" role="group" aria-label="נושא"><b>נושא</b><div className="qb__chips">{topics.map((t) => chip(topic, setTopic, t, t))}</div></div>
      </div>
      <p className="qb__count" role="status">{rows.length === BANK.length ? `כל ${BANK.length} החידונים` : `${rows.length} חידונים מתאימים`}{any && <button type="button" onClick={() => { setAge(''); setLevel(''); setTopic(''); setKind('') }}>ניקוי סינון</button>}</p>
      <ul className="qb__list">
        {rows.map((b) => (
          <li key={b.id} className={`qb__card${b.challenge ? ' is-hot' : ''}`}>
            <button type="button" className="qb__open" onClick={() => setView(b)} aria-label={`צפייה בשאלות: ${b.quiz.title}`}>
              <span className="qb__em" aria-hidden="true">{b.quiz.coverEmoji}</span>
              <span className="qb__txt"><b>{b.quiz.title}</b><small>{b.quiz.description}</small><Tags b={b} /></span>
            </button>
            <div className="qb__btns">
              <button type="button" className="ui-btn ui-btn--ghost" onClick={() => setView(b)}>👁 השאלות</button>
              <button type="button" className="ui-btn ui-btn--primary" onClick={() => onUse(structuredClone(b.quiz))}>שימוש בחידון</button>
            </div>
          </li>
        ))}
        {!rows.length && <li className="qb__none">אין חידון שמתאים לסינון. נסו להסיר אחד מהם.</li>}
      </ul>
    </section>
  )
}

function Tags({ b }: { b: BankItem }) {
  return (
    <span className="qb__tags">
      {b.challenge && <i className="qb__tag qb__tag--hot">🔥 אתגר</i>}
      <i className={`qb__tag qb__tag--${b.level}`}>{LEVEL_LABEL[b.level]}</i>
      <i className="qb__tag">❓ {b.quiz.questions.length} שאלות</i>
      <i className="qb__tag">👥 {AGE_LABEL[b.age]}</i>
    </span>
  )
}

function Preview({ b, onBack, onUse }: { b: BankItem; onBack: () => void; onUse: () => void }) {
  const q = b.quiz
  const mins = Math.max(1, Math.round(q.questions.reduce((s, x) => s + x.timeSec + 12, 0) / 60))
  return (
    <section className="qb__page qb__pv">
      <header className="qb__head">
        <button type="button" className="qb__back" onClick={onBack}>→ חזרה למאגר</button>
        <div className="qb__pvh"><span className="qb__em qb__em--big" aria-hidden="true">{q.coverEmoji}</span><div><h2>{q.title}</h2><p>{q.description}</p><Tags b={b} /><small className="qb__dur">⏱ בערך {mins} דקות משחק · {b.topic}</small></div></div>
      </header>
      <ol className="qb__qs">
        {q.questions.map((x, i) => (
          <li key={x.id} className="qb__q">
            <div className="qb__qh"><span className="qb__n num">{i + 1}</span><b>{x.emoji ? `${x.emoji} ` : ''}{x.text}</b></div>
            <div className="qb__qm"><span>⏱ {x.timeSec} שנ׳</span>{x.points === 'double' && <span className="qb__x2">×2 נקודות</span>}{x.kind === 'multi' && <span>כמה תשובות נכונות</span>}{x.kind === 'truefalse' && <span>נכון / לא נכון</span>}</div>
            {x.options && <ul className={`qb__opts${x.options.length === 2 ? ' is-two' : ''}`}>{x.options.map((o) => <li key={o.id} className={x.correct.includes(o.id) ? 'is-right' : ''}>{o.text}{x.correct.includes(o.id) && <span aria-label="תשובה נכונה"> ✓</span>}</li>)}</ul>}
            {x.explanation && <p className="qb__ex">💡 {x.explanation}</p>}
          </li>
        ))}
      </ol>
      <div className="qb__bar">
        <button type="button" className="ui-btn ui-btn--primary" onClick={onUse}>שימוש בחידון הזה</button>
        <button type="button" className="ui-btn ui-btn--ghost" onClick={onBack}>חזרה למאגר</button>
      </div>
    </section>
  )
}

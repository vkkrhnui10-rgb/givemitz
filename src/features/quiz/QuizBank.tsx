/** The ready-quiz library: filter by age, level and topic, preview the questions, then use one as a starting point. */
import { useMemo, useState } from 'react'
import { Modal } from '../../components/ui/kit'
import { AGE_LABEL, BANK, LEVEL_LABEL, type Age, type BankItem, type Level } from './bank'
import type { Quiz } from './engine'
import './bank.css'

export function QuizBank({ onUse }: { onUse: (q: Omit<Quiz, 'id' | 'campaignId' | 'version' | 'updatedAt'>) => void }) {
  const [open, setOpen] = useState(false)
  const [age, setAge] = useState<Age | ''>('')
  const [level, setLevel] = useState<Level | ''>('')
  const [topic, setTopic] = useState('')
  const [view, setView] = useState<BankItem | null>(null)
  const topics = useMemo(() => [...new Set(BANK.map((b) => b.topic))], [])
  const rows = BANK.filter((b) => (!age || b.age === age || b.age === 'all') && (!level || b.level === level) && (!topic || b.topic === topic))
  const chip = <T extends string>(cur: T | '', set: (v: T | '') => void, v: T, l: string) => <button type="button" key={v} aria-pressed={cur === v} className={`qb__chip${cur === v ? ' is-on' : ''}`} onClick={() => set(cur === v ? '' : v)}>{l}</button>
  return (
    <>
      <button type="button" className="ui-btn ui-btn--ghost" onClick={() => setOpen(true)}>📚 מאגר חידונים מוכנים ({BANK.length})</button>
      {open && (
        <Modal open title="מאגר חידונים מוכנים" onClose={() => { setOpen(false); setView(null) }}>
          {view ? (
            <div className="qb__view">
              <h3>{view.quiz.coverEmoji} {view.quiz.title}</h3>
              <p className="qb__meta">{AGE_LABEL[view.age]} · {LEVEL_LABEL[view.level]} · {view.topic} · {view.quiz.questions.length} שאלות</p>
              <ol>{view.quiz.questions.map((q) => <li key={q.id}><b>{q.text}</b><ul>{q.options?.map((o) => <li key={o.id} className={q.correct.includes(o.id) ? 'is-right' : ''}>{o.text}{q.correct.includes(o.id) ? ' ✓' : ''}</li>)}</ul></li>)}</ol>
              <div className="qb__acts"><button type="button" className="ui-btn ui-btn--primary" onClick={() => { onUse(structuredClone(view.quiz)); setOpen(false); setView(null) }}>להשתמש בחידון הזה</button><button type="button" className="ui-btn ui-btn--ghost" onClick={() => setView(null)}>חזרה למאגר</button></div>
            </div>
          ) : (
            <div className="qb">
              <div className="qb__f"><b>גיל</b>{(Object.keys(AGE_LABEL) as Age[]).filter((a) => a !== 'all').map((a) => chip(age, setAge, a, AGE_LABEL[a]))}</div>
              <div className="qb__f"><b>רמה</b>{(Object.keys(LEVEL_LABEL) as Level[]).map((a) => chip(level, setLevel, a, LEVEL_LABEL[a]))}</div>
              <div className="qb__f"><b>נושא</b>{topics.map((t) => chip(topic, setTopic, t, t))}</div>
              <ul className="qb__list">
                {rows.map((b) => (
                  <li key={b.id} className="qb__card">
                    <span className="qb__em" aria-hidden="true">{b.quiz.coverEmoji}</span>
                    <div><b>{b.quiz.title}</b><small>{b.quiz.description}</small><small>{AGE_LABEL[b.age]} · {LEVEL_LABEL[b.level]} · {b.quiz.questions.length} שאלות</small></div>
                    <div className="qb__btns"><button type="button" className="ui-btn ui-btn--ghost" onClick={() => setView(b)}>👁 צפייה</button><button type="button" className="ui-btn ui-btn--primary" onClick={() => { onUse(structuredClone(b.quiz)); setOpen(false) }}>שימוש</button></div>
                  </li>
                ))}
                {!rows.length && <li>אין חידון שמתאים למסננים. נסו להסיר אחד.</li>}
              </ul>
            </div>
          )}
        </Modal>
      )}
    </>
  )
}

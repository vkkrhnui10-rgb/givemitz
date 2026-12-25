/**
 * "Add questions": the fast ways to fill a quiz. Paste text from anywhere and see the questions at once, pick single questions
 * out of the ready library, reuse the ones you saved, or open a CSV file.
 */
import { count } from '../../lib/count'
import { useMemo, useState } from 'react'
import { Check, ClipboardCopy, Plus, Search, Trash2 } from 'lucide-react'
import { Btn, Modal, Seg, copyText, useToast } from '../../components/ui/kit'
import { BANK } from './bank'
import { qid, type Question } from './engine'
import { aiRequest, isEmptyQuestion, questionsFromText } from './studio'
import { questionsFromCsv } from './csv'

const MINE = 'givemitz:quiz:bank:v1'
const readMine = (): Question[] => { try { return JSON.parse(localStorage.getItem(MINE) || '[]') } catch { return [] } }
const writeMine = (q: Question[]) => { try { localStorage.setItem(MINE, JSON.stringify(q.slice(0, 200))) } catch { /* full or private */ } }
export const keepQuestion = (q: Question) => writeMine([{ ...q }, ...readMine().filter((x) => x.text !== q.text)])
const ALL = BANK.flatMap((b) => b.quiz.questions.map((q) => ({ q, from: b.quiz.title, topic: b.topic })))
const answerOf = (q: Question) => q.options.filter((o) => q.correct.includes(o.id)).map((o) => o.text).join(', ')
export type AddTab = 'paste' | 'bank' | 'mine'

export function AddQuestions({ tab: first, room, onAdd, onClose }: { tab: AddTab; room: number; onAdd: (q: Question[]) => void; onClose: () => void }) {
  const [tab, setTab] = useState<AddTab>(first)
  return (
    <Modal open onClose={onClose} title="הוספת שאלות" width={760}>
      <div className="qa">
        <Seg<AddTab> label="מאיפה" value={tab} onChange={setTab} items={[{ id: 'paste', label: 'הדבקת טקסט' }, { id: 'bank', label: 'מהמאגר המוכן' }, { id: 'mine', label: 'ששמרתי' }]} />
        {tab === 'paste' && <Paste room={room} onAdd={onAdd} />}
        {tab === 'bank' && <Pick rows={ALL} room={room} onAdd={onAdd} />}
        {tab === 'mine' && <Mine room={room} onAdd={onAdd} />}
      </div>
    </Modal>
  )
}

const EXAMPLE = `1. מהי בירת ישראל?
א. חיפה
ב. ירושלים
ג. אילת
תשובה: ב

2. בחנוכה מדליקים נרות (נכון)`

function Paste({ room, onAdd }: { room: number; onAdd: (q: Question[]) => void }) {
  const toast = useToast()
  const [text, setText] = useState('')
  const [topic, setTopic] = useState('')
  const [who, setWho] = useState('ילדים בגיל 10–12')
  const [n, setN] = useState(10)
  const found = useMemo(() => questionsFromText(text).filter((q) => !isEmptyQuestion(q)), [text])
  const open = found.filter((q) => !q.correct.length || q.options.some((o) => !o.text.trim())).length
  const take = found.slice(0, room)
  const file = async (f: File) => { const t = await f.text(), r = questionsFromCsv(t); setText(r.questions.length ? r.questions.map(asText).join('\n\n') : t) }
  return (
    <div className="qa__paste">
      <label className="qa__l" htmlFor="qa-text">הדביקו שאלות מ-Word, מוואטסאפ, מאקסל או מצ׳אט AI. אנחנו נסדר אותן לבד.</label>
      <textarea id="qa-text" value={text} rows={8} onChange={(e) => setText(e.target.value)} placeholder={EXAMPLE} />
      <div className="qa__row">
        <label className="ui-btn ui-btn--ghost ui-btn--sm">מקובץ CSV<input type="file" className="sr-only" accept=".csv,.txt,text/csv,text/plain" onChange={(e) => { const f = e.target.files?.[0]; if (f) void file(f); e.target.value = '' }} /></label>
        <span className="qa__hint">התשובה הנכונה: כוכבית לידה, או שורה "תשובה: ב".</span>
      </div>
      <details className="qa__ai">
        <summary>✨ אין לכם שאלות? תנו ל-AI לכתוב</summary>
        <div className="qa__aibox">
          <label>נושא<input value={topic} maxLength={80} onChange={(e) => setTopic(e.target.value)} placeholder="למשל: פרשת השבוע" /></label>
          <label>למי<input value={who} maxLength={60} onChange={(e) => setWho(e.target.value)} /></label>
          <label>כמה<select value={n} onChange={(e) => setN(Number(e.target.value))}>{[5, 10, 15, 20].map((x) => <option key={x}>{x}</option>)}</select></label>
          <Btn size="sm" variant="dark" onClick={() => void copyText(aiRequest(topic, who, n)).then((ok) => ok ? toast('הבקשה הועתקה. הדביקו אותה בצ׳אט AI, ואת התשובה כאן.') : toast('ההעתקה נחסמה בדפדפן.', 'err'))}><ClipboardCopy /> העתקת הבקשה</Btn>
          <p className="qa__hint">מדביקים אותה ב-Claude, ב-ChatGPT או בכל צ׳אט אחר, ואת מה שחוזר מדביקים למעלה. כדאי לעבור על התשובות: גם AI טועה.</p>
        </div>
      </details>
      <div className="qa__found" role="status">
        {text.trim() && !found.length && <p>לא מצאנו כאן שאלות. כתבו כל שאלה בשורה, ומתחתיה את התשובות.</p>}
        {found.length > 0 && <p><b>{found.length === 1 ? 'נמצאה שאלה אחת' : `נמצאו ${found.length} שאלות`}</b>{open > 0 && <span> · ב-{open} צריך עוד לסמן תשובה נכונה</span>}{found.length > room && <span> · יש מקום לעוד {room}</span>}</p>}
      </div>
      {found.length > 0 && <ol className="qa__list">{take.slice(0, 60).map((q) => <li key={q.id} className={q.correct.length ? '' : 'is-open'}><b>{q.text}</b><span>{q.options.map((o) => <i key={o.id} className={q.correct.includes(o.id) ? 'is-ok' : ''}>{q.correct.includes(o.id) ? '✓ ' : ''}{o.text || '…'}</i>)}</span></li>)}</ol>}
      <div className="qa__foot"><Btn block disabled={!take.length} onClick={() => onAdd(take)}><Plus /> {take.length === 1 ? 'הוספת השאלה' : take.length ? `הוספת ${take.length} שאלות` : 'הוספה לחידון'}</Btn></div>
    </div>
  )
}
const asText = (q: Question) => [q.text, ...q.options.map((o) => `${q.correct.includes(o.id) ? '* ' : '- '}${o.text}`), `זמן: ${q.timeSec}`, ...(q.explanation ? [`הסבר: ${q.explanation}`] : [])].join('\n')

type Row = { q: Question; from: string; topic?: string }
function Pick({ rows, room, onAdd, onDrop }: { rows: Row[]; room: number; onAdd: (q: Question[]) => void; onDrop?: (q: Question) => void }) {
  const [find, setFind] = useState('')
  const [topic, setTopic] = useState('')
  const [on, setOn] = useState<Question[]>([])
  const topics = useMemo(() => [...new Set(rows.map((r) => r.topic).filter(Boolean))] as string[], [rows])
  const words = find.trim().split(/\s+/).filter(Boolean)
  const shown = rows.filter((r) => (!topic || r.topic === topic) && words.every((w) => `${r.q.text} ${r.from} ${r.topic ?? ''} ${r.q.options.map((o) => o.text).join(' ')}`.includes(w)))
  const toggle = (q: Question) => setOn((l) => l.includes(q) ? l.filter((x) => x !== q) : l.length < room ? [...l, q] : l)
  return (
    <div className="qa__pick">
      <div className="qa__find"><Search aria-hidden="true" /><input type="search" value={find} onChange={(e) => setFind(e.target.value)} placeholder="חיפוש שאלה, נושא או תשובה" aria-label="חיפוש שאלה" /></div>
      {topics.length > 1 && <div className="qa__topics" role="group" aria-label="נושא">{topics.map((t) => <button key={t} type="button" aria-pressed={topic === t} onClick={() => setTopic(topic === t ? '' : t)}>{t}</button>)}</div>}
      <p className="qa__hint" role="status">{count(shown.length, 'שאלה אחת', 'שאלות')}</p>
      <ul className="qa__bank">
        {shown.slice(0, 80).map((r, i) => {
          const sel = on.includes(r.q)
          return <li key={r.q.id + i}>
            <button type="button" aria-pressed={sel} onClick={() => toggle(r.q)}><span className="qa__tick" aria-hidden="true">{sel && <Check />}</span><span><b>{r.q.emoji} {r.q.text}</b><small>{answerOf(r.q)}{r.from && ` · ${r.from}`}</small></span></button>
            {onDrop && <button type="button" className="qa__drop" aria-label={`הסרה: ${r.q.text}`} onClick={() => { setOn(on.filter((x) => x !== r.q)); onDrop(r.q) }}><Trash2 /></button>}
          </li>
        })}
      </ul>
      {shown.length > 80 && <p className="qa__hint">מוצגות 80 הראשונות. חפשו כדי לדייק.</p>}
      <div className="qa__foot"><Btn block disabled={!on.length} onClick={() => onAdd(on.map((q) => ({ ...structuredClone(q), id: qid() })))}><Plus /> {on.length ? `הוספת ${on.length === 1 ? 'שאלה אחת' : `${on.length} שאלות`}` : 'בחרו שאלות'}</Btn></div>
    </div>
  )
}
function Mine({ room, onAdd }: { room: number; onAdd: (q: Question[]) => void }) {
  const [l, setL] = useState(readMine)
  const rows = useMemo(() => l.map((q) => ({ q, from: '' })), [l])
  if (!l.length) return <p className="qa__none">עוד לא שמרתם שאלות. בעורך, בתפריט של כל שאלה, בוחרים "שמירה לפעם הבאה". הן נשמרות במכשיר הזה.</p>
  return <Pick rows={rows} room={room} onAdd={onAdd} onDrop={(q) => { const n = l.filter((x) => x !== q); setL(n); writeMine(n) }} />
}

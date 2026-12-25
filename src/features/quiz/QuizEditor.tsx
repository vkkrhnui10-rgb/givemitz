/**
 * The quiz editor: a full screen where the question looks the way the audience will see it, and is edited right there.
 * Click the text and type, tap ✓ on the right answer, Enter moves on. A strip of all questions shows what is missing.
 * Everything saves by itself, every change can be undone, and an unsaved draft survives a closed tab.
 */
import { count } from '../../lib/count'
import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent as RKey, type PointerEvent as RPointer } from 'react'
import { createPortal } from 'react-dom'
import { ArrowRight, BookmarkPlus, Bot, Check, ChevronLeft, ChevronRight, ClipboardPaste, Copy, Library, Lightbulb, Minus, Play, Plus, Redo2, Settings2, Star, Trash2, TriangleAlert, Undo2, X } from 'lucide-react'
import type { QuizApi } from '../../api/quiz'
import type { Campaign } from '../../domain/app'
import { RejectedError } from '../../api/contracts'
import { Btn, Seg, useToast } from '../../components/ui/kit'
import { useFocusTrap } from '../../components/ui/useFocusTrap'
import { LIMITS, newQuestion, qid, type PointsKind, type Question, type QuestionKind, type Quiz } from './engine'
import { TIMES, addOption, dropOption, isEmptyQuestion, isPristine, issues, markCorrect, minutes, moved, safeText, setKind, trimOptions, type Draft } from './studio'
import { AddQuestions, keepQuestion, type AddTab } from './AddQuestions'
import { QuizSettings } from './QuizSettings'
import { Menu } from './parts'
import { SHAPES, SHAPE_NAME } from './ui'
import { quizErr } from './text'
import './editor.css'

const EMOJI = '🎯 🧠 ⭐ 🏆 🎉 🔥 💡 ❓ 📚 🎵 🎲 🧩 ⚽ 🏀 🚀 🌍 🗺️ 🏔️ 🌊 🌳 🌸 ☀️ 🌙 ❄️ 🐾 🦁 🐘 🐬 🦉 🍎 🍕 🎂 🍯 🕎 🕯️ 🍷 📜 ✡️ 🇮🇱 🏛️ ⏰ 🔢 🔬 💻 🎨 ❤️ 🤝 🛡️'.split(' ')
const backupKey = (cid: string) => `givemitz:quiz:draft:v1:${cid}`
export const readBackup = (cid: string): Draft | null => { try { const d = JSON.parse(localStorage.getItem(backupKey(cid)) || 'null') as Draft | null; return d && Array.isArray(d.questions) && d.questions.length && d.settings ? d : null } catch { return null } }
export const dropBackup = (cid: string) => { try { localStorage.removeItem(backupKey(cid)) } catch { /* private window */ } }
const writeBackup = (cid: string, d: Draft) => { try { localStorage.setItem(backupKey(cid), JSON.stringify(d)) } catch { /* full */ } }
const coarse = () => typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches

type Hist = { past: Draft[]; now: Draft; next: Draft[] }
type Save = 'saved' | 'dirty' | 'saving' | 'error' | 'conflict' | 'new'

export function QuizEditor({ qa, c, draft, onClose, onPlay }: { qa: QuizApi; c: Campaign; draft: Draft; onClose: () => void; onPlay: (q: Quiz, practice: boolean) => Promise<void> }) {
  const toast = useToast()
  const [h, setH] = useState<Hist>({ past: [], now: draft, next: [] })
  const d = h.now
  const [at, setAt] = useState(0)
  const [sheet, setSheet] = useState<'' | 'settings' | AddTab>('')
  const [save, setSave] = useState<Save>(draft.id ? 'saved' : 'new')
  const [playing, setPlaying] = useState<'' | 'live' | 'practice'>('')
  const [emojiFor, setEmojiFor] = useState<'' | 'quiz' | 'question'>('')
  const [sending, setSending] = useState(false)
  const file = useRef<HTMLInputElement>(null)
  const root = useRef<HTMLDivElement>(null)
  const i = Math.min(at, d.questions.length - 1)
  const q = d.questions[i]
  const iss = useMemo(() => issues({ ...d, questions: d.questions.map(trimOptions) }), [d])

  // ---- changes and undo: typing in the same place within a second is one step back
  const last = useRef({ k: '', t: 0 })
  const change = useCallback((fn: (x: Draft) => Draft, key = '') => {
    const t = Date.now(), join = !!key && key === last.current.k && t - last.current.t < 1200
    last.current = { k: key, t }
    setH((x) => { const n = fn(x.now); return n === x.now ? x : { past: join && x.past.length ? x.past : [...x.past.slice(-99), x.now], now: n, next: [] } })
  }, [])
  const set = useCallback((p: Partial<Draft>, key = Object.keys(p).join()) => change((x) => ({ ...x, ...p }), key), [change])
  const setQ = (fn: (x: Question) => Question, key = '') => { const id = q.id; change((x) => ({ ...x, questions: x.questions.map((y) => (y.id === id ? fn(y) : y)) }), key && `${id}:${key}`) }
  const upload = async (f: File | undefined) => {
    if (!f || !qa.uploadImage) return
    const id = q.id // the picture belongs to the question it was picked for, also after moving on
    setSending(true)
    try { const url = await qa.uploadImage(c.id, f); change((x) => ({ ...x, questions: x.questions.map((y) => (y.id === id ? { ...y, image: { url, alt: '' } } : y)) })) }
    catch (e) { toast(quizErr(e), 'err') } finally { setSending(false); if (file.current) file.current.value = '' }
  }
  const undo = () => { last.current.k = ''; setH((x) => x.past.length ? { past: x.past.slice(0, -1), now: x.past[x.past.length - 1], next: [x.now, ...x.next] } : x) }
  const redo = () => { last.current.k = ''; setH((x) => x.next.length ? { past: [...x.past, x.now], now: x.next[0], next: x.next.slice(1) } : x) }

  // ---- saving: one request at a time; what was typed meanwhile goes in the next one
  const meta = useRef({ id: draft.id, version: draft.version })
  const doc = useRef(d); doc.current = d
  const savedDoc = useRef<Draft | null>(draft.id ? draft : null)
  const saved = useRef<Quiz | null>(null)
  const running = useRef<Promise<Quiz | null> | null>(null)
  const alive = useRef(true)
  const flush = useCallback((): Promise<Quiz | null> => {
    if (running.current) return running.current.then((r) => (doc.current === savedDoc.current ? r : flush()), () => null)
    const x = doc.current
    if (x === savedDoc.current || isPristine({ ...x, id: meta.current.id })) return Promise.resolve(saved.current)
    setSave('saving')
    const body: Draft = { ...x, ...meta.current, title: x.title.trim() || 'חידון חדש', coverEmoji: x.coverEmoji || '🎯', questions: x.questions.map(trimOptions) }
    const p = qa.save(c.id, body).then((r) => {
      meta.current = { id: r.id, version: r.version }; savedDoc.current = x; saved.current = r
      if (doc.current === x) { dropBackup(c.id); setSave('saved') } else setSave('dirty')
      return r
    }, (e) => { setSave(e instanceof RejectedError && e.code === 'VERSION' ? 'conflict' : 'error'); throw e }).finally(() => { running.current = null })
    running.current = p
    return p
  }, [qa, c.id])
  useEffect(() => {
    if (d === savedDoc.current || d === draft || isPristine({ ...d, id: meta.current.id })) { if (d === savedDoc.current) setSave('saved'); return }
    writeBackup(c.id, { ...d, ...meta.current })
    setSave((s) => (s === 'saving' || s === 'conflict' ? s : 'dirty'))
    const t = setTimeout(() => { if (alive.current) void flush().catch(() => {}) }, 1200)
    return () => clearTimeout(t)
  }, [d, draft, c.id, flush])
  // a failed save is tried again by itself, also when the connection returns
  useEffect(() => {
    if (save !== 'error') return
    const again = () => void flush().catch(() => {})
    const t = setTimeout(again, 8000)
    window.addEventListener('online', again)
    return () => { clearTimeout(t); window.removeEventListener('online', again) }
  }, [save, flush])
  useEffect(() => {
    alive.current = true
    const stay = (e: BeforeUnloadEvent) => { if (doc.current !== savedDoc.current && !isPristine({ ...doc.current, id: meta.current.id })) e.preventDefault() }
    window.addEventListener('beforeunload', stay)
    return () => { alive.current = false; window.removeEventListener('beforeunload', stay) }
  }, [])

  // ---- closing: also with the phone's Back button (one history step that belongs to the editor)
  const closeRef = useRef(onClose); closeRef.current = onClose
  const leaving = useRef(false)
  const leave = useCallback(async () => {
    if (leaving.current) return
    leaving.current = true
    try { await flush() } catch { /* the draft stays on this device and the list offers it */ }
    closeRef.current()
  }, [flush])
  useEffect(() => {
    const mark = { ...(history.state ?? {}), gmQuizEditor: true }
    if (!history.state?.gmQuizEditor) history.pushState(mark, '')
    const pop = () => void leave()
    window.addEventListener('popstate', pop)
    const html = document.documentElement, was = html.style.overflow
    html.style.overflow = 'hidden'
    return () => { window.removeEventListener('popstate', pop); html.style.overflow = was }
  }, [leave])
  const back = () => { if (history.state?.gmQuizEditor) history.back(); else void leave() }

  // ---- moving around
  const focusSoon = (sel: string) => setTimeout(() => root.current?.querySelector<HTMLElement>(sel)?.focus({ preventScroll: coarse() }), 30)
  const goTo = (n: number, focus = !coarse()) => { setAt(Math.max(0, Math.min(n, d.questions.length - 1))); setEmojiFor(''); if (focus) focusSoon('#qe-q') }
  const insert = (qs: Question[], where = i + 1) => {
    const room = LIMITS.questions - d.questions.length
    if (room <= 0) { toast(`אפשר עד ${LIMITS.questions} שאלות בחידון.`, 'info'); return }
    // the single blank question a new quiz starts with makes way for real ones
    const lone = d.questions.length === 1 && isEmptyQuestion(d.questions[0]) && !qs.some(isEmptyQuestion)
    change((x) => ({ ...x, questions: lone ? qs.slice(0, LIMITS.questions) : [...x.questions.slice(0, where), ...qs.slice(0, room), ...x.questions.slice(where)] }))
    setAt(lone ? 0 : where); setSheet(''); setEmojiFor('')
  }
  const addNew = (k: QuestionKind = 'single') => { insert([{ ...newQuestion(k), timeSec: k === q.kind ? q.timeSec : k === 'truefalse' ? 15 : 20 }]); focusSoon('#qe-q') }
  const remove = () => {
    if (d.questions.length === 1) change((x) => ({ ...x, questions: [newQuestion()] }))
    else { change((x) => ({ ...x, questions: x.questions.filter((y) => y.id !== q.id) })); setAt(Math.max(0, i - (i === d.questions.length - 1 ? 1 : 0))) }
    toast('השאלה נמחקה. אפשר להחזיר אותה עם "ביטול פעולה".', 'info')
  }
  const move = (from: number, to: number) => { if (to < 0 || to >= d.questions.length || from === to) return; change((x) => ({ ...x, questions: moved(x.questions, from, to) }), 'move'); setAt(to) }
  const duplicate = () => insert([{ ...structuredClone(q), id: qid() }])

  const play = async (practice: boolean) => {
    if (iss.count) { showFirst(); return }
    setPlaying(practice ? 'practice' : 'live')
    try {
      const r = await flush()
      const z = r ?? ({ ...d, ...meta.current } as Quiz)
      if (!z.id) throw new RejectedError('NOT_FOUND')
      await onPlay(z, practice)
    } catch (e) { toast(quizErr(e), 'err') } finally { if (alive.current) setPlaying('') }
  }
  const showFirst = () => {
    if (iss.first >= 0) { goTo(iss.first); toast(`שאלה ${iss.first + 1}: ${iss.byQ[iss.first][0]}`, 'info') }
    else if (!d.title.trim()) { focusSoon('#qe-title'); toast('תנו שם לחידון.', 'info') }
    else { setSheet('settings'); toast(iss.general[0], 'info') }
  }

  // the strip follows the open question, and a new question starts from its top
  useEffect(() => {
    const el = root.current
    el?.querySelector('.qe__rail li.is-on')?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' })
    el?.querySelector('.qe__work')?.scrollTo?.({ top: 0 })
  }, [q.id, d.questions.length])

  const keys = useRef<(e: KeyboardEvent) => void>(() => {})
  keys.current = (e) => {
    if (sheet) return
    const cmd = e.ctrlKey || e.metaKey
    if (cmd && e.code === 'KeyZ') { e.preventDefault(); if (e.shiftKey) redo(); else undo() }
    else if (cmd && e.code === 'KeyY') { e.preventDefault(); redo() }
    else if (cmd && e.code === 'KeyS') { e.preventDefault(); void flush().catch((x) => toast(quizErr(x), 'err')) }
    else if (cmd && e.key === 'Enter') { e.preventDefault(); addNew() }
    else if (e.altKey && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) { e.preventDefault(); goTo(i + (e.key === 'ArrowDown' ? 1 : -1)) }
    else if (e.altKey && /^Digit[1-6]$/.test(e.code)) { const o = q.options[Number(e.code.slice(5)) - 1]; if (o) { e.preventDefault(); setQ((x) => markCorrect(x, o.id)) } }
  }
  useEffect(() => { const on = (e: KeyboardEvent) => keys.current(e); window.addEventListener('keydown', on); return () => window.removeEventListener('keydown', on) }, [])
  useFocusTrap(root, !sheet, { onEscape: () => { if (emojiFor) setEmojiFor('') }, initial: () => coarse() ? root.current : root.current?.querySelector<HTMLElement>(d.title ? '#qe-q' : '#qe-title') })

  // Enter: question → first answer → next answer → next question (or a new one)
  const enterFrom = (e: RKey, k: number) => {
    if (e.key !== 'Enter' || e.shiftKey || e.ctrlKey || e.metaKey || e.nativeEvent.isComposing) return
    e.preventDefault()
    if (k + 1 < q.options.length && q.kind !== 'truefalse') focusSoon(`#qe-o${k + 1}`)
    else if (i + 1 < d.questions.length) goTo(i + 1, true)
    else if (!isEmptyQuestion(q)) addNew()
  }
  /** Several lines pasted into one box are answers (or whole questions), not one long line. */
  const pasteInto = (e: React.ClipboardEvent, k: number) => {
    const lines = e.clipboardData.getData('text').split(/\r?\n|\t/).map((x) => x.trim()).filter(Boolean)
    if (lines.length < 2 || q.kind === 'truefalse') return
    e.preventDefault()
    setQ((x) => {
      let y = k < 0 ? { ...x, text: safeText(lines[0], LIMITS.question) } : x
      const rest = (k < 0 ? lines.slice(1) : lines).slice(0, LIMITS.maxOptions - Math.max(k, 0))
      while (y.options.length < Math.max(k, 0) + rest.length) y = addOption(y)
      return { ...y, options: y.options.map((o, j) => { const t = rest[j - Math.max(k, 0)]; return t === undefined ? o : { ...o, text: safeText(t.replace(/^\(?(?:[א-ו]|[a-f]|\d)['׳]?[).:]\s*/i, ''), LIMITS.option) } }) }
    })
  }

  const rail = useReorder(move)
  const word: Record<Save, string> = { saved: 'נשמר', dirty: 'שומרים…', saving: 'שומרים…', error: 'לא נשמר. ננסה שוב', conflict: 'נערך במקום אחר', new: 'טיוטה חדשה' }
  const missing = iss.byQ[i] ?? []
  const tIdx = TIMES.findIndex((t) => t >= q.timeSec)

  return createPortal(
    <div className="qe" ref={root} role="dialog" aria-modal="true" aria-label="עורך החידון" tabIndex={-1} dir="rtl">
      <header className="qe__top">
        <button type="button" className="qe__ic" onClick={back} aria-label="שמירה וחזרה לחידונים"><ArrowRight /></button>
        <button type="button" className="qe__cover" aria-label="סמל החידון" aria-expanded={emojiFor === 'quiz'} onClick={() => setEmojiFor(emojiFor === 'quiz' ? '' : 'quiz')}>{d.coverEmoji || '🎯'}</button>
        <div className="qe__name">
          <input id="qe-title" aria-label="שם החידון" value={d.title} maxLength={LIMITS.title} placeholder="שם החידון" onChange={(e) => set({ title: safeText(e.target.value, LIMITS.title) })} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); focusSoon('#qe-q') } }} />
          <span className={`qe__save is-${save}`} role="status">{save === 'saved' && <Check />}{word[save]}{save === 'conflict' && <button type="button" onClick={() => { meta.current = { id: undefined, version: undefined }; void flush().then(() => toast('נשמר כחידון נפרד.'), (e) => toast(quizErr(e), 'err')) }}>לשמור כעותק</button>}</span>
        </div>
        <div className="qe__hist">
          <button type="button" className="qe__ic" onClick={undo} disabled={!h.past.length} aria-label="ביטול פעולה" title="ביטול פעולה (Ctrl+Z)"><Undo2 /></button>
          <button type="button" className="qe__ic" onClick={redo} disabled={!h.next.length} aria-label="החזרת פעולה" title="החזרת פעולה (Ctrl+Y)"><Redo2 /></button>
        </div>
        <button type="button" className="qe__ic qe__gear" onClick={() => setSheet('settings')} aria-label="הגדרות החידון"><Settings2 /><span>הגדרות</span></button>
        <Btn variant="ghost" className="qe__try" busy={playing === 'practice'} disabled={!!playing} onClick={() => void play(true)} title="משחק ניסיון לבד, עם משתתפים מדומים"><Bot /> ניסיון</Btn>
        <Btn className="qe__play" busy={playing === 'live'} disabled={!!playing} onClick={() => void play(false)}><Play /> הפעלה</Btn>
      </header>
      {emojiFor === 'quiz' && <EmojiPick onPick={(e) => { set({ coverEmoji: e || '🎯' }); setEmojiFor('') }} />}

      <div className="qe__body">
        <nav className="qe__rail" aria-label="שאלות">
          <ol ref={rail.ref} onPointerDown={rail.down}>
            {d.questions.map((x, n) => (
              <li key={x.id} className={n === i ? 'is-on' : ''}>
                <button type="button" aria-current={n === i ? 'true' : undefined} onClick={() => { if (!rail.dragged()) goTo(n) }}>
                  <b className="num"><span className="sr-only">שאלה </span>{n + 1}</b>
                  <span className="qe__th"><span>{x.emoji} {x.text || 'שאלה חדשה'}</span><i aria-hidden="true">{x.options.map((o, k) => <em key={o.id} className={`qz-tile--${k + 1}${x.correct.includes(o.id) ? ' is-ok' : ''}`} />)}</i></span>
                  {!!iss.byQ[n]?.length && <span className="qe__dot"><span className="sr-only">חסר משהו</span></span>}
                </button>
              </li>
            ))}
          </ol>
          <div className="qe__adds">
            <button type="button" className="qe__add" onClick={() => addNew()}><Plus /><span>שאלה</span></button>
            <Menu up label="עוד דרכים להוסיף" className="qe__addmore" items={[
              { label: 'הדבקת שאלות', note: 'מ-Word, מוואטסאפ, מאקסל או מ-AI', icon: <ClipboardPaste />, run: () => setSheet('paste') },
              { label: 'מהמאגר המוכן', note: 'לבחור שאלות בודדות', icon: <Library />, run: () => setSheet('bank') },
              { label: 'ששמרתי', icon: <Star />, run: () => setSheet('mine') },
              { label: 'שאלת נכון / לא נכון', icon: <Check />, run: () => addNew('truefalse') },
            ]} />
          </div>
        </nav>

        <main className="qe__work">
          <div className="qe__canvas qz-stage" data-theme={d.settings.theme} key={q.id}>
            <div className="qe__meta">
              <span className="qz-pill num">{i + 1}/{d.questions.length}</span>
              <button type="button" className="qe__emo" aria-expanded={emojiFor === 'question'} onClick={() => setEmojiFor(emojiFor === 'question' ? '' : 'question')}>{q.emoji ? <span className="qe__emobig">{q.emoji}</span> : '+ סמל'}</button>
              {qa.images && !q.image && <button type="button" className="qe__emo" disabled={sending} onClick={() => file.current?.click()}>{sending ? 'מעלים…' : '+ תמונה'}</button>}
              {qa.images && <input ref={file} type="file" hidden accept="image/png,image/jpeg,image/webp" aria-label="תמונה לשאלה" onChange={(e) => void upload(e.target.files?.[0])} />}
              <Menu label="פעולות על השאלה" className="qe__qmenu" items={[
                { label: 'שכפול', icon: <Copy />, run: duplicate },
                { label: 'להקדים', icon: <ChevronRight />, disabled: i === 0, run: () => move(i, i - 1) },
                { label: 'לאחר', icon: <ChevronLeft />, disabled: i === d.questions.length - 1, run: () => move(i, i + 1) },
                { label: 'שמירה לפעם הבאה', icon: <BookmarkPlus />, disabled: !q.text.trim(), run: () => { keepQuestion(trimOptions(q)); toast('נשמר אצלך, במכשיר הזה. נמצא ב"ששמרתי".') } },
                { label: 'מחיקת השאלה', icon: <Trash2 />, danger: true, run: remove },
              ]} />
            </div>
            {q.image && (
              <div className="qe__pic">
                <img src={q.image.url} alt={q.image.alt} />
                <div>
                  <label><span>מה רואים בתמונה?</span><input value={q.image.alt} maxLength={120} placeholder="למי שלא רואה את המסך" onChange={(e) => setQ((x) => ({ ...x, image: x.image && { ...x.image, alt: e.target.value } }), 'alt')} /></label>
                  <span className="qe__picacts"><button type="button" disabled={sending} onClick={() => file.current?.click()}>{sending ? 'מעלים…' : 'החלפה'}</button><button type="button" onClick={() => setQ((x) => ({ ...x, image: undefined }))}>הסרת התמונה</button></span>
                </div>
              </div>
            )}
            {emojiFor === 'question' && <EmojiPick onPick={(e) => { setQ((x) => ({ ...x, emoji: e || undefined })); setEmojiFor('') }} />}
            <Grow id="qe-q" className="qe__q" label={`שאלה ${i + 1}`} value={q.text} max={LIMITS.question} placeholder="כתבו כאן את השאלה" onChange={(v) => setQ((x) => ({ ...x, text: v }), 'text')} onKeyDown={(e) => enterFrom(e, -1)} onPaste={(e) => pasteInto(e, -1)} />
            <div className={`qe__opts${q.kind === 'truefalse' ? ' is-tf' : ''}`} role="group" aria-label="תשובות">
              {q.options.map((o, k) => {
                const ok = q.correct.includes(o.id)
                return (
                  <div key={o.id} className={`qe__opt qz-tile--${k + 1}${ok ? ' is-ok' : ''}`}>
                    <span className="qe__shape" aria-hidden="true">{SHAPES[k]}</span>
                    {q.kind === 'truefalse' ? <span className="qe__fixed">{o.text}</span>
                      : <Grow id={`qe-o${k}`} className="qe__ot" label={`תשובה ${k + 1}, ${SHAPE_NAME[k]}`} value={o.text} max={LIMITS.option} placeholder={`תשובה ${k + 1}`} onChange={(v) => setQ((x) => ({ ...x, options: x.options.map((y) => (y.id === o.id ? { ...y, text: v } : y)) }), o.id)} onKeyDown={(e) => enterFrom(e, k)} onPaste={(e) => pasteInto(e, k)} />}
                    {q.kind !== 'truefalse' && q.options.length > LIMITS.minOptions && <button type="button" className="qe__x" aria-label={`הסרת תשובה ${k + 1}`} onClick={() => setQ((x) => dropOption(x, o.id))}><X /></button>}
                    <button type="button" className="qe__ok" role={q.kind === 'multi' ? 'checkbox' : 'radio'} aria-checked={ok} aria-label={`תשובה ${k + 1} נכונה`} title="סימון כתשובה הנכונה" onClick={() => setQ((x) => markCorrect(x, o.id))}><Check /></button>
                  </div>
                )
              })}
              {q.kind !== 'truefalse' && q.options.length < LIMITS.maxOptions && <button type="button" className="qe__addopt" onClick={() => { setQ(addOption); focusSoon(`#qe-o${q.options.length}`) }}><Plus /> תשובה</button>}
            </div>
            <p className={`qe__need${missing.length ? '' : ' is-ok'}`} role="status">{!missing.length ? <><Check /> השאלה מוכנה</> : isEmptyQuestion(q) ? <>כתבו שאלה ותשובות, וסמנו <Check /> ליד הנכונה</> : <><TriangleAlert /> {missing.join(' ')}</>}</p>
          </div>

          <div className="qe__tools">
            <div className="qe__tool"><b id="qe-kind">סוג</b><Seg<QuestionKind> label="סוג שאלה" value={q.kind} onChange={(k) => setQ((x) => setKind(x, k))} items={[{ id: 'single', label: 'אחת נכונה' }, { id: 'multi', label: 'כמה נכונות' }, { id: 'truefalse', label: 'נכון / לא' }]} /></div>
            <div className="qe__tool"><b>זמן</b>
              <div className="qe__step" role="group" aria-label="זמן לתשובה">
                <button type="button" aria-label="פחות זמן" disabled={tIdx === 0} onClick={() => setQ((x) => ({ ...x, timeSec: TIMES[Math.max(0, (tIdx < 0 ? TIMES.length : tIdx) - 1)] }), 'time')}><Minus /></button>
                <output className="num">{q.timeSec} שנ׳</output>
                <button type="button" aria-label="יותר זמן" disabled={q.timeSec >= LIMITS.maxTime} onClick={() => setQ((x) => ({ ...x, timeSec: TIMES.find((t) => t > x.timeSec) ?? LIMITS.maxTime }), 'time')}><Plus /></button>
              </div>
              {d.questions.length > 1 && d.questions.some((x) => x.timeSec !== q.timeSec) && <button type="button" className="qe__all" onClick={() => { change((x) => ({ ...x, questions: x.questions.map((y) => ({ ...y, timeSec: q.timeSec })) })); toast(`כל השאלות: ${q.timeSec} שניות.`) }}>לכל השאלות</button>}
            </div>
            <div className="qe__tool"><b>ניקוד</b><Seg<PointsKind> label="ניקוד השאלה" value={q.points} onChange={(p) => setQ((x) => ({ ...x, points: p }))} items={[{ id: 'standard', label: 'רגיל' }, { id: 'double', label: 'כפול' }, { id: 'none', label: 'בלי' }]} /></div>
            <label className="qe__why"><span><Lightbulb aria-hidden="true" /> הסבר שמופיע אחרי התשובה (לא חובה)</span><textarea rows={2} value={q.explanation ?? ''} maxLength={LIMITS.explanation} onChange={(e) => setQ((x) => ({ ...x, explanation: safeText(e.target.value, LIMITS.explanation) || undefined }), 'why')} /></label>
          </div>
          <p className="qe__foot">
            <button type="button" className={`qe__ready${iss.count ? '' : ' is-ok'}`} onClick={() => { if (iss.count) showFirst() }} disabled={!iss.count}>{iss.count ? <><TriangleAlert /> {iss.count === 1 ? 'נשאר דבר אחד לתקן' : `נשארו ${iss.count} דברים לתקן`}. קחו אותי לשם</> : <><Check /> החידון מוכן</>}</button>
            <span className="num">{count(d.questions.length, 'שאלה אחת', 'שאלות')}, בערך {minutes(d.questions)} דק׳</span>
            <span className="qe__keys">Enter ממשיך · <kbd>Ctrl</kbd>+<kbd>Enter</kbd> שאלה חדשה · <kbd>Alt</kbd>+<kbd>1</kbd>–<kbd>6</kbd> מסמן נכונה · <kbd>Alt</kbd>+<kbd>↑↓</kbd> בין שאלות</span>
          </p>
        </main>
      </div>

      {sheet === 'settings' && <QuizSettings d={d} set={(p) => set(p)} onClose={() => setSheet('')} />}
      {(sheet === 'paste' || sheet === 'bank' || sheet === 'mine') && <AddQuestions tab={sheet} room={LIMITS.questions - (d.questions.length === 1 && isEmptyQuestion(d.questions[0]) ? 0 : d.questions.length)} onClose={() => setSheet('')} onAdd={(qs) => { insert(qs, d.questions.length); toast(qs.length === 1 ? 'השאלה נוספה.' : `נוספו ${qs.length} שאלות.`) }} />}
    </div>, document.body)
}

/** A text box that is as tall as its text, so a long question is never hidden. */
function Grow({ id, className, label, value, max, placeholder, onChange, onKeyDown, onPaste }: { id: string; className: string; label: string; value: string; max: number; placeholder: string; onChange: (v: string) => void; onKeyDown: (e: RKey) => void; onPaste: (e: React.ClipboardEvent) => void }) {
  const el = useRef<HTMLTextAreaElement>(null)
  useEffect(() => {
    const t = el.current; if (!t) return
    const fit = () => { t.style.height = 'auto'; t.style.height = `${t.scrollHeight}px` }
    fit()
    window.addEventListener('resize', fit)
    return () => window.removeEventListener('resize', fit)
  }, [value])
  return <textarea ref={el} id={id} className={className} aria-label={label} rows={1} value={value} maxLength={max} placeholder={placeholder} enterKeyHint="next" onChange={(e) => onChange(safeText(e.target.value.replace(/\n/g, ' '), max))} onKeyDown={onKeyDown} onPaste={onPaste} />
}

function EmojiPick({ onPick }: { onPick: (e: string) => void }) {
  return <div className="qe__pick" role="group" aria-label="בחירת סמל">{EMOJI.map((e) => <button key={e} type="button" aria-label={`סמל ${e}`} onClick={() => onPick(e)}>{e}</button>)}<button type="button" className="qe__pickno" onClick={() => onPick('')}>בלי</button></div>
}

/** Dragging a question up or down with the mouse. Phones use the question's menu: there the strip itself scrolls. */
function useReorder(move: (from: number, to: number) => void) {
  const ref = useRef<HTMLOListElement>(null)
  const was = useRef(0)
  const mv = useRef(move); mv.current = move
  const down = (e: RPointer) => {
    const ol = ref.current, li = (e.target as HTMLElement).closest('li')
    if (!ol || !li || e.pointerType !== 'mouse' || e.button !== 0 || getComputedStyle(ol).flexDirection === 'row') return
    let from = [...ol.children].indexOf(li), on = false
    const y0 = e.clientY
    const go = (ev: PointerEvent) => {
      if (!on && Math.abs(ev.clientY - y0) < 6) return
      if (!on) { on = true; ol.classList.add('is-drag') }
      const rows = [...ol.children].map((x) => x.getBoundingClientRect())
      let to = rows.findIndex((r) => ev.clientY < r.bottom)
      if (to < 0) to = rows.length - 1
      // cross the middle of the neighbour before trading places, so it does not flicker
      if (to > from && ev.clientY < rows[to].top + rows[to].height / 2) to--
      if (to < from && ev.clientY > rows[to].top + rows[to].height / 2) to++
      if (to !== from) { mv.current(from, to); from = to }
    }
    const up = () => { window.removeEventListener('pointermove', go); window.removeEventListener('pointerup', up); ol.classList.remove('is-drag'); if (on) was.current = Date.now() }
    window.addEventListener('pointermove', go); window.addEventListener('pointerup', up)
  }
  return { ref, down, dragged: () => Date.now() - was.current < 60 }
}

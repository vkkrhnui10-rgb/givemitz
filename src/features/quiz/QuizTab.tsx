/**
 * Dashboard → חידונים: the owner's quizzes for this campaign. Simple first: a list, "new quiz" (blank or from a ready
 * quiz), and one button to go live. The editor shows the basics; everything else waits under "הגדרות מתקדמות".
 * A quiz is a template; every start makes a run with its own frozen questions and its own results.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Bot, Library, Play, Plus } from 'lucide-react'
import { quizFor, type QuizApi, type RunSummary } from '../../api/quiz'
import type { Campaign } from '../../domain/app'
import { go, link } from '../../lib/router'
import { Badge, Banner, Btn, DemoBadge, Empty, Modal, Skel, useToast } from '../../components/ui/kit'
import { ACTIVE, DEFAULT_SETTINGS, LIMITS, STATE_LABEL, THEMES, newQuestion, quizProblems, type Question, type QuestionKind, type Quiz, type QuizSettings, type RunReport } from './engine'
import { QuizBank } from './QuizBank'
import { SAMPLE_QUIZ } from './samples'
import { questionsFromCsv } from './csv'
import { AnswerTile, SHAPES, SHAPE_NAME, Stage } from './ui'
import { Avatar } from './avatars'
import { quizErr } from './text'
import { toCsv, downloadCsv } from '../../lib/csv'
import './tab.css'

type Draft = Omit<Quiz, 'id' | 'version' | 'updatedAt' | 'campaignId'> & { id?: string; version?: number }
const blank = (): Draft => ({ title: '', description: '', coverEmoji: '🎯', scheduledAt: null, settings: { ...DEFAULT_SETTINGS, campaign: { ...DEFAULT_SETTINGS.campaign } }, questions: [newQuestion()] })
const BANK = 'givemitz:quiz:bank:v1'
const readBank = (): Question[] => { try { return JSON.parse(localStorage.getItem(BANK) || '[]') } catch { return [] } }

export function QuizTab({ c }: { c: Campaign }) {
  const qa = quizFor(c)
  const toast = useToast()
  const [data, setData] = useState<{ quizzes: Quiz[]; runs: RunSummary[] } | null>(null)
  const [err, setErr] = useState('')
  const [edit, setEdit] = useState<Draft | null>(null)
  const [rep, setRep] = useState<RunSummary | null>(null)
  const [busy, setBusy] = useState('')
  const [bank, setBank] = useState(false)
  const load = useCallback(() => { qa?.list(c.id).then(setData, (e) => setErr(quizErr(e))) }, [qa, c.id])
  useEffect(load, [load])
  if (!qa) return <Banner tone="info">חידונים חיים עוד לא מחוברים בשרת של הקמפיין הזה. אפשר לנסות אותם בקמפיין ההדגמה.</Banner>
  const start = async (q: Quiz, practice: boolean) => {
    const probs = quizProblems(q)
    if (probs.length) { toast(probs[0], 'err'); setEdit(q); return }
    setBusy(q.id)
    try { const r = await qa.startRun(c.id, q.id, practice); go(link.quizHost(c.id, r.runId)) } catch (e) { toast(quizErr(e), 'err') } finally { setBusy('') }
  }
  const playDemo = async () => {
    setBusy('demo')
    try {
      const q = await qa.save(c.id, structuredClone(SAMPLE_QUIZ))
      const r = await qa.startRun(c.id, q.id, true)
      go(link.quizHost(c.id, r.runId))
    } catch (e) { toast(quizErr(e), 'err') } finally { setBusy('') }
  }
  const live = data?.runs.filter((r) => ACTIVE.includes(r.state)) ?? []
  const past = data?.runs.filter((r) => !ACTIVE.includes(r.state)) ?? []
  if (bank) return <div className="qt"><QuizBank onUse={(q) => { setBank(false); setEdit({ ...q }) }} onClose={() => setBank(false)} /></div>
  const hasQuizzes = !!data?.quizzes.length
  const pitch = (
      <section className="qt__pitch" aria-labelledby="qt-pitch">
      <span className="qt__pitchtag">חדש ב-GiveMitz</span>
      <h2 id="qt-pitch">חידון חי שהוא חלק מהקמפיין שלכם</h2>
      <p className="qt__pitchlead">רגע לפני שהחידון מתחיל, כולם בחדר מחזיקים טלפון, מסך גדול מדליק את האווירה, ואתם מנחים הכול ממסך אחד. מי ששלט בחומר ומי שהיה מהיר ביותר עולה לפודיום, ומרוויח נקודות אמיתיות לקמפיין.</p>
      <PitchScene onPlay={playDemo} busy={busy === 'demo'} />
      <ul className="qt__pitchgrid">
        <li><b>🔗 אותו חשבון, אותו קמפיין</b><span>המשתתפים נכנסים עם הפרופיל שכבר יש להם. הנקודות מהחידון זורמות ישר לדירוג של הקמפיין. בלי הרשמה נוספת ובלי אפליקציה.</span></li>
        <li><b>⚡ כיף בכל שאלה</b><span>סאונד, מוזיקה וצבעים שמשתנים עם כל שאלה. מהר יותר זה יותר נקודות, ותשובה שנפתחת על המסך מחזיקה את כולם על קצה הכיסא.</span></li>
        <li><b>🎛️ אתם שולטים בהכול</b><span>מתחילים, עוצרים, מקריינים בקול ומתקדמים ברווח. רואים בדיוק מה המשתתפים רואים, בזמן אמת.</span></li>
        <li><b>🏆 פרס אחרי החידון</b><span>מחליטים כמה נקודות מקבלים כל המשתתפים, או רק הזוכים הגדולים. אפשר גם קופסת הפתעה לשלושת הראשונים.</span></li>
        <li><b>🚀 מצטרפים בגללו</b><span>חידון חי הוא סיבה מצוינת להזמין חברים לקמפיין. מי שבא בשביל הכיף נשאר בשביל המעשים הטובים.</span></li>
      </ul>
    </section>
  )
  return (
    <div className="qt">
      {!hasQuizzes && pitch}
      <header className="qt__head">
        <div>
          <h2>חידונים חיים {qa.mode === 'demo' && <DemoBadge />}</h2>
          <p>משתתפי הקמפיין עונים מהטלפון, שומעים אתכם, ורואים טבלת מובילים ופודיום. בלי זום ובלי הרשמה נוספת.</p>
        </div>
        <div className="qt__new">
          <Btn onClick={() => setEdit(blank())}><Plus /> חידון חדש</Btn>
          <Btn variant="ghost" onClick={() => setBank(true)}><Library /> מאגר חידונים מוכנים</Btn>
        </div>
      </header>
      {err && <Banner tone="danger">{err}</Banner>}
      {live.length > 0 && (
        <section className="qt__live" aria-label="חידונים פתוחים עכשיו">
          {live.map((r) => (
            <div key={r.runId} className="qt__liverow">
              <Badge tone="coral" live>{STATE_LABEL[r.state]}</Badge><b>{r.title}</b>{r.practice && <Badge>התנסות</Badge>}<span className="num">קוד {r.code} · {r.players} בחדר</span>
              <Btn size="sm" href={link.quizHost(c.id, r.runId)}>לחדר הבקרה</Btn>
            </div>
          ))}
        </section>
      )}
      {!data ? <div className="qt__grid"><Skel h={140} /><Skel h={140} /></div> : !data.quizzes.length ? (
        <Empty icon={<span aria-hidden="true">🎯</span>} title="עוד אין חידונים" action={<Btn onClick={() => setEdit(blank())}>יצירת חידון ראשון</Btn>}>אפשר להתחיל מחידון מוכן ולשנות אותו, או לייבא שאלות מקובץ CSV.</Empty>
      ) : (
        <div className="qt__grid">
          {data.quizzes.map((q) => {
            const probs = quizProblems(q)
            return (
              <article key={q.id} className="qt__card">
                <div className="qt__cover" aria-hidden="true">{q.coverEmoji}</div>
                <h3>{q.title || 'חידון בלי שם'}</h3>
                <p className="qt__meta"><span className="num">{q.questions.length}</span> שאלות · {THEMES.find((t) => t.id === q.settings.theme)?.label}{q.scheduledAt ? ` · ${new Date(q.scheduledAt).toLocaleString('he-IL', { weekday: 'short', day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit' })}` : ''}</p>
                {probs.length > 0 && <p className="qt__warn">⚠️ {probs.length} דברים לתקן לפני הפעלה</p>}
                <div className="qt__acts">
                  <Btn size="sm" busy={busy === q.id} disabled={!!busy} onClick={() => void start(q, false)}><Play /> הפעלה עכשיו</Btn>
                  <Btn size="sm" variant="ghost" onClick={() => setEdit({ ...q })}>עריכה</Btn>
                  <Btn size="sm" variant="ghost" disabled={!!busy} onClick={() => void start(q, true)} title="הרצה עם משתתפים מדומים, בלי נקודות לקמפיין"><Bot /> התנסות</Btn>
                  <Btn size="sm" variant="ghost" onClick={() => void qa.duplicate(c.id, q.id).then(load, (e) => toast(quizErr(e), 'err'))}>שכפול</Btn>
                  <Btn size="sm" variant="ghost" onClick={() => { if (window.confirm('למחוק את החידון? תוצאות של הפעלות קודמות נשמרות.')) void qa.archive(c.id, q.id).then(load, (e) => toast(quizErr(e), 'err')) }}>מחיקה</Btn>
                </div>
              </article>
            )
          })}
        </div>
      )}
      {past.length > 0 && (
        <section className="qt__past" aria-label="הפעלות קודמות">
          <h3>הפעלות קודמות</h3>
          <ul>{past.slice(0, 30).map((r) => <li key={r.runId}><span>{r.title}</span><small>{new Date(r.createdAt).toLocaleDateString('he-IL')} · {STATE_LABEL[r.state]}{r.practice ? ' · התנסות' : ''}</small><Btn size="sm" variant="ghost" onClick={() => setRep(r)}>דוח</Btn></li>)}</ul>
        </section>
      )}
      {edit && <Editor qa={qa} c={c} draft={edit} onClose={() => { setEdit(null); load() }} />}
      {hasQuizzes && <details className="qt__about"><summary>🎬 מה זה חידון חי, ואיך זה נראה אצל המשתתפים?</summary>{pitch}</details>}
      {rep && <ReportModal qa={qa} c={c} run={rep} onClose={() => setRep(null)} />}
    </div>
  )
}

function Editor({ qa, c, draft, onClose }: { qa: QuizApi; c: Campaign; draft: Draft; onClose: () => void }) {
  const toast = useToast()
  const [d, setD] = useState<Draft>(draft)
  const [saved, setSaved] = useState<'saved' | 'dirty' | 'saving' | 'error'>(draft.id ? 'saved' : 'dirty')
  const [preview, setPreview] = useState(0)
  const [adv, setAdv] = useState(false)
  const [bankOpen, setBankOpen] = useState(false)
  const first = useRef(true)
  const probs = useMemo(() => quizProblems(d), [d])
  const set = (p: Partial<Draft>) => { setD((x) => ({ ...x, ...p })); setSaved('dirty') }
  const setS = (p: Partial<QuizSettings>) => set({ settings: { ...d.settings, ...p } })
  const setQ = (i: number, p: Partial<Question>) => set({ questions: d.questions.map((q, j) => (j === i ? { ...q, ...p } : q)) })
  const save = useCallback(async (x: Draft) => {
    if (!x.title.trim()) return
    setSaved('saving')
    try { const q = await qa.save(c.id, x); setD((cur) => ({ ...cur, id: q.id, version: q.version })); setSaved('saved') } catch (e) { setSaved('error'); toast(quizErr(e), 'err') }
  }, [qa, c.id, toast])
  // autosave: 1.5 s after the last change (never while a save is running)
  useEffect(() => {
    if (first.current) { first.current = false; return }
    if (saved !== 'dirty') return
    const t = setTimeout(() => void save(d), 1500)
    return () => clearTimeout(t)
  }, [d, saved, save])
  const move = (i: number, to: number) => { if (to < 0 || to >= d.questions.length) return; const qs = d.questions.slice(); const [x] = qs.splice(i, 1); qs.splice(to, 0, x); set({ questions: qs }) }
  const add = (k: QuestionKind) => { set({ questions: [...d.questions, newQuestion(k)] }); setPreview(d.questions.length) }
  const drag = useRef<number | null>(null)
  const importCsv = async (f: File) => {
    const r = questionsFromCsv(await f.text())
    if (r.questions.length) set({ questions: [...d.questions.filter((q) => q.text.trim()), ...r.questions].slice(0, LIMITS.questions) })
    toast(`${r.questions.length} שאלות יובאו${r.errors.length ? `, ${r.errors.length} שורות לא תקינות: ${r.errors[0]}` : ''}`, r.errors.length ? 'info' : undefined)
  }
  const pq = d.questions[Math.min(preview, d.questions.length - 1)]
  return (
    <Modal open onClose={() => { if (saved === 'dirty' && d.title.trim()) void save(d); onClose() }} title={d.id ? 'עריכת חידון' : 'חידון חדש'} width={1100}
      sub={<span className={`qt__save is-${saved}`} role="status">{saved === 'saved' ? '✓ נשמר' : saved === 'saving' ? 'שומרים…' : saved === 'error' ? 'השמירה נכשלה' : d.title.trim() ? 'שינויים לא שמורים' : 'תנו שם לחידון כדי לשמור'}</span>}
      foot={<><Btn onClick={() => void save(d).then(onClose)} disabled={!d.title.trim()}>שמירה וסגירה</Btn><Btn variant="ghost" onClick={onClose}>סגירה</Btn></>}>
      <div className="qe">
        <div className="qe__form">
          <div className="qe__basics">
            <label className="qe__f qe__emoji">סמל<input value={d.coverEmoji} maxLength={4} onChange={(e) => set({ coverEmoji: e.target.value })} /></label>
            <label className="qe__f qe__grow">שם החידון<input value={d.title} maxLength={LIMITS.title} onChange={(e) => set({ title: e.target.value })} placeholder="למשל: חידון חנוכה לכיתות ו׳" /></label>
          </div>
          <label className="qe__f">תיאור קצר<input value={d.description} maxLength={LIMITS.description} onChange={(e) => set({ description: e.target.value })} /></label>
          <div className="qe__basics">
            <label className="qe__f">מועד (לא חובה)<input type="datetime-local" value={d.scheduledAt ? toLocal(d.scheduledAt) : ''} onChange={(e) => set({ scheduledAt: e.target.value ? new Date(e.target.value).toISOString() : null })} /></label>
            <label className="qe__f">ערכת עיצוב<select value={d.settings.theme} onChange={(e) => setS({ theme: e.target.value as QuizSettings['theme'] })}>{THEMES.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}</select></label>
            <label className="qe__f">ניקוד<select value={d.settings.scoring} onChange={(e) => setS({ scoring: e.target.value as QuizSettings['scoring'] })}><option value="speed">נכונות ומהירות</option><option value="accuracy">נכונות בלבד</option></select></label>
            <label className="qe__f">תחרות<select value={d.settings.competition} onChange={(e) => setS({ competition: e.target.value as QuizSettings['competition'] })}><option value="solo">אישית</option><option value="teams">בין הקבוצות של הקמפיין</option><option value="none">בלי דירוג</option></select></label>
          </div>

          <h3 className="qe__h">שאלות <small className="num">({d.questions.length})</small></h3>
          <ol className="qe__qs">
            {d.questions.map((q, i) => (
              <li key={q.id} className={`qe__q${preview === i ? ' is-on' : ''}`} draggable onDragStart={() => (drag.current = i)} onDragOver={(e) => e.preventDefault()} onDrop={() => { if (drag.current !== null) move(drag.current, i); drag.current = null }} onFocus={() => setPreview(i)}>
                <div className="qe__qhead">
                  <span className="qe__grip" aria-hidden="true">⋮⋮</span><b className="num">{i + 1}</b>
                  <select aria-label="סוג שאלה" value={q.kind} onChange={(e) => { const k = e.target.value as QuestionKind; const n = newQuestion(k); setQ(i, k === 'truefalse' ? { kind: k, options: n.options, correct: [] } : { kind: k, correct: k === 'multi' ? q.correct : q.correct.slice(0, 1), options: q.kind === 'truefalse' ? n.options : q.options }) }}>
                    <option value="single">תשובה אחת</option><option value="truefalse">נכון / לא נכון</option><option value="multi">כמה תשובות נכונות</option>
                  </select>
                  <select aria-label="זמן" value={q.timeSec} onChange={(e) => setQ(i, { timeSec: Number(e.target.value) })}>{[5, 10, 15, 20, 30, 45, 60, 90, 120].map((s) => <option key={s} value={s}>{s} שנ׳</option>)}</select>
                  <select aria-label="ניקוד" value={q.points} onChange={(e) => setQ(i, { points: e.target.value as Question['points'] })}><option value="standard">ניקוד רגיל</option><option value="double">בונוס: כפול</option><option value="none">בלי ניקוד</option></select>
                  <span className="qe__tools">
                    <button aria-label="למעלה" onClick={() => move(i, i - 1)}>↑</button><button aria-label="למטה" onClick={() => move(i, i + 1)}>↓</button>
                    <button aria-label="שכפול" onClick={() => { const qs = d.questions.slice(); qs.splice(i + 1, 0, { ...structuredClone(q), id: newQuestion().id }); set({ questions: qs }) }}>⧉</button>
                    <button aria-label="שמירה במאגר" onClick={() => { const b = readBank(); b.unshift({ ...q }); try { localStorage.setItem(BANK, JSON.stringify(b.slice(0, 200))) } catch { /* full */ } toast('נשמר במאגר השאלות שלך (במכשיר הזה)') }}>★</button>
                    <button aria-label="מחיקה" onClick={() => set({ questions: d.questions.filter((_, j) => j !== i) })}>✕</button>
                  </span>
                </div>
                <div className="qe__qtext">
                  <input className="qe__qemoji" aria-label="סמל לשאלה" value={q.emoji ?? ''} maxLength={4} onChange={(e) => setQ(i, { emoji: e.target.value || undefined })} placeholder="🙂" />
                  <textarea aria-label={`שאלה ${i + 1}`} value={q.text} maxLength={LIMITS.question} rows={2} onChange={(e) => setQ(i, { text: e.target.value })} placeholder="כתבו את השאלה" />
                </div>
                <div className="qe__opts">
                  {q.options.map((o, j) => (
                    <div key={o.id} className={`qe__opt qz-tile--${j + 1}`}>
                      <span aria-hidden="true" className="qe__shape">{SHAPES[j]}</span>
                      <input aria-label={`תשובה ${SHAPE_NAME[j]}`} value={o.text} maxLength={LIMITS.option} readOnly={q.kind === 'truefalse'} onChange={(e) => setQ(i, { options: q.options.map((x) => (x.id === o.id ? { ...x, text: e.target.value } : x)) })} placeholder={`תשובה ${j + 1}`} />
                      <label className="qe__ok"><input type={q.kind === 'multi' ? 'checkbox' : 'radio'} name={`ok-${q.id}`} checked={q.correct.includes(o.id)} onChange={(e) => setQ(i, { correct: q.kind === 'multi' ? (e.target.checked ? [...q.correct, o.id] : q.correct.filter((x) => x !== o.id)) : [o.id] })} /> נכונה</label>
                      {q.kind !== 'truefalse' && q.options.length > 2 && <button aria-label="הסרת תשובה" onClick={() => setQ(i, { options: q.options.filter((x) => x.id !== o.id), correct: q.correct.filter((x) => x !== o.id) })}>✕</button>}
                    </div>
                  ))}
                  {q.kind !== 'truefalse' && q.options.length < LIMITS.maxOptions && <button className="qe__addopt" onClick={() => { const n = Math.max(0, ...q.options.map((o) => Number(o.id.slice(1)) || 0)) + 1; setQ(i, { options: [...q.options, { id: `o${n}`, text: '' }] }) }}>+ תשובה</button>}
                </div>
                <details><summary>הסבר אחרי החשיפה (לא חובה)</summary><textarea value={q.explanation ?? ''} maxLength={LIMITS.explanation} rows={2} onChange={(e) => setQ(i, { explanation: e.target.value || undefined })} /></details>
              </li>
            ))}
          </ol>
          <div className="qe__add">
            <Btn size="sm" variant="ghost" onClick={() => add('single')}>+ שאלה</Btn>
            <Btn size="sm" variant="ghost" onClick={() => add('truefalse')}>+ נכון / לא נכון</Btn>
            <Btn size="sm" variant="ghost" onClick={() => setBankOpen((x) => !x)}>★ מהמאגר שלי</Btn>
            <label className="ui-btn ui-btn--ghost ui-btn--sm">⬆ ייבוא מ-CSV<input type="file" accept=".csv,text/csv" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) void importCsv(f); e.target.value = '' }} /></label>
          </div>
          {bankOpen && <Bank onPick={(q) => set({ questions: [...d.questions, { ...structuredClone(q), id: newQuestion().id }] })} />}
          <p className="qe__hint">CSV: עמודות שאלה, תשובה 1, תשובה 2 (עד 6), מספר התשובה הנכונה (או 1;3), שניות, הסבר. מאקסל: "שמירה בשם" CSV UTF-8.</p>

          <button className="qe__advbtn" aria-expanded={adv} onClick={() => setAdv((x) => !x)}>{adv ? '▾' : '▸'} הגדרות מתקדמות</button>
          {adv && (
            <div className="qe__adv">
              <label className="qe__f">סדר אחרי כל שאלה<select value={d.settings.flow} onChange={(e) => setS({ flow: e.target.value as QuizSettings['flow'] })}><option value="board_then_reveal">קודם מובילים, אחר כך התשובה</option><option value="reveal_then_board">קודם התשובה, אחר כך מובילים</option></select></label>
              <label className="qe__f">טבלת מובילים כל<select value={d.settings.boardEvery} onChange={(e) => setS({ boardEvery: Number(e.target.value) })}>{[1, 2, 3, 5].map((n) => <option key={n} value={n}>{n === 1 ? 'שאלה' : `${n} שאלות`}</option>)}</select></label>
              <label className="qe__f">מעבר אוטומטי<select value={d.settings.autoAdvanceSec} onChange={(e) => setS({ autoAdvanceSec: Number(e.target.value) })}><option value={0}>המנחה מחליט/ה</option>{[5, 8, 12, 20].map((n) => <option key={n} value={n}>אחרי {n} שניות</option>)}</select></label>
              {d.settings.competition === 'teams' && <label className="qe__f">ניקוד קבוצה<select value={d.settings.teamScore} onChange={(e) => setS({ teamScore: e.target.value as QuizSettings['teamScore'] })}><option value="average">ממוצע (הוגן לקבוצות בגדלים שונים)</option><option value="sum">סכום</option></select></label>}
              <label className="qe__chk"><input type="checkbox" checked={d.settings.shuffleOptions} onChange={(e) => setS({ shuffleOptions: e.target.checked })} /> ערבוב סדר התשובות</label>
              <label className="qe__chk"><input type="checkbox" checked={d.settings.streakBonus} onChange={(e) => setS({ streakBonus: e.target.checked })} /> בונוס רצף (עד +500)</label>
              <label className="qe__chk"><input type="checkbox" checked={d.settings.lateJoin} onChange={(e) => setS({ lateJoin: e.target.checked })} /> מותר להצטרף באמצע</label>
              <fieldset className="qe__camp"><legend>נקודות לקמפיין</legend>
                <label className="qe__chk"><input type="checkbox" checked={d.settings.campaign.affects} onChange={(e) => setS({ campaign: { ...d.settings.campaign, affects: e.target.checked } })} /> החידון מוסיף נקודות לקמפיין</label>
                {d.settings.campaign.affects && <>
                  <label className="qe__f">מי מקבל נקודות<select value={d.settings.campaign.mode ?? 'all'} onChange={(e) => setS({ campaign: { ...d.settings.campaign, mode: e.target.value as 'all' | 'winners' } })}><option value="all">כל המשתתפים (ועוד בונוס למנצחים)</option><option value="winners">רק המנצחים</option></select></label>
                  <div className="qe__nums">
                    {(d.settings.campaign.mode ?? 'all') === 'all' && <>
                      <label>על השתתפות<input type="number" min={0} value={d.settings.campaign.participation} onChange={(e) => setS({ campaign: { ...d.settings.campaign, participation: Math.max(0, Math.round(Number(e.target.value))) } })} /></label>
                      <label>לכל תשובה נכונה<input type="number" min={0} value={d.settings.campaign.perCorrect ?? 0} onChange={(e) => setS({ campaign: { ...d.settings.campaign, perCorrect: Math.max(0, Math.round(Number(e.target.value))) } })} /></label>
                      <label>לכל 100 נק׳ בחידון<input type="number" min={0} max={100} value={d.settings.campaign.ratePer100} onChange={(e) => setS({ campaign: { ...d.settings.campaign, ratePer100: Math.max(0, Math.round(Number(e.target.value))) } })} /></label>
                    </>}
                    <label>כמה מקומות מקבלים<select value={d.settings.campaign.winners.length} onChange={(e) => { const n = Number(e.target.value); const w = d.settings.campaign.winners.slice(0, n); while (w.length < n) w.push(Math.max(0, (w[w.length - 1] ?? 20) - 5)); setS({ campaign: { ...d.settings.campaign, winners: w } }) }}>{[1, 2, 3, 5, 10].map((n) => <option key={n} value={n}>{n === 1 ? 'מקום ראשון בלבד' : `${n} מקומות`}</option>)}</select></label>
                    {d.settings.campaign.winners.map((v, k) => <label key={k}>מקום {k + 1}<input type="number" min={0} value={v} onChange={(e) => { const w = [...d.settings.campaign.winners]; w[k] = Math.max(0, Math.round(Number(e.target.value))); setS({ campaign: { ...d.settings.campaign, winners: w } }) }} /></label>)}
                    <label>תקרה למשתתף<input type="number" min={1} max={LIMITS.ledgerMax} value={d.settings.campaign.cap} onChange={(e) => setS({ campaign: { ...d.settings.campaign, cap: Math.round(Number(e.target.value)) } })} /></label>
                  </div>
                </>}
                <p className="qe__hint">מי שעונה נכון ומהר מקבל יותר נקודות בחידון, ולכן גם יותר לקמפיין. הנקודות נכנסות פעם אחת למשתתף, כשהמנחה מסיים את החידון. חידון התנסות לא נכנס לקמפיין.</p>
              </fieldset>
            </div>
          )}
          {probs.length > 0 && <div className="qe__probs" role="status"><b>לפני הפעלה צריך לתקן:</b><ul>{probs.slice(0, 6).map((p) => <li key={p}>{p}</li>)}</ul>{probs.length > 6 && <small>ועוד {probs.length - 6}</small>}</div>}
        </div>
        <aside className="qe__preview" aria-label="תצוגה מקדימה">
          <small>תצוגה מקדימה: כך זה נראה על מסך גדול (מקרן או מחשב)</small>
          <ScreenFrame>
            <Stage theme={d.settings.theme}>
              <div className="qz-main" style={{ padding: 40 }}>
                {pq && <>
                  <span className="qz-pill" style={{ justifySelf: 'center' }}>שאלה {Math.min(preview, d.questions.length - 1) + 1}/{d.questions.length}</span>
                  {pq.emoji && <span className="qz-q__emoji" aria-hidden="true">{pq.emoji}</span>}
                  <p className="qz-q" style={{ fontSize: 44 }}>{pq.text || 'כאן תופיע השאלה'}</p>
                  <div className="qz-tiles" style={{ gridTemplateColumns: '1fr 1fr' }}>{pq.options.map((o, j) => <AnswerTile key={o.id} o={{ ...o, text: o.text || `תשובה ${j + 1}` }} i={j} state={pq.correct.includes(o.id) ? 'right' : null} />)}</div>
                </>}
              </div>
            </Stage>
          </ScreenFrame>
        </aside>
      </div>
    </Modal>
  )
}
/** A 1280x720 stage scaled to the width of its box: what the projector or a laptop shows, not a phone. */
function ScreenFrame({ children }: { children: React.ReactNode }) {
  const box = useRef<HTMLDivElement>(null)
  const [k, setK] = useState(0.3)
  useEffect(() => {
    const el = box.current; if (!el) return
    const ro = new ResizeObserver(() => setK(el.clientWidth / 1280)); ro.observe(el); setK(el.clientWidth / 1280)
    return () => ro.disconnect()
  }, [])
  return <div className="qe__screen" ref={box} style={{ height: 720 * k }}><div className="qe__screenin" style={{ transform: `scale(${k})` }}>{children}</div></div>
}
const toLocal = (iso: string) => { const d = new Date(iso); const p = (n: number) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}` }

function Bank({ onPick }: { onPick: (q: Question) => void }) {
  const [b, setB] = useState(readBank())
  if (!b.length) return <p className="qe__hint">המאגר ריק. לחצו ★ ליד שאלה כדי לשמור אותה לחידונים הבאים.</p>
  return <ul className="qe__bank">{b.slice(0, 50).map((q, i) => <li key={q.id + i}><span>{q.text}</span><button onClick={() => onPick(q)}>הוספה</button><button aria-label="הסרה מהמאגר" onClick={() => { const n = b.filter((_, j) => j !== i); setB(n); try { localStorage.setItem(BANK, JSON.stringify(n)) } catch { /* ignore */ } }}>✕</button></li>)}</ul>
}

function ReportModal({ qa, c, run, onClose }: { qa: QuizApi; c: Campaign; run: RunSummary; onClose: () => void }) {
  const [r, setR] = useState<RunReport | null>(null)
  const [err, setErr] = useState('')
  useEffect(() => { qa.report(c.id, run.runId).then(setR, (e) => setErr(quizErr(e))) }, [qa, c.id, run.runId])
  const csv = () => {
    if (!r) return
    downloadCsv(`${run.title}-תוצאות.csv`, toCsv(['מקום', 'שם', 'ניקוד', 'נכונות', 'ענה', 'נקודות לקמפיין'], r.standings.map((s, i) => [s.rank, s.name, s.score, s.correct, s.answered, r.awards[i]?.points ?? 0])))
  }
  const hardest = r ? r.questions.filter((q) => !q.voided).slice().sort((a, b) => a.correctPct - b.correctPct)[0] : null
  return (
    <Modal open onClose={onClose} title={`דוח: ${run.title}`} sub={`${new Date(run.createdAt).toLocaleString('he-IL')}${run.practice ? ' · התנסות' : ''}`} width={860}
      foot={<><Btn onClick={csv} disabled={!r}>⬇ ייצוא ל-CSV (נפתח באקסל)</Btn><Btn variant="ghost" onClick={onClose}>סגירה</Btn></>}>
      {err ? <Banner tone="danger">{err}</Banner> : !r ? <Skel h={200} /> : (
        <div className="qr">
          <div className="qr__kpis">
            <div><b className="num">{r.players}</b><small>משתתפים</small></div>
            <div><b className="num">{r.active}</b><small>ענו לפחות פעם</small></div>
            <div><b className="num">{r.finished}</b><small>ענו על הכול</small></div>
            <div><b className="num">{r.awards.reduce((s, a) => s + a.points, 0)}</b><small>נקודות לקמפיין</small></div>
          </div>
          {hardest && <p>השאלה הקשה ביותר: <b>{hardest.text}</b> ({hardest.correctPct}% ענו נכון)</p>}
          <h4>שאלה אחר שאלה</h4>
          <table className="qr__t"><thead><tr><th>#</th><th>שאלה</th><th>ענו</th><th>נכון</th></tr></thead>
            <tbody>{r.questions.map((q, i) => <tr key={i}><td className="num">{i + 1}</td><td>{q.text}{q.voided ? ' (בוטלה)' : ''}</td><td className="num">{q.answeredPct}%</td><td className="num"><span className="qr__bar"><i style={{ width: `${q.correctPct}%` }} /></span>{q.correctPct}%</td></tr>)}</tbody>
          </table>
          {r.teams && <><h4>קבוצות</h4><ol>{r.teams.map((t) => <li key={t.teamId}>{c.groups.find((g) => g.id === t.teamId)?.name ?? t.teamId}: <b className="num">{t.score}</b></li>)}</ol></>}
          <h4>דירוג</h4>
          <ol className="qr__rank">{r.standings.slice(0, 100).map((s, i) => <li key={s.playerId}><span className="num">{s.rank}</span><span>{s.name}</span><b className="num">{s.score.toLocaleString('he-IL')}</b><small>{s.correct} נכונות · +{r.awards[i]?.points ?? 0} לקמפיין</small></li>)}</ol>
        </div>
      )}
    </Modal>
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

/**
 * Dashboard → חידונים: the owner's quizzes for this campaign. One tap plays, one tap edits, the rest waits in a menu.
 * A quiz is a template; every start makes a run with its own frozen questions and its own results.
 */
import { count } from '../../lib/count'
import { useCallback, useEffect, useState } from 'react'
import { Bot, ClipboardPaste, Copy, Library, Pencil, Phone, Play, Plus, Search, Smartphone, Trash2 } from 'lucide-react'
import { quizFor, type CampaignQuizzes, type RunSummary } from '../../api/quiz'
import type { Campaign } from '../../domain/app'
import { go, link } from '../../lib/router'
import { Badge, Banner, Btn, DemoBadge, Skel, useToast } from '../../components/ui/kit'
import { ACTIVE, STATE_LABEL, THEMES, quizProblems, type Quiz } from './engine'
import { blankDraft, minutes, type Draft } from './studio'
import { AddQuestions } from './AddQuestions'
import { QuizBank } from './QuizBank'
import { QuizEditor, dropBackup, readBackup } from './QuizEditor'
import { QuizReport } from './QuizReport'
import { Pitch } from './Pitch'
import { Ask, Menu, type Asked } from './parts'
import { SAMPLE_QUIZ } from './samples'
import { PRACTICE_CAMPAIGN, startPractice } from './practice'
import { RejectedError } from '../../api/contracts'
import { quizErr } from './text'
import './tab.css'

export function QuizTab({ c }: { c: Campaign }) {
  const qa = quizFor(c)
  const toast = useToast()
  const [data, setData] = useState<CampaignQuizzes | null>(null)
  const [err, setErr] = useState('')
  const [edit, setEdit] = useState<Draft | null>(null)
  const [rep, setRep] = useState<RunSummary | null>(null)
  const [busy, setBusy] = useState('')
  const [bank, setBank] = useState(false)
  const [paste, setPaste] = useState(false)
  const [find, setFind] = useState('')
  const [ask, setAsk] = useState<Asked | null>(null)
  const [rescue, setRescue] = useState<Draft | null>(() => readBackup(c.id))
  const load = useCallback(() => { qa?.list(c.id).then((x) => { setData(x); setErr('') }, (e) => setErr(quizErr(e))) }, [qa, c.id])
  useEffect(load, [load])
  if (!qa) return <Banner tone="info">חידונים חיים עוד לא פתוחים בקמפיין הזה. אפשר לנסות אותם בקמפיין ההדגמה.</Banner>
  const running = (id: string) => data?.runs.find((r) => r.quizId === id && ACTIVE.includes(r.state))
  // a room for real phones needs a running campaign on the server; a practice in this browser always works
  const closed = qa.mode === 'live' && c.state !== 'active'
  const open = async (q: Quiz, practice: boolean) => {
    if (closed) throw new RejectedError('CAMPAIGN_CLOSED', c.state === 'draft' || c.state === 'ready' ? 'חידון עם משתתפים נפתח אחרי שמפעילים את הקמפיין. בינתיים אפשר לשחק בו לבד, ב"ניסיון".' : 'הקמפיין לא פעיל עכשיו, ולכן אי אפשר לפתוח חדר למשתתפים. אפשר לשחק בו לבד, ב"ניסיון".')
    const r = await qa.startRun(c.id, q.id, practice); go(link.quizHost(c.id, r.runId))
  }
  const tryIt = async (q: Parameters<typeof startPractice>[1]) => go(link.quizHost(PRACTICE_CAMPAIGN, await startPractice(c.id, q)))
  const start = (q: Quiz, practice: boolean) => (practice ? tryIt(q) : open(q, false))
  const run = async (key: string, fn: () => Promise<unknown>) => { setBusy(key); try { await fn() } catch (e) { toast(quizErr(e), 'err'); load() } finally { setBusy('') } }
  const play = (q: Quiz, practice: boolean) => { if (quizProblems(q).length) setEdit({ ...q }); else void run(q.id, () => start(q, practice)) }
  const playDemo = () => run('demo', () => tryIt(SAMPLE_QUIZ as Parameters<typeof startPractice>[1]))
  const live = data?.runs.filter((r) => ACTIVE.includes(r.state)) ?? []
  const past = data?.runs.filter((r) => !ACTIVE.includes(r.state)) ?? []
  const quizzes = data?.quizzes ?? []
  const shown = find.trim() ? quizzes.filter((q) => `${q.title} ${q.description}`.includes(find.trim())) : quizzes
  const editor = edit && <QuizEditor key={edit.id ?? 'new'} qa={qa} c={c} draft={edit} onPlay={start} onClose={() => { setEdit(null); setRescue(readBackup(c.id)); load() }} />
  if (bank && !edit) return <div className="qt"><QuizBank onUse={(q) => { setBank(false); setEdit({ ...q }) }} onClose={() => setBank(false)} /></div>
  return (
    <div className="qt">
      <header className="qt__head">
        <h2>חידונים חיים {qa.mode === 'demo' && <DemoBadge />}</h2>
        {quizzes.length > 0 && <div className="qt__new">
          <Btn onClick={() => setEdit(blankDraft())}><Plus /> חידון חדש</Btn>
          <Menu label="עוד דרכים להתחיל" items={[{ label: 'מהמאגר המוכן', icon: <Library />, run: () => setBank(true) }, { label: 'הדבקת שאלות', note: 'מ-Word, מוואטסאפ, מאקסל או מ-AI', icon: <ClipboardPaste />, run: () => setPaste(true) }]} />
        </div>}
      </header>
      {qa.mode !== 'demo' && c.privacy !== 'full' && <p className="qt__meta">בחידון יופיעו {c.privacy === 'initials' ? 'רק האותיות הראשונות של השמות' : 'מספרי שחקנים במקום שמות'}, לפי הגדרת הפרטיות של הקמפיין. <a href={link.dashboard(c.id, 'people')}>לשינוי</a></p>}
      {err && <Banner tone="danger" action={<Btn size="sm" variant="ghost" onClick={load}>לנסות שוב</Btn>}>{err}</Banner>}
      {rescue && !edit && <Banner tone="info" action={<span className="qt__two"><Btn size="sm" variant="dark" onClick={() => { setEdit(rescue); setRescue(null) }}>להמשיך</Btn><Btn size="sm" variant="ghost" onClick={() => { dropBackup(c.id); setRescue(null) }}>לוותר</Btn></span>}>יש שינויים שלא נשמרו ב"{rescue.title || 'חידון חדש'}". הם שמורים במכשיר הזה.</Banner>}
      {live.map((r) => (
        <a key={r.runId} className="qt__live" href={link.quizHost(c.id, r.runId)}>
          <Badge tone="coral" live>{STATE_LABEL[r.state]}</Badge><b>{r.title}</b><span className="num">קוד {r.code} · {r.players} בחדר{r.practice ? ' · ניסיון' : ''}</span><strong>לחדר הבקרה ←</strong>
        </a>
      ))}
      {!data && !err ? <div className="qt__grid"><Skel h={190} /><Skel h={190} /></div> : data && !quizzes.length ? (
        <section className="qt__begin" aria-labelledby="qt-begin">
          <h3 id="qt-begin">איך מתחילים?</h3>
          <div>
            <button type="button" onClick={() => setBank(true)}><span aria-hidden="true">📚</span><b>חידון מוכן</b><small>בוחרים מהמאגר ומשחקים תוך דקה. אפשר לשנות כל שאלה.</small></button>
            <button type="button" onClick={() => setPaste(true)}><span aria-hidden="true">📋</span><b>להדביק שאלות</b><small>מ-Word, מוואטסאפ, מאקסל או מצ׳אט AI. אנחנו מסדרים לבד.</small></button>
            <button type="button" onClick={() => setEdit(blankDraft())}><span aria-hidden="true">✏️</span><b>לכתוב מאפס</b><small>כותבים את השאלה בדיוק איך שהיא תיראה על המסך.</small></button>
          </div>
        </section>
      ) : (
        <>
          {quizzes.length > 6 && <label className="qt__find"><Search aria-hidden="true" /><input type="search" value={find} onChange={(e) => setFind(e.target.value)} placeholder="חיפוש חידון" aria-label="חיפוש חידון" /></label>}
          <ul className="qt__grid">
            {shown.map((q) => {
              const bad = quizProblems(q).length, on = running(q.id)
              return (
                <li key={q.id} className="qt__card">
                  <button type="button" className="qt__cover qz-stage" data-theme={q.settings.theme} aria-label={`עריכת ${q.title}`} onClick={() => setEdit({ ...q })}><span aria-hidden="true">{q.coverEmoji}</span></button>
                  <div className="qt__info">
                    <h3>{q.title}</h3>
                    <p className="qt__meta"><span className="num">{count(q.questions.length, 'שאלה אחת', 'שאלות')} · {minutes(q.questions)} דק׳</span> · {THEMES.find((t) => t.id === q.settings.theme)?.label}</p>
                    {q.scheduledAt && <p className="qt__meta">🗓 {new Date(q.scheduledAt).toLocaleString('he-IL', { weekday: 'short', day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit' })}</p>}
                  </div>
                  <div className="qt__acts">
                    {on ? <Btn href={link.quizHost(c.id, on.runId)}>לחדר הבקרה</Btn>
                      : bad ? <Btn variant="dark" onClick={() => setEdit({ ...q })}>{bad === 1 ? 'נשאר דבר אחד' : `נשארו ${bad} דברים`} להשלים</Btn>
                      : <Btn busy={busy === q.id} disabled={!!busy} onClick={() => play(q, false)}><Play /> הפעלה</Btn>}
                    <Btn variant="ghost" onClick={() => setEdit({ ...q })}><Pencil /> עריכה</Btn>
                    <Menu label={`עוד פעולות: ${q.title}`} up items={[
                      { label: 'משחק ניסיון', note: 'לבד, עם משתתפים מדומים', icon: <Bot />, disabled: !!busy || bad > 0, run: () => play(q, true) },
                      { label: 'חזרה גנרלית', note: closed ? 'נפתחת כשהקמפיין פעיל' : 'עם טלפונים, בלי נקודות לקמפיין', icon: <Smartphone />, disabled: !!busy || !!on || bad > 0 || closed, run: () => void run(q.id, () => open(q, true)) },
                      { label: 'שכפול', icon: <Copy />, run: () => void run('dup', async () => { await qa.duplicate(c.id, q.id); load(); toast('נוצר עותק.') }) },
                      { label: 'מחיקה', icon: <Trash2 />, danger: true, disabled: !!on, run: () => setAsk({ title: `למחוק את "${q.title}"?`, text: 'השאלות יימחקו. התוצאות של משחקים קודמים נשארות.', yes: 'מחיקה', danger: true, run: () => void run('del', async () => { await qa.archive(c.id, q.id); load() }) }) },
                    ]} />
                  </div>
                </li>
              )
            })}
          </ul>
          {!shown.length && <p className="qt__none">אין חידון בשם הזה.</p>}
        </>
      )}
      {data?.phone && qa.setPhone && (
        <section className="qt__phone" aria-labelledby="qt-phone">
          <div><h3 id="qt-phone"><Phone aria-hidden="true" /> השתתפות בשיחת טלפון</h3>
            <p>{data.phone.enabled ? <>מי שאין לו אינטרנט מתקשר ל-<b className="num" dir="ltr">{data.phone.number}</b>, מקיש את קוד המשחק ועונה במקשים.</> : 'למי שאין אינטרנט: מתקשרים, שומעים את השאלות ועונים במקשים. כל מתקשר נספר כמשתתף בקמפיין.'}</p>
            {data.phone.callers > 0 && <small className="num">{data.phone.callers} הצטרפו עד עכשיו בטלפון</small>}</div>
          <Btn variant={data.phone.enabled ? 'ghost' : 'dark'} busy={busy === 'phone'} onClick={() => void run('phone', async () => { const phone = await qa.setPhone!(c.id, !data.phone!.enabled); setData((x) => x && { ...x, phone }) })}>{data.phone.enabled ? 'כיבוי' : 'הפעלה'}</Btn>
        </section>
      )}
      {past.length > 0 && (
        <section className="qt__past" aria-label="משחקים קודמים">
          <h3>משחקים קודמים</h3>
          <ul>{past.slice(0, 30).map((r) => <li key={r.runId}><button type="button" onClick={() => setRep(r)}><b>{r.title}</b><small>{new Date(r.createdAt).toLocaleDateString('he-IL')} · {count(r.players, 'משתתף אחד', 'משתתפים')}{r.state === 'CANCELLED' ? ' · בוטל' : ''}{r.practice ? ' · ניסיון' : ''}</small><span>דוח ←</span></button></li>)}</ul>
        </section>
      )}
      {data && (quizzes.length ? <details className="qt__about"><summary>🎬 מה זה חידון חי, ואיך זה נראה אצל המשתתפים?</summary><Pitch onPlay={playDemo} busy={busy === 'demo'} /></details> : <Pitch onPlay={playDemo} busy={busy === 'demo'} />)}
      {editor}
      {paste && <AddQuestions tab="paste" room={60} onClose={() => setPaste(false)} onAdd={(qs) => { setPaste(false); setEdit({ ...blankDraft(), questions: qs }) }} />}
      {rep && <QuizReport qa={qa} c={c} run={rep} onClose={() => setRep(null)} />}
      <Ask q={ask} onClose={() => setAsk(null)} />
    </div>
  )
}

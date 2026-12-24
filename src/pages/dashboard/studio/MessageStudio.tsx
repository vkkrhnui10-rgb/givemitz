import { Fragment, useMemo, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { Bold, CalendarClock, ClipboardCheck, Copy, Dices, Flag, Goal, Hand, Heart, Home, Italic, Moon, PenLine, Rocket, RotateCcw, Send, Strikethrough, Sun, Swords, Timer, Trophy, Users, Zap } from 'lucide-react'
import { Badge, Banner, Btn, IconBtn, Seg, Skel, Toggle, copyText, useToast, waHref } from '../../../components/ui/kit'
import { MOMENT, defaultVoice, isQuiet, moments, read, write, type Facts, type Moment, type Voice } from '../../../features/messages/write'
import { link } from '../../../lib/router'
import { useDash } from '../ctx'
import { timeHe } from './util'

const VOICES: { id: Voice; label: string }[] = [{ id: 'warm', label: 'חם' }, { id: 'lively', label: 'קליל' }, { id: 'formal', label: 'רשמי' }]
const ICON: Record<Moment, ReactNode> = { teaser: <CalendarClock />, launch: <Rocket />, today: <Sun />, evening: <Moon />, race: <Swords />, group: <Users />, goal: <Goal />, nudge: <Hand />, double: <Zap />, last: <Timer />, quiz: <Trophy />, parents: <Home />, staff: <ClipboardCheck />, free: <PenLine />, results: <Flag />, thanks: <Heart /> }
const EMOJI = ['🎉', '🙏', '💪', '❤️', '⭐', '📣', '👇', '✅', '🔥', '🏆']
/** WhatsApp's own marks: *bold*, _italic_, ~strike~. Shown the way WhatsApp will show them. */
function waFormat(text: string): ReactNode {
  return text.split('\n').map((line, i) => (
    <Fragment key={i}>
      {i > 0 && <br />}
      {line.split(/(\*[^*\n]+\*|_[^_\n]+_|~[^~\n]+~)/g).map((part, j) => {
        if (/^\*.+\*$/.test(part)) return <b key={j}>{part.slice(1, -1)}</b>
        if (/^_.+_$/.test(part)) return <i key={j}>{part.slice(1, -1)}</i>
        if (/^~.+~$/.test(part)) return <s key={j}>{part.slice(1, -1)}</s>
        return <Fragment key={j}>{part}</Fragment>
      })}
    </Fragment>
  ))
}
/** The address goes on its own line at the end, once. */
export const withCampaignLink = (text: string, url: string) => (text.includes(url) ? text : `${text.trimEnd()}\n\n${url}`)

/** A WhatsApp message for the moment the campaign is in, from its own tasks, groups, goal and clock. Edited and sent by the organiser. */
export function MessageStudio() {
  const { c, snap, reports } = useDash()
  const toast = useToast()
  const [now, setNow] = useState(() => Date.now())
  const facts = useMemo<Facts>(() => ({ c, snap: snap.data, reports: reports.data, now, url: (g) => link.shareUrl(c.slug, g), staffUrl: `${link.shareUrl(c.slug).split('#')[0]}${link.dashboard(c.id)}` }), [c, snap.data, reports.data, now])
  const plan = useMemo(() => moments(facts), [facts])
  const quiet = isQuiet(c)
  const [picked, setPicked] = useState<Moment | null>(null)
  const [voice, setVoice] = useState<Voice>(() => defaultVoice(c))
  const [full, setFull] = useState(true)
  const [emoji, setEmoji] = useState(true)
  const [take, setTake] = useState(0)
  const [groupId, setGroupId] = useState(c.groups[0]?.id)
  const [words, setWords] = useState('')
  /** the organiser's own version of the message, kept until another message is asked for */
  const [mine, setMine] = useState<string | null>(null)
  const [kept, setKept] = useState<string | null>(null)
  const [view, setView] = useState<'edit' | 'preview'>('preview')
  const out = useRef<HTMLDivElement>(null)
  const ta = useRef<HTMLTextAreaElement>(null)

  const m = picked && plan.list.includes(picked) ? picked : plan.list[0]
  const loading = (snap.loading && !snap.data) || (reports.loading && !reports.data)
  const made = useMemo(() => write(facts, m, { voice, full, emoji, take, groupId, words }), [facts, m, voice, full, emoji, take, groupId, words])
  const text = mine ?? made
  /** nothing to send yet: the organiser's own message has no words */
  const empty = loading || !text.trim() || (m === 'free' && mine === null && !words.trim())
  /** Every choice writes a new message; words the organiser typed are kept one tap away. */
  const change = (f: () => void) => { if (mine !== null && mine !== made) setKept(mine); setMine(null); f() }

  // Wraps the selected words in a WhatsApp mark, or adds an emoji where the cursor is.
  const insert = (before: string, after = '') => {
    const el = ta.current
    if (!el) { setMine(text + before + after); return }
    const a = el.selectionStart, b = el.selectionEnd
    const sel = text.slice(a, b) || (after ? 'טקסט' : '')
    setMine(text.slice(0, a) + before + sel + after + text.slice(b))
    requestAnimationFrame(() => { el.focus(); el.setSelectionRange(a + before.length, a + before.length + sel.length) })
  }

  return (
    <div className="sd-msg">
      <div className="sd-msg__opts ui-card">
        <div className="sd-head"><h2 className="ui-card__title">מה שולחים עכשיו?</h2><p className="ui-card__sub">בוחרים רגע, וההודעה נכתבת מהמשימות, הקבוצות והמספרים שלכם.</p></div>
        <div className="sd-mo" role="radiogroup" aria-label="סוג ההודעה">
          {plan.list.map((t, i) => (
            <button key={t} type="button" role="radio" aria-checked={t === m} className="sd-mo__b" onClick={() => {
              change(() => { setPicked(t); setTake(0) })
              // on a phone the message is under the list: bring it up
              if (window.matchMedia?.('(max-width: 1000px)').matches) requestAnimationFrame(() => out.current?.scrollIntoView({ behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' }))
            }}>
              <span className="sd-mo__i" aria-hidden="true">{ICON[t]}</span>
              <span className="sd-mo__t"><b>{MOMENT[t].t}</b><small>{i === 0 ? plan.why : MOMENT[t].d}</small></span>
              {i === 0 && <Badge tone="spark">מתאים עכשיו</Badge>}
            </button>
          ))}
        </div>
      </div>

      <div className="sd-msg__out" ref={out}>
        {m === 'group' && (
          <label className="ui-field"><span className="ui-field__label">לאיזו קבוצה</span>
            <select className="ui-select" value={groupId} onChange={(e) => change(() => setGroupId(e.target.value))}>{c.groups.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}</select>
          </label>
        )}
        {m === 'quiz' && <label className="ui-field"><span className="ui-field__label">מתי החידון?</span><input className="ui-input" value={words} maxLength={60} placeholder="למשל: הערב בשמונה וחצי" onChange={(e) => change(() => setWords(e.target.value))} /></label>}
        {m === 'free' && <label className="ui-field"><span className="ui-field__label">מה רוצים להגיד?</span><textarea className="ui-textarea" rows={3} value={words} maxLength={1200} placeholder="למשל: מחר ניפגש בשש בסניף. להביא מצב רוח טוב" onChange={(e) => change(() => setWords(e.target.value))} /></label>}

        <div className="sd-msg__bar">
          <Seg label="סגנון" value={quiet && voice === 'lively' ? 'warm' : voice} onChange={(v) => change(() => { setVoice(v); setTake(0) })} items={quiet ? VOICES.filter((v) => v.id !== 'lively') : VOICES} />
          <Seg label="אורך" value={full ? 'full' : 'short'} onChange={(v) => change(() => setFull(v === 'full'))} items={[{ id: 'short', label: 'קצר' }, { id: 'full', label: 'מלא' }]} />
          {!quiet && <span className="ft__row"><Toggle checked={emoji} label="אימוג׳י" onChange={(v) => change(() => setEmoji(v))} /><span aria-hidden="true">אימוג׳י</span></span>}
        </div>

        <div className="sd-fmt">
          <Seg label="תצוגה" value={view} onChange={setView} items={[{ id: 'preview', label: 'כמו ב-WhatsApp' }, { id: 'edit', label: 'עריכה' }]} />
          {view === 'edit' && <div className="sd-fmt" role="toolbar" aria-label="עיצוב ההודעה">
            <IconBtn label="מודגש" title="מודגש: *טקסט*" onClick={() => insert('*', '*')}><Bold /></IconBtn>
            <IconBtn label="נטוי" title="נטוי: _טקסט_" onClick={() => insert('_', '_')}><Italic /></IconBtn>
            <IconBtn label="קו חוצה" title="קו חוצה: ~טקסט~" onClick={() => insert('~', '~')}><Strikethrough /></IconBtn>
            <span className="sd-fmt__sep" aria-hidden="true" />
            {EMOJI.map((e) => <button key={e} type="button" className="ui-icon-btn is-emoji" aria-label={`הוספת ${e}`} onClick={() => insert(e)}>{e}</button>)}
          </div>}
        </div>

        <div className="sd-wa" aria-busy={loading}>
          <div className="sd-wa__bubble">
            {loading ? <><Skel h={18} /><Skel w="80%" h={18} /><Skel w="60%" h={18} /></>
              : view === 'edit' ? <textarea ref={ta} aria-label="טקסט ההודעה, אפשר לערוך" value={text} onChange={(e) => setMine(e.target.value)} rows={Math.min(24, Math.max(8, text.split('\n').length + 2))} />
                : <div className="sd-wa__pv" onClick={() => setView('edit')}>{waFormat(text)}</div>}
            {!loading && <span className="sd-wa__time num">{timeHe(new Date(now).toISOString())}</span>}
          </div>
        </div>

        <div className="sd-row">
          <Btn variant="wa" href={empty ? undefined : waHref(text)} disabled={empty}><Send /> שליחה ב-WhatsApp</Btn>
          <Btn variant="dark" disabled={loading} onClick={() => change(() => { setTake((n) => n + 1); setNow(Date.now()) })}><Dices /> נוסח אחר</Btn>
          <Btn variant="ghost" disabled={empty} onClick={async () => { const ok = await copyText(text); toast(ok ? 'ההודעה הועתקה' : 'לא הצלחנו להעתיק', ok ? 'ok' : 'err') }}><Copy /> העתקה</Btn>
          {kept && <Btn variant="ghost" onClick={() => { setMine(kept); setKept(null) }}><RotateCcw /> חזרה למה שערכתי</Btn>}
        </div>

        <p className="sd-note">כל מספר בהודעה הוא של דיווחים שאושרו. שום דבר לא נשלח לבד. {mine !== null && mine !== made ? 'ערכתם את הטקסט, אז כדאי לוודא שהמספרים נשארו נכונים.' : ''}</p>
        {m === 'results' && !!read(facts).waiting && <Banner tone="warn">יש דיווחים שעוד מחכים לאישור. כדאי לסיים איתם לפני שמפרסמים תוצאות.</Banner>}
      </div>
    </div>
  )
}

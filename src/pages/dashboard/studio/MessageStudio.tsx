import { Fragment, useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { Bold, Copy, Italic, RefreshCw, RotateCcw, Send, Strikethrough } from 'lucide-react'
import { api } from '../../../api'
import type { MessageOpts, MessageType, StudioMessage } from '../../../domain/studio'
import { TYPE_LABEL } from '../../../domain/studio'
import { Banner, Btn, IconBtn, Seg, Skel, Toggle, copyText, useToast, waHref } from '../../../components/ui/kit'
import { link } from '../../../lib/router'
import { useDash } from '../ctx'
import { studioError, timeHe } from './util'

const TONES = [{ id: 'auto', label: 'רגיל' }, { id: 'warm', label: 'חם' }, { id: 'formal', label: 'רשמי' }, { id: 'energetic', label: 'אנרגטי' }] as const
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
const LENGTHS = [{ id: 'short', label: 'קצר' }, { id: 'normal', label: 'בינוני' }, { id: 'long', label: 'ארוך' }] as const

/** The server's texts say "come in to the campaign" without the address: it goes on its own line at the end, once. */
export const withCampaignLink = (text: string, url: string) => (text.includes(url) ? text : `${text.trimEnd()}\n\n${url}`)

/** WhatsApp text composed by the server from fresh facts (template, never AI). The organiser can edit it before sending. */
export function MessageStudio() {
  const { c } = useDash()
  const toast = useToast()
  const [types, setTypes] = useState<MessageType[] | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [type, setType] = useState<MessageType | null>(null)
  const [o, setO] = useState<MessageOpts>({ tone: 'auto', length: 'normal', emoji: true })
  const [msg, setMsg] = useState<StudioMessage | null>(null)
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [view, setView] = useState<'edit' | 'preview'>('edit')
  const url = link.shareUrl(c.slug)
  const ta = useRef<HTMLTextAreaElement>(null)
  // Wraps the selected words in a WhatsApp mark, or adds an emoji where the cursor is.
  const insert = (before: string, after = '') => {
    const el = ta.current
    if (!el) { setText((t) => t + before + after); return }
    const a = el.selectionStart, b = el.selectionEnd
    const picked = text.slice(a, b) || (after ? 'טקסט' : '')
    const next = text.slice(0, a) + before + picked + after + text.slice(b)
    setText(next)
    requestAnimationFrame(() => { el.focus(); el.setSelectionRange(a + before.length, a + before.length + picked.length) })
  }

  useEffect(() => {
    let on = true
    api.studio.options(c.id).then((x) => { if (on) { setTypes(x.message); setType((t) => t ?? x.message[0] ?? null) } }, (e) => on && setErr(studioError(e)))
    return () => { on = false }
  }, [c.id])

  const make = async (t = type, opts = o) => {
    if (!t) return
    setBusy(true); setErr(null)
    try { const m = await api.studio.message(c.id, t, opts); const full = { ...m, text: withCampaignLink(m.text, url) }; setMsg(full); setText(full.text) } catch (e) { setErr(studioError(e)) } finally { setBusy(false) }
  }
  useEffect(() => { if (type) make(type, o) }, [type, o.tone, o.length, o.emoji]) // eslint-disable-line react-hooks/exhaustive-deps

  const edited = msg && text !== msg.text
  if (types && types.length === 0) return <Banner tone="info">בשלב הזה של הקמפיין אין הודעה מוכנה. אחרי שהקמפיין מתחיל יופיעו כאן אפשרויות.</Banner>
  return (
    <div className="sd-msg">
      <div className="sd-msg__opts ui-card">
        <div className="sd-head"><h2 className="ui-card__title">הודעה ל-WhatsApp</h2><p className="ui-card__sub">ההודעה מוכנה עם המספרים העדכניים, ואתם עורכים ושולחים.</p></div>
        <div className="ui-field"><span className="ui-field__label">על מה ההודעה</span>
          {!types ? <Skel h={44} /> : (
            <div className="ui-seg sd-auto__types" role="radiogroup" aria-label="סוג ההודעה">
              {types.map((t) => <button key={t} type="button" role="radio" aria-checked={t === type} onClick={() => setType(t)}>{TYPE_LABEL[t]}</button>)}
            </div>
          )}
        </div>
        <div className="ui-field"><span className="ui-field__label">סגנון</span><Seg label="סגנון" value={o.tone} onChange={(v) => setO({ ...o, tone: v })} items={[...TONES]} /></div>
        <div className="ui-field"><span className="ui-field__label">אורך</span><Seg label="אורך" value={o.length} onChange={(v) => setO({ ...o, length: v })} items={[...LENGTHS]} /></div>
        <div className="ft__row"><Toggle checked={o.emoji} label="עם אימוג׳י בכותרת" onChange={(v) => setO({ ...o, emoji: v })} /><span aria-hidden="true">עם אימוג׳י בכותרת</span></div>
      </div>

      <div className="sd-msg__out">
        {err && <Banner tone="danger" action={<Btn size="sm" variant="dark" onClick={() => make()}><RefreshCw /> לנסות שוב</Btn>}>{err}</Banner>}
        {msg && (
          <div className="sd-fmt" role="toolbar" aria-label="עיצוב ההודעה">
            <Seg label="תצוגה" value={view} onChange={setView} items={[{ id: 'edit', label: 'עריכה' }, { id: 'preview', label: 'כמו ב-WhatsApp' }]} />
            {view === 'edit' && <>
              <span className="sd-fmt__sep" aria-hidden="true" />
              <IconBtn label="מודגש" title="מודגש: *טקסט*" onClick={() => insert('*', '*')}><Bold /></IconBtn>
              <IconBtn label="נטוי" title="נטוי: _טקסט_" onClick={() => insert('_', '_')}><Italic /></IconBtn>
              <IconBtn label="קו חוצה" title="קו חוצה: ~טקסט~" onClick={() => insert('~', '~')}><Strikethrough /></IconBtn>
              <span className="sd-fmt__sep" aria-hidden="true" />
              {EMOJI.map((e) => <button key={e} type="button" className="ui-icon-btn is-emoji" aria-label={`הוספת ${e}`} onClick={() => insert(e)}>{e}</button>)}
            </>}
          </div>
        )}
        <div className="sd-wa" aria-busy={busy}>
          <div className="sd-wa__bubble">
            {!msg && <><Skel h={18} /><Skel w="80%" h={18} /><Skel w="60%" h={18} /></>}
            {msg && view === 'edit' && <textarea ref={ta} aria-label="טקסט ההודעה, אפשר לערוך" value={text} onChange={(e) => setText(e.target.value)} rows={Math.min(16, Math.max(6, text.split('\n').length + 1))} />}
            {msg && view === 'preview' && <div className="sd-wa__pv" dir="auto">{waFormat(text)}</div>}
            {msg && <span className="sd-wa__time num">{timeHe(msg.asOf)} · {text.length} תווים</span>}
          </div>
        </div>
        {msg && <p className="sd-note">המספרים נכונים לשעה {timeHe(msg.asOf)} ומגיעים מהקמפיין. אפשר לשנות כל מילה בטקסט. {edited ? 'ערכתם את הטקסט, אז כדאי לוודא שהמספרים נשארו נכונים.' : ''}{msg.groupScoped ? ' ההודעה מתייחסת לקבוצה שלכם בלבד.' : ''}</p>}
        {msg?.provisional && <Banner tone="warn">התוצאות עוד לא סופיות, וזה כתוב בהודעה.</Banner>}
        <div className="sd-row">
          <Btn variant="wa" href={msg ? waHref(text) : undefined} disabled={!msg}><Send /> פתיחה ב-WhatsApp</Btn>
          <Btn variant="ghost" disabled={!msg} onClick={async () => toast((await copyText(text)) ? 'הטקסט הועתק' : 'לא הצלחנו להעתיק', 'ok')}><Copy /> העתקה</Btn>
          <Btn variant="ghost" busy={busy} disabled={!type} onClick={() => make()}><RefreshCw /> רענון המספרים</Btn>
          {edited && <Btn variant="ghost" onClick={() => msg && setText(msg.text)}><RotateCcw /> חזרה לנוסח המקורי</Btn>}
        </div>
      </div>
    </div>
  )
}

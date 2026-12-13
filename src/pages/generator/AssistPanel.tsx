import { useState } from 'react'
import { Lightbulb, Send, Sparkles } from 'lucide-react'
import type { GeneratorApi } from '../../api/generator'
import { Btn } from '../../components/ui/kit'
import { draftSummary, FEATURE_LABEL, ruleAssist, type AssistReply, type FeatureId } from '../../features/generator/assist'
import type { Blueprint } from '../../features/generator/types'

const QUICK = ['תן לי רעיונות לקמפיין', 'אילו פיצ׳רים כדאי להשתמש?', 'איך להפוך את זה למעורר יותר?']

/** The assistant beside the builder. It only suggests; ideas go to the text box with one tap, nothing is saved by it. */
export function AssistPanel({ gen, aiOn, draft, onIdea }: { gen: GeneratorApi | null; aiOn: boolean; draft: Blueprint | null; onIdea: (text: string) => void }) {
  const [msg, setMsg] = useState('')
  const [busy, setBusy] = useState(false)
  const [out, setOut] = useState<AssistReply | null>(null)
  const ask = async (text: string) => {
    if (text.trim().length < 2) return
    setBusy(true)
    try {
      if (aiOn && gen) {
        const r = await gen.aiAssist(text.trim(), draftSummary(draft))
        const ok = new Set(Object.keys(FEATURE_LABEL))
        setOut({ reply: r.reply, ideas: r.ideas, features: r.features.filter((f) => ok.has(f.id)).map((f) => ({ id: f.id as FeatureId, why: f.why })), source: 'ai' })
      } else setOut(ruleAssist(draft))
    } catch { setOut({ ...ruleAssist(draft), reply: 'העוזר לא זמין כרגע (או שהגעתם למכסה היומית). אלה הצעות מובנות.' }) }
    finally { setBusy(false); setMsg('') }
  }
  return (
    <aside className="ui-card gn-assist" aria-label="עוזר לבניית הקמפיין">
      <h2 className="gn-assist__h"><Sparkles size={16} aria-hidden="true" /> עוזר הקמפיין</h2>
      <p className="gn-assist__sub">{aiOn ? 'נותן רעיונות ומציע אילו פיצ׳רים להשתמש. רק מציע, אתם מחליטים.' : 'בינה מלאכותית עוד לא הופעלה: תקבלו הצעות מובנות.'}</p>
      <div className="ui-chips" role="group" aria-label="שאלות מהירות">{QUICK.map((q) => <button key={q} type="button" className="ui-chip" disabled={busy} onClick={() => void ask(q)}>{q}</button>)}</div>
      <div className="gn-row">
        <input value={msg} maxLength={500} onChange={(e) => setMsg(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') void ask(msg) }} placeholder="שאלו את העוזר…" aria-label="הודעה לעוזר" />
        <Btn size="sm" busy={busy} onClick={() => void ask(msg)} aria-label="שליחה"><Send size={16} aria-hidden="true" /></Btn>
      </div>
      {out && (
        <div className="gn-assist__out" aria-live="polite">
          <p>{out.reply}</p>
          {out.ideas.length > 0 && <ul className="gn-assist__ideas">{out.ideas.map((i) => <li key={i}><button type="button" className="ui-link" onClick={() => onIdea(i)}><Lightbulb size={14} aria-hidden="true" /> {i}</button></li>)}</ul>}
          {out.features.length > 0 && <ul className="gn-assist__feats">{out.features.map((f) => <li key={f.id}><b>{FEATURE_LABEL[f.id]}</b>: {f.why}</li>)}</ul>}
        </div>
      )}
    </aside>
  )
}

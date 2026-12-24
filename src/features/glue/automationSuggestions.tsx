/**
 * ws-glue: automation suggestions from a generator blueprint (the free-text generator and the ready library use the same engine).
 * Shown as a draft section: before saving, as a preview; after saving, with checkboxes and ONE button that saves the chosen rules
 * through the automations center (R58; the demo store in the demo). Nothing is sent by any of them: WhatsApp texts and certificates
 * are drafts, a banner shows on the campaign page only when the organizer's messages are on, a double hour uses the R49 limits.
 * Where the automations center is not available, the section says so and offers nothing that cannot work.
 */
import { useState } from 'react'
import { Wand2 } from 'lucide-react'
import type { Campaign } from '../../domain/app'
import { api } from '../../api'
import { opsFor, ruleInputError } from '../../api/ops'
import { Btn, useToast } from '../../components/ui/kit'
import { errorText } from '../../lib/errors'
import type { Blueprint } from '../generator/types'
import './glue.css'
import { suggestAutomationRules, type Suggestion } from './automationRules' // ws-mcp: pure core shared with the MCP Edge bundle

export type { Suggestion }
/** Pure: which automations fit this blueprint. Every rule passes the same client check as the automations form. */
export const suggestAutomations = (bp: Blueprint): Suggestion[] => suggestAutomationRules(bp, ruleInputError)

/** Preview before saving (read only). */
export function AutomationPreview({ bp }: { bp: Blueprint }) {
  const list = suggestAutomations(bp)
  if (!list.length) return null
  return (
    <section className="gl-au" aria-labelledby="gl-au-p">
      <h3 id="gl-au-p" className="ui-h3"><Wand2 size={18} aria-hidden="true" /> אוטומציות מוצעות</h3>
      <ul>{list.map((s) => <li key={s.key}><b>{s.title}</b><small>{s.why}</small></li>)}</ul>
      <p className="ui-fine">אחרי השמירה אפשר להפעיל אותן בלחיצה אחת, או לבחור רק חלק.</p>
    </section>
  )
}

/** After saving: choose and apply in one click through the automations center. */
export function AutomationApply({ bp, campaign }: { bp: Blueprint; campaign: Campaign }) {
  const toast = useToast()
  const list = suggestAutomations(bp)
  const au = opsFor(campaign)?.automations ?? null
  const [on, setOn] = useState<Record<string, boolean>>(() => Object.fromEntries(list.map((s) => [s.key, true])))
  const [state, setState] = useState<Record<string, 'done' | 'failed'>>({})
  const [busy, setBusy] = useState(false)
  if (!list.length) return null
  const apply = async () => {
    if (!au) return
    setBusy(true)
    const next = { ...state }
    for (const s of list) {
      if (!on[s.key] || next[s.key] === 'done') continue
      try { await au.save(campaign.id, 'save', s.rule); next[s.key] = 'done' } catch (e) { next[s.key] = 'failed'; toast(`${s.title}: ${errorText(e)}`, 'err') }
    }
    // a banner shows only while "messages from the organizer" is on, so choosing the banner switches it on too
    if (list.some((s) => s.rule.action === 'show_banner' && next[s.key] === 'done' && state[s.key] !== 'done')) {
      try {
        if (!(await api.features.list(campaign.id)).find((f) => f.id === 'announcements')?.enabled) { await api.features.set(campaign.id, 'announcements', true); toast('הפעלנו גם את "הודעות מנהל", כדי שהבאנר יופיע בדף.') }
      } catch { toast('כדי שהבאנר יופיע, הפעילו את "הודעות מנהל" בלשונית "תוספות".', 'err') }
    }
    setState(next); setBusy(false)
    const n = Object.values(next).filter((x) => x === 'done').length
    if (n) toast(`${n} אוטומציות נשמרו. אפשר לערוך אותן בלשונית "נתונים ואוטומציות".`)
  }
  const chosen = list.filter((s) => on[s.key] && state[s.key] !== 'done').length
  return (
    <section className="gl-au" aria-labelledby="gl-au-a">
      <h3 id="gl-au-a" className="ui-h3"><Wand2 size={18} aria-hidden="true" /> אוטומציות מוצעות {campaign.demo && <small>(הדגמה)</small>}</h3>
      {!au ? <p className="ui-fine">מרכז האוטומציות לא זמין כרגע. ההצעות מופיעות כאן לעיון בלבד.</p> : null}
      <ul>
        {list.map((s) => (
          <li key={s.key}>
            {au ? (
              <label className="gl-au__pick">
                <input type="checkbox" checked={!!on[s.key]} disabled={busy || state[s.key] === 'done'} onChange={(e) => setOn({ ...on, [s.key]: e.target.checked })} />
                <span><b>{s.title}</b><small>{s.why}</small></span>
                {state[s.key] === 'done' && <em className="gl-au__ok">נשמרה</em>}
                {state[s.key] === 'failed' && <em className="gl-au__bad">לא נשמרה</em>}
              </label>
            ) : <span><b>{s.title}</b><small>{s.why}</small></span>}
          </li>
        ))}
      </ul>
      {au && <Btn variant="dark" busy={busy} disabled={!chosen} onClick={apply}><Wand2 aria-hidden="true" /> {chosen ? `להפעיל ${chosen === list.length ? 'את כולן' : `${chosen} אוטומציות`}` : 'הכול נשמר'}</Btn>}
    </section>
  )
}

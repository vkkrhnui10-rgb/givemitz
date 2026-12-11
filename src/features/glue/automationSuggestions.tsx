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
import { opsFor, ruleInputError, type RuleInput } from '../../api/ops'
import { Btn, useToast } from '../../components/ui/kit'
import { errorText } from '../../lib/errors'
import type { Blueprint } from '../generator/types'
import './glue.css'

export interface Suggestion { key: string; title: string; why: string; rule: RuleInput }

/** Pure: which automations fit this blueprint. Every rule passes the same client check as the automations form. */
export function suggestAutomations(bp: Blueprint): Suggestion[] {
  const out: Suggestion[] = []
  const name = bp.name.trim().slice(0, 40)
  out.push({ key: 'opening', title: 'באנר פתיחה', why: 'ביום הראשון, 24 שעות בראש הדף',
    rule: { name: 'באנר פתיחה', trigger: 'campaign_start', triggerParams: { after_minutes: 0 }, action: 'show_banner', actionParams: { text: `${name || 'הקמפיין'} התחיל! כל מעשה טוב נספר`.slice(0, 200), hours: 24 } } })
  if (bp.days > 1 && (bp.daily.length > 0 || bp.messages.daily.length > 0)) out.push({ key: 'daily-message', title: 'הודעה יומית (טיוטה)', why: 'כל ערב ב-20:00 מוכנה טיוטת וואטסאפ עם המספרים של היום. שום דבר לא נשלח לבד.',
    rule: { name: 'הודעה יומית', trigger: 'specific_day', triggerParams: { weekdays: [0, 1, 2, 3, 4, 5, 6], time: '20:00' }, action: 'prepare_whatsapp', actionParams: { template: 'עדכון מ{קמפיין}: כבר {משתתפים} משתתפים ו-{דיווחים} מעשים טובים! ממשיכים: {קישור}' } } })
  out.push({ key: 'last-evening', title: 'שעת כפל בערב האחרון', why: 'שעתיים לפני הסיום נפתחת שעה שבה כל דיווח שווה פי 2 (במגבלות שעות הכפל)',
    rule: { name: 'שעת כפל אחרונה', trigger: 'campaign_end', triggerParams: { before_minutes: 120 }, action: 'double_hour', actionParams: {} } })
  if (bp.certificate) out.push({ key: 'certificates', title: 'תעודות למצטיינים (טיוטה)', why: 'שעה לפני הסיום מוכנה רשימת עשרת המובילים להדפסה',
    rule: { name: 'תעודות סיום', trigger: 'campaign_end', triggerParams: { before_minutes: 60 }, action: 'prepare_certificates', actionParams: { top: 10 } } })
  return out.filter((s) => !ruleInputError(s.rule))
}

/** Preview before saving (read only). */
export function AutomationPreview({ bp }: { bp: Blueprint }) {
  const list = suggestAutomations(bp)
  if (!list.length) return null
  return (
    <section className="gl-au" aria-labelledby="gl-au-p">
      <h3 id="gl-au-p"><Wand2 size={18} aria-hidden="true" /> אוטומציות מוצעות</h3>
      <ul>{list.map((s) => <li key={s.key}><b>{s.title}</b><small>{s.why}</small></li>)}</ul>
      <p className="gl-au__fine">אחרי השמירה אפשר להפעיל אותן בלחיצה אחת, או לבחור רק חלק.</p>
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
    setState(next); setBusy(false)
    const n = Object.values(next).filter((x) => x === 'done').length
    if (n) toast(`${n} אוטומציות נשמרו. אפשר לערוך אותן בלשונית "נתונים ואוטומציות".`)
  }
  const chosen = list.filter((s) => on[s.key] && state[s.key] !== 'done').length
  return (
    <section className="gl-au" aria-labelledby="gl-au-a">
      <h3 id="gl-au-a"><Wand2 size={18} aria-hidden="true" /> אוטומציות מוצעות {campaign.demo && <small>(הדגמה)</small>}</h3>
      {!au ? <p className="gl-au__fine">מרכז האוטומציות לא זמין בשרת הזה. ההצעות מופיעות כאן לעיון בלבד.</p> : null}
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

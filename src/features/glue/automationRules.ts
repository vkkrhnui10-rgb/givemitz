/**
 * ws-glue automation suggestions, pure core (moved here by ws-mcp so the SAME function runs in the app and, bundled, in the
 * givemitz-mcp Edge function: backend/unified/supabase/functions/_shared/generator-core.gen.mjs). No React, no API imports.
 * `check` is the automations form's client check (api/ops ruleInputError) in the app; the server validates again on save.
 */
import type { RuleInput } from '../../api/ops'
import type { Blueprint } from '../generator/types'

export interface Suggestion { key: string; title: string; why: string; rule: RuleInput }

export function suggestAutomationRules(bp: Blueprint, check: (r: RuleInput) => string | null = () => null): Suggestion[] {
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
  return out.filter((s) => !check(s.rule))
}


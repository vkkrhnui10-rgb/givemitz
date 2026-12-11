/**
 * ws-mcp demo store for "טיוטות מ-Claude". The demo build has no Claude connection, so it shows a few EXAMPLE drafts,
 * labelled as examples (demo: true), built by the same generator core the MCP server uses. Decisions are kept locally.
 */
import type { McpDraft, McpDraftsApi } from './mcpDrafts'
import { analyze } from '../features/generator/analyze'
import { buildBlueprint } from '../features/generator/build'
import { todayLocal } from '../features/generator/calendar'
import { suggestAutomationRules } from '../features/glue/automationRules'

const KEY = 'gm-demo-mcp-drafts-v1'
const PROMPT = 'מבצע חנוכה לסניף לשבוע, שישה שבטים, תיבת הפתעה בכל דרגה'
type Stored = Record<string, { status: McpDraft['status']; decidedAt: string; ref?: string }>
const read = (): Stored => { try { const v = JSON.parse(localStorage.getItem(KEY) ?? '{}'); return v && typeof v === 'object' ? v : {} } catch { return {} } }
const write = (s: Stored) => { try { localStorage.setItem(KEY, JSON.stringify(s)) } catch { /* private mode: decisions last for this visit */ } }

let seeds: McpDraft[] | null = null
function seed(): McpDraft[] {
  if (seeds) return seeds
  const today = todayLocal()
  const bp = buildBlueprint(analyze(PROMPT, today), today)
  const at = new Date(Date.now() - 40 * 60e3).toISOString()
  const base = { summary: '', prompt: '', status: 'pending' as const, appliedRef: null, createdAt: at, decidedAt: null, mine: true, demo: true }
  const rules = suggestAutomationRules(bp)
  seeds = [
    { ...base, id: 'demo-mcp-campaign', campaignId: null, kind: 'campaign', title: bp.name, prompt: PROMPT,
      summary: `${bp.days} ימים · ${bp.tasks.length} משימות · ${bp.levels.length} דרגות`, payload: { blueprint: bp, understood: [], questions: [], warnings: [], source: 'rules' } },
    { ...base, id: 'demo-mcp-automations', campaignId: 'demo', kind: 'automations', title: 'אוטומציות מוצעות לקמפיין לדוגמה',
      summary: rules.map((r) => r.title).join(' · '), payload: { rules, created_paused: true } },
    { ...base, id: 'demo-mcp-whatsapp', campaignId: 'demo', kind: 'whatsapp_pack', title: 'חבילת הודעות וואטסאפ', summary: '3 הודעות לעיון. שום דבר לא נשלח.',
      payload: { messages: (['opening', 'reminder', 'closing'] as const).map((k) => ({ type: k, source: 'plan', text: bp.messages[k] })), link_placeholder: '[קישור לקמפיין]' } },
  ]
  return seeds
}
const withState = (d: McpDraft, s: Stored): McpDraft => (s[d.id] ? { ...d, status: s[d.id].status, decidedAt: s[d.id].decidedAt, appliedRef: s[d.id].ref ?? null } : d)

export const demoMcpDrafts: McpDraftsApi = {
  mode: 'demo',
  async list(campaignId) {
    const s = read()
    return seed().filter((d) => d.campaignId === campaignId).map((d) => withState(d, s))
  },
  async decide(id, op, refId) {
    const d = seed().find((x) => x.id === id)
    if (!d) throw new Error('NOT_FOUND')
    const s = read()
    if (s[id] && s[id].status !== op) throw new Error('ALREADY_DECIDED')
    s[id] ??= { status: op, decidedAt: new Date().toISOString(), ...(refId ? { ref: refId } : {}) }
    write(s)
    return withState(d, s)
  },
}

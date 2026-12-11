/**
 * ws-mcp (R66): drafts that Claude prepared for the manager through the GiveMitz MCP connector ("טיוטות מ-Claude").
 * A draft is inert. The manager applies it in the app through the NORMAL app paths (src/features/mcp/apply.ts) or dismisses it.
 * Live: campaign-api mcp-drafts / mcp-draft-decide (R66), only where the build accepted 'mcp-drafts' (VITE_GM_ACCEPTED).
 * Demo: a local store with clearly labelled examples (src/api/demoMcpDrafts.ts).
 */
import type { Campaign } from '../domain/app'
import { api } from './index'
import { lazyApi } from './lazyApi'
import { UnavailableError } from './contracts'
import { mcpDraftsAcceptedFrom } from './mcpAccepted'
export { mcpDraftsAcceptedFrom }

export type McpDraftKind = 'campaign' | 'automations' | 'boxes' | 'flyer_brief' | 'whatsapp_pack'
export type McpDraftStatus = 'pending' | 'applied' | 'dismissed'
export interface McpDraft {
  id: string
  /** null = a new-campaign draft (shown in "my campaigns") */
  campaignId: string | null
  kind: McpDraftKind
  title: string
  summary: string
  /** the manager's own request text (new-campaign drafts) */
  prompt: string
  /** the draft itself, as the generator core built it (plain data; rendered as text only) */
  payload: Record<string, unknown>
  status: McpDraftStatus
  appliedRef: string | null
  createdAt: string
  decidedAt: string | null
  /** prepared through this user's own Claude connection */
  mine: boolean
  demo?: boolean
}
/** Supabase Auth OAuth 2.1 consent for the Claude connector (live only). */
export interface McpConsentDetails { kind: 'consent'; authorizationId: string; clientId: string; clientName: string; clientUri: string; redirectHost: string; scopes: string[]; email: string }
export interface McpConsentApi {
  details(authorizationId: string): Promise<McpConsentDetails | { kind: 'redirect'; url: string }>
  approve(authorizationId: string): Promise<string>
  deny(authorizationId: string): Promise<string>
  grants(): Promise<{ clientId: string; clientName: string; scopes: string[]; grantedAt: string }[]>
  revoke(clientId: string): Promise<void>
}
export interface McpDraftsApi {
  mode: 'demo' | 'live'
  /** live only: the OAuth consent screen and the list of connected Claude clients */
  consent?: McpConsentApi
  list(campaignId: string | null): Promise<McpDraft[]>
  /** Records the manager's decision. 'applied' only after the app applied it through its own paths. */
  decide(id: string, op: 'applied' | 'dismissed', refId?: string): Promise<McpDraft>
}

export const KIND_LABEL: Record<McpDraftKind, string> = {
  campaign: 'קמפיין חדש', automations: 'אוטומציות', boxes: 'תיבות הפתעה', flyer_brief: 'תקציר פלייר', whatsapp_pack: 'הודעות וואטסאפ',
}

const demoLazy: McpDraftsApi = lazyApi<McpDraftsApi>(() => import('./demoMcpDrafts').then((m) => m.demoMcpDrafts), ['list', 'decide'], { mode: 'demo' })

/** The inbox for one campaign: the demo store for demo campaigns, the live adapter's for live ones (when connected). */
export function mcpDraftsFor(c: Pick<Campaign, 'demo'> | null | undefined): McpDraftsApi | null {
  if (!c) return null
  if (c.demo) return demoLazy
  return (api as typeof api & { mcpDrafts?: McpDraftsApi }).mcpDrafts ?? null
}
/** The account inbox (new-campaign drafts): live adapter's in a live build, else the demo store. */
export function mcpDraftsAccount(): McpDraftsApi | null {
  return api.mode === 'live' ? (api as typeof api & { mcpDrafts?: McpDraftsApi }).mcpDrafts ?? null : demoLazy
}

/** Routed (live build) entry: waits for the lazily loaded live adapter; absent unless the build accepted it. */
export function routedMcpDrafts(ready: Promise<{ mcpDrafts?: McpDraftsApi }>, accepted = mcpDraftsAcceptedFrom()): McpDraftsApi | undefined {
  if (!accepted) return undefined
  const m = async () => { const x = (await ready).mcpDrafts; if (!x) throw new UnavailableError('MODULE_NOT_CONNECTED'); return x }
  const k = async () => { const x = (await m()).consent; if (!x) throw new UnavailableError('MODULE_NOT_CONNECTED'); return x }
  return {
    mode: 'live', list: async (c) => (await m()).list(c), decide: async (i, o, r) => (await m()).decide(i, o, r),
    consent: { details: async (i) => (await k()).details(i), approve: async (i) => (await k()).approve(i), deny: async (i) => (await k()).deny(i), grants: async () => (await k()).grants(), revoke: async (c) => (await k()).revoke(c) },
  }
}

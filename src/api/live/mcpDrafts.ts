/**
 * ws-mcp (R66) live inbox: campaign-api mcp-drafts / mcp-draft-decide with the verified session (the Edge takes the user
 * from the token; the SQL enforces the scope). Acknowledgments are checked strictly; malformed rows are refused.
 */
import type { McpConsentApi, McpDraft, McpDraftKind, McpDraftsApi } from '../mcpDrafts'
import { RejectedError } from '../contracts'

type J = Record<string, unknown>
type Call = (kind: 'read' | 'write', action: string, body: J) => Promise<J>
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
const KINDS: McpDraftKind[] = ['campaign', 'automations', 'boxes', 'flyer_brief', 'whatsapp_pack']
const isObj = (v: unknown): v is J => !!v && typeof v === 'object' && !Array.isArray(v)
const bad = (what: string): never => { throw new RejectedError('INVALID_ACK', what) }

export function draftFromServer(x: unknown): McpDraft {
  if (!isObj(x) || !UUID.test(String(x.id)) || !KINDS.includes(x.kind as McpDraftKind) || !['pending', 'applied', 'dismissed'].includes(String(x.status)) || typeof x.title !== 'string' || !isObj(x.payload)) bad('mcp-draft')
  const d = x as J
  return {
    id: String(d.id), campaignId: typeof d.campaign_id === 'string' && UUID.test(d.campaign_id) ? d.campaign_id : null, kind: d.kind as McpDraftKind, title: String(d.title),
    summary: typeof d.summary === 'string' ? d.summary : '', prompt: typeof d.prompt === 'string' ? d.prompt : '', payload: d.payload as J, status: d.status as McpDraft['status'],
    appliedRef: typeof d.applied_ref === 'string' && UUID.test(d.applied_ref) ? d.applied_ref : null, createdAt: String(d.created_at ?? ''), decidedAt: typeof d.decided_at === 'string' ? d.decided_at : null, mine: d.mine !== false,
  }
}

/** Raw Supabase Auth OAuth server calls (src/api/live/session.ts oauth). */
export interface RawOAuth {
  details(id: string): Promise<unknown>; approve(id: string): Promise<string>; deny(id: string): Promise<string>; grants(): Promise<unknown>; revoke(clientId: string): Promise<void>
}
/** Only an https URL (or the loopback http a desktop client may register) is ever followed after consent. */
export function safeRedirect(u: unknown): string {
  try { const x = new URL(String(u)); if (x.protocol === 'https:' || (x.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(x.hostname))) return x.href } catch { /* fallthrough */ }
  throw new RejectedError('INVALID_REDIRECT')
}
export function liveConsent(o: RawOAuth): McpConsentApi {
  return {
    async details(id) {
      const d = await o.details(id) as J
      if (isObj(d) && typeof d.redirect_url === 'string' && !('authorization_id' in d)) return { kind: 'redirect', url: safeRedirect(d.redirect_url) }
      if (!isObj(d) || typeof d.authorization_id !== 'string' || !isObj(d.client) || !UUID.test(String(d.client.id))) bad('oauth-details')
      const c = d.client as J
      return { kind: 'consent', authorizationId: String(d.authorization_id), clientId: String(c.id), clientName: String(c.name ?? ''), clientUri: typeof c.uri === 'string' ? c.uri : '',
        redirectHost: (() => { try { return new URL(String(d.redirect_uri)).host } catch { return '' } })(), scopes: typeof d.scope === 'string' ? d.scope.split(/\s+/).filter(Boolean) : [], email: isObj(d.user) ? String(d.user.email ?? '') : '' }
    },
    approve: async (id) => safeRedirect(await o.approve(id)),
    deny: async (id) => safeRedirect(await o.deny(id)),
    async grants() {
      const g = await o.grants()
      return (Array.isArray(g) ? g : []).filter((x) => isObj(x) && isObj(x.client)).map((x) => ({ clientId: String((x.client as J).id), clientName: String((x.client as J).name ?? ''), scopes: Array.isArray(x.scopes) ? x.scopes.map(String) : [], grantedAt: String(x.granted_at ?? '') }))
    },
    revoke: (clientId) => o.revoke(clientId),
  }
}

export function createLiveMcpDrafts(deps: { call: Call; oauth?: RawOAuth }): McpDraftsApi {
  return {
    mode: 'live',
    ...(deps.oauth ? { consent: liveConsent(deps.oauth) } : {}),
    async list(campaignId) {
      const x = await deps.call('read', 'mcp-drafts', campaignId ? { campaign_id: campaignId } : {})
      if (!Array.isArray(x.drafts) || (x.campaign_id ?? null) !== (campaignId ? campaignId.toLowerCase() : null)) bad('mcp-drafts')
      return (x.drafts as unknown[]).map(draftFromServer).filter((d) => (campaignId ? d.campaignId === campaignId.toLowerCase() : d.campaignId === null))
    },
    async decide(id, op, refId) {
      const x = await deps.call('write', 'mcp-draft-decide', { draft_id: id, op, ...(refId ? { ref_id: refId } : {}) })
      const d = draftFromServer(x.draft)
      if (d.id !== id.toLowerCase() || d.status !== op) bad('mcp-draft-decide')
      return d
    },
  }
}

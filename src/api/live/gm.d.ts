/**
 * Types for the vendored backend integration modules (src/vendor/gm, synced by scripts/sync-integration.mjs).
 * Only the surface the web app uses. The modules themselves are the R37+ source and are not edited here.
 */
declare module 'gm/integration/product-runtime.mjs' {
  export class RuntimeError extends Error { code: string }
  export interface RuntimeSession { userId: string; sessionId: string; accessToken: string }
  export interface WorkspaceApi {
    workspace(action: string, fields?: Record<string, unknown>): Promise<any>
    campaign(action: string, fields?: Record<string, unknown>): Promise<any>
    myCampaigns(): Promise<any>
    ownedCampaigns(): Promise<{ campaigns: any[] }>
    /** Operator (Control) routes: the Edge requires an aal2 session and an operator account. */
    control(action: string, fields?: Record<string, unknown>): Promise<any>
    health(): Promise<any>
    accounts(page?: { limit?: number; offset?: number }): Promise<any>
    suspend(o: { user_id: string; suspended: boolean; reason: string }): Promise<any>
    prices(): Promise<any>
  }
  export interface CampaignScope {
    campaignId: string
    results: { preview(): Promise<any>; approve(o: { confirmed: true; requestId: string; digest: string; version: number }): Promise<any> }
    api: { dashboard(): Promise<any>; queue(cursor?: Record<string, unknown>): Promise<any>; participants(cursor?: Record<string, unknown>): Promise<any>; missions(): Promise<any>; ownerPrices(): Promise<any>; workspace(action: string, fields?: Record<string, unknown>): Promise<any>; campaign(action: string, fields?: Record<string, unknown>): Promise<any> }
    close(): void
  }
  export interface AccountScope { userId: string; api: WorkspaceApi; openCampaign(id: string): CampaignScope; close(): void }
  export type FlushResult = { client_request_id: string; status: 'accepted' | 'rejected' | 'retry'; code?: string; submission_id?: string }
  export interface ParticipantScope {
    ready(): Promise<void>
    enqueue(r: { missionId: string; requestId: string; quantity: number; answers: Record<string, unknown> }, options?: Record<string, unknown>): string
    flush(): Promise<FlushResult[]>
    acknowledge(requestId: string): void
    claimDailyTicket(o: { confirmed: true }): Promise<{ claimed: boolean; already_claimed: boolean }>
    history(o?: { cursor?: string | null; limit?: number }): Promise<{ reports: any[]; next_cursor: string | null; points_total?: number; group_id?: string | null }>
    status(): { pending: number; terminal: number; busy: boolean; closed: boolean }
    close(): void
    invalidate(): void
  }
  export interface ProductRuntime {
    capabilities: Record<string, boolean>
    openAccount(s: { userId: string; sessionId: string }): AccountScope
    openParticipant(s: { campaignId: string; runId: string; profileId: string; deviceToken: string }): ParticipantScope
    subscribePublic(slug: string, listener: (s: { status: 'loading' | 'ready' | 'unavailable'; code?: string; data: any }) => void): () => void
    resetAccount(): void
    resetParticipant(o?: { confirmed?: boolean }): void
    dispose(): void
  }
  export function createProductRuntime(o: {
    projectUrl: string; publishableKey: string; readSession: () => Promise<RuntimeSession | null>; fetchImpl?: typeof fetch; visibility?: unknown
    confirmExport: (...a: unknown[]) => Promise<boolean>; acceptedFeatures?: Record<string, boolean>; openReportStore?: unknown
  }): ProductRuntime
}
declare module 'gm/integration/public-snapshot-client.mjs' {
  export type PublicSnapshotState = { status: 'loading' | 'ready' | 'unavailable'; code?: string; data: any }
  export function createPublicSnapshotClient(o: { projectUrl: string; fetchImpl?: typeof fetch }): { subscribe(slug: string, listener: (s: PublicSnapshotState) => void): () => void; dispose(): void }
  export function snapshotFinishState(data: unknown, now?: number): { phase: string; ageMs: number | null; delayed: boolean; resultsProvisional: boolean }
}
declare module 'gm/integration/report-batch-client.mjs' {
  export function createReportTransport(o: { url: string; publishableKey: string; fetchImpl?: typeof fetch }): (body: Record<string, unknown>) => Promise<{ status: number; data: any; retryAfterMs?: number }>
}
declare module 'gm/integration/workspace-client.mjs' {
  export class WorkspaceError extends Error { code: string; status: number }
}
declare module 'gm/integration/campaign-media-client.mjs' {
  export function prepareCampaignMedia(file: Blob, kind: 'cover' | 'logo'): Promise<Blob>
  export function uploadCampaignMedia(o: { supabaseUrl: string; publishableKey: string; getAccessToken: () => Promise<string | null>; campaignId: string; kind: 'cover' | 'logo'; file: Blob; requestId: string; fetcher?: typeof fetch }): Promise<{ provider: 'r2'; public_url: string; path: string }>
}
declare module 'gm/integration/results-control-client.mjs' {
  export function createResultsClient(o: { campaignId: string; call: (action: string, fields: Record<string, unknown>) => Promise<unknown> }): { preview(): Promise<any>; approve(o: { confirmed: true; requestId: string; digest: string; version: number }): Promise<any> }
}

/** Types for the vendored reward-shop client (src/vendor/gm/integration/reward-shop-client.mjs). Only what modules.ts uses. */
declare module 'gm/integration/reward-shop-client.mjs' {
  export function createRewardShopParticipant(o: {
    enabled: boolean; campaignId: string; runId: string; profileId: string; deviceToken: string
    transport: (body: Record<string, unknown>) => Promise<{ status: number; data: any }>
  }): {
    view(): Promise<any>
    buy(o: { itemId: string; version: number; requestId: string; confirmed: true }): Promise<any>
  }
  export function createRewardShopOwner(o: {
    enabled: boolean; campaignId: string
    call: (action: string, body: Record<string, unknown>) => Promise<any>
  }): {
    catalog(): Promise<any>
    toggle(o: { enabled: boolean; version: number; confirmed: true }): Promise<any>
    saveItem(o: Record<string, unknown> & { confirmed: true }): Promise<any>
    orders(o: { afterId: string | null; limit: number }): Promise<any>
    resolve(o: { orderId: string; state: 'FULFILLED' | 'CANCELLED'; confirmed: true }): Promise<any>
  }
}

/** Types for the vendored private proof client (src/vendor/gm/integration/private-proof-client.mjs). Only what proof.ts uses. */
declare module 'gm/integration/private-proof-client.mjs' {
  export function prepareProofImage(file: Blob): Promise<Blob>
  export function createPrivateProofClient(o: {
    supabaseUrl: string; publishableKey: string; getAccessToken: () => Promise<string | null>; fetchImpl?: typeof fetch
  }): {
    upload(o: { campaignId: string; runId: string; missionId: string; profileId: string; deviceToken: string; requestId: string; file: Blob }): Promise<{ request_id: string; status: 'READY' }>
  }
}

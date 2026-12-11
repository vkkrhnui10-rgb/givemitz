/** Types for the vendored reward-shop client (src/vendor/gm/integration/reward-shop-client.mjs). Only what modules.ts uses. */
declare module 'gm/integration/reward-shop-client.mjs' {
  export function createRewardShopParticipant(o: {
    enabled: boolean; campaignId: string; runId: string; profileId: string; deviceToken: string
    transport: (body: Record<string, unknown>) => Promise<{ status: number; data: any }>
  }): {
    view(): Promise<any>
    buy(o: { itemId: string; version: number; requestId: string; confirmed: true }): Promise<any>
  }
}

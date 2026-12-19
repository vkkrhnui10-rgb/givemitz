/** Types for the vendored raffle clients and the R79 review validator (src/vendor/gm). Only what raffleDraws.ts uses. */
/* eslint-disable @typescript-eslint/no-explicit-any */
declare module 'gm/integration/daily-raffle-client.mjs' {
  export function createDailyRaffleClient(o: { enabled: boolean; campaignId: string; call: (action: string, body: Record<string, unknown>) => Promise<any> }): {
    status(runId: string): Promise<any>
    draw(o: { runId: string; day: string; requestId: string; confirmed: true }): Promise<any>
  }
  export function approveDailyRaffles(o: { enabled: boolean; call: (action: string, body: Record<string, unknown>) => Promise<any>; options: { confirmed: true; campaignId: string; schedule: Record<string, string[]> } }): Promise<any>
}
declare module 'gm/integration/final-raffle-client.mjs' {
  export function createFinalRaffleClient(o: { enabled: boolean; campaignId: string; call: (action: string, body: Record<string, unknown>) => Promise<any> }): {
    status(runId: string): Promise<any>
    draw(o: { runId: string; requestId: string; confirmed: true }): Promise<any>
  }
  export function approveFinalRaffle(o: { enabled: boolean; call: (action: string, body: Record<string, unknown>) => Promise<any>; options: { confirmed: true; campaignId: string; prizes: string[]; termsText: string } }): Promise<any>
}
declare module 'gm/integration/raffle-client.mjs' {
  export function approveRaffle(o: { enabled: boolean; call: (action: string, body: Record<string, unknown>) => Promise<any>; options: { confirmed: true; campaignId: string; prizeName: string; termsText: string } }): Promise<any>
}
declare module 'gm/supabase/functions/campaign-workspace/raffle-review.mjs' {
  export function raffleReview(x: unknown, campaignId: string): any
}

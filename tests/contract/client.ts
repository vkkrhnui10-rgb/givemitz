/** Client side of the contract tests: the real live adapter (all features accepted) talking to the real Edge handlers. */
import { createLiveAdapter } from '../../src/api/live/liveAdapter'
import { accessToken, edgeNetwork, PROJECT, USER, type Db } from './edge-harness'

export class MemStorage implements Storage {
  m = new Map<string, string>()
  get length() { return this.m.size }
  clear() { this.m.clear() }
  getItem(k: string) { return this.m.get(k) ?? null }
  key(i: number) { return [...this.m.keys()][i] ?? null }
  removeItem(k: string) { this.m.delete(k) }
  setItem(k: string, v: string) { this.m.set(k, String(v)) }
}
export const FUNCTIONS = ['campaign-api', 'campaign-workspace', 'commerce-api', 'platform-admin', 'studio-editor', 'grow-make-billing', 'campaign-proof']
export const ALL_ACCEPTED = { studioPro: true, autoApproval: true, publicMedia: true, results: true, billing: true, privateProof: true, studioHistory: true, rewardShop: true, surpriseBoxes: true, generator: true, missionRules: true, commerce: true, adminConsole: true, schools: true, city: true, quizLive: true, extras: true, raffleDraws: true, operatorView: true }
export const SESSION = '00000000-0000-4000-8000-000000000002'

export async function liveClient() {
  let db: Db = () => { throw new Error('no db for this call') }
  const net = await edgeNetwork(FUNCTIONS, () => db)
  const local = new MemStorage(), tab = new MemStorage()
  const session = { userId: USER, sessionId: SESSION, accessToken: accessToken(), email: 'owner@givemitz.test', emailVerified: true, name: 'מנהלת' }
  const api = createLiveAdapter({ projectUrl: PROJECT, publishableKey: 'sb_publishable_test_key_123', turnstileSiteKey: '0x4AAAAAAAtestsitekey', publicOrigin: 'https://app.givemitz.test', accepted: ALL_ACCEPTED }, {
    fetchImpl: net.fetchImpl, local, tab, readRetryDelays: [],
    session: { read: async () => session, signInWithGoogle: async () => { throw new Error('x') }, signInWithPassword: async () => { throw new Error('x') }, signUp: async () => { throw new Error('x') }, signOut: async () => {} } as any,
  })
  return { api, net, local, tab, setDb: (d: Db) => { db = d } }
}

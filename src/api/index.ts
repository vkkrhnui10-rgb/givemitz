/**
 * The ONE entry point screens use. Mode is a deployment fact, never a user/localStorage choice:
 * - no live config  → the demo adapter (everything flagged demo, local only)
 * - live config     → the live adapter (loaded on demand); the marked example campaign (`demo`) stays on
 *                     the demo adapter, every other campaign is live and never falls back to demo data.
 */
import { LIVE, type LiveConfig } from '../config/live'
import { demoAdapter } from './demoAdapter'
import type { GiveMitzApi } from './contracts'
import { routedModules } from './routedModules'
import { routedBoxes } from './boxes' // ws-boxes
import { routedExtras } from './extras' // R73/R74/R75
import { routedRaffleDraws } from './raffleDraws' // R29/R36/R79
import { routedOperatorView } from './operatorView' // R82
import { routedAccount } from './account' // R102
import { routedQuiz } from './quiz' // GiveMitz Live
import { routedOps } from './routedOps' // ws-ops
import { opsAcceptedFrom } from './opsAccepted' // ws-ops
// ---- ws-participant ----
import { routedParticipantKit } from './routedParticipantKit'
import { routedCommerce } from './routedCommerce' // ws-commerce
import { routedSchools } from './schools' // ws-schools
import { routedCity } from './city' // ws-city
import { routedGenerator } from './routedGenerator'
import { routedMcpDrafts } from './mcpDrafts' // ws-mcp

const DEMO_ID = 'demo'
/** A promise whose work starts with its first `then`, so passing it around costs nothing. */
const lazyPromise = <T>(load: () => Promise<T>): Promise<T> => ({
  then: (ok, no) => load().then(ok, no), catch: (no) => load().catch(no), finally: (f) => load().finally(f), [Symbol.toStringTag]: 'Promise',
} as Promise<T>)
/** One load for everybody; a failed one is forgotten, so the next caller tries again (a phone that lost its connection for a moment). */
const once = <T>(work: () => Promise<T>) => { let p: Promise<T> | null = null; return () => (p ??= work().catch((e) => { p = null; throw e })) }
const startsLater = (l: Location) => !l.search && (/^\/c\/[a-z0-9-]+\/?$/.test(l.pathname) || /^#\/c\/[a-z0-9-]+$/.test(l.hash) || (l.pathname === '/' && /^(#\/?)?$/.test(l.hash)))
type Live = GiveMitzApi

/** Same facts the live adapter reports, known synchronously from the deployment config. */
export const liveCapabilities = (cfg: LiveConfig): GiveMitzApi['capabilities'] => ({ enrollment: !!cfg.turnstileSiteKey, reporting: true, checkout: !!cfg.accepted?.billing, autoApproval: !!cfg.accepted?.autoApproval, featureToggles: true, media: !!cfg.accepted?.publicMedia, results: !!cfg.accepted?.results, team: true })

function routed(cfg: LiveConfig): GiveMitzApi {
  // The live layer (sign-in, organiser and participant calls: 90 KB) starts loading right away, except on the two pages most
  // people open first. The home page asks for it when it is done; a campaign page needs only its public data (a few KB,
  // publicWatch) to be on the screen, and the first thing that wants more brings the rest. `?code=` is a sign-in returning.
  const pub = lazyPromise(once(() => import('./live/publicWatch').then((m) => m.createPublicWatch(cfg.projectUrl))))
  const load = once(async () => { const [m, watch] = await Promise.all([import('./live/boot'), pub]); return m.boot(cfg, watch) as Live })
  const ready = lazyPromise(load)
  const first = startsLater(location) ? (location.hash.startsWith('#/c/') || location.pathname.startsWith('/c/') ? 1200 : 2500) : null
  if (first === null) load().catch(() => {})
  else {
    const warm = () => window.setTimeout(() => { load().catch(() => {}) }, first)
    if (document.readyState === 'complete') warm(); else addEventListener('load', warm, { once: true })
  }
  const pick = async (id: string): Promise<GiveMitzApi> => (id === DEMO_ID ? demoAdapter : ready)
  return {
    mode: 'live',
    signUpFirst: true,
    capabilities: liveCapabilities(cfg),
    auth: {
      current: async () => (await ready).auth.current(),
      signInWithGoogle: async (to) => (await ready).auth.signInWithGoogle(to),
      signInWithEmail: async (e, p) => (await ready).auth.signInWithEmail(e, p),
      signUpWithEmail: async (e, p, to) => (await ready).auth.signUpWithEmail!(e, p, to),
      requestReset: async (e) => (await ready).auth.requestReset!(e),
      recovering: async () => (await ready).auth.recovering!(),
      setPassword: async (p) => (await ready).auth.setPassword!(p),
      signOut: async () => (await ready).auth.signOut(),
    },
    campaigns: {
      list: async () => (await ready).campaigns.list(),
      get: async (id) => (await pick(id)).campaigns.get(id),
      bySlug: async (slug) => (await pick(slug)).campaigns.bySlug(slug),
      slugAvailable: async (slug, except) => (await ready).campaigns.slugAvailable(slug, except),
      create: async (input) => (await ready).campaigns.create(input),
      update: async (id, patch) => (await pick(id)).campaigns.update(id, patch),
      setState: async (id, st, o) => (await pick(id)).campaigns.setState(id, st, o),
      extend: async (id, end) => (await pick(id)).campaigns.extend(id, end),
      doubleHour: async (id, op) => (await pick(id)).campaigns.doubleHour(id, op),
    },
    snapshot: async (id) => (await pick(id)).snapshot(id),
    watchPublic: (slug, listener) => {
      if (slug === DEMO_ID) return demoAdapter.watchPublic(slug, listener)
      let stop: (() => void) | null = null, gone = false
      listener({ status: 'loading' })
      pub.then((w) => { if (!gone) stop = w.watch(slug, listener) }, () => { if (!gone) listener({ status: 'unavailable', code: 'TEMPORARY' }) })
      return () => { gone = true; stop?.() }
    },
    reports: {
      submit: async (r, more) => (await pick(r.campaignId)).reports.submit(r, more),
      forProfile: async (cid, pid) => (await pick(cid)).reports.forProfile(cid, pid),
      list: async (cid) => (await pick(cid)).reports.list(cid),
      decide: async (cid, ids, d, reason) => (await pick(cid)).reports.decide(cid, ids, d, reason),
    },
    participants: async (cid, q) => (await pick(cid)).participants(cid, q),
    profiles: {
      register: async (cid, p, o) => (await pick(cid)).profiles.register(cid, p, o),
      restore: async (cid, code) => (await pick(cid)).profiles.restore(cid, code),
      assign: async (cid, pid, gid) => (await pick(cid)).profiles.assign(cid, pid, gid),
      surprise: async (cid, pid) => (await pick(cid)).profiles.surprise!(cid, pid),
      goal: async (cid, pid) => (await pick(cid)).profiles.goal(cid, pid),
      setGoal: async (cid, pid, g) => (await pick(cid)).profiles.setGoal(cid, pid, g),
      adjust: async (cid, pid, d, r) => (await pick(cid)).profiles.adjust(cid, pid, d, r),
    },
    features: { list: async (cid) => (await pick(cid)).features.list(cid), set: async (cid, f, on) => (await pick(cid)).features.set(cid, f, on) },
    media: { upload: async (cid, kind, file) => (await pick(cid)).media.upload(cid, kind, file) },
    team: {
      list: async (cid) => (await pick(cid)).team.list(cid),
      invite: async (cid, v) => (await pick(cid)).team.invite(cid, v),
      revoke: async (cid, u) => (await pick(cid)).team.revoke(cid, u),
      cancelInvite: async (cid, i) => (await pick(cid)).team.cancelInvite(cid, i),
      accept: async (t) => (await ready).team.accept(t),
      mine: async () => (await ready).team.mine(),
      overview: async (cid) => (await pick(cid)).team.overview(cid),
      people: async (cid) => (await (await pick(cid)).team.people?.(cid)) ?? [],
      queue: async (cid) => (await pick(cid)).team.queue(cid),
    },
    control: {
      mfaState: async () => (await ready).control.mfaState(),
      enrollMfa: async () => (await ready).control.enrollMfa(),
      verifyMfa: async (f, c) => (await ready).control.verifyMfa(f, c),
      overview: async () => (await ready).control.overview(),
      health: async () => (await ready).control.health(),
      accounts: async (o) => (await ready).control.accounts(o),
      suspend: async (u, s, r) => (await ready).control.suspend(u, s, r),
      campaigns: async () => (await ready).control.campaigns(),
      campaign: async (id) => (await ready).control.campaign(id),
      extend: async (id, e, r) => (await ready).control.extend(id, e, r),
      prices: async () => (await ready).control.prices(),
      grant: async (id, v) => (await ready).control.grant(id, v),
      setCapacity: async (id, n, why) => (await ready).control.setCapacity(id, n, why),
      recordPayment: async (id, v) => (await ready).control.recordPayment(id, v),
      discounts: async (id) => (await ready).control.discounts(id),
      saveDiscount: async (id, v) => (await ready).control.saveDiscount(id, v),
    },
    results: { preview: async (cid) => (await pick(cid)).results.preview(cid), approve: async (cid, v) => (await pick(cid)).results.approve(cid, v) },
    studio: {
      options: async (cid) => (await pick(cid)).studio.options(cid),
      draft: async (cid, t) => (await pick(cid)).studio.draft(cid, t),
      message: async (cid, t, o) => (await pick(cid)).studio.message(cid, t, o),
      list: async (cid) => (await pick(cid)).studio.list(cid),
      get: async (cid, id) => (await pick(cid)).studio.get(cid, id),
      save: async (cid, v) => (await pick(cid)).studio.save(cid, v),
      remove: async (cid, id, v) => (await pick(cid)).studio.remove(cid, id, v),
      brand: async (cid) => (await pick(cid)).studio.brand(cid),
      saveBrand: async (cid, b, v) => (await pick(cid)).studio.saveBrand(cid, b, v),
      fonts: async (cid) => (await pick(cid)).studio.fonts(cid),
      templates: async (cid) => (await pick(cid)).studio.templates(cid),
      template: async (cid, id, v) => (await pick(cid)).studio.template(cid, id, v),
      saveTemplate: async (cid, v) => (await pick(cid)).studio.saveTemplate(cid, v),
      removeTemplate: async (cid, id, v) => (await pick(cid)).studio.removeTemplate(cid, id, v),
      history: async (cid, id) => (await pick(cid)).studio.history(cid, id),
      historyGet: async (cid, id, v) => (await pick(cid)).studio.historyGet(cid, id, v),
      // A demo campaign saves everything locally; a live one only what this deployment accepted.
      features: (cid) => (cid === DEMO_ID ? demoAdapter.studio.features(cid) : { proSave: !!cfg.accepted?.studioPro }),
    },
    modules: routedModules(ready),
    boxes: routedBoxes(ready), // ws-boxes
    extras: routedExtras(ready), // R73/R74/R75
    raffleDraws: routedRaffleDraws(ready), // R29/R36/R79
    operatorView: routedOperatorView(ready), // R82
    account: routedAccount(ready), // R102
    quiz: routedQuiz(ready), // GiveMitz Live
    ops: routedOps(ready, opsAcceptedFrom()), // ws-ops
    participantKit: routedParticipantKit(ready, { privateProof: !!cfg.accepted?.privateProof }), // ws-participant
    ...routedCommerce(ready, cfg), // ws-commerce
    schools: routedSchools(ready), // ws-schools
    city: routedCity(ready), // ws-city (R67; screens use cityApi(): only where the build accepted 'city')
    generator: routedGenerator(ready), // R57 plans, my templates, advanced duplication
    mcpDrafts: routedMcpDrafts(ready), // ws-mcp (R66; only where the build accepted 'mcp-drafts')
    billing: {
      checkout: async (cid, plan, o) => (await pick(cid)).billing.checkout(cid, plan, o),
      quote: async (cid) => (await pick(cid)).billing.quote(cid),
      status: async (id) => (await ready).billing.status(id),
    },
  }
}

/** Screens import only `api`. */
export const api: GiveMitzApi = LIVE ? routed(LIVE) : demoAdapter
/** True when this build talks to a real backend. The example campaign is still marked demo. */
export const isLiveBuild = !!LIVE
/** Per-campaign capability facts (the example campaign is demo even in a live build). */
export const capsFor = (campaignId?: string) => (campaignId === DEMO_ID || !LIVE ? demoAdapter.capabilities : api.capabilities)
export * from './contracts'

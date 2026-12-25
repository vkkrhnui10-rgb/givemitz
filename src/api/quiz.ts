/**
 * GiveMitz Live (quizzes) API. One contract, two stores: demo (this browser, with labelled simulated players) and live
 * (campaign-api quiz-* routes, server R72). Every quiz belongs to a campaign; every player is a participant of that
 * campaign (the same profile, group and points). The server decides state, time, answers and points.
 */
import type { Campaign } from '../domain/app'
import { api } from './index'
import { lazyApi } from './lazyApi'
import { UnavailableError } from './contracts'
import { liveAccepted } from '../config/accepted'
import type { MediaServer } from '../features/quiz/media'
import type { HostAction, HostView, MyView, PublicView, Quiz, RunReport, RunState } from '../features/quiz/engine'

export interface RunSummary { runId: string; quizId: string; title: string; code: string; state: RunState; practice: boolean; createdAt: string; players: number }
/** the line callers dial, when the operator connected one (R103) */
export interface PhoneLine { number: string; enabled: boolean; callers: number }
export interface CampaignQuizzes { quizzes: Quiz[]; runs: RunSummary[]; phone?: PhoneLine | null }
/** What the campaign page shows a participant: upcoming quizzes and the one running now. No questions. */
export interface QuizTeaser { quizId: string; title: string; coverEmoji: string; scheduledAt: string | null; live: { code: string; state: RunState; players: number } | null; lastResult: { runId: string; title: string } | null }
export interface CodeLookup { campaignId: string; slug: string; runId: string; title: string; state: RunState; demo: boolean }
/** Realtime hint channel: a private topic the server pushes the public view to. Optional; without it the client polls. */
/** rx: the reactions topic (R76): a player's token may send there, the host's and the screen's may listen */
export interface Channel { topic: string; token: string; url: string; key: string; expiresAt: number; rx?: string }
export interface PlayerState { view: PublicView; me: MyView; channel: Channel | null }

export type QuizDraft = Omit<Quiz, 'id' | 'version' | 'updatedAt' | 'campaignId'> & { id?: string; version?: number }

export interface QuizApi {
  mode: 'demo' | 'live'
  // owner
  list(campaignId: string): Promise<CampaignQuizzes>
  save(campaignId: string, q: QuizDraft): Promise<Quiz>
  archive(campaignId: string, quizId: string): Promise<void>
  /** allow joining by phone call in this campaign (only where `list` returned a phone line) */
  setPhone?(campaignId: string, enabled: boolean): Promise<PhoneLine>
  /** a picture for a question. Null when this build has no public media storage: the editor then offers none. */
  uploadImage?(campaignId: string, file: File): Promise<string>
  /** false: `uploadImage` is not connected in this build */
  images?: boolean
  duplicate(campaignId: string, quizId: string): Promise<Quiz>
  startRun(campaignId: string, quizId: string, practice: boolean): Promise<{ runId: string; code: string }>
  /** screenKey: goes into the link of the big screen, so that only the host's own screen shows names */
  host(campaignId: string, runId: string): Promise<{ view: HostView; channel: Channel | null; screenKey?: string }>
  /** expected = the version the host's screen shows. A stale version is refused, so two hosts never step on each other. */
  act(campaignId: string, runId: string, a: HostAction, expected: number, requestId: string): Promise<HostView>
  report(campaignId: string, runId: string): Promise<RunReport>
  // public
  lookup(code: string): Promise<CodeLookup | null>
  screen(code: string, key?: string): Promise<{ view: PublicView; channel: Channel | null }>
  teasers(campaignId: string): Promise<QuizTeaser[]>
  // participant
  join(campaignId: string, profileId: string, runId: string, avatar: string): Promise<PlayerState>
  state(campaignId: string, profileId: string, runId: string): Promise<PlayerState>
  answer(campaignId: string, profileId: string, runId: string, q: number, choice: string[], requestId: string): Promise<{ accepted: true }>
  /** a fresh channel token for a joined player (live tokens last 15 minutes; the page renews before that). Demo: null. */
  renew?(campaignId: string, profileId: string, runId: string): Promise<Channel | null>
  /** an emoji to the big screen. Optional: present only where the server supports it (demo now; live after the server update). */
  react?(campaignId: string, profileId: string, runId: string, emoji: string): Promise<void>
  // media (host voice): the SFU is reached only through the server. Demo: not connected (said so on screen).
  hostMedia(campaignId: string, runId: string): MediaServer
  listenMedia(campaignId: string, profileId: string, runId: string): MediaServer
}

const notHere = async (): Promise<never> => { throw new UnavailableError('MEDIA_DEMO') }
/** Demo: the host can test the microphone locally, but nothing is broadcast. */
export const demoMediaServer: MediaServer = { publish: notHere, listen: notHere, answer: notHere, closeTracks: notHere, stop: async () => {} }

export const liveQuizAccepted = () => liveAccepted('quizLive')

const METHODS = ['list', 'save', 'archive', 'duplicate', 'startRun', 'host', 'act', 'report', 'lookup', 'screen', 'teasers', 'join', 'state', 'answer', 'react', 'renew', 'uploadImage', 'setPhone'] as const
const demoQuizLazy: QuizApi = lazyApi<QuizApi>(() => import('./demoQuiz').then((m) => m.demoQuiz), METHODS, { mode: 'demo', images: true, hostMedia: () => demoMediaServer, listenMedia: () => demoMediaServer })

/** The quiz API for this campaign, or null when the live build has not accepted the quiz server yet. */
export function quizFor(c: Pick<Campaign, 'demo'> | null | undefined): QuizApi | null {
  if (!c) return null
  if (c.demo) return demoQuizLazy
  if (!liveQuizAccepted()) return null
  return (api as typeof api & { quiz?: QuizApi }).quiz ?? null
}
/** For screens opened by code only (player link, projector): demo codes start with 9, live codes never do. */
export function quizForCode(code: string): QuizApi | null {
  if (code.startsWith('9')) return demoQuizLazy
  if (!liveQuizAccepted()) return null
  return (api as typeof api & { quiz?: QuizApi }).quiz ?? null
}

export function routedQuiz(ready: Promise<{ quiz?: QuizApi }>): QuizApi {
  const b = async () => { const x = (await ready).quiz; if (!x) throw new UnavailableError('MODULE_NOT_CONNECTED'); return x }
  const out: Record<string, unknown> = { mode: 'live', images: liveAccepted('publicMedia') }
  for (const k of METHODS) out[k] = async (...a: unknown[]) => ((await b())[k] as (...x: unknown[]) => unknown)(...a)
  const lazyServer = (pick: (q: QuizApi) => MediaServer): MediaServer => ({
    publish: async (o, t) => pick(await b()).publish(o, t), listen: async (v) => pick(await b()).listen(v), answer: async (s, a) => pick(await b()).answer(s, a),
    closeTracks: async (s, m) => pick(await b()).closeTracks(s, m), stop: async () => pick(await b()).stop(),
  })
  out.hostMedia = (c: string, r: string) => lazyServer((q) => q.hostMedia(c, r))
  out.listenMedia = (c: string, p: string, r: string) => lazyServer((q) => q.listenMedia(c, p, r))
  return out as unknown as QuizApi
}

export const avatarKey = (campaignId: string) => `givemitz:quiz:avatar:${campaignId}`

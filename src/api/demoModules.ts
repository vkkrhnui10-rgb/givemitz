/**
 * DEMO modules: a local simulation of the R54 rules so the demo can be tried. Everything stays in this browser and
 * the UI labels it as demo. The quiz key is kept apart from the campaign object (as the server keeps it apart from
 * every public read); the answer goes through the same demo report path, then the demo "grader" decides it.
 */
import { demoAdapter } from './demoAdapter'
import { RejectedError } from './contracts'
import type { ModulesApi, QuizKey } from './modules'
import { flashInputError, quizInputError } from './modules'
import type { OwnerShopApi } from './ownerShop'
import { demoOwnerShop, demoShopBuy, demoShopView } from './demoShop' // ws-shop: the demo reward shop (owner + participant)

type Keys = Record<string, { options: string[]; correct: string; version: number; answered: boolean }>
const keyOf = (cid: string) => `givemitz:demo:quizkey:${cid}`
const ansOf = (cid: string) => `givemitz:demo:quizans:${cid}`
const read = <T,>(k: string, f: T): T => { try { const v = localStorage.getItem(k); return v ? (JSON.parse(v) as T) : f } catch { return f } }
const write = (k: string, v: unknown) => { try { localStorage.setItem(k, JSON.stringify(v)) } catch { /* ignore */ } }

async function campaign(cid: string) {
  const c = await demoAdapter.campaigns.get(cid)
  if (!c) throw new RejectedError('INVALID_ID')
  return c
}

function keyView(k: Keys[string] | undefined, version: number): QuizKey {
  return k ? { configured: true, options: k.options, correct: k.correct, version: k.version, locked: k.answered } : { configured: false, options: [], correct: null, version, locked: false }
}

export const demoModules: ModulesApi & OwnerShopApi = {
  ...demoOwnerShop,
  shopView: demoShopView,
  shopBuy: demoShopBuy,
  mode: 'demo',
  async setDailyChallenge(cid, on) {
    const before = (await demoAdapter.features.list(cid)).find((f) => f.id === 'daily-challenge')?.enabled === true
    const f = await demoAdapter.features.set(cid, 'daily-challenge', on)
    return { on: f.enabled, changed: before !== f.enabled }
  },
  async flashWindow(cid, taskId, w) {
    const c = await campaign(cid)
    const t = c.tasks.find((x) => x.id === taskId)
    if (!t) throw new RejectedError('INVALID_ID')
    if (w.endsAt) { const e = flashInputError(w.startsAt, w.endsAt); if (e) throw new RejectedError('INVALID_FLASH_WINDOW', e) }
    const next = w.endsAt ? { ...t, scheduledFrom: w.startsAt ?? new Date().toISOString(), availableUntil: new Date(w.endsAt).toISOString() } : { ...t, scheduledFrom: undefined, availableUntil: undefined }
    const changed = next.scheduledFrom !== t.scheduledFrom || next.availableUntil !== t.availableUntil
    if (changed) await demoAdapter.campaigns.update(cid, { tasks: c.tasks.map((x) => (x.id === taskId ? next : x)) })
    return { scheduledFrom: next.scheduledFrom ?? null, availableUntil: next.availableUntil ?? null, changed }
  },
  async quizRead(cid, taskId) {
    const keys = read<Keys>(keyOf(cid), {})
    return keyView(keys[taskId], 1)
  },
  async quizSave(cid, taskId, v) {
    const err = quizInputError(v.options, v.correct)
    if (err) throw new RejectedError('INVALID_QUIZ', err)
    const keys = read<Keys>(keyOf(cid), {})
    const cur = keys[taskId]
    if (cur?.answered) throw new RejectedError('QUIZ_LOCKED')
    if ((cur?.version ?? 1) !== v.version) throw new RejectedError('VERSION_CONFLICT')
    const c = await campaign(cid)
    const options = v.options.map((o) => o.trim())
    keys[taskId] = { options, correct: v.correct.trim(), version: (cur?.version ?? 1) + 1, answered: false }
    write(keyOf(cid), keys)
    // Same shape the server gives a quiz task: one answer, graded (never auto-counted without a grade).
    await demoAdapter.campaigns.update(cid, { tasks: c.tasks.map((t) => (t.id === taskId ? { ...t, quiz: true, quizOptions: options, repeat: 'once', dailyLimit: undefined, approval: 'manual' } : t)) })
    return keyView(keys[taskId], keys[taskId].version)
  },
  async quizClear(cid, taskId, version) {
    const keys = read<Keys>(keyOf(cid), {})
    const cur = keys[taskId]
    if (cur?.answered) throw new RejectedError('QUIZ_LOCKED')
    if (cur && cur.version !== version) throw new RejectedError('VERSION_CONFLICT')
    delete keys[taskId]
    write(keyOf(cid), keys)
    const c = await campaign(cid)
    await demoAdapter.campaigns.update(cid, { tasks: c.tasks.map((t) => (t.id === taskId ? { ...t, quiz: undefined, quizOptions: undefined } : t)) })
    return keyView(undefined, (cur?.version ?? 1) + 1)
  },
  async answerQuiz(cid, profileId, taskId, answer) {
    const keys = read<Keys>(keyOf(cid), {})
    const k = keys[taskId]
    if (!k) throw new RejectedError('CAMPAIGN_NOT_ACTIVE')
    const answers = read<Record<string, boolean>>(ansOf(cid), {})
    const slot = `${profileId}:${taskId}`
    if (slot in answers) throw new RejectedError('DAILY_LIMIT_REACHED')
    const c = await campaign(cid)
    const task = c.tasks.find((t) => t.id === taskId)
    const who = (await demoAdapter.participants(cid)).find((p) => p.profileId === profileId)
    if (!task || !who) throw new RejectedError('INVALID_ID')
    const correct = k.options.includes(answer) && answer === k.correct
    const r = await demoAdapter.reports.submit({ id: crypto.randomUUID(), campaignId: cid, taskId, profileId, profileName: who.name, groupId: who.groupId, createdAt: Date.now(), points: task.points })
    await demoAdapter.reports.decide(cid, [r.id], correct ? 'approved' : 'rejected', correct ? undefined : 'תשובה שגויה')
    answers[slot] = correct
    write(ansOf(cid), answers)
    keys[taskId] = { ...k, answered: true }
    write(keyOf(cid), keys)
    return { correct, status: correct ? 'approved' : 'rejected', points: correct ? task.points : 0, replayed: false }
  },
  quizAnswered(cid, profileId, taskId) {
    const a = read<Record<string, boolean>>(ansOf(cid), {})
    const slot = `${profileId}:${taskId}`
    return slot in a ? { correct: a[slot] } : null
  },
}

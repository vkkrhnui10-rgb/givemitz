/**
 * DEMO GiveMitz Live: the engine rules (features/quiz/engine) run in this browser. Host, player and projector tabs of the
 * same browser see each other (BroadcastChannel + storage). A demo run adds a few SIMULATED players, named as such, who
 * answer on their own, so the leaderboard and podium can be tried alone. Nothing here touches campaign points; every
 * screen labels it as a demo.
 */
import { demoAdapter } from './demoAdapter'
import { ForbiddenError, RejectedError } from './contracts'
import { demoMediaServer } from './quiz'
import type { CampaignQuizzes, Channel, CodeLookup, PlayerState, QuizApi, QuizDraft, QuizTeaser, RunSummary } from './quiz'
import {
  ACTIVE, DEFAULT_SETTINGS, QuizRuleError, answer as engineAnswer, react as engineReact, REACTIONS, effectiveState, freezeQuestions, hostView, myView, publicView, quizProblems, reduce, report,
  type HostAction, type Quiz, type QuizRun,
} from '../features/quiz/engine'
import { SAMPLE_QUIZ } from '../features/quiz/samples'
import { PRACTICE_CAMPAIGN, PRACTICE_KEY, readPractice, type Practice } from '../features/quiz/practice'

const qKey = (cid: string) => `givemitz:demo:quiz:v1:${cid}`
const rKey = (rid: string) => `givemitz:demo:quizrun:v1:${rid}`
const CODES = 'givemitz:demo:quizcodes:v1'
type Store = { quizzes: Quiz[]; runs: RunSummary[]; seeded?: boolean }
const read = <T,>(k: string, f: T): T => { try { const v = localStorage.getItem(k); return v ? (JSON.parse(v) as T) : f } catch { return f } }
const write = (k: string, v: unknown) => { try { localStorage.setItem(k, JSON.stringify(v)) } catch { /* ignore */ } }
const wait = (ms = 120) => new Promise((r) => setTimeout(r, ms))
const bc: BroadcastChannel | null = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('givemitz-quiz-demo') : null

function load(cid: string): Store {
  const s = read<Store>(qKey(cid), { quizzes: [], runs: [] })
  if (cid === 'demo' && !s.seeded) {
    s.quizzes.push({ ...SAMPLE_QUIZ, id: crypto.randomUUID(), campaignId: cid, version: 1, updatedAt: new Date().toISOString() })
    s.seeded = true; write(qKey(cid), s)
  }
  return s
}
const save = (cid: string, s: Store) => write(qKey(cid), s)
const getRun = (rid: string): QuizRun => { const r = read<QuizRun | null>(rKey(rid), null); if (!r) throw new RejectedError('NOT_FOUND', 'החידון לא נמצא.'); return r }

// ---- simulated players (demo only): a few named bots who answer at random moments, ~70% right
const BOTS = [['רובי (מדומה)', 'robot.1.0'], ['נועה (מדומה)', 'owl.3.2'], ['איתי (מדומה)', 'fox.0.1'], ['שירה (מדומה)', 'cat.5.4'], ['דוד (מדומה)', 'bear.2.3'], ['מיכל (מדומה)', 'penguin.4.0'], ['יואב (מדומה)', 'frog.6.5']]
function rnd(seed: string): number { let h = 2166136261; for (const c of seed) h = Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0; return (h % 10000) / 10000 }
/** Bots' answers that are due by `now` are added, exactly as if they had arrived at the server at that moment. */
function tick(r: QuizRun, now: number): QuizRun {
  let out = r
  // simulated players also send an emoji now and then while waiting in the lobby, so the host sees reactions working
  if (r.state === 'LOBBY') {
    const slot = Math.floor(now / 2500)
    for (const p of r.players.filter((x) => x.id.startsWith('bot-') && !x.removed)) {
      const x = rnd(p.id + slot)
      if (x < 0.22) try { out = engineReact(out, p.id, REACTIONS[Math.floor(x * 100) % REACTIONS.length], now) } catch { /* ended */ }
    }
  }
  if (r.state !== 'QUESTION_OPEN' || r.openedAt === null) return out
  for (const p of r.players.filter((x) => x.id.startsWith('bot-') && !x.removed)) {
    if (out.answers.some((a) => a.playerId === p.id && a.q === r.q)) continue
    const q = r.questions[r.q], x = rnd(r.id + p.id + r.q)
    const at = r.openedAt + 1500 + Math.floor(x * (q.timeSec * 1000 - 2500))
    if (at > now || at >= (r.endsAt ?? 0)) continue
    const right = rnd(p.id + r.q + 'ok') < 0.7
    const wrong = q.options.filter((o) => !q.correct.includes(o.id))
    const choice = right || !wrong.length ? q.correct.slice(0, q.kind === 'multi' ? q.correct.length : 1) : [wrong[Math.floor(x * wrong.length) % wrong.length].id]
    try { out = engineAnswer(out, p.id, choice, at).run } catch { /* closed */ }
  }
  return out
}
function settle(rid: string): QuizRun {
  const r = getRun(rid), t = tick(r, Date.now())
  if (t !== r) write(rKey(rid), t)
  return t
}
function put(r: QuizRun) {
  write(rKey(r.id), r)
  const st = load(r.campaignId)
  st.runs = st.runs.map((x) => (x.runId === r.id ? { ...x, state: r.state, players: r.players.filter((p) => !p.removed).length } : x))
  save(r.campaignId, st)
  bc?.postMessage({ runId: r.id, version: r.version })
}
const channel = (rid: string): Channel => ({ topic: `demo:${rid}`, token: '', url: '', key: '', expiresAt: Date.now() + 4 * 3600_000 })
const rule = (e: unknown): never => { if (e instanceof QuizRuleError) throw new RejectedError(e.code, e.message); throw e }

function newCode(): string {
  const used = read<Record<string, string>>(CODES, {})
  for (;;) { const c = '9' + String(Math.floor(Math.random() * 100000)).padStart(5, '0'); if (!used[c]) return c }
}

/** A new room with the simulated players in it, and its game code. */
async function openRoom(cid: string, quizId: string, q: Practice['quiz'], practice: boolean): Promise<QuizRun> {
  const probs = quizProblems(q as Quiz)
  if (probs.length) throw new RejectedError('INVALID_QUIZ', probs[0])
  const id = crypto.randomUUID(), code = newCode(), now = Date.now()
  const groups = (await demoAdapter.campaigns.get(cid))?.groups ?? []
  const run: QuizRun = {
    id, quizId, campaignId: cid, title: q.title, practice, code, settings: { ...DEFAULT_SETTINGS, ...q.settings }, questions: freezeQuestions(q as Quiz, id),
    state: 'LOBBY', version: 1, q: 0, openedAt: null, endsAt: null, pausedFrom: null, pausedRemainingMs: null, locked: false, stateAt: now,
    players: BOTS.map(([name, avatar], i) => ({ id: `bot-${i}`, name, avatar, teamId: groups.length ? groups[i % groups.length].id : null, joinedAt: now })), answers: [], awardedAt: null, host: { name: 'המנחה', avatar: 'star.4.1' }, media: { mode: 'none', live: false, micOn: false },
  }
  write(rKey(id), run)
  const codes = read<Record<string, string>>(CODES, {}); codes[code] = id; write(CODES, codes)
  return run
}
/** Practice (features/quiz/practice): a room that is in no campaign's list. The previous practice is removed. */
export async function practiceRun(from: string, quiz: Practice['quiz']): Promise<string> {
  const old = readPractice()
  const run = await openRoom(PRACTICE_CAMPAIGN, 'practice', quiz, true)
  if (old) {
    const codes = read<Record<string, string>>(CODES, {}); delete codes[old.code]; write(CODES, codes)
    try { localStorage.removeItem(rKey(old.runId)) } catch { /* ignore */ }
  }
  const { title, description, coverEmoji, questions, settings } = quiz
  write(PRACTICE_KEY, { runId: run.id, code: run.code, from, quiz: { title, description, coverEmoji, questions, settings } } satisfies Practice)
  return run.id
}

export const demoQuiz: QuizApi = {
  mode: 'demo',
  hostMedia: () => demoMediaServer,
  listenMedia: () => demoMediaServer,
  async list(cid): Promise<CampaignQuizzes> { await wait(); const s = load(cid); return { quizzes: s.quizzes, runs: s.runs } },
  async save(cid, d: QuizDraft) {
    await wait()
    const s = load(cid)
    const i = d.id ? s.quizzes.findIndex((x) => x.id === d.id) : -1
    if (i >= 0 && d.version !== s.quizzes[i].version) throw new RejectedError('VERSION', 'החידון נערך בינתיים במקום אחר. רעננו.')
    const q: Quiz = { ...d, id: i >= 0 ? s.quizzes[i].id : crypto.randomUUID(), campaignId: cid, version: (i >= 0 ? s.quizzes[i].version : 0) + 1, updatedAt: new Date().toISOString() } as Quiz
    if (i >= 0) s.quizzes[i] = q; else s.quizzes.unshift(q)
    save(cid, s); return q
  },
  async uploadImage(_cid, file) { return (await import('./demoShop')).demoPicture(file) },
  async archive(cid, id) { await wait(); const s = load(cid); s.quizzes = s.quizzes.filter((q) => q.id !== id); save(cid, s) },
  async duplicate(cid, id) {
    const s = load(cid), q = s.quizzes.find((x) => x.id === id)
    if (!q) throw new RejectedError('NOT_FOUND', 'החידון לא נמצא.')
    const { id: _i, version: _v, ...rest } = q; void _i; void _v
    return demoQuiz.save(cid, { ...rest, title: `${q.title} (עותק)`.slice(0, 80), scheduledAt: null })
  },
  async startRun(cid, quizId, practice) {
    await wait()
    const s = load(cid), q = s.quizzes.find((x) => x.id === quizId)
    if (!q) throw new RejectedError('NOT_FOUND', 'החידון לא נמצא.')
    if (s.runs.some((r) => ACTIVE.includes(r.state) && r.quizId === quizId)) throw new RejectedError('ALREADY_RUNNING', 'החידון הזה כבר פתוח. סיימו את ההפעלה הקודמת קודם.')
    const run = await openRoom(cid, quizId, q, practice)
    s.runs.unshift({ runId: run.id, quizId, title: q.title, code: run.code, state: 'LOBBY', practice, createdAt: new Date().toISOString(), players: run.players.length })
    save(cid, s)
    return { runId: run.id, code: run.code }
  },
  async host(_cid, rid) { await wait(60); return { view: hostView(settle(rid), Date.now()), channel: channel(rid) } },
  async act(_cid, rid, a: HostAction, expected) {
    await wait(60)
    const r = settle(rid)
    if (r.version !== expected) throw new RejectedError('VERSION', 'המצב השתנה בינתיים. המסך התעדכן, נסו שוב.')
    let n: QuizRun
    try { n = reduce(r, a, Date.now()) } catch (e) { return rule(e) }
    put(n)
    return hostView(n, Date.now())
  },
  async report(_cid, rid) { await wait(); const r = settle(rid); return report(r, r.stateAt) },
  async lookup(code): Promise<CodeLookup | null> {
    await wait(80)
    const rid = read<Record<string, string>>(CODES, {})[code]
    if (!rid) return null
    const r = settle(rid)
    const c = await demoAdapter.campaigns.get(r.campaignId)
    return c ? { campaignId: c.id, slug: c.slug, runId: r.id, title: r.title, state: effectiveState(r, Date.now()), demo: true } : null
  },
  async screen(code) {
    const rid = read<Record<string, string>>(CODES, {})[code]
    if (!rid) throw new RejectedError('NOT_FOUND', 'קוד לא נמצא.')
    return { view: publicView(settle(rid), Date.now()), channel: channel(rid) }
  },
  async teasers(cid): Promise<QuizTeaser[]> {
    const s = load(cid)
    return s.quizzes.map((q) => {
      const live = s.runs.find((r) => r.quizId === q.id && ACTIVE.includes(r.state) && !r.practice)
      const last = s.runs.find((r) => r.quizId === q.id && r.state === 'COMPLETED' && !r.practice)
      return { quizId: q.id, title: q.title, coverEmoji: q.coverEmoji, scheduledAt: q.scheduledAt, live: live ? { code: live.code, state: live.state, players: live.players } : null, lastResult: last ? { runId: last.runId, title: last.title } : null }
    }).filter((t) => t.live || (t.scheduledAt && Date.parse(t.scheduledAt) > Date.now() - 3600_000))
  },
  async join(cid, pid, rid, avatar): Promise<PlayerState> {
    await wait(80)
    const r = settle(rid)
    if (r.campaignId !== cid) throw new ForbiddenError()
    const p = (await demoAdapter.participants(cid)).find((x) => x.profileId === pid)
    if (!p) throw new RejectedError('NOT_PARTICIPANT', 'הצטרפו קודם לקמפיין.')
    const st = effectiveState(r, Date.now())
    const known = r.players.find((x) => x.id === pid)
    if (known?.removed) throw new RejectedError('REMOVED', 'המנחה הוציא/ה אותך מהחידון.')
    if (!known) {
      if (r.locked) throw new RejectedError('LOCKED', 'החדר נעול כרגע.')
      if (st !== 'LOBBY' && !r.settings.lateJoin) throw new RejectedError('LATE', 'החידון כבר התחיל.')
      if (!ACTIVE.includes(st) || st === 'PODIUM') throw new RejectedError('ENDED', 'החידון הסתיים.')
      r.players.push({ id: pid, name: p.name, avatar, teamId: p.groupId ?? null, joinedAt: Date.now() })
    } else known.avatar = avatar
    r.version += 1; put(r)
    return { view: publicView(r, Date.now()), me: myView(r, pid, Date.now()), channel: channel(rid) }
  },
  async state(cid, pid, rid) {
    const r = settle(rid)
    if (r.campaignId !== cid) throw new ForbiddenError()
    return { view: publicView(r, Date.now()), me: myView(r, pid, Date.now()), channel: channel(rid) }
  },
  async answer(_cid, pid, rid, q, choice) {
    await wait(90)
    const r = settle(rid)
    if (r.q !== q) throw new RejectedError('CLOSED', 'השאלה כבר נסגרה.')
    try { const { run } = engineAnswer(r, pid, choice, Date.now()); write(rKey(rid), run) } catch (e) { return rule(e) }
    return { accepted: true }
  },
  // demo channels never expire (a local BroadcastChannel), so there is nothing to renew
  async renew() { return null },
  async react(cid, pid, rid, emoji) {
    const r = settle(rid)
    if (r.campaignId !== cid) throw new ForbiddenError()
    // a reaction is not game state: the version stays, so a host step is never refused because of a smiley
    try { const n = engineReact(r, pid, emoji, Date.now()); if (n !== r) { write(rKey(rid), n); bc?.postMessage({ runId: rid }) } } catch (e) { rule(e) }
  },
}

/**
 * DEMO surprise boxes (ws-boxes): a local simulation of the R56 rules so the demo can be tried end to end. Everything stays
 * in this browser and every view returns `demo: true`, which the UI labels. Same rules as the server: fixed rewards chosen
 * when the box is given (no random), one automatic grant per box and participant, prize stock and codes reserved at grant,
 * opening idempotent, eligibility from APPROVED reports only, box points never feed another box. Demo box points are shown
 * on the box; the demo scoreboard is not changed by them (the live server adds them through the one scoring engine).
 */
import { demoAdapter } from './demoAdapter'
import { ForbiddenError, RejectedError } from './contracts'
import type { BoxDef, BoxEvent, BoxGrantRow, BoxInput, BoxesApi, MyBoxes, RevealItem, BoxReward, OpenResult } from './boxes'
import { boxInputError, cleanInput, pickWeighted, catchConfigError, demoCatchOpensAt, CATCH_DEFAULT } from './boxes'
import type { CatchConfig, CatchPhase, CatchState } from './boxes'
import { normalizeLevels } from '../domain/app'

type Grant = BoxGrantRow & { content: RevealItem[]; requestId: string; openRequest: string | null; version: number }
type Store = { boxes: Omit<BoxDef, 'grantedCount' | 'openedCount' | 'codesTotal' | 'codesLeft' | 'prizeReserved'>[]; codes: Record<string, { code: string; grant: string | null }[]>; grants: Grant[]; hidden: string[]; events: BoxEvent[]; seeded?: boolean }
const keyOf = (cid: string) => `givemitz:demo:boxes:v1:${cid}`
const read = (cid: string): Store => { try { const v = localStorage.getItem(keyOf(cid)); if (v) return JSON.parse(v) as Store } catch { /* ignore */ } return { boxes: [], codes: {}, grants: [], hidden: [], events: [] } }
const write = (cid: string, s: Store) => { try { localStorage.setItem(keyOf(cid), JSON.stringify(s)) } catch { /* ignore */ } }
const wait = () => new Promise((r) => setTimeout(r, 180))
const nowIso = () => new Date().toISOString()
const ev = (s: Store, action: string, subjectId: string | null, actor: BoxEvent['actor'], metadata: Record<string, unknown> = {}) => { s.events.unshift({ id: crypto.randomUUID(), action, subjectId, actor, metadata, at: nowIso() }); s.events = s.events.slice(0, 200) }

/** The example campaign gets three sample boxes the first time, so the opening can be tried right away. */
function seedExample(cid: string, s: Store): Store {
  if (cid !== 'demo' || s.seeded) return s
  const mk = (design: BoxDef['design'], title: string, teaser: string, rewards: BoxDef['rewards'], trigger: BoxDef['trigger']) =>
    ({ id: crypto.randomUUID(), version: 1, design, title, teaser, rewards, trigger, prizeStock: null, maxGrants: null, active: true })
  s.boxes.push(
    mk('gift', 'קופסת ברוכים הבאים', 'מחכה למי שהדיווח הראשון שלו אושר', [{ kind: 'points', amount: 20 }, { kind: 'greeting', text: 'איזו התחלה, {שם}! ממשיכים ככה.' }, { kind: 'badge', name: 'צעד ראשון', icon: '🌱' }], { kind: 'approved_reports', value: 1 }),
    mk('treasure', 'אוצר דרגת ארד', 'נפתחת כשמגיעים לדרגה הבאה', [{ kind: 'points', amount: 30 }, { kind: 'badge', name: 'אלוף הארד', icon: '🥉' }, { kind: 'text', text: 'הדרגה הבאה כבר קרובה.' }], { kind: 'level', value: 1 }),
    mk('hanukkah', 'הפתעת חנוכה', 'לכבוד שלושה ימים ברצף', [{ kind: 'content', title: 'סוד הסביבון', body: 'נ ג ה ש: נס גדול היה שם. ספרו את זה לחבר שעוד לא הצטרף.' }, { kind: 'badge', name: 'מתמיד', icon: '🕎' }], { kind: 'streak', value: 3 }),
  )
  s.seeded = true
  return s
}
function load(cid: string): Store { const s = seedExample(cid, read(cid)); write(cid, s); return s }

const view = (s: Store, b: Store['boxes'][number]): BoxDef => {
  const gs = s.grants.filter((g) => g.boxId === b.id)
  const codes = s.codes[b.id] ?? []
  return { ...b, grantedCount: gs.length, openedCount: gs.filter((g) => g.state === 'opened').length, prizeReserved: gs.filter((g) => g.prizeState === 'PENDING' || g.prizeState === 'REDEEMED').length, codesTotal: codes.length, codesLeft: codes.filter((c) => !c.grant).length }
}

async function campaign(cid: string) {
  const c = await demoAdapter.campaigns.get(cid)
  if (!c) throw new RejectedError('INVALID_ID')
  return c
}

/** Grants a box (same order of checks as gm_r56_grant_core). Returns null when an automatic grant is not possible now. */
function grantNow(s: Store, b: Store['boxes'][number], p: { id: string; name: string; groupId?: string }, source: 'auto' | 'manual', requestId: string): Grant | null {
  const fail = () => { if (source === 'auto') return null; throw new RejectedError('CONFLICT', 'אי אפשר לתת את הקופסה הזו עכשיו (מלאי, קודים או מכסה).') }
  if (source === 'auto' && s.grants.some((g) => g.boxId === b.id && g.profileId === p.id && g.source === 'auto')) return null
  const v = view(s, b)
  if (!b.active || (b.maxGrants !== null && v.grantedCount >= b.maxGrants)) return fail()
  const prizeOut = b.prizeStock !== null && v.prizeReserved >= b.prizeStock
  const free = (s.codes[b.id] ?? []).find((c) => !c.grant)
  // 'draw': one reward by its percent; a prize that is out of stock or a code with none left is skipped and the rest keep their ratio
  let rewards = b.rewards
  if (b.mode === 'draw') {
    const ok = b.rewards.map((r, i) => ({ r, w: b.weights?.[i] ?? 0 })).filter(({ r }) => !(r.kind === 'prize' && prizeOut) && !(r.kind === 'code' && !free))
    if (!ok.length) return fail()
    rewards = [ok[pickWeighted(ok.map((o) => o.w), crypto.getRandomValues(new Uint32Array(1))[0] / 2 ** 32)].r]
  } else if ((prizeOut && b.rewards.some((r) => r.kind === 'prize')) || (b.rewards.some((r) => r.kind === 'code') && !free)) return fail()
  const id = crypto.randomUUID()
  const ticketNo = s.grants.filter((g) => g.content.some((c) => c.kind === 'ticket')).length + 1
  const content: RevealItem[] = rewards.map((r) => {
    switch (r.kind) {
      case 'code': return { kind: 'code', label: r.label, code: free!.code }
      case 'greeting': return { kind: 'greeting', text: r.text.split('{שם}').join(p.name) }
      case 'unlock_mission': return { kind: 'unlock_mission', missionId: r.missionId, title: '' }
      case 'ticket': return { kind: 'ticket', label: r.label, number: ticketNo }
      default: return r as RevealItem
    }
  })
  if (free && rewards.some((r) => r.kind === 'code')) free.grant = id
  const prize = rewards.find((r) => r.kind === 'prize')
  const g: Grant = { grantId: id, boxId: b.id, title: b.title, design: b.design, profileId: p.id, alias: p.name, groupId: p.groupId ?? null, source, state: 'sealed', grantedAt: nowIso(), openedAt: null,
    points: (rewards.find((r) => r.kind === 'points') as { amount: number } | undefined)?.amount ?? 0, prizeName: prize?.kind === 'prize' ? prize.name : null, prizeState: prize ? 'PENDING' : null, content, requestId, openRequest: null, version: 1 }
  s.grants.unshift(g)
  ev(s, 'box.granted', id, source === 'auto' ? 'system' : 'owner', { box_id: b.id, source, points: g.points, prize: !!prize, code: !!free, ...(b.mode === 'draw' ? { drawn: rewards[0].kind } : {}) })
  return g
}

/** Demo eligibility from APPROVED demo reports only (box points are never counted: no chain). */
async function evaluate(cid: string, s: Store, pid: string) {
  const c = await campaign(cid)
  const reports = (await demoAdapter.reports.forProfile(cid, pid)).filter((r) => r.status === 'approved')
  const people = await demoAdapter.participants(cid).catch(() => [])
  const me = people.find((x) => x.profileId === pid)
  const name = me?.name ?? reports[0]?.profileName ?? 'משתתף'
  const own = reports.reduce((a, r) => a + r.points, 0)
  const days = [...new Set(reports.map((r) => new Date(r.createdAt).toDateString()))].map((d) => Date.parse(d)).sort((a, b) => a - b)
  let best = days.length ? 1 : 0, run = days.length ? 1 : 0
  for (let i = 1; i < days.length; i++) { run = Math.round((days[i] - days[i - 1]) / 864e5) === 1 ? run + 1 : 1; best = Math.max(best, run) }
  const levels = normalizeLevels(c.levels)
  for (const b of s.boxes) {
    if (!b.active || b.trigger.kind === 'manual') continue
    const v = b.trigger.value ?? 0
    const ok = ({
      level: levels[v] ? own >= levels[v].at : false,
      points: own >= v,
      approved_reports: reports.length >= v,
      missions_completed: new Set(reports.map((r) => r.taskId)).size >= v,
      special_mission: reports.some((r) => r.taskId === b.trigger.missionId),
      streak: best >= v,
      personal_goal: false, group_goal: false, campaign_points: false, manual: false,
    } as Record<string, boolean>)[b.trigger.kind]
    if (ok) grantNow(s, b, { id: pid, name, groupId: me?.groupId }, 'auto', crypto.randomUUID())
  }
  return { own, streak: { current: run, best }, levels }
}

// R71 daily catch (demo): local, one player. The first claim of the day wins, exactly like the server rule; labelled demo in the UI.
const catchKey = (cid: string) => `givemitz:demo:catch:v1:${cid}`
const readCatch = (cid: string): { cfg: CatchConfig; wins: Record<string, string> } => { try { const v = localStorage.getItem(catchKey(cid)); if (v) return JSON.parse(v) } catch { /* ignore */ } return { cfg: { ...CATCH_DEFAULT }, wins: {} } }
const writeCatch = (cid: string, v: { cfg: CatchConfig; wins: Record<string, string> }) => { try { localStorage.setItem(catchKey(cid), JSON.stringify(v)) } catch { /* ignore */ } }
function catchPhase(cid: string, cfg: CatchConfig, wins: Record<string, string>, pid: string): CatchState {
  const base = { kind: cfg.kind, startHour: cfg.startHour, endHour: cfg.endHour }
  if (!cfg.enabled || !cfg.boxId) return { ...base, phase: 'off' }
  const d = new Date(), day = d.toISOString().slice(0, 10), min = d.getHours() * 60 + d.getMinutes()
  const w = wins[day]
  if (w) return { ...base, phase: 'taken', winner: 'את/ה (הדגמה)', youWon: w === pid }
  const open = demoCatchOpensAt(cid, day, cfg.startHour, cfg.endHour)
  const phase: CatchPhase = min < cfg.startHour * 60 ? 'before' : min < open ? 'waiting' : min < cfg.endHour * 60 ? 'live' : 'missed'
  return { ...base, phase }
}

export const demoBoxes: BoxesApi = {
  mode: 'demo',
  async list(cid) {
    await campaign(cid); await wait()
    const s = load(cid)
    const c = await campaign(cid)
    return { role: 'owner', canManage: true, editable: c.state !== 'cancelled', boxes: s.boxes.map((b) => view(s, b)), hiddenMissions: s.hidden, levels: normalizeLevels(c.levels).map((l) => l.at), demo: true }
  },
  async save(cid, input, existing) {
    await campaign(cid); await wait()
    const err = boxInputError(input)
    if (err) throw new RejectedError('INVALID_BOX', err)
    const x: BoxInput = cleanInput(input)
    const s = load(cid)
    let b = existing ? s.boxes.find((y) => y.id === existing.id) : undefined
    if (existing && !b) throw new RejectedError('INVALID_ID')
    if (b && b.version !== existing!.version) throw new RejectedError('VERSION_CONFLICT')
    if (!b && s.boxes.length >= 30) throw new RejectedError('INVALID_BOX', 'עד 30 קופסאות בקמפיין.')
    if (b) {
      const v = view(s, b)
      if ((x.prizeStock !== null && x.prizeStock < v.prizeReserved) || (x.maxGrants !== null && x.maxGrants < v.grantedCount)) throw new RejectedError('INVALID_BOX', 'אי אפשר להוריד מתחת למה שכבר חולק.')
      Object.assign(b, x, { version: b.version + 1 })
    } else { b = { ...x, id: crypto.randomUUID(), version: 1 }; s.boxes.push(b) }
    for (const r of x.rewards) if (r.kind === 'unlock_mission' && !s.hidden.includes(r.missionId)) { s.hidden.push(r.missionId); ev(s, 'box.mission_hidden', r.missionId, 'owner', { hidden: true }) }
    ev(s, 'box.saved', b.id, 'owner', { version: b.version, design: b.design, trigger: b.trigger.kind, active: b.active, rewards: x.rewards.map((r) => r.kind) })
    write(cid, s)
    return view(s, b)
  },
  async addCodes(cid, boxId, codes) {
    await wait()
    const s = load(cid)
    const b = s.boxes.find((y) => y.id === boxId)
    if (!b || !b.rewards.some((r) => r.kind === 'code')) throw new RejectedError('INVALID_BOX', 'לקופסה הזו אין פרס מסוג קוד.')
    if (!codes.length || codes.length > 200 || codes.some((c) => !c || c.length > 64 || /[<>\s\u0000-\u001f\u007f]/.test(c))) throw new RejectedError('INVALID_CODES', 'קודים: עד 200 בכל פעם, בלי רווחים.')
    const pool = (s.codes[boxId] ??= [])
    let added = 0
    for (const c of codes) if (!pool.some((p) => p.code === c)) { pool.push({ code: c, grant: null }); added++ }
    if (pool.length > 2000) throw new RejectedError('INVALID_CODES', 'עד 2,000 קודים לקופסה.')
    if (added) ev(s, 'box.codes_added', boxId, 'owner', { added, total: pool.length })
    write(cid, s)
    return { added, total: pool.length, left: pool.filter((p) => !p.grant).length }
  },
  async grant(cid, boxId, profileId) {
    await wait()
    const s = load(cid)
    const b = s.boxes.find((y) => y.id === boxId)
    if (!b) throw new RejectedError('INVALID_ID')
    const p = (await demoAdapter.participants(cid)).find((x) => x.profileId === profileId)
    if (!p) throw new RejectedError('INVALID_ID')
    const g = grantNow(s, b, { id: p.profileId, name: p.name, groupId: p.groupId }, 'manual', crypto.randomUUID())!
    write(cid, s)
    return { grantId: g.grantId, replayed: false, points: g.points }
  },
  async grants(cid, filter) {
    await wait()
    const s = load(cid)
    return { grants: s.grants.filter((g) => filter === 'all' || g.prizeState === 'PENDING').slice(0, 100).map(({ content: _c, requestId: _r, openRequest: _o, version: _v, ...row }) => row), next: null }
  },
  async redeem(cid, grantId, state) {
    await wait()
    const s = load(cid)
    const g = s.grants.find((x) => x.grantId === grantId)
    if (!g || !g.prizeState) throw new RejectedError('INVALID_ID')
    if (g.prizeState === state) return { prizeState: state, changed: false }
    if (g.prizeState !== 'PENDING') throw new RejectedError('ALREADY_DECIDED', 'הפרס הזה כבר סומן (נמסר או בוטל).')
    g.prizeState = state
    ev(s, state === 'REDEEMED' ? 'box.prize_redeemed' : 'box.prize_cancelled', g.grantId, 'owner', { box_id: g.boxId })
    write(cid, s)
    return { prizeState: state, changed: true }
  },
  async history(cid) { await wait(); return load(cid).events.slice(0, 100) },
  async setHidden(cid, missionId, hidden) {
    await wait()
    const s = load(cid)
    const was = s.hidden.includes(missionId)
    if (was === hidden) return { hidden, changed: false }
    if (!hidden && s.boxes.some((b) => b.active && b.rewards.some((r) => r.kind === 'unlock_mission' && r.missionId === missionId))) throw new RejectedError('CONFLICT', 'קופסה פעילה פותחת את המשימה הזו.')
    s.hidden = hidden ? [...s.hidden, missionId] : s.hidden.filter((m) => m !== missionId)
    ev(s, 'box.mission_hidden', missionId, 'owner', { hidden })
    write(cid, s)
    return { hidden, changed: true }
  },
  async mine(cid, pid) {
    const c = await campaign(cid)
    const s = load(cid)
    const { own, streak, levels } = await evaluate(cid, s, pid)
    write(cid, s)
    const mine = s.grants.filter((g) => g.profileId === pid)
    const next = s.boxes.filter((b) => b.active && (b.trigger.kind === 'level' || b.trigger.kind === 'points') && !mine.some((g) => g.boxId === b.id && g.source === 'auto'))
      .map((b) => ({ design: b.design, title: b.title, teaser: b.teaser, kind: b.trigger.kind as 'level' | 'points', at: b.trigger.kind === 'level' ? levels[b.trigger.value ?? 0]?.at ?? -1 : b.trigger.value ?? 0, level: b.trigger.kind === 'level' ? b.trigger.value ?? null : null }))
      .filter((n) => n.at >= 0).sort((a, b) => a.at - b.at).slice(0, 3)
    const opened = new Set(mine.filter((g) => g.state === 'opened').flatMap((g) => g.content.filter((r) => r.kind === 'unlock_mission').map((r) => (r as { missionId: string }).missionId)))
    return {
      boxes: mine.map((g) => ({ grantId: g.grantId, design: g.design, title: g.title, teaser: s.boxes.find((b) => b.id === g.boxId)?.teaser ?? '', state: g.state, grantedAt: g.grantedAt, openedAt: g.openedAt, content: g.state === 'opened' ? g.content : null, prizeState: g.state === 'opened' ? g.prizeState : null })),
      ownPoints: own, next, streak, demo: true,
      missions: c.tasks.filter((t) => opened.has(t.id)).map((t) => ({ id: t.id, title: t.title, description: t.description ?? '', points: t.points })),
    } satisfies MyBoxes
  },
  async open(cid, pid, grantId) {
    await wait()
    const s = load(cid)
    const g = s.grants.find((x) => x.grantId === grantId && x.profileId === pid)
    if (!g) throw new ForbiddenError()
    let replayed = true
    if (g.state === 'sealed') { g.state = 'opened'; g.openedAt = nowIso(); g.openRequest = crypto.randomUUID(); replayed = false; ev(s, 'box.opened', g.grantId, 'system', { box_id: g.boxId }) }
    write(cid, s)
    const c = await campaign(cid)
    const content = g.content.map((r) => (r.kind === 'unlock_mission' ? { ...r, title: c.tasks.find((t) => t.id === r.missionId)?.title ?? r.title } : r))
    return { grantId: g.grantId, design: g.design, title: g.title, content, prizeState: g.prizeState, replayed }
  },
  async catchGet(cid) { await campaign(cid); await wait(); const { cfg, wins } = readCatch(cid); const day = new Date().toISOString().slice(0, 10); return { ...cfg, todayWinner: wins[day] ? 'את/ה (הדגמה)' : null } },
  async catchSave(cid, c) {
    await campaign(cid); await wait()
    const err = catchConfigError(c)
    if (err) throw new RejectedError('INVALID_CATCH', err)
    const v = readCatch(cid); v.cfg = { ...v.cfg, ...c, configured: true, todayWinner: null }; writeCatch(cid, v); return v.cfg
  },
  async catchState(cid, pid) { const { cfg, wins } = readCatch(cid); return catchPhase(cid, cfg, wins, pid) },
  async catchClaim(cid, pid) {
    await wait()
    const v = readCatch(cid), st = catchPhase(cid, v.cfg, v.wins, pid)
    if (st.phase !== 'live') return { won: false, phase: st.phase }
    const s = load(cid), b = s.boxes.find((x) => x.id === v.cfg.boxId)
    if (!b) return { won: false, phase: 'off' }
    const p = (await demoAdapter.participants(cid)).find((x) => x.profileId === pid)
    if (!p) throw new RejectedError('INVALID_ID')
    grantNow(s, b, { id: p.profileId, name: p.name, groupId: p.groupId }, 'manual', crypto.randomUUID()); write(cid, s)
    v.wins[new Date().toISOString().slice(0, 10)] = pid; writeCatch(cid, v)
    return { won: true, phase: 'taken' }
  }

}

// ---- ws-herobox ----
/** The sample box behind "פתחו תיבת הפתעה לדוגמה" (demo build only): the welcome box's rewards plus a sample prize. */
export const DEMO_SAMPLE_BOX = {
  title: 'תיבת הפתעה לדוגמה',
  teaser: 'דוגמה בלבד: התוכן נקבע מראש, בלי הגרלה',
  rewards: [{ kind: 'greeting', text: 'איזו התחלה, {שם}! ממשיכים ככה.' }, { kind: 'points', amount: 20 }, { kind: 'badge', name: 'צעד ראשון', icon: '🌱' }, { kind: 'prize', name: 'חולצת הקמפיין' }] as BoxReward[],
}
/** What opening the sample box returns. Read-only: nothing is granted, opened or scored in the demo store. */
export function demoSampleOpen(name = 'חברים'): OpenResult {
  const content: RevealItem[] = DEMO_SAMPLE_BOX.rewards.map((r) => (r.kind === 'greeting' ? { kind: 'greeting', text: r.text.split('{שם}').join(name) } : (r as RevealItem)))
  return { grantId: 'demo-sample', design: 'gift', title: DEMO_SAMPLE_BOX.title, content, prizeState: 'PENDING', replayed: false }
}

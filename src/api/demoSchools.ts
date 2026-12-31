/**
 * DEMO schools (ws-schools): everything stays in this browser and is labelled demo. Same rules as R63, on top of the demo
 * adapter's own scoring (a teacher mark is a demo report approved through reports.decide; undo, re-mark and bonus are
 * profiles.adjust rows), so the demo dashboard, board and participant area show the same points.
 */
import { demoAdapter } from './demoAdapter'
import { RejectedError } from './contracts'
import type { ClassStats, ImportPreview, ImportResult, MarkResult, MarkState, RosterRow, SchoolSettings, SchoolState, SchoolsApi, TaskMode, TeacherRoster } from './schools'
import { cardLink, newClassCode, normalizeClassCode } from './schools'
import { COLORS, type Campaign, type Profile } from '../domain/app'
import { randomCode } from '../lib/slug'

interface Mark { taskId: string; studentId: string; day: string; reportId: string; markedAt: string; undone: boolean; awarded: boolean; points: number; version: number }
interface Store {
  v: 1; settings: SchoolSettings; modes: TaskMode[]; marks: Mark[]
  bonuses: { studentId: string; day: string; points: number; reason: string; requestId: string }[]
  roster: Record<string, { key: string; card: boolean; claimed: boolean }>
  codes: Record<string, string>; imports: Record<string, ImportResult>
}
const DEFAULT: Store = { v: 1, settings: { bonusStudentDaily: 10, bonusTeacherDaily: 100, undoMinutes: 15 }, modes: [], marks: [], bonuses: [], roster: {}, codes: {}, imports: {} }
const key = (cid: string) => `gm:demo:schools:v1:${cid}`
const load = (cid: string): Store => { try { const x = JSON.parse(localStorage.getItem(key(cid)) ?? 'null'); return x?.v === 1 ? { ...DEFAULT, ...x } : structuredClone(DEFAULT) } catch { return structuredClone(DEFAULT) } }
const save = (cid: string, s: Store) => localStorage.setItem(key(cid), JSON.stringify(s))
const today = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Jerusalem' })
const OWNER = { role: 'owner' as const, groupId: null, canMark: true, canBonus: true, manage: true }
/** Deterministic id per task / student / day: a second tap or a second teacher never makes a second report. */
async function markId(taskId: string, studentId: string, day: string) {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`gm:r63:mark:${taskId}:${studentId}:${day}`))
  const h = Array.from(new Uint8Array(d), (b) => b.toString(16).padStart(2, '0')).join('')
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-8${h.slice(17, 20)}-${h.slice(20, 32)}`
}
const rowKey = (r: RosterRow) => r.key ?? `cn:${r.className.trim().toLowerCase()}:${r.name.trim().toLowerCase()}`
async function camp(cid: string): Promise<Campaign> { const c = await demoAdapter.campaigns.get(cid); if (!c) throw new RejectedError('NOT_FOUND'); return c }
// the example campaign's example participants (ids ex0..) are not students of a class roster
const students = async (cid: string) => (await demoAdapter.participants(cid)).filter((p) => !/^ex\d/.test(p.profileId))

export const demoSchools: SchoolsApi = {
  mode: 'demo',
  async state(cid) {
    const c = await camp(cid), s = load(cid), people = await students(cid)
    return {
      scope: OWNER, strategy: c.competition === 'none' ? 'together' : 'competition', settings: s.settings, participantLimit: cid === 'demo' ? null : c.entitlement.maxParticipants, enrolled: people.length,
      taskModes: s.modes.filter((m) => c.tasks.some((t) => t.id === m.taskId)), teachers: [], demo: true,
      classes: c.groups.map((g) => {
        const inG = people.filter((p) => p.groupId === g.id)
        return { id: g.id, name: g.name, students: inG.length, imported: inG.filter((p) => s.roster[p.profileId]).length, claimed: inG.filter((p) => !s.roster[p.profileId] || s.roster[p.profileId].claimed).length, classCode: !!s.codes[g.id] }
      }),
    } satisfies SchoolState
  },
  async saveSettings(cid, v) { const s = load(cid); s.settings = v; save(cid, s) },
  async setTaskMode(cid, m) {
    const c = await camp(cid), t = c.tasks.find((x) => x.id === m.taskId)
    if (!t) throw new RejectedError('INVALID')
    if (m.mode !== 'self' && t.proof === 'required') throw new RejectedError('PROOF_NEEDS_SELF')
    const s = load(cid); s.modes = s.modes.filter((x) => x.taskId !== m.taskId)
    if (m.mode !== 'self' || m.windowStart) s.modes.push(m)
    save(cid, s)
  },
  async setTeacher() { throw new RejectedError('DEMO_NO_TEAM') },
  async teacherInvite() { throw new RejectedError('DEMO_NO_TEAM') },
  async previewImport(cid, rows) {
    const c = await camp(cid), s = load(cid), people = await students(cid)
    const known = new Set(Object.values(s.roster).map((r) => r.key))
    const fresh = rows.filter((r) => !known.has(rowKey(r))).length
    return { rows: rows.length, new: fresh, existing: rows.length - fresh, classesNew: new Set(rows.map((r) => r.className).filter((n) => !c.groups.some((g) => g.name === n))).size,
      room: cid === 'demo' ? null : c.entitlement.maxParticipants - people.length, runActive: c.state === 'active' } satisfies ImportPreview
  },
  async importRoster(cid, rows) {
    const s0 = load(cid), rk = JSON.stringify(rows.map(rowKey).sort())
    if (s0.imports[rk]) return { ...s0.imports[rk], replayed: true }
    const preview = await demoSchools.previewImport(cid, rows)
    if (preview.room !== null && preview.new > preview.room) throw new RejectedError('ROSTER_CAPACITY')
    let c = await camp(cid)
    const missing = [...new Set(rows.map((r) => r.className))].filter((n) => !c.groups.some((g) => g.name === n))
    if (missing.length) c = await demoAdapter.campaigns.update(cid, { groups: [...c.groups, ...missing.map((name, i) => ({ id: crypto.randomUUID(), name, color: COLORS[(c.groups.length + i) % 4] }))] })
    const s = load(cid), byKey = new Map(Object.entries(s.roster).map(([pid, r]) => [r.key, pid]))
    const people = await students(cid)
    let fresh = 0, updated = 0, same = 0
    for (const r of rows) {
      const gid = c.groups.find((g) => g.name === r.className)!.id, pid = byKey.get(rowKey(r))
      if (pid) {
        const p = people.find((x) => x.profileId === pid)
        if (p && (p.name !== r.name || p.groupId !== gid)) { await demoAdapter.profiles.register(cid, { id: pid, name: r.name, groupId: gid, color: COLORS[0], restoreCode: randomCode(8) }); updated++ } else same++
      } else {
        const p: Profile = { id: crypto.randomUUID(), name: r.name, groupId: gid, color: COLORS[fresh % 4], restoreCode: randomCode(8) }
        await demoAdapter.profiles.register(cid, p)
        s.roster[p.id] = { key: rowKey(r), card: false, claimed: false }; fresh++
      }
    }
    const res: ImportResult = { rows: rows.length, new: fresh, updated, unchanged: same, classesNew: missing.length, enrolled: fresh, runActive: c.state === 'active', replayed: false }
    s.imports[rk] = res; save(cid, s)
    return res
  },
  async issueCards(cid, list, slug) {
    const s = load(cid), base = `${location.origin}${location.pathname}`
    const out = []
    for (const st of list) {
      const code = randomCode(8)
      const p = (await students(cid)).find((x) => x.profileId === st.id)
      await demoAdapter.profiles.register(cid, { id: st.id, name: p?.name ?? st.alias, groupId: p?.groupId, color: COLORS[0], restoreCode: code })
      if (s.roster[st.id]) s.roster[st.id].card = true
      out.push({ id: st.id, alias: st.alias, link: cardLink(base, slug, st.id, code).replace(`${st.id}.`, '') })
    }
    save(cid, s); return out
  },
  async setClassCode(cid, gid, on) { const s = load(cid); const code = on ? newClassCode() : null; if (code) s.codes[gid] = code; else delete s.codes[gid]; save(cid, s); return code },
  async removeStudent(cid, sid) {
    // demo: the profile leaves the device store and the roster; its approved demo rows stay as anonymous points
    await demoAdapter.profiles.register(cid, { id: sid, name: 'תלמיד/ה שהוסר/ה', groupId: (await students(cid)).find((p) => p.profileId === sid)?.groupId, color: COLORS[0], restoreCode: randomCode(8) })
    const s = load(cid); delete s.roster[sid]; s.bonuses = s.bonuses.map((b) => (b.studentId === sid ? { ...b, reason: 'הוסר' } : b)); save(cid, s)
  },
  async rename(cid, sid, name) {
    const clean = name.trim().replace(/\s+/g, ' ')
    await demoAdapter.profiles.register(cid, { id: sid, name: clean, groupId: (await students(cid)).find((p) => p.profileId === sid)?.groupId, color: COLORS[0], restoreCode: randomCode(8) })
    return clean
  },
  async stats(cid, days) {
    const c = await camp(cid), s = load(cid), people = await students(cid), reports = await demoAdapter.reports.list(cid)
    const selfTasks = new Set(s.modes.map((m) => m.taskId)), d0 = today()
    const dayList = Array.from({ length: days }, (_, i) => new Date(Date.parse(d0 + 'T12:00:00Z') - (days - 1 - i) * 864e5).toISOString().slice(0, 10))
    const classes: ClassStats[] = c.groups.map((g) => {
      const ids = new Set(people.filter((p) => p.groupId === g.id && p.name !== 'תלמיד/ה שהוסר/ה').map((p) => p.profileId))
      return { id: g.id, name: g.name, students: ids.size, claimed: [...ids].filter((id) => !s.roster[id] || s.roster[id].claimed).length,
        series: dayList.map((day) => {
          const m = s.marks.filter((x) => x.day === day && !x.undone && ids.has(x.studentId))
          const selfRep = reports.filter((r) => ids.has(r.profileId) && selfTasks.has(r.taskId) && r.status !== 'rejected' && new Date(r.createdAt).toLocaleDateString('en-CA', { timeZone: 'Asia/Jerusalem' }) === day && !s.marks.some((x) => x.reportId === r.id && x.awarded)).length
          return { day, present: new Set(m.map((x) => x.studentId)).size, marks: m.length, selfReports: selfRep }
        }) }
    })
    return { day: d0, days, classes, demo: true }
  },
  async roster(cid, groupId) {
    const c = await camp(cid), s = load(cid), people = await students(cid), d = today()
    // the sample campaign opens with one task the teacher marks (and the students may report too), so the screen shows something to try
    if (cid === 'demo' && !localStorage.getItem(key(cid))) { const t = c.tasks.find((x) => x.active !== false); if (t) { s.modes = [{ taskId: t.id, mode: 'both', windowStart: null, windowEnd: null }]; save(cid, s) } }
    const gid = groupId ?? null
    return {
      day: d, scope: OWNER, settings: s.settings, classes: c.groups.map((g) => ({ id: g.id, name: g.name })), groupId: gid, demo: true,
      tasks: s.modes.filter((m) => m.mode !== 'self').flatMap((m) => { const t = c.tasks.find((x) => x.id === m.taskId && x.active !== false); return t ? [{ id: t.id, title: t.title, mode: m.mode as 'teacher' | 'both', points: t.points, windowStart: m.windowStart, windowEnd: m.windowEnd, open: true }] : [] }),
      students: people.filter((p) => (!gid || p.groupId === gid) && p.name !== 'תלמיד/ה שהוסר/ה').sort((a, b) => a.name.localeCompare(b.name, 'he')).map((p) => ({
        id: p.profileId, alias: p.name, groupId: p.groupId ?? null, claimed: !s.roster[p.profileId] || s.roster[p.profileId].claimed, cardIssued: !!s.roster[p.profileId]?.card,
        bonusToday: s.bonuses.filter((b) => b.day === d && b.studentId === p.profileId).reduce((a, b) => a + b.points, 0),
        marks: s.marks.filter((m) => m.studentId === p.profileId && m.day === d && !m.undone).map((m) => ({ taskId: m.taskId, markedAt: m.markedAt, source: 'teacher' as const, undoUntil: new Date(Date.parse(m.markedAt) + s.settings.undoMinutes * 6e4).toISOString() })),
      })),
      myBonusToday: s.bonuses.filter((b) => b.day === d).reduce((a, b) => a + b.points, 0),
    } satisfies TeacherRoster
  },
  async mark(cid, items) {
    const c = await camp(cid), d = today(), people = await students(cid)
    const out: MarkResult[] = []
    for (const it of items) {
      const s = load(cid), mode = s.modes.find((m) => m.taskId === it.taskId), task = c.tasks.find((t) => t.id === it.taskId), p = people.find((x) => x.profileId === it.studentId)
      let state: MarkState
      if (!mode || mode.mode === 'self' || !task) state = 'LOCKED'
      else if (!p) state = 'FORBIDDEN'
      else {
        const prev = s.marks.find((m) => m.taskId === it.taskId && m.studentId === it.studentId && m.day === d)
        if (prev && !prev.undone) state = 'ALREADY'
        else if (prev) {
          if (prev.awarded && prev.points) await demoAdapter.profiles.adjust(cid, it.studentId, prev.points, 'סימון חוזר של המורה')
          prev.undone = false; prev.version++; prev.markedAt = new Date().toISOString(); state = 'MARKED'
        } else {
          const own = (await demoAdapter.reports.forProfile(cid, it.studentId)).find((r) => r.taskId === it.taskId && r.status !== 'rejected' && new Date(r.createdAt).toLocaleDateString('en-CA', { timeZone: 'Asia/Jerusalem' }) === d)
          if (own?.status === 'approved') { s.marks.push({ taskId: it.taskId, studentId: it.studentId, day: d, reportId: own.id, markedAt: new Date().toISOString(), undone: false, awarded: false, points: 0, version: 1 }); state = 'SELF_REPORTED' }
          else {
            const id = own?.id ?? await markId(it.taskId, it.studentId, d)
            const rep = own ?? await demoAdapter.reports.submit({ id, campaignId: cid, taskId: it.taskId, profileId: it.studentId, profileName: p.name, groupId: p.groupId, createdAt: Date.now(), points: task.points })
            if (rep.status === 'pending') await demoAdapter.reports.decide(cid, [rep.id], 'approved')
            s.marks.push({ taskId: it.taskId, studentId: it.studentId, day: d, reportId: rep.id, markedAt: new Date().toISOString(), undone: false, awarded: true, points: rep.points, version: 1 })
            state = 'MARKED'
          }
        }
      }
      save(cid, s)
      out.push({ ...it, state })
    }
    return out
  },
  async unmark(cid, it) {
    const s = load(cid), m = s.marks.find((x) => x.taskId === it.taskId && x.studentId === it.studentId && x.day === today())
    if (!m) throw new RejectedError('FORBIDDEN')
    if (m.undone) return 'ALREADY_UNDONE'
    if (Date.parse(m.markedAt) + s.settings.undoMinutes * 6e4 < Date.now()) throw new RejectedError('UNDO_CLOSED')
    if (m.awarded && m.points) await demoAdapter.profiles.adjust(cid, it.studentId, -m.points, 'ביטול סימון של המורה')
    m.undone = true; m.version++; save(cid, s)
    return 'UNDONE'
  },
  async bonus(cid, sid, points, reason, requestId) {
    const s = load(cid), d = today()
    const prev = s.bonuses.find((b) => b.requestId === requestId)
    if (prev) { if (prev.studentId !== sid || prev.points !== points) throw new RejectedError('REQUEST_REUSED'); return { replayed: true, points } }
    if (!Number.isInteger(points) || points < 1 || reason.trim().length < 2 || /[<>@]|\d{5,}/.test(reason)) throw new RejectedError('INVALID')
    const student = s.bonuses.filter((b) => b.day === d && b.studentId === sid).reduce((a, b) => a + b.points, 0)
    const mine = s.bonuses.filter((b) => b.day === d).reduce((a, b) => a + b.points, 0)
    if (student + points > s.settings.bonusStudentDaily) throw new RejectedError('BONUS_STUDENT_CAP')
    if (mine + points > s.settings.bonusTeacherDaily) throw new RejectedError('BONUS_TEACHER_CAP')
    await demoAdapter.profiles.adjust(cid, sid, points, `צ'ופר מהמורה: ${reason.trim()}`)
    s.bonuses.push({ studentId: sid, day: d, points, reason: reason.trim(), requestId }); save(cid, s)
    return { replayed: false, points }
  },
  async classList(cid, code) {
    const s = load(cid), gid = Object.entries(s.codes).find(([, v]) => v === normalizeClassCode(code))?.[0]
    if (!gid) throw new RejectedError('FORBIDDEN')
    const c = await camp(cid), people = await students(cid)
    return { groupId: gid, groupName: c.groups.find((g) => g.id === gid)?.name ?? '', students: people.filter((p) => p.groupId === gid && s.roster[p.profileId] && !s.roster[p.profileId].claimed).map((p) => ({ id: p.profileId, alias: p.name })) }
  },
  async claim(cid, code, sid) {
    const list = await demoSchools.classList(cid, code)
    const st = list.students.find((x) => x.id === sid)
    if (!st) throw new RejectedError('ALREADY_CLAIMED')
    const s = load(cid); s.roster[sid].claimed = true; save(cid, s)
    const code8 = randomCode(8)
    await demoAdapter.profiles.register(cid, { id: sid, name: st.alias, groupId: list.groupId, color: COLORS[0], restoreCode: code8 })
    return { profileId: sid, alias: st.alias, groupId: list.groupId, recoveryKey: code8 }
  },
}

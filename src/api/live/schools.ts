/**
 * LIVE schools (ws-schools) on top of campaign-api (routes: _shared/schools.mjs, server: R63).
 * Organiser/teacher calls go through the live adapter's scoped runtime (its error mapping); the class-code claim uses the
 * participant transport and stores the new device credential exactly like enrollment. Every answer is checked; a malformed one
 * is UNCERTAIN, never shown as success. Request ids for import and bonus are kept on this device until the server answers.
 */
import type { ClaimResult, ClassListing, ImportPreview, ImportResult, MarkResult, MarkState, RosterRow, SchoolScope, SchoolSettings, SchoolState, SchoolStats, SchoolsApi, TeacherRoster } from '../schools'
import { cardLink, classCodeHash, newClassCode, randomHex, sha256Hex } from '../schools'
import { ForbiddenError, NetworkError, RateLimitedError, RejectedError, UnavailableError, UncertainError } from '../contracts'

type J = Record<string, any>
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
const isObj = (v: unknown): v is J => !!v && typeof v === 'object' && !Array.isArray(v)
const bad = (): never => { throw new UncertainError('INVALID_ACK') }
const int = (v: unknown, min: number, max: number): v is number => Number.isSafeInteger(v) && (v as number) >= min && (v as number) <= max
const STATES: MarkState[] = ['MARKED', 'ALREADY', 'SELF_REPORTED', 'FORBIDDEN', 'DONE', 'DAILY_LIMIT', 'LOCKED', 'INVALID', 'REFUSED']

export interface LiveSchoolsDeps {
  owner(kind: 'read' | 'write', campaignId: string, action: string, body: J): Promise<any>
  transport(body: J): Promise<{ status: number; data: any; retryAfterMs?: number }>
  saveProfile(campaignId: string, p: { profileId: string; runId: string; deviceToken: string; recoveryKey: string; name: string; groupId?: string }): void
  publicBase(): string
  tab: Storage
}

const settings = (s: J): SchoolSettings => (isObj(s) && int(s.bonus_student_daily, 1, 200) && int(s.bonus_teacher_daily, 1, 5000) && int(s.undo_minutes, 1, 120)
  ? { bonusStudentDaily: s.bonus_student_daily, bonusTeacherDaily: s.bonus_teacher_daily, undoMinutes: s.undo_minutes } : bad())
const scope = (s: J): SchoolScope => (isObj(s) && ['owner', 'manager', 'guide', 'teacher', 'viewer'].includes(s.role)
  ? { role: s.role, groupId: typeof s.group_id === 'string' ? s.group_id : null, canMark: s.can_mark === true, canBonus: s.can_bonus === true, manage: s.manage === true } : bad())
/** A locked module (R63 not applied / routes not deployed) is "not connected", never a failure. */
const locked = (e: unknown) => (e instanceof RejectedError && e.code === 'MODULE_LOCKED' ? new UnavailableError('MODULE_NOT_CONNECTED') : (e as Error))

export function createLiveSchools(d: LiveSchoolsDeps): SchoolsApi {
  const admin = async (kind: 'read' | 'write', cid: string, op: string, args: J = {}) => { try { return await d.owner(kind, cid, 'school-admin', { op, args }) } catch (e) { throw locked(e) } }
  const teacher = async (kind: 'read' | 'write', cid: string, op: string, args: J = {}) => { try { return await d.owner(kind, cid, 'school-teacher', { op, args }) } catch (e) { throw locked(e) } }
  const participant = async (body: J) => {
    let res
    try { res = await d.transport(body) } catch { throw new NetworkError() }
    if (res.status === 200 || res.status === 201) return res.data
    if (res.status === 403) throw new ForbiddenError()
    if (res.status === 409 && res.data?.code === 'MODULE_LOCKED') throw new UnavailableError('MODULE_NOT_CONNECTED')
    if (res.status === 429) throw new RateLimitedError((res.retryAfterMs ?? 0) / 1000)
    if (res.status >= 500) throw new UncertainError('CLAIM_UNCERTAIN')
    throw new RejectedError(res.data?.code ?? 'REJECTED')
  }
  /** one request id per logical write, kept in this tab until the server answers (an explicit retry is the SAME request) */
  const reqId = (k: string) => { const v = d.tab.getItem(k) ?? crypto.randomUUID(); d.tab.setItem(k, v); return v }

  return {
    mode: 'live',
    async state(cid) {
      const x = await admin('read', cid, 'state')
      if (!isObj(x) || x.capability !== 'schools_v1' || !Array.isArray(x.classes)) bad()
      return {
        scope: scope(x.scope), strategy: x.strategy, settings: settings(x.settings), participantLimit: int(x.participant_limit, 1, 1e7) ? x.participant_limit : null, enrolled: int(x.enrolled, 0, 1e7) ? x.enrolled : 0,
        taskModes: (x.task_modes ?? []).map((t: J) => ({ taskId: String(t.mission_id), mode: t.mode, windowStart: t.window_start ?? null, windowEnd: t.window_end ?? null })),
        teachers: (x.teachers ?? []).map((t: J) => ({ userId: String(t.user_id), groupId: t.group_id ?? null, canMark: t.can_mark === true, canBonus: t.can_bonus === true, active: t.active === true })),
        classes: x.classes.map((c: J) => ({ id: String(c.id), name: String(c.name), students: c.students ?? 0, imported: c.imported ?? 0, claimed: c.claimed ?? 0, classCode: c.class_code === true })),
        demo: false,
      } satisfies SchoolState
    },
    async saveSettings(cid, s) { const x = await admin('write', cid, 'settings', { bonus_student_daily: s.bonusStudentDaily, bonus_teacher_daily: s.bonusTeacherDaily, undo_minutes: s.undoMinutes }); if (x?.ok !== true) bad() },
    async setTaskMode(cid, m) { const x = await admin('write', cid, 'task-mode', { mission_id: m.taskId, mode: m.mode, window_start: m.windowStart, window_end: m.windowEnd }); if (x?.ok !== true) bad() },
    async setTeacher(cid, userId, flags) {
      const x = flags ? await admin('write', cid, 'teacher-set', { user_id: userId, can_mark: flags.canMark, can_bonus: flags.canBonus }) : await admin('write', cid, 'teacher-remove', { user_id: userId })
      if (x?.ok !== true) bad()
    },
    async teacherInvite(cid, token, flags) { const x = await admin('write', cid, 'teacher-invite', { token_hash: await sha256Hex(token), can_mark: flags.canMark, can_bonus: flags.canBonus }); if (x?.ok !== true) bad() },
    async previewImport(cid, rows) {
      const x = await admin('read', cid, 'import', { dry_run: true, rows: rows.map(wire) })
      if (!isObj(x) || x.dry_run !== true || !int(x.new, 0, 2000)) bad()
      return { rows: x.rows, new: x.new, existing: x.existing ?? 0, classesNew: x.classes_new ?? 0, room: int(x.room, -1e7, 1e7) ? x.room : null, runActive: x.run_active === true } satisfies ImportPreview
    },
    async importRoster(cid, rows) {
      const body = rows.map(wire)
      const k = `gm:schools:import:v1:${cid}:${await sha256Hex(JSON.stringify(body))}`
      const x = await admin('write', cid, 'import', { request_id: reqId(k), rows: body })
      if (!isObj(x) || !int(x.new, 0, 2000) || !int(x.rows, 1, 2000)) bad()
      d.tab.removeItem(k)
      return { rows: x.rows, new: x.new, updated: x.updated ?? 0, unchanged: x.unchanged ?? 0, classesNew: x.classes_new ?? 0, enrolled: x.enrolled ?? 0, runActive: x.run_active === true, replayed: x.replayed === true } satisfies ImportResult
    },
    async issueCards(cid, students, slug) {
      const made = await Promise.all(students.map(async (s) => { const secret = randomHex(); return { ...s, secret, hash: await sha256Hex(secret) } }))
      const out: { id: string; alias: string; link: string }[] = []
      for (let i = 0; i < made.length; i += 400) {
        const part = made.slice(i, i + 400)
        const x = await admin('write', cid, 'cards', { items: part.map((m) => ({ profile_id: m.id, hash: m.hash })) })
        if (!int(x?.issued, 0, 400) || x.issued !== part.length) bad()
        out.push(...part.map((m) => ({ id: m.id, alias: m.alias, link: cardLink(d.publicBase(), slug, m.id, m.secret) })))
      }
      return out
    },
    async setClassCode(cid, groupId, on) {
      const code = on ? newClassCode() : null
      const x = await admin('write', cid, 'class-code', { group_id: groupId, code_hash: code ? await classCodeHash(code) : null })
      if (x?.ok !== true) bad()
      return code
    },
    async removeStudent(cid, sid) { const x = await admin('write', cid, 'remove-student', { profile_id: sid }); if (x?.removed !== true) bad() },
    async rename(cid, sid, name) { const x = await admin('write', cid, 'rename', { profile_id: sid, name }); if (x?.profile_id !== sid || typeof x.alias !== 'string') bad(); return x.alias },
    async stats(cid, days) {
      let x
      try { x = await d.owner('read', cid, 'school-stats', { days }) } catch (e) { throw locked(e) }
      if (!isObj(x) || !Array.isArray(x.classes)) bad()
      return { day: String(x.day), days: x.days, demo: false, classes: x.classes.map((c: J) => ({ id: String(c.id), name: String(c.name), students: c.students ?? 0, claimed: c.claimed ?? 0, series: (c.series ?? []).map((s: J) => ({ day: String(s.day), present: s.present ?? 0, marks: s.marks ?? 0, selfReports: s.self_reports ?? 0 })) })) } satisfies SchoolStats
    },
    async roster(cid, groupId) {
      const x = await teacher('read', cid, 'roster', groupId ? { group_id: groupId } : {})
      if (!isObj(x) || !Array.isArray(x.students) || !Array.isArray(x.tasks)) bad()
      return {
        day: String(x.day), scope: scope(x.scope), settings: settings(x.settings), classes: (x.classes ?? []).map((c: J) => ({ id: String(c.id), name: String(c.name) })), groupId: x.group_id ?? null,
        tasks: x.tasks.map((t: J) => ({ id: String(t.id), title: String(t.title), mode: t.mode, points: t.points ?? 0, windowStart: t.window_start ?? null, windowEnd: t.window_end ?? null, open: t.open !== false })),
        students: x.students.map((s: J) => ({ id: String(s.id), alias: String(s.alias), groupId: s.group_id ?? null, claimed: s.claimed === true, cardIssued: s.card_issued === true, bonusToday: s.bonus_today ?? 0,
          marks: (s.marks ?? []).map((m: J) => ({ taskId: String(m.mission_id), markedAt: String(m.marked_at), source: m.source, undoUntil: String(m.undo_until) })) })),
        myBonusToday: x.my_bonus_today ?? 0, demo: false,
      } satisfies TeacherRoster
    },
    async mark(cid, items) {
      const out: MarkResult[] = []
      for (let i = 0; i < items.length; i += 80) {
        const part = items.slice(i, i + 80)
        const x = await teacher('write', cid, 'mark', { items: part.map((m) => ({ mission_id: m.taskId, profile_id: m.studentId })) })
        if (!isObj(x) || !Array.isArray(x.results) || x.results.length !== part.length) bad()
        out.push(...x.results.map((r: J) => (STATES.includes(r.state) ? { taskId: String(r.mission_id), studentId: String(r.profile_id), state: r.state as MarkState } : bad())))
      }
      return out
    },
    async unmark(cid, item) {
      const x = await teacher('write', cid, 'unmark', { mission_id: item.taskId, profile_id: item.studentId })
      if (x?.state !== 'UNDONE' && x?.state !== 'ALREADY_UNDONE') bad()
      return x.state
    },
    async bonus(cid, sid, points, reason, requestId) {
      const x = await teacher('write', cid, 'bonus', { profile_id: sid, points, reason: reason.trim(), request_id: requestId })
      if (!isObj(x) || typeof x.replayed !== 'boolean' || !int(x.points, 1, 200)) bad()
      return { replayed: x.replayed, points: x.points }
    },
    async classList(cid, code) {
      const x = await participant({ action: 'participant-school-class', campaign_id: cid, class_code: code })
      if (!isObj(x) || !UUID.test(String(x.group_id)) || !Array.isArray(x.students)) bad()
      return { groupId: x.group_id, groupName: String(x.group_name ?? ''), students: x.students.map((s: J) => ({ id: String(s.id), alias: String(s.alias) })) } satisfies ClassListing
    },
    async claim(cid, code, sid, opts) {
      if (!opts.challenge) throw new RejectedError('CHALLENGE_REQUIRED')
      // the claim key stays in this tab until the server answered: a retry after a lost answer returns the same credential
      const k = `gm:schools:claim:v1:${cid}:${sid}`
      const key = d.tab.getItem(k) ?? randomHex()
      d.tab.setItem(k, key)
      const x = await participant({ action: 'participant-school-claim', campaign_id: cid, class_code: code, profile_id: sid, claim_key: key, challenge: opts.challenge })
      if (!isObj(x) || String(x.profile_id).toLowerCase() !== sid.toLowerCase() || !UUID.test(String(x.run_id)) || !/^[0-9a-f]{64}$/i.test(String(x.device_token)) || typeof x.recovery_key !== 'string') bad()
      d.saveProfile(cid, { profileId: sid.toLowerCase(), runId: x.run_id, deviceToken: x.device_token, recoveryKey: x.recovery_key, name: String(x.alias), groupId: x.group_id ?? undefined })
      d.tab.removeItem(k)
      return { profileId: sid.toLowerCase(), alias: String(x.alias), groupId: x.group_id ?? null, recoveryKey: x.recovery_key } satisfies ClaimResult
    },
  }
}
const wire = (r: RosterRow) => (r.key ? { class: r.className, name: r.name, key: r.key } : { class: r.className, name: r.name })

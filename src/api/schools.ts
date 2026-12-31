/**
 * Schools and remote learning API (R63; ws-schools). Server: candidates/r63_schools_remote_learning_candidate.sql, routes in
 * campaign-api/_shared/schools.mjs. Implemented by src/api/live/schools.ts (live) and src/api/demoSchools.ts (demo, this browser).
 *
 * Trust based, no Zoom or any other external connection: a lesson or an assignment is an ordinary task. Per task the organiser
 * chooses who reports it: the student (optionally inside a daily time window, optionally with a photo), the teacher (she marks her
 * class), or both. A teacher mark is an approved report written by the ONE scoring engine; a bonus ("צ'ופר") is a correction through
 * the same engine, capped per day and audited. A teacher sees only her own class.
 */
import type { Campaign } from '../domain/app'
import { liveAccepted } from '../config/accepted'
import { api } from './index'
import { lazyApi } from './lazyApi'
import { UnavailableError } from './contracts'

export type ReportMode = 'self' | 'teacher' | 'both'
export const MODE_LABEL: Record<ReportMode, string> = { self: 'התלמידים מדווחים', teacher: 'המורה מסמנת', both: 'שניהם' }
export interface TaskMode { taskId: string; mode: ReportMode; windowStart: string | null; windowEnd: string | null }
export interface SchoolSettings { bonusStudentDaily: number; bonusTeacherDaily: number; undoMinutes: number }
export interface SchoolScope { role: 'owner' | 'manager' | 'guide' | 'teacher' | 'viewer'; groupId: string | null; canMark: boolean; canBonus: boolean; manage: boolean }
export interface SchoolClass { id: string; name: string; students: number; imported: number; claimed: number; classCode: boolean }
export interface SchoolTeacher { userId: string; groupId: string | null; canMark: boolean; canBonus: boolean; active: boolean }
export interface SchoolState { scope: SchoolScope; strategy: 'together' | 'competition' | 'both'; settings: SchoolSettings; participantLimit: number | null; enrolled: number; taskModes: TaskMode[]; teachers: SchoolTeacher[]; classes: SchoolClass[]; demo: boolean }

export interface RosterTask { id: string; title: string; mode: 'teacher' | 'both'; points: number; windowStart: string | null; windowEnd: string | null; open: boolean }
export interface RosterMark { taskId: string; markedAt: string; source: 'teacher' | 'self_approved' | 'self_existing'; undoUntil: string }
export interface RosterStudent { id: string; alias: string; groupId: string | null; claimed: boolean; cardIssued: boolean; bonusToday: number; marks: RosterMark[] }
export interface TeacherRoster { day: string; scope: SchoolScope; settings: SchoolSettings; classes: { id: string; name: string }[]; groupId: string | null; tasks: RosterTask[]; students: RosterStudent[]; myBonusToday: number; demo: boolean }

export type MarkState = 'MARKED' | 'ALREADY' | 'SELF_REPORTED' | 'FORBIDDEN' | 'DONE' | 'DAILY_LIMIT' | 'LOCKED' | 'INVALID' | 'REFUSED'
export interface MarkItem { taskId: string; studentId: string }
export interface MarkResult extends MarkItem { state: MarkState }

export interface RosterRow { className: string; name: string; /** sha-256 of the student number, made in this browser; the number itself never leaves it */ key?: string }
export interface ImportPreview { rows: number; new: number; existing: number; classesNew: number; room: number | null; runActive: boolean }
export interface ImportResult { rows: number; new: number; updated: number; unchanged: number; classesNew: number; enrolled: number; runActive: boolean; replayed: boolean }
export interface ClassStats { id: string; name: string; students: number; claimed: number; series: { day: string; present: number; marks: number; selfReports: number }[] }
export interface SchoolStats { day: string; days: number; classes: ClassStats[]; demo: boolean }
export interface ClassListing { groupId: string; groupName: string; students: { id: string; alias: string }[] }
export interface ClaimResult { profileId: string; alias: string; groupId: string | null; recoveryKey: string }

export interface SchoolsApi {
  mode: 'demo' | 'live'
  /** organiser (or a teacher: her class only): settings, task modes, classes, teachers */
  state(campaignId: string): Promise<SchoolState>
  saveSettings(campaignId: string, s: SchoolSettings): Promise<void>
  setTaskMode(campaignId: string, m: TaskMode): Promise<void>
  /** owner: an active S42 guide of a class with 'review' becomes a teacher (or loses the teacher flags) */
  setTeacher(campaignId: string, userId: string, flags: { canMark: boolean; canBonus: boolean } | null): Promise<void>
  /** owner: the pending team invite (by its token) becomes a teacher invite; the flags apply when it is accepted */
  teacherInvite(campaignId: string, inviteToken: string, flags: { canMark: boolean; canBonus: boolean }): Promise<void>
  previewImport(campaignId: string, rows: RosterRow[]): Promise<ImportPreview>
  /** idempotent per request id (kept on this device until the server answers) */
  importRoster(campaignId: string, rows: RosterRow[]): Promise<ImportResult>
  /** personal cards: new claim secrets made here; returns the links to print (shown once) */
  issueCards(campaignId: string, students: { id: string; alias: string }[], slug: string): Promise<{ id: string; alias: string; link: string }[]>
  /** class code (shown once); null switches the code off */
  setClassCode(campaignId: string, groupId: string, on: boolean): Promise<string | null>
  removeStudent(campaignId: string, studentId: string): Promise<void>
  /** corrects a name; points, group and codes stay. Returns the name as saved */
  rename(campaignId: string, studentId: string, name: string): Promise<string>
  stats(campaignId: string, days: number): Promise<SchoolStats>
  /** teacher */
  roster(campaignId: string, groupId?: string | null): Promise<TeacherRoster>
  mark(campaignId: string, items: MarkItem[]): Promise<MarkResult[]>
  unmark(campaignId: string, item: MarkItem): Promise<'UNDONE' | 'ALREADY_UNDONE'>
  bonus(campaignId: string, studentId: string, points: number, reason: string, requestId: string): Promise<{ replayed: boolean; points: number }>
  /** student (public, by class code) */
  classList(campaignId: string, classCode: string): Promise<ClassListing>
  claim(campaignId: string, classCode: string, studentId: string, opts: { challenge?: string }): Promise<ClaimResult>
}

/** Live schools need the server (R63 + campaign-api routes) AND this build's acceptance token `schools`. */
export const liveSchoolsAccepted = () => liveAccepted('schools')

export function schoolsFor(c: Pick<Campaign, 'demo'> | null | undefined): SchoolsApi | null {
  if (!c) return null
  if (c.demo) return demoSchoolsLazy
  if (!liveSchoolsAccepted()) return null
  return (api as typeof api & { schools?: SchoolsApi }).schools ?? null
}

const METHODS = ['state', 'saveSettings', 'setTaskMode', 'setTeacher', 'teacherInvite', 'previewImport', 'importRoster', 'issueCards', 'setClassCode', 'removeStudent', 'rename', 'stats', 'roster', 'mark', 'unmark', 'bonus', 'classList', 'claim'] as const
const demoSchoolsLazy: SchoolsApi = lazyApi<SchoolsApi>(() => import('./demoSchools').then((m) => m.demoSchools), METHODS, { mode: 'demo' })

export function routedSchools(ready: Promise<{ schools?: SchoolsApi }>): SchoolsApi {
  const s = async () => { const x = (await ready).schools; if (!x) throw new UnavailableError('MODULE_NOT_CONNECTED'); return x }
  const out: Record<string, unknown> = { mode: 'live' }
  for (const k of METHODS) out[k] = async (...a: unknown[]) => { const x = await s(); return (x[k] as unknown as (...y: unknown[]) => unknown).apply(x, a) }
  return out as unknown as SchoolsApi
}

// ---------- shared helpers (both adapters, the UI and the tests) ----------
/** 32 random bytes as 64 hex chars (Web Crypto CSPRNG). */
export const randomHex = () => Array.from(crypto.getRandomValues(new Uint8Array(32)), (b) => b.toString(16).padStart(2, '0')).join('')
export async function sha256Hex(s: string) {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s))
  return Array.from(new Uint8Array(d), (b) => b.toString(16).padStart(2, '0')).join('')
}
/** Class code alphabet: no 0/O, 1/I/L. 8 characters = 40 bits. */
const CODE_ABC = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'
export function newClassCode(): string {
  const b = crypto.getRandomValues(new Uint8Array(8))
  return Array.from(b, (x) => CODE_ABC[x % CODE_ABC.length]).join('')
}
export const normalizeClassCode = (x: string) => x.toUpperCase().replace(/[\s-]/g, '')
export const validClassCode = (x: string) => /^[A-Z2-9]{6,12}$/.test(normalizeClassCode(x))
/** Same hash as the Edge (only the hash is stored). */
export const classCodeHash = (code: string) => sha256Hex('givemitz:r63:class:' + normalizeClassCode(code))
/** Hash of a student number (this browser only): the number never leaves the device and is never shown again. */
export const studentNumberKey = (campaignId: string, n: string) => sha256Hex('gm:r63:student-number:' + campaignId.toLowerCase() + ':' + n.replace(/\D/g, ''))
/** A personal card link: the claim secret travels only inside the link (the hash part, never sent to a server). */
export const cardLink = (base: string, slug: string, profileId: string, secret: string) => `${base}#/claim/${slug}?k=${profileId}.${secret}`
export const classLink = (base: string, slug: string, code: string) => `${base}#/claim/${slug}?code=${code}`

/** Plain-language data notice for parents and teachers (shown in the school panel and on the claim page). */
export const PRIVACY_NOTE = {
  stored: 'שם התלמיד או התלמידה כפי שבית הספר כתב אותו, והכיתה. בלי תעודת זהות, בלי טלפון, בלי כתובת ובלי אימייל: אם הם מופיעים בקובץ, הם לא נשלחים בכלל.',
  activity: 'מה דווח או סומן (למשל "נכח בשיעור") ומתי, והנקודות. מספר תלמיד, אם יש, הופך בדפדפן לקוד מוצפן חד־כיווני ולא נשמר כמו שהוא.',
  who: 'המורה רואה רק את הכיתה שלה. הנהלת בית הספר רואה את כל הכיתות. בלוח הציבורי מופיעים שמות רק אם הקמפיין הוגדר להציג אותם. בחידון חי, בגלגל היומי ובתפיסה היומית המשתתפים רואים שמות תצוגה של אחרים, ומי שיש לו קוד של חידון רואה את שמות השחקנים בו.',
  retention: 'הנתונים נשמרים כל עוד הקמפיין פעיל ובתקופת התוצאות שלו. תמונות הוכחה, אם יש, נשמרות באחסון פרטי, והנהלת בית הספר יכולה למחוק אותן.',
  deletion: 'הנהלת בית הספר יכולה להסיר תלמיד בכל רגע: השם מוחלף וקוד הגישה מבוטל. הנקודות נשארות בלי שם, כדי שסכום הכיתה יישאר נכון. השם יכול להישאר בתוצאות של הגרלה שכבר נערכה ובהערות שהמנהל כתב. הורה שרוצה הסרה פונה לבית הספר.',
}

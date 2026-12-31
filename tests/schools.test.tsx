/**
 * Schools / remote learning (ws-schools): roster file reading (xlsx written by openpyxl, xlsx with shared strings, CSV UTF-8 with
 * BOM and semicolons, CSV Windows-1255), preview validation (sensitive columns dropped, missing class, ID-like names,
 * duplicates), wire rows (only class, name and a hash), the teacher outbox, the teacher roster screen (demo: bulk mark,
 * untick, send, bonus with caps, a11y), the claim page (class code + personal card), the remote-learning template and the
 * live adapter's strict mapping.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import axe from 'axe-core'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { buildPreview, decodeText, guessMapping, parseCsv, parseXlsx, readRosterFile, toWireRows } from '../src/features/schools/rosterFile'
import { due, effectiveMarked, enqueue, type QueuedOp } from '../src/features/schools/markQueue'
import { createLiveSchools } from '../src/api/live/schools'
import { classCodeHash, studentNumberKey } from '../src/api/schools'
import { RejectedError, UnavailableError, UncertainError } from '../src/api/contracts'
import { ToastProvider } from '../src/components/ui/kit'

const fx = (n: string) => { const b = readFileSync(join(__dirname, 'fixtures/schools', n)); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer }

beforeAll(() => {
  ;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true
  document.documentElement.lang = 'he'; document.documentElement.dir = 'rtl'; document.title = 'GiveMitz'
  window.matchMedia = ((q: string) => ({ matches: /reduce/.test(q), media: q, onchange: null, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, dispatchEvent() { return false } })) as any
})
let root: Root | null = null
const tick = (ms = 30) => act(() => new Promise((r) => setTimeout(r, ms)))
async function mount(node: React.ReactNode) {
  act(() => root?.unmount())
  document.body.innerHTML = ''
  const host = document.createElement('div'); document.body.append(host)
  root = createRoot(host)
  await act(async () => { root!.render(<ToastProvider>{node}</ToastProvider>) })
  await tick()
}
afterEach(() => { act(() => root?.unmount()); root = null; localStorage.clear(); sessionStorage.clear() })
const text = () => document.body.textContent ?? ''
const btn = (t: string | RegExp) => [...document.querySelectorAll('button')].find((b) => { const s = (b.textContent ?? '') + ' ' + (b.getAttribute('aria-label') ?? ''); return typeof t === 'string' ? s.includes(t) : t.test(s) })
async function until(f: () => boolean, ms = 15000) { const end = Date.now() + ms; while (!f()) { if (Date.now() > end) throw new Error('timeout: ' + text().slice(0, 400)); await tick(60) } }
async function axeOk() {
  const r = await axe.run(document, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] }, rules: { 'color-contrast': { enabled: false } } })
  expect(r.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => `${v.id}: ${v.nodes.slice(0, 2).map((n) => n.target).join(' | ')}`)).toEqual([])
}

describe('roster file reading (in the browser only)', () => {
  it('xlsx written by a spreadsheet program: first sheet, Hebrew headers, sensitive columns dropped, problems found', async () => {
    const t = await parseXlsx(fx('roster.xlsx'))
    expect(t[0]).toEqual(['כיתה', 'שם פרטי', 'שם משפחה', 'ת"ז', 'טלפון הורה', 'מספר תלמיד', 'הערות'])
    const m = guessMapping(t)
    expect(m.header).toBe(true)
    expect(m.roles).toEqual(['class', 'first', 'last', 'sensitive', 'sensitive', 'number', 'ignore'])
    const p = buildPreview(t, m)
    expect(p.dropped).toEqual(['ת"ז', 'טלפון הורה'])
    expect(p.ignored).toEqual(['הערות'])
    expect(p.ok.map((r) => `${r.className}:${r.name}`)).toEqual(['א1:נועה כהן', 'א1:יוסי לוי', 'א1:דנה', 'ב2:משה פרץ', 'ב2:שירה אברהם', 'ג3:אורי שמש'])
    expect(p.bad.map((r) => r.problem)).toEqual(['NO_CLASS', 'DUPLICATE', 'NAME_DIGITS'])
    expect(p.classes).toEqual([{ name: 'א1', count: 3 }, { name: 'ב2', count: 2 }, { name: 'ג3', count: 1 }])
    // the wire carries ONLY class, name and a hash of the student number: no ID number, no phone, no raw number
    const wire = await toWireRows('demo', p.ok)
    const json = JSON.stringify(wire)
    for (const secret of ['012345678', '0521234567', '1001', '"1002"']) expect(json).not.toContain(secret)
    expect(Object.keys(wire[0]).sort()).toEqual(['className', 'key', 'name'])
    expect(wire[0].key).toBe(await studentNumberKey('demo', '1001'))
    expect(wire[0].key).toMatch(/^[0-9a-f]{64}$/)
    expect(wire[4].key).toBeUndefined()
  })
  it('xlsx with shared strings, rich text, a renamed sheet part and numeric cells', async () => {
    const t = await parseXlsx(fx('roster-shared.xlsx'))
    expect(t).toEqual([['כיתה', 'שם התלמיד', 'מספר תלמיד', 'טלפון'], ['ד1', 'אביגיל', '2001', '521234567'], ['ד1', 'בנימין', '2002']])
    const p = buildPreview(t, guessMapping(t))
    expect(p.dropped).toEqual(['טלפון'])
    expect(p.ok.map((r) => r.number)).toEqual(['2001', '2002'])
  })
  it('CSV: UTF-8 with BOM, semicolons, quotes; an e-mail column is dropped', async () => {
    const t = parseCsv(decodeText(fx('roster.csv')))
    expect(t).toEqual([['כיתה', 'שם', 'דוא"ל'], ['א1', 'כהן, נועה', 'noa@example.invalid'], ['א1', 'יוסי לוי', ''], ['ב2', 'משה "הגדול" פרץ', '']])
    const p = buildPreview(t, guessMapping(t))
    expect(p.dropped).toEqual(['דוא"ל'])
    expect(JSON.stringify(await toWireRows('demo', p.ok))).not.toContain('example.invalid')
  })
  it('CSV saved by older Hebrew Excel (Windows-1255) is decoded', () => {
    expect(parseCsv(decodeText(fx('roster-1255.csv')))).toEqual([['כיתה', 'שם'], ['א1', 'נועה כהן'], ['ב2', 'משה פרץ']])
  })
  it('refuses a file over 5 MB, an old .xls and a corrupt zip; no header: two columns are class + name', async () => {
    await expect(readRosterFile({ name: 'x.csv', size: 6e6, arrayBuffer: async () => new ArrayBuffer(1) })).rejects.toMatchObject({ code: 'TOO_BIG' })
    await expect(readRosterFile({ name: 'x.xls', size: 10, arrayBuffer: async () => new TextEncoder().encode('\xD0\xCF old').buffer as ArrayBuffer })).rejects.toMatchObject({ code: 'UNSUPPORTED' })
    const zipHead = new Uint8Array([0x50, 0x4b, 0x03, 0x04, 1, 2, 3, 4, 5])
    await expect(readRosterFile({ name: 'x.xlsx', size: 9, arrayBuffer: async () => zipHead.buffer })).rejects.toMatchObject({ code: 'NOT_XLSX' })
    const t = parseCsv('א1,נועה\nא1,יוסי\n')
    expect(guessMapping(t)).toEqual({ header: false, roles: ['class', 'name'] })
    expect(buildPreview(t, guessMapping(t)).ok).toHaveLength(2)
  })
  it('too many rows is flagged (2,000 max)', () => {
    const t = [['כיתה', 'שם'], ...Array.from({ length: 2001 }, (_, i) => ['א', `תלמיד ${String.fromCharCode(1488 + (i % 27))}${i % 1000}`])]
    expect(buildPreview(t, guessMapping(t)).tooMany).toBe(true)
  })
})

describe('teacher outbox', () => {
  const op = (o: Partial<QueuedOp>): QueuedOp => ({ op: 'mark', taskId: 't', studentId: 's', day: '2026-12-11', at: 0, ...o })
  it('keeps the last wish per student; a mark undone before sending sends nothing; old days are dropped', () => {
    let q = enqueue([], op({}), false)
    q = enqueue(q, op({ op: 'unmark' }), false)
    expect(q).toEqual([])
    q = enqueue([], op({ op: 'unmark', at: 5 }), true)
    expect(q).toHaveLength(1)
    q = enqueue(q, op({ op: 'mark', at: 6 }), true)
    expect(q).toEqual([])
    const d = due([op({ at: 0 }), op({ studentId: 'b', at: 9000 }), op({ studentId: 'c', day: '2026-12-10' })], '2026-12-11', 10000)
    expect(d.ready.map((x) => x.studentId)).toEqual(['s'])
    expect(d.waiting.map((x) => x.studentId)).toEqual(['b'])
    expect(d.stale.map((x) => x.studentId)).toEqual(['c'])
    expect([...effectiveMarked(new Set(['t:x']), [op({ studentId: 'y' }), op({ op: 'unmark', studentId: 'x' })], '2026-12-11')]).toEqual(['t:y'])
  })
})

describe('teacher roster screen (demo)', () => {
  it('bulk "כולם נכחו", untick an absent student, send after the undo moment, then a capped bonus', async () => {
    const { demoSchools } = await import('../src/api/demoSchools')
    const { demoAdapter } = await import('../src/api/demoAdapter')
    await demoSchools.importRoster('demo', [{ className: 'ארזים', name: 'נועה' }, { className: 'ארזים', name: 'יוסי' }, { className: 'ארזים', name: 'דנה' }])
    await demoSchools.setTaskMode('demo', { taskId: 'd3', mode: 'teacher', windowStart: null, windowEnd: null })
    const { TeacherPage } = await import('../src/features/schools/TeacherPage')
    await mount(<TeacherPage id="demo" />)
    await until(() => text().includes('נועה') && text().includes('חצי שעה לימוד'))
    expect(document.querySelectorAll('h1')).toHaveLength(1)
    await act(async () => { btn('כולם נכחו')!.click() })
    await tick(60)
    expect(document.querySelectorAll('.sch__row.is-on')).toHaveLength(3)
    const dana = [...document.querySelectorAll<HTMLButtonElement>('.sch__mark')].find((b) => b.textContent!.includes('דנה'))!
    await act(async () => { dana.click() })
    expect(dana.getAttribute('aria-pressed')).toBe('false')
    expect(text()).toContain('ממתין לשליחה')
    await axeOk()
    // after the 5 s undo moment the outbox sends; the demo engine approves the reports (the same scoring the board uses)
    await until(() => !text().includes('ממתין לשליחה'), 20000)
    const r = await demoSchools.roster('demo', null)
    expect(r.students.filter((s) => s.marks.some((m) => m.taskId === 'd3')).map((s) => s.alias).sort()).toEqual(['יוסי', 'נועה'])
    // the example campaign also holds example reports (profiles ex0..): look only at the class's own
    const reps = (await demoAdapter.reports.list('demo')).filter((x) => x.taskId === 'd3' && !/^ex\d/.test(x.profileId))
    expect(reps.map((x) => x.status)).toEqual(['approved', 'approved'])
    // marking again the same day changes nothing (one per task / student / day)
    const again = await demoSchools.mark('demo', [{ taskId: 'd3', studentId: r.students.find((s) => s.alias === 'נועה')!.id }])
    expect(again[0].state).toBe('ALREADY')
    // bonus: the sheet offers only what is left under the daily cap
    await act(async () => { btn(/צ'ופר לנועה/)!.click() })
    await tick(40)
    expect(document.querySelector('[role="dialog"]')).toBeTruthy()
    await act(async () => { (document.querySelector('input[name="pts"]') as HTMLInputElement).click() })
    await act(async () => { btn('לתת')!.click() })
    await until(() => (document.querySelector('.sch__gift .num')?.textContent ?? '') !== '')
    await expect(demoSchools.bonus('demo', r.students.find((s) => s.alias === 'נועה')!.id, 10, 'עוד', crypto.randomUUID())).rejects.toMatchObject({ code: 'BONUS_STUDENT_CAP' })
  }, 40000)
})

describe('student claim page (demo)', () => {
  it('class code: pick your own name once; the name leaves the list; a personal card enters directly', async () => {
    const { demoSchools } = await import('../src/api/demoSchools')
    await demoSchools.importRoster('demo', [{ className: 'אלונים', name: 'שירה' }, { className: 'אלונים', name: 'עידו' }])
    const code = (await demoSchools.setClassCode('demo', 'g2', true))!
    location.hash = `#/claim/demo?code=${code}`
    const { ClaimPage } = await import('../src/features/schools/ClaimPage')
    await mount(<ClaimPage slug="demo" />)
    await until(() => !!document.querySelector('.sch-claim__code'))
    expect(location.hash).toBe('#/claim/demo') // the code is removed from the address bar
    expect((document.querySelector('.sch-claim__code') as HTMLInputElement).value).toBe(code)
    await act(async () => { (document.querySelector('form') as HTMLFormElement).requestSubmit() })
    await until(() => text().includes('מי אתם'))
    await axeOk()
    const shira = [...document.querySelectorAll<HTMLInputElement>('input[name="me"]')].find((i) => i.parentElement!.textContent!.includes('שירה'))!
    await act(async () => { shira.click() })
    await act(async () => { btn('זה אני')!.click() })
    await act(async () => { btn('כן, זה השם שלי')!.click() })
    await until(() => text().includes('ברוכים הבאים, שירה'))
    const dev = JSON.parse(localStorage.getItem('givemitz:device:demo')!)
    expect(dev.profiles.map((p: { name: string }) => p.name)).toEqual(['שירה'])
    expect((await demoSchools.classList('demo', code)).students.map((s) => s.alias)).toEqual(['עידו'])
    // personal card (recovery flow): the link opens the profile directly
    const ido = (await demoSchools.classList('demo', code)).students[0]
    const [card] = await demoSchools.issueCards('demo', [ido], 'demo')
    location.hash = card.link.slice(card.link.indexOf('#'))
    await mount(<ClaimPage slug="demo" />)
    await until(() => text().includes('ברוכים הבאים, עידו'))
  }, 30000)
})

describe('remote-learning template and parser', () => {
  it('library template: lessons, assignments, Tehillim, classes, daily lines and the school note', async () => {
    const { fromLibrary, LIBRARY } = await import('../src/features/generator/library')
    expect(LIBRARY.some((t) => t.id === 'lib-remote' && t.title === 'למידה מרחוק')).toBe(true)
    const bp = fromLibrary('lib-remote', '2026-12-14')!
    const titles = bp.tasks.map((t) => t.title)
    expect(titles).toContain('נכנסתי לשיעור בזום')
    expect(titles).toContain('הגשתי מטלה')
    expect(bp.tasks.some((t) => t.kind === 'tehillim')).toBe(true)
    expect(bp.groupWord).toBe('כיתה')
    expect(bp.groups).toHaveLength(6)
    expect(bp.orgKind).toBe('school')
    expect(bp.daily[0].challenge).toBe('להיכנס לשיעור בזמן, עם מצלמה פתוחה אם אפשר')
    expect(bp.notes.join(' ')).toContain('בית ספר')
    expect(bp.boxes).not.toBeNull()
    expect(bp.flyers.length).toBeGreaterThanOrEqual(2)
  })
  it('keywords: זום / מטלה / נוכחות → remote learning; "שיעור" in a remote request is a lesson, not Torah', async () => {
    const { analyze } = await import('../src/features/generator/analyze')
    const a = analyze('מבצע לכיתה: כניסה לשיעור בזום והגשת מטלה כל יום, המורה מסמנת נוכחות', '2026-12-14')
    expect(a.topics[0]).toBe('remote-learning')
    expect(a.topics).not.toContain('torah')
    expect(a.orgKind).toBe('school')
    expect(analyze('שיעור תורה לנוער בסניף', '2026-12-14').topics).toContain('torah')
    expect(analyze('למידה מרחוק ושיעור גמרא', '2026-12-14').topics).toEqual(expect.arrayContaining(['remote-learning', 'torah']))
  })
})

describe('live adapter (strict, fail closed)', () => {
  const ok = { day: '2026-12-11', run_id: '00000000-0000-4000-8000-000000000001', scope: { role: 'teacher', group_id: '00000000-0000-4000-8000-000000000002', can_mark: true, can_bonus: false, manage: false },
    settings: { bonus_student_daily: 10, bonus_teacher_daily: 100, undo_minutes: 15 }, classes: [{ id: '00000000-0000-4000-8000-000000000002', name: 'א1' }], group_id: null,
    tasks: [{ id: '00000000-0000-4000-8000-000000000003', title: 'זום', mode: 'teacher', points: 5, window_start: null, window_end: null, open: true }],
    students: [{ id: '00000000-0000-4000-8000-000000000004', alias: 'נועה', group_id: '00000000-0000-4000-8000-000000000002', claimed: true, card_issued: false, bonus_today: 0, marks: [] }], my_bonus_today: 0 }
  const deps = (owner: (k: string, c: string, a: string, b: any) => Promise<any>, transport = async (_b: any) => ({ status: 200, data: {} as any })) =>
    ({ owner, transport, saveProfile: vi.fn(), publicBase: () => 'https://x.example/', tab: sessionStorage })
  it('maps the roster; a malformed answer is uncertain; a locked module is "not connected"', async () => {
    const owner = vi.fn(async () => ok)
    const live = createLiveSchools(deps(owner))
    const r = await live.roster('c', null)
    expect(owner).toHaveBeenCalledWith('read', 'c', 'school-teacher', { op: 'roster', args: {} })
    expect(r.scope).toEqual({ role: 'teacher', groupId: '00000000-0000-4000-8000-000000000002', canMark: true, canBonus: false, manage: false })
    expect(r.tasks[0].title).toBe('זום')
    await expect(createLiveSchools(deps(async () => ({ day: 'x' }))).roster('c')).rejects.toBeInstanceOf(UncertainError)
    await expect(createLiveSchools(deps(async () => { throw new RejectedError('MODULE_LOCKED') })).state('c')).rejects.toBeInstanceOf(UnavailableError)
  })
  it('a corrected name: the exact request, the saved name back, and never a silent success', async () => {
    const id = '00000000-0000-4000-8000-000000000009'
    const owner = vi.fn(async () => ({ profile_id: id, alias: 'דנה לוי' }))
    expect(await createLiveSchools(deps(owner)).rename('c', id, 'דנה  לוי')).toBe('דנה לוי')
    expect(owner).toHaveBeenCalledWith('write', 'c', 'school-admin', { op: 'rename', args: { profile_id: id, name: 'דנה  לוי' } })
    await expect(createLiveSchools(deps(async () => ({ ok: true }))).rename('c', id, 'א')).rejects.toBeInstanceOf(UncertainError)
  })
  it('mark results must answer every item; import keeps its request id until answered; class code only as a hash', async () => {
    const owner = vi.fn(async (_k: string, _c: string, _a: string, b: any) => (b.op === 'mark' ? { day: 'd', results: [] } : b.op === 'import' ? null : b.op === 'class-code' ? { ok: true, active: true } : {}))
    const live = createLiveSchools(deps(owner))
    await expect(live.mark('c', [{ taskId: 't', studentId: 's' }])).rejects.toBeInstanceOf(UncertainError)
    await expect(live.importRoster('c', [{ className: 'א', name: 'ב' }])).rejects.toBeInstanceOf(UncertainError)
    const first = (owner.mock.calls.find((x) => x[3].op === 'import')![3] as any).args.request_id
    await expect(live.importRoster('c', [{ className: 'א', name: 'ב' }])).rejects.toBeInstanceOf(UncertainError)
    expect((owner.mock.calls.filter((x) => x[3].op === 'import')[1][3] as any).args.request_id).toBe(first)
    const code = (await live.setClassCode('c', 'g', true))!
    const sent = owner.mock.calls.find((x) => x[3].op === 'class-code')![3] as any
    expect(sent.args.code_hash).toBe(await classCodeHash(code))
    expect(JSON.stringify(sent)).not.toContain(code)
  })
  it('class-code claim stores the device credential like enrollment, and needs a human check', async () => {
    const d = deps(async () => ({}), async () => ({ status: 201, data: { profile_id: '00000000-0000-4000-8000-000000000004', run_id: '00000000-0000-4000-8000-000000000001', alias: 'נועה', group_id: null, device_token: 'a'.repeat(64), recovery_key: 'k.k' } }))
    const live = createLiveSchools(d)
    await expect(live.claim('c', 'ABCDEFGH', '00000000-0000-4000-8000-000000000004', {})).rejects.toMatchObject({ code: 'CHALLENGE_REQUIRED' })
    const r = await live.claim('c', 'ABCDEFGH', '00000000-0000-4000-8000-000000000004', { challenge: 'tok' })
    expect(r.alias).toBe('נועה')
    expect(d.saveProfile).toHaveBeenCalledWith('c', expect.objectContaining({ deviceToken: 'a'.repeat(64), runId: '00000000-0000-4000-8000-000000000001' }))
  })
})

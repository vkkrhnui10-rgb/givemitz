/**
 * ws-participant: the participant's personal area (mobile first). Everything shown comes from the server (live) or the
 * clearly labelled demo store: points and approvals are never computed from local guesses. Sections:
 *  התקדמות — level and progress to the next one, streak and private place (when the campaign shows them), achievements,
 *            prizes waiting to be collected, pending boxes (slot for another workstream; empty = nothing shown).
 *  משימות — available now, locked (and why), upcoming, completed.
 *  היסטוריה — every report of this profile with its approval status and reason.
 *  עוד — share, group page, recovery code, notifications (in-app only), install the app.
 */
import { count } from '../../lib/count'
import { useEffect, useMemo, useState } from 'react'
import { Award, Bell, BellOff, Check, Copy, Download, Flame, History, KeyRound, ListChecks, Lock, Share2, Sparkles, Trophy, Users, WifiOff } from 'lucide-react'
import type { Campaign, Report, ReportStatus, Task } from '../../domain/app'
import { normalizeLevels } from '../../domain/app'
import { Badge, Banner, Btn, Empty, Modal, SubTabs, Toggle, Ago, num, useOnline, useToast } from '../../components/ui/kit'
import { participantKitFor, lockText, progressOf, type MissionProgress, type Standing } from '../../api/participantKit'
import { taskDone } from '../../domain/modules'
import { reasonText } from '../../lib/errors'
import { link } from '../../lib/router'
import { useOnClock } from '../../lib/useOnClock'
import { ParticipantSlot } from './slots'
import { markAllRead, notesOf, notesOptIn, setNotesOptIn } from './notes'
import { installHint, useInstall } from './pwa'
import type { useParticipant } from './useParticipant'
import './participant.css'

type Me = ReturnType<typeof useParticipant>
const STATUS: Record<ReportStatus, { label: string; tone: 'neutral' | 'sun' | 'sky' | 'spark' | 'coral' }> = {
  queued: { label: 'מחכה לרשת', tone: 'sun' }, sending: { label: 'שולח…', tone: 'neutral' }, pending: { label: 'ממתין לאישור', tone: 'sky' },
  approved: { label: 'אושר', tone: 'spark' }, rejected: { label: 'לא אושר', tone: 'coral' }, failed: { label: 'לא התקבל', tone: 'coral' },
}

/** Server standing for the active profile (demo: the demo store). null = not available on this server/campaign. */
export function useStanding(c: Campaign, profileId: string | undefined, tick: unknown) {
  const [s, setS] = useState<Standing | null>(null)
  const demo = c.demo, id = c.id
  useEffect(() => {
    let live = true
    const kit = participantKitFor({ demo })
    if (!kit || !profileId) { setS(null); return }
    kit.standing(id, profileId).then((x) => live && setS(x), () => live && setS(null))
    return () => { live = false }
  }, [id, demo, profileId, tick])
  return s
}

/** Tasks for the personal area, grouped by what the participant can do now. */
export function groupTasks(tasks: Task[], rules: Record<string, MissionProgress>, now: number, answered: (t: Task) => boolean, did: (t: Task) => boolean = () => false) {
  const out = { now: [] as Task[], locked: [] as Task[], soon: [] as Task[], done: [] as Task[] }
  for (const t of tasks) {
    if (!t.active || t.marker === 'teacher') continue // the teacher marks it: nothing for the participant to do
    const start = t.scheduledFrom ? Date.parse(t.scheduledFrom) : NaN
    const end = t.availableUntil ? Date.parse(t.availableUntil) : NaN
    const p = rules[t.id]
    if (Number.isFinite(end) && now >= end) continue
    if (Number.isFinite(start) && now < start) out.soon.push(t)
    else if (answered(t) || (!t.quiz && did(t)) || p?.complete || (p && p.kind === 'solo' && p.steps > 1 && p.done + p.pending >= p.steps)) out.done.push(t)
    else if (p && !p.unlocked) out.locked.push(t)
    else out.now.push(t)
  }
  out.soon.sort((a, b) => Date.parse(a.scheduledFrom!) - Date.parse(b.scheduledFrom!))
  return out
}

export function MyArea({ open, at, onClose, c, me, rules, answered, onReport, onSwitch, onNew, onShare, live }: {
  open: boolean; /** open it at the boxes, which load a moment later */ at?: 'boxes' | null; onClose: () => void; c: Campaign; me: Me; rules: Record<string, MissionProgress>; answered: (t: Task) => boolean
  onReport: (taskId: string) => void; onSwitch: () => void; onNew: () => void; onShare: () => void; live: boolean
}) {
  const [tab, setTab] = useState<'progress' | 'tasks' | 'history' | 'more'>('progress')
  const active = me.active
  // asked only while the area is open: two server calls that nobody sees otherwise
  const standing = useStanding(c, open ? active?.id : undefined, me.mine.length)
  useEffect(() => {
    if (!open || at !== 'boxes') return
    setTab('progress')
    let n = 0
    const t = window.setInterval(() => {
      const el = document.querySelector<HTMLElement>('.pa .bx-shelf button')
      if (el) { el.scrollIntoView({ block: 'center' }); el.focus({ preventScroll: true }) }
      if (el || ++n > 40) window.clearInterval(t)
    }, 120)
    return () => window.clearInterval(t)
  }, [open, at])
  if (!active) return null
  return (
    <Modal open={open} onClose={onClose} title="האזור שלי" sub={<>{active.name}{c.groups.find((g) => g.id === active.groupId) ? ` · ${c.groups.find((g) => g.id === active.groupId)!.name}` : ''}{c.demo && <> · הדגמה</>}</>} width={560}>
      <div className="pa">
        <SubTabs label="האזור שלי" value={tab} onChange={setTab} items={[{ id: 'progress', label: 'התקדמות' }, { id: 'tasks', label: 'משימות' }, { id: 'history', label: 'היסטוריה' }, { id: 'more', label: 'עוד' }]} />
        {tab === 'progress' && <Progress c={c} me={me} standing={standing} onMission={(id) => { onClose(); onReport(id) }} />}
        {tab === 'tasks' && <Tasks c={c} mine={me.mine} rules={rules} answered={answered} live={live} onReport={(id) => { onClose(); onReport(id) }} />}
        {tab === 'history' && <HistoryTab c={c} mine={me.mine} retry={me.retry} />}
        {tab === 'more' && <More c={c} me={me} onSwitch={() => { onClose(); onSwitch() }} onNew={() => { onClose(); onNew() }} onShare={onShare} />}
      </div>
    </Modal>
  )
}

function Progress({ c, me, standing, onMission }: { c: Campaign; me: Me; standing: Standing | null; onMission?: (taskId: string) => void }) {
  // Points: the server's own number when it reports one (live: participant-achievements); else the approved reports read.
  const pts = standing?.points ?? me.approved
  const levels = normalizeLevels(c.levels)
  const li = levels.reduce((k, l, i) => (pts >= l.at ? i : k), 0)
  const lvl = levels[li], next = levels[li + 1]
  const pct = next ? Math.round(((pts - lvl.at) / (next.at - lvl.at)) * 100) : 100
  const approved = me.mine.filter((r) => r.status === 'approved')
  const badges = [
    { t: 'צעד ראשון', ok: approved.length >= 1, hint: 'דיווח ראשון שאושר' },
    { t: 'חמישה מעשים', ok: approved.length >= 5, hint: '5 דיווחים שאושרו' },
    { t: 'רב גוני', ok: new Set(approved.map((r) => r.taskId)).size >= 3, hint: '3 משימות שונות' },
    { t: 'מתמיד', ok: (standing?.streak ?? 0) >= 3 || new Set(approved.map((r) => new Date(r.createdAt).toDateString())).size >= 3, hint: '3 ימים של עשייה' },
  ]
  return (
    <div className="ui-stack">
      <section className="pa__lvl" aria-label="הדרגה שלי">
        <span className="pa__lvlico" aria-hidden="true">{lvl.icon}</span>
        <div className="pa__lvlt">
          <b>{lvl.name}</b>
          <span><span className="num">{num(pts)}</span> נקודות{me.waiting > 0 && <> · <span className="num">{num(me.waiting)}</span> ממתינות לאישור</>}</span>
        </div>
      </section>
      <div className="pa__next">
        <span>{next ? <>עוד <b>{count(Math.max(0, next.at - pts), 'נקודה אחת', 'נקודות')}</b> לדרגה {next.name} {next.icon}</> : 'הגעת לדרגה הגבוהה ביותר!'}</span>
      </div>
      <div className="me__bar pa__bar" role="progressbar" aria-label="התקדמות לדרגה הבאה" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}><i style={{ transform: `scaleX(${Math.max(0.02, pct / 100)})` }} /></div>
      {(standing?.streak != null || standing?.place) && (
        <div className="pa__facts">
          {standing?.streak != null && <div><Flame aria-hidden="true" /><b className="num">{standing.streak}</b><span>{standing.streak === 1 ? 'יום ברצף' : 'ימים ברצף'}</span></div>}
          {standing?.place && <div><Trophy aria-hidden="true" /><b className="num">{standing.place.rank}</b><span>המקום שלך מתוך <span className="num">{num(standing.place.of)}</span>{standing.place.tied > 1 ? ' (בתיקו)' : ''}</span></div>}
        </div>
      )}
      {standing?.place && <p className="ui-fine">את המקום שלך רואים רק את/ה.</p>}
      <section aria-label="הישגים"><h3 className="ui-h3 pa__h"><Award size={17} aria-hidden="true" /> הישגים</h3>
        <ul className="pa__badges">{badges.map((b) => <li key={b.t} className={b.ok ? 'on' : ''}><Award size={18} aria-hidden="true" /><span><b>{b.t}</b><small>{b.ok ? 'הושג!' : b.hint}</small></span>{b.ok && <Check size={16} aria-label="הושג" />}</li>)}</ul>
      </section>
      <ParticipantSlot name="pending-boxes" campaign={c} profileId={me.active!.id} points={me.approved} onMission={onMission} />
      <ParticipantSlot name="pending-prizes" campaign={c} profileId={me.active!.id} points={me.approved} />
    </div>
  )
}

function Tasks({ c, mine, rules, answered, live, onReport }: { c: Campaign; mine: Report[]; rules: Record<string, MissionProgress>; answered: (t: Task) => boolean; live: boolean; onReport: (id: string) => void }) {
  // a task that opens or closes while the area is open moves to its place by itself
  const open = useOnClock(() => { const now = Date.now(); return c.tasks.map((t) => (t.availableUntil && now >= Date.parse(t.availableUntil) ? 2 : t.scheduledFrom && now < Date.parse(t.scheduledFrom) ? 0 : 1)).join('') })
  const g = useMemo(() => groupTasks(c.tasks, rules, Date.now(), answered, (t) => !!taskDone(t, mine)), [c.tasks, rules, answered, open, mine]) // eslint-disable-line react-hooks/exhaustive-deps
  const title = (id: string) => c.tasks.find((t) => t.id === id)?.title ?? ''
  const row = (t: Task, act: boolean) => {
    const p = rules[t.id], pr = p && progressOf(p), why = lockText(p, title)
    return (
      <li key={t.id}>
        <span><b>{t.title}</b><small>{!act && !t.quiz && taskDone(t, mine) === 'today' ? 'נעשה להיום. מחר אפשר שוב' : why ?? (t.scheduledFrom && Date.parse(t.scheduledFrom) > Date.now() ? `נפתחת ${new Date(t.scheduledFrom).toLocaleString('he-IL', { weekday: 'short', hour: '2-digit', minute: '2-digit' })}` : `+${t.points} נקודות`)}</small>
          {pr && <span className="pa__mini" role="progressbar" aria-label={`${pr.label}: ${pr.value} מתוך ${pr.max}`} aria-valuenow={pr.value} aria-valuemin={0} aria-valuemax={pr.max}><i style={{ transform: `scaleX(${Math.max(0.03, pr.value / pr.max)})` }} /></span>}
        </span>
        {act ? <Btn size="sm" disabled={!live} onClick={() => onReport(t.id)}>{t.quiz ? 'לענות' : 'עשיתי!'}</Btn> : pr ? <span className="num pa__frac">{pr.value}/{pr.max}</span> : null}
      </li>
    )
  }
  return (
    <div className="ui-stack">
      {g.now.length ? <section><h3 className="ui-h3 pa__h"><ListChecks size={17} aria-hidden="true" /> אפשר עכשיו</h3><ul className="pa__list">{g.now.map((t) => row(t, true))}</ul></section>
        : <Empty icon={<Sparkles />} title="אין משימה פתוחה כרגע">משימות חדשות יופיעו כאן כשייפתחו.</Empty>}
      {g.locked.length > 0 && <section><h3 className="ui-h3 pa__h"><Lock size={17} aria-hidden="true" /> נפתחות בהמשך</h3><ul className="pa__list is-locked">{g.locked.map((t) => row(t, false))}</ul></section>}
      {g.soon.length > 0 && <section><h3 className="ui-h3 pa__h">בקרוב</h3><ul className="pa__list">{g.soon.map((t) => row(t, false))}</ul></section>}
      {g.done.length > 0 && <section><h3 className="ui-h3 pa__h"><Check size={17} aria-hidden="true" /> הושלמו</h3><ul className="pa__list is-done">{g.done.map((t) => row(t, false))}</ul></section>}
    </div>
  )
}

function HistoryTab({ c, mine, retry }: { c: Campaign; mine: Report[]; retry: () => void }) {
  const stuck = mine.filter((r) => r.status === 'queued').length
  if (!mine.length) return <Empty icon={<History />} title="עוד אין פעולות">הדיווח הראשון שלכם יופיע כאן.</Empty>
  return (
    <div className="ui-stack">
      {stuck > 0 && <Banner tone="warn" action={<Btn size="sm" variant="dark" onClick={retry}>שליחה עכשיו</Btn>}>{count(stuck, 'דיווח אחד מחכה לרשת. הוא יישלח', 'דיווחים מחכים לרשת. הם יישלחו')} לבד כשהחיבור יחזור, בלי כפילות.</Banner>}
      <ul className="pa__list">
        {mine.map((r) => (
          <li key={r.id}>
            <span><b>{c.tasks.find((t) => t.id === r.taskId)?.title ?? r.taskTitle ?? 'משימה'}</b><small><Ago ts={r.createdAt} />{r.reason ? ` · ${reasonText(r.reason)}` : ''}</small></span>
            <span className="pa__hs"><span className="num" style={{ opacity: r.status === 'approved' ? 1 : 0.5 }}>+{r.points}</span><Badge tone={STATUS[r.status].tone}>{STATUS[r.status].label}</Badge></span>
          </li>
        ))}
      </ul>
      <p className="ui-fine">רק דיווחים שאושרו נספרים בנקודות ובדירוג.</p>
    </div>
  )
}

function More({ c, me, onSwitch, onNew, onShare }: { c: Campaign; me: Me; onSwitch: () => void; onNew: () => void; onShare: () => void }) {
  const toast = useToast()
  const online = useOnline()
  const { state, install } = useInstall()
  const [showCode, setShowCode] = useState(false)
  const [optIn, setOptIn] = useState(() => notesOptIn(c.id))
  const active = me.active!
  const notes = useMemo(() => notesOf(c.id, active.id), [c.id, active.id])
  useEffect(() => () => markAllRead(c.id, active.id), [c.id, active.id])
  const g = c.groups.find((x) => x.id === active.groupId)
  return (
    <div className="ui-stack">
      {!online && <Banner tone="warn"><WifiOff size={16} aria-hidden="true" /> אין חיבור כרגע. אפשר להמשיך לדווח: הדיווחים נשמרים במכשיר ונשלחים לבד כשהרשת חוזרת.</Banner>}
      <div className="pa__acts">
        <Btn variant="ghost" onClick={onShare}><Share2 size={16} /> שיתוף הקמפיין</Btn>
        {g && <Btn variant="ghost" href={link.group(c.slug, g.id)}><Users size={16} /> הדף של {g.name}</Btn>}
        <Btn variant="ghost" onClick={onSwitch}>החלפת משתתף</Btn>
        <Btn variant="ghost" onClick={onNew}>+ אח/ות באותו מכשיר</Btn>
      </div>
      <section aria-label="קוד שחזור"><h3 className="ui-h3 pa__h"><KeyRound size={17} aria-hidden="true" /> קוד שחזור</h3>
        <p className="ui-fine">בעזרתו ממשיכים מכל מכשיר. הוא סודי: לא שולחים אותו לאחרים.</p>
        {showCode
          ? <div className="pa__code"><span className="num" dir="ltr">{active.restoreCode}</span><Btn size="sm" variant="ghost" onClick={() => { void navigator.clipboard?.writeText(active.restoreCode).then(() => toast('קוד השחזור הועתק'), () => {}) }}><Copy size={15} /> העתקה</Btn></div>
          : <Btn size="sm" variant="ghost" onClick={() => setShowCode(true)}>הצגת הקוד</Btn>}
      </section>
      <section aria-label="התראות"><h3 className="ui-h3 pa__h">{optIn ? <Bell size={17} aria-hidden="true" /> : <BellOff size={17} aria-hidden="true" />} התראות</h3>
        <div className="pa__row"><span>חלונית קצרה כשהקבוצה שלך או כל הקמפיין משלימים משימה משותפת. רק בתוך האתר, בלי הודעות לטלפון.</span>
          <Toggle checked={optIn} label="התראות בתוך האתר" onChange={(v) => { setOptIn(v); setNotesOptIn(c.id, v) }} /></div>
        {notes.length > 0 && <ul className="pa__list">{notes.slice(0, 8).map((n) => <li key={n.key} className={n.read ? '' : 'is-new'}><span><b>{n.text}</b><small><Ago ts={n.at} /></small></span></li>)}</ul>}
      </section>
      {state !== 'installed' && state !== 'none' && (
        <section aria-label="התקנה"><h3 className="ui-h3 pa__h"><Download size={17} aria-hidden="true" /> אפליקציה במסך הבית</h3>
          {state === 'prompt' ? <Btn variant="ghost" onClick={() => { void install() }}>הוספה למסך הבית</Btn>
            : <p className="ui-fine">{installHint()}</p>}
        </section>
      )}
    </div>
  )
}

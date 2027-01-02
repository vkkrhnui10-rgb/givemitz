import { useSeenCover } from '../../lib/blocked'
import { count } from '../../lib/count'
import { SerifTitleFont } from '../../lib/serifTitle'
import { KeepCode } from '../../features/participant/KeepCode'
import { displayRules } from '../../domain/rafflePlan'
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { business } from '../../config/business'
import { Award, Ban, CalendarClock, Check, Lightbulb, ChevronLeft, Clock3, Crown, Flag, Flame, Gift, HeartHandshake, History, Link2Off, Medal, Megaphone, RefreshCw, ScrollText, Share2, Sparkles, Star, Swords, Timer, Trophy, UserRound, Users, WifiOff, Zap, Gem } from 'lucide-react'
import { api, capsFor, RejectedError, UncertainError, type PublicView } from '../../api'
import { errorText, reasonText } from '../../lib/errors'
import { Turnstile } from '../../components/app/Turnstile'
import { usePublicView } from '../../features/live/usePublicView'
import { SkipLink } from '../../components/ui/a11y'
import { emptyClasses, normalizeLevels } from '../../domain/app'
import type { Campaign, FeatureId, Profile, Report, ReportStatus, Snapshot, Task } from '../../domain/app'
import { KindIcon, TASK_META, tplClass } from '../../components/app/common'
import { Leaderboard } from '../../components/campaign/widgets'
import { Prizes } from '../../components/campaign/Prizes' // P6: own file, so the dashboard's add-on previews do not pull this page
import { DoubleHourBanner } from '../../components/campaign/DoubleHour'
import { DailyChallengeCard, FlashTag, ProofBadge, QuizSheet, QuizTag } from '../../components/campaign/modules'
import { ShopEntry, shopOffered } from '../../features/shop/ParticipantShop' // ws-shop
import { ProofSheet, proofFlow } from '../../components/campaign/ProofSheet'
import { proofFor } from '../../api/live/proof'
import { noQuestion, flashState, modulesOf, privacyOf, inHours, taskDone, todaysChallenge, worthNow } from '../../domain/modules'
import { modulesFor } from '../../api/modules'
import { Badge, Banner, Btn, Confetti, DemoBadge, Empty, Modal, NetPill, Skel, StateScreen, Ago, num, useOnline, useToast } from '../../components/ui/kit'
import { LogoMark, WordMark } from '../../components/ui/Logo'
import { Certificate } from '../../components/app/Certificate'
import { MANY, useParticipant } from '../../features/participant/useParticipant'
import { ManySheet } from '../../features/participant/ManySheet'
import { safeLocal } from '../../lib/safeStorage'
import { QuizTeaserCard } from '../../features/quiz/Teaser' // GiveMitz Live
import { Stage } from '../../features/quiz/ui'
import { quizForCode } from '../../api/quiz'
// ---- ws-participant ----
import { useMissionRules } from '../../features/participant/useMissionRules'
import { RuleTag, ruleBlocks } from '../../features/participant/RuleTag'
import { MyArea } from '../../features/participant/MyArea'
import { onNote } from '../../features/participant/notes'
import { lockText } from '../../api/participantKit'
import { applySeo, buildSeo, listedByServer } from '../../lib/seo'
import { link } from '../../lib/router'
import { readLocalGoal, validGoal, writeLocalGoal } from '../../lib/goal'
import { RafflePublicCard } from '../../features/raffle/RafflePublic'
import { InstallBtn, useCampaignManifest } from '../../components/app/Install'
import { WheelPublicCard } from '../../features/wheel/Wheel'
import { TehillimPublicCard } from '../../features/tehillim/TehillimPublic'
import { NameAvatar, AvatarsOn } from '../../features/quiz/avatars'
import { CountNum, useCountUp, useFeedStream, useLeadChange, withMine } from '../../features/live/liveFeel'
import { framed, useFramedDraft } from '../../lib/framedDraft'
import { useSavedLook } from '../../lib/savedLook'
import { PopCard } from '../../components/campaign/PopCard'
import goodDayLogo from '../../assets/img/good-day-logo.png'
import { hasScene, Scene } from './Scene'
import { useInView } from '../../components/ui/useInView'
import './campaign-page.css'
import { CatchSlot } from '../../features/boxes'
import { BoxesTeaser, useParticipantBoxes } from '../../features/glue/participantBoxes' // ws-glue: one boxes UI (personal-area slot + teaser)
import { demoHiddenTaskIds } from '../../api/demoHiddenTasks' // ws-fixes: demo bonus tasks stay hidden
import { CityBadge } from '../../features/city/CityBadge' // ws-city: "part of the city campaign" (public CDN badge)
import { cityForCampaign, type CityBadge as CityBadgeData } from '../../api/city'
import '../../features/city/badge.css' // ws-city
import { dayNumber, localDay } from '../../lib/localDay'
import { useKeepPlace } from '../../lib/useKeepPlace'
import { useOnClock } from '../../lib/useOnClock'
import { useFocusAboveBar } from '../../lib/focusAboveBar'

/** How often the page re-reads the public snapshot. Live data comes from a CDN file the server republishes periodically. */
const SWITCH_BLOCKED = 'יש דיווח של הפרופיל הנוכחי שעוד לא ברור אם נקלט. נסו שוב כשיש חיבור, ואז אפשר להחליף פרופיל.'
const REFRESH_MS = api.mode === 'live' ? 90_000 : 30_000

const STATUS: Record<ReportStatus, { label: string; tone: 'neutral' | 'sun' | 'sky' | 'spark' | 'coral' }> = {
  queued: { label: 'עוד לא נשלח', tone: 'sun' },
  sending: { label: 'שולח…', tone: 'neutral' },
  pending: { label: 'ממתין לאישור', tone: 'sky' },
  approved: { label: 'אושר', tone: 'spark' },
  rejected: { label: 'לא אושר', tone: 'coral' },
  failed: { label: 'לא התקבל', tone: 'coral' },
}

/** The dashboard's design preview sends the unsaved draft (same origin, from the parent frame only): the page shows it at once. */
type Draft = Partial<Pick<Campaign, 'name' | 'description' | 'template' | 'coverUrl' | 'logoUrl' | 'announcement' | 'rules' | 'prizes' | 'goal' | 'entitlement'>> & { groupNames?: string[]; /** the missions, as a page for schools or branches shows them */ taskNames?: [Task['kind'], string, number][]; /** the number reached so far, and a page without the city badge (audience pages) */ goalValue?: number; plain?: boolean; /** beside opening words: nothing pops over the screen */ calm?: boolean }
const withDraft = (c: Campaign, d: Draft | null): Campaign => {
  if (!d) return c
  const { groupNames: gn, taskNames: tn, goalValue: _v, plain: _p, calm: _c, ...look } = d
  return { ...c, ...look, ...(tn ? { tasks: c.tasks.slice(0, tn.length).map((t, i) => ({ ...t, kind: tn[i][0], title: tn[i][1], points: tn[i][2] })) } : {}), ...(gn?.length ? { groups: c.groups.map((g, i) => (gn[i] ? { ...g, name: gn[i] } : g)) } : {}) }
}
export function CampaignPage({ slug }: { slug: string }) {
  const { view, retry, refresh } = usePublicView(slug)
  const camp = view.status === 'ready' ? view.campaign : null
  const fromFrame = useFramedDraft<Draft>(), saved = useSavedLook<Draft>(camp?.id ?? null)
  const draft = fromFrame ?? saved
  const dressed = useMemo(() => (camp ? peekTasks(withDraft(camp, draft), peekId()) : null), [camp, draft])
  const cover = useSeenCover(dressed?.coverUrl) // behind an internet filter the photo may be an empty pixel
  const shown = useMemo(() => (dressed && dressed.coverUrl !== cover ? { ...dressed, coverUrl: cover ?? '' } : dressed), [dressed, cover])
  const settle = useSettle(camp && camp.state !== 'cancelled' ? camp.id : null, camp?.demo)
  useFocusAboveBar('.cp__dock')
  useEffect(() => {
    if (!camp || camp.state === 'cancelled') return
    return applySeo(buildSeo({ name: camp.name, description: camp.description, slug: camp.slug, state: camp.state, searchable: camp.searchable ?? listedByServer(camp.slug) }))
  }, [camp?.name, camp?.description, camp?.slug, camp?.state, camp?.searchable]) // eslint-disable-line react-hooks/exhaustive-deps
  // opened with no connection: the page opens by itself when the connection is back
  const down = view.status === 'unavailable'
  useEffect(() => { if (!down) return; window.addEventListener('online', retry); return () => window.removeEventListener('online', retry) }, [down, retry])
  if (view.status === 'unavailable') {
    if (view.code === 'NOT_AVAILABLE') return <StateScreen icon={<Link2Off />} title="אין כאן קמפיין פעיל כרגע" actions={<Btn variant="dark" href="#">לדף הבית</Btn>}>אולי הקמפיין עוד לא נפתח, או שהמארגנים סגרו אותו. אם הוא נפתח בדקות הקרובות, הדף יתעדכן לבד. קיבלתם את הקישור בהודעה? בדקו שהוא נפתח בשלמותו, או בקשו אותו שוב.</StateScreen>
    if (/EXPIRED/.test(view.code)) return <StateScreen icon={<Clock3 />} title="הדף מתעדכן" actions={<Btn onClick={retry}><RefreshCw /> לנסות שוב</Btn>}>אין כרגע נתונים עדכניים, ואנחנו לא מציגים תוצאות ישנות. נסו שוב בעוד כמה דקות. אם הקמפיין הסתיים מזמן, אפשר לבקש את התוצאות מהמארגנים.</StateScreen>
    return <StateScreen alert icon={<WifiOff />} color="coral" title="משהו השתבש בטעינה" actions={<Btn onClick={retry}><RefreshCw /> לנסות שוב</Btn>}>לא הצלחנו לטעון את עמוד הקמפיין. בדקו את החיבור ונסו שוב.</StateScreen>
  }
  if (view.status === 'ready' && view.campaign.state === 'cancelled') return <StateScreen icon={<Ban />} color="coral" title="הקמפיין בוטל" actions={<Btn variant="dark" href="#">מה זה GiveMitz?</Btn>}>המארגנים סגרו את הקמפיין "{view.campaign.name}". תודה לכל מי שלקח חלק.</StateScreen>
  return (
    <>
      {/* one quiet screen from the first moment until the page is whole: it is never swapped for another one on the way */}
      {(view.status === 'loading' || !settle.settled) && <PageWait />}
      {view.status === 'ready' && <Live c={shown!} view={draft?.goalValue !== undefined && view.snapshot ? { ...view, snapshot: { ...view.snapshot, goalValue: draft.goalValue } } : view} refresh={refresh} settling={!settle.settled} cityBadge={draft?.plain ? null : settle.badge} plain={draft?.plain} quiet={!!draft?.taskNames || !!draft?.calm} framed={draft?.plain && !draft.calm ? { tasks: draft.taskNames?.map((t) => t[1]) } : undefined} />}
    </>
  )
}

/**
 * P4 (CLS): how long the campaign page may stay hidden under its skeleton. The page is laid out at once (so its fonts
 * start loading) but shown only when those fonts have loaded and the city badge is known, so neither the font swap
 * nor the late badge moves the clock and the buttons. A slow font or badge never holds the page longer than this.
 */
export const SETTLE_CAP_MS = 700
function useSettle(id: string | null, demo: boolean | undefined) {
  // without a FontFaceSet (old browsers, jsdom) there is nothing to wait for: the page shows at once, as before
  const gate = typeof document !== 'undefined' && !!(document as Document & { fonts?: FontFaceSet }).fonts
  const [settled, setSettled] = useState(!gate)
  const [badge, setBadge] = useState<CityBadgeData | null | undefined>(undefined)
  useEffect(() => {
    if (!gate || !id) return
    let on = true
    const city = cityForCampaign({ demo })
    const b: Promise<void> = city ? city.badge(id).then((x) => { if (on) setBadge(x) }, () => { if (on) setBadge(null) }) : Promise.resolve().then(() => { if (on) setBadge(null) })
    const raf = (f: () => void) => (typeof requestAnimationFrame === 'function' ? requestAnimationFrame(() => f()) : setTimeout(f, 16))
    // after the page is laid out (forced here), the fonts it needs are loading and fonts.ready waits for them
    const f = new Promise<void>((r) => raf(() => { void document.body.offsetHeight; const fs = document.fonts; if (fs.status === 'loaded') r(); else fs.ready.then(() => r(), () => r()) }))
    const cap = new Promise<void>((r) => setTimeout(r, SETTLE_CAP_MS))
    void Promise.race([Promise.all([b, f]), cap]).then(() => { if (on) setSettled(true) })
    return () => { on = false }
  }, [gate, id, demo])
  return { settled, badge }
}

/** Entering a campaign: the logo on a plain page (and only when it takes a moment), not grey cards that blink and get replaced. */
function PageWait() {
  return (
    <div className="cp-wait" role="status" aria-busy="true" aria-label="טוען את הקמפיין">
      <span className="cp-wait__m" aria-hidden="true"><LogoMark /></span>
      <p className="sr-only">טוען את הקמפיין…</p>{/* C4: the status region above has words to say */}
    </div>
  )
}

const secondsTo = (iso: string) => Math.max(0, Math.floor((Date.parse(iso) - Date.now()) / 1000))

function GoalRing({ value, max, label, ms }: { value: number; max: number; label: string; ms: boolean }) {
  const R = 84, C = 2 * Math.PI * R
  const p = max > 0 ? Math.min(1, value / max) : 0
  const [shown, setShown] = useState(0)
  useEffect(() => { const t = setTimeout(() => setShown(p), 120); return () => clearTimeout(t) }, [p])
  return (
    <div className="ring" role="progressbar" aria-label={`התקדמות ליעד: ${Math.round(p * 100)}%`} aria-valuenow={Math.round(p * 100)} aria-valuemin={0} aria-valuemax={100}>
      <svg viewBox="0 0 200 200" aria-hidden="true">
        <circle className="ring__track" cx="100" cy="100" r={R} />
        <circle className="ring__bar" cx="100" cy="100" r={R} strokeDasharray={C} strokeDashoffset={C * (1 - shown)} />
        {ms && [0.25, 0.5, 0.75].map((m) => {
          const a = -Math.PI / 2 + m * 2 * Math.PI
          return <circle key={m} className={`ring__ms ${p >= m ? 'on' : ''}`} cx={100 + R * Math.cos(a)} cy={100 + R * Math.sin(a)} r="5" />
        })}
      </svg>
      <div className="ring__in">
        <b className="num"><CountNum value={value} /></b>
        <span>מתוך <span className="num">{num(max)}</span></span>
        <small>{label}</small>
      </div>
    </div>
  )
}

const FLOATERS = ['🏆', '⭐', '🔥', '🚩', '🎉', '💫']
/** Playful side layer of "סניף" (the other designs have a drawn scene): emoji that float and bounce at the edges, plus a soft confetti drift. Decorative only. */
function Floaters() {
  return (
    <div className="flt" aria-hidden="true">
      {FLOATERS.map((e, i) => <span key={i} className={`flt__e flt__e--${i}`}>{e}</span>)}
      {Array.from({ length: 14 }, (_, i) => <i key={i} className="flt__c" style={{ ['--i' as string]: i }} />)}
    </div>
  )
}

/** The official "Yom Ma'asim Tovim" logo as a round sticker in the hero. */
function GoodDayStamp() {
  return <img className="gd-stamp" src={goodDayLogo} width={164} height={164} alt="יום מעשים טובים: חושבים טוב, מדברים טוב, עושים טוב" />
}

/** True once per calendar day for this person in this campaign (kept on this device only). */
function firstToday(who: string): boolean {
  const k = `givemitz:day1:${who}`, d = localDay(new Date())
  try { if (localStorage.getItem(k) === d) return false; localStorage.setItem(k, d) } catch { /* private mode: celebrate */ }
  return true
}

function GoalStrip({ goal, value: target }: { goal: NonNullable<Campaign['goal']>; value: number }) {
  const value = useCountUp(target, 3000, 1.7, 900)
  const pct = Math.round((value / goal.target) * 100)
  const top = goal.bonus && goal.bonus > goal.target ? goal.bonus : goal.target
  const fill = Math.min(1, value / top)
  const mark = goal.bonus && goal.bonus > goal.target ? goal.target / goal.bonus : null
  return (
    <div className="gs" role="region" aria-label="התקדמות ליעד">
      <div className="container gs__in">
        <span className="gs__t"><small>יעד הקמפיין</small><b className="num">{num(goal.target)}</b></span>
        <span className="gs__now"><small>הושג עד כה</small><b className="num">{num(value)}</b><em><span className="gs__of">מתוך <span className="num">{num(goal.target)}</span> </span>{goal.label}</em></span>
        {goal.bonus && goal.bonus > goal.target ? <span className="gs__bonus"><small><Gem size={13} /> יעד בונוס</small><b className="num">{num(goal.bonus)}</b></span> : <span />}
      </div>
      <div className="gs__bar" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label={`${pct}% מהיעד`}>
        <i style={{ transform: `scaleX(${Math.max(0.005, fill)})` }} />
        {mark && <u style={{ insetInlineStart: `${mark * 100}%` }} title="היעד" />}
        <span className={`gs__pct ${pct >= 100 ? 'is-over' : ''}`} style={{ insetInlineStart: `clamp(34px, ${fill * 100}%, calc(100% - 34px))` }}><b className="num">{pct}</b><small>%</small></span>
      </div>
    </div>
  )
}

/**
 * Pops up REAL approved events, each with its real time. A newly released event pops
 * right away. On entry the latest one shows once; older events are not replayed (they are in "מה קורה עכשיו").
 */
type FeedEv = Snapshot['feed'][number]
type PopItem = { key: number; f: FeedEv; fresh: boolean; self?: boolean; leaving?: boolean }
/** An event that belongs to the person looking at the page (joined, reported): shown to them straight away. */
type OwnEv = { id: string; name: string; task: string; points: number; join?: boolean }
// Natural rhythm: one card at a time, never a fixed beat. A real new event shows within a couple of seconds.
const rnd = (a: number, b: number) => a + Math.random() * (b - a)

function LivePops({ latest, recent, own, example: _example, loop }: { latest: FeedEv | null; recent: FeedEv[]; own: OwnEv | null; example: boolean; loop?: { tasks?: string[] } }) {
  const [item, setItem] = useState<PopItem | null>(null)
  const [off, setOff] = useState(() => { if (loop) return false; try { return sessionStorage.getItem('givemitz:pops') === 'off' } catch { return false } })
  const seq = useRef(0)
  const busy = useRef(false)
  const queue = useRef<{ f: FeedEv; fresh: boolean; self?: boolean }[]>([])
  const timers = useRef<Set<number>>(new Set())
  const recentRef = useRef(recent); recentRef.current = recent
  const later = (fn: () => void, ms: number) => { const t = window.setTimeout(() => { timers.current.delete(t); fn() }, ms); timers.current.add(t); return t }

  const showNext = () => {
    if (busy.current) return
    const n = queue.current.shift()
    if (!n) return
    if (document.hidden) { queue.current.unshift(n); later(showNext, 4000); return }
    busy.current = true
    const key = ++seq.current
    setItem({ key, f: n.f, fresh: n.fresh, self: n.self })
    const hold = n.self ? rnd(6500, 8000) : rnd(4800, 7200)
    later(() => setItem((x) => (x && x.key === key ? { ...x, leaving: true } : x)), hold)
    later(() => { setItem((x) => (x && x.key === key ? null : x)); busy.current = false; later(showNext, rnd(1200, 3500)) }, hold + 380)
  }
  const push = (f: FeedEv, fresh: boolean, self = false, delay = 0) => {
    if (queue.current.some((q) => q.f.id === f.id)) return
    if (self) queue.current.unshift({ f, fresh, self }); else queue.current.push({ f, fresh })
    if (!busy.current) later(showNext, delay)
  }
  useEffect(() => { if (!off && latest) push(latest, true, false, rnd(900, 2200)) }, [latest, off]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (!off && own) push({ id: own.id, name: own.name, task: own.task, points: own.points, at: Date.now() }, true, true, 350) }, [own?.id, off]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (off) return
    const first = later(() => { const l = recentRef.current.slice(0, 12); if (l.length) push(loop?.tasks ? { ...l[0], task: loop.tasks[0] } : l[0], !!loop) }, loop ? 1500 : rnd(2500, 5000))
    void first
    // A screen on one of our pages has no new reports coming in: the example's reports pop one after another, under the page's own missions.
    let i = 0
    const again = loop ? window.setInterval(() => {
      const l = recentRef.current, f = l[++i % Math.max(1, l.length)]
      if (f) push({ ...f, id: `${f.id}~${i}`, task: loop.tasks?.[i % loop.tasks.length] ?? f.task }, true)
    }, 6000) : 0
    const all = timers.current
    return () => { window.clearInterval(again); all.forEach((x) => window.clearTimeout(x)); all.clear() }
  }, [off]) // eslint-disable-line react-hooks/exhaustive-deps

  if (off || !item) return null
  const { key, f, fresh, self, leaving } = item
  return (
    <div className={loop ? 'pops pops--framed' : 'pops'} role="group" aria-label="עדכונים מהקמפיין">{/* not announced: a screen reader would be stopped at every deed */}
      <PopCard key={key} name={self ? 'את/ה' : f.name} task={f.task} points={f.points} tag={loop ? 'לדוגמה' : self ? 'רק לך' : fresh ? 'חדש' : undefined} self={self} leaving={leaving} onHide={() => { try { sessionStorage.setItem('givemitz:pops', 'off') } catch { /* ignore */ } setOff(true) }} />
    </div>
  )
}

function Scoreboard({ rows, updated, newLead, slug }: { slug: string; rows: { id: string; name: string; color: string; points: number; members?: number }[]; updated?: number; newLead?: { id: string; k: number } | null }) {
  // big and small schools side by side: the same table, by the average of one participant (the winner is still by the total)
  const [avg, setAvg] = useState(false)
  const fair = rows.length >= 3 && rows.filter((r) => (r.members ?? 0) > 0).length >= 3 && new Set(rows.map((r) => r.members)).size > 1
  const sorted = [...rows].map((r) => (avg && fair ? { ...r, points: r.members ? Math.round((r.points / r.members) * 10) / 10 : 0 } : r)).sort((a, b) => b.points - a.points)
  const max = Math.max(1, sorted[0]?.points ?? 1)
  const [lead, second] = sorted
  const gap = lead && second ? lead.points - second.points : 0
  return (
    <section className="sb" aria-labelledby="sb-t">
      <div className="sb__head">
        <h2 id="sb-t"><Trophy /> לוח התוצאות</h2>
        {updated && <span className="sb__upd"><i className="ui-dot ui-dot--live" /> עודכן <Ago ts={updated} /></span>}
      </div>
      {fair && <div className="sb__by" role="group" aria-label="איך לסדר את הטבלה"><button type="button" aria-pressed={!avg} onClick={() => setAvg(false)}>סך הנקודות</button><button type="button" aria-pressed={avg} onClick={() => setAvg(true)}>ממוצע למשתתף</button></div>}
      <ol className="sb__list">
        {sorted.map((r, i) => (
          <li key={r.id} className={`${i === 0 && r.points > 0 ? 'is-lead' : ''}${newLead?.id === r.id && i === 0 ? ' is-newlead' : ''}`} style={{ ['--c' as string]: `var(--${r.color})`, ['--p' as string]: r.points ? Math.max(0.03, r.points / max) : 0, ['--i' as string]: i }}>
            <span className="sb__pos num">{sorted[0].points > 0 ? sorted.findIndex((x) => x.points === r.points) + 1 : <span aria-hidden="true">·</span>}</span>
            <span className="sb__name"><a className="sb__link" href={link.group(slug, r.id)}>{r.name}</a>{i === 0 && r.points > 0 && <><Crown className="sb__crown" role="img" aria-label="במקום הראשון" /><Flame className="sb__flame" aria-hidden="true" /></>}</span>
            <span className="sb__bar" aria-hidden="true"><i /></span>
            <b className="sb__pts num"><CountNum value={r.points} /><small> נק׳</small></b>
          </li>
        ))}
      </ol>
      {second && lead.points > 0 && !(avg && fair) && (
        <p className="sb__gap">{gap === 0 ? <><Swords size={18} /> תיקו בצמרת! הדיווח הבא מכריע.</> : <><Swords size={18} /> הפער בצמרת: <b className="num"><CountNum value={gap} /></b> נקודות. {second.name}, זה הזמן לעקוף!</>}</p>
      )}
    </section>
  )
}

function Leaders({ people, groupOf, podium, named }: { named: boolean; people: Snapshot['people']; groupOf: (id?: string) => { color: string; name: string } | undefined; podium: boolean }) {
  const usePod = podium && people.length >= 3
  return (
    <section className="sb sb--people" aria-labelledby="ld-t">
      <div className="sb__head"><h2 id="ld-t"><Star /> המובילים</h2></div>
      {people.length === 0 ? (named
        ? <Empty icon={<Users />} title="המקום הראשון עוד פנוי">הדיווח המאושר הראשון שם אותך כאן.</Empty>
        : <Empty icon={<Users />} title="בקמפיין הזה לא מציגים שמות">כך בחרו המארגנים. הנקודות של כולם נספרות, ואת הנקודות שלך רואים כאן בדף אחרי הכניסה.</Empty>) : (
        <>
          {usePod && <Podium people={people} groupOf={groupOf} />}
          <ol className="cp__people">
            {people.slice(usePod ? 3 : 0, usePod ? 7 : 6).map((p, i) => (
              <li key={p.name + i}><span className="cp__rank num">{(usePod ? 4 : 1) + i}</span><span className="ui-ellipsis">{p.name}</span>{groupOf(p.groupId) && <i style={{ background: `var(--${groupOf(p.groupId)!.color})` }} title={groupOf(p.groupId)!.name} />}<b className="num"><CountNum value={p.points} /></b></li>
            ))}
          </ol>
        </>
      )}
    </section>
  )
}

function Rules({ c, tasks }: { c: Campaign; tasks: Task[] }) {
  const win = c.competition === 'group' ? 'הקבוצה עם הכי הרבה נקודות מאושרות בסוף הקמפיין מנצחת.'
    : c.competition === 'personal' ? 'המשתתף/ת עם הכי הרבה נקודות מאושרות בסוף הקמפיין מנצח/ת.'
      : c.competition === 'both' ? 'יש שני מנצחים: הקבוצה המובילה, והמשתתף/ת המוביל/ה.' : 'אין כאן מנצחים. כולנו מתקדמים יחד ליעד אחד.'
  return (
    <section className="rl" aria-labelledby="rl-t">
      <h2 id="rl-t"><ScrollText /> חוקי המשחק</h2>
      <div className="rl__grid">
        <div className="rl__card" style={{ ['--c' as string]: 'var(--sun)' }}>
          <h3><Star /> איך צוברים נקודות?</h3>
          <ul>{tasks.slice(0, 6).map((t) => <li key={t.id}><span>{t.title}</span><b className="num">+{t.points}</b></li>)}</ul>
        </div>
        <div className="rl__card" style={{ ['--c' as string]: 'var(--coral)' }}>
          <h3><Trophy /> איך מנצחים?</h3>
          <p>{win}</p>
          <p className="rl__fine">נקודה נספרת רק אחרי שהדיווח מאושר. דיווח שמחכה לאישור מסומן כממתין.</p>
        </div>
        <div className="rl__card" style={{ ['--c' as string]: 'var(--sky)' }}>
          <h3><HeartHandshake /> הכי חשוב</h3>
          <p className="rl__rules">{c.rules ? displayRules(c.rules) : 'מדווחים רק על מה שעשיתם באמת. התחרות היא בשביל הכיף והאחדות. בהצלחה לכולם!'}</p>
        </div>
      </div>
    </section>
  )
}

/** The countdown. It ticks by itself: only these four numbers draw every second, not the page around them. */
function Clock({ endsAt, compete }: { endsAt: string; compete: boolean }) {
  const s = useOnClock(() => secondsTo(endsAt))
  const final = s < 86400
  if (s === 0) return ( // reached zero while the page is open: no more "every point counts"
    <div className="clk is-over" role="status">
      <span className="clk__lbl"><Timer size={18} /> הזמן נגמר</span>
      <span className="clk__msg">תודה לכל מי שהשתתף! אי אפשר לדווח יותר. התוצאות יופיעו כאן בקרוב.</span>
    </div>
  )
  return (
    <div className={`clk ${final ? 'is-final' : ''}`} role="timer" aria-label="זמן שנותר">
      <span className="clk__lbl"><Timer size={18} /> {compete ? 'הזמן שנותר לתחרות' : 'הזמן שנותר לקמפיין'}</span>
      <div className="clk__cells">
        {[[Math.floor(s / 86400), Math.floor(s / 86400) === 1 ? 'יום' : 'ימים'], [Math.floor((s % 86400) / 3600), 'שעות'], [Math.floor((s % 3600) / 60), 'דקות'], [s % 60, 'שניות']].map(([v, l]) => (
          <span key={l}><b className="num">{String(v).padStart(2, '0')}</b><small>{l}</small></span>
        ))}
      </div>
      <span className="clk__msg">{final ? 'הישורת האחרונה! כל נקודה קובעת' : compete ? 'התחרות בעיצומה. עוד הכול פתוח' : 'כל מעשה טוב מקרב אותנו ליעד'}</span>
    </div>
  )
}

function Podium({ people, groupOf }: { people: Snapshot['people']; groupOf: (id?: string) => { color: string } | undefined }) {
  const top = people.slice(0, 3)
  return (
    <div className="pod" role="list" aria-label="שלושת המובילים">{/* read 1, 2, 3; seen 2, 1, 3, as on a stage */}
      {top.map((p, i) => {
        return (
          <div key={p.name + i} role="listitem" className={`pod__col pod__col--${i}`} style={{ order: [2, 1, 3][i], ['--c' as string]: `var(--${groupOf(p.groupId)?.color ?? 'spark'})` }}>
            <span className="sr-only">מקום {i + 1}: </span>
            <span className="pod__av"><AvatarsOn.Provider value><NameAvatar name={p.name} size={i === 0 ? 56 : 44} /></AvatarsOn.Provider>{i === 0 ? <Crown /> : <Medal className={`pod__medal pod__medal--${i + 1}`} aria-hidden="true" />}</span>
            <b className="ui-ellipsis">{p.name}</b>
            <em className="num"><CountNum value={p.points} /></em>
            <span className="pod__step num" aria-hidden="true">{i + 1}</span>
          </div>
        )
      })}
    </div>
  )
}

const peekId = () => (/[?&]peek=([a-z-]+)/.exec(location.hash) ?? [])[1]
/** The example campaign's own leader: a preview shows the personal parts (goal, streak, badges) of somebody who has them. */
const PEEK_GUEST: Profile = { id: 'ex41', name: 'אביב ף׳', groupId: 'g2', color: 'sky', restoreCode: '' }
/** A preview of a task add-on: one task of the example campaign gets it, on this screen only. */
function peekTasks(c: Campaign, peek: string | undefined): Campaign {
  if (c.id !== 'demo' || (peek !== 'flash' && peek !== 'quiz')) return c
  const at = (min: number) => new Date(Date.now() + min * 60_000).toISOString()
  return { ...c, tasks: c.tasks.map((t) => (peek === 'flash' && t.id === 'd2' ? { ...t, scheduledFrom: at(-18), availableUntil: at(42) }
    : peek === 'quiz' && t.id === 'd5' ? { ...t, description: 'כמה נרות מדליקים בחנוכה, בלי השמש?', quiz: true, quizOptions: ['36', '44', '8', '28'] } : t)) }
}

function Live({ c, view, refresh, settling = false, cityBadge, plain, quiet, framed }: { /** shown inside a screen on one of our pages: the reports keep popping there, one after another */ framed?: { tasks?: string[] }; /** no pop-ups: the example's reports name other missions than the ones shown */ quiet?: boolean; c: Campaign; view: Extract<PublicView, { status: 'ready' }>; refresh: () => void; settling?: boolean; cityBadge?: CityBadgeData | null; plain?: boolean }) {
  const toast = useToast()
  const online = useOnline()
  useKeepPlace('.cp', '.cp__board, .cp__mewrap, .cp__grid, .cp__sec, .cp__card')
  // Live: the CDN snapshot republishes on its own schedule; a report never changes it instantly. Demo: re-read now.
  const snap = { data: view.snapshot, reload: () => { if (c.demo) refresh() } }
  const feats = { data: view.features }
  const peek = peekId()
  const me = useParticipant(c, peek && c.id === 'demo' ? PEEK_GUEST : undefined)
  const [sheet, setSheet] = useState<false | 'pick' | 'new' | 'restore'>(false)
  const [pendingTask, setPendingTask] = useState<string | null>(null)
  const [done, setDone] = useState<{ r: Report; task: Task } | null>(null)
  const [fire, setFire] = useState(0)
  const [surprise, setSurprise] = useState(false)
  const [ticket, setTicket] = useState<null | 'new' | 'had'>(null)
  const [ticketBusy, setTicketBusy] = useState(false)
  const [quick, setQuick] = useState(false)
  const heroGo = useInView<HTMLButtonElement>()
  const [burst, setBurst] = useState<{ id: string; t: string; k: number } | null>(null)
  const [quiz, setQuiz] = useState<Task | null>(null)
  const [proofTask, setProofTask] = useState<Task | null>(null)
  const [area, setArea] = useState(false)
  // ws-participant: advanced tasks (R59) state for the active profile, from the server; in-app notes as toasts
  const rules = useMissionRules(c, me.active?.id)
  // ws-glue: boxes of the active profile (one read): the teaser, and bonus tasks a box unlocked (hidden from the public list)
  const boxes = useParticipantBoxes(c, me.active?.id, me.approved)
  const taskById = (id: string) => c.tasks.find((t) => t.id === id) ?? boxes?.bonus.find((t) => t.id === id)
  const titleOf = (id: string) => c.tasks.find((t) => t.id === id)?.title ?? ''
  useEffect(() => onNote((n) => { if (n.toast) toast(n.text) }), [toast])
  // "איך זה נראה": the owner opens #/c/<slug>?peek=<feature> from the add-ons page and sees that part of the real page,
  // on, highlighted, only on their own screen (nothing is saved or switched on).
  useCampaignManifest(c.slug, c.name)
  const on = (id: FeatureId) => id === peek || !!feats.data?.find((f) => f.id === id && f.enabled)
  const over = useOnClock(() => c.state === 'active' && !!c.entitlement.expiresAt && secondsTo(c.entitlement.expiresAt) === 0, c.state === 'active') // the time ran out and the shared snapshot has not moved to the results yet
  const live = c.state === 'active' && !over
  const isExample = c.id === 'demo'


  // what I just did counts on my screen at once; the others get it in the next shared snapshot
  const mineKey = me.mine.map((r) => r.id + r.status).join()
  const [moment, setMoment] = useState(false) // a preview of something that happens (a group overtakes, a milestone): it happens
  const s = useMemo(() => (snap.data && !c.demo ? withMine(snap.data, me.mine, me.active, titleOf) : snap.data && moment ? withMoment(snap.data, peek, c) : snap.data), [snap.data, c.demo, mineKey, me.active, c.tasks, moment]) // eslint-disable-line react-hooks/exhaustive-deps
  const stream = useFeedStream(s?.feed, REFRESH_MS)
  // Mine that waits: when a new shared snapshot arrives and may have settled it, ask once, so "ממתין" turns into points by
  // itself. A person with nothing waiting never asks. (An automatic task settles by the next snapshot; a manual one only when
  // something was approved, and then at most once in five minutes.)
  const waits = useRef({ at: 0, approved: -1 })
  useEffect(() => {
    if (c.demo || !snap.data || !me.active) return
    const { generatedAt, approvedReports } = snap.data
    const grew = approvedReports !== waits.current.approved; waits.current.approved = approvedReports
    const open = me.mine.filter((r) => r.status === 'pending' && r.createdAt < generatedAt && Date.now() - r.createdAt < 6 * 3600_000)
    const auto = open.some((r) => c.tasks.find((t) => t.id === r.taskId)?.approval === 'auto')
    if (!open.length || !(auto || (grew && Date.now() - waits.current.at > 5 * 60_000))) return
    waits.current.at = Date.now()
    void me.refresh()
  }, [snap.data?.generatedAt]) // eslint-disable-line react-hooks/exhaustive-deps
  const newLead = useLeadChange(s?.groups)
  const pct = c.goal && s ? Math.min(100, Math.floor(((s.goalValue ?? s.approvedReports) / c.goal.target) * 100)) : 0
  const lastMs = useRef<number | null>(null)
  useEffect(() => {
    if (!c.goal || !s) return
    const reached = [25, 50, 75, 100].filter((m) => pct >= m).pop() ?? 0
    const k = `givemitz:ms:${c.id}`
    const seen = Number(safeLocal().getItem(k) || 0)
    if (lastMs.current !== null && reached > (peek ? lastMs.current : seen)) { setFire((f) => f + 1); toast(`אבן דרך! הגענו ל-${reached}% מהיעד`) }
    if (!peek) try { safeLocal().setItem(k, String(reached)) } catch { /* full storage */ }
    lastMs.current = reached
  }, [pct, c, s, toast])

  // moments computed from data already on the page
  useEffect(() => {
    if (!newLead || !on('group-alerts')) return
    const g = c.groups.find((x) => x.id === newLead.id)
    if (g) toast(`🔥 מקום ראשון: ${g.name}!`)
  }, [newLead]) // eslint-disable-line react-hooks/exhaustive-deps
  const endsAt = c.entitlement.expiresAt
  const lastHour = useOnClock(() => { const left = endsAt && live ? secondsTo(endsAt) : 0; return left > 0 && left <= 3600 }, !!endsAt && live)
  useEffect(() => {
    if (!lastHour) return
    const k = `givemitz:lasthour:${c.id}`
    try { if (localStorage.getItem(k)) return; localStorage.setItem(k, '1') } catch { /* ignore */ }
    toast('⏰ שעה אחרונה! כל דיווח עכשיו יכול להכריע')
  }, [lastHour, c.id, toast])

  // D6: photo proof, only where the deployment accepted it and the report hook can attach it (never in the demo).
  const proofApi = useMemo(() => proofFor(c), [c.id, c.demo]) // eslint-disable-line react-hooks/exhaustive-deps
  const withProof = proofFlow(proofApi, me) ? proofApi : null
  const settle = (task: Task, r: Report | null) => {
    if (!r) return
    // A refusal is final and shown as such (with the server's reason), never as "sent" or "not sure".
    if (r.status === 'failed') { toast(r.reason ?? 'הדיווח לא התקבל.', 'err'); return }
    if (r.status === 'rejected') { toast(r.reason === 'CAMPAIGN_NOT_ACTIVE' && live ? 'המשימה הזאת לא פתוחה לדיווח עכשיו. אפשר לנסות מאוחר יותר, או לשאול את המארגנים.' : errorText(new RejectedError(r.reason ?? 'REJECTED')), 'err'); snap.reload(); return }
    setBurst({ id: task.id, t: r.status === 'approved' ? `+${r.points}` : r.status === 'queued' ? 'נשמר' : 'נשלח', k: Date.now() })
    // The first report of the day gets the full celebration. After that one deed is one small step: the button itself
    // answers and a short line says what happened, so a person who reports ten times does not get ten windows.
    const first = firstToday(`${c.id}:${r.profileId}`)
    if (first || r.status === 'queued') setDone({ r, task })
    else toast(r.status === 'approved' ? `נספר! +${r.points} נקודות` : me.live && task.approval === 'auto' ? 'הדיווח נקלט. הנקודות יופיעו בעדכון הקרוב.' : 'הדיווח נשלח לאישור המארגנים')
    if (first && r.status === 'approved') setFire((f) => f + 1)
    if (r.status === 'approved' || r.status === 'pending') snap.reload()
    void rules.refresh()
  }
  // live: the daily surprise is a ticket for the raffle (one a day, given by the server); the demo shows only the small kind act
  // with no connection the report simply waits here; "not sure" is only for a connection that broke in the middle
  const unsure = me.live && online
  const openSurprise = async () => {
    if (c.demo || !api.profiles.surprise) { setSurprise(true); return }
    if (!me.active) { setSheet(me.profiles.length ? 'pick' : 'new'); return }
    setTicketBusy(true)
    try { const x = await api.profiles.surprise(c.id, me.active.id); setTicket(x.fresh ? 'new' : 'had'); setSurprise(true); if (x.fresh) setFire((f) => f + 1) }
    catch (e) { toast(errorText(e), 'err') } finally { setTicketBusy(false) }
  }
  // a fast double tap is one deed: the second press waits until the first one was answered
  const sendingNow = useRef(new Set<string>())
  const doReport = async (taskId: string) => {
    if (over) { setQuick(false); toast('הזמן של הקמפיין נגמר, ואי אפשר לדווח יותר.', 'err'); return }
    if (!live) return
    setQuick(false)
    if (!me.active) { setPendingTask(taskId); setSheet(me.profiles.length ? 'pick' : 'new'); return }
    const task = taskById(taskId) // ws-glue: includes this participant's box bonus tasks
    if (!task) { toast('המשימה הזאת לא פתוחה כרגע.', 'err'); return }
    if (!inHours(task)) { toast(`על המשימה הזאת מדווחים רק בין ${task.hours!.from} ל-${task.hours!.to}.`, 'info'); return }
    if (task.marker === 'teacher') { toast('את המשימה הזאת המורה מסמן/ת.', 'info'); return }
    // R54 quiz: answered through its own sheet (one answer, graded on the server), never a plain "done" report.
    // ws-participant: a locked or finished advanced task explains itself instead of sending (the server refuses it anyway)
    if (ruleBlocks(rules.byTask[task.id])) { toast(lockText(rules.byTask[task.id], titleOf) ?? 'המשימה הזאת לא פתוחה כרגע.', 'err'); return }
    if (task.quiz) { setQuiz(task); return }
    if (!c.demo && noQuestion(task)) { toast('השאלה עוד לא נכתבה. היא תופיע כאן כשהמארגנים יוסיפו אותה.', 'info'); return }
    if (flashState(task).kind === 'closed') { toast('משימת הבזק כבר נסגרה.', 'err'); return }
    if (withProof && (task.proof === 'required' || task.proof === 'optional')) { setProofTask(task); return }
    if (sendingNow.current.has(taskId)) return
    sendingNow.current.add(taskId)
    try { settle(task, await me.report(taskId, { task })) } finally { setTimeout(() => sendingNow.current.delete(taskId), 800) }
  }
  const [many, setMany] = useState<Task | null>(null)
  /** how many more of this task may be sent today from what this device knows; the server has the last word */
  const roomFor = (t: Task) => t.repeat === 'once' ? 1 : t.repeat === 'unlimited' ? MANY : Math.min(MANY, (t.dailyLimit ?? 1) - me.mine.filter((r) => r.taskId === t.id && r.status !== 'failed' && r.status !== 'rejected' && localDay(r.createdAt) === localDay(Date.now())).length)
  const severalOk = (t: Task) => live && t.marker !== 'teacher' && !t.quiz && (!t.proof || t.proof === 'none') && !rules.byTask[t.id] && flashState(t, now).kind === 'none' && roomFor(t) > 1 && (['tehillim', 'torah', 'volunteer'].includes(t.kind) || me.mine.some((r) => r.taskId === t.id))
  const sendMany = async (t: Task, n: number) => {
    setMany(null)
    if (over) { toast('הזמן של הקמפיין נגמר, ואי אפשר לדווח יותר.', 'err'); return }
    const x = await me.reportMany(t.id, n)
    if (!x) return
    settle(t, x.r)
    if (x.done > 0 && x.done < n) toast(`${x.done} מתוך ${n} נקלטו. הגעתם למכסה של היום.`, 'info')
  }
  // GiveMitz Live: a quiz link opened on a device with no profile lands here (#/c/<slug>?quiz=<code>): the campaign's own
  // join flow runs (every rule of the campaign applies), then the player goes back to the quiz by itself.
  const quizCode = (/[?&]quiz=([1-9][0-9]{5})\b/.exec(location.hash) ?? [])[1]
  useEffect(() => {
    if (!quizCode) return
    if (me.active) { location.hash = link.quiz(quizCode); return }
    setSheet(me.profiles.length ? 'pick' : 'new')
  }, [quizCode, me.active?.id]) // eslint-disable-line react-hooks/exhaustive-deps
  /** first who is taking part, then on what: nobody is asked for a report before they are in */
  const [thenTask, setThenTask] = useState(false)
  const startReport = () => { if (me.active) { setQuick(true); return } setThenTask(true); setSheet(me.profiles.length ? 'pick' : 'new') }
  const afterProfile = () => { setSheet(false); if (quizCode) { setTimeout(() => { location.hash = link.quiz(quizCode) }, 60); return } if (pendingTask) { const t = pendingTask; setPendingTask(null); setTimeout(() => doReport(t), 60) } else if (thenTask) { setThenTask(false); setTimeout(() => setQuick(true), 60) } }
  const [areaAt, setAreaAt] = useState<'boxes' | null>(null)
  const shareLink = async () => {
    const url = link.shareUrl(c.slug)
    try { if (navigator.share) { await navigator.share({ title: c.name, url }); return } } catch { return }
    try { await navigator.clipboard.writeText(url); toast('הקישור הועתק') } catch { toast('לא הצלחנו להעתיק', 'err') }
  }
  const shareResults = async () => {
    const url = link.shareUrl(c.slug), v = s ? s.goalValue ?? s.approvedReports : 0
    const label = c.goal?.label ?? 'מעשים טובים'
    const text = v > 0 ? `${c.name}: עשינו יחד ${v === 1 && label === 'מעשים טובים' ? 'מעשה טוב אחד' : `${num(v)} ${label}`}!` : c.name
    try { if (navigator.share) { await navigator.share({ title: c.name, text, url }); return } } catch { return }
    try { await navigator.clipboard.writeText(`${text}\n${url}`); toast('הטקסט והקישור הועתקו') } catch { toast('לא הצלחנו להעתיק', 'err') }
  }
  const toBoard = () => document.querySelector('.cp__board')?.scrollIntoView({ block: 'start' })
  const toTasks = () => document.getElementById('cp-tasks')?.scrollIntoView({ behavior: window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' })

  const groupRows = useMemo(() => {
    if (!s) return []
    const sorted = [...s.groups].sort((a, b) => b.points - a.points)
    return c.groups.filter((g) => !emptyClasses(c, s).has(g.id)).map((g) => ({ id: g.id, name: g.name, color: g.color, members: s.groups.find((x) => x.id === g.id)?.members, points: s.groups.find((x) => x.id === g.id)?.points ?? 0, rank: sorted.findIndex((x) => x.id === g.id), delta: 0 }))
  }, [s, c.groups])
  // the participant's own reports that are not decided yet: shown at once, only to them
  const mineOpen = me.active ? me.mine.filter((r) => r.profileId === me.active!.id && (r.status === 'queued' || r.status === 'sending' || r.status === 'pending') && Date.now() - r.createdAt < 6 * 3600_000).slice(0, 3) : []
  // joining pops up for the person alone, at once (a report answers on its own button and in one line)
  const firstActive = useRef(me.active?.id ?? null)
  const [own, setOwn] = useState<OwnEv | null>(null)
  useEffect(() => {
    const id = me.active?.id
    if (id && id !== firstActive.current) { firstActive.current = id; setOwn({ id: `join-${id}-${Date.now()}`, name: me.active!.name, task: 'ברוך/ה הבא/ה לקמפיין! עכשיו אפשר להתחיל', points: 0, join: true }) }
  }, [me.active?.id]) // eslint-disable-line react-hooks/exhaustive-deps
  // A task opens at scheduledFrom. A flash task (R54) is also shown up to 24h before it opens and 12h after it closed.
  const daily = todaysChallenge(c, { demoOn: on('daily-challenge') })
  // the page itself draws again when the day's challenge changes, not on every second of the countdown
  useOnClock(() => todaysChallenge(c, { demoOn: on('daily-challenge') })?.task.id ?? '')
  const demoHidden = c.demo ? demoHiddenTaskIds(c.id) : null // ws-fixes: a demo bonus task stays hidden like on the server (R56)
  // the same for tasks with a time: the page draws again only when one of them appears, opens, closes or leaves
  const stage = (t: Task, at: number) => {
    const f = flashState(t, at)
    if (f.kind === 'soon') return f.startsAt - at < 864e5 ? 'soon' : 'hidden'
    if (f.kind === 'closed') return at - Date.parse(t.availableUntil!) < 12 * 3600_000 ? 'closed' : 'hidden'
    return !t.scheduledFrom || Date.parse(t.scheduledFrom) <= at ? f.kind : 'hidden'
  }
  useOnClock(() => c.tasks.map((t) => stage(t, Date.now()) + (inHours(t) ? '' : '-')).join(), c.tasks.some((t) => t.scheduledFrom || t.availableUntil || t.hours))
  const now = Date.now()
  const tasks = c.tasks.filter((t) => t.active && !demoHidden?.has(t.id) && stage(t, now) !== 'hidden')
  // a long list hides everything under it: the first ones, and the rest on demand (one extra never hides behind a button)
  const [showAll, setAllTasks] = useState(false)
  const allTasks = showAll || !!peek || tasks.length <= FEW_TASKS + 1
  const reportable = tasks.filter((t) => t.marker !== 'teacher' && (c.demo || !noQuestion(t)) && inHours(t, now) && flashState(t, now).kind !== 'soon' && flashState(t, now).kind !== 'closed')
  const mods = modulesFor(c)
  const did = (t: Task) => (t.quiz || !me.active ? null : taskDone(t, me.mine, now))
  const answered = (t: Task) => (t.quiz && me.active && mods ? mods.quizAnswered(c.id, me.active.id, t.id) : null)
  const shopOn = shopOffered(c, modulesOf(c)?.rewardShop) // ws-shop: live = the server's switch; demo = the labelled demo store
  const group = (id?: string) => c.groups.find((g) => g.id === id)
  const showGroups = c.groups.length > 0 && (c.competition === 'group' || c.competition === 'both')
  // a group competition also names who leads, as long as the organiser shows names
  const showPeople = c.competition === 'personal' || c.competition === 'both' || (c.competition === 'group' && privacyOf(c) !== 'hidden')
  const compete = showGroups || showPeople
  const prizes = on('prizes') ? c.prizes ?? [] : []

  if (c.state === 'results') return <Results c={c} s={s} groupRows={groupRows} me={me} prizes={prizes} onShare={shareResults} certified={!view.provisional} extra={<>
    <BoxesTeaser data={boxes ? { ...boxes, bonus: [] } : null} demo={c.demo} hidden={area} onOpen={() => { setAreaAt('boxes'); setArea(true) }} />
    {shopOn && me.active && <ShopEntry c={c} earned={me.approved} profileId={me.active.id} onNeedProfile={() => setSheet('pick')} />}
    {me.active && s && <RafflePublicCard c={c} feed={s.feed} me={me.active.name} pid={me.active.id} />}
    <MyArea open={area && !!me.active} at={areaAt} onClose={() => { setArea(false); setAreaAt(null) }} c={c} me={me} rules={rules.byTask} answered={(t) => !!answered(t)} live={false} onReport={() => undefined} onSwitch={() => setSheet('pick')} onNew={() => setSheet('pick')} onShare={shareLink} />
    <ProfileSheet open={!!sheet} mode={sheet === 'new' ? 'pick' : sheet || 'pick'} setMode={(m) => setSheet(m)} onClose={() => setSheet(false)} c={c} me={me} onDone={() => setSheet(false)} />
  </>} />
  // a phone that scanned a quiz QR and has no profile yet: a clean quiz screen with only the join card (not the whole campaign page)
  if (quizCode && !me.active) return (
    <QuizJoin c={c} code={quizCode}>
      <ProfileSheet inline open mode={sheet || (me.profiles.length ? 'pick' : 'new')} setMode={(m) => setSheet(m)} onClose={() => {}} c={c} me={me} onDone={afterProfile} quiz />
    </QuizJoin>
  )

  return (
    <AvatarsOn.Provider value={on('avatars')}>
    <div className={`cp cp-settle ${tplClass(c.template)} ${compete ? 'is-compete' : ''}${settling ? ' is-settling' : ''}`}>
      {c.template === 'luxury' && <SerifTitleFont />}
      <SkipLink />
      <NetPill online={online} />
      <Confetti fire={fire} />
      {c.goal && <GoalStrip goal={c.goal} value={s ? s.goalValue ?? s.approvedReports : 0} />}
      {s && live && !peek && (!quiet || framed) && <LivePops latest={quiet ? null : stream.latest} recent={stream.shown} own={own} example={isExample && window.self === window.top} loop={framed} />}
      <header className={`cp__hero ${c.coverUrl ? 'has-cover' : ''}`} style={c.coverUrl ? { ['--cover' as string]: `url("${c.coverUrl}")` } : undefined}>
        {plain ? null : hasScene(c.template) ? <Scene template={c.template} /> : <><div className="cp__decor" aria-hidden="true"><i /><i /><i /><i /><i /><i /></div><Floaters /></>}
        <div className="container cp__heroin">
          <div className="cp__top">
            <a href="#" className="cp__brand" aria-label="GiveMitz"><WordMark /></a>
            <button className="cp__me" onClick={() => setSheet(me.profiles.length ? 'pick' : 'new')}>
              <UserRound size={18} />{me.active ? me.active.name : 'כניסה למשתתפים'}
            </button>
          </div>
          <div className="cp__arena">
            {c.template === 'goodday' && <GoodDayStamp />}
            {c.logoUrl && <img className="cp__logo" src={c.logoUrl} alt="" />}
            <span className="cp__live">{live ? <><i className="ui-dot ui-dot--live" /> {compete ? 'התחרות בעיצומה' : 'הקמפיין פעיל'}</> : over ? <><Flag size={14} /> הזמן נגמר</> : <><CalendarClock size={14} /> עוד לא התחיל</>}</span>
            <p className="cp__welcome">ברוכים הבאים</p>
            <h1 className={c.name.length > 34 ? 'is-long' : undefined}>{c.name}</h1>
            {c.description && <p className="cp__desc">{c.description}</p>}
            {!plain && <CityBadge campaignId={c.id} demo={c.demo} initial={cityBadge} />}{/* ws-city */}
            {endsAt ? <Clock endsAt={endsAt} compete={compete} /> : <div className="clk" role="timer" aria-label="זמן שנותר"><span className="clk__lbl"><Timer size={18} /> {!live && !over ? 'עוד לא התחלנו. השעון יתחיל כשהמארגנים יפעילו' : `${compete ? 'התחרות פתוחה' : 'הקמפיין פתוח'}. בלי תאריך סיום`}</span></div>}
            <div className="cp__ctas">
              <button ref={heroGo.ref} className="cp__go" onClick={() => (live ? startReport() : over ? toBoard() : toTasks())}><Sparkles size={19} /> {over ? 'למצב בסוף הקמפיין' : me.active ? 'דיווח על משימה' : compete ? 'אני נכנס/ת לתחרות' : 'בואו נעשה טוב'}</button>
              <button className="cp__share" onClick={shareLink}><Share2 size={18} /> הזמנת חברים</button>
            </div>
          </div>
        </div>
      </header>

      <section className="container cp__board" aria-label="מצב הקמפיין">
        {showGroups && s && <div data-peek="group-alerts"><Scoreboard slug={c.slug} rows={groupRows} updated={s.generatedAt} newLead={on('group-alerts') ? newLead : null} /></div>}
        {showPeople && s && <div data-peek="hall-of-fame avatars"><Leaders people={s.people} groupOf={group} podium={on('hall-of-fame')} named={privacyOf(c) !== 'hidden'} /></div>}
        {!compete && c.goal && (
          <section className="sb sb--goal">
            <GoalRing value={s ? s.goalValue ?? s.approvedReports : 0} max={c.goal.target} label={c.goal.label} ms={on('milestones')} />
            <div className="cp__heroStats"><span><b className="num">{s ? <CountNum value={s.participants} /> : '–'}</b> משתתפים</span><span><b className="num">{s ? <CountNum value={s.approvedPoints} /> : '–'}</b> נקודות</span></div>
          </section>
        )}
        {!s && (compete || c.goal) && <Skel h={260} r={24} />}
        {isExample && compete && <p className="cp__boardnote"><DemoBadge>לדוגמה</DemoBadge> הדירוג בעמוד הזה להמחשה.</p>}
      </section>

      {me.active && !me.moved && <div className="container cp__mewrap" data-peek="goals streak achievements"><MyProgress me={me} c={c} goalsOn={on('goals')} onOpen={() => setSheet('pick')} onNew={() => setSheet('new')} onArea={() => setArea(true)} /></div>}
      {me.active && <div className="container"><BoxesTeaser data={boxes} demo={c.demo} hidden={area} onOpen={() => { setAreaAt('boxes'); setArea(true) }} onBonus={(id) => { void doReport(id) }} /></div>}{/* ws-glue: the panel itself lives in the personal area (slot) */}
      {me.active && live && boxes && !area && <div className="container"><CatchSlot c={c} profileId={me.active.id} /></div>}{/* the daily catch is a race: it is on the page itself. One reader at a time: the personal area takes over while it is open */}
      <MyArea open={area && !!me.active} at={areaAt} onClose={() => { setArea(false); setAreaAt(null) }} c={c} me={me} rules={rules.byTask} answered={(t) => !!answered(t)} live={live} onReport={(id) => { void doReport(id) }} onSwitch={() => setSheet('pick')} onNew={() => setSheet('new')} onShare={shareLink} />

      <main className="container cp__grid">
        <div className="cp__col">
          {isExample ? (
            <Banner tone="demo"><b>קמפיין לדוגמה.</b> השמות, הדירוגים והפעילות בעמוד הזה להמחשה בלבד. דיווחים שתשלחו כאן נשמרים רק בדפדפן שלכם.</Banner>
          ) : api.mode === 'demo' ? (
            <Banner tone="demo">מצב הדגמה: הנתונים נשמרים רק בדפדפן הזה.</Banner>
          ) : null}
          {me.moved && me.active && <Banner tone="warn" action={<Btn size="sm" variant="dark" onClick={() => setSheet('restore')}>להזין קוד שחזור</Btn>}><b>הפרופיל של {me.active.name} כבר לא פעיל במכשיר הזה.</b> אולי נכנסתם איתו ממכשיר אחר, ואז ממשיכים מכאן עם קוד השחזור האחרון. אם המארגנים הסירו את הפרופיל, הקוד לא יעבוד, וצריך לפנות אליהם.</Banner>}
          {!live && !over && <Banner tone="info" action={<Btn size="sm" variant="dark" href={`#/dashboard/${c.id}`}>לניהול</Btn>}>הקמפיין עוד לא הופעל. אפשר לצפות בו, והדיווח ייפתח כשהמארגנים יפעילו אותו.</Banner>}
          {live && <DoubleHourBanner w={c.doubleHour} />}
          {c.announcement && on('announcements') && (
            <div className="cp__ann" data-peek="announcements"><span className="cp__annico"><Megaphone /></span><div><small>הודעה מהמארגנים</small><p>{c.announcement}</p></div></div>
          )}

          {daily && <div data-peek="daily-challenge"><DailyChallengeCard task={daily.task} demo={daily.demo} endsAt={daily.endsAt} live={live && !answered(daily.task)} done={!!did(daily.task)} kind={daily.task.quiz ? 'quiz' : 'report'} onDo={() => doReport(daily.task.id)} /></div>}

          <section aria-labelledby="cp-tasks" className="cp__sec">
            <div className="cp__sech"><h2 id="cp-tasks">{compete ? 'איך צוברים נקודות?' : 'מה עושים היום?'}</h2>{on('surprise-button') && (live || peek === 'surprise-button') && <button data-peek="surprise-button" className="cp__surp" disabled={ticketBusy} onClick={() => { void openSurprise() }}><Gift size={17} /> הפתעה יומית</button>}</div>
            <div className="cp__tasks">
              {(allTasks ? tasks : tasks.slice(0, FEW_TASKS)).map((t, i) => {
                const last = me.mine.find((r) => r.taskId === t.id)
                const m = TASK_META[t.kind]
                const fl = flashState(t, now)
                const early = !inHours(t, now), shut = fl.kind === 'soon' || fl.kind === 'closed' || early
                const ans = answered(t), fin = did(t)
                const worth = worthNow(c, t, now)
                const verb = ans ? 'ענית' : 'לענות'
                return (
                  <article key={t.id} data-peek={fl.kind === 'open' ? 'flash' : t.quiz ? 'quiz' : undefined} className={`cp__task${t.special ? ' is-special' : ''}${fl.kind === 'open' ? ' is-flash' : ''}${shut ? ' is-closed' : ''}`} style={{ ['--c' as string]: `var(--${m.color})`, ['--i' as string]: i }}>
                    <div className="cp__taskhead">
                      <KindIcon kind={t.kind} size={52} />
                      <span className="cp__pts num">+{worth}</span>
                    </div>
                    <h3>{t.title}</h3>
                    {(fl.kind !== 'none' || t.proof === 'required' || t.quiz || daily?.task.id === t.id || !!rules.byTask[t.id]) && (
                      <div className="md-tags">
                        <FlashTag state={fl} />
                        {t.quiz && <QuizTag answered={ans} />}
                        <ProofBadge task={t} />
                        {daily?.task.id === t.id && <span className="md-flash"><Zap aria-hidden="true" /> האתגר של היום ×2</span>}
                        <RuleTag p={rules.byTask[t.id]} titleOf={titleOf} />
                      </div>
                    )}
                    {(t.description || t.kind !== 'custom') && <p>{t.description || m.hint}</p>}
                    <div className="cp__taskfoot">
                      <small>{t.repeat === 'once' ? 'פעם אחת' : t.repeat === 'daily' ? ((t.dailyLimit ?? 1) > 1 ? `עד ${t.dailyLimit} ביום` : 'פעם ביום') : 'כמה שרוצים'}{t.approval === 'manual' && !t.quiz && ' · באישור'}{t.hours && <> · {early ? 'נפתחת לדיווח ב-' : 'מדווחים בין '}<span className="num" dir="ltr">{early ? t.hours.from : `${t.hours.from}-${t.hours.to}`}</span></>}</small>
                      {last && <Badge tone={STATUS[last.status].tone}>{STATUS[last.status].label}</Badge>}
                    </div>
                    {t.marker === 'teacher' ? <p className="cp__marked"><Check size={17} strokeWidth={2.6} aria-hidden="true" /> המורה מסמן/ת. אין צורך לדווח.</p> : !c.demo && noQuestion(t) ? <p className="cp__marked"><Lightbulb size={17} strokeWidth={2.6} aria-hidden="true" /> השאלה תופיע כאן בקרוב</p> : t.quiz
                      ? <button className="cp__do cp__do--quiz" disabled={!live || shut || !!ans} onClick={() => doReport(t.id)} aria-label={`${verb}: ${t.title}`}><Lightbulb size={18} strokeWidth={2.6} /> {verb}</button>
                      : <button className="cp__do" disabled={!live || shut || !!fin || ruleBlocks(rules.byTask[t.id])} onClick={() => doReport(t.id)} aria-label={fin === 'today' ? `נעשה להיום: ${t.title}. מחר אפשר שוב` : fin ? `נעשה: ${t.title}` : `עשיתי! דיווח על ${t.title}`}><Check size={18} strokeWidth={3} /> {fin === 'today' ? 'נעשה להיום' : fin ? 'נעשה' : 'עשיתי!'}</button>}
                    {severalOk(t) && !fin && <button type="button" className="cp__many" onClick={() => (me.active ? setMany(t) : void doReport(t.id))} aria-label={`דיווח על כמה יחד: ${t.title}`}>דיווח על כמה יחד</button>}
                    {burst?.id === t.id && <span key={burst.k} className="cp__burst num" aria-hidden="true">{burst.t}</span>}
                  </article>
                )
              })}
            </div>
            {!allTasks && <div className="cp__alltasks"><Btn variant="ghost" onClick={() => setAllTasks(true)}>עוד {count(tasks.length - FEW_TASKS, 'משימה אחת', 'משימות')}</Btn></div>}
          </section>

          {prizes.length > 0 && <div data-peek="prizes"><Prizes prizes={prizes} /></div>}
          <QuizTeaserCard c={c} />
          {shopOn && <ShopEntry c={c} earned={me.approved} profileId={me.active?.id} onNeedProfile={() => setSheet(me.profiles.length ? 'pick' : 'new')} />}

        </div>

        <aside className="cp__col" tabIndex={0} aria-label="פעילות ותוצאות הקמפיין">
          <div data-peek="tehillim"><TehillimPublicCard c={c} me={me.active?.name} pid={me.active?.id} onNeedProfile={() => setSheet(me.profiles.length ? 'pick' : 'new')} peek={peek === 'tehillim'} /></div>
          <div data-peek="wheel"><WheelPublicCard c={c} me={me.active?.name} pid={me.active?.id} onNeedProfile={() => setSheet(me.profiles.length ? 'pick' : 'new')} peek={peek === 'wheel'} /></div>
          {s && <div data-peek="raffle"><RafflePublicCard c={c} feed={snap.data.feed} me={me.active?.name} pid={me.active?.id} peek={peek === 'raffle'} /></div>}
          <section className="cp__card" aria-labelledby="cp-feed" data-peek="avatars">
            <div className="cp__cardh"><h2 id="cp-feed"><span className="cp__pulse" aria-hidden="true" /> מה קורה עכשיו</h2>{s && <span className="cp__upd"><Clock3 size={13} /> עודכן <Ago ts={s.generatedAt} /></span>}{isExample && <DemoBadge>לדוגמה</DemoBadge>}</div>
            {!s ? <div className="ui-stack"><Skel h={44} /><Skel h={44} /><Skel h={44} /></div> : (stream.shown.length || mineOpen.length) ? (
              <ul className="cp__feed">
                {mineOpen.map((r) => (
                  <li key={'me' + r.id} className="is-mine">
                    <span className="cp__av" style={{ ['--c' as string]: `var(--${group(me.active?.groupId)?.color ?? me.active?.color ?? 'spark'})` }}><NameAvatar name={me.active?.name ?? '?'} size={34} /></span>
                    <span className="cp__ft"><b className="ui-ellipsis">{me.active?.name} <em>· את/ה</em></b><small className="ui-ellipsis">{c.tasks.find((t) => t.id === r.taskId)?.title}</small></span>
                    <span className="cp__fm"><Badge tone={STATUS[r.status].tone}>{STATUS[r.status].label}</Badge><small><Ago ts={r.createdAt} /></small></span>
                  </li>
                ))}
                {stream.shown.slice(0, 8).map((f, i) => (
                  <li key={f.id} className={f.id === stream.latest?.id ? 'is-new' : ''} style={{ ['--i' as string]: i }}>
                    <span className="cp__av" style={{ ['--c' as string]: `var(--${group(f.groupId)?.color ?? 'spark'})` }}><NameAvatar name={f.name} size={34} /></span>
                    <span className="cp__ft"><b className="ui-ellipsis">{f.name}{group(f.groupId) && <em> · {group(f.groupId)!.name}</em>}</b><small className="ui-ellipsis">{f.task}</small></span>
                    <span className="cp__fm"><b className="num">+{f.points}</b><small><Ago ts={f.at} /></small></span>
                  </li>
                ))}
              </ul>
            ) : <Empty icon={<Sparkles />} title="עוד שקט כאן">כל דיווח מאושר יופיע כאן, עם השעה שבה קרה.</Empty>}
          </section>

          {c.goal && on('milestones') && (
            <section className="cp__card" aria-labelledby="cp-ms" data-peek="milestones">
              <div className="cp__cardh"><h2 id="cp-ms"><Flag size={18} /> אבני דרך</h2></div>
              <ol className="cp__road">
                {[25, 50, 75, 100].map((m) => <li key={m} className={pct >= m ? 'on' : ''}><span className="num">{m}%</span><small><span className="num">{num(Math.round((c.goal!.target * m) / 100))}</span> {c.goal!.label}</small>{pct >= m && <Check size={16} strokeWidth={3} />}</li>)}
              </ol>
            </section>
          )}

          {on('hall-of-fame') && s && s.people.length > 0 && !showPeople && (
            <section className="cp__fame" data-peek="hall-of-fame"><Award /><div><small>היכל התהילה</small><b>{s.people[0].name}</b><span>מוביל/ה עם <span className="num">{num(s.people[0].points)}</span> נקודות</span></div></section>
          )}
        </aside>
      </main>

      <div className="container"><Rules c={c} tasks={tasks} /></div>
      {peek && <PeekBar id={peek} c={c} ready={!!s && !!feats.data && !settling} onSeen={() => { if (peek === 'streak') setArea(true); else setMoment(true) }} />}

      {live && (
        <section className="container cp__final" aria-labelledby="cp-final-h">
          <div className="cp__finalin">
            <h2 id="cp-final-h">{compete ? 'מוכנים לצבור נקודות?' : 'מוכנים לעשות טוב?'}</h2>
            <p>{compete ? (c.competition === 'personal' ? 'כל משימה שתעשו מקרבת אתכם לראש הטבלה.' : 'כל משימה שתעשו מקרבת אתכם, ואת הקבוצה שלכם, לניצחון.') : 'כל מעשה קטן מקרב את כולנו ליעד.'}</p>
            <button className="cp__go" onClick={startReport}><Sparkles size={19} /> דיווח על משימה</button>
          </div>
        </section>
      )}

      <div className="cp__install"><InstallBtn label="להוסיף את הקמפיין למסך הבית" /></div>
      <footer className="cp__foot"><a href="#">נבנה עם <span dir="ltr">GiveMitz</span> · לא מגייסים כסף. עושים טוב.</a> · <a href="#/privacy">פרטיות</a> · <a href="#/accessibility">נגישות</a></footer>

      {live && !plain && tasks.length > 0 && (
        <div className={`cp__dock${!me.active && heroGo.inView ? ' is-off' : ''}`}>{/* never two big buttons one above the other: it comes when the first one leaves the screen */}
          <button onClick={startReport}><Sparkles size={19} /> {compete ? 'דיווח וצבירת נקודות' : 'דיווח על מעשה טוב'}</button>
          {me.active && <span className="cp__dockme"><b className="num">{num(me.approved)}</b> נק׳{me.waiting > 0 && <> · <span className="num">{me.waiting}</span> ממתינות</>}</span>}
        </div>
      )}

      <Modal open={quick && live} onClose={() => setQuick(false)} title="על מה מדווחים?" sub={me.active ? `מדווח/ת: ${me.active.name}` : 'אחרי הבחירה נשאל רק איך קוראים לך.'} width={460}>
        <ul className="cp__qlist">
          {boxes?.bonus.map((t) => <li key={t.id}><button onClick={() => doReport(t.id)}><KindIcon kind={t.kind} size={38} /><span><b>🗝️ {t.title}</b><small>משימת בונוס מקופסה · רק לך</small></span><em className="num">+{t.points}</em></button></li>)}{/* ws-glue */}
          {reportable.filter((t) => !answered(t) && !did(t) && !ruleBlocks(rules.byTask[t.id])).map((t) => <li key={t.id}><button onClick={() => doReport(t.id)}><KindIcon kind={t.kind} size={38} /><span><b>{t.title}</b><small>{t.quiz ? 'חידון · תשובה אחת' : t.approval === 'manual' ? 'באישור מארגן' : 'נספר מיד'}{t.proof === 'required' ? ' · דורש תמונה' : ''}</small></span><em className="num">+{t.points}</em></button></li>)}
        </ul>
      </Modal>

      {withProof && <ProofSheet task={proofTask} campaignId={c.id} profileId={me.active?.id} api={withProof} demo={c.demo} report={(id, o) => me.report(id, { ...o, task: taskById(id) })} onClose={() => setProofTask(null)} onDone={(t, r) => { setProofTask(null); settle(t, r) }} />}
      <QuizSheet c={c} task={quiz} profileId={me.active?.id} onClose={() => setQuiz(null)} onDone={(r) => { if (r.correct) { setFire((f) => f + 1); setBurst({ id: quiz!.id, t: `+${r.points}`, k: Date.now() }) } void me.refresh(); snap.reload() }} />

      <ManySheet task={many} max={many ? Math.max(1, roomFor(many)) : 1} onSend={sendMany} onClose={() => setMany(null)} />
      <ProfileSheet open={!!sheet} mode={sheet || 'pick'} setMode={(m) => setSheet(m)} onClose={() => { setSheet(false); setPendingTask(null); setThenTask(false) }} c={c} me={me} onDone={afterProfile} quiz={!!quizCode} />

      <Modal open={!!done} onClose={() => setDone(null)}
        title={done?.r.status === 'approved' ? 'כל הכבוד! 🎉' : done?.r.status === 'queued' ? (unsure ? 'לא בטוח שהדיווח נקלט' : 'נשמר, נשלח כשתחזור הרשת') : 'הדיווח נשלח'}
        sub={done && (done.r.status === 'approved' ? <>"{done.task.title}" אושר, ו-<b className="num">+{done.r.points}</b> נקודות נוספו לך{group(me.active?.groupId) ? ` ולקבוצת ${group(me.active?.groupId)!.name}` : ''}.</>
          : done.r.status === 'queued' ? (unsure ? 'אולי החיבור נפל באמצע. לחצו "נסו שוב": זה בטוח, אותו דיווח לא ייספר פעמיים.' : 'אין כרגע חיבור לאינטרנט. הדיווח שמור במכשיר וישלח אוטומטית. הנקודות ייספרו אחרי שהוא יאושר.')
          : me.live && done.task.approval === 'auto' ? 'הדיווח נקלט ומאושר אוטומטית. הנקודות יופיעו בדף בעדכון הקרוב.'
          : 'המארגנים יאשרו את הדיווח בקרוב. עד אז הנקודות מסומנות כממתינות ולא נספרות בדירוג.')}
        foot={done?.r.status === 'queued' && unsure
          ? <><Btn variant="ghost" onClick={() => setDone(null)}>אחר כך</Btn><Btn onClick={() => { setDone(null); void me.retry() }}><RefreshCw /> נסו שוב עכשיו</Btn></>
          : <Btn onClick={() => setDone(null)}>מעולה</Btn>} width={440} />

      <Modal open={surprise} onClose={() => setSurprise(false)} title={ticket === 'new' ? 'קיבלת כרטיס להגרלה! 🎟️' : ticket === 'had' ? 'הכרטיס של היום כבר אצלך 🎟️' : 'ההפתעה של היום'} sub={ticket ? `מחר מחכה לך כרטיס נוסף. ${surpriseOfDay()}` : surpriseOfDay()} foot={<Btn onClick={() => setSurprise(false)}>אני על זה</Btn>} width={440} />
    </div>
    </AvatarsOn.Provider>
  )
}

/**
 * ws-participant: the daily surprise is a small kind act for the day, the SAME for everyone on the same day (by the
 * calendar day, never random). In a live campaign with an approved raffle the same button also gives the day's ticket.
 */
const SURPRISES = [
  'התקשרו היום למישהו שלא דיברתם איתו מזמן ותגידו לו מילה טובה.',
  'עזרו היום בבית במשהו שאף אחד לא ביקש.',
  'כתבו פתק תודה קצר למורה, למדריך או לשכן.',
  'חייכו ותגידו "בוקר טוב" לחמישה אנשים.',
  'שתפו חבר במשהו טוב שקרה לכם השבוע.',
  'החזירו למקום משהו שמישהו אחר שכח.',
  'הקדישו חמש דקות לעזור לאח, לאחות או לחבר.',
]
export function surpriseOfDay(d = new Date()): string {
  const day = dayNumber(localDay(d))
  return 'משימת בונוס קטנה למי שרוצה עוד: ' + SURPRISES[((day % SURPRISES.length) + SURPRISES.length) % SURPRISES.length]
}

/** Display levels from server-approved points. Thresholds are config, not scoring. */

/**
 * Private personal goal (only on campaigns that have a collective goal; competitions use the levels instead).
 * Live: kept on the server with the profile credential (R48), never shown to the organizer or on public boards.
 * Until the server can store it (or in the demo) it stays in this browser. It never touches scoring.
 */
const GOAL_CHOICES = [20, 50, 100]
function PersonalGoal({ campaignId, profileId, points }: { campaignId: string; profileId: string; points: number }) {
  const toast = useToast()
  // undefined = still loading; null = no goal yet
  const [goal, setGoal] = useState<number | null | undefined>(undefined)
  const [state, setState] = useState<{ server: boolean; enabled: boolean }>({ server: false, enabled: true })
  const [editing, setEditing] = useState(false)
  const [busy, setBusy] = useState(false)
  const [custom, setCustom] = useState('')
  useEffect(() => {
    let live = true
    setGoal(undefined); setEditing(false)
    api.profiles.goal(campaignId, profileId).then(async (r) => {
      if (!live) return
      setState({ server: r.server, enabled: r.enabled })
      if (!r.server) { setGoal(readLocalGoal(campaignId, profileId)); return }
      // One-time move of a goal that was saved in this browser before the server could store it.
      const old = readLocalGoal(campaignId, profileId)
      if (r.enabled && r.goal === null && old !== null) {
        try { const g = await api.profiles.setGoal(campaignId, profileId, old); writeLocalGoal(campaignId, profileId, null); if (live) setGoal(g); return } catch { /* keep the server's answer */ }
      }
      setGoal(r.goal)
    }, () => { if (live) setGoal(null) })
    return () => { live = false }
  }, [campaignId, profileId])
  if (goal === undefined || !state.enabled) return null
  const save = async (n: number | null) => {
    if (n !== null && !validGoal(n)) return
    const prev = goal
    setGoal(n); setEditing(false); setCustom(''); setBusy(true)
    try { setGoal(await api.profiles.setGoal(campaignId, profileId, n)) }
    catch (x) {
      setGoal(prev)
      if (x instanceof RejectedError && x.code === 'PERSONAL_GOAL_OFF') { setState((s) => ({ ...s, enabled: false })); toast('המארגנים כיבו את היעד האישי בקמפיין הזה', 'info') }
      else toast(errorText(x), 'err')
    } finally { setBusy(false) }
  }
  if (!goal || editing) {
    return (
      <div className="mg" aria-busy={busy}>
        <span className="mg__t">{goal ? 'משנים את היעד האישי שלי' : 'רוצה לקבוע לעצמך יעד? רק את/ה רואה אותו'}</span>
        <span className="mg__chips">
          {GOAL_CHOICES.map((n) => <button key={n} type="button" disabled={busy} onClick={() => save(n)}><span className="num">{n}</span> נק׳</button>)}
          <input inputMode="numeric" aria-label="יעד אחר בנקודות" placeholder="אחר" value={custom} onChange={(e) => setCustom(e.target.value.replace(/\D/g, '').slice(0, 5))} onKeyDown={(e) => { if (e.key === 'Enter' && Number(custom) > 0) save(Number(custom)) }} />
          {custom && Number(custom) > 0 && <button type="button" disabled={busy} onClick={() => save(Number(custom))}>קבע</button>}
          {goal ? <button type="button" disabled={busy} onClick={() => save(null)}>הסרה</button> : null}
          {goal ? <button type="button" disabled={busy} onClick={() => setEditing(false)}>ביטול</button> : null}
        </span>
      </div>
    )
  }
  const done = points >= goal
  return (
    <div className={`mg ${done ? 'is-done' : ''}`} aria-busy={busy}>
      <span className="mg__t">{done ? '🎉 הגעת ליעד האישי שלך!' : 'היעד האישי שלי'}<button type="button" className="mg__edit" onClick={() => setEditing(true)}>שינוי</button></span>
      <span className="mg__n num">{num(Math.min(points, goal))} / {num(goal)}</span>
      <div className="mg__bar" role="progressbar" aria-label="התקדמות ליעד האישי" aria-valuenow={Math.min(100, Math.round((points / goal) * 100))} aria-valuemin={0} aria-valuemax={100}><i style={{ transform: `scaleX(${Math.min(1, Math.max(0.02, points / goal))})` }} /></div>
    </div>
  )
}

function MyProgress({ me, c, goalsOn, onOpen, onNew, onArea }: { me: ReturnType<typeof useParticipant>; c: Campaign; goalsOn: boolean; onOpen: () => void; onNew: () => void; onArea: () => void }) {
  const [hist, setHist] = useState(false)
  const toast = useToast()
  const [cert, setCert] = useState(false)
  const approvedList = me.mine.filter((r) => r.status === 'approved')
  const kinds = new Set(approvedList.map((r) => r.taskId)).size
  const days = new Set(approvedList.map((r) => new Date(r.createdAt).toDateString())).size
  const badges = [
    { t: 'צעד ראשון', ok: approvedList.length >= 1 },
    { t: 'חמישה מעשים', ok: approvedList.length >= 5 },
    { t: 'רב גוני', ok: kinds >= 3 },
    { t: 'מתמיד', ok: days >= 3 },
  ]
  // Refused reports are final (shown in history with the reason); only unknown outcomes are retried.
  const stuck = me.mine.filter((r) => r.status === 'queued')
  const g = c.groups.find((x) => x.id === me.active?.groupId)
  const pts = me.approved
  const LEVELS = normalizeLevels(c.levels)
  const li = LEVELS.reduce((k, l, i) => (pts >= l.at ? i : k), 0)
  const lvl = LEVELS[li], next = LEVELS[li + 1]
  const others = me.profiles.filter((p) => p.id !== me.active?.id)
  return (
    <section className="me" aria-labelledby="me-t" style={{ ['--c' as string]: `var(--${g?.color ?? me.active!.color})` }}>
      <div className="me__card">
        <div className="me__who">
          <h2 id="me-t">{me.active!.name}</h2>
          {g && <span className="me__grp">{g.name}</span>}
        </div>
        <div className="me__nums">
          <div><b className="num">{num(pts)}</b><span>נקודות</span></div>
          <div className={me.waiting ? 'is-wait' : ''}><b className="num">{num(me.waiting)}</b><span>ממתינות לאישור</span></div>
          <div className="me__lvl"><span className="me__lvlico" aria-hidden="true">{lvl.icon}</span><b>{lvl.name}</b></div>
        </div>
        <div className="me__next">
          <span>{next ? <>לדרגה הבאה: {next.name} {next.icon}</> : <>הגעת לדרגה הגבוהה ביותר! 💎</>}</span>
          {next && <span className="num">{num(pts)} / {num(next.at)}</span>}
        </div>
        <div className="me__bar" role="progressbar" aria-label="התקדמות לדרגה הבאה" aria-valuenow={next ? Math.round(((pts - lvl.at) / (next.at - lvl.at)) * 100) : 100} aria-valuemin={0} aria-valuemax={100}>
          <i style={{ transform: `scaleX(${next ? Math.max(0.02, (pts - lvl.at) / (next.at - lvl.at)) : 1})` }} />
        </div>
        {c.goal && goalsOn && c.personalGoal !== false && me.active && <PersonalGoal campaignId={c.id} profileId={me.active.id} points={pts} />}
      </div>
      {stuck.length > 0 && <Banner tone="warn" action={<Btn size="sm" variant="dark" onClick={me.retry}><RefreshCw /> נסו שוב</Btn>}>{count(stuck.length, 'דיווח אחד עוד לא נשלח', 'דיווחים עוד לא נשלחו')}.</Banner>}
      <div className="me__foot">
        <ul className="cp__badges" aria-label="הישגים">
          {badges.map((b) => <li key={b.t} className={b.ok ? 'on' : ''}><Award size={18} /><span>{b.t}</span></li>)}
        </ul>
        <div className="me__acts">
          <span className="me__links">
            <button className="cp__histbtn" onClick={onArea}><UserRound size={17} /> האזור שלי <ChevronLeft size={16} /></button>
            <button className="cp__histbtn" onClick={() => setHist(true)}><History size={17} /> ההיסטוריה שלי <ChevronLeft size={16} /></button>
            {pts > 0 && <button className="cp__histbtn" onClick={() => setCert(true)}><ScrollText size={17} /> התעודה שלי <ChevronLeft size={16} /></button>}
          </span>
          <div className="me__switch">
            <span>במכשיר הזה:</span>
            {others.map((p) => <button key={p.id} onClick={async () => { if (!(await me.switchTo(p.id))) toast(SWITCH_BLOCKED, 'err') }} title={`מעבר ל${p.name}`}><i style={{ background: `var(--${p.color})` }}><NameAvatar name={p.name} size={22} /></i>{p.name}</button>)}
            <button className="me__add" onClick={onNew}>+ משתתף נוסף</button>
            {others.length > 2 && <button className="me__add" onClick={onOpen}>כולם</button>}
          </div>
        </div>
      </div>
      <Modal open={cert} onClose={() => setCert(false)} title="התעודה שלי" sub="אפשר להוריד, להדפיס או לשלוח למשפחה." width={620}>
        {cert && <Certificate data={{ name: me.active!.name, campaign: c.name, points: pts, level: lvl.name, levelIcon: lvl.icon, group: g?.name, example: c.demo }} fileName={`תעודה - ${me.active!.name}`} />}
      </Modal>
      <Modal open={hist} onClose={() => setHist(false)} title="ההיסטוריה שלי">
        {me.mine.length ? (
          <ul className="ui-list">
            {me.mine.map((r) => (
              <li key={r.id}>
                <span className="ui-ellipsis" style={{ flex: 1 }}><b>{c.tasks.find((t) => t.id === r.taskId)?.title ?? r.taskTitle ?? 'משימה'}</b><br /><small className="ui-muted"><Ago ts={r.createdAt} />{r.reason && ` · ${reasonText(r.reason)}`}</small></span>
                <span className="num" style={{ fontWeight: 700, opacity: r.status === 'approved' ? 1 : 0.45 }}>+{r.points}</span>
                <Badge tone={STATUS[r.status].tone}>{STATUS[r.status].label}</Badge>
              </li>
            ))}
          </ul>
        ) : <Empty icon={<History />} title="עוד אין פעולות">הדיווח הראשון שלכם יופיע כאן.</Empty>}
      </Modal>
    </section>
  )
}
const FEW_TASKS = 8
/** For a child, not for the organiser: who to tell, and that waiting is fine. */
const FULL_TEXT = 'אין כרגע מקום פנוי בקמפיין. ספרו למארגנים או למדריך שלכם, וכשיתפנה מקום תוכלו להצטרף מכאן.'

/** What really happens with the name, by the campaign's own privacy setting. */
const NAME_HINT = {
  full: 'השם יופיע בדף הקמפיין, בדירוג ובפעילות. אין צורך בשם מלא.',
  initials: 'בדף הקמפיין תופיע רק האות הראשונה. המארגנים רואים את השם שכתבת.',
  hidden: 'השם לא מוצג בדף הקמפיין. רק המארגנים רואים אותו.',
} as const

const byName = <T extends { name: string }>(l: readonly T[]) => [...l].sort((a, b) => a.name.localeCompare(b.name, 'he', { numeric: true }))

export function ProfileSheet({ open, mode, setMode, onClose, c, me, onDone, fixedGroup, quiz, inline }: { inline?: boolean; quiz?: boolean; fixedGroup?: string; open: boolean; mode: 'pick' | 'new' | 'restore'; setMode: (m: 'pick' | 'new' | 'restore') => void; onClose: () => void; c: Campaign; me: ReturnType<typeof useParticipant>; onDone: () => void }) {
  const toast = useToast()
  const [name, setName] = useState('')
  const [pickGid, setGid] = useState<string | undefined>()
  const [gq, setGq] = useState('')
  const gid = fixedGroup ?? pickGid
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const [made, setMade] = useState<string | null>(null)
  const [human, setHuman] = useState<string | null>(null)
  const [nonce, setNonce] = useState(0)
  const live = me.live
  const joinable = !live || capsFor(c.id).enrollment
  useEffect(() => { if (open) { setErr(''); setMade(null) } }, [open, mode])
  const title = quiz && mode !== 'restore' ? 'נכנסים לחידון! 🎮' : mode === 'new' ? 'מי משתתף?' : mode === 'restore' ? 'שחזור פרופיל' : 'מי מדווח עכשיו?'
  const sub = quiz && mode === 'new' ? 'עוד רגע אתם בחידון. רק שם קצר, כדי שהנקודות שתרוויחו ייכנסו לקמפיין.' : quiz && mode === 'pick' ? 'בחרו מי משחק, ונכנסים ישר לחידון.' : mode === 'new' ? 'בלי הרשמה ובלי סיסמה. רק שם, כדי שנדע למי לרשום את המעשה הטוב.' : mode === 'restore' ? 'הזינו את קוד השחזור שקיבלתם כשנוצר הפרופיל.' : 'במכשיר משותף? כל אחד בוחר את עצמו.'
  const body = made ? (
        <div className="ui-stack">
          <p>שמרו את קוד השחזור. בעזרתו תוכלו להמשיך מכל מכשיר אחר{live ? ' (הוא סודי, אל תשתפו אותו)' : ''}:</p>
          {made.length <= 12 ? <p className="cp__code num" dir="ltr">{made}</p> : <KeepCode code={made} who={me.active?.name ?? ''} campaign={c.name} />}
          <Btn size="lg" block onClick={onDone}>המשך</Btn>
        </div>
      ) : mode === 'pick' ? (
        <div className="ui-stack">
          <ul className="cp__plist">
            {me.profiles.map((p) => (
              <li key={p.id}>
                <button className="ui-opt" aria-pressed={me.active?.id === p.id} onClick={async () => { if (await me.switchTo(p.id)) onDone(); else toast(SWITCH_BLOCKED, 'err') }}>
                  <span className="cp__av" style={{ ['--c' as string]: `var(--${p.color})` }}><NameAvatar name={p.name} size={34} /></span>
                  <span className="ui-opt__text"><b>{p.name}</b><small>{c.groups.find((g) => g.id === p.groupId)?.name ?? 'משתתף/ת'}</small></span>
                  <span className="ui-opt__tick">{me.active?.id === p.id && <Check strokeWidth={3.4} />}</span>
                </button>
              </li>
            ))}
          </ul>
          <Btn variant="ghost" block onClick={() => setMode('new')}>+ משתתף נוסף במכשיר הזה</Btn>
          <button className="wz__link" onClick={() => setMode('restore')}>יש לי כבר פרופיל ממכשיר אחר</button>
        </div>
      ) : mode === 'new' ? (
        <form className="ui-stack" onSubmit={async (e) => {
          e.preventDefault(); setBusy(true); setErr('')
          try { const p = await me.createProfile(name, gid, human ?? undefined); setName(''); setMade(p.restoreCode); toast(`ברוכים הבאים, ${p.name}!`) }
          catch (x) {
            setErr((x as Error).message === 'limit' ? FULL_TEXT : x instanceof UncertainError ? `לא בטוח שההצטרפות נקלטה. לחצו שוב על "${quiz ? 'נכנסים לחידון' : 'יצירת פרופיל'}": זה בטוח ולא ייצור פרופיל כפול.` : live ? x instanceof RejectedError && x.code === 'CAPACITY_FULL' ? FULL_TEXT : errorText(x) : 'לא הצלחנו ליצור פרופיל. נסו שוב.')
          }
          finally { setBusy(false); if (live) setNonce((n) => n + 1) }
        }}>
          {c.orgKind === 'school' && !quiz && <Btn variant="dark" size="lg" block href={`#/claim/${c.slug}`}>יש לי קוד כיתה או כרטיס מהמורה</Btn>}
          {c.orgKind === 'school' && !quiz && <p className="ui-field__hint">קיבלתם קוד? היכנסו איתו, כי השם שלכם כבר רשום. בלי קוד, ממשיכים כאן.</p>}
          <label className="ui-field"><span className="ui-field__label">{privacyOf(c) === 'hidden' ? 'השם שלך' : 'שם שיוצג בקמפיין'}</span><input className="ui-input" value={name} onChange={(e) => setName(e.target.value)} required minLength={2} maxLength={24} placeholder="למשל: יוסי כ. או משפחת לוי" autoComplete="nickname" /></label>
          {c.groups.length > 0 && !fixedGroup && (
            <fieldset className="wz__fs"><legend>לאיזו קבוצה?</legend>
              {c.groups.length > 10 && <input className="ui-input" type="search" value={gq} onChange={(e) => setGq(e.target.value)} placeholder="חיפוש לפי שם" aria-label="חיפוש קבוצה לפי שם" />}
              <div className="cp__gpick">
                {byName(c.groups).filter((g) => !gq.trim() || gid === g.id || g.name.includes(gq.trim())).map((g) => <button type="button" key={g.id} aria-pressed={gid === g.id} onClick={() => setGid(g.id)} style={{ ['--c' as string]: `var(--${g.color})` }}><i />{g.name}</button>)}
              </div>
            </fieldset>
          )}
          {live && joinable && <Turnstile onToken={setHuman} nonce={nonce} />}
          {!joinable && <Banner tone="warn">ההצטרפות לקמפיין הזה עוד לא פתוחה. נסו שוב מאוחר יותר.</Banner>}
          {err && <Banner tone="danger">{err}</Banner>}
          <Btn type="submit" size="lg" block busy={busy} disabled={!joinable || name.trim().length < 2 || (c.groups.length > 0 && !gid) || (live && !human)}>{quiz ? 'נכנסים לחידון 🎮' : 'יצירת פרופיל'}</Btn>
          <p className="ui-field__hint">{NAME_HINT[privacyOf(c)]}</p>
          <p className="ui-field__hint">לא חייבים להצטרף ולא חייבים שם מלא, אבל בלי שם אי אפשר לדווח. השם, הקבוצה והדיווחים נשמרים ב־GiveMitz (מפעיל: {business.owner}) רק כדי להפעיל את הקמפיין, והמארגנים רואים אותם. אפשר לבקש לראות, לתקן או למחוק. <a href="#/privacy" target="_blank" rel="noopener">מדיניות הפרטיות</a></p>
          {me.profiles.length > 0 && <button type="button" className="wz__link" onClick={() => setMode('pick')}>חזרה לבחירת פרופיל</button>}
          <button type="button" className="wz__link" onClick={() => setMode('restore')}>יש לי קוד שחזור</button>
        </form>
      ) : (
        <form className="ui-stack" onSubmit={async (e) => {
          e.preventDefault(); setBusy(true); setErr('')
          try {
            const p = await me.restore(code)
            if (p) { toast(`שמחים שחזרת, ${p.name}`); if (live && p.restoreCode !== code.trim()) setMade(p.restoreCode); else onDone() } else setErr('לא מצאנו פרופיל עם הקוד הזה בקמפיין.')
          } catch (x) { setErr(x instanceof UncertainError ? 'לא בטוח שהשחזור הושלם. נסו שוב עם אותו קוד.' : errorText(x)) }
          finally { setBusy(false) }
        }}>
          <label className="ui-field"><span className="ui-field__label">קוד שחזור</span><input className="ui-input ui-input--ltr num" value={code} onChange={(e) => setCode(live ? e.target.value.trim() : e.target.value.toUpperCase())} maxLength={live ? 140 : 8} placeholder={live ? 'הדביקו כאן את קוד השחזור' : 'ABC123'} autoComplete="off" spellCheck={false} required /></label>
          {err && <Banner tone="danger">{err}</Banner>}
          <Btn type="submit" size="lg" block busy={busy}>שחזור</Btn>
          <button type="button" className="wz__link" onClick={() => setMode(me.profiles.length ? 'pick' : 'new')}>חזרה</button>
        </form>
      )
  // inline: the same join flow as a card on the quiz's own full screen (a phone that scanned the quiz QR)
  if (inline) return <section className="qj__card" aria-labelledby="qj-t"><h2 id="qj-t">{made ? 'הפרופיל מוכן' : title}</h2>{!made && <p className="qj__sub">{sub}</p>}{body}</section>
  return <Modal open={open} onClose={onClose} title={made ? 'הפרופיל מוכן' : title} sub={made ? undefined : sub} width={460}>{body}</Modal>
}

/** The last page of a campaign: what we did together, who led, and what I did. All from the results already on the page. */
function Results({ c, s, groupRows, me, prizes, onShare, certified, extra }: { /** the organiser signed the results; until then the places may still change */ certified: boolean; /** what still waits for this person: boxes, prizes, tickets */ extra?: ReactNode; c: Campaign; s?: Snapshot; groupRows: { id: string; name: string; color: string; points: number; rank: number; delta: number }[]; me: ReturnType<typeof useParticipant>; prizes: NonNullable<Campaign['prizes']>; onShare: () => void }) {
  const [cert, setCert] = useState(false)
  const [fire, setFire] = useState(0)
  const some = !!s && s.approvedReports + s.approvedPoints > 0
  useEffect(() => { // the celebration belongs to the first visit; afterwards the page is calm
    if (!some) return
    const k = `givemitz:results:${c.id}`
    try { if (localStorage.getItem(k)) return; localStorage.setItem(k, '1') } catch { return }
    const t = setTimeout(() => setFire(1), 500)
    return () => clearTimeout(t)
  }, [c.id, some])
  const byGroup = c.competition === 'group' || c.competition === 'both', byPerson = c.competition === 'personal' || c.competition === 'both'
  const best = Math.max(0, ...groupRows.map((g) => g.points))
  const winners = byGroup && best > 0 ? groupRows.filter((g) => g.points === best) : []
  const deeds = s ? s.goalValue ?? s.approvedReports : null
  const quiet = !!s && !some // ended before anything was counted: no zeros to celebrate, no order between them
  const hit = !!c.goal && deeds !== null && deeds >= c.goal.target
  const people = byPerson && s ? s.people.filter((p) => p.points > 0) : []
  const groupOf = (id?: string) => c.groups.find((g) => g.id === id)
  const mine = me.active && me.approved > 0 ? me.active : null
  const myGroup = groupOf(mine?.groupId)
  const lvl = normalizeLevels(c.levels).reduce((k, l) => (me.approved >= l.at ? l : k))
  return (
    <AvatarsOn.Provider value={false}>
    <div className={`cp cp--results ${tplClass(c.template)}`}>
      <Confetti fire={fire} />
      <header className={`cp__hero ${c.coverUrl ? 'has-cover' : ''}`} style={c.coverUrl ? { ['--cover' as string]: `url("${c.coverUrl}")` } : undefined}>
        {hasScene(c.template) ? <Scene template={c.template} /> : <div className="cp__decor" aria-hidden="true"><i /><i /><i /><i /><i /><i /></div>}
        <div className="container cp__heroin">
          <div className="cp__top"><a href="#" className="cp__brand" aria-label="GiveMitz"><WordMark /></a></div>
          <div className="cp__arena">
            <span className="cp__live"><Flag size={14} /> הקמפיין הסתיים</span>
            <h1 className={c.name.length > 34 ? 'is-long' : undefined}>{c.name}</h1>
            {!quiet && <p className="res__big"><b className="num">{deeds === null ? '–' : <CountNum value={deeds} ms={1600} />}</b><span>{c.goal?.label ?? 'מעשים טובים'} שעשינו יחד</span></p>}
            {!quiet && !hit && c.goal && <p className="cp__desc">מתוך יעד של <span className="num">{num(c.goal.target)}</span> {c.goal.label}</p>}
            {hit && <p className="res__hit"><Trophy size={18} aria-hidden="true" /> הגענו ליעד של <span className="num">{num(c.goal!.target)}</span>!</p>}
            <p className="cp__desc">{quiet ? 'הקמפיין הסתיים לפני שנספרו בו משימות. המעשים הטובים ממשיכים גם בלי לדווח.' : 'תודה לכל מי שלקח חלק. כל אחד מכם הזיז את זה.'}</p>
            {!quiet && <div className="cp__ctas"><button className="cp__go" onClick={onShare}><Share2 size={19} /> לשתף את התוצאות</button></div>}
          </div>
        </div>
      </header>
      <main className="container cp__grid cp__grid--results">
        {mine && (
          <section className="ui-card res__me" aria-labelledby="res-me" style={{ ['--c' as string]: `var(--${myGroup?.color ?? mine.color})` }}>
            <div><small>החלק שלך</small><h2 id="res-me">{mine.name}</h2>{myGroup && <span>{myGroup.name}</span>}</div>
            <p><b className="num"><CountNum value={me.approved} /></b> נקודות</p>
            <Btn variant="dark" onClick={() => setCert(true)}><ScrollText /> התעודה שלי</Btn>
          </section>
        )}
        {mine && extra}
        {!certified && !quiet && byGroup && best > 0 && <Banner tone="info">התוצאות זמניות. הן סופיות אחרי שהמארגנים מסיימים לאשר את הדיווחים ומאשרים אותן.</Banner>}
        {winners.length > 0 && (
          <section className="ui-card cp__fame"><Trophy /><div><small>{certified ? (winners.length > 1 ? 'תיקו במקום הראשון' : 'הקבוצה המנצחת') : winners.length > 1 ? 'תיקו במקום הראשון, בינתיים' : 'מובילה בינתיים'}</small><b>{winners.map((w) => w.name).join(' · ')}</b><span><span className="num">{num(best)}</span> נקודות</span></div></section>
        )}
        {people.length > 0 && <Leaders people={people} groupOf={groupOf} podium named />}
        {!quiet && byGroup && groupRows.length > 1 && <section className="ui-card"><h2 className="ui-card__title" style={{ marginBottom: 16 }}>{certified ? 'הדירוג הסופי' : 'הדירוג בינתיים'}</h2><Leaderboard rows={groupRows} /></section>}
        {!quiet && <section className="ui-card cp__resnums" aria-label="במספרים">
          <div><b className="num">{s ? num(s.participants) : '–'}</b><span>{s?.participants === 1 ? 'משתתף' : 'משתתפים'}</span></div>
          <div><b className="num">{s ? num(s.approvedReports) : '–'}</b><span>{s?.approvedReports === 1 ? 'משימה שהושלמה' : 'משימות שהושלמו'}</span></div>
          <div><b className="num">{s ? num(s.approvedPoints) : '–'}</b><span>נקודות</span></div>
        </section>}
        {!quiet && prizes.length > 0 && <Prizes prizes={prizes} over />}
        <p className="res__end">הדיווח סגור. אם המארגנים יפתחו תקופה נוספת, היא תהיה באותו קישור.</p>
      </main>
      <footer className="cp__foot"><a href="#">נבנה עם <span dir="ltr">GiveMitz</span> · לא מגייסים כסף. עושים טוב.</a> · <a href="#/privacy">פרטיות</a> · <a href="#/accessibility">נגישות</a></footer>
      <Modal open={cert} onClose={() => setCert(false)} title="התעודה שלי" sub="אפשר להוריד, להדפיס או לשלוח למשפחה." width={620}>
        {cert && mine && <Certificate data={{ name: mine.name, campaign: c.name, points: me.approved, level: lvl.name, levelIcon: lvl.icon, group: myGroup?.name, example: c.demo }} fileName={`תעודה - ${mine.name}`} />}
      </Modal>
    </div>
    </AvatarsOn.Provider>
  )
}

/** The owner's "how does it look" bar: scrolls to the add-on on the real page and marks it. Nothing is saved. */
const PEEK_NAME: Record<string, string> = { avatars: 'דמויות ליד השמות', 'daily-challenge': 'אתגר יומי', 'surprise-button': 'כפתור הפתעה יומי', flash: 'משימות בזק', quiz: 'חידונים במשימות', achievements: 'הישגים ותגים', milestones: 'אבני דרך', streak: 'רצף יומי', goals: 'יעדים אישיים וקבוצתיים', 'hall-of-fame': 'היכל תהילה', announcements: 'הודעות מנהל', 'group-alerts': 'התראות על פעילות קבוצות', prizes: 'פרסים', tehillim: 'מבצע תהילים', raffle: 'הגרלה יומית', wheel: 'גלגל מזל' }
/** the quiz join screen: the quiz's own stage, its name and the campaign, and the join card. Nothing else to read. */
function QuizJoin({ c, code, children }: { c: Campaign; code: string; children: ReactNode }) {
  const [title, setTitle] = useState('')
  useEffect(() => { let on = true; quizForCode(code)?.lookup(code).then((l) => { if (on && l) setTitle(l.title) }, () => {}); return () => { on = false } }, [code])
  return (
    <Stage theme="classic" className="qj">
      <main className="qj__main">
        <header className="qj__head">
          <span className="qj__live"><i /> חידון חי</span>
          <h1 className="qj__title">{title || 'חידון'}</h1>
          <p className="qj__camp">{c.name} · קוד <b className="num" dir="ltr">{code}</b></p>
        </header>
        {children}
      </main>
    </Stage>
  )
}

function withMoment(s: Snapshot, peek: string | undefined, c: Campaign): Snapshot {
  if (peek === 'milestones' && c.goal) return { ...s, goalValue: Math.ceil(c.goal.target * 0.75), approvedReports: Math.ceil(c.goal.target * 0.75) }
  if (peek !== 'group-alerts') return s
  const [first, second] = [...s.groups].sort((a, b) => b.points - a.points)
  return second ? { ...s, groups: s.groups.map((g) => (g.id === second.id ? { ...g, points: first.points + 20 } : g)) } : s
}
function PeekBar({ id, c, ready, onSeen }: { id: string; c: Campaign; ready: boolean; onSeen: () => void }) {
  const seen = useRef(onSeen); seen.current = onSeen
  const [found, setFound] = useState<boolean | null>(null)
  useEffect(() => {
    if (!ready) return
    let later: ReturnType<typeof setTimeout> | undefined, t: ReturnType<typeof setTimeout> | undefined, tries = 0
    // some parts load their own data first: look again for a few seconds before saying it is not here
    // the window around the frame uncovers the page only now, already at the add-on
    const here = () => { if (framed()) window.parent.postMessage({ t: 'gm-at' }, location.origin) }
    const find = () => {
      const el = [...document.querySelectorAll<HTMLElement>('[data-peek]')].find((x) => (x.dataset.peek ?? '').split(' ').includes(id) && x.getBoundingClientRect().height > 0)
      if (!el && ++tries < 32) { t = setTimeout(find, 100); return }
      setFound(!!el)
      if (!el) { here(); return }
      el.classList.add('is-peek')
      later = setTimeout(() => seen.current(), 2200)
      const aim = (n: number) => {
        el.scrollIntoView({ behavior: 'instant', block: el.getBoundingClientRect().height > innerHeight * 0.6 ? 'start' : 'center' })
        // what loads above it moves it: put it back in place while the page is still covered, then once more
        if (n < 4) t = setTimeout(() => { const b = el.getBoundingClientRect(); if (n < 2 || b.top < 40 || b.top > innerHeight * 0.7) aim(n + 1); if (n === 2) here() }, n < 2 ? 90 : 700)
      }
      aim(0)
    }
    find()
    return () => { clearTimeout(t); clearTimeout(later) }
  }, [id, ready])
  if (framed()) return null // the window around the frame already says what this is
  const back = `#/dashboard/${c.id}/features`
  return (
    <div className="cp__peek" role="status">
      <span>👁 <b>{PEEK_NAME[id] ?? 'תוספת'}</b>: {found === false ? 'מופיע למשתתף אחרי שנכנס עם השם שלו, או אחרי הדיווחים הראשונים.' : 'כך זה נראה בדף הקמפיין. רק אתם רואים את התצוגה הזאת, שום דבר לא נשמר.'}</span>
      <a className="ui-btn ui-btn--dark ui-btn--sm" href={back}>חזרה לתוספות</a>
    </div>
  )
}

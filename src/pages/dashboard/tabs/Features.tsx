import { useCallback, useEffect, useLayoutEffect, useState } from 'react'
import './features-find.css'
import { Flame, Award, Bell, CalendarDays, Crown, Dices, Flag, Gift, ArrowRight, Lightbulb, Lock, Medal, Megaphone, Sparkles, Target, Ticket, Trophy, Zap, Clock3, WifiOff, RefreshCw, Star, Store } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { api } from '../../../api'
import { errorText } from '../../../lib/errors'
import type { FeatureId, FeatureState } from '../../../domain/app'
import { Badge, Skel, Toggle, useToast, Btn, Empty, DemoBadge } from '../../../components/ui/kit'
import { useDash } from '../ctx'
import { capsOf, modulesOf, withModules } from '../../../domain/modules'
import { modulesFor } from '../../../api/modules'
import { PeekButton, type PeekId } from '../../../features/peek/FeaturePeek'
import { moduleErrorText } from '../../../components/campaign/modules'
import { ownerShopFor, RewardShopModal, SHOP_RANK_NOTE } from '../parts/RewardShop'
import { BoxesFeatureCard, CatchFeatureCard } from '../../../features/boxes' // ws-boxes
import { RaffleFeatureCard } from '../../../features/raffle/RaffleCard'
import { WheelFeatureCard } from '../../../features/wheel/Wheel'
import { extrasFor } from '../../../api/extras'
import { TehillimFeatureCard } from '../../../features/tehillim/TehillimCard'
import { raffleDrawsFor } from '../../../api/raffleDraws'
import { RaffleDrawsOwner } from '../../../features/raffle/RaffleDrawsOwner'
import { liveBoxesAccepted } from '../../../api/boxes'
import { AddonReports, type AddonKey, type AddonReport } from '../../../features/addons/report'
import { BookOpen, ChevronDown } from 'lucide-react'
import { SubTabs } from '../../../components/ui/kit'
import { operatorView } from '../../../api/operatorView'
// ---- ws-participant ----
import { AdvancedTasksCard, DoubleHourCard, ProofPolicyCard } from '../../../features/participant/OwnerCards'
import { dailyChallengeWarning } from '../../../domain/dailyChallenge'

/** R54 modules that are not module flags on the server: they open only from the owner record's capabilities. */
const PER_TASK: FeatureId[] = ['flash', 'quiz']
/** add-ons that have a visible part on the campaign page: one click opens the real page there (?peek=<id>) */
const PEEKABLE: FeatureId[] = ['avatars', 'daily-challenge', 'surprise-button', 'flash', 'quiz', 'achievements', 'milestones', 'streak', 'goals', 'hall-of-fame', 'announcements', 'group-alerts', 'prizes']

type Meta = { t: string; d: string; icon: LucideIcon; c: string; pv: string }
const META: Record<FeatureId, Meta> = {
  avatars: { t: 'דמויות במקום אותיות', d: 'כל משתתף מקבל דמות קטנה ליד השם ברשימות ובעדכונים. כבוי = בלי תמונה ובלי אות.', icon: Sparkles, c: 'sky', pv: 'דמות ליד כל שם' },
  'daily-challenge': { t: 'אתגר יומי', d: 'משימה אחת מודגשת שמתחלפת כל יום, עם נקודות כפולות.', icon: CalendarDays, c: 'sky', pv: 'אתגר היום: 3 פרקים לפני השינה · x2' },
  'surprise-button': { t: 'כפתור הפתעה יומי', d: 'פעם ביום כל משתתף פותח הפתעה: בונוס, משימת בזק או מילה טובה.', icon: Gift, c: 'coral', pv: '🎁 הפתעה יומית' },
  bonus: { t: 'בונוס אישי', d: 'נקודות נוספות (או תיקון) למשתתף, על ידי המארגנים, עם סיבה שנשמרת ביומן.', icon: Sparkles, c: 'sun', pv: '+50 ליוסי · על הגעה לפעולה' },
  flash: { t: 'משימות בזק', d: 'משימה שפתוחה לזמן קצר, עם שעון עצר. מי שמספיק בזמן מקבל את הנקודות.', icon: Zap, c: 'sun', pv: '⚡ 00:14:32 נשארו' },
  quiz: { t: 'חידונים', d: 'שאלה עם תשובה נכונה. מי שצודק מקבל את הנקודות מיד.', icon: Lightbulb, c: 'sun', pv: 'מי בנה את המשכן?' },
  achievements: { t: 'הישגים ותגים', d: 'תגים אישיים על רצף, כמות וגיוון. ניתנים לבד.', icon: Medal, c: 'spark', pv: '🏅 רצף 3 ימים' },
  milestones: { t: 'אבני דרך', d: 'רגע חגיגה כשהקמפיין עובר 25%, 50%, 75% ו-100% מהיעד.', icon: Flag, c: 'spark', pv: '🎉 עברנו חצי מהיעד!' },
  streak: { t: 'רצף יומי', d: 'כל משתתף רואה כמה ימים ברצף הוא עושה טוב. רק לעצמו, לא בדירוג.', icon: Flame, c: 'coral', pv: '🔥 3 ימים ברצף' },
  goals: { t: 'יעדים אישיים וקבוצתיים', d: 'כל משתתף יכול להציב לעצמו יעד אישי, וכל קבוצה רואה כמה נשאר לה עד היעד שלה.', icon: Target, c: 'sky', pv: 'ארזים: עוד 120 לבונוס' },
  'hall-of-fame': { t: 'היכל תהילה', d: 'מציג את המובילים של היום ושל כל הקמפיין.', icon: Crown, c: 'sun', pv: '👑 יוסף מ. מוביל היום' },
  announcements: { t: 'הודעות מנהל', d: 'הודעה בראש דף הקמפיין. עורכים אותה בלשונית הסקירה.', icon: Megaphone, c: 'ink-3', pv: 'מחר בשמונה: פעולה מיוחדת' },
  'group-alerts': { t: 'התראות על פעילות קבוצות', d: 'עדכון קצר כשקבוצה עוקפת אחרת או מגיעה ליעד.', icon: Bell, c: 'coral', pv: 'התמרים עקפו את הזיתים!' },
  prizes: { t: 'פרסים', d: 'מציגים מה מחכה למנצחים. החלוקה עצמה אצלכם.', icon: Trophy, c: 'coral', pv: 'פרס לקבוצה המנצחת: פיצה' },
  'raffle-tickets': { t: 'כרטיסי הגרלה', d: 'כל משימה מזכה בכרטיס.', icon: Ticket, c: 'sky', pv: '3 כרטיסים' },
  wheel: { t: 'גלגל מזל', d: 'סיבוב יומי עם פרסים קטנים.', icon: Dices, c: 'coral', pv: '' },
  draw: { t: 'הגרלות', d: 'הגרלה בין המשתתפים בסוף הקמפיין.', icon: Award, c: 'sun', pv: '' },
}
type BigKey = 'boxes' | 'catch' | 'tehillim' | 'raffle' | 'wheel'
const BIGS: BigKey[] = ['boxes', 'catch', 'tehillim', 'raffle', 'wheel']
const isBig = (k: string): k is BigKey => (BIGS as string[]).includes(k)
const BIG_LABEL: Record<BigKey, string> = { boxes: 'קופסאות הפתעה', catch: 'תפיסה יומית', tehillim: 'מבצע תהילים', raffle: 'הגרלות', wheel: 'גלגל מזל' }
const BIG_ANCHOR: Record<BigKey, (c: { demo: boolean }, draws: boolean) => string> = { boxes: () => 'ft-boxes', catch: () => 'ft-catch', tehillim: () => 'ft-th', raffle: (c, d) => (c.demo || !d ? 'ft-raffle' : 'ft-draws'), wheel: () => 'ft-wheel' }
/** What to start with, by the kind of group running the campaign (first three that are usable here are shown). */
const REC: Record<string, (FeatureId | BigKey)[]> = {
  school: ['raffle', 'achievements', 'daily-challenge', 'streak', 'milestones'],
  youth: ['raffle', 'daily-challenge', 'group-alerts', 'hall-of-fame', 'boxes'],
  community: ['tehillim', 'milestones', 'announcements', 'goals', 'raffle'],
  nonprofit: ['milestones', 'goals', 'announcements', 'hall-of-fame'],
  family: ['streak', 'wheel', 'goals', 'prizes', 'achievements'],
  other: ['daily-challenge', 'milestones', 'raffle', 'achievements'],
}
const REC_LEAD: Record<string, string> = {
  school: 'לכיתה ולבית ספר כדאי להתחיל מאלה.', youth: 'לסניף ולתנועת נוער כדאי להתחיל מאלה.', community: 'לקהילה כדאי להתחיל מאלה.',
  nonprofit: 'לארגון ולעמותה כדאי להתחיל מאלה.', family: 'למשפחה כדאי להתחיל מאלה.', other: 'כדאי להתחיל מאלה.',
}
/** why it is worth adding: one line, said next to the recommendation */
const WHY: Partial<Record<FeatureId | BigKey, string>> = {
  raffle: 'כל דיווח מקרב לפרס, ולכן גם מי שלא מוביל ממשיך לדווח.',
  'daily-challenge': 'נותן סיבה לחזור כל יום: משימה אחת שווה כפול.',
  'group-alerts': 'כשקבוצה עוקפת קבוצה כולם שומעים, והתחרות מתעוררת.',
  'hall-of-fame': 'מי שמוביל מקבל במה, ואחרים רוצים להגיע לשם.',
  milestones: 'חוגגים ברבע, בחצי ובסוף. זה מחזיק את ההתלהבות באמצע.',
  achievements: 'תג אישי לכל אחד, גם למי שלא בראש הטבלה.',
  streak: 'מי שהתחיל רצף לא רוצה לשבור אותו, ומדווח גם מחר.',
  goals: 'כל אחד וכל קבוצה רואים כמה נשאר להם.',
  announcements: 'מילה שלכם בראש הדף, כשרוצים לדחוף או לעדכן.',
  tehillim: 'כשיש מטרה של תפילה: כל אחד לוקח פרק והספר מתמלא יחד.',
  boxes: 'הפתעה שנפתחת אחרי דיווח, ומשמחת במיוחד את הצעירים.',
  wheel: 'סיבוב אחד ביום, סיבה קטנה להיכנס שוב.',
  prizes: 'כשיודעים מה מחכה בסוף, משקיעים יותר.',
}
const Star1 = () => <span className="ft__star"><Star size={13} aria-hidden="true" /> מומלץ</span>
/** What every campaign needs, whoever runs it. */
const BASE: FeatureId[] = ['milestones', 'achievements', 'announcements', 'group-alerts']
/** Everything else stands closed, by subject; one tap opens a subject and the rest of the list moves down. */
type Group = { t: string; d: string; icon: LucideIcon; c: string; ids: FeatureId[]; bigs: BigKey[]; words?: string }
const GROUPS: Group[] = [
  { t: 'הגרלות ופרסים', d: 'מה מחכה למי שמשתתף', icon: Ticket, c: 'sun', ids: ['prizes'], bigs: ['raffle', 'wheel'] },
  { t: 'קופסאות והפתעות', d: 'משהו לפתוח אחרי דיווח', icon: Gift, c: 'coral', ids: ['surprise-button'], bigs: ['boxes', 'catch'] },
  { t: 'אתגרים ומשחק', d: 'סיבה להיכנס גם היום', icon: Zap, c: 'sky', ids: ['daily-challenge', 'flash', 'quiz', 'bonus'], bigs: [], words: 'שעת כפל תמונה הוכחה' },
  { t: 'הישגים ויעדים', d: 'כל אחד מתקדם גם מול עצמו', icon: Medal, c: 'spark', ids: ['achievements', 'streak', 'milestones', 'goals', 'hall-of-fame'], bigs: [] },
  { t: 'תהילים יחד', d: 'כל אחד לוקח פרק והספר מתמלא', icon: BookOpen, c: 'sky', ids: [], bigs: ['tehillim'] },
  { t: 'הודעות ועדכונים', d: 'מה כולם רואים בראש הדף', icon: Megaphone, c: 'spark', ids: ['announcements', 'group-alerts'], bigs: [] },
]

export function FeaturesTab() {
  const { c, setC, go, save } = useDash()
  const draws = raffleDrawsFor(c) // real daily/final draws (live, accepted)
  const extrasOn = !!extrasFor(c) // R73/R74 live (server applied + build accepted 'extras')
  // in a real campaign the raffle cards stay visible and locked until the server supports them (the demo has the working raffle card)
  const groups = c.demo ? GROUPS : GROUPS.map((g) => (g.t === 'הגרלות ופרסים' ? { ...g, ids: [...g.ids, 'raffle-tickets', 'draw'] as FeatureId[] } : g))
  const caps = capsOf(c)
  const mods = modulesFor(c)
  const [dcBusy, setDcBusy] = useState(false)
  // Live daily challenge: its own server switch (admin-set-daily-challenge). Demo: the local feature toggle.
  const liveDaily = !c.demo && caps?.dailyChallenge === true && !!mods
  const setDaily = async (v: boolean) => {
    if (!mods) return
    setDcBusy(true)
    try {
      const r = await mods.setDailyChallenge(c.id, v)
      setC(withModules(c, { dailyChallengeOn: r.on }))
      toast(r.on ? 'האתגר היומי הופעל' : 'האתגר היומי כובה', 'info')
    } catch (x) { toast(moduleErrorText(x), 'err') } finally { setDcBusy(false) }
  }
  const toast = useToast()
  const [list, setList] = useState<FeatureState[] | null>(null)
  const [busy, setBusy] = useState<FeatureId | null>(null)
  const [failed, setFailed] = useState(false)
  const [tick, setTick] = useState(0)
  const [shopOpen, setShopOpen] = useState(false)
  // R84: the operator's recommendation for this kind of organization; until it arrives (or where it is not connected) the built-in list is used
  const [serverRec, setServerRec] = useState<string[] | null>(null)
  useEffect(() => {
    const ov = c.demo ? null : operatorView()
    if (!ov) return
    let live = true
    ov.kindFor(c.id).then((r) => live && setServerRec(r.addons), () => {})
    return () => { live = false }
  }, [c.id, c.demo])
  const shopMgr = ownerShopFor(c)
  useEffect(() => { let live = true; setFailed(false); api.features.list(c.id).then((l) => live && setList(l), () => live && setFailed(true)); return () => { live = false } }, [c.id, tick])
  const set = async (id: FeatureId, v: boolean) => {
    setBusy(id)
    const before = list?.find((f) => f.id === id)
    setList((l) => l!.map((f) => (f.id === id ? { ...f, enabled: v } : f)))
    try {
      const f = await api.features.set(c.id, id, v)
      setList((l) => l!.map((x) => (x.id === id ? f : x)))
      toast((f.enabled ? `${META[id].t} הופעל` : `${META[id].t} כובה`) + (c.demo || c.state !== 'active' ? '' : '. אצל המשתתפים זה יתעדכן תוך כ-5 דקות.'), 'info')
    } catch (x) {
      // ws-infra: the switch goes back to what it was; the server is the truth (re-read it, an uncertain write may have landed).
      if (before) setList((l) => l!.map((f) => (f.id === id ? before : f)))
      toast(errorText(x), 'err')
      api.features.list(c.id).then((l) => setList(l), () => { /* keep the restored state */ })
    } finally { setBusy(null) }
  }
  const hit = (id: string) => !q.trim() || `${META[id as keyof typeof META]?.t ?? ''} ${META[id as keyof typeof META]?.d ?? ''}`.includes(q.trim())
  const extraHit = (w: string) => !q.trim() || w.includes(q.trim())
  const [reports, setReports] = useState<Partial<Record<AddonKey, AddonReport>>>({})
  const onReport = useCallback((r: AddonReport) => setReports((m) => (m[r.key] && JSON.stringify(m[r.key]) === JSON.stringify(r) ? m : { ...m, [r.key]: r })), [])
  const [mode, setMode] = useState<'active' | 'add' | null>(null)
  const [q, setQ] = useState('')
  // straight to the target: where the list was not on screen it opens already there, before it is painted
  const [target, setTarget] = useState<string | null>(null)
  const jump = (id: string) => { setMode('add'); setTarget(id) }
  // Raffles are managed on a page of their own inside the tab. The cards stay mounted and only the rest is hidden.
  const [page, setPage] = useState<BigKey | null>(null)
  const manage = (k: BigKey) => { if (k !== 'raffle') { jump(BIG_ANCHOR[k](c, !!draws)); return } setMode('add'); setQ(''); setPage(k); window.scrollTo(0, 0) }
  useLayoutEffect(() => { if (!target) return; const el = document.getElementById(target), acc = el?.closest('details'); if (acc) acc.open = true; el?.scrollIntoView({ behavior: 'instant', block: 'start' }); setTarget(null) }, [target])
  // ---- recommended for this kind of campaign: the first three that can really be used here ----
  const usableBig = (k: BigKey) => k === 'raffle' ? c.demo || !!draws || extrasOn : k === 'wheel' || k === 'tehillim' ? c.demo || extrasOn : c.demo || liveBoxesAccepted()
  const usableFlag = (id: FeatureId) => {
    const f0 = list?.find((x) => x.id === id)
    if (!f0 || f0.legalApproved === false || f0.available === false) return false
    if (id === 'daily-challenge') return caps?.dailyChallenge === true || c.demo
    if (id === 'surprise-button') return c.demo
    return !PER_TASK.includes(id) && id !== 'bonus'
  }
  const recList = (serverRec ?? REC[c.orgKind] ?? REC.other) as (FeatureId | BigKey)[]
  const base = BASE.filter((id) => !(c.competition === 'none' && id === 'group-alerts') && usableFlag(id))
  const recAll = recList.filter((k) => k in BIG_LABEL || k in META).filter((k) => !base.includes(k as FeatureId)).filter((k) => !(c.competition === 'none' && (k === 'group-alerts' || k === 'hall-of-fame')))
    .filter((k) => (isBig(k) ? usableBig(k) : usableFlag(k as FeatureId))).slice(0, serverRec ? 6 : 3)
  const recIds = recAll.filter((k): k is FeatureId => !isBig(k))
  // everything is on the page; what suits this kind of campaign gets a star and comes first in its group
  const starFirst = <T extends string>(ids: T[]) => [...ids].sort((x, y) => Number(recAll.includes(y as FeatureId)) - Number(recAll.includes(x as FeatureId)))
  // ---- one feature card ----
  const dcWarn = dailyChallengeWarning(c.tasks)
  const card = (id: FeatureId) => {
              const m = META[id]; const f0 = list?.find((x) => x.id === id); const locked = f0?.legalApproved === false
              // daily-challenge / flash / quiz: available only when the server's capabilities say so (demo: the demo set)
              const capOk = id === 'daily-challenge' ? caps?.dailyChallenge === true : id === 'flash' ? caps?.flashTasks === true : id === 'quiz' ? caps?.quiz === true : null
              const f = id === 'daily-challenge' && liveDaily ? { id, enabled: modulesOf(c)?.dailyChallengeOn === true } : f0
              const soon = capOk === null ? f0?.available === false && !locked : !capOk && !locked
              const perTask = PER_TASK.includes(id) && capOk === true
              // ws-participant: 'bonus' is not a module: the personal bonus is the server's audited correction (People tab).
              // 'surprise-button' in a live campaign: the server keeps that module locked with the raffles (it is a raffle ticket).
              const isBonus = id === 'bonus', surpriseLocked = id === 'surprise-button' && !c.demo
              const I = m.icon
              return (
                <article key={id} id={`ftc-${id}`} className={`ui-card ft ${f?.enabled ? 'is-on' : ''} ${locked || soon ? 'is-locked' : ''}`} style={{ ['--c' as string]: `var(--${m.c})` }}>
                  <div className="ft__top">
                    <span className="ft__ico" aria-hidden="true"><I /></span>
                    {!list ? <Skel w={44} h={26} r={99} /> : surpriseLocked ? <Badge><Lock size={12} /> נעול</Badge> : isBonus ? <Badge tone="spark">זמין</Badge> : locked ? <Badge><Lock size={12} /> ממתין לאישור</Badge> : soon ? <Badge><Clock3 size={12} /> בקרוב</Badge>
                      : perTask ? <Badge tone="spark">זמין</Badge>
                      : id === 'daily-challenge' && liveDaily ? <Toggle checked={!!f?.enabled} disabled={dcBusy} label={m.t} onChange={setDaily} />
                      : <Toggle checked={!!f?.enabled} disabled={busy === id} label={m.t} onChange={(v) => set(id, v)} />}
                  </div>
                  <div className="ft__t"><h3>{m.t}</h3>{recIds.includes(id) && <Star1 />}</div>
                  <p>{m.d}</p>
                  {id === 'daily-challenge' && !soon && !locked && (dcWarn ? <p className="ft__note" role="note"><b>שימו לב:</b> {dcWarn}</p> : <p className="ft__note">האתגר מתחלף כל יום בין המשימות המיוחדות (⭐). מסמנים משימה כמיוחדת בעריכת המשימה.</p>)}
                  {perTask && <Btn size="sm" variant="ghost" onClick={() => go('tasks')}>מגדירים בכל משימה (✨)</Btn>}
                  {isBonus && <><p className="ft__note">הבונוס ניתן למשתתף אחד בכל פעם, לא לקבוצה שלמה.</p><Btn size="sm" variant="ghost" onClick={() => go('people')}>נותנים בלשונית המשתתפים</Btn></>}
                  {surpriseLocked && <p className="ft__note">ההפתעה היומית היא כרטיס להגרלה, ולכן היא נפתחת יחד עם ההגרלות. במקומה אפשר להפעיל את האתגר היומי.</p>}
                  {m.pv && !PEEKABLE.includes(id) && !locked && !soon && !perTask && !surpriseLocked && <div className="ft__pv" role="group" aria-label="תצוגה מקדימה"><small>בדף הקמפיין:</small><span>{m.pv}</span></div>}
                  {PEEKABLE.includes(id) && !locked && !soon && <PeekButton id={id as PeekId} c={c} />}
                </article>
              )
  }
  if (failed && !list) return <Empty alert icon={<WifiOff />} title="לא הצלחנו לטעון את היכולות" action={<Btn variant="dark" onClick={() => setTick((t) => t + 1)}><RefreshCw /> לנסות שוב</Btn>}>בדקו את החיבור ונסו שוב. שום הגדרה לא השתנתה.</Empty>

  // ---- the big cards (their own sections), by key; rendered once ----
  const BIG: Record<BigKey, { words: string; el: React.ReactNode }> = {
    boxes: { words: 'קופסאות הפתעה', el: <BoxesFeatureCard c={c} /> },
    catch: { words: 'תפיסה יומית', el: <CatchFeatureCard c={c} /> },
    tehillim: { words: 'תהילים קריאה פרק קראתי ספר', el: <TehillimFeatureCard c={c} /> },
    raffle: { words: 'הגרלות גלגל מזל כרטיסים הגרלה יומית סופית תקנון', el: <><RaffleFeatureCard c={c} />{draws && <RaffleDrawsOwner c={c} r={draws} save={save} />}</> },
    wheel: { words: 'גלגל מזל סיבוב יומי', el: <WheelFeatureCard c={c} /> },
  }

  // ---- "פועלות אצלי": every add-on that is on, one short row each (flags from the server list, big add-ons from their reports) ----
  const activeFlags = (list ?? []).filter((f) => META[f.id] && (f.id === 'daily-challenge' && liveDaily ? modulesOf(c)?.dailyChallengeOn === true : f.enabled))
  const activeBig = (Object.values(reports) as AddonReport[]).filter((r) => r.on)
  const activeCount = activeFlags.length + activeBig.length
  const view = mode ?? 'add'
  const isOn = (k: FeatureId | BigKey) => isBig(k) ? !!reports[k as AddonKey]?.on : activeFlags.some((f) => f.id === k)
  const BIG_ICON: Record<AddonKey, LucideIcon> = { boxes: Gift, tehillim: BookOpen, raffle: Ticket, wheel: Dices }
  const BIG_C: Record<AddonKey, string> = { boxes: 'coral', tehillim: 'sky', raffle: 'sun', wheel: 'coral' }

  /** one add-on in a short list: what it is, why, and one thing to press */
  const row = (k: FeatureId | BigKey) => {
    const on = isOn(k), big = isBig(k)
    const name = big ? BIG_LABEL[k] : META[k as FeatureId].t
    const I = big ? (k === 'catch' ? Gift : BIG_ICON[k as AddonKey]) : META[k as FeatureId].icon
    return (
      <li key={k} className={on ? 'is-on' : ''}>
        <span className="ft__recico" aria-hidden="true"><I /></span>
        <span className="ft__rect"><b>{name}</b><small>{WHY[k] ?? (big ? '' : META[k as FeatureId].d)}</small></span>
        {big ? <Btn size="sm" variant={on ? 'ghost' : 'dark'} aria-label={`${on ? 'ניהול' : 'להגדרה'}: ${name}`} onClick={() => manage(k as BigKey)}>{on ? 'ניהול' : 'להגדרה'}</Btn>
          : <Toggle checked={on} label={name} disabled={busy === k || (k === 'daily-challenge' && dcBusy)} onChange={(v) => (k === 'daily-challenge' && liveDaily ? setDaily(v) : set(k as FeatureId, v))} />}
      </li>
    )
  }

  return (
    <AddonReports onReport={onReport}>
    <div className="ui-stack">
      {page && <div className="ft__back"><Btn size="sm" variant="ghost" onClick={() => { setPage(null); setMode(null) }}><ArrowRight size={16} aria-hidden="true" /> חזרה לכל התוספות</Btn></div>}
      {!page && <SubTabs label="תוספות" value={view} onChange={(v) => setMode(v)} items={[{ id: 'add', label: 'כל התוספות' }, { id: 'active', label: `פועלות אצלי${list ? ` (${activeCount})` : ''}` }]} />}
      {!page && view === 'add' && !list && <><Skel h={180} /><Skel h={180} /></>}
      {!page && view === 'add' && list && !q && (
        <div className="ft__top2">
          {base.length > 0 && (
            <section className="ft__rec" aria-labelledby="ft-base">
              <h2 id="ft-base">הבסיס של כל קמפיין</h2>
              <p>עם אלה כל קמפיין מרגיש חי. מדליקים ושוכחים.</p>
              <ul>{base.map(row)}</ul>
            </section>
          )}
          {recAll.length > 0 && (
            <section className="ft__rec ft__rec--you" aria-labelledby="ft-rec">
              <h2 id="ft-rec">מתאים במיוחד לכם</h2>
              <p>{REC_LEAD[c.orgKind] ?? REC_LEAD.other} אחת או שתיים מספיקות.</p>
              <ul>{recAll.map(row)}</ul>
            </section>
          )}
        </div>
      )}
      {!page && view === 'active' && (
        <section className="ft__mine" aria-label="תוספות שפועלות בקמפיין">
          {!list ? <><Skel h={60} /><Skel h={60} /></> : activeCount === 0 ? (
            <Empty icon={<Sparkles />} title="עוד לא הפעלתם תוספות" action={<Btn variant="dark" onClick={() => setMode('add')}>לכל התוספות</Btn>}>הקמפיין עובד מצוין גם בלי תוספות. כשתרצו לגוון, יש כאן כמה מומלצות לסוג הקמפיין שלכם.</Empty>
          ) : (
            <>
              {activeCount > 8 && <p className="ft__many">פועלות {activeCount} תוספות. משתתפים מתמקדים יותר כשיש פחות, אז כדאי לכבות את מה שלא באמת בשימוש.</p>}
              <ul className="ft__rows">
                {activeBig.map((r) => { const I = BIG_ICON[r.key]; return (
                  <li key={r.key} className="ft__row2" style={{ ['--c' as string]: `var(--${BIG_C[r.key]})` }}>
                    <span className="ft__ico" aria-hidden="true"><I /></span>
                    <span className="ft__rowt"><b>{BIG_LABEL[r.key]}</b>{r.status && <small className={r.todo ? 'is-todo' : ''}>{r.status}</small>}</span>
                    <Btn size="sm" variant={r.todo ? 'dark' : 'ghost'} onClick={() => manage(r.key as BigKey)}>ניהול</Btn>
                  </li>) })}
                {activeFlags.map((f) => { const m = META[f.id]; const I = m.icon; const fixed = f.id === 'daily-challenge' && liveDaily; return (
                  <li key={f.id} className="ft__row2" style={{ ['--c' as string]: `var(--${m.c})` }}>
                    <span className="ft__ico" aria-hidden="true"><I /></span>
                    <span className="ft__rowt"><b>{m.t}</b><small className="ft__clamp">{m.d}</small></span>
                    {fixed ? <Toggle checked label={m.t} disabled={dcBusy} onChange={setDaily} /> : <Toggle checked label={`${m.t} פעיל`} disabled={busy === f.id} onChange={(v) => set(f.id, v)} />}
                  </li>) })}
              </ul>
              <p className="ft__note">כיבוי מסתיר את התוספת מדף הקמפיין. נקודות ונתונים שכבר נצברו נשמרים.</p>
            </>
          )}
        </section>
      )}
      <div className={`ui-stack${view !== 'add' ? ' ft__off' : ''}`}>
      <div className="ft__find" role="search" hidden={!!page}>
        <h2 className="ft__more">רוצים לגוון? יש עוד</h2>
        <input className="ui-input" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="חיפוש: למשל קופסה, פרס, תהילים" aria-label="חיפוש יכולת" />
      </div>

      <div className="ft__accs">
          {groups.map((g) => {
            const here = !!page && g.bigs.includes(page), found = g.ids.some(hit) || g.bigs.some((k) => extraHit(BIG[k].words)) || extraHit(g.words ?? g.t)
            const n = g.ids.filter(isOn).length + g.bigs.filter(isOn).length
            return (
              <details key={g.t} className={`ft__acc${here ? ' is-page' : ''}`} hidden={page ? !here : !!q.trim() && !found} open={here || !!q.trim() || undefined}>
                <summary><span className="ft__ico" style={{ ['--c' as string]: `var(--${g.c})` }} aria-hidden="true"><g.icon /></span><span className="ft__acct"><b>{g.t}</b><small>{g.d}</small></span>{n > 0 && <Badge tone="spark">{n === 1 ? 'אחת פועלת' : `${n} פועלות`}</Badge>}<ChevronDown className="ft__chev" aria-hidden="true" /></summary>
                <div className="ft__accb">
                  {g.ids.length > 0 && <div className="ft__grid" hidden={!!page}>
                    {starFirst(g.ids.filter((id) => hit(id) || extraHit(g.words ?? ''))).map(card)}
                    {g.t === 'אתגרים ומשחק' && <><AdvancedTasksCard c={c} onOpenTasks={() => go('tasks')} /><DoubleHourCard onOpen={() => go('overview')} /><ProofPolicyCard c={c} /></>}
                  </div>}
                  {starFirst(g.bigs).map((k) => <div key={k} hidden={page ? k !== page : !extraHit(BIG[k].words)}>{BIG[k].el}</div>)}
                </div>
              </details>
            )
          })}
          <details className="ft__acc" hidden={!!page || !!q.trim()}>
            <summary><span className="ft__ico" style={{ ['--c' as string]: 'var(--sun)' }} aria-hidden="true"><Store /></span><span className="ft__acct"><b>{shopMgr ? 'חנות פרסים' : 'בדרך אלינו'}</b><small>{shopMgr ? 'קונים פרסים בנקודות שצברו' : 'יופיעו כאן לבד כשיהיו מוכנות'}</small></span><ChevronDown className="ft__chev" aria-hidden="true" /></summary>
            <div className="ft__accb">
            <div className="ft__grid">
              {NEXT.filter((n) => !((c.demo || extrasOn) && n.t === 'גלגל מזל')).map((n) => {
                // Reward shop: the server reports whether this deployment has it (capabilities.reward_shop) and whether it
                // is on for this campaign; the owner screen opens only when the adapter also has the owner calls (D5).
                const isShop = n.t === 'חנות פרסים'
                const mgr = isShop ? shopMgr : null
                const shop = isShop && !c.demo && caps?.rewardShop === true ? modulesOf(c)?.rewardShop : undefined
                const open = !!mgr || shop !== undefined
                return (
                  <article key={n.t} className={`ui-card ft ${!open ? 'is-locked' : shop ? 'is-on' : ''}`} style={{ ['--c' as string]: `var(--${n.c})` }}>
                    <div className="ft__top"><span className="ft__ico" aria-hidden="true"><n.icon /></span>{c.demo && mgr ? <DemoBadge /> : shop === undefined ? <Badge><Clock3 size={12} /> בקרוב</Badge> : <Badge tone={shop ? 'spark' : 'neutral'}>{shop ? 'פתוחה בקמפיין' : 'סגורה'}</Badge>}</div>
                    <h3>{n.t}</h3>
                    <p>{n.d}</p>
                    {open && <p className="ft__note">{SHOP_RANK_NOTE}</p>}
                    {mgr ? <Btn size="sm" variant="ghost" onClick={() => setShopOpen(true)}><Store size={15} /> ניהול החנות: פריטים והזמנות</Btn>
                      : shop !== undefined && <p className="ft__note">ניהול הפריטים וההזמנות עוד לא פתוח.</p>}
                  </article>
                )
              })}
            </div>
            </div>
          </details>
      </div>
      </div>
      {shopOpen && <RewardShopModal onClose={() => setShopOpen(false)} />}
    </div>
    </AddonReports>
  )
}

const NEXT = [
  { t: 'חנות פרסים', d: 'המשתתפים "קונים" פרסים בנקודות שצברו, בלי שזה מוריד אותם בדירוג.', icon: Store, c: 'coral' },
  { t: 'גלגל מזל', d: 'משחק נפרד: כל משתתף מסובב פעם ביום וזוכה בנקודות או בפרס קטן.', icon: Dices, c: 'sky' },
] as const

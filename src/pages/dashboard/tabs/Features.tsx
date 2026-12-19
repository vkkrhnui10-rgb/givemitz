import { useEffect, useState } from 'react'
import './features-find.css'
import { Flame, Award, Bell, CalendarDays, Crown, Dices, Flag, Gift, Lightbulb, Lock, Medal, Megaphone, Sparkles, Target, Ticket, Trophy, Zap, Clock3, WifiOff, RefreshCw, Timer, Store } from 'lucide-react'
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
import { AddonsHead } from '../../../features/addons/AddonsHead' // add-ons center
// ---- ws-participant ----
import { AdvancedTasksCard, DoubleHourCard, ProofPolicyCard } from '../../../features/participant/OwnerCards'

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
  flash: { t: 'משימות בזק', d: 'משימה עם שעון עצר. מי שמספיק בזמן מקבל יותר.', icon: Zap, c: 'sun', pv: '⚡ 00:14:32 נשארו' },
  quiz: { t: 'חידונים', d: 'שאלות עם תשובה נכונה, נבדקות בשרת.', icon: Lightbulb, c: 'sun', pv: 'מי בנה את המשכן?' },
  achievements: { t: 'הישגים ותגים', d: 'תגים אישיים על רצף, כמות וגיוון. מגיעים מהשרת.', icon: Medal, c: 'spark', pv: '🏅 רצף 3 ימים' },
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
const GROUPS: { t: string; ids: FeatureId[] }[] = [
  { t: 'אתגרים ומשחק', ids: ['daily-challenge', 'surprise-button', 'flash', 'quiz', 'bonus'] },
  { t: 'הישגים ויעדים', ids: ['achievements', 'streak', 'milestones', 'goals', 'hall-of-fame'] },
  { t: 'תקשורת', ids: ['announcements', 'group-alerts'] },
  { t: 'פרסים', ids: ['prizes'] },
]

export function FeaturesTab() {
  const { c, setC, go, save } = useDash()
  const draws = raffleDrawsFor(c) // real daily/final draws (live, accepted)
  const extrasOn = !!extrasFor(c) // R73/R74 live (server applied + build accepted 'extras')
  // in a real campaign the raffle cards stay visible and locked until the server supports them (the demo has the working raffle card)
  const groups = c.demo ? GROUPS : GROUPS.map((g) => (g.t === 'פרסים' ? { ...g, ids: [...g.ids, 'raffle-tickets', 'draw'] as FeatureId[] } : g))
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
  const shopMgr = ownerShopFor(c)
  useEffect(() => { let live = true; setFailed(false); api.features.list(c.id).then((l) => live && setList(l), () => live && setFailed(true)); return () => { live = false } }, [c.id, tick])
  const set = async (id: FeatureId, v: boolean) => {
    setBusy(id)
    const before = list?.find((f) => f.id === id)
    setList((l) => l!.map((f) => (f.id === id ? { ...f, enabled: v } : f)))
    try {
      const f = await api.features.set(c.id, id, v)
      setList((l) => l!.map((x) => (x.id === id ? f : x)))
      toast(f.enabled ? `${META[id].t} הופעל` : `${META[id].t} כובה`, 'info')
    } catch (x) {
      // ws-infra: the switch goes back to what it was; the server is the truth (re-read it, an uncertain write may have landed).
      if (before) setList((l) => l!.map((f) => (f.id === id ? before : f)))
      toast(errorText(x), 'err')
      api.features.list(c.id).then((l) => setList(l), () => { /* keep the restored state */ })
    } finally { setBusy(null) }
  }
  const on = list?.filter((f) => f.enabled).length ?? 0
  const [q, setQ] = useState('')
  const hit = (id: string) => !q.trim() || `${META[id as keyof typeof META]?.t ?? ''} ${META[id as keyof typeof META]?.d ?? ''}`.includes(q.trim())
  const extraHit = (w: string) => !q.trim() || w.includes(q.trim())
  const jump = (id: string) => document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  if (failed && !list) return <Empty icon={<WifiOff />} title="לא הצלחנו לטעון את היכולות" action={<Btn variant="dark" onClick={() => setTick((t) => t + 1)}><RefreshCw /> לנסות שוב</Btn>}>בדקו את החיבור ונסו שוב. שום הגדרה לא השתנתה.</Empty>

  return (
    <div className="ui-stack">
      <AddonsHead c={c} />
      <p className="ft__lead">{list ? <><b className="num">{on}</b> יכולות פעילות. מפעילים רק את מה שמתאים, ואפשר לשנות גם באמצע הקמפיין.</> : <Skel w={280} />}</p>
      <div className="ft__find" role="search">
        <input className="ui-input" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="חיפוש יכולת: למשל קופסה, חידון, פרס" aria-label="חיפוש יכולת" />
        {!q && <div className="ft__jump" role="navigation" aria-label="קפיצה לקבוצה">{[...groups.map((g) => ({ t: g.t, id: `ft-${g.t}` })), { t: 'קופסאות הפתעה', id: 'ft-boxes' }, { t: 'תפיסה יומית', id: 'ft-catch' }, ...(c.demo ? [{ t: 'הגרלות', id: 'ft-raffle' }] : draws ? [{ t: 'הגרלות', id: 'ft-draws' }] : []), ...(c.demo || extrasOn ? [{ t: 'גלגל מזל', id: 'ft-wheel' }, { t: 'מבצע תהילים', id: 'ft-th' }] : [])].map((x) => <button key={x.id} type="button" onClick={() => jump(x.id)}>{x.t}</button>)}</div>}
      </div>
      {groups.map((g) => (
        <section key={g.t} aria-labelledby={`ft-${g.t}`} hidden={!!q.trim() && !g.ids.some(hit)}>
          <h2 id={`ft-${g.t}`} className="ft__h">{g.t}</h2>
          <div className="ft__grid">
            {g.ids.filter(hit).map((id) => {
              const m = META[id]; const f0 = list?.find((x) => x.id === id); const locked = f0?.legalApproved === false
              // daily-challenge / flash / quiz: available only when the server's capabilities say so (demo: the demo set)
              const capOk = id === 'daily-challenge' ? caps?.dailyChallenge === true : id === 'flash' ? caps?.flashTasks === true : id === 'quiz' ? caps?.quiz === true : null
              const f = id === 'daily-challenge' && liveDaily ? { id, enabled: modulesOf(c)?.dailyChallengeOn === true } : f0
              const soon = capOk === false ? !locked : f0?.available === false && !locked
              const perTask = PER_TASK.includes(id) && capOk === true
              // ws-participant: 'bonus' is not a module: the personal bonus is the server's audited correction (People tab).
              // 'surprise-button' in a live campaign: the server keeps that module locked with the raffles (it is a raffle ticket).
              const isBonus = id === 'bonus', surpriseLocked = id === 'surprise-button' && !c.demo
              const I = m.icon
              return (
                <article key={id} className={`ui-card ft ${f?.enabled ? 'is-on' : ''} ${locked || soon ? 'is-locked' : ''}`} style={{ ['--c' as string]: `var(--${m.c})` }}>
                  <div className="ft__top">
                    <span className="ft__ico" aria-hidden="true"><I /></span>
                    {!list ? <Skel w={44} h={26} r={99} /> : surpriseLocked ? <Badge><Lock size={12} /> נעול</Badge> : isBonus ? <Badge tone="spark">זמין</Badge> : locked ? <Badge><Lock size={12} /> ממתין לאישור</Badge> : soon ? <Badge><Clock3 size={12} /> בקרוב</Badge>
                      : perTask ? <Badge tone="spark">זמין</Badge>
                      : id === 'daily-challenge' && liveDaily ? <Toggle checked={!!f?.enabled} disabled={dcBusy} label={m.t} onChange={setDaily} />
                      : <Toggle checked={!!f?.enabled} disabled={busy === id} label={m.t} onChange={(v) => set(id, v)} />}
                  </div>
                  <h3>{m.t}</h3>
                  <p>{m.d}</p>
                  {id === 'daily-challenge' && !soon && !locked && <p className="ft__note">האתגר מתחלף כל יום בין המשימות המיוחדות (⭐). מסמנים משימה כמיוחדת בעריכת המשימה.</p>}
                  {perTask && <Btn size="sm" variant="ghost" onClick={() => go('tasks')}>מגדירים בכל משימה (✨)</Btn>}
                  {isBonus && <><p className="ft__note">בונוס לקבוצה שלמה עוד לא קיים בשרת. אפשר לתת בונוס אישי לכל משתתף.</p><Btn size="sm" variant="ghost" onClick={() => go('people')}>נותנים בלשונית המשתתפים</Btn></>}
                  {surpriseLocked && <p className="ft__note">בשרת, ההפתעה היומית היא כרטיס להגרלה, ולכן היא נעולה יחד עם ההגרלות. במקומה אפשר להפעיל את האתגר היומי.</p>}
                  {m.pv && !locked && !soon && !perTask && !surpriseLocked && <div className="ft__pv" role="group" aria-label="תצוגה מקדימה"><small>בדף הקמפיין:</small><span>{m.pv}</span></div>}
                  {PEEKABLE.includes(id) && !locked && !soon && <PeekButton id={id as PeekId} c={c} />}
                </article>
              )
            })}
            {g.t === 'אתגרים ומשחק' && <><AdvancedTasksCard c={c} onOpenTasks={() => go('tasks')} /><DoubleHourCard onOpen={() => go('overview')} /><ProofPolicyCard c={c} /></>}
          </div>
        </section>
      ))}
      <div hidden={!extraHit('קופסאות הפתעה')}><BoxesFeatureCard c={c} /></div>{/* ws-boxes */}
      <div hidden={!extraHit('תפיסה יומית')}><CatchFeatureCard c={c} /></div>
      <div hidden={!extraHit('תהילים קריאה פרק קראתי ספר')}><TehillimFeatureCard c={c} /></div>
      <div hidden={!extraHit('הגרלות גלגל מזל כרטיסים')}><RaffleFeatureCard c={c} /></div>
      {draws && <div hidden={!extraHit('הגרלות הגרלה יומית סופית תקנון')}><RaffleDrawsOwner c={c} r={draws} save={save} /></div>}
      <div hidden={!extraHit('גלגל מזל סיבוב יומי')}><WheelFeatureCard c={c} /></div>
      <section aria-labelledby="ft-next">
        <h2 id="ft-next" className="ft__h">בדרך אלינו</h2>
        <p className="ft__lead">יכולות שכבר נבנות בשרת, ויופיעו כאן רק אחרי בדיקה מלאה. אין צורך לעשות כלום.</p>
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
                  : shop !== undefined && <p className="ft__note">ניהול הפריטים וההזמנות עוד לא מחובר בגרסה הזאת.</p>}
              </article>
            )
          })}
        </div>
      </section>
      {shopOpen && <RewardShopModal onClose={() => setShopOpen(false)} />}
    </div>
  )
}

const NEXT = [
  { t: 'שעות בונוס כפול', d: 'עד 5 חלונות זמן קבועים מראש שבהם כל דיווח מאושר שווה פי 2. יוצגו למשתתפים לפני שהקמפיין מתחיל.', icon: Timer, c: 'sun' },
  { t: 'חנות פרסים', d: 'המשתתפים "קונים" פרסים בנקודות שצברו, בלי שזה מוריד אותם בדירוג.', icon: Store, c: 'coral' },
  { t: 'גלגל מזל', d: 'משחק נפרד: כל משתתף מסובב פעם ביום וזוכה בנקודות או בפרס קטן.', icon: Dices, c: 'sky' },
] as const

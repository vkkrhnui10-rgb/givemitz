/**
 * What makes a campaign fun: one thing at a time, on a whole screen. The pictures come from the running system (example campaign) and are
 * never cut; the button opens the thing itself: a surprise box, a quiz to host, the part of the campaign page live in a phone.
 */
import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { ArrowLeft } from 'lucide-react'
import { Modal, useToast } from '../../components/ui/kit'
import { DemoBoxEntry } from '../../features/boxes/demoEntry'
import { go, link } from '../../lib/router'
import tvq2 from '../../assets/img/quiz/tv-2.webp'
import tvq4 from '../../assets/img/quiz/tv-4.webp'
import phq2 from '../../assets/img/quiz/ph-2.webp'
import phq3 from '../../assets/img/quiz/ph-3.webp'
import open1 from '../../assets/img/real/open-1.webp'
import open2 from '../../assets/img/real/open-2.webp'
import open3 from '../../assets/img/real/open-3.webp'
import open4 from '../../assets/img/real/open-4.webp'
import open5 from '../../assets/img/real/open-5.webp'
import open6 from '../../assets/img/real/open-6.webp'
import board from '../../assets/img/real/board.webp'
import podium from '../../assets/img/real/podium.webp'
import me from '../../assets/img/real/me.webp'
import flash from '../../assets/img/real/flash.webp'
import riddle from '../../assets/img/real/riddle.webp'
import tv from '../../assets/img/real/tv.webp'
import { Live } from './Stage'
import { still, useOnScreen } from './shared'
import './wow.css'

type Peek = { id: string; t: string }

/** A quiz with pretend players opens in this browser; nothing is saved anywhere. */
export function usePractice() {
  const toast = useToast()
  const [busy, setBusy] = useState(false)
  return async () => {
    if (busy) return
    setBusy(true)
    try {
      const [{ startPractice }, { SAMPLE_QUIZ }] = await Promise.all([import('../../features/quiz/practice'), import('../../features/quiz/samples')])
      go(link.quizHost('demo', await startPractice('home', SAMPLE_QUIZ as Parameters<typeof startPractice>[1])))
    } catch { toast('החידון לא נפתח. נסו שוב בעוד רגע.', 'err') } finally { setBusy(false) }
  }
}

type FeatId = 'race' | 'quiz' | 'box' | 'flash' | 'me' | 'tv'
interface Feat { id: FeatId; t: string; d: string; go: string }
const ORDER: FeatId[] = ['race', 'quiz', 'box', 'flash', 'me', 'tv']
/** The opening as it happens: it waits, charges, bursts, and three rewards come out. [frame, how long it stays] */
const OPENING: [string, number][] = [[open1, 1700], [open2, 650], [open3, 420], [open4, 1700], [open5, 1700], [open6, 2300]]
const pic = (src: string, w: number, h: number, cls?: string) => <img key={src} src={src} alt="" width={w} height={h} loading="lazy" decoding="async" className={cls} />

export function Wow({ id, group = 'הקבוצה', first, hide, more = 'לחזור גם מחר?', children }: { /** the end of the question in the title: what it makes them do */ more?: string; /** not for these readers */ hide?: FeatId[]; id: string; /** what a group is called here: a tribe, a class, a team */ group?: string; /** what matters most to these readers comes first */ first?: FeatId[]; children?: ReactNode }) {
  const [ref, on] = useOnScreen<HTMLDivElement>(0.3)
  const [i, setI] = useState(0)
  const [k, setK] = useState(0)
  const [shot, setShot] = useState(0)
  const [auto, setAuto] = useState(true)
  const [peek, setPeek] = useState<Peek | null>(null)
  const tabs = useRef<HTMLDivElement>(null)
  const play = usePractice()
  const feats: Record<FeatId, Feat> = {
    race: { id: 'race', t: 'המרוץ', d: `כל דיווח מזיז את הטבלה. ${group} רואה כמה חסר כדי לעקוף, והמובילים עולים לפודיום.`, go: 'לראות עקיפה בשידור חי' },
    quiz: { id: 'quiz', t: 'חידון חי', d: 'כולם עונים באותו רגע מהטלפון, בכיתה או כל אחד מהבית. הנקודות נכנסות ישר לקמפיין.', go: 'להנחות חידון ניסיון' },
    box: { id: 'box', t: 'קופסת הפתעה', d: 'עשו מעשה טוב, קיבלו קופסה. מה יש בפנים? יודעים רק כשפותחים.', go: 'לפתוח אחת עכשיו' },
    flash: { id: 'flash', t: 'משימות בזק וחידות', d: 'משימה שנפתחת לשעה אחת, או חידה עם תשובה אחת. סיבה להיכנס גם היום.', go: 'לראות משימת בזק' },
    me: { id: 'me', t: 'האזור שלי', d: 'דרגות, תגים, רצף ימים ויעד אישי. רק המשתתף רואה, ומתחרה מול עצמו.', go: 'לראות אזור אישי' },
    tv: { id: 'tv', t: 'מסך גדול', d: 'למסדר, למסדרון, לכיכר או לסלון. מתעדכן לבד, ואפשר להצטרף ממנו בסריקה.', go: 'לפתוח את המסך' },
  }
  const list = [...(first ?? []), ...ORDER.filter((x) => !first?.includes(x) && !hide?.includes(x))].map((x) => feats[x])
  const f = list[i]
  useEffect(() => { if (!on || !auto || still()) return; const t = setTimeout(() => setI((x) => (x + 1) % list.length), list[i].id === 'box' ? 8600 : 5600); return () => clearTimeout(t) }, [on, auto, i, list.length])
  useEffect(() => { setK(0); if (!on || still()) return; const t = setInterval(() => setK((x) => x + 1), 1900); return () => clearInterval(t) }, [on, i])
  const inBox = list[i].id === 'box'
  useEffect(() => { setShot(0) }, [i])
  useEffect(() => { if (!on || !inBox || still()) return; const t = setTimeout(() => setShot((x) => (x + 1) % OPENING.length), OPENING[shot][1]); return () => clearTimeout(t) }, [on, inBox, shot])
  const pick = (n: number, focus = false) => {
    setAuto(false); setI(n)
    const b = tabs.current?.querySelectorAll<HTMLButtonElement>('[role="tab"]')[n]
    if (focus) b?.focus()
    const u = tabs.current; if (u && b && u.scrollWidth > u.clientWidth) u.scrollBy({ left: b.getBoundingClientRect().left + b.offsetWidth / 2 - (u.getBoundingClientRect().left + u.clientWidth / 2), behavior: still() ? 'instant' : 'smooth' })
  }
  const keys = (e: KeyboardEvent) => {
    const by = { ArrowDown: 1, ArrowLeft: 1, ArrowUp: -1, ArrowRight: -1 }[e.key]
    if (by) { e.preventDefault(); pick((i + by + list.length) % list.length, true) }
  }
  const art = (id: FeatId) => id === 'race' ? <>{pic(board, 620, 882)}{pic(podium, 620, 880)}</>
    : id === 'quiz' ? <><span className="wow__tv">{pic([tvq2, tvq4][k % 2], 1120, 700)}</span><span className="wow__ph">{pic([phq2, phq3][k % 2], 351, 720)}</span></>
    : id === 'box' ? <span className="wow__box">{OPENING.map(([s], n) => pic(s, 1400, 1000, n === shot ? 'is-on' : undefined))}</span>
    : id === 'flash' ? <>{pic(flash, 330, 526)}{pic(riddle, 330, 531)}</>
    : id === 'me' ? pic(me, 620, 816)
    : <span className="wow__tv">{pic(tv, 1200, 675)}</span>
  return (
    <>
      <div className="wow__h"><h2 id={id} className="h2 rv">מה גורם להם<b>{more}</b></h2><p>הכל כלול בכל חבילה. מדליקים רק מה שרוצים.</p></div>
      <DemoBoxEntry>{(open) => {
        const act: Record<FeatId, () => void> = { box: open, quiz: () => void play(), race: () => setPeek({ id: 'group-alerts', t: 'המרוץ' }), me: () => setPeek({ id: 'achievements', t: 'האזור שלי' }), flash: () => setPeek({ id: 'flash', t: 'משימת בזק' }), tv: () => go('#/c/demo/tv') }
        return (
          <div className="wow" ref={ref}>
            <div className="wow__tabs" role="tablist" aria-orientation="vertical" aria-label="התוספות" ref={tabs} onKeyDown={keys}>
              {list.map((x, n) => <button key={x.id} type="button" role="tab" id={`${id}-t-${x.id}`} aria-selected={n === i} aria-controls={`${id}-p`} tabIndex={n === i ? 0 : -1} onClick={() => pick(n)}>{x.t}{n === i && auto && on && <i key={i} className={x.id === 'box' ? 'is-long' : undefined} aria-hidden="true" />}</button>)}
            </div>
            <div className={`wow__p wow__p--${f.id}`} role="tabpanel" id={`${id}-p`} aria-labelledby={`${id}-t-${f.id}`}>
              <div className="wow__art" key={f.id} aria-hidden="true">{art(f.id)}</div>
              <div className="wow__x"><p>{f.d}</p><button type="button" onClick={() => { setAuto(false); act[f.id]() }}>{f.go}<ArrowLeft aria-hidden="true" /></button></div>
            </div>
          </div>
        )
      }}</DemoBoxEntry>
      {children ?? <p className="wow__m"><b>ויש גם:</b> שעת כפל, אתגר יומי, הגרלות, מבצע תהילים, אבני דרך, תעודה לכל משתתף ומודעות מוכנות לשיתוף. <a href="#/c/demo">להיכנס לקמפיין לדוגמה</a></p>}
      {peek && (
        <Modal open onClose={() => setPeek(null)} title={peek.t} sub="הדף האמיתי, עם משתתפים לדוגמה. אפשר ללחוץ ולנסות, שום דבר לא נשמר.">
          <div className="wow__modal"><Live src={`${window.location.pathname}?wow=${peek.id}#/c/demo?peek=${peek.id}`} look={{ plain: true }} width={390} title={peek.t} /></div>
        </Modal>
      )}
    </>
  )
}

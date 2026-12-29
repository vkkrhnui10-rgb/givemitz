/**
 * What makes a campaign fun, shown as it really looks: pictures taken from the running system (example campaign), and a press opens the
 * thing itself: a surprise box to open, a quiz to host, the part of the campaign page live in a phone.
 */
import { useEffect, useState, type ReactNode } from 'react'
import { ArrowLeft, Play } from 'lucide-react'
import { Modal, useToast } from '../../components/ui/kit'
import { DemoBoxEntry } from '../../features/boxes/demoEntry'
import { go, link } from '../../lib/router'
import tvq1 from '../../assets/img/quiz/tv-1.webp'
import tvq2 from '../../assets/img/quiz/tv-2.webp'
import tvq3 from '../../assets/img/quiz/tv-3.webp'
import phq1 from '../../assets/img/quiz/ph-1.webp'
import phq2 from '../../assets/img/quiz/ph-2.webp'
import phq3 from '../../assets/img/quiz/ph-3.webp'
import box1 from '../../assets/img/real/box-1.webp'
import box2 from '../../assets/img/real/box-2.webp'
import box3 from '../../assets/img/real/box-3.webp'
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

function Cell({ cls, t, d, go: act, onClick, children }: { cls: string; t: string; d: string; go: string; onClick: () => void; children: ReactNode }) {
  return (
    <li className={`wow__c wow__c--${cls}`}>
      <div className="wow__x"><h3>{t}</h3><p>{d}</p><button type="button" onClick={onClick}>{act}<ArrowLeft aria-hidden="true" /></button></div>
      <div className="wow__p" aria-hidden="true">{children}</div>
    </li>
  )
}

export function Wow({ id, group = 'הקבוצה', children }: { id: string; /** what a group is called here: a tribe, a class, a team */ group?: string; children?: ReactNode }) {
  const [ref, on] = useOnScreen<HTMLUListElement>(0.1)
  const [k, setK] = useState(0)
  const [peek, setPeek] = useState<Peek | null>(null)
  const play = usePractice()
  useEffect(() => { if (!on || still()) return; const t = setInterval(() => setK((x) => x + 1), 2200); return () => clearInterval(t) }, [on])
  const roll = (list: string[], cls: string, w: number, h: number) => <span className={cls}>{list.map((s, i) => <img key={i} src={s} alt="" width={w} height={h} loading="lazy" decoding="async" className={i === k % list.length ? 'is-on' : undefined} />)}</span>
  return (
    <>
      <div className="wow__h"><h2 id={id} className="h2 rv">מדליקים תוספת,<b>והמבצע מתעורר.</b></h2><p><strong>כל התוספות כלולות בכל חבילה.</strong> לחצו על אחת וראו אותה באמת.</p></div>
      <DemoBoxEntry>{(open) => (
      <ul className="wow" ref={ref}>
        <Cell cls="box" t="קופסת הפתעה" d="עשו מעשה טוב, קיבלו קופסה. לא יודעים מה בפנים עד שפותחים." go="לפתוח אחת עכשיו" onClick={open}>{roll([box1, box2, box3], 'wow__r wow__r--box', 600, 600)}</Cell>
        <Cell cls="quiz" t="חידון חי" d="כולם עונים באותו רגע, כל אחד מהטלפון שלו. הנקודות נכנסות לקמפיין." go="להנחות חידון ניסיון" onClick={() => void play()}>{roll([tvq1, tvq2, tvq3], 'wow__r wow__r--tv', 1280, 800)}{roll([phq1, phq2, phq3], 'wow__r wow__r--ph', 390, 800)}</Cell>
        <Cell cls="board" t="המרוץ" d={`כל דיווח מזיז את הטבלה, ו${group} רואה מיד כמה חסר כדי לעקוף.`} go="לראות עקיפה" onClick={() => setPeek({ id: 'group-alerts', t: 'המרוץ' })}><img src={board} alt="" width={620} height={882} loading="lazy" decoding="async" /></Cell>
        <Cell cls="pod" t="דמויות ופודיום" d="לכל משתתף דמות משלו, והמובילים עומדים על הפודיום." go="לראות את הפודיום" onClick={() => setPeek({ id: 'avatars', t: 'דמויות ופודיום' })}><img src={podium} alt="" width={620} height={880} loading="lazy" decoding="async" /></Cell>
        <Cell cls="me" t="האזור שלי" d="דרגות, תגים, רצף ויעד אישי שרק המשתתף רואה." go="לראות אזור אישי" onClick={() => setPeek({ id: 'achievements', t: 'האזור שלי' })}><img src={me} alt="" width={620} height={816} loading="lazy" decoding="async" /></Cell>
        <Cell cls="tv" t="מסך גדול" d="למסדר, למסדרון, לכיכר או לסלון. מתעדכן לבד, עם קוד להצטרפות." go="לפתוח את המסך" onClick={() => go('#/c/demo/tv')}><img src={tv} alt="" width={1200} height={675} loading="lazy" decoding="async" /></Cell>
        <Cell cls="task" t="משימות בזק וחידות" d="משימה שנפתחת לשעה, או שאלה שיש עליה תשובה אחת בלבד." go="לראות משימת בזק" onClick={() => setPeek({ id: 'flash', t: 'משימת בזק' })}><img src={flash} alt="" width={330} height={526} loading="lazy" decoding="async" /><img src={riddle} alt="" width={330} height={531} loading="lazy" decoding="async" /></Cell>
      </ul>
      )}</DemoBoxEntry>
      {children ?? <p className="wow__m"><Play aria-hidden="true" /><span>ויש גם: שעת כפל, אבני דרך, מבצע תהילים, אתגר יומי (משימה מתחלפת ששווה כפול), היכל תהילה ותעודות.</span><a href="#/c/demo">להיכנס לקמפיין המלא</a></p>}
      {peek && (
        <Modal open onClose={() => setPeek(null)} title={peek.t} sub="הדף האמיתי, עם משתתפים לדוגמה. אפשר ללחוץ ולנסות, שום דבר לא נשמר.">
          <div className="wow__modal"><Live src={`${window.location.pathname}?wow=${peek.id}#/c/demo?peek=${peek.id}`} look={{ plain: true }} width={390} title={peek.t} /></div>
        </Modal>
      )}
    </>
  )
}

/**
 * "איך זה נראה בדף": the REAL campaign page in a phone, opened at the add-on, not a drawing of it. It is the example
 * campaign's page dressed in this campaign's own look (name, template, cover, logo, groups, prizes, message), because
 * most add-ons show only once people have reported, and because nothing the owner taps here may reach the real campaign.
 * The page itself does the rest from `?peek=<id>` (CampaignPage): switches the add-on on, scrolls to it and marks it.
 */
import { useEffect, useRef, useState } from 'react'
import { RefreshCw } from 'lucide-react'
import type { Campaign } from '../../domain/app'
import { Btn, Modal, Skel } from '../../components/ui/kit'
import './peek.css'

export type PeekId =
  | 'avatars' | 'daily-challenge' | 'surprise-button' | 'flash' | 'quiz' | 'achievements' | 'milestones' | 'streak' | 'goals'
  | 'hall-of-fame' | 'announcements' | 'group-alerts' | 'prizes' | 'tehillim' | 'wheel' | 'raffle'

const TITLE: Record<PeekId, string> = {
  avatars: 'דמויות ליד השמות', 'daily-challenge': 'אתגר יומי', 'surprise-button': 'כפתור הפתעה יומי', flash: 'משימות בזק', quiz: 'חידונים במשימות',
  achievements: 'הישגים ותגים', milestones: 'אבני דרך', streak: 'רצף יומי', goals: 'יעדים אישיים', 'hall-of-fame': 'היכל תהילה', announcements: 'הודעות מנהל',
  'group-alerts': 'התראות על קבוצות', prizes: 'פרסים', tehillim: 'מבצע תהילים', wheel: 'גלגל מזל יומי', raffle: 'הגרלה יומית',
}
/** what to look at, only where it is a moment and not a part that is always there */
const LOOK: Partial<Record<PeekId, string>> = {
  'group-alerts': 'חכו רגע: קבוצה עוקפת את המובילה, וההתראה קופצת.', milestones: 'חכו רגע: הקמפיין מגיע לאבן דרך, וכולם רואים את זה.',
  streak: 'הרצף מופיע לכל משתתף ב"האזור שלי", רק לעצמו.', flash: 'השעון של משימת הבזק רץ באמת.', quiz: 'לחצו "לענות" על חידת השבוע.', wheel: 'סובבו את הגלגל.', 'surprise-button': 'לחצו על "הפתעה יומית".',
}

/** the example campaign keeps "already spun / answered today" on this device: every opening starts fresh */
function fresh(id: PeekId) {
  try {
    if (id === 'wheel' || id === 'tehillim' || id === 'raffle') localStorage.removeItem(`givemitz:demo:${id}:demo`)
    if (id === 'quiz') {
      localStorage.setItem('givemitz:demo:quizkey:demo', JSON.stringify({ d5: { options: ['36', '44', '8', '28'], correct: '36', version: 1, answered: false } }))
      localStorage.removeItem('givemitz:demo:quizans:demo')
    }
  } catch { /* private mode */ }
}

/** the small link in an add-on card */
export function PeekButton({ id, c }: { id: PeekId; c: Campaign }) {
  const [open, setOpen] = useState(0)
  const frame = useRef<HTMLIFrameElement>(null)
  // covered until the page inside stands at the add-on: nobody watches it load from the top and travel down
  const [there, setThere] = useState(false)
  useEffect(() => {
    if (!open) return
    // the page asks for the look when it is ready to listen (it loads in its own time)
    const on = (e: MessageEvent) => {
      if (e.origin !== window.location.origin || e.source !== frame.current?.contentWindow || !['gm-ready', 'gm-at'].includes(e.data?.t)) return
      if (e.data.t === 'gm-at') { setThere(true); return }
      frame.current.contentWindow!.postMessage({ t: 'gm-draft', draft: {
        name: c.name, description: c.description, template: c.template, coverUrl: c.coverUrl, logoUrl: c.logoUrl, groupNames: c.groups.map((g) => g.name),
        ...(c.announcement ? { announcement: c.announcement } : {}), ...(c.prizes?.length ? { prizes: c.prizes } : {}),
      } }, window.location.origin)
    }
    window.addEventListener('message', on)
    const late = setTimeout(() => setThere(true), 6000)
    return () => { window.removeEventListener('message', on); clearTimeout(late) }
  }, [open, c])
  const show = () => { fresh(id); setThere(false); setOpen((n) => n + 1) }
  return (
    <>
      <button type="button" className="ft__peek" onClick={show}>👁 איך זה נראה בדף</button>
      {open > 0 && (
        <Modal open onClose={() => setOpen(0)} title={TITLE[id]} width={440}
          sub={<>דף הקמפיין האמיתי, בעיצוב שלכם, עם משתתפים לדוגמה. {LOOK[id] ?? 'אפשר ללחוץ ולנסות.'} שום דבר לא נשמר בקמפיין.</>}
          foot={<Btn variant="ghost" onClick={show}><RefreshCw /> להציג שוב</Btn>}>
          <div className={`pk__phone${there ? ' is-there' : ''}`} aria-busy={!there}>
            <iframe key={open} ref={frame} title={`${TITLE[id]} בדף הקמפיין`} src={`${window.location.pathname}?pk=${open}#/c/demo?peek=${id}`} />
            <div className="pk__wait" aria-hidden="true"><Skel h={150} /><Skel h={90} /><Skel h={90} /></div>
          </div>
        </Modal>
      )}
    </>
  )
}

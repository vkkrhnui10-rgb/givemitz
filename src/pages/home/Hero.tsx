import { useEffect, useState } from 'react'
import { ArrowLeft, Gift, PlayCircle } from 'lucide-react'
import { Button } from '../../components/ui/Button'
import { brand } from '../../config/brand'
import { useInView } from '../../components/ui/useInView'
import { demoParticipants, demoTasks } from '../../mocks/demoCampaign'
// A picture of the real campaign page (the demo campaign). Retake: /#/c/demo at 390x780.
import pageImg from '../../assets/img/campaign-page.webp'
import './hero.css'
import { LIVE } from '../../config/live'
import { link } from '../../lib/router'
import { DemoBoxEntry, DEMO_BOX_LABEL } from '../../features/boxes/demoEntry' // ws-herobox

/* filled, hand-made glyphs — deliberately not a stock line-icon set */
const Glyph = {
  heart: () => (
    <svg viewBox="0 0 24 24"><path fill="currentColor" d="M12 21s-7.5-4.6-9.6-9.3C.9 8.3 3 4.5 6.8 4.5c2.2 0 3.6 1.2 5.2 3 1.6-1.8 3-3 5.2-3 3.8 0 5.9 3.8 4.4 7.2C19.5 16.4 12 21 12 21z" /></svg>
  ),
  star: () => (
    <svg viewBox="0 0 24 24"><path fill="currentColor" d="M12 2.5l2.9 6.1 6.6.8-4.9 4.6 1.3 6.6L12 17.3l-5.9 3.3 1.3-6.6L2.5 9.4l6.6-.8z" /></svg>
  ),
  check: () => (
    <svg viewBox="0 0 24 24"><path fill="none" stroke="currentColor" strokeWidth="4.2" strokeLinecap="round" strokeLinejoin="round" d="M4.5 12.5l5 5L19.5 7" /></svg>
  ),
  book: () => (
    <svg viewBox="0 0 24 24"><path fill="currentColor" d="M2.6 5.8c3-1.2 6.6-.9 9.4 1v12.9c-2.8-1.7-6.3-2-9.4-.8zM21.4 5.8c-3-1.2-6.6-.9-9.4 1v12.9c2.8-1.7 6.3-2 9.4-.8z" /></svg>
  ),
  hands: () => (
    <svg viewBox="0 0 24 24"><path fill="currentColor" transform="translate(6.6 .6) scale(.45)" d="M12 21s-7.5-4.6-9.6-9.3C.9 8.3 3 4.5 6.8 4.5c2.2 0 3.6 1.2 5.2 3 1.6-1.8 3-3 5.2-3 3.8 0 5.9 3.8 4.4 7.2C19.5 16.4 12 21 12 21z" /><path fill="currentColor" d="M1.8 12.8h3.2v8.6H1.8zM6.6 14.4l2.7-.9c1-.3 2-.1 2.8.5l.9.7h3.5c.9 0 1.5.7 1.3 1.5-.1.5-.5.9-1 1l3.4-.7c.9-.2 1.7.5 1.7 1.3 0 .6-.4 1.1-1 1.3l-6.6 2c-.9.3-1.8.2-2.6-.2l-3.1-1.5z" /></svg>
  ),
  plus: () => <span className="hero__g">g</span>,
}
const tiles = [
  { icon: Glyph.heart, c: 'sun' },
  { icon: Glyph.book, c: 'sky' },
  { icon: Glyph.hands, c: 'coral' },
  { icon: Glyph.plus, c: 'spark' },
]

const orgChips = [
  { label: 'תנועות נוער', c: 'spark', cls: 'c1' },
  { label: 'בתי ספר', c: 'sky', cls: 'c2' },
  { label: 'עמותות', c: 'coral', cls: 'c3' },
  { label: 'קהילות', c: 'sun', cls: 'c4' },
  { label: 'מוסדות', c: 'ink', cls: 'c5' },
]

const tileRow = (cls: string) => (
  <span className={cls} aria-hidden="true">
    {tiles.map(({ icon: Icon, c }, i) => (
      <span key={i} className="hero__tile" style={{ ['--c' as string]: `var(--${c})`, ['--i' as string]: i }}>
        <Icon />
      </span>
    ))}
  </span>
)


export function Hero() {
  const [livePage, setLivePage] = useState(false)
  const { ref, inView } = useInView<HTMLDivElement>()
  // the page itself is a still picture; only the deeds come up on it, one at a time
  const [n, setN] = useState(0)
  useEffect(() => {
    if (!inView || livePage || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return
    const t = setInterval(() => setN((x) => x + 1), 3600)
    return () => clearInterval(t)
  }, [inView, livePage])
  const who = demoParticipants[n % demoParticipants.length], deed = demoTasks[n % demoTasks.length]

  return (
    <section className="hero" aria-labelledby="hero-title">
      <div className="container hero__copy">
        <h1 id="hero-title" className="hero__title rv">
          <b>
            <span className="hero__nw">מערכת{tileRow('hero__tiles hero__tiles--m')}</span> <span className="hero__nw hero__l2">גיוס ההמונים</span>
          </b>
          <span className="hero__line2">
            <span className="hero__first">הראשונה בעולם</span>
            {tileRow('hero__tiles hero__tiles--d')}
            <span>
              למעשים <span className="hero__hl">טובים!</span>
            </span>
          </span>
        </h1>
        <p className="hero__lead hero__lead--d rv" style={{ ['--i' as string]: 1 }}>
          <strong>{brand.name}</strong> היא פלטפורמה ליצירת קמפיינים בסגנון צ'רידיי, אבל במקום כסף מגייסים מצוות, לימוד והתנדבות, לתנועות נוער, בתי ספר, עמותות וקהילות. פותחים קמפיין בדקות, מזמינים בקישור אחד, <strong>ורואים איך כל מעשה קטן הופך להשפעה גדולה.</strong>
        </p>
        <p className="hero__lead hero__lead--m rv" style={{ ['--i' as string]: 1 }}>
          <strong>{brand.name}</strong> היא פלטפורמה לקמפיינים בסגנון צ'רידיי, אבל במקום כסף מגייסים מצוות, לימוד והתנדבות. פותחים קמפיין בדקות, מזמינים בקישור אחד, <strong>ורואים איך כל מעשה קטן הופך להשפעה גדולה.</strong>
        </p>
        <div className="hero__ctas rv" style={{ ['--i' as string]: 3 }}>
          <Button href={brand.startHref} size="sm" icon={<ArrowLeft />}>
            פתחו קמפיין משלכם
          </Button>
          <Button href="#how" variant="ghost" size="sm" iconStart={<PlayCircle />}>
            ראו איך זה עובד
          </Button>
        </div>
        <p className="hero__free rv" style={{ ['--i' as string]: 4 }}>בחינם · ללא כרטיס אשראי</p>
        {!LIVE && (
          <div className="hero__boxdemo rv" style={{ ['--i' as string]: 4 }}>
            <DemoBoxEntry>{(open) => <Button variant="dark" size="sm" onClick={open} iconStart={<Gift />}>🎁 {DEMO_BOX_LABEL}</Button>}</DemoBoxEntry>
          </div>
        )}
      </div>

      <div className="hero__stage" ref={ref}>
        <svg className="hero__arc" viewBox="0 0 1440 260" preserveAspectRatio="none" aria-hidden="true">
          <path d="M0 260V110C420 0 1020 0 1440 110V260Z" fill="var(--ink)" />
        </svg>

        <div className="hero__orbit" aria-hidden="true">
          {orgChips.map(({ label, c, cls }) => (
            <span key={label} className={`hero__chip ${cls}`} style={{ ['--c' as string]: `var(--${c})` }}>
              {label}
            </span>
          ))}
          <span className="hero__float">
            <span className="hero__float-ic">
              <Gift />
            </span>
            <span>
              <b>הפתעה נפתחה!</b>
              <small>משימת בזק לשעה הקרובה</small>
            </span>
          </span>
        </div>

        <figure className="phone rv" style={{ ['--i' as string]: 2 }} aria-label="הדגמה: דף קמפיין בטלפון, עם נתונים לדוגמה">
          <span className="phone__btn phone__btn--a" aria-hidden="true" />
          <span className="phone__btn phone__btn--b" aria-hidden="true" />
          <span className="phone__btn phone__btn--c" aria-hidden="true" />
          <div className="phone__screen">
            <div className="phone__notch" aria-hidden="true" />
            <div className="phone__status" aria-hidden="true">
              <span>9:41</span>
              <span className="phone__sig"><i /><i /><i /><i /></span>
            </div>
            {/* The real campaign page (demo) opens in the phone only on request: loading it on first paint made the home
                screen download and run the whole campaign page a second time (FINISH_REPORT P2). Until then: its picture. */}
            {!LIVE && livePage ? (
              <iframe className="phone__live" title="דף קמפיין אמיתי, בדוגמה" src={link.shareUrl('demo')} />
            ) : (
              <>
                <img className="phone__page" src={pageImg} alt="" width={616} height={1232} decoding="async" />
                <p key={n} className="phone__deed" aria-hidden="true"><b>{who.displayName}</b><span>{deed.title}</span><em className="num">+{deed.points}</em></p>
                {!LIVE && (
                  <button type="button" className="phone__try" onClick={() => setLivePage(true)}>
                    <PlayCircle aria-hidden="true" />
                    לנסות את דף הקמפיין
                  </button>
                )}
              </>
            )}
            <span className="phone__home" aria-hidden="true" />
            <span className="phone__glare" aria-hidden="true" />
          </div>
        </figure>
      </div>
    </section>
  )
}

import { useEffect, useRef, useState } from 'react'
import { ArrowLeft, Menu, User, X } from 'lucide-react'
import { Logo } from '../../components/ui/Logo'
import { Button } from '../../components/ui/Button'
import { brand } from '../../config/brand'
import './header.css'

const links = [
  { href: '#how', label: 'איך זה עובד' },
  { href: '#examples', label: 'דוגמאות' },
  { href: '#features', label: 'יכולות' },
  { href: '#audiences', label: 'למי זה מתאים' },
  { href: '#/branches', label: 'לסניפים' },
  { href: '#/schools', label: 'לבתי ספר' },
  { href: '#pricing', label: 'מחירים' },
  { href: '#faq', label: 'שאלות' },
]

export function Header() {
  const [open, setOpen] = useState(false)
  const [scrolled, setScrolled] = useState(false)
  const burger = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    const on = () => setScrolled(window.scrollY > 12)
    on()
    window.addEventListener('scroll', on, { passive: true })
    return () => window.removeEventListener('scroll', on)
  }, [])

  useEffect(() => {
    document.body.style.overflow = open ? 'hidden' : ''
    // Escape closes the menu and gives focus back to the button that opened it
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape' && open) { setOpen(false); burger.current?.focus() } }
    window.addEventListener('keydown', esc)
    return () => window.removeEventListener('keydown', esc)
  }, [open])

  return (
    <>
    <nav className="hdr__top" aria-label="חשבון">
      <div className="hdr__acc">
        <a href={brand.loginHref} className="hdr__tl"><User aria-hidden="true" /><span>כניסה</span></a>
        <a href={brand.startHref} className="hdr__tl"><span>הרשמה</span></a>
      </div>
      <a href={brand.startHref} className="hdr__tblock">פתחו קמפיין בחינם</a>
    </nav>
    <header className={`hdr ${scrolled ? 'is-scrolled' : ''} ${open ? 'is-open' : ''}`}>
      <div className="hdr__inner">
        <a href={brand.startHref} className="hdr__block">פתחו קמפיין בחינם</a>
        <a href={brand.loginHref} className="hdr__login"><User aria-hidden="true" /><span>כניסה</span></a>
        <button ref={burger} className="hdr__burger" aria-label={open ? 'סגירת תפריט' : 'פתיחת תפריט'} aria-expanded={open} aria-controls="mnav" onClick={() => setOpen((o) => !o)}>
          {open ? <X /> : <Menu />}
        </button>
        <nav className="hdr__nav" aria-label="ניווט ראשי">
          {links.map((l) => (
            <a key={l.href} href={l.href}>
              {l.label}
            </a>
          ))}
        </nav>
        <Logo />
      </div>

      <div id="mnav" className="mnav" hidden={!open}>
        <nav aria-label="ניווט נייד">
          {links.map((l, i) => (
            <a key={l.href} href={l.href} onClick={() => setOpen(false)} style={{ ['--i' as string]: i }}>
              <span>{l.label}</span>
            </a>
          ))}
        </nav>
        <div className="mnav__foot">
          <Button href={brand.startHref} size="lg" icon={<ArrowLeft />}>
            {brand.primaryCta}
          </Button>
          <Button href={brand.loginHref} variant="ghost" size="lg">
            כניסה לחשבון
          </Button>
        </div>
      </div>
    </header>
    </>
  )
}

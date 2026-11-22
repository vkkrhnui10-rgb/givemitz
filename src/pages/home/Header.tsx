import { useEffect, useState } from 'react'
import { ArrowLeft, ChevronLeft, Menu, X } from 'lucide-react'
import { Logo } from '../../components/ui/Logo'
import { Button } from '../../components/ui/Button'
import { brand } from '../../config/brand'
import './header.css'

const links = [
  { href: '#how', label: 'איך זה עובד' },
  { href: '#examples', label: 'דוגמאות' },
  { href: '#features', label: 'יכולות' },
  { href: '#audiences', label: 'למי זה מתאים' },
  { href: '#pricing', label: 'מחירים' },
  { href: '#faq', label: 'שאלות' },
]

export function Header() {
  const [open, setOpen] = useState(false)
  const [scrolled, setScrolled] = useState(false)

  useEffect(() => {
    const on = () => setScrolled(window.scrollY > 12)
    on()
    window.addEventListener('scroll', on, { passive: true })
    return () => window.removeEventListener('scroll', on)
  }, [])

  useEffect(() => {
    document.body.style.overflow = open ? 'hidden' : ''
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false)
    window.addEventListener('keydown', esc)
    return () => window.removeEventListener('keydown', esc)
  }, [open])

  return (
    <header className={`hdr ${scrolled ? 'is-scrolled' : ''} ${open ? 'is-open' : ''}`}>
      <div className="hdr__inner">
        <Logo />
        <nav className="hdr__nav" aria-label="ניווט ראשי">
          {links.map((l) => (
            <a key={l.href} href={l.href}>
              {l.label}
            </a>
          ))}
        </nav>
        <div className="hdr__actions">
          <a href={brand.loginHref} className="hdr__login">
            כניסה
          </a>
          <a href={brand.startHref} className="hdr__cta">
            {brand.primaryCta}
            <ChevronLeft aria-hidden="true" />
          </a>
          <button className="hdr__burger" aria-label={open ? 'סגירת תפריט' : 'פתיחת תפריט'} aria-expanded={open} aria-controls="mnav" onClick={() => setOpen((o) => !o)}>
            {open ? <X /> : <Menu />}
          </button>
        </div>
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
  )
}

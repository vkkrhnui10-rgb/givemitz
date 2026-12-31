import type { ReactNode } from 'react'
import { EmergencyBar } from '../../components/EmergencyBar'
import { useEffect, useRef } from 'react'
import { Menu } from 'lucide-react'
import { currentHash, parse } from '../../lib/router'
import { Button } from '../../components/ui/Button'
import { Logo } from '../../components/ui/Logo'
import { SkipLink } from '../../components/ui/a11y'
import { useReveal } from '../../components/ui/useReveal'
import { brand } from '../../config/brand'
import { Footer } from '../home/Closing'
import '../home/closing.css'
import '../branches/branches.css'
import './launch.css'

const NAV: [string, string][] = [['#/schools', 'לבתי ספר'], ['#/branches', 'לסניפים'], ['#/for/municipalities', 'לעיריות'], ['#/features', 'יכולות'], ['#/pricing', 'מחירים'], ['#/help', 'עזרה']]
/** The same way around the site on every inner page: a row on a computer, a menu on a phone. */
function ShellNav() {
  const box = useRef<HTMLDetailsElement>(null)
  const here = parse(currentHash()), at = here.name === 'audience' ? `#/for/${here.slug}` : `#/${here.name}`
  const links = NAV.map(([href, t]) => <a key={href} href={href} aria-current={href === at ? 'page' : undefined}>{t}</a>)
  const shut = () => { if (box.current) box.current.open = false }
  return (
    <>
      <nav className="brh__nav" aria-label="ניווט באתר">{links}</nav>
      <details className="brh__menu" ref={box} onClick={(e) => { if ((e.target as Element).closest('a')) shut() }} onKeyDown={(e) => { if (e.key === 'Escape' && box.current?.open) { shut(); box.current.querySelector('summary')?.focus() } }}>
        <summary aria-label="תפריט"><Menu aria-hidden="true" /></summary>
        <nav aria-label="ניווט באתר"><a href="#">דף הבית</a>{links}</nav>
      </details>
    </>
  )
}

/** Shared frame for the launch pages: the same sticky bar as the branches page, and the site footer. */
export function LaunchShell({ title, cta = 'פתחו קמפיין בחינם', ctaHref = brand.startHref, skin, children }: { title: string; cta?: string; ctaHref?: string; /** class with this page's own colours */ skin?: string; children: ReactNode }) {
  useReveal()
  useEffect(() => { document.title = title }, [title])
  return (
    <div className={skin}>
      <SkipLink />
      <header className="brh">
        <div className="container brh__in">
          <Button href={ctaHref} variant="dark" size="sm">{cta}</Button>
          <ShellNav />
          <Logo />
        </div>
      </header>
      <EmergencyBar />
      <main id="main" className="br">{children}</main>
      <Footer />
    </div>
  )
}

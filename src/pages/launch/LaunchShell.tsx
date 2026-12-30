import type { ReactNode } from 'react'
import { EmergencyBar } from '../../components/EmergencyBar'
import { useEffect } from 'react'
import { Button } from '../../components/ui/Button'
import { Logo } from '../../components/ui/Logo'
import { SkipLink } from '../../components/ui/a11y'
import { useReveal } from '../../components/ui/useReveal'
import { brand } from '../../config/brand'
import { Footer } from '../home/Closing'
import '../home/closing.css'
import '../branches/branches.css'
import './launch.css'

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
          <Logo />
        </div>
      </header>
      <EmergencyBar />
      <main id="main" className="br">{children}</main>
      <Footer />
    </div>
  )
}

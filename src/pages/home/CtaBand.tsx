import { ArrowLeft } from 'lucide-react'
import { Button } from '../../components/ui/Button'
import { brand } from '../../config/brand'
import './ctaband.css'

/** Slim call-to-action band that sits on the seam into a dark section. */
export function CtaBand() {
  return (
    <section className="ctab" aria-label="פתיחת קמפיין">
      <div className="container">
        <div className="ctab__band rv">
          <p className="ctab__text">
            רוצים לראות איך זה נראה בפועל?
            <b>פתחו קמפיין בחינם או צפו בקמפיין לדוגמה.</b>
          </p>
          <ArrowLeft className="ctab__arrow" aria-hidden="true" />
          <div className="ctab__btns">
            <Button href={brand.startHref} variant="dark" size="lg"><span className="ctab__l">פתחו קמפיין בחינם</span><span className="ctab__s">פתחו קמפיין</span></Button>
            <Button href="#examples" variant="white" size="lg">קמפיין לדוגמה</Button>
          </div>
        </div>
      </div>
    </section>
  )
}

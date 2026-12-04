import { CtaBand } from './CtaBand'
import { useReveal } from '../../components/ui/useReveal'
import { Header } from './Header'
import { Hero } from './Hero'
import { HowItWorks } from './HowItWorks'
import { Showcase } from './Showcase'
import { Orgs } from './Orgs'
import { Experience } from './Experience'
import { Advanced } from './Advanced'
import { Tools } from './Tools'
import { DashboardTeaser } from './DashboardTeaser'
import { Faq, FinalCta, Footer } from './Closing'
import { Pricing } from './Pricing'
import { Audiences } from './Audiences'
import './mobile.css'

export function HomePage() {
  useReveal()
  return (
    <>
      <a href="#main" className="skip">דילוג לתוכן</a>
      <Header />
      <main id="main">
        <Hero />
        <HowItWorks />
        <Experience />
        <Showcase />
        <Orgs />
        <Tools />
        <Advanced />
        <CtaBand />
        <Audiences />
        <DashboardTeaser />
        <Pricing />
        <Faq />
        <FinalCta />
      </main>
      <Footer />
    </>
  )
}

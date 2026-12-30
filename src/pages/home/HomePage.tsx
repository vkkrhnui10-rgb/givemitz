import { CtaBand } from './CtaBand'
import { EmergencyBar } from '../../components/EmergencyBar'
import { useReveal } from '../../components/ui/useReveal'
import { SkipLink } from '../../components/ui/a11y'
import { Header } from './Header'
import { Hero } from './Hero'
import { HowItWorks } from './HowItWorks'
import { Showcase } from './Showcase'
import { Orgs } from './Orgs'
import { Experience } from './Experience'
import { Wow } from '../places/Wow'
import { LiveQuiz } from './LiveQuiz'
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
      <SkipLink />
      <Header />
      <EmergencyBar />
      <main id="main">
        <Hero />
        <HowItWorks />
        <Experience />
        <Showcase />
        <Orgs />
        <section className="home-wow" aria-labelledby="wow-title"><div className="container"><Wow id="wow-title" hide={['quiz']} /></div></section>
        <LiveQuiz />
        <Tools />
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

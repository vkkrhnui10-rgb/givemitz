/**
 * One landing page per audience (ws-commerce, package 3): #/for/<slug>, served for search engines as /for/<slug>/
 * with its own head tags (scripts/marketing-pages.ts). Content: src/content/audiences.ts (real capabilities only).
 */
import { Suspense, lazy, type ComponentType } from 'react'
import { Award, BarChart3, CalendarClock, CheckCheck, Coins, EyeOff, FileSpreadsheet, Images, Link2, ListChecks, MonitorPlay, Plus, Smartphone, Target, Users } from 'lucide-react'
import { Button } from '../../components/ui/Button'
import { brand } from '../../config/brand'
import { AUDIENCES, CAPABILITIES, audienceBySlug, type CapabilityId } from '../../content/audiences'
import { LaunchShell } from './LaunchShell'
import { HeroSide } from '../places/HeroSide'
import { NotFoundPage } from '../misc/MiscPages'
import './audience.css'

const ICON: Record<CapabilityId, typeof Award> = { tasks: ListChecks, approval: CheckCheck, groups: Users, screen: MonitorPlay, links: Link2, team: Users, privacy: EyeOff, profiles: Smartphone, export: FileSpreadsheet, certificate: Award, studio: Images, goals: Target, doubleHour: CalendarClock, free: Coins }

/** Audiences with a page drawn for them. Each is its own chunk, so the shared template stays light. */
const OWN: Record<string, ComponentType> = {
  municipalities: lazy(() => import('./MunicipalityPage').then((m) => ({ default: m.MunicipalityPage }))),
  'good-deeds-day': lazy(() => import('./GoodDeedsDayPage').then((m) => ({ default: m.GoodDeedsDayPage }))),
}

export function AudiencePage({ slug }: { slug: string }) {
  const Own = Object.hasOwn(OWN, slug) ? OWN[slug] : null
  return Own ? <Suspense fallback={<div className="route-wait" aria-busy="true" />}><Own /></Suspense> : <Shared slug={slug} />
}

/** how the example campaign beside the opening words is dressed for each reader */
const LOOKS: Record<string, object> = {
  yeshivot: { template: 'luxury', name: 'תחרות החזרות של הישיבה', description: 'כל סדר וכל חזרה נספרים.', groupNames: ['שיעור א׳', 'שיעור ב׳', 'שיעור ג׳', 'שיעור ד׳'] },
  nonprofits: { template: 'garden', name: 'שבוע של נתינה', description: 'כל שעה של התנדבות נספרת.', groupNames: ['איסוף מזון', 'ביקורים', 'שיפוצים', 'הסעות'] },
}
const LOOK = { template: 'happy', name: 'המבצע שלנו', description: 'כל מעשה טוב מקדם את כולנו.', groupNames: ['קבוצה א׳', 'קבוצה ב׳', 'קבוצה ג׳', 'קבוצה ד׳'] }

function Shared({ slug }: { slug: string }) {
  const a = audienceBySlug(slug)
  if (!a) return <NotFoundPage />
  const org = a.slug === 'national-organizations'
  const others = AUDIENCES.filter((x) => x.slug !== a.slug)
  return (
    <LaunchShell title={a.title} cta={org ? 'דברו איתנו' : 'פתחו קמפיין בחינם'} ctaHref={org ? brand.waHref : brand.startHref}>
      <section className={`brhero aud-hero aud-hero--${a.accent} spl`}>
        <span className="aud-hero__mark" aria-hidden="true">g</span>{/* ws-brand: the Bingo "g" mark, as on the home page */}
        <div className="container">
          <div className="spl__t">
          <p className="eyebrow rv">{a.eyebrow}</p>
          <h1 className="h-display brhero__title rv" style={{ ['--i' as string]: 1 }}>{a.h1}<b>{a.h1b}</b></h1>
          <p className="brhero__lead rv" style={{ ['--i' as string]: 2 }}>{a.lead}</p>
          <p className="aud-what">GiveMitz היא אתר מבצע משלכם: המשתתפים מדווחים על מה שעשו, אתם מאשרים, וכולם רואים את ההתקדמות.</p>
          <div className="brhero__ctas rv" style={{ ['--i' as string]: 3 }}>
            {org ? <Button href={brand.waHref} variant="dark" size="lg">דברו איתנו על מסלול ארגוני</Button> : <Button href={brand.startHref} variant="dark" size="lg">פתחו קמפיין בחינם</Button>}
            <Button href="#/c/demo" variant="white" size="lg">צפו בקמפיין לדוגמה</Button>
          </div>
          </div>
          <HeroSide look={{ coverUrl: '', logoUrl: '', ...(LOOKS[a.slug] ?? LOOK) }} />
        </div>
      </section>

      <section className="brsec" aria-labelledby="aud-uses">
        <div className="container">
          <h2 id="aud-uses" className="h2 rv">מתי זה עוזר<b>לכם.</b></h2>
          <div className="aud-uses">
            {a.uses.map((u, n) => (
              <article key={u.t} className="aud-uses__card rv" style={{ ['--i' as string]: n % 3 }}>
                <BarChart3 aria-hidden="true" />
                <h3>{u.t}</h3>
                <p>{u.d}</p>
              </article>
            ))}
          </div>
        </div>
      </section>

      <section className="brsec aud-caps-sec" aria-labelledby="aud-caps">
        <div className="container">
          <h2 id="aud-caps" className="h2 rv">הכי חשוב<b>שתקבלו.</b></h2>
          <ul className="aud-caps">
            {a.caps.slice(0, 4).map((id, n) => { const c = CAPABILITIES[id]; const I = ICON[id]; return (
              <li key={id} className="rv" style={{ ['--i' as string]: n % 3 }}><I aria-hidden="true" /><div><h3>{c.t}</h3><p>{c.d}</p></div></li>
            ) })}
          </ul>
          <p className="aud-all"><a href="#/features">לכל היכולות</a></p>
          {a.minors && <p className="aud-note rv"><EyeOff aria-hidden="true" /> חלק מהמשתתפים הם ילדים ובני נוער. לכן לא מבקשים מהם מייל, טלפון או סיסמה, ושמות בדף הציבורי מוצגים רק לפי מה שבחרתם.</p>}
        </div>
      </section>

      <section className="brsec" aria-labelledby="aud-how">
        <div className="container">
          <h2 id="aud-how" className="h2 rv">שלושה צעדים<b>ויוצאים לדרך.</b></h2>
          <ol className="brsteps">
            {a.steps.map(([t, d], i) => (
              <li key={t} className="brsteps__s rv" style={{ ['--i' as string]: i }}>
                <span className="aud-num num" aria-hidden="true">{String(i + 1).padStart(2, '0')}</span>
                <h3>{t}</h3>
                <p>{d}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      <section className="faq" aria-labelledby="aud-faq">
        <div className="container faq__grid">
          <div className="faq__side"><h2 id="aud-faq" className="h2 rv">שאלות<b>שחוזרות.</b></h2></div>
          <div className="faq__list rv" style={{ ['--i' as string]: 1 }}>
            {a.faqs.map(([q, ans], i) => (
              <details key={q} className="faq__item" open={i === 0}>
                <summary><span>{q}</span><span className="faq__pm" aria-hidden="true"><Plus /></span></summary>
                <p>{ans}</p>
              </details>
            ))}
          </div>
        </div>
      </section>

      <section className="brfinal">
        <div className="container">
          <div className="brfinal__band rv">
            <div>
              <h2 className="brfinal__t">{org ? 'בואו נבנה את זה יחד.' : 'נסו קודם. תחליטו אחר כך.'}</h2>
              <p>{org ? 'ספרו לנו על הסניפים והמוסדות, ונציע מסלול ארגוני שמתאים לכם.' : 'פותחים קמפיין בחינם, רואים איך האנשים שלכם מגיבים, ומשדרגים רק כשצריך יותר מקום.'}</p>
            </div>
            <div className="brfinal__act">
              {org ? <Button href={brand.waHref} variant="dark" size="lg">דברו איתנו בוואטסאפ</Button> : <Button href={brand.startHref} variant="dark" size="lg">פתחו קמפיין בחינם</Button>}
              <a className="brfinal__wa" href="#/pricing">מסלולים ומחירים</a>
            </div>
          </div>
        </div>
      </section>

      <nav className="brsec aud-more" aria-label="עמודים לקהלים נוספים">
        <div className="container">
          <h2 className="aud-more__t">GiveMitz גם בשביל</h2>
          <ul>{others.map((o) => <li key={o.slug}><a href={`#/for/${o.slug}`}>{o.ogTitle}</a></li>)}</ul>
        </div>
      </nav>
    </LaunchShell>
  )
}

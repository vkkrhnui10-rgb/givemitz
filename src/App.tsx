import { Suspense, lazy } from 'react'
import { HomePage } from './pages/home/HomePage'
import { CampaignPage } from './pages/campaign/CampaignPage'
import { GroupPage } from './pages/campaign/GroupPage'
import { HelpPage, LoginPage, NotFoundPage } from './pages/misc/MiscPages'
import { ToastProvider } from './components/ui/kit'
import { useRoute } from './lib/router'

// Organiser-only screens load on demand, so a participant opening a campaign link downloads only what it needs.
const BranchesPage = lazy(() => import('./pages/branches/BranchesPage').then((m) => ({ default: m.BranchesPage })))
const StartPage = lazy(() => import('./pages/start/StartPage').then((m) => ({ default: m.StartPage })))
const DashboardPage = lazy(() => import('./pages/dashboard/DashboardPage').then((m) => ({ default: m.DashboardPage })))
const CampaignsPage = lazy(() => import('./pages/misc/CampaignsPage').then((m) => ({ default: m.CampaignsPage })))
const ScreenPage = lazy(() => import('./pages/screen/ScreenPage').then((m) => ({ default: m.ScreenPage })))
const ControlPage = lazy(() => import('./pages/control/ControlPage').then((m) => ({ default: m.ControlPage })))
const StaffPage = lazy(() => import('./pages/misc/StaffPage').then((m) => ({ default: m.StaffPage })))
const PayReturnPage = lazy(() => import('./pages/misc/PayReturnPage').then((m) => ({ default: m.PayReturnPage })))
const PricingPage = lazy(() => import('./pages/launch/PricingPage').then((m) => ({ default: m.PricingPage })))
const LegalPage = lazy(() => import('./pages/launch/LegalPage').then((m) => ({ default: m.LegalPage })))
const SchoolsPage = lazy(() => import('./pages/launch/SchoolsPage').then((m) => ({ default: m.SchoolsPage })))
const TeamAcceptPage = lazy(() => import('./pages/misc/TeamAcceptPage').then((m) => ({ default: m.TeamAcceptPage })))

export default function App() {
  const r = useRoute()
  return (
    <ToastProvider>
      {r.name === 'home' && <HomePage />}
      {r.name === 'login' && <LoginPage />}
      {r.name === 'campaign' && <CampaignPage key={r.slug} slug={r.slug} />}
      {r.name === 'group' && <GroupPage key={r.slug + r.group} slug={r.slug} groupId={r.group} />}
      {r.name === 'help' && <HelpPage />}
      {r.name === 'notfound' && <NotFoundPage />}
      <Suspense fallback={<div className="route-wait" aria-busy="true" />}>
        {r.name === 'start' && <StartPage />}
        {r.name === 'branches' && <BranchesPage />}
        {r.name === 'campaigns' && <CampaignsPage />}
        {r.name === 'dashboard' && <DashboardPage id={r.id} tab={r.tab} sub={r.sub} />}
        {r.name === 'team' && <TeamAcceptPage token={r.token} />}
        {r.name === 'staff' && <StaffPage key={r.id} id={r.id} />}
        {r.name === 'screen' && <ScreenPage key={r.slug} slug={r.slug} />}
        {r.name === 'control' && <ControlPage />}
        {r.name === 'pay' && <PayReturnPage key={r.orderId ?? ''} orderId={r.orderId} />}
        {r.name === 'pricing' && <PricingPage />}
        {(r.name === 'terms' || r.name === 'privacy' || r.name === 'accessibility') && <LegalPage key={r.name} doc={r.name} />}
        {r.name === 'schools' && <SchoolsPage />}
      </Suspense>
    </ToastProvider>
  )
}

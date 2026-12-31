import { Suspense, lazy, useLayoutEffect } from 'react'
import { HelpPage, LoginPage, NotFoundPage } from './pages/misc/MiscPages'
import { ResetPage } from './pages/misc/ResetPage'
import { ToastProvider } from './components/ui/kit'
import { useRoute } from './lib/router'
import { A11yMenu } from './features/a11y/A11yMenu'
import { RouteVoice } from './features/a11y/RouteVoice'
import { titleOf } from './features/a11y/titles'

/** Shown to a crowd or played against the clock: nothing may cover the screen. What was chosen before still holds there. */
const BARE = ['screen', 'cityScreen', 'quizScreen', 'quizHost', 'quiz']

// Every big screen is its own chunk, so a participant opening a campaign link (the most common visit, on a
// phone) downloads neither the marketing home page nor the organiser screens. index.html starts fetching the
// chunk of the route being opened in parallel with the entry (vite.config.ts `routePreload`), so the first
// screen does not wait for an extra round trip.
import { RouteBoundary } from './components/app/RouteBoundary' // ws-infra
const HomePage = lazy(() => import('./pages/home/HomePage').then((m) => ({ default: m.HomePage })))
const CampaignPage = lazy(() => import('./pages/campaign/CampaignPage').then((m) => ({ default: m.CampaignPage })))
const GroupPage = lazy(() => import('./pages/campaign/GroupPage').then((m) => ({ default: m.GroupPage })))
const BranchesPage = lazy(() => import('./pages/branches/BranchesPage').then((m) => ({ default: m.BranchesPage })))
const StartPage = lazy(() => import('./pages/start/StartPage').then((m) => ({ default: m.StartPage })))
const DashboardPage = lazy(() => import('./pages/dashboard/DashboardPage').then((m) => ({ default: m.DashboardPage })))
const CampaignsPage = lazy(() => import('./pages/misc/CampaignsPage').then((m) => ({ default: m.CampaignsPage })))
const ScreenPage = lazy(() => import('./pages/screen/ScreenPage').then((m) => ({ default: m.ScreenPage })))
const EmergencyPage = lazy(() => import('./pages/emergency/EmergencyPage').then((m) => ({ default: m.EmergencyPage })))
const ControlPage = lazy(() => import('./pages/control/ControlPage').then((m) => ({ default: m.ControlPage })))
const StaffPage = lazy(() => import('./pages/misc/StaffPage').then((m) => ({ default: m.StaffPage })))
const PayReturnPage = lazy(() => import('./pages/misc/PayReturnPage').then((m) => ({ default: m.PayReturnPage })))
const FeaturesPage = lazy(() => import('./pages/launch/FeaturesPage').then((m) => ({ default: m.FeaturesPage })))
const PricingPage = lazy(() => import('./pages/launch/PricingPage').then((m) => ({ default: m.PricingPage })))
const LegalPage = lazy(() => import('./pages/launch/LegalPage').then((m) => ({ default: m.LegalPage })))
const SchoolsPage = lazy(() => import('./pages/launch/SchoolsPage').then((m) => ({ default: m.SchoolsPage })))
// ---- ws-generator ----
const GeneratorPage = lazy(() => import('./pages/generator/GeneratorPage').then((m) => ({ default: m.GeneratorPage })))
const PackPage = lazy(() => import('./pages/generator/PackPage').then((m) => ({ default: m.PackPage })))
const DuplicatePage = lazy(() => import('./pages/generator/DuplicatePage').then((m) => ({ default: m.DuplicatePage })))
const AccountPage = lazy(() => import('./pages/account/AccountPage').then((m) => ({ default: m.AccountPage })))
const PurchasesPage = lazy(() => import('./pages/account/PurchasesPage').then((m) => ({ default: m.PurchasesPage }))) // ws-commerce
const AudiencePage = lazy(() => import('./pages/launch/AudiencePage').then((m) => ({ default: m.AudiencePage }))) // ws-commerce
const TeamAcceptPage = lazy(() => import('./pages/misc/TeamAcceptPage').then((m) => ({ default: m.TeamAcceptPage })))
const TransferAcceptPage = lazy(() => import('./features/ops/TransferAcceptPage').then((m) => ({ default: m.TransferAcceptPage }))) // ws-ops
const TeacherPage = lazy(() => import('./features/schools/TeacherPage').then((m) => ({ default: m.TeacherPage }))) // ws-schools
const ClaimPage = lazy(() => import('./features/schools/ClaimPage').then((m) => ({ default: m.ClaimPage }))) // ws-schools
const ClaudeConnectPage = lazy(() => import('./features/mcp/ClaudeConnectPage').then((m) => ({ default: m.ClaudeConnectPage }))) // ws-mcp
// ---- ws-city ----
const CityHubPage = lazy(() => import('./features/city/CityHubPage').then((m) => ({ default: m.CityHubPage })))
const CityManagePage = lazy(() => import('./features/city/CityManagePage').then((m) => ({ default: m.CityManagePage })))
const CityJoinPage = lazy(() => import('./features/city/CityJoinPage').then((m) => ({ default: m.CityJoinPage })))
const CityPublicPage = lazy(() => import('./features/city/CityPublicPage').then((m) => ({ default: m.CityPublicPage })))
// ---- GiveMitz Live ----
const QuizPlayPage = lazy(() => import('./features/quiz/PlayPage').then((m) => ({ default: m.PlayPage })))
const QuizHostPage = lazy(() => import('./features/quiz/HostPage').then((m) => ({ default: m.HostPage })))
const QuizJoinPage = lazy(() => import('./features/quiz/JoinPage').then((m) => ({ default: m.JoinPage })))
const QuizScreenPage = lazy(() => import('./features/quiz/ScreenPage').then((m) => ({ default: m.ScreenPage })))
const CityScreenPage = lazy(() => import('./features/city/CityScreenPage').then((m) => ({ default: m.CityScreenPage })))

const SITE_TITLE = document.title || 'GiveMitz'

export default function App() {
  const r = useRoute()
  // a page may set its own tab title (in an effect, which runs after this); leaving it must not leave its name behind
  const title = titleOf(r, SITE_TITLE)
  useLayoutEffect(() => { document.title = title }, [title])
  return (
    <ToastProvider>
      {r.name === 'login' && <LoginPage />}
      {r.name === 'reset' && <ResetPage />}
      {r.name === 'help' && <HelpPage guide={r.guide} />}
      {r.name === 'notfound' && <NotFoundPage />}
      {/* ws-infra: a route that fails to load or crashes shows a Hebrew state with reload, never a blank page */}
      <RouteBoundary key={r.name === 'dashboard' ? `dashboard:${r.id}` : JSON.stringify(r)}>
      <Suspense fallback={<div className="route-wait" aria-busy="true" />}>
        {r.name === 'home' && <HomePage />}
        {r.name === 'campaign' && <CampaignPage key={r.slug} slug={r.slug} />}
        {r.name === 'group' && <GroupPage key={r.slug + r.group} slug={r.slug} groupId={r.group} />}
        {r.name === 'start' && <StartPage />}
        {r.name === 'branches' && <BranchesPage />}
        {r.name === 'campaigns' && <CampaignsPage />}
        {r.name === 'dashboard' && <DashboardPage id={r.id} tab={r.tab} />}
        {r.name === 'team' && <TeamAcceptPage token={r.token} />}
        {r.name === 'transfer' && <TransferAcceptPage token={r.token} />}
        {r.name === 'staff' && <StaffPage key={r.id} id={r.id} />}
        {r.name === 'screen' && <ScreenPage key={r.slug} slug={r.slug} />}
        {r.name === 'control' && <ControlPage />}
        {r.name === 'emergency' && <EmergencyPage />}
        {r.name === 'pay' && <PayReturnPage key={r.orderId ?? ''} orderId={r.orderId} />}
        {r.name === 'pricing' && <PricingPage />}
        {r.name === 'features' && <FeaturesPage />}
        {(r.name === 'terms' || r.name === 'privacy' || r.name === 'accessibility') && <LegalPage key={r.name} doc={r.name} at={r.name === 'terms' ? r.at : undefined} />}
        {r.name === 'schools' && <SchoolsPage key={r.remote ? 'remote' : 'all'} remote={r.remote} />}
        {r.name === 'generator' && <GeneratorPage />}
        {r.name === 'pack' && <PackPage key={r.id} id={r.id} />}
        {r.name === 'duplicate' && <DuplicatePage key={r.id} id={r.id} />}
        {r.name === 'account' && <AccountPage />}
        {r.name === 'purchases' && <PurchasesPage />}
        {r.name === 'audience' && <AudiencePage key={r.slug} slug={r.slug} />}
        {r.name === 'teach' && <TeacherPage key={r.id} id={r.id} />}{/* ws-schools */}
        {r.name === 'claim' && <ClaimPage key={r.slug} slug={r.slug} />}{/* ws-schools */}
        {r.name === 'claudeConnect' && <ClaudeConnectPage key={r.authorizationId ?? ''} authorizationId={r.authorizationId} />}
        {/* ---- ws-city ---- */}
        {r.name === 'quiz' && <QuizPlayPage key={r.code} code={r.code} />}
        {r.name === 'quizJoin' && <QuizJoinPage />}
        {r.name === 'quizHost' && <QuizHostPage key={r.runId} campaignId={r.campaignId} runId={r.runId} />}
        {r.name === 'quizScreen' && <QuizScreenPage key={r.code} code={r.code} k={r.key} />}
        {r.name === 'cityHub' && <CityHubPage />}
        {r.name === 'cityManage' && <CityManagePage key={r.id} id={r.id} />}
        {r.name === 'cityJoin' && <CityJoinPage key={r.code ?? ''} code={r.code} />}
        {r.name === 'cityView' && <CityPublicPage key={r.slug} slug={r.slug} />}
        {r.name === 'cityScreen' && <CityScreenPage key={r.slug} slug={r.slug} />}
      </Suspense>
      </RouteBoundary>
      <RouteVoice at={title} />
      <A11yMenu button={!BARE.includes(r.name)} />
    </ToastProvider>
  )
}

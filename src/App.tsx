import { HomePage } from './pages/home/HomePage'
import { StartPage } from './pages/start/StartPage'
import { CampaignPage } from './pages/campaign/CampaignPage'
import { GroupPage } from './pages/campaign/GroupPage'
import { DashboardPage } from './pages/dashboard/DashboardPage'
import { CampaignsPage } from './pages/misc/CampaignsPage'
import { HelpPage, LoginPage, NotFoundPage } from './pages/misc/MiscPages'
import { TeamAcceptPage } from './pages/misc/TeamAcceptPage'
import { ToastProvider } from './components/ui/kit'
import { useRoute } from './lib/router'

export default function App() {
  const r = useRoute()
  return (
    <ToastProvider>
      {r.name === 'home' && <HomePage />}
      {r.name === 'start' && <StartPage />}
      {r.name === 'login' && <LoginPage />}
      {r.name === 'campaigns' && <CampaignsPage />}
      {r.name === 'dashboard' && <DashboardPage id={r.id} tab={r.tab} />}
      {r.name === 'campaign' && <CampaignPage key={r.slug} slug={r.slug} />}
      {r.name === 'group' && <GroupPage key={r.slug + r.group} slug={r.slug} groupId={r.group} />}
      {r.name === 'help' && <HelpPage />}
      {r.name === 'team' && <TeamAcceptPage token={r.token} />}
      {r.name === 'notfound' && <NotFoundPage />}
    </ToastProvider>
  )
}

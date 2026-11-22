import { useEffect, useState } from 'react'
import { HomePage } from './pages/home/HomePage'
import { DashboardPage } from './pages/dashboard/DashboardPage'
import { StartPage } from './pages/start/StartPage'

const route = () => (window.location.hash.startsWith('#/dashboard') ? 'dash' : window.location.hash.startsWith('#/start') ? 'start' : 'home')

export default function App() {
  const [r, setR] = useState(route)
  useEffect(() => {
    const on = () => {
      setR(route())
      if (route() !== 'home') window.scrollTo(0, 0)
    }
    window.addEventListener('hashchange', on)
    return () => window.removeEventListener('hashchange', on)
  }, [])
  return r === 'dash' ? <DashboardPage /> : r === 'start' ? <StartPage /> : <HomePage />
}

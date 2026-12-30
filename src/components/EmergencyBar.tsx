/** The line over every public page while emergency mode is on. It also marks the page, so the colours turn serious. */
import { useEffect } from 'react'
import { isPreview, setPreview, useEmergency } from '../lib/emergency'
import './emergency.css'

export function EmergencyBar() {
  const war = useEmergency()
  useEffect(() => {
    if (!war) return
    document.documentElement.dataset.emergency = 'on'
    return () => { delete document.documentElement.dataset.emergency }
  }, [war])
  if (!war) return null
  return <p className="emg" role="note"><i aria-hidden="true" /><b>{war}</b><span>כולם מתגייסים: תהילים ומעשים טובים לניצחון</span>{isPreview() && <button type="button" onClick={() => setPreview('')}>לתצוגה רגילה</button>}</p>
}

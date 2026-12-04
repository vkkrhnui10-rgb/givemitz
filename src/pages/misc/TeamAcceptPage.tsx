/**
 * Accepting a team invite. The token is read once from the URL and removed from the address bar at once,
 * so it does not stay in history or get copied along with the page link.
 */
import { useEffect, useRef, useState } from 'react'
import { Lock, UserCheck, UsersRound } from 'lucide-react'
import { api, type Account } from '../../api'
import { errorText } from '../../lib/errors'
import { link } from '../../lib/router'
import { Btn, StateScreen } from '../../components/ui/kit'
import { ROLE_LABEL } from '../../domain/team'

export function TeamAcceptPage({ token }: { token: string }) {
  const tok = useRef(token)
  const [acc, setAcc] = useState<Account | null | undefined>(undefined)
  const [state, setState] = useState<{ busy?: boolean; err?: string; done?: { campaignId: string; role: keyof typeof ROLE_LABEL } }>({})
  useEffect(() => {
    if (token !== '-') { try { sessionStorage.setItem('gm:team-invite', token) } catch { /* ignore */ } }
    history.replaceState(null, '', `${location.pathname}#/team/-`)
    api.auth.current().then((a) => { if (a) { try { sessionStorage.removeItem('gm:after-login') } catch { /* ignore */ } } setAcc(a) }, () => setAcc(null))
  }, [token])
  if (tok.current === '-') { try { tok.current = sessionStorage.getItem('gm:team-invite') ?? '-' } catch { /* ignore */ } }

  if (acc === undefined) return <StateScreen icon={<UsersRound />} title="רגע…">בודקים את ההזמנה.</StateScreen>
  if (!acc) return <StateScreen icon={<Lock />} color="sky" title="הזמנה לצוות של קמפיין" actions={<Btn variant="dark" onClick={() => { try { sessionStorage.setItem('gm:after-login', '#/team/-') } catch { /* ignore */ } location.hash = '#/login' }}>התחברות</Btn>}>כדי להצטרף, התחברו עם כתובת המייל שאליה נשלחה ההזמנה. אחרי ההתחברות תחזרו לכאן.</StateScreen>
  if (state.done) return <StateScreen icon={<UserCheck />} color="sky" title="הצטרפתם לצוות!" actions={<Btn variant="dark" href={link.dashboard(state.done.campaignId)}>לדשבורד הקמפיין</Btn>}>התפקיד שלכם: {ROLE_LABEL[state.done.role].t}.</StateScreen>
  const accept = async () => {
    setState({ busy: true })
    try {
      const done = await api.team.accept(tok.current)
      try { sessionStorage.removeItem('gm:team-invite') } catch { /* ignore */ }
      setState({ done })
    } catch (x) { setState({ err: errorText(x) }) }
  }
  return (
    <StateScreen icon={<UsersRound />} color="sky" title="הזמנה לצוות של קמפיין" actions={<Btn variant="dark" busy={state.busy} onClick={accept}>הצטרפות לצוות</Btn>}>
      מחוברים בתור <b dir="ltr">{acc.email}</b>. ההזמנה תעבוד רק אם היא נשלחה למייל הזה.{state.err && <><br /><b>{state.err}</b></>}
    </StateScreen>
  )
}

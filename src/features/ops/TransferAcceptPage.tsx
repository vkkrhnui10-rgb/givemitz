/**
 * Accepting a campaign ownership transfer (R58, step 2 of 2). Like a team invite: the token is read once from the URL
 * and removed from the address bar at once; it works only for the signed-in account whose VERIFIED e-mail it was made for.
 */
import { useEffect, useRef, useState } from 'react'
import { ArrowLeftRight, Lock } from 'lucide-react'
import { api, type Account } from '../../api'
import { opsAccount } from '../../api/ops'
import { ForbiddenError } from '../../api/contracts'
import { errorText } from '../../lib/errors'
import { Btn, StateScreen } from '../../components/ui/kit'

const KEY = 'gm:transfer-token'
export function TransferAcceptPage({ token }: { token: string }) {
  const tok = useRef(token)
  const [acc, setAcc] = useState<Account | null | undefined>(undefined)
  const [st, setSt] = useState<{ busy?: 'accept' | 'decline'; err?: string; done?: 'accepted' | 'declined'; campaignId?: string }>({})
  useEffect(() => {
    if (token !== '-') { try { sessionStorage.setItem(KEY, token) } catch { /* ignore */ } }
    history.replaceState(null, '', `${location.pathname}#/transfer/-`)
    api.auth.current().then(setAcc, () => setAcc(null))
  }, [token])
  if (tok.current === '-') { try { tok.current = sessionStorage.getItem(KEY) ?? '-' } catch { /* ignore */ } }
  const org = opsAccount().org
  if (acc === undefined) return <StateScreen icon={<ArrowLeftRight />} title="רגע…">בודקים את ההעברה.</StateScreen>
  if (!acc) return <StateScreen icon={<Lock />} color="sky" title="קיבלתם קמפיין" actions={<Btn variant="dark" onClick={() => { try { sessionStorage.setItem('gm:after-login', '#/transfer/-') } catch { /* ignore */ } location.hash = '#/login' }}>התחברות</Btn>}>כדי לקבל את הקמפיין, התחברו עם כתובת המייל שאליה הוא הועבר. אחרי ההתחברות תחזרו לכאן.</StateScreen>
  if (!org) return <StateScreen icon={<ArrowLeftRight />} title="העברת קמפיינים עוד לא פתוחה">העברת בעלות עוד לא זמינה.</StateScreen>
  if (st.done === 'accepted') return <StateScreen icon={<ArrowLeftRight />} color="sky" title="הקמפיין שלכם עכשיו" actions={<Btn variant="dark" href={st.campaignId ? `#/dashboard/${st.campaignId}` : '#/campaigns'}>לניהול הקמפיין</Btn>}>הבעלות עברה לחשבון שלכם, וכל הנתונים נשמרו.</StateScreen>
  if (st.done === 'declined') return <StateScreen icon={<ArrowLeftRight />} title="ההעברה נדחתה" actions={<Btn variant="ghost" href="#/campaigns">לקמפיינים שלי</Btn>}>הקמפיין נשאר אצל הבעלים הקודמים.</StateScreen>
  const run = async (kind: 'accept' | 'decline') => {
    setSt({ busy: kind })
    try {
      const r = kind === 'accept' ? await org.acceptTransfer(tok.current) : (await org.declineTransfer(tok.current), { campaignId: '' })
      try { sessionStorage.removeItem(KEY) } catch { /* ignore */ }
      setSt({ done: kind === 'accept' ? 'accepted' : 'declined', campaignId: r.campaignId })
    } catch (x) { setSt({ err: x instanceof ForbiddenError ? 'הקישור לא שייך לחשבון הזה, כבר נוצל או שפג תוקפו. היכנסו עם המייל שאליו נוצר הקישור, או בקשו קישור חדש.' : errorText(x) }) }
  }
  return (
    <StateScreen icon={<ArrowLeftRight />} color="sky" title="העברת בעלות על קמפיין" actions={<><Btn variant="ghost" busy={st.busy === 'decline'} onClick={() => run('decline')}>לא, תודה</Btn><Btn variant="dark" busy={st.busy === 'accept'} onClick={() => run('accept')}>קבלת הקמפיין</Btn></>}>
      מחוברים בתור <b dir="ltr">{acc.email}</b>. ההעברה תעבוד רק אם היא נוצרה למייל הזה. אחרי הקבלה הקמפיין, המשתתפים והנתונים יעברו לחשבון שלכם.{st.err && <><br /><b role="alert">{st.err}</b></>}
    </StateScreen>
  )
}

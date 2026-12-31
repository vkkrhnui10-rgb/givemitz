/** "הפרופיל שלי": the manager's own avatar (an animal, never a letter) opening a short menu with everything personal.
 *  A disclosure of plain links (not an ARIA menu: Tab moves through it like any list of links). Escape closes it and
 *  gives focus back to the avatar, so a keyboard user is never left inside a menu that hangs open. */
import { useEffect, useRef, useState, type KeyboardEvent } from 'react'
import { FolderOpen, LifeBuoy, LogOut, ShieldCheck, ShoppingBag, UserRound } from 'lucide-react'
import { api, RejectedError } from '../../api'
import { Avatar, KINDS, KIND_LABEL, avatarString, nameAvatar, parseAvatar, validAvatar } from '../../features/quiz/avatars'
import './profile.css'

const KEY = 'givemitz:me:avatar'
const read = (name: string) => { try { const v = localStorage.getItem(KEY); if (v && validAvatar(v)) return v } catch { /* private mode */ } return nameAvatar(name) }

/** The platform's own operator gets a link to the control page. Asked once a visit, when the menu is first opened; the server decides. */
const BOSS = 'givemitz:operator'
const isBoss = (): boolean | null => { try { const v = sessionStorage.getItem(BOSS); return v === null ? null : v === '1' } catch { return null } }
async function askBoss(): Promise<boolean> {
  if (api.mode !== 'live' || !api.admin?.available()) return false
  const yes = await api.admin.capabilities().then(() => true, (e) => (e instanceof RejectedError && (e.code === 'MFA_REQUIRED' || e.code === 'REAUTH_REQUIRED') ? null : false))
  // before the second step the server does not say who is an operator: the control page itself remembers it (ControlPage)
  const v = yes ?? localStorage.getItem(BOSS) === '1'
  try { sessionStorage.setItem(BOSS, v ? '1' : '0') } catch { /* asked again */ }
  return v
}

export function ProfileMenu({ name, email }: { name: string; email?: string }) {
  const [av, setAv] = useState(() => read(name))
  const [pick, setPick] = useState(false)
  const [boss, setBoss] = useState(isBoss)
  const ref = useRef<HTMLDetailsElement>(null)
  useEffect(() => {
    const close = (e: MouseEvent) => { if (ref.current?.open && !ref.current.contains(e.target as Node)) ref.current.open = false }
    document.addEventListener('click', close)
    return () => document.removeEventListener('click', close)
  }, [])
  const onKey = (e: KeyboardEvent<HTMLDetailsElement>) => {
    if (e.key !== 'Escape' || !ref.current?.open) return
    e.preventDefault()
    ref.current.open = false
    ref.current.querySelector('summary')?.focus()
  }
  const choose = (k: (typeof KINDS)[number]) => {
    const v = avatarString(k, parseAvatar(av).color, parseAvatar(av).acc)
    setAv(v); try { localStorage.setItem(KEY, v) } catch { /* ignore */ }
  }
  return (
    <details className="pm" ref={ref} onToggle={() => { setPick(false); if (ref.current?.open && isBoss() === null) void askBoss().then(setBoss) }} onKeyDown={onKey}>
      <summary aria-label={`הפרופיל שלי: ${name}`} title="הפרופיל שלי"><Avatar a={av} size={42} /></summary>
      <div className="pm__menu">
        <div className="pm__who">
          <button type="button" className="pm__av" onClick={() => setPick((p) => !p)} aria-label="החלפת הדמות שלי" aria-expanded={pick}><Avatar a={av} size={56} /><small>החלפה</small></button>
          <div><b>{name}</b>{email && <small dir="ltr">{email}</small>}</div>
        </div>
        {pick && <div className="pm__pick" role="group" aria-label="בחירת דמות">{KINDS.map((k) => <button key={k} type="button" aria-label={KIND_LABEL[k]} aria-pressed={parseAvatar(av).kind === k} onClick={() => choose(k)}><Avatar a={avatarString(k, parseAvatar(av).color, 0)} size={34} /></button>)}</div>}
        <a href="#/campaigns"><FolderOpen /> הקמפיינים שלי</a>
        {api.commerce?.available() && <a href="#/purchases"><ShoppingBag /> רכישות וחשבוניות</a>}
        <a href="#/account"><UserRound /> החשבון שלי</a>
        {boss && <a href="#/control"><ShieldCheck /> ניהול המערכת</a>}
        <a href="#/help"><LifeBuoy /> מרכז הדרכה</a>
        <button type="button" onClick={async () => { await api.auth.signOut(); window.location.hash = '#' }}><LogOut /> התנתקות</button>
      </div>
    </details>
  )
}

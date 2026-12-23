/** "הפרופיל שלי": the manager's own avatar (an animal, never a letter) opening a short menu with everything personal. */
import { useEffect, useRef, useState } from 'react'
import { FolderOpen, LifeBuoy, LogOut, ShoppingBag, UserRound } from 'lucide-react'
import { api } from '../../api'
import { Avatar, KINDS, KIND_LABEL, avatarString, nameAvatar, parseAvatar, validAvatar } from '../../features/quiz/avatars'
import './profile.css'

const KEY = 'givemitz:me:avatar'
const read = (name: string) => { try { const v = localStorage.getItem(KEY); if (v && validAvatar(v)) return v } catch { /* private mode */ } return nameAvatar(name) }

export function ProfileMenu({ name, email }: { name: string; email?: string }) {
  const [av, setAv] = useState(() => read(name))
  const [pick, setPick] = useState(false)
  const ref = useRef<HTMLDetailsElement>(null)
  useEffect(() => {
    const close = (e: MouseEvent) => { if (ref.current?.open && !ref.current.contains(e.target as Node)) ref.current.open = false }
    document.addEventListener('click', close)
    return () => document.removeEventListener('click', close)
  }, [])
  const choose = (k: (typeof KINDS)[number]) => {
    const v = avatarString(k, parseAvatar(av).color, parseAvatar(av).acc)
    setAv(v); try { localStorage.setItem(KEY, v) } catch { /* ignore */ }
  }
  return (
    <details className="pm" ref={ref} onToggle={() => setPick(false)}>
      <summary aria-label={`הפרופיל שלי: ${name}`} title="הפרופיל שלי"><Avatar a={av} size={42} /></summary>
      <div className="pm__menu" role="menu">
        <div className="pm__who">
          <button type="button" className="pm__av" onClick={() => setPick((p) => !p)} aria-label="החלפת הדמות שלי" aria-expanded={pick}><Avatar a={av} size={56} /><small>החלפה</small></button>
          <div><b>{name}</b>{email && <small dir="ltr">{email}</small>}</div>
        </div>
        {pick && <div className="pm__pick" role="group" aria-label="בחירת דמות">{KINDS.map((k) => <button key={k} type="button" aria-label={KIND_LABEL[k]} aria-pressed={parseAvatar(av).kind === k} onClick={() => choose(k)}><Avatar a={avatarString(k, parseAvatar(av).color, 0)} size={34} /></button>)}</div>}
        <a role="menuitem" href="#/campaigns"><FolderOpen /> הקמפיינים שלי</a>
        {api.commerce?.available() && <a role="menuitem" href="#/purchases"><ShoppingBag /> רכישות וחשבוניות</a>}
        <a role="menuitem" href="#/account"><UserRound /> החשבון שלי</a>
        <a role="menuitem" href="#/help"><LifeBuoy /> מרכז הדרכה</a>
        <button type="button" role="menuitem" onClick={async () => { await api.auth.signOut(); window.location.hash = '#' }}><LogOut /> התנתקות</button>
      </div>
    </details>
  )
}

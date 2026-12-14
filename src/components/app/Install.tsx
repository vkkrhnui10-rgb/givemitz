/** "Install as an app". Chrome/Edge/Android offer it through beforeinstallprompt; elsewhere (iPhone) a short how-to. */
import { useEffect, useState } from 'react'
import { Smartphone } from 'lucide-react'
import { Btn, useToast } from '../ui/kit'

type Prompt = Event & { prompt: () => Promise<void> }
let saved: Prompt | null = null
if (typeof window !== 'undefined') window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); saved = e as Prompt })

export function InstallBtn({ label = 'אפליקציה', compact }: { label?: string; compact?: boolean }) {
  const toast = useToast()
  const [ev, setEv] = useState<Prompt | null>(saved)
  useEffect(() => { const h = (e: Event) => { e.preventDefault(); saved = e as Prompt; setEv(saved) }; window.addEventListener('beforeinstallprompt', h); return () => window.removeEventListener('beforeinstallprompt', h) }, [])
  if (typeof matchMedia === 'function' && matchMedia('(display-mode: standalone)').matches) return null // already installed
  return (
    <Btn size="sm" variant="ghost" aria-label="התקנה כאפליקציה" onClick={() => {
      if (ev) { void ev.prompt(); saved = null; setEv(null); return }
      const ios = /iphone|ipad|ipod/i.test(navigator.userAgent)
      toast(ios ? 'באייפון: לוחצים על כפתור השיתוף ⬆️ ובוחרים "הוספה למסך הבית".' : 'בכרום: תפריט ⋮ ← "התקנת האפליקציה" או "הוספה למסך הבית".', 'ok')
    }}><Smartphone aria-hidden="true" />{compact ? <span className="mx__lbl">{label}</span> : label}</Btn>
  )
}

/** On a campaign page the installed app should open that campaign, with its name: the manifest is swapped while the page is open. */
export function useCampaignManifest(slug: string, name: string) {
  useEffect(() => {
    const el = document.querySelector<HTMLLinkElement>('link[rel="manifest"]')
    if (!el) return
    const prev = el.getAttribute('href') ?? 'manifest.webmanifest'
    let url = '', live = true
    const base = location.href.split('#')[0]
    fetch(new URL(prev, base).href).then((r) => r.json()).then((m: { icons?: { src: string }[] }) => {
      if (!live) return
      const out = { ...m, name, short_name: name.length > 14 ? name.slice(0, 14) : name, start_url: `${base}#/c/${slug}`, scope: base, icons: (m.icons ?? []).map((i) => ({ ...i, src: new URL(i.src, base).href })) }
      url = URL.createObjectURL(new Blob([JSON.stringify(out)], { type: 'application/manifest+json' }))
      el.setAttribute('href', url)
    }).catch(() => { /* keep the general manifest */ })
    return () => { live = false; el.setAttribute('href', prev); if (url) URL.revokeObjectURL(url) }
  }, [slug, name])
}

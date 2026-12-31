/** "Install as an app". Chrome/Edge/Android offer it through beforeinstallprompt; elsewhere (iPhone, iPad, Safari, Firefox) a short how-to. */
import { siteRoot } from '../../lib/paths'
import { useEffect, useState } from 'react'
import { Smartphone } from 'lucide-react'
import { Btn, useToast } from '../ui/kit'
import { installHint, isInstalled } from '../../features/participant/pwa'

type Prompt = Event & { prompt: () => Promise<void> }
let saved: Prompt | null = null
if (typeof window !== 'undefined') window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); saved = e as Prompt })

export function InstallBtn({ label = 'אפליקציה', compact }: { label?: string; compact?: boolean }) {
  const toast = useToast()
  const [ev, setEv] = useState<Prompt | null>(saved)
  useEffect(() => { const h = (e: Event) => { e.preventDefault(); saved = e as Prompt; setEv(saved) }; window.addEventListener('beforeinstallprompt', h); return () => window.removeEventListener('beforeinstallprompt', h) }, [])
  if (isInstalled()) return null // already installed (iPhone also says so through navigator.standalone)
  return (
    <Btn size="sm" variant="ghost" aria-label={label} onClick={() => {
      if (ev) { void ev.prompt(); saved = null; setEv(null); return }
      toast(installHint(), 'ok') // no install prompt here (iPhone, iPad, Safari, Firefox): how to do it by hand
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
    const base = `${location.origin}${siteRoot()}`
    fetch(new URL(prev, location.href).href).then((r) => r.json()).then((m: { icons?: { src: string }[] }) => {
      if (!live) return
      const out = { ...m, name, short_name: name.length > 14 ? name.slice(0, 14) : name, start_url: `${base}#/c/${slug}`, scope: base, icons: (m.icons ?? []).map((i) => ({ ...i, src: new URL(i.src, base).href })) }
      url = URL.createObjectURL(new Blob([JSON.stringify(out)], { type: 'application/manifest+json' }))
      el.setAttribute('href', url)
    }).catch(() => { /* keep the general manifest */ })
    return () => { live = false; el.setAttribute('href', prev); if (url) URL.revokeObjectURL(url) }
  }, [slug, name])
}

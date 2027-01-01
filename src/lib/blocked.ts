/**
 * Filtered internet. Many of the people we serve surf behind a filter that answers a photo of people with an empty
 * picture of one pixel, which a page then stretches into a white wall. Such a picture is treated as no picture: an
 * <img> steps aside and shows the ground behind it, and a campaign's cover falls back to the template's own colours.
 */
import { useEffect, useState } from 'react'

const empty = (i: HTMLImageElement) => i.naturalWidth > 0 && i.naturalWidth <= 2 && i.naturalHeight <= 2

/** Once, before the first draw. `load` does not bubble, so it is caught on the way down. */
export function watchBlocked() {
  document.addEventListener('load', (e) => { const t = e.target; if (t instanceof HTMLImageElement) t.toggleAttribute('data-blocked', empty(t)) }, true)
}

/** The cover if it can be seen here, otherwise null. */
export function useSeenCover<T extends string | null | undefined>(url: T): T | null {
  const [bad, setBad] = useState<string | null>(null)
  useEffect(() => {
    if (!url || url.startsWith('data:') || typeof Image === 'undefined') return
    let on = true
    const i = new Image()
    i.onload = () => { if (on && empty(i)) setBad(url) }
    i.src = url
    return () => { on = false }
  }, [url])
  return url && bad === url ? null : url
}

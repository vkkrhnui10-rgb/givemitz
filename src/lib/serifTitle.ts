import { useEffect } from 'react'

let asked = false
/** Taamey Ashkenaz, the lettering of a sefer (licence beside the file), fetched only where a campaign's name is set in it. */
export function SerifTitleFont() {
  useEffect(() => {
    if (asked || typeof FontFace === 'undefined' || !document.fonts) return
    asked = true
    const f = new FontFace('TaameyAshkenaz', 'url(/studio-fonts/TaameyAshkenaz.woff2)', { weight: '100 900' })
    document.fonts.add(f)
    f.load().catch(() => { asked = false })
  }, [])
  return null
}

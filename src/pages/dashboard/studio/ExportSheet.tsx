/**
 * Export: numbers are read again from the server, the person looks once, then shares (phone share sheet, where
 * WhatsApp is) or downloads. Full screen on a phone so the flyer is seen at the size it will be sent.
 */
import { useEffect, useRef, useState } from 'react'
import { Check, Download, Share2, X } from 'lucide-react'
import { factsFor } from 'gm/studio/editor-model.mjs'
import { validatePro } from 'gm/studio/pro-model.mjs'
import { decodeImage } from 'gm/studio/editor-render.mjs'
import { api } from '../../../api'
import type { FlyerDraft, ProDoc, StudioFont, StudioFormat } from '../../../domain/studio'
import { FORMATS, FORMAT_LABEL } from '../../../domain/studio'
import { Banner, Btn, IconBtn, Skel, useToast } from '../../../components/ui/kit'
import { useDash } from '../ctx'
import { exportPro } from './proRender'
import { recompose } from './compose'
import { loadStudioFont } from './fonts'
import { downloadBlob, loadFlyerFont, shareBlob, studioError, timeHe } from './util'

export function ExportSheet({ doc, name, fonts, onClose }: { doc: ProDoc; name: string; fonts: StudioFont[]; onClose: () => void }) {
  const { c } = useDash()
  const toast = useToast()
  const [draft, setDraft] = useState<FlyerDraft | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [png, setPng] = useState<{ blob: Blob; url: string } | null>(null)
  const [ok, setOk] = useState(false)
  const [busy, setBusy] = useState(false)
  // Another size for this send (a WhatsApp status, say) without changing the saved design.
  const [format, setFormat] = useState<StudioFormat>(doc.base.format)
  const box = useRef<HTMLDivElement>(null)
  const file = `${(name || 'פלייר').replace(/[\\/:*?"<>|]+/g, ' ').trim().slice(0, 60)}${format === doc.base.format ? '' : ` - ${FORMAT_LABEL[format].t}`}.png`

  useEffect(() => {
    let on = true
    ;(async () => {
      try {
        const d = await api.studio.draft(c.id, doc.base.type)
        await loadFlyerFont()
        const facts = factsFor({ metrics: d.metrics, group_scoped: d.groupScoped })
        const has = { value: !!facts.value, unit: !!facts.unit, second: !!facts.second, third: !!facts.third }
        const v: ProDoc = validatePro(format === doc.base.format ? doc : recompose(doc, { ...doc.base, format }, has))
        const byId = (id: string | null) => fonts.find((f) => f.id === id) ?? null
        const [font, numberFont] = await Promise.all([loadStudioFont(byId(v.base.fontId)), loadStudioFont(byId(v.base.numberFontId))])
        const list: [string, string | null][] = [['background', v.base.background], ['logo', v.base.logo], ...v.assets.map((a) => [a.id, a.data] as [string, string])]
        const imgs = Object.fromEntries(await Promise.all(list.map(async ([k, s]) => [k, await decodeImage(s).catch(() => null)] as const)))
        const blob = await exportPro(v, facts, { font, numberFont, imgs })
        if (on) { setDraft(d); setPng({ blob, url: URL.createObjectURL(blob) }) }
      } catch (e) { if (on) setErr(studioError(e)) }
    })()
    return () => { on = false }
  }, [c.id, doc, fonts, format])
  useEffect(() => () => { if (png) URL.revokeObjectURL(png.url) }, [png])
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); onClose() } }
    document.addEventListener('keydown', k, true)
    setTimeout(() => box.current?.querySelector<HTMLElement>('button')?.focus(), 30)
    return () => { document.removeEventListener('keydown', k, true); prev?.focus?.() }
  }, [onClose])

  const share = async () => {
    if (!png) return
    setBusy(true)
    const r = await shareBlob(png.blob, file, name)
    setBusy(false)
    if (r === false) { downloadBlob(png.blob, file); toast('התמונה ירדה למכשיר. אפשר לצרף אותה ב-WhatsApp.', 'info') }
  }

  return (
    <div className="sd-exp" role="dialog" aria-modal="true" aria-labelledby="sd-exp-h" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={box} className="sd-exp__box">
        <header className="sd-exp__top">
          <IconBtn label="סגירה" onClick={onClose}><X /></IconBtn>
          <div><h2 id="sd-exp-h">לפני ששולחים</h2><p>{draft ? `המספרים נקראו עכשיו מהשרת, נכון לשעה ${timeHe(draft.asOf)}.` : 'קוראים את המספרים העדכניים…'}</p></div>
        </header>
        <div className="sd-exp__pic">
          {err && <Banner tone="danger">{err}</Banner>}
          {!err && !png && <Skel h={320} r={16} />}
          {png && <img src={png.url} alt={`הפלייר "${name}" כפי שיישלח`} />}
        </div>
        <footer className="sd-exp__foot">
          <div className="sd-exp__sizes" role="radiogroup" aria-label="גודל">
            {FORMATS.map((f) => <button key={f} type="button" className="ui-tile" role="radio" aria-checked={format === f} onClick={() => { if (f !== format) { setPng(null); setOk(false); setFormat(f as StudioFormat) } }}><b>{FORMAT_LABEL[f].t}</b><small className="num" dir="ltr">{FORMAT_LABEL[f].d}</small></button>)}
          </div>
          {format !== doc.base.format && <p className="sd-exp__note">בגודל הזה חלקי התבנית מסתדרים מחדש, ומה שהוספתם נשאר במקומו היחסי. העיצוב השמור לא משתנה.</p>}
          {draft?.provisional && <Banner tone="warn">התוצאות עוד לא סופיות, ועל הפלייר כתוב "עד כה".</Banner>}
          {png && (
            <label className={`sd-exp__check${ok ? ' is-on' : ''}`}>
              <input type="checkbox" checked={ok} onChange={(e) => setOk(e.target.checked)} />
              <span className="sd-exp__tick" aria-hidden="true"><Check /></span>
              בדקתי את הטקסט ואת המספרים
            </label>
          )}
          <div className="sd-exp__acts">
            <Btn variant="wa" block busy={busy} onClick={share} disabled={!png || !ok}><Share2 /> שיתוף ל-WhatsApp</Btn>
            <Btn variant="ghost" onClick={() => png && ok && downloadBlob(png.blob, file)} disabled={!png || !ok}><Download /> הורדה</Btn>
          </div>
        </footer>
      </div>
    </div>
  )
}

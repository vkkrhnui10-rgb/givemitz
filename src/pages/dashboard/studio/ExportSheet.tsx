/**
 * Export: numbers are read again from the server, the person looks once, then shares (phone share sheet, where
 * WhatsApp is) or downloads. Full screen on a phone so the flyer is seen at the size it will be sent.
 *
 * Also: another size for this send only, a PDF for print, and a flyer for every group at once (each with the
 * group's name, points, place and QR code), as a ZIP of pictures or one PDF with a page per group.
 */
import { useEffect, useRef, useState } from 'react'
import { Check, Download, FileDown, Share2, Users, X } from 'lucide-react'
import { factsFor, formats } from 'gm/studio/editor-model.mjs'
import { validatePro } from 'gm/studio/pro-model.mjs'
import { decodeImage } from 'gm/studio/editor-render.mjs'
import { api } from '../../../api'
import type { FlyerDraft, ProDoc, StudioFont, StudioFormat } from '../../../domain/studio'
import { FORMATS, FORMAT_LABEL } from '../../../domain/studio'
import { Banner, Btn, IconBtn, Skel, useToast } from '../../../components/ui/kit'
import { link } from '../../../lib/router'
import { useDash } from '../ctx'
import { exportPro, type ProResources } from './proRender'
import { recompose } from './compose'
import { loadStudioFont } from './fonts'
import { GROUP_QR, isLive, liveFrom, type LiveData } from './live'
import { qrDataUrl } from './qr'
import { pdfOf, zipOf } from './files'
import { downloadBlob, loadFlyerFont, shareBlob, studioError, timeHe } from './util'

type Ready = { v: ProDoc; facts: Record<string, unknown>; res: ProResources; live: LiveData | null }

export function ExportSheet({ doc, name, fonts, onClose }: { doc: ProDoc; name: string; fonts: StudioFont[]; onClose: () => void }) {
  const { c } = useDash()
  const toast = useToast()
  const [draft, setDraft] = useState<FlyerDraft | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [png, setPng] = useState<{ blob: Blob; url: string } | null>(null)
  const [ok, setOk] = useState(false)
  const [busy, setBusy] = useState(false)
  const [batch, setBatch] = useState<string | null>(null)
  const ready = useRef<Ready | null>(null)
  const box = useRef<HTMLDivElement>(null)
  // Another size for this send (a WhatsApp status, say) without changing the saved design.
  const [format, setFormat] = useState<StudioFormat>(doc.base.format)
  const base = (name || 'פלייר').replace(/[\\/:*?"<>|]+/g, ' ').trim().slice(0, 60)
  const file = `${base}${format === doc.base.format ? '' : ` - ${FORMAT_LABEL[format].t}`}`
  const perGroup = c.groups.length > 0 && (doc.scene.some((l) => isLive(l) && /^u-live-g/.test(l.id)) || doc.assets.some((a) => a.id.startsWith(GROUP_QR)))

  useEffect(() => {
    let on = true
    ;(async () => {
      try {
        // Numbers again from the server, right now: the flyer type's facts and the campaign's live numbers.
        const [d, snap] = await Promise.all([api.studio.draft(c.id, doc.base.type), api.snapshot(c.id).catch(() => null)])
        await loadFlyerFont()
        const facts = factsFor({ metrics: d.metrics, group_scoped: d.groupScoped })
        const has = { value: !!facts.value, unit: !!facts.unit, second: !!facts.second, third: !!facts.third }
        const v: ProDoc = validatePro(format === doc.base.format ? doc : recompose(doc, { ...doc.base, format }, has))
        const byId = (id: string | null) => fonts.find((f) => f.id === id) ?? null
        const [font, numberFont] = await Promise.all([loadStudioFont(byId(v.base.fontId)), loadStudioFont(byId(v.base.numberFontId))])
        const list: [string, string | null][] = [['background', v.base.background], ['logo', v.base.logo], ...v.assets.map((a) => [a.id, a.data] as [string, string])]
        const imgs = Object.fromEntries(await Promise.all(list.map(async ([k, s]) => [k, await decodeImage(s).catch(() => null)] as const)))
        const live0 = snap ? liveFrom(c, snap) : null
        const live = live0 ? { ...live0, group: live0.groups[0] ?? null } : null
        const res: ProResources = { font, numberFont, imgs: await withGroupQr(v, imgs, live), live }
        ready.current = { v, facts, res, live }
        const blob = await exportPro(v, facts, res)
        if (on) { setDraft(d); setPng({ blob, url: URL.createObjectURL(blob) }) }
      } catch (e) { if (on) setErr(studioError(e)) }
    })()
    return () => { on = false }
  }, [c, doc, fonts, format]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => { if (png) URL.revokeObjectURL(png.url) }, [png])
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); onClose() } }
    document.addEventListener('keydown', k, true)
    setTimeout(() => box.current?.querySelector<HTMLElement>('button')?.focus(), 30)
    return () => { document.removeEventListener('keydown', k, true); prev?.focus?.() }
  }, [onClose])

  /** QR codes that change with the group show this group's page. */
  async function withGroupQr(v: ProDoc, imgs: ProResources['imgs'], live: LiveData | null) {
    const g = live?.group
    if (!g || !v.assets.some((a) => a.id.startsWith(GROUP_QR))) return imgs
    const qr = await decodeImage(qrDataUrl(link.shareUrl(c.slug, g.id))).catch(() => null)
    return { ...imgs, ...Object.fromEntries(v.assets.filter((a) => a.id.startsWith(GROUP_QR)).map((a) => [a.id, qr])) }
  }

  const share = async () => {
    if (!png) return
    setBusy(true)
    const r = await shareBlob(png.blob, `${file}.png`, name)
    setBusy(false)
    if (r === false) { downloadBlob(png.blob, `${file}.png`); toast('התמונה ירדה למכשיר. אפשר לצרף אותה ב-WhatsApp.', 'info') }
  }
  const pdf = async () => {
    const r = ready.current
    if (!r) return
    setBusy(true)
    try {
      const [W, H] = formats[r.v.base.format]
      const jpeg = await exportPro(r.v, r.facts, r.res, 'image/jpeg')
      downloadBlob(await pdfOf([{ jpeg, w: W, h: H }]), `${file}.pdf`)
    } catch { toast('לא הצלחנו להכין PDF', 'err') } finally { setBusy(false) }
  }
  /** A flyer for every group: same design, each with its group's name, points, place and QR code. */
  const everyGroup = async (as: 'zip' | 'pdf' | 'share') => {
    const r = ready.current
    if (!r?.live) { toast('לא הצלחנו לקרוא את נתוני הקבוצות. אפשר לנסות שוב.', 'err'); return }
    const [W, H] = formats[r.v.base.format]
    const out: { name: string; blob: Blob }[] = []
    try {
      for (const [i, g] of r.live.groups.entries()) {
        setBatch(`מכינים ${i + 1} מתוך ${r.live.groups.length}…`)
        const live = { ...r.live, group: g }
        const res: ProResources = { ...r.res, live, imgs: await withGroupQr(r.v, r.res.imgs, live) }
        const blob = await exportPro(r.v, r.facts, res, as === 'pdf' ? 'image/jpeg' : 'image/png')
        out.push({ name: `${base} - ${g.name.replace(/[\\/:*?"<>|]+/g, ' ')}.${as === 'pdf' ? 'jpg' : 'png'}`, blob })
        await new Promise((x) => setTimeout(x, 0))
      }
      if (as === 'pdf') downloadBlob(await pdfOf(out.map((o) => ({ jpeg: o.blob, w: W, h: H }))), `${base} - לכל קבוצה.pdf`)
      else if (as === 'zip') downloadBlob(await zipOf(out), `${base} - לכל קבוצה.zip`)
      else {
        const files = out.map((o) => new File([o.blob], o.name, { type: 'image/png' }))
        const nav = navigator as Navigator & { canShare?: (d: ShareData) => boolean }
        if (nav.share && nav.canShare?.({ files })) { try { await nav.share({ files, title: name }) } catch { /* cancelled */ } }
        else { downloadBlob(await zipOf(out), `${base} - לכל קבוצה.zip`); toast('המכשיר לא משתף כמה תמונות ביחד, אז הן ירדו כקובץ ZIP.', 'info') }
      }
    } catch { toast('לא הצלחנו להכין את הפליירים לכל הקבוצות', 'err') } finally { setBatch(null) }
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
            {FORMATS.map((f) => <button key={f} type="button" role="radio" aria-checked={format === f} onClick={() => { if (f !== format) { setPng(null); setOk(false); setFormat(f as StudioFormat) } }}><b>{FORMAT_LABEL[f].t}</b><small className="num" dir="ltr">{FORMAT_LABEL[f].d}</small></button>)}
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
            <Btn variant="ghost" onClick={() => png && ok && downloadBlob(png.blob, `${file}.png`)} disabled={!png || !ok}><Download /> PNG</Btn>
            <Btn variant="ghost" busy={busy} onClick={pdf} disabled={!png || !ok}><FileDown /> PDF</Btn>
          </div>
          {perGroup && (
            <div className="sd-exp__groups">
              <div><Users aria-hidden="true" /><span><b>פלייר לכל קבוצה ({c.groups.length})</b><small>{batch ?? 'אותו עיצוב, וכל קבוצה עם השם, הנקודות, המקום והקוד שלה.'}</small></span></div>
              <div className="sd-row">
                <Btn size="sm" variant="wa" disabled={!png || !ok || !!batch} onClick={() => everyGroup('share')}><Share2 /> שיתוף</Btn>
                <Btn size="sm" variant="ghost" disabled={!png || !ok || !!batch} onClick={() => everyGroup('zip')}><Download /> ZIP</Btn>
                <Btn size="sm" variant="ghost" disabled={!png || !ok || !!batch} onClick={() => everyGroup('pdf')}><FileDown /> PDF להדפסה</Btn>
              </div>
            </div>
          )}
        </footer>
      </div>
    </div>
  )
}

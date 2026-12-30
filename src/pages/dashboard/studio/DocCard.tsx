/** One saved design on the studio home, with a small picture of it (read when the card comes into view). */
import { useEffect, useRef, useState } from 'react'
import { Copy, History } from 'lucide-react'
import { factsFor } from 'gm/studio/editor-model.mjs'
import { decodeImage } from 'gm/studio/editor-render.mjs'
import { api } from '../../../api'
import type { FlyerType, ProDoc, StudioDocMeta, StudioFont } from '../../../domain/studio'
import { IconBtn, Skel } from '../../../components/ui/kit'
import { ProThumb } from './Thumb'
import { compose } from './compose'
import { lineFonts, loadFlyerFace, loadLineFaces } from './fonts'
import type { ProResources } from './proRender'
import { FLYER_FONT, dateHe, loadFlyerFont } from './util'

// The numbers for a flyer type, read once per campaign and type while the home is open.
const drafts = new Map<string, Promise<Record<string, unknown>>>()
const factsOf = (cid: string, type: FlyerType) => {
  const k = `${cid}:${type}`
  if (!drafts.has(k)) drafts.set(k, api.studio.draft(cid, type).then((d) => factsFor({ metrics: d.metrics, group_scoped: d.groupScoped }), () => ({})))
  return drafts.get(k)!
}

export function DocCard({ cid, m, fonts, busy, onOpen, onCopy, onHistory }: { cid: string; m: StudioDocMeta; fonts: StudioFont[]; busy: boolean; onOpen: () => void; onCopy: () => void; onHistory?: () => void }) {
  const ref = useRef<HTMLLIElement>(null)
  const [seen, setSeen] = useState(typeof IntersectionObserver === 'undefined')
  const [pic, setPic] = useState<{ doc: ProDoc; facts: Record<string, unknown>; res: ProResources } | null>(null)
  useEffect(() => {
    if (seen || !ref.current) return
    const io = new IntersectionObserver(([e]) => { if (e.isIntersecting) { setSeen(true); io.disconnect() } }, { rootMargin: '200px' })
    io.observe(ref.current)
    return () => io.disconnect()
  }, [seen])
  useEffect(() => {
    if (!seen) return
    let on = true
    ;(async () => {
      const r = await api.studio.get(cid, m.id)
      const d = r.document
      const facts = await factsOf(cid, d.schema === 2 ? d.base.type : d.type)
      const doc = d.schema === 2 ? d : compose(d, { value: !!facts.value, unit: !!facts.unit, second: !!facts.second, third: !!facts.third })
      const byId = (id: string | null) => fonts.find((f) => f.id === id) ?? null
      await loadFlyerFont()
      const [font, numberFont] = await Promise.all([loadFlyerFace(byId(doc.base.fontId)), loadFlyerFace(byId(doc.base.numberFontId)), loadLineFaces(lineFonts(doc), fonts)])
      const list: [string, string | null][] = [['background', doc.base.background], ['logo', doc.base.logo], ...doc.assets.map((a) => [a.id, a.data] as [string, string])]
      const imgs = Object.fromEntries(await Promise.all(list.map(async ([k, s]) => [k, await decodeImage(s).catch(() => null)] as const)))
      if (on) setPic({ doc, facts, res: { font: font ?? FLYER_FONT, numberFont: numberFont ?? FLYER_FONT, imgs } })
    })().catch(() => {})
    return () => { on = false }
  }, [seen, cid, m.id, m.version, fonts])
  return (
    <li ref={ref} className="sd-card">
      <button type="button" className="sd-card__open" onClick={onOpen} disabled={busy} aria-busy={busy} aria-label={`פתיחת ${m.name}`}>
        <span className="sd-card__pic">{pic ? <ProThumb doc={pic.doc} facts={pic.facts} res={pic.res} width={220} /> : <Skel h={160} r={10} />}</span>
        <span className="sd-card__t"><b>{m.name}</b>{m.updatedAt && <small>עודכן {dateHe(m.updatedAt)}</small>}</span>
      </button>
      <span className="sd-card__acts">
        <IconBtn label={`עותק של ${m.name}`} onClick={onCopy}><Copy /></IconBtn>
        {/* Earlier versions exist only after a second save (version 2 keeps version 1). */}
        {onHistory && m.version > 1 && <IconBtn label={`גרסאות קודמות של ${m.name}`} onClick={onHistory}><History /></IconBtn>}
      </span>
    </li>
  )
}

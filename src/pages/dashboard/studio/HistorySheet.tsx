/**
 * "גרסאות קודמות": up to 5 earlier saved versions of one design, with a picture of the one picked and "שחזר".
 * Phone: a bottom sheet. Desktop: a side panel. Restoring saves the old version as a new one (nothing is deleted).
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import { History, RefreshCw, RotateCcw, X } from 'lucide-react'
import { api } from '../../../api'
import type { StudioDoc, StudioDocMeta, StudioFont, StudioHistoryApi, StudioRevisions } from '../../../domain/studio'
import { HISTORY_KEEP } from '../../../domain/studio'
import { Banner, Btn, DemoBadge, IconBtn, Skel, useToast } from '../../../components/ui/kit'
import { ProThumb } from './Thumb'
import { historyFailure, previewOf, restoreRevision } from './history'
import { dateHe, studioError } from './util'

type Preview = Awaited<ReturnType<typeof previewOf>>

export function HistorySheet({ cid, h, target, fonts, demo, dirty, onRestored, onConflict, onUnavailable, onClose }: {
  cid: string
  h: StudioHistoryApi
  /** the design as this screen knows it (its current version) */
  target: { id: string; version: number; name: string }
  fonts: StudioFont[]
  demo?: boolean
  /** the editor has unsaved changes that a restore would replace */
  dirty?: boolean
  onRestored: (meta: StudioDocMeta, document: StudioDoc) => void
  /** someone saved this design in between: the screen reloads it */
  onConflict: () => void
  /** the server serves no history here: the screen hides the entry point */
  onUnavailable: () => void
  onClose: () => void
}) {
  const toast = useToast()
  const [list, setList] = useState<StudioRevisions | null>(null)
  const [off, setOff] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const [pick, setPick] = useState<number | null>(null)
  const [pics, setPics] = useState<Record<number, Preview | 'err'>>({})
  const [busy, setBusy] = useState(false)
  const [tick, setTick] = useState(0)
  const box = useRef<HTMLDivElement>(null)

  // The parent's callbacks change on every render; read them through a ref so the reads below run once.
  const cb = useRef({ onConflict, onUnavailable, toast })
  cb.current = { onConflict, onUnavailable, toast }
  const fail = useCallback((e: unknown) => {
    const k = historyFailure(e)
    const { onConflict, onUnavailable, toast } = cb.current
    if (k === 'off') { setOff(true); onUnavailable(); return }
    if (k === 'conflict') { toast('העיצוב נשמר בינתיים ממקום אחר. טוענים אותו מחדש.', 'info'); onConflict(); setTick((t) => t + 1); return }
    if (k === 'gone') { toast('הגרסה הזאת כבר לא שמורה. אפשר לבחור גרסה אחרת.', 'info'); setTick((t) => t + 1); return }
    setErr(studioError(e))
  }, [])

  useEffect(() => {
    let on = true
    setErr(null)
    h.history(cid, target.id).then((r) => { if (on) { setList(r); setPick((p) => (p !== null && r.revisions.some((x) => x.version === p) ? p : r.revisions[0]?.version ?? null)) } }, (e) => {
      // The list itself missing means the design is gone: say so (no reload loop).
      if (on) { if (historyFailure(e) === 'gone') setErr(studioError(e)); else fail(e) }
    })
    return () => { on = false }
  }, [cid, h, target.id, target.version, tick, fail])

  useEffect(() => {
    if (pick === null || pics[pick]) return
    let on = true
    h.historyGet(cid, target.id, pick).then((r) => previewOf(cid, r.document, fonts)).then((p) => on && setPics((m) => ({ ...m, [pick]: p })), (e) => {
      if (!on) return
      if (historyFailure(e) === 'other') setPics((m) => ({ ...m, [pick]: 'err' }))
      else fail(e)
    })
    return () => { on = false }
  }, [cid, h, target.id, pick, pics, fonts, fail])

  const close = useRef(onClose)
  close.current = onClose
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); close.current() } }
    document.addEventListener('keydown', k, true)
    setTimeout(() => box.current?.querySelector<HTMLElement>('button')?.focus(), 30)
    return () => { document.removeEventListener('keydown', k, true); prev?.focus?.() }
  }, [])

  const restore = async () => {
    if (pick === null || busy) return
    setBusy(true)
    try {
      const r = await restoreRevision(api.studio, h, cid, target.id, target.version, pick)
      toast(`גרסה ${pick} שוחזרה ונשמרה כגרסה חדשה. הגרסה שהייתה לפניה שמורה ברשימה.`)
      setPics({})
      onRestored(r.meta, r.document)
    } catch (e) { fail(e) } finally { setBusy(false) }
  }

  const cur = pick !== null ? pics[pick] : undefined
  const revs = list?.revisions ?? []
  return (
    <div className="sd-hist" role="dialog" aria-modal="true" aria-labelledby="sd-hist-h" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={box} className="sd-hist__box">
        <header className="sd-hist__top">
          <IconBtn label="סגירה" onClick={onClose}><X /></IconBtn>
          <div>
            <h2 id="sd-hist-h"><History aria-hidden="true" /> גרסאות קודמות</h2>
            <p>{target.name}. נשמרות עד {HISTORY_KEEP} גרסאות אחרונות. שחזור שומר את הגרסה הישנה כגרסה חדשה, ושום דבר לא נמחק.</p>
            {demo && <p><DemoBadge>הדגמה: נשמר רק בדפדפן הזה</DemoBadge></p>}
          </div>
        </header>
        <div className="sd-hist__body">
          {off && <Banner tone="info">היסטוריית גרסאות לא זמינה כרגע לעיצוב הזה. העיצוב עצמו שמור כרגיל.</Banner>}
          {!off && err && <Banner tone="danger" action={<Btn size="sm" variant="dark" onClick={() => setTick((t) => t + 1)}><RefreshCw /> לנסות שוב</Btn>}>{err}</Banner>}
          {!off && !err && !list && <div className="ui-stack"><Skel h={48} /><Skel h={48} /></div>}
          {!off && list && revs.length === 0 && <p className="ui-muted">עוד אין גרסאות קודמות. מעכשיו כל שמירה של העיצוב משאירה כאן את הגרסה שלפניה.</p>}
          {!off && revs.length > 0 && (
            <>
              <div className="sd-hist__list" role="radiogroup" aria-label="גרסה">
                {revs.map((r) => (
                  <button key={r.version} type="button" className="ui-opt" role="radio" aria-checked={pick === r.version} onClick={() => setPick(r.version)}>
                    <b>גרסה {r.version}</b>
                    <span>{r.name}</span>
                    <small>{dateHe(r.savedAt)}</small>
                  </button>
                ))}
              </div>
              <div className="sd-hist__pic" aria-live="polite">
                {cur === 'err' ? <Banner tone="warn">לא הצלחנו להציג את הגרסה הזאת.</Banner> : cur ? <ProThumb doc={cur.doc} facts={cur.facts} res={cur.res} width={300} label={`גרסה ${pick}: ${revs.find((r) => r.version === pick)?.name ?? ''}`} /> : <Skel h={220} r={12} />}
              </div>
            </>
          )}
        </div>
        {!off && revs.length > 0 && (
          <footer className="sd-hist__foot">
            {dirty && <p className="sd-hist__note">יש שינויים שלא נשמרו. שחזור יחליף אותם בגרסה שבחרתם.</p>}
            <Btn variant="dark" block busy={busy} disabled={pick === null || cur === 'err'} onClick={restore}><RotateCcw /> שחזר את גרסה {pick ?? ''}</Btn>
          </footer>
        )}
      </div>
    </div>
  )
}

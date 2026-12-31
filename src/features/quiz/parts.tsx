/** Small pieces the quiz editor, list and control room share: a menu button and a question before a step that cannot be undone. */
import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { MoreHorizontal } from 'lucide-react'
import { Btn, Modal } from '../../components/ui/kit'
import './parts.css'

export interface MenuItem { label: string; icon?: ReactNode; run: () => void; danger?: boolean; disabled?: boolean; note?: string }
/** A button with a list of actions. Arrows move, Escape closes, a click outside closes. */
export function Menu({ label, items, trigger, className = '', up }: { label: string; items: (MenuItem | null | false)[]; trigger?: ReactNode; className?: string; up?: boolean }) {
  const [open, setOpen] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  const id = useId()
  const list = items.filter(Boolean) as MenuItem[]
  useEffect(() => {
    if (!open) return
    const btns = () => [...(box.current?.querySelectorAll<HTMLButtonElement>('[role=menuitem]:not(:disabled)') ?? [])]
    btns()[0]?.focus()
    const out = (e: Event) => { if (!box.current?.contains(e.target as Node)) setOpen(false) }
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setOpen(false); box.current?.querySelector<HTMLElement>('[aria-haspopup]')?.focus(); return }
      if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return
      e.preventDefault()
      const b = btns(), i = b.indexOf(document.activeElement as HTMLButtonElement)
      b[(i + (e.key === 'ArrowDown' ? 1 : -1) + b.length) % b.length]?.focus()
    }
    document.addEventListener('pointerdown', out); document.addEventListener('keydown', key, true)
    return () => { document.removeEventListener('pointerdown', out); document.removeEventListener('keydown', key, true) }
  }, [open])
  // near an edge of a phone the list slides back in, so no action is cut off
  const listRef = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const el = listRef.current; if (!open || !el) return
    const r = el.getBoundingClientRect(), dx = r.right > innerWidth - 8 ? innerWidth - 8 - r.right : r.left < 8 ? 8 - r.left : 0
    el.style.transform = dx ? `translateX(${dx}px)` : ''
  }, [open])
  return (
    <div className={`qm ${className}`} ref={box}>
      <button type="button" className="qm__btn" aria-haspopup="menu" aria-expanded={open} aria-controls={open ? id : undefined} aria-label={label} title={label} onClick={() => setOpen(!open)}>{trigger ?? <MoreHorizontal />}</button>
      {open && (
        <div className={`qm__list${up ? ' is-up' : ''}`} role="menu" ref={listRef} id={id} aria-label={label}>
          {list.map((x) => <button key={x.label} type="button" role="menuitem" disabled={x.disabled} className={x.danger ? 'is-danger' : ''} onClick={() => { setOpen(false); x.run() }}>{x.icon}<span>{x.label}{x.note && <small>{x.note}</small>}</span></button>)}
        </div>
      )}
    </div>
  )
}

export interface Asked { title: string; text: string; yes: string; run: () => void; danger?: boolean }
/** One clear question before something that cannot be undone, in our own words instead of the browser's box. */
export function Ask({ q, onClose }: { q: Asked | null; onClose: () => void }) {
  if (!q) return null
  return <Modal open onClose={onClose} title={q.title} sub={q.text} width={440} foot={<><Btn variant={q.danger ? 'danger' : 'primary'} onClick={() => { onClose(); q.run() }}>{q.yes}</Btn><Btn variant="ghost" onClick={onClose}>{/^(לבטל|ביטול)/.test(q.yes) ? 'להשאיר' : 'ביטול'}</Btn></>} />
}

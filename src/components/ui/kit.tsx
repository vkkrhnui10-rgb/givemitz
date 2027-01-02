/* GiveMitz app UI kit. Styles live in src/styles/system.css (.ui-*). */
import { type MouseEventHandler, createContext, useCallback, useContext, useEffect, useId, useMemo, useRef, useState } from 'react'
import type { ButtonHTMLAttributes, ReactNode } from 'react'
import { AlertTriangle, ArrowRight, Check, CircleAlert, Info, WifiOff, X } from 'lucide-react'
import { useOnClock } from '../../lib/useOnClock'

const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ')

/* ---------- button ---------- */
type BtnProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: 'primary' | 'dark' | 'ghost' | 'soft' | 'danger' | 'wa'
  size?: 'sm' | 'md' | 'lg'
  block?: boolean
  busy?: boolean
  href?: string
}
export function Btn({ variant = 'primary', size = 'md', block, busy, href, className, children, ...rest }: BtnProps) {
  const cls = cx('ui-btn', `ui-btn--${variant}`, size !== 'md' && `ui-btn--${size}`, block && 'ui-btn--block', busy && 'is-busy', className)
  if (href) return <a href={href} className={cls} onClick={rest.onClick as unknown as MouseEventHandler<HTMLAnchorElement> | undefined} aria-label={rest['aria-label']} title={rest.title} target={href.startsWith('http') ? '_blank' : undefined} rel={href.startsWith('http') ? 'noopener noreferrer' : undefined}>{children}</a>
  // busy: the keyboard (Enter, Space, a form's Enter) must not send again. Not `disabled`: focus stays on the button
  return <button type="button" className={cls} aria-busy={busy || undefined} aria-disabled={busy || undefined} {...rest} onClick={busy ? (e) => e.preventDefault() : rest.onClick}>{children}</button>
}

export function IconBtn({ label, children, ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { label: string }) {
  return <button type="button" className="ui-icon-btn" aria-label={label} title={label} {...rest}>{children}</button>
}

/** The one back / up link of every app screen: sits at the end of the AppBar, same look everywhere. */
export function BackLink({ href, children = 'חזרה' }: { href: string; children?: ReactNode }) {
  return <Btn size="sm" variant="ghost" href={href} className="ui-back"><ArrowRight aria-hidden="true" />{children}</Btn>
}

/* ---------- field ---------- */
export function Field({ label, hint, error, children }: { label: string; hint?: ReactNode; error?: string; children: (id: string, describedBy?: string) => ReactNode }) {
  const id = useId()
  const hid = hint || error ? `${id}-h` : undefined
  return (
    <div className="ui-field">
      <label className="ui-field__label" htmlFor={id}>{label}</label>
      {children(id, hid)}
      {error ? <span id={hid} className="ui-field__err" role="alert">{error}</span> : hint ? <span id={hid} className="ui-field__hint">{hint}</span> : null}
    </div>
  )
}

/* ---------- badge / banner ---------- */
export function Badge({ tone = 'neutral', children, live }: { tone?: 'neutral' | 'spark' | 'sun' | 'sky' | 'coral' | 'ink' | 'demo'; children: ReactNode; live?: boolean }) {
  return <span className={cx('ui-badge', tone !== 'neutral' && `ui-badge--${tone}`)}>{live && <i className="ui-dot ui-dot--live" />}{children}</span>
}
export const DemoBadge = ({ children = 'הדגמה' }: { children?: ReactNode }) => <Badge tone="demo"><i className="ui-dot" />{children}</Badge>

const bannerIcon = { demo: Info, warn: AlertTriangle, danger: CircleAlert, info: Info, ok: Check }
export function Banner({ tone = 'info', children, action }: { tone?: keyof typeof bannerIcon; children: ReactNode; action?: ReactNode }) {
  const I = bannerIcon[tone]
  return (
    <div className={`ui-banner ui-banner--${tone}`} role={tone === 'danger' ? 'alert' : 'status'}>
      <I aria-hidden="true" />
      <div>{children}</div>
      {action && <div className="ui-banner__act">{action}</div>}
    </div>
  )
}

/* ---------- toggle ---------- */
export function Toggle({ checked, onChange, label, disabled }: { checked: boolean; onChange: (v: boolean) => void; label: string; disabled?: boolean }) {
  return <button type="button" role="switch" aria-checked={checked} aria-label={label} className="ui-toggle" disabled={disabled} onClick={() => onChange(!checked)} />
}

/* ---------- tabs ---------- */
export function Tabs<T extends string>({ items, value, onChange, label }: { items: { id: T; label: string; icon?: ReactNode; count?: number; href?: string }[]; value: T; onChange?: (v: T) => void; label: string }) {
  return (
    <div className="ui-tabs" role="tablist" aria-label={label} onKeyDown={tabKeys}>
      {items.map((t) =>
        t.href ? (
          <a key={t.id} href={t.href} role="tab" aria-selected={value === t.id} tabIndex={value === t.id ? 0 : -1} className="ui-tab">{t.icon}{t.label}{!!t.count && <span className="ui-tab__n num">{t.count}</span>}</a>
        ) : (
          <button key={t.id} type="button" role="tab" aria-selected={value === t.id} tabIndex={value === t.id ? 0 : -1} className="ui-tab" onClick={() => onChange?.(t.id)}>{t.icon}{t.label}{!!t.count && <span className="ui-tab__n num">{t.count}</span>}</button>
        ),
      )}
    </div>
  )
}
/** ARIA tabs keyboard model (RTL): one tab stop; ←/→ move to the next/previous tab, Home/End to the ends. */
function tabKeys(e: React.KeyboardEvent<HTMLElement>) {
  const list = [...e.currentTarget.querySelectorAll<HTMLElement>('[role="tab"]')]
  const i = list.indexOf(document.activeElement as HTMLElement)
  if (i < 0) return
  const k = e.key === 'ArrowLeft' ? i + 1 : e.key === 'ArrowRight' ? i - 1 : e.key === 'Home' ? 0 : e.key === 'End' ? list.length - 1 : null
  if (k == null) return
  e.preventDefault()
  const t = list[(k + list.length) % list.length]
  t.focus(); t.click()
}
export function SubTabs<T extends string>({ items, value, onChange, label }: { items: { id: T; label: string }[]; value: T; onChange: (v: T) => void; label: string }) {
  return (
    <div className="ui-subtabs" role="tablist" aria-label={label} onKeyDown={tabKeys}>
      {items.map((t, i) => <button key={t.id} type="button" role="tab" aria-selected={value === t.id} tabIndex={value === t.id || (i === 0 && !items.some((x) => x.id === value)) ? 0 : -1} onClick={() => onChange(t.id)}>{t.label}</button>)}
    </div>
  )
}

export function Seg<T extends string>({ items, value, onChange, label, disabled }: { items: { id: T; label: string }[]; value: T; onChange: (v: T) => void; label: string; disabled?: boolean }) {
  return (
    <div className="ui-seg" role="group" aria-label={label}>
      {items.map((t) => <button key={t.id} type="button" aria-pressed={value === t.id} disabled={disabled} onClick={() => onChange(t.id)}>{t.label}</button>)}
    </div>
  )
}

/* ---------- progress ---------- */
export function Progress({ value, max, label }: { value: number; max: number; label: string }) {
  const p = max > 0 ? Math.min(1, value / max) : 0
  return (
    <div className={cx('ui-progress', p >= 1 ? 'ui-progress--full' : p >= 0.8 && 'ui-progress--warn')} role="progressbar" aria-label={label} aria-valuenow={Math.round(p * 100)} aria-valuemin={0} aria-valuemax={100}>
      <span style={{ transform: `scaleX(${Math.max(p, 0.001)})` }} />
    </div>
  )
}

let openDialogs = 0, heldScroll = ''
/* ---------- modal ---------- */
// first control that is not the close button (the old selector matched the close button itself, so every sheet
// opened with a ring round its X). On touch screens the dialog itself takes focus: no keyboard pops up over the sheet.
function focusInto(b: HTMLElement | null) {
  if (!b) return
  const touch = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches
  const first = [...b.querySelectorAll<HTMLElement>('input,select,textarea,button,a[href]')].find((e) => !e.closest('.ui-modal__x') && !(e as HTMLButtonElement).disabled)
  ;(touch || !first ? b : first).focus({ preventScroll: true })
}
export function Modal({ open, onClose, title, sub, children, foot, width }: { open: boolean; onClose: () => void; title: string; sub?: ReactNode; children?: ReactNode; foot?: ReactNode; width?: number }) {
  const box = useRef<HTMLDivElement>(null)
  const tid = useId()
  // The latest onClose lives in a ref so a parent that passes a new function on every render (a ticking clock, say) does not
  // re-run the effect below: that re-run moved focus back to the first field about once a second and closed the phone keyboard.
  const closeRef = useRef(onClose)
  closeRef.current = onClose
  useEffect(() => {
    if (!open) return
    const prev = document.activeElement as HTMLElement | null
    const k = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeRef.current()
      if (e.key === 'Tab' && box.current) {
        const f = box.current.querySelectorAll<HTMLElement>('button:not([disabled]),a[href],input,select,textarea,[tabindex]:not([tabindex="-1"])')
        if (!f.length) return
        const first = f[0], last = f[f.length - 1], at = document.activeElement
        // A press on plain text drops focus to the page, and Tab then walked behind the dialog: bring it back in. Another open dialog keeps its own.
        if (!box.current.contains(at)) { if (at?.closest('[aria-modal="true"]') || [...document.querySelectorAll('[aria-modal="true"]')].pop() !== box.current) return; e.preventDefault(); (e.shiftKey ? last : first).focus(); return }
        if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus() }
        else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus() }
      }
    }
    document.addEventListener('keydown', k)
    // What opened the dialog may hold the page still itself (the flyer editor does): give back what was there. Two dialogs can
    // overlap and close in any order, so only the first one remembers and only the last one gives back; otherwise the page stayed stuck.
    if (!openDialogs++) heldScroll = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => { document.removeEventListener('keydown', k); if (!--openDialogs) document.body.style.overflow = heldScroll; prev?.focus?.() }
  }, [open])
  // One dialog can move to its next step (the join sheet turns into "הפרופיל מוכן"). The button that had focus is gone then,
  // and focus fell to the page behind the dialog, so a keyboard user was outside the sheet. Bring it back to the new step.
  // This is also the first focus of a dialog that opens. Focus that is already inside stays: on a slow phone the person may be typing by now.
  useEffect(() => {
    if (!open) return
    const t = setTimeout(() => { const b = box.current; if (b && !b.contains(document.activeElement)) focusInto(b) }, 30)
    return () => clearTimeout(t)
  }, [open, title])
  if (!open) return null
  return (
    <div className="ui-modal" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={box} className="ui-modal__box" role="dialog" tabIndex={-1} aria-modal="true" aria-labelledby={tid} style={width ? ({ ['--w' as string]: `${width}px` }) : undefined}>
        <span className="ui-modal__x"><IconBtn label="סגירה" onClick={onClose}><X /></IconBtn></span>
        <h2 id={tid} className="ui-modal__title">{title}</h2>
        {sub && <p className="ui-modal__sub">{sub}</p>}
        {children && <div style={{ marginTop: 18 }}>{children}</div>}
        {foot && <div className="ui-modal__foot">{foot}</div>}
      </div>
    </div>
  )
}

/* ---------- skeleton / empty / state ---------- */
/** C4: the words a screen reader hears while a skeleton (aria-hidden) is shown. */
export const LoadingNote = ({ children = 'טוען…' }: { children?: string }) => <p className="sr-only" role="status">{children}</p>
export const Skel = ({ w = '100%', h = 16, r }: { w?: number | string; h?: number; r?: number }) => <span className="ui-skel" style={{ width: w, height: h, borderRadius: r }} aria-hidden="true" />

/** alert: the empty box reports a failure (a load that broke), so a screen reader announces it when it appears. */
export function Empty({ icon, title, children, action, alert }: { icon: ReactNode; title: string; children?: ReactNode; action?: ReactNode; alert?: boolean }) {
  return (
    <div className="ui-empty" role={alert ? 'alert' : undefined}>
      <span className="ui-empty__ico" aria-hidden="true">{icon}</span>
      <p className="ui-empty__t">{title}</p>
      {children && <p className="ui-empty__d">{children}</p>}
      {action}
    </div>
  )
}

/** alert: the screen reports a failure (no connection, a load that broke). The title and text sit in a role=alert box so a
 *  screen reader announces them when the screen replaces the loading state; the buttons stay outside it. */
export function StateScreen({ icon, color = 'sun', title, children, actions, alert }: { icon: ReactNode; color?: string; title: string; children?: ReactNode; actions?: ReactNode; alert?: boolean }) {
  return (
    <main className="ui-state">
      <div className="ui-state__box">
        <span className="ui-state__ico" style={{ ['--c' as string]: `var(--${color})` }} aria-hidden="true">{icon}</span>
        <div className="ui-state__msg" role={alert ? 'alert' : undefined}>
          <h1>{title}</h1>
          {children && <p>{children}</p>}
        </div>
        {actions && <div className="ui-row" style={{ justifyContent: 'center', marginTop: 8 }}>{actions}</div>}
      </div>
    </main>
  )
}

/* ---------- confetti ---------- */
const CONF = ['var(--spark)', 'var(--sun)', 'var(--coral)', 'var(--sky)']
export function Confetti({ fire }: { fire: number }) {
  const bits = useMemo(() => Array.from({ length: 46 }, (_, i) => ({ l: Math.random() * 100, d: Math.random() * 0.4, s: 6 + Math.random() * 6, x: (Math.random() - 0.5) * 220, r: (Math.random() - 0.5) * 720, c: CONF[i % 4], round: i % 3 === 0 })), [fire])
  const [show, setShow] = useState(false)
  useEffect(() => {
    if (!fire) return
    setShow(true)
    const t = setTimeout(() => setShow(false), 2600)
    return () => clearTimeout(t)
  }, [fire])
  if (!show) return null
  return (
    <div className="ui-confetti" aria-hidden="true">
      {bits.map((b, i) => <i key={i} style={{ left: `${b.l}%`, animationDelay: `${b.d}s`, width: b.s, height: b.round ? b.s : b.s * 0.5, background: b.c, borderRadius: b.round ? '50%' : 2, ['--x' as string]: `${b.x}px`, ['--r' as string]: `${b.r}deg` }} />)}
    </div>
  )
}

/* ---------- toasts ---------- */
type Toast = { id: number; text: string; tone: 'ok' | 'err' | 'info' }
const ToastCtx = createContext<(text: string, tone?: Toast['tone']) => void>(() => {})
export function ToastProvider({ children }: { children: ReactNode }) {
  const [list, setList] = useState<Toast[]>([])
  const push = useCallback((text: string, tone: Toast['tone'] = 'ok') => {
    const id = Date.now() + Math.random()
    setList((l) => [...l.slice(-2), { id, text, tone }])
    // errors stay up longer: there is no other copy of the message on screen
    setTimeout(() => setList((l) => l.filter((t) => t.id !== id)), tone === 'err' ? 7000 : 3200)
  }, [])
  return (
    <ToastCtx.Provider value={push}>
      {children}
      <div className="ui-toasts" aria-live="polite">
        {list.map((t) => <div key={t.id} className={`ui-toast ui-toast--${t.tone}`} role={t.tone === 'err' ? 'alert' : undefined}>{t.tone === 'ok' ? <Check /> : t.tone === 'err' ? <CircleAlert /> : <Info />}{t.text}</div>)}
      </div>
    </ToastCtx.Provider>
  )
}
export const useToast = () => useContext(ToastCtx)

/* ---------- network ---------- */
export function useOnline() {
  const [on, setOn] = useState(() => (typeof navigator === 'undefined' ? true : navigator.onLine))
  useEffect(() => {
    const a = () => setOn(true), b = () => setOn(false)
    window.addEventListener('online', a); window.addEventListener('offline', b)
    return () => { window.removeEventListener('online', a); window.removeEventListener('offline', b) }
  }, [])
  return on
}
export function NetPill({ online }: { online: boolean }) {
  if (online) return null
  return <div className="ui-net" role="status"><span><WifiOff aria-hidden="true" /> אין חיבור. הדיווחים יישמרו וישלחו כשהרשת תחזור.</span></div>
}

/* ---------- misc helpers ---------- */
const nf = new Intl.NumberFormat('he-IL')
export const num = (v: number) => nf.format(v)
export function ago(ts: number, now = Date.now()) {
  const s = Math.max(0, Math.round((now - ts) / 1000))
  if (s < 45) return 'עכשיו'
  const m = Math.round(s / 60)
  if (m < 60) return m === 1 ? 'לפני דקה' : `לפני ${m} דק׳`
  const h = Math.round(m / 60)
  if (h < 24) return h === 1 ? 'לפני שעה' : `לפני ${h} שעות`
  const d = Math.round(h / 24)
  return d === 1 ? 'אתמול' : `לפני ${d} ימים`
}
/** `ago` that keeps itself up to date, without its page drawing again. */
export function Ago({ ts }: { ts: number }) {
  return <>{useOnClock(() => ago(ts))}</>
}
export async function copyText(t: string) {
  try { await navigator.clipboard.writeText(t); return true } catch { return false }
}
export const waHref = (text: string) => `https://wa.me/?text=${encodeURIComponent(text)}`
export { cx }

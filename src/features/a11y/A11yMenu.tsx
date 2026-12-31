/** The accessibility button and its menu. The site itself is built to the standard; this lets a person fit it to themselves on top of that. */
import { useEffect, useRef, useState } from 'react'
import { Accessibility, ALargeSmall, CirclePause, Contrast, Heading, Link2, Minus, MousePointer2, Palette, Plus, RotateCcw, Sun, Type, UnfoldHorizontal, type LucideIcon } from 'lucide-react'
import { Modal } from '../../components/ui/kit'
import { applyPrefs, NONE, readPrefs, savePrefs, TEXT_SCALE, toggleFlag, type Flag, type Prefs, type Text } from './prefs'
import './a11y.css'

const OPTIONS: [Flag, string, LucideIcon][] = [
  ['contrast', 'ניגודיות כהה', Contrast], ['light', 'ניגודיות בהירה', Sun], ['gray', 'גווני אפור', Palette], ['links', 'הדגשת קישורים', Link2],
  ['heads', 'הדגשת כותרות', Heading], ['font', 'גופן קריא', Type], ['space', 'ריווח טקסט', UnfoldHorizontal], ['still', 'עצירת תנועה', CirclePause], ['cursor', 'סמן גדול', MousePointer2],
]
export const OPEN_A11Y = 'givemitz:a11y-open'
const HIDE = 'givemitz:a11y-hidden'
/** After the window closes and gives focus back to the button: move on to the page itself. */
const toMain = () => window.setTimeout(() => { const m = document.querySelector<HTMLElement>('main'); if (m) { if (!m.hasAttribute('tabindex')) m.tabIndex = -1; m.focus({ preventScroll: true }) } }, 350)
const hiddenNow = () => { try { return sessionStorage.getItem(HIDE) === '1' } catch { return false } }

export function A11yMenu({ button = true }: { button?: boolean }) {
  const [open, setOpen] = useState(false)
  const [hidden, setHidden] = useState(hiddenNow)
  const [p, setP] = useState<Prefs>(readPrefs)
  const [said, setSaid] = useState('')
  const first = useRef(true)
  useEffect(() => { const on = () => setOpen(true); window.addEventListener(OPEN_A11Y, on); return () => window.removeEventListener(OPEN_A11Y, on) }, [])
  useEffect(() => { if (first.current) { first.current = false; return } applyPrefs(p); savePrefs(p) }, [p])
  if (window.self !== window.top) return null
  const size = (d: 1 | -1) => { const t = Math.min(3, Math.max(0, p.text + d)) as Text; setP({ ...p, text: t }); setSaid(`גודל טקסט ${Math.round(TEXT_SCALE[t] * 100)} אחוז`) }
  const hide = () => { try { sessionStorage.setItem(HIDE, '1') } catch { /* hidden until the page is loaded again */ } setHidden(true); setOpen(false); toMain() }
  const used = p.text > 0 || p.on.length > 0
  return (
    <>
      {button && !hidden && (
        <button type="button" className={`axb${used ? ' is-used' : ''}`} aria-haspopup="dialog" aria-expanded={open} aria-label="תפריט נגישות" onClick={() => setOpen(true)}><Accessibility aria-hidden="true" /></button>
      )}
      <Modal open={open} onClose={() => setOpen(false)} title="התאמות נגישות" sub="הבחירות נשמרות במכשיר הזה בלבד." width={460}>
        <div className="axm">
          <div className="axm__size" role="group" aria-label="גודל הטקסט">
            <span><ALargeSmall aria-hidden="true" />גודל הטקסט</span>
            <button type="button" aria-label="הקטנת הטקסט" aria-disabled={p.text === 0} onClick={() => size(-1)}><Minus aria-hidden="true" /></button>
            <b className="num">{Math.round(TEXT_SCALE[p.text] * 100)}%</b>
            <button type="button" aria-label="הגדלת הטקסט" aria-disabled={p.text === 3} onClick={() => size(1)}><Plus aria-hidden="true" /></button>
          </div>
          <div className="axm__grid">
            {OPTIONS.map(([f, label, I]) => <button key={f} type="button" aria-pressed={p.on.includes(f)} onClick={() => setP(toggleFlag(p, f))}><I aria-hidden="true" />{label}</button>)}
          </div>
          <button type="button" className="axm__reset" aria-disabled={!used} onClick={() => { if (used) { setP(NONE); setSaid('כל ההתאמות אופסו') } }}><RotateCcw aria-hidden="true" />איפוס כל ההתאמות</button>
          <p className="axm__foot"><a href="#/accessibility" onClick={() => { setOpen(false); toMain() }}>הצהרת נגישות ופנייה לרכז</a>{button && !hidden && <button type="button" onClick={hide}>הסתרת הכפתור בביקור הזה</button>}</p>
          <span className="sr-only" role="status">{said}</span>
        </div>
      </Modal>
    </>
  )
}

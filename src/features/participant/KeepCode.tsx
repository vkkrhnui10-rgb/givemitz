import { useState } from 'react'
import { Btn, useToast } from '../../components/ui/kit'
import './keep-code.css'

/** The live recovery code is long on purpose (it cannot be guessed), so nobody copies it by hand: it is kept with one tap. */
export function KeepCode({ code, who, campaign }: { code: string; who: string; campaign: string }) {
  const toast = useToast()
  const [open, setOpen] = useState(false)
  const text = `קוד השחזור של ${who} בקמפיין "${campaign}":\n${code}\nהקוד סודי. שומרים אותו רק אצלכם.`
  const copy = () => { void navigator.clipboard?.writeText(code).then(() => toast('קוד השחזור הועתק'), () => setOpen(true)) }
  const keep = () => { if (navigator.share) navigator.share({ text }).catch(() => {}); else copy() }
  return (
    <div className="cp__keep">
      <div><Btn variant="ghost" onClick={keep}>{typeof navigator.share === 'function' ? 'לשלוח לעצמי' : 'העתקת הקוד'}</Btn>{typeof navigator.share === 'function' && <Btn variant="ghost" onClick={copy}>העתקה</Btn>}</div>
      <button type="button" className="wz__link" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? 'להסתיר את הקוד' : 'להציג את הקוד'}</button>
      {open && <p className="cp__code num cp__code--long" dir="ltr">{code}</p>}
    </div>
  )
}

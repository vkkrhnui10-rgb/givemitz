/**
 * A participant lost the phone (or the code): the organiser makes a personal way back. The same entry card the schools use
 * (server: gm_r63_admin 'cards', for every kind of campaign): one use, the old device is signed out when it is used, the points stay.
 */
import { useState } from 'react'
import { Copy, KeyRound } from 'lucide-react'
import type { Campaign } from '../../domain/app'
import { schoolsFor } from '../../api/schools'
import { errorText } from '../../lib/errors'
import { Qr } from '../../components/app/Qr'
import { Btn, copyText, useToast, waHref } from '../../components/ui/kit'

export function ReturnLink({ c, who }: { c: Pick<Campaign, 'id' | 'slug' | 'name' | 'demo'>; who: { id: string; name: string } }) {
  const api = schoolsFor(c)
  const toast = useToast()
  const [url, setUrl] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  if (!api) return null
  const make = async () => {
    setBusy(true)
    try { setUrl((await api.issueCards(c.id, [{ id: who.id, alias: who.name }], c.slug))[0].link) } catch (e) { toast(errorText(e), 'err') } finally { setBusy(false) }
  }
  if (!url) return (
    <div className="rl">
      <Btn size="sm" variant="ghost" busy={busy} onClick={() => void make()}><KeyRound /> קישור חזרה לטלפון חדש</Btn>
      <small className="ui-field__hint">למי שהחליף או איבד טלפון. הנקודות נשארות.</small>
    </div>
  )
  return (
    <div className="rl ui-stack" role="status">
      <b>הקישור של {who.name} מוכן</b>
      <p className="ui-field__hint">פותחים אותו בטלפון החדש, או סורקים את הקוד. הוא אישי, עובד פעם אחת, ומחליף כל קוד קודם. המכשיר הישן יתנתק כשייכנסו איתו.</p>
      <Qr value={url} label={`קוד QR לחזרה של ${who.name}`} download={false} />
      <div className="ui-row">
        <Btn size="sm" variant="wa" href={waHref(`היי ${who.name}, זה הקישור האישי שלך לחזור ל"${c.name}" עם כל הנקודות. פותחים אותו בטלפון החדש, ולא מעבירים הלאה:\n${url}`)}>שליחה ב-WhatsApp</Btn>
        <Btn size="sm" variant="ghost" onClick={async () => { const ok = await copyText(url); toast(ok ? 'הקישור הועתק' : 'לא הצלחנו להעתיק', ok ? 'ok' : 'err') }}><Copy /> העתקה</Btn>
      </div>
    </div>
  )
}

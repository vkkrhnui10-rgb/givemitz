import { useEffect, useMemo, useRef, useState } from 'react'
import { Printer, Search, Users } from 'lucide-react'
import { normalizeLevels } from '../../../domain/app'
import { CERT_H, CERT_W, Certificate, drawCertificate, type CertData } from '../../../components/app/Certificate'
import { Btn, Empty, Skel, cx, num, useToast } from '../../../components/ui/kit'
import { isExample, useDash } from '../ctx'

/** Participation certificate for one participant: approved points only, never a winner's certificate. */
export function CertStudio() {
  const { c, people } = useDash()
  const [q, setQ] = useState('')
  const [pick, setPick] = useState<string | null>(null)
  const [grp, setGrp] = useState('')
  const [printing, setPrinting] = useState(false)
  const toast = useToast()
  const rows = useMemo(() => (people.data ?? []).filter((p) => p.approvedPoints > 0).sort((a, b) => b.approvedPoints - a.approvedPoints), [people.data])
  const inGroup = grp ? rows.filter((p) => p.groupId === grp) : rows
  const shown = q.trim() ? inGroup.filter((p) => p.name.includes(q.trim())) : inGroup
  const sel = rows.find((p) => p.profileId === pick) ?? null
  const levels = normalizeLevels(c.levels)
  const pv = useRef<HTMLDivElement>(null)
  // On a phone the preview sits under the list: bring it into view when someone is picked.
  useEffect(() => { if (pick && pv.current && matchMedia?.('(max-width: 1000px)').matches) pv.current.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' }) }, [pick])

  if (people.loading && !people.data) return <div className="ui-stack"><Skel h={48} /><Skel h={48} /><Skel h={48} /></div>
  if (!rows.length) return <Empty icon={<Users />} title="עוד אין למי להכין תעודה">תעודה מוכנים למשתתף שיש לו לפחות דיווח אחד מאושר. ברגע שיאושרו דיווחים, המשתתפים יופיעו כאן.</Empty>

  const certFor = (p: (typeof rows)[number]): CertData => {
    const l = levels[levels.reduce((k, x, i) => (p.approvedPoints >= x.at ? i : k), 0)]
    return { name: p.name, campaign: c.name, points: p.approvedPoints, level: l.name, levelIcon: l.icon, group: p.groupId ? c.groups.find((g) => g.id === p.groupId)?.name : undefined, example: isExample(c) }
  }
  // A ceremony needs one sheet per participant: draw them one by one into pictures, then the print dialog (one per page).
  const printAll = async () => {
    const list = inGroup
    if (!list.length || !pv.current) return
    setPrinting(true)
    const wrap = document.createElement('div')
    wrap.className = 'cert-print'
    try {
      await document.fonts.ready
      const cv = document.createElement('canvas')
      cv.width = CERT_W; cv.height = CERT_H
      for (const p of list) {
        drawCertificate(cv, certFor(p), pv.current)
        const img = new Image()
        img.alt = `תעודה של ${p.name}`
        img.src = cv.toDataURL('image/jpeg', 0.92)
        wrap.append(img)
        await new Promise((r) => setTimeout(r, 0))
      }
      document.body.append(wrap)
      await Promise.all([...wrap.querySelectorAll('img')].map((i) => i.decode().catch(() => {})))
      const done = () => { wrap.remove(); window.removeEventListener('afterprint', done) }
      window.addEventListener('afterprint', done)
      window.print()
      setTimeout(done, 60_000)
    } catch { wrap.remove(); toast('לא הצלחנו להכין את התעודות להדפסה', 'err') } finally { setPrinting(false) }
  }
  const lvl = sel ? levels[levels.reduce((k, l, i) => (sel.approvedPoints >= l.at ? i : k), 0)] : null
  const group = sel?.groupId ? c.groups.find((g) => g.id === sel.groupId)?.name : undefined
  return (
    <div className="sd-cert">
      <div className="ui-card sd-cert__list">
        <div className="sd-head"><h2 className="ui-card__title">תעודת השתתפות</h2><p className="ui-card__sub">בוחרים משתתף, והתעודה מוכנה להורדה.</p></div>
        {c.groups.length > 0 && (
          <select className="ui-select" value={grp} onChange={(e) => setGrp(e.target.value)} aria-label="קבוצה">
            <option value="">כל הקבוצות</option>
            {c.groups.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
          </select>
        )}
        <label className="sd-search"><Search aria-hidden="true" /><input className="ui-input" placeholder="חיפוש לפי שם" value={q} onChange={(e) => setQ(e.target.value)} aria-label="חיפוש משתתף" /></label>
        <ul role="listbox" aria-label="משתתפים">
          {shown.map((p) => (
            <li key={p.profileId} role="option" aria-selected={pick === p.profileId}>
              <button type="button" className={cx(pick === p.profileId && 'is-on')} onClick={() => setPick(p.profileId)}>
                <span>{p.name}{p.groupId && <small>{c.groups.find((g) => g.id === p.groupId)?.name}</small>}</span>
                <b className="num">{num(p.approvedPoints)}</b>
              </button>
            </li>
          ))}
          {!shown.length && <li className="sd-note">אין משתתף בשם הזה.</li>}
        </ul>
        <Btn variant="ghost" busy={printing} disabled={!inGroup.length} onClick={printAll}><Printer /> הדפסת {inGroup.length} תעודות</Btn>
        <p className="sd-note">לטקס: תעודה לכל משתתף{grp ? ' בקבוצה' : ''}, אחת בכל עמוד. אפשר גם לשמור כ-PDF מחלון ההדפסה.</p>
      </div>
      <div className="sd-cert__pv" ref={pv}>
        {sel && lvl
          ? <Certificate key={sel.profileId} data={{ name: sel.name, campaign: c.name, points: sel.approvedPoints, level: lvl.name, levelIcon: lvl.icon, group, example: isExample(c) }} fileName={`תעודה - ${sel.name}`} />
          : <p className="sd-cert__empty">בוחרים משתתף מהרשימה, והתעודה שלו מופיעה כאן, מוכנה להורדה.</p>}
        <p className="sd-note">תעודת השתתפות בלבד, עם הנקודות שאושרו. היא לא קובעת זוכים ולא חתומה.</p>
      </div>
    </div>
  )
}

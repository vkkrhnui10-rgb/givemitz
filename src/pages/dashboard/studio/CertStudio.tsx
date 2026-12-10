import { useEffect, useMemo, useRef, useState } from 'react'
import { Search, Users } from 'lucide-react'
import { normalizeLevels } from '../../../domain/app'
import { Certificate } from '../../../components/app/Certificate'
import { Empty, Skel, cx, num } from '../../../components/ui/kit'
import { isExample, useDash } from '../ctx'

/** Participation certificate for one participant: approved points only, never a winner's certificate. */
export function CertStudio() {
  const { c, people } = useDash()
  const [q, setQ] = useState('')
  const [pick, setPick] = useState<string | null>(null)
  const rows = useMemo(() => (people.data ?? []).filter((p) => p.approvedPoints > 0).sort((a, b) => b.approvedPoints - a.approvedPoints), [people.data])
  const shown = q.trim() ? rows.filter((p) => p.name.includes(q.trim())) : rows
  const sel = rows.find((p) => p.profileId === pick) ?? null
  const levels = normalizeLevels(c.levels)
  const pv = useRef<HTMLDivElement>(null)
  // On a phone the preview sits under the list: bring it into view when someone is picked.
  useEffect(() => { if (pick && pv.current && matchMedia?.('(max-width: 1000px)').matches) pv.current.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' }) }, [pick])

  if (people.loading && !people.data) return <div className="ui-stack"><Skel h={48} /><Skel h={48} /><Skel h={48} /></div>
  if (!rows.length) return <Empty icon={<Users />} title="עוד אין למי להכין תעודה">תעודה מוכנים למשתתף שיש לו לפחות דיווח אחד מאושר. ברגע שיאושרו דיווחים, המשתתפים יופיעו כאן.</Empty>

  const lvl = sel ? levels[levels.reduce((k, l, i) => (sel.approvedPoints >= l.at ? i : k), 0)] : null
  const group = sel?.groupId ? c.groups.find((g) => g.id === sel.groupId)?.name : undefined
  return (
    <div className="sd-cert">
      <div className="ui-card sd-cert__list">
        <div className="sd-head"><h3 className="ui-card__title">תעודת השתתפות</h3><p className="ui-card__sub">בוחרים משתתף, והתעודה מוכנה להורדה.</p></div>
        <label className="sd-search"><Search aria-hidden="true" /><input className="ui-input" placeholder="חיפוש לפי שם" value={q} onChange={(e) => setQ(e.target.value)} aria-label="חיפוש משתתף" /></label>
        <ul role="listbox" aria-label="משתתפים">
          {shown.map((p) => (
            <li key={p.profileId} role="option" aria-selected={pick === p.profileId}>
              <button className={cx(pick === p.profileId && 'is-on')} onClick={() => setPick(p.profileId)}>
                <span>{p.name}{p.groupId && <small>{c.groups.find((g) => g.id === p.groupId)?.name}</small>}</span>
                <b className="num">{num(p.approvedPoints)}</b>
              </button>
            </li>
          ))}
          {!shown.length && <li className="sd-note">אין משתתף בשם הזה.</li>}
        </ul>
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

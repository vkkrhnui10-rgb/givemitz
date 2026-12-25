/**
 * Advanced duplication (#/duplicate/<campaignId>), owner only (server R57, atomic and audited). The manager picks
 * which components to copy (only those the source really has are offered), a name and a new start date; the
 * schedule is re-based by whole days. Participants, reports, points, entitlements, staff and invites are never copied.
 * Also: save this campaign as an owner template. Hidden entirely when the server does not offer it.
 */
import { useMemo, useState } from 'react'
import { BookMarked, CopyPlus, LayoutDashboard } from 'lucide-react'
import { generatorApi, COMPONENTS, NEVER_COPIED_LABEL, reasonText, type ComponentId, type DuplicateResult } from '../../api/generator'
import { UncertainError, api } from '../../api'
import { AppBar } from '../../components/app/common'
import { Banner, Btn, StateScreen, useToast, BackLink } from '../../components/ui/kit'
import { slugify } from '../../lib/slug'
import { link } from '../../lib/router'
import { useAsync } from '../../lib/useAsync'
import { errorText } from '../../lib/errors'
import { todayLocal } from '../../features/generator/calendar'
import './generator.css'

/** The copy is born with a technical address (g-3f2a…). Nobody has it yet, so it gets one people can read; if that fails, the first one works. */
async function readableLink(id: string, name: string) {
  try {
    const base = slugify(name)
    if (base.length < 3) return
    let slug = base
    for (let i = 2; !(await api.campaigns.slugAvailable(slug)); i++) { if (i > 9) return; slug = `${base}-${i}` }
    await api.campaigns.update(id, { slug })
  } catch { /* the technical address stays; the manager can change it in the settings */ }
}

export function DuplicatePage({ id }: { id: string }) {
  const toast = useToast()
  const gen = generatorApi()
  const today = useMemo(() => todayLocal(), [])
  const data = useAsync(async () => {
    if (!gen) return null
    const caps = await gen.capabilities()
    if (!caps.duplicate) return { caps, preview: null }
    return { caps, preview: await gen.duplicatePreview(id) }
  }, [id])
  const [pick, setPick] = useState<Partial<Record<ComponentId, boolean>>>({})
  const [name, setName] = useState('')
  const [when, setWhen] = useState<'now' | 'date'>('now')
  const [date, setDate] = useState(today)
  const [busy, setBusy] = useState(false)
  const [reqId, setReqId] = useState(() => crypto.randomUUID())
  const [done, setDone] = useState<DuplicateResult | null>(null)
  const [tplName, setTplName] = useState('')

  if (data.loading) return <div className="gn"><AppBar /><main className="ui-page gn__main" aria-busy="true"><p className="gn-meta">טוענים…</p></main></div>
  if (data.error) return <StateScreen alert icon={<CopyPlus />} title="לא הצלחנו לטעון" actions={<Btn variant="dark" onClick={data.reload}>לנסות שוב</Btn>}>{errorText(data.error)}</StateScreen>
  if (!data.data?.preview) return <StateScreen icon={<CopyPlus />} title="שכפול מתקדם לא זמין כאן" actions={<Btn variant="dark" href="#/campaigns">הקמפיינים שלי</Btn>}>שכפול מתקדם עוד לא זמין. אפשר להשתמש בשכפול הרגיל מרשימת הקמפיינים.</StateScreen>
  const { preview: p, caps } = data.data
  const offered = COMPONENTS.filter((c) => p.components[c.id]?.available)
  const isOn = (k: ComponentId) => pick[k] ?? true
  const options = () => ({ ...(name.trim() ? { name: name.trim() } : {}), start: when === 'now' ? 'now' : date, components: Object.fromEntries(offered.map((c) => [c.id, isOn(c.id)])) as Partial<Record<ComponentId, boolean>> })

  const run = async () => {
    if (!gen) return
    if (when === 'date' && (!/^\d{4}-\d{2}-\d{2}$/.test(date) || date < today)) { toast('בחרו תאריך מהיום והלאה.', 'err'); return }
    setBusy(true)
    try {
      const r = await gen.duplicate(id, options(), reqId)
      if (!r.replayed) await readableLink(r.campaignId, name.trim() || p.name)
      setDone(r)
    } catch (e) {
      // Uncertain: the SAME request id is kept, so pressing again never creates a second copy.
      toast(e instanceof UncertainError ? 'לא בטוח שהשכפול הסתיים. לחצו שוב: זה בטוח, לא ייווצר עותק כפול.' : errorText(e), 'err')
    } finally { setBusy(false) }
  }

  if (done) return (
    <div className="gn"><AppBar><BackLink href="#/campaigns">הקמפיינים שלי</BackLink></AppBar>
      <main className="ui-page gn__main">
        <section className="ui-card gn-result gn-done" aria-labelledby="dp-done">
          <h1 id="dp-done">{done.replayed ? 'העותק כבר נוצר' : 'העותק מוכן כטיוטה'}</h1>
          <p>נוצר קמפיין חדש, בלי משתתפים, דיווחים, נקודות, צוות או חבילה. ההפעלה בדשבורד.</p>
          {done.skipped.length > 0 && <ul className="gn-steps">{done.skipped.map((s, k) => <li key={k} className="is-skipped"><span aria-hidden="true">–</span> {s.item ? `${s.item}: ` : ''}{reasonText(s.reason)}</li>)}</ul>}
          <div className="gn-acts">
            <Btn size="lg" variant="dark" href={link.dashboard(done.campaignId)}><LayoutDashboard aria-hidden="true" /> לקמפיין החדש</Btn>
            <Btn variant="ghost" onClick={() => { setDone(null); setReqId(crypto.randomUUID()) }}>עותק נוסף</Btn>
          </div>
        </section>
      </main>
    </div>
  )

  return (
    <div className="gn">
      <AppBar><BackLink href="#/campaigns">הקמפיינים שלי</BackLink></AppBar>
      <main className="ui-page gn__main">
        <header className="ui-page-head gn__head">
          <div className="ui-page-head__t">
          <h1>שכפול מתקדם: {p.name}</h1>
          <p className="ui-page-head__sub">בוחרים מה להעתיק, ותאריך התחלה חדש. כל המשימות המתוזמנות, משימות הבזק ושעות הכפל זזים יחד לתאריך החדש.</p>
          </div>
        </header>
        <section className="ui-card gn-card" aria-labelledby="dp-what">
          <h2 id="dp-what">מה להעתיק</h2>
          <ul className="gn-pick">
            {offered.map((c) => (
              <li key={c.id}><label className="gn-check"><input type="checkbox" checked={isOn(c.id)} onChange={(e) => setPick({ ...pick, [c.id]: e.target.checked })} />
                <span><b>{c.label}{p.components[c.id]?.count ? ` (${p.components[c.id]!.count})` : ''}</b><small>{c.hint}</small></span></label></li>
            ))}
          </ul>
          <Banner tone="ok">לעולם לא מועתקים: {p.neverCopied.map((x) => NEVER_COPIED_LABEL[x] ?? x).join(', ')}. העותק נפתח כטיוטה חינמית.</Banner>
        </section>
        <section className="ui-card gn-card" aria-labelledby="dp-when">
          <h2 id="dp-when">שם ותאריך</h2>
          <div className="gn-form">
            <label>שם הקמפיין החדש<input value={name} maxLength={100} placeholder={`${p.name} (עותק)`} onChange={(e) => setName(e.target.value)} /></label>
            <fieldset className="ui-chips" aria-label="מתי מתחילים"><button type="button" className="ui-chip" aria-pressed={when === 'now'} onClick={() => setWhen('now')}>מהיום</button><button type="button" className="ui-chip" aria-pressed={when === 'date'} onClick={() => setWhen('date')}>בתאריך אחר</button></fieldset>
            {when === 'date' && <label>תאריך התחלה<input type="date" min={today} value={date} onChange={(e) => setDate(e.target.value)} /></label>}
          </div>
          <div className="gn-acts"><Btn size="lg" busy={busy} onClick={run}><CopyPlus aria-hidden="true" /> יצירת העותק</Btn></div>
        </section>
        {caps.templates && (
          <section className="ui-card gn-card" aria-labelledby="dp-tpl">
            <h2 id="dp-tpl">שמירה כתבנית</h2>
            <p className="gn-meta">תבנית שומרת רק את ההגדרות (משימות, ניקוד, קבוצות, דרגות, תקנון, הודעות). בלי משתתפים ובלי תאריכים.</p>
            <div className="gn-row"><input aria-label="שם התבנית" value={tplName} maxLength={60} placeholder={p.name.slice(0, 60)} onChange={(e) => setTplName(e.target.value)} />
              <Btn variant="ghost" onClick={async () => { try { await gen!.templateFromCampaign(id, (tplName.trim() || p.name).slice(0, 60)); toast('נשמר בתבניות שלי', 'ok') } catch (e) { toast(errorText(e), 'err') } }}><BookMarked aria-hidden="true" /> שמירה כתבנית</Btn></div>
          </section>
        )}
      </main>
    </div>
  )
}

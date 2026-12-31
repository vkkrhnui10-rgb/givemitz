import { count } from '../../../lib/count'
import { useEffect, useMemo, useState } from 'react'
import { Qr } from '../../../components/app/Qr'
import '../../../features/schools/schools.css'
import { Crown, Download, Printer, Settings2, FileUp, ListPlus, Plus, Search, Share2, ShieldCheck, Trash2, UserPlus, Users } from 'lucide-react'
import { api } from '../../../api'
import type { Campaign, Color, Group } from '../../../domain/app'
import { COLORS } from '../../../domain/app'
import { Badge, Banner, Btn, DemoBadge, Empty, Modal, Seg, Skel, SubTabs, ago, num, useToast } from '../../../components/ui/kit'
import { MAX_GROUPS, MAX_NAME, previewGroups } from '../../../domain/groupsImport'
import { downloadCsv, toCsv } from '../../../lib/csv'
import { opsFor } from '../../../api/ops' // ws-ops
import { allParticipants, csvParticipants } from '../../../features/ops/exports' // ws-ops
import { isExample, useDash } from '../ctx'
import { link } from '../../../lib/router'
import { errorText } from '../../../lib/errors'
import { RejectedError, type ParticipantRow } from '../../../api/contracts'
import { schoolsFor } from '../../../api/schools' // ws-schools
import { useSubTab } from '../useSubTab'
import { ReturnLink } from '../../../features/participant/ReturnLink'
import { lazy, Suspense } from 'react' // ws-schools
const SchoolPanel = lazy(() => import('../../../features/schools/SchoolPanel').then((m) => ({ default: m.SchoolPanel }))) // ws-schools

export function PeopleTab() {
  const [sub, setSub] = useSubTab('people', ['people', 'groups', 'access', 'school'] as const)
  const { c, people, refresh } = useDash(), school = !!schoolsFor(c) && c.orgKind !== 'family' // ws-schools (a family has no classes)
  return (
    <div className="ui-stack">
      <SubTabs label="משתתפים וקבוצות" value={sub} onChange={setSub} items={[{ id: 'people', label: 'משתתפים' }, { id: 'groups', label: 'קבוצות' }, { id: 'access', label: 'פרטיות והרשאות' }, ...(school ? [{ id: 'school' as const, label: 'בית ספר' }] : [])]} />
      {sub === 'school' && school && <Suspense fallback={<Skel h={200} />}><SchoolPanel c={c} onChanged={() => { refresh(); people.reload() }} /></Suspense>}
      {sub === 'people' && <People />}
      {sub === 'groups' && <Groups />}
      {sub === 'access' && <Access />}
    </div>
  )
}

/** the name the server leaves on a removed participant (R63); their points stay, so the totals stay right */
const REMOVED_NAME = 'תלמיד/ה שהוסר/ה'
const PAGE = 100, LIST_CAP = 1000

function People() {
  const { c, people, snap, share, reports } = useDash()
  const toast = useToast()
  const [q, setQ] = useState('')
  const [g, setG] = useState('all')
  // the list holds at most LIST_CAP rows (bounded server pages); past that, a name search asks the server
  const capped = (people.data?.length ?? 0) >= LIST_CAP
  const term = q.trim()
  const [found, setFound] = useState<{ q: string; rows: ParticipantRow[] } | null>(null)
  const [searching, setSearching] = useState(false)
  useEffect(() => {
    if (!capped || term.length < 2) { setFound(null); return }
    let live = true
    const t = setTimeout(() => { setSearching(true); api.participants(c.id, term).then((r) => { if (live) setFound({ q: term, rows: r }) }, () => { if (live) setFound({ q: term, rows: [] }) }).finally(() => live && setSearching(false)) }, 300)
    return () => { live = false; clearTimeout(t) }
  }, [capped, term, c.id])
  const source = capped && term.length >= 2 ? (found?.q === term ? found.rows : []) : (people.data ?? [])
  const rows = useMemo(() => source.filter((p) => p.name !== REMOVED_NAME && (!term || p.name.includes(term)) && (g === 'all' || (g === 'none' ? !p.groupId : p.groupId === g))).sort((a, b) => b.approvedPoints - a.approvedPoints), [source, term, g])
  // two people with the same name in the same group: a short mark, the same one each time
  const twins = useMemo(() => { const n = new Map<string, number>(); for (const p of source) { const k = `${p.name}|${p.groupId ?? ''}`; n.set(k, (n.get(k) ?? 0) + 1) } return new Set([...n].filter(([, v]) => v > 1).map(([k]) => k)) }, [source])
  const [shown, setShown] = useState(PAGE)
  useEffect(() => setShown(PAGE), [term, g])
  const assign = async (pid: string, gid: string) => {
    try { await api.profiles.assign(c.id, pid, gid); toast('השיוך עודכן', 'ok'); people.reload(); snap.reload(); reports.reload() }
    catch (e) { toast(errorText(e), e instanceof RejectedError ? 'info' : 'err'); people.reload() }
  }
  const [move, setMove] = useState<{ p: ParticipantRow; to: string } | null>(null)
  const total = people.data?.length ?? 0
  const [bonusFor, setBonusFor] = useState<ParticipantRow | null>(null)
  const canBonus = c.state === 'active' || c.state === 'results'
  const canManage = canBonus || c.groups.length > 0
  const gname = (id?: string) => c.groups.find((x) => x.id === id)?.name ?? ''
  const exportCsv = async () => {
    // ws-ops: every participant from the server, page by page (the list on this screen is bounded); older servers: the list below.
    const ops = opsFor(c)
    if (ops) { try { const all = await allParticipants(ops, c.id); downloadCsv(`${c.name} - משתתפים`, csvParticipants(all, (id) => gname(id ?? undefined))); toast(`ירד קובץ עם ${count(all.length, 'משתתף אחד', 'משתתפים')}`, 'ok'); return } catch { /* not connected: fall back */ } }
    const head = ['מקום', 'שם', ...(c.groups.length ? ['קבוצה'] : []), 'נקודות מאושרות', 'דיווחים שאושרו', 'פעילות אחרונה']
    const body = rows.map((p, i) => [i + 1, p.name, ...(c.groups.length ? [gname(p.groupId)] : []), p.approvedPoints, p.reports, p.lastAt ? new Date(p.lastAt).toLocaleString('he-IL') : ''])
    downloadCsv(`${c.name} - משתתפים`, toCsv(head, body))
    toast(`ירד קובץ עם ${count(rows.length, 'משתתף אחד', 'משתתפים')}`, 'ok')
  }

  return (
    <section className="ui-card">
      <div className="ui-card__head">
        <div><h2 className="ui-card__title">משתתפים</h2><p className="ui-card__sub"><span className="num">{num(total)}</span> מתוך <span className="num">{num(c.entitlement.maxParticipants)}</span> בחבילה · מדורגים לפי נקודות מאושרות</p></div>
        <span className="pp__heads">
          {total > 0 && !isExample(c) && <Btn variant="ghost" onClick={exportCsv} disabled={!rows.length}><Download /> ייצוא לאקסל</Btn>}
          <Btn variant="soft" onClick={share}><UserPlus /> הזמנת משתתפים</Btn>
        </span>
      </div>
      {total > 0 && (
        <div className="rp__bar">
          <label className="rp__search"><Search aria-hidden="true" /><input className="ui-input" type="search" placeholder="חיפוש משתתף" value={q} onChange={(e) => setQ(e.target.value)} aria-label="חיפוש משתתף" /></label>
          {c.groups.length > 0 && <select className="ui-input ui-select pp__gsel" value={g} onChange={(e) => setG(e.target.value)} aria-label="סינון לפי קבוצה"><option value="all">כל הקבוצות</option>{c.groups.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}<option value="none">בלי קבוצה</option></select>}
        </div>
      )}
      {capped && <Banner tone="info">בקמפיין הזה יותר מ-<span className="num">{num(LIST_CAP)}</span> משתתפים. ברשימה מוצגים <span className="num">{num(LIST_CAP)}</span> המובילים. כדי למצוא כל משתתף, מחפשים לפי שם (לפחות 2 אותיות).</Banner>}
      {people.loading && !people.data ? <div className="ui-stack"><Skel h={44} /><Skel h={44} /></div> : total === 0 && isExample(c) && (snap.data?.people.length ?? 0) > 0 ? (
        // the example campaign: show the same example participants the public page and the overview show, clearly labelled
        <>
          <Banner tone="info">אלה משתתפים לדוגמה, כמו בדף הציבורי. משתתפים שתיצרו בעצמכם בדף יופיעו כאן עם כל הפעולות: שיוך לקבוצה, בונוס וייצוא.</Banner>
          <div className="ui-scroll-x">
            <table className="ui-table">
              <thead><tr><th>#</th><th>שם</th>{c.groups.length > 0 && <th>קבוצה</th>}<th>נקודות</th></tr></thead>
              <tbody>
                {snap.data!.people.slice(0, 30).map((p, i) => (
                  <tr key={p.name + i}>
                    <td className="num pp__rank">{i < 3 ? <Crown className={`pp__crown pp__crown--${i}`} aria-label={`מקום ${i + 1}`} /> : i + 1}</td>
                    <td><b>{p.name}</b> <DemoBadge>לדוגמה</DemoBadge></td>
                    {c.groups.length > 0 && <td>{gname(p.groupId)}</td>}
                    <td className="num"><b>{num(p.points)}</b></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      ) : total === 0 ? (
        <Empty icon={<Users />} title="עוד אין משתתפים" action={<Btn variant="dark" onClick={share}><Share2 /> שיתוף הקישור</Btn>}>
          {isExample(c) ? 'בקמפיין לדוגמה הדירוג בדף הציבורי הוא להמחשה. משתתפים שתיצרו בעצמכם בדף יופיעו כאן.' : 'מי שנכנס לקישור ויוצר פרופיל יופיע כאן, עם הנקודות והדיווחים שלו.'}
        </Empty>
      ) : searching && !rows.length ? <div className="ui-stack"><Skel h={44} /><Skel h={44} /></div> : rows.length === 0 ? <Empty icon={<Search />} title="לא נמצאו משתתפים">נסו חיפוש אחר.</Empty> : (
        <>
        <div className="ui-scroll-x">
          <table className="ui-table pp__table">
            <thead><tr><th>#</th><th>שם</th>{c.groups.length > 0 && <th>קבוצה</th>}<th>נקודות</th><th>אושרו</th><th>פעילות אחרונה</th>{canManage && <th><span className="sr-only">פעולות</span></th>}</tr></thead>
            <tbody>
              {rows.slice(0, shown).map((p, i) => (
                <tr key={p.profileId}>
                  <td className="num pp__rank">{i < 3 && !q && g === 'all' ? <Crown className={`pp__crown pp__crown--${i}`} aria-label={`מקום ${i + 1}`} /> : i + 1}</td>
                  <td className="pp__nm"><b>{p.name}</b>{twins.has(`${p.name}|${p.groupId ?? ''}`) && <small className="ui-muted" title="יש עוד משתתף עם אותו שם"> · <span dir="ltr">#{p.profileId.slice(-3)}</span></small>}</td>
                  {c.groups.length > 0 && <td className="pp__grp"><span className="pp__gname">{gname(p.groupId) || 'בלי קבוצה'}</span><select className="ui-input ui-select pp__assign" value={p.groupId ?? ''} onChange={(e) => (p.approvedPoints > 0 ? setMove({ p, to: e.target.value }) : assign(p.profileId, e.target.value))} aria-label={`הקבוצה של ${p.name}`}><option value="" disabled>בחירה…</option>{c.groups.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></td>}
                  <td className="num pp__pts"><b>{num(p.approvedPoints)}</b></td>
                  <td className="num pp__reps">{p.reports}</td>
                  <td className="ui-muted pp__last">{p.lastAt ? ago(p.lastAt) : '–'}</td>
                  {canManage && <td className="pp__bon"><Btn size="sm" variant="ghost" onClick={() => setBonusFor(p)} aria-label={`ניהול ${p.name}: שם, קבוצה, בונוס או תיקון נקודות`}><Settings2 /> ניהול</Btn></td>}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {rows.length > shown && <div className="pp__more"><Btn variant="ghost" onClick={() => setShown((n) => n + PAGE)}>הצגת עוד (<span className="num">{num(Math.min(PAGE, rows.length - shown))}</span>)</Btn><small className="ui-muted">מוצגים <span className="num">{num(shown)}</span> מתוך <span className="num">{num(rows.length)}</span></small></div>}
        </>
      )}
      <Modal open={!!move} onClose={() => setMove(null)} title={move ? `להעביר את ${move.p.name} ל${gname(move.to)}?` : ''} width={440}
        foot={<><Btn variant="ghost" onClick={() => setMove(null)}>ביטול</Btn><Btn variant="dark" onClick={() => { const m = move!; setMove(null); void assign(m.p.profileId, m.to) }}>להעביר</Btn></>}>
        <p>{move && <><span className="num">{num(move.p.approvedPoints)}</span> הנקודות שכבר נצברו נשארות ב{gname(move.p.groupId) || 'מקום הקודם'}. מעכשיו כל נקודה חדשה נספרת ל{gname(move.to)}.</>}</p>
      </Modal>
      <BonusModal row={bonusFor} canBonus={canBonus} onAssign={assign} onClose={() => setBonusFor(null)} onDone={() => { people.reload(); snap.reload(); reports.reload() }} />
    </section>
  )
}

/** Colour names for a screen reader (the tokens are English). */
const COLOR_HE: Record<Color, string> = { spark: 'ירוק', sky: 'כחול', coral: 'ורוד', sun: 'צהוב' }

export const groupsLocked = (c: Pick<Campaign, 'demo' | 'state'>) => !c.demo && c.state !== 'draft' && c.state !== 'ready' && c.state !== 'active'

function Groups() {
  const { c, save, snap, people } = useDash()
  const [list, setList] = useState<Group[]>(c.groups)
  const [from, setFrom] = useState(c.groups)
  const dirty = JSON.stringify(list) !== JSON.stringify(from)
  // groups that were added elsewhere (an import of classes, another window): show them, unless something here is still being edited
  const saved = JSON.stringify(c.groups)
  useEffect(() => { if (JSON.stringify(from) === saved) return; if (!dirty) setList(c.groups); else setList((l) => [...l, ...c.groups.filter((g) => !l.some((x) => x.id === g.id) && !from.some((x) => x.id === g.id))]); setFrom(c.groups) }, [saved]) // eslint-disable-line react-hooks/exhaustive-deps
  const names = list.map((g) => g.name.trim().replace(/\s+/g, ' ')), same = names.find((n, i) => n && names.indexOf(n) !== i)
  const pts = (id: string) => snap.data?.groups.find((x) => x.id === id)?.points ?? 0
  const members = (id: string) => (people.data ?? []).filter((p) => p.groupId === id).length
  const add = () => setList((l) => [...l, { id: `g${Date.now().toString(36)}`, name: '', color: COLORS[l.length % COLORS.length] }])
  // The server keeps the groups as they were at activation, so every point stays with its group.
  const locked = groupsLocked(c), running = !c.demo && c.state === 'active' // while it runs groups can be renamed and added, never removed
  const kept = (id: string) => running && c.groups.some((g) => g.id === id)
  const [cards, setCards] = useState(false)
  const competes = c.competition === 'group' || c.competition === 'both'
  const [imp, setImp] = useState<string | null>(null)
  const prev = useMemo(() => (imp == null ? null : previewGroups(imp, list.map((g) => g.name))), [imp, list])
  const addImported = () => {
    if (!prev?.add.length) return
    setList((l) => [...l, ...prev.add.map((name, i) => ({ id: `g${Date.now().toString(36)}${i}`, name, color: COLORS[(l.length + i) % COLORS.length] }))])
    setImp(null)
  }
  const readFile = async (f?: File) => {
    if (!f) return
    if (f.size > 64_000) { setImp(''); return }
    setImp(await f.text())
  }

  return (
    <section className="ui-card">
      <div className="ui-card__head">
        <div><h2 className="ui-card__title">קבוצות ושבטים</h2><p className="ui-card__sub">{competes ? 'הקבוצות מתחרות זו בזו בדף הקמפיין.' : 'התחרות הקבוצתית כבויה. אפשר להפעיל אותה בעיצוב והגדרות.'}</p></div>
        {isExample(c) && <DemoBadge>הנקודות לדוגמה</DemoBadge>}
      </div>
      {locked && <Banner tone="info">הקמפיין הסתיים, והקבוצות נשארות כמו שהן.</Banner>}
      {running && <p className="ui-field__hint">גם עכשיו אפשר להוסיף קבוצה או לתקן שם. אי אפשר למחוק, כדי שהנקודות של כולם יישארו במקום.</p>}
      {list.length === 0 ? <Empty icon={<Users />} title="אין קבוצות" action={locked ? undefined : <Btn variant="dark" onClick={add}><Plus /> הוספת קבוצה</Btn>}>קמפיין יכול לעבוד גם בלי קבוצות. כולם מתקדמים יחד ליעד אחד.</Empty> : (
        <ul className="gr">
          {list.map((g, i) => (
            <li key={g.id}>
              <span className="gr__sw" role="radiogroup" aria-label={`צבע לקבוצה ${g.name || i + 1}`}>
                {COLORS.map((col: Color) => <button key={col} type="button" role="radio" aria-checked={g.color === col} aria-label={COLOR_HE[col]} disabled={locked} style={{ ['--c' as string]: `var(--${col})` }} onClick={() => setList((l) => l.map((x) => (x.id === g.id ? { ...x, color: col } : x)))} />)}
              </span>
              <input className="ui-input" value={g.name} maxLength={MAX_NAME} readOnly={locked} placeholder={`שם קבוצה ${i + 1}`} aria-label={`שם קבוצה ${i + 1}`} onChange={(e) => setList((l) => l.map((x) => (x.id === g.id ? { ...x, name: e.target.value } : x)))} />
              <span className="gr__n"><b className="num">{num(pts(g.id))}</b><small>נק׳ · {members(g.id) === 1 ? 'חבר/ה אחד/ת' : <><span className="num">{members(g.id)}</span> חברים</>}</small></span>
              {!locked && !kept(g.id) && <button className="ui-icon-btn" aria-label={`מחיקת ${g.name || 'הקבוצה'}`} disabled={members(g.id) > 0} title={members(g.id) > 0 ? 'יש בקבוצה משתתפים. העבירו אותם קודם.' : 'מחיקה'} onClick={() => setList((l) => l.filter((x) => x.id !== g.id))}><Trash2 /></button>}
            </li>
          ))}
        </ul>
      )}
      {same && <Banner tone="warn">כבר יש קבוצה בשם "{same}". תנו לכל אחת שם אחר.</Banner>}
      {!locked && <div className="gr__foot">
        {list.length > 0 && list.length < MAX_GROUPS && <Btn variant="ghost" onClick={add}><Plus /> קבוצה נוספת</Btn>}
        {list.length < MAX_GROUPS && <Btn variant="ghost" onClick={() => setImp('')}><ListPlus /> ייבוא רשימה</Btn>}
        {c.groups.length > 1 && !dirty && <Btn variant="ghost" onClick={() => setCards(true)}><Download /> קישורים ו-QR של כולם</Btn>}
        <span style={{ flex: 1 }} />
        {dirty && <Btn variant="ghost" onClick={() => setList(c.groups)}>ביטול</Btn>}
        <Btn variant="dark" disabled={!dirty || !!same || list.some((g) => !g.name.trim())} onClick={() => save({ groups: list.map((g) => ({ ...g, name: g.name.trim() })) }, 'הקבוצות נשמרו')}>שמירה</Btn>
      </div>}
      {cards && <GroupCards c={c} onClose={() => setCards(false)} />}
      <Modal open={imp != null} onClose={() => setImp(null)} title="ייבוא רשימת קבוצות" sub="מדביקים עמודה מאקסל או מגוגל שיטס, או בוחרים קובץ CSV. רק שמות קבוצות, בלי אנשים." width={520}
        foot={<><Btn variant="ghost" onClick={() => setImp(null)}>ביטול</Btn><Btn variant="dark" disabled={!prev?.add.length} onClick={addImported}>{prev?.add.length ? `הוספת ${count(prev.add.length, 'קבוצה אחת', 'קבוצות')}` : 'הוספה'}</Btn></>}>
        <div className="ui-stack">
          <label className="ui-field"><span className="ui-field__label">שם בכל שורה</span>
            <textarea className="ui-input gi__ta" rows={6} value={imp ?? ''} onChange={(e) => setImp(e.target.value)} placeholder={'אריות\nנמרים\nצבאים'} />
          </label>
          <label className="gi__file"><FileUp size={18} /> או בחירת קובץ CSV / TXT<input type="file" accept=".csv,.txt,text/csv,text/plain" onChange={(e) => readFile(e.target.files?.[0])} /></label>
          {prev && (prev.add.length + prev.dup.length + prev.long.length + prev.over.length > 0) && (
            <div className="gi__pv" aria-live="polite">
              {prev.add.length > 0 && <p><b>יתווספו:</b> {prev.add.join(' · ')}</p>}
              {prev.dup.length > 0 && <p className="gi__skip"><b>כבר קיימות, ידולגו:</b> {prev.dup.join(' · ')}</p>}
              {prev.long.length > 0 && <p className="gi__skip"><b>ארוכות מ-{MAX_NAME} תווים, ידולגו:</b> {prev.long.join(' · ')}</p>}
              {prev.over.length > 0 && <Banner tone="warn">אפשר עד {MAX_GROUPS} קבוצות בקמפיין. {prev.over.length} שמות לא ייכנסו.</Banner>}
            </div>
          )}
          <p className="ui-field__hint">הקבוצות מתווספות לרשימה. הן נשמרות רק אחרי לחיצה על "שמירה".</p>
        </div>
      </Modal>
    </section>
  )
}

function Access() {
  const { c, save } = useDash()
  const v = c.privacy ?? 'initials'
  return (
    <div className="ui-grid-2 pp__acc">
      <section className="ui-card ui-stack">
        <div><h2 className="ui-card__title">איך שמות מופיעים בדף הציבורי</h2><p className="ui-card__sub">חל על הדירוג האישי, הפעילות האחרונה והיכל התהילה.</p></div>
        <Seg label="תצוגת שמות" value={v} onChange={(x) => save({ privacy: x }, 'הגדרת הפרטיות נשמרה')} items={[{ id: 'full', label: 'שם מלא' }, { id: 'initials', label: 'אות ראשונה' }, { id: 'hidden', label: 'בלי שמות' }]} />
        <div className="pp__ex"><span>לדוגמה:</span><b>{v === 'full' ? 'יוסף מזרחי' : v === 'initials' ? 'י.' : 'משתתף/ת'}</b></div>
        <p className="ui-field__hint">השם המלא לא נשלח לדף בכלל, ולכן אי אפשר לגלות אותו. מומלץ לקמפיינים של ילדים: בלי שמות, או אות ראשונה בלבד.</p>
      </section>
      <section className="ui-card ui-stack">
        <div><h2 className="ui-card__title">צוות הניהול</h2><p className="ui-card__sub">מי יכול לראות פרטי משתתפים ולאשר דיווחים.</p></div>
        <ul className="ui-list">
          <li><ShieldCheck className="pp__ico" /><span style={{ flex: 1 }}><b>אתם</b><br /><small className="ui-muted">בעלים · כל ההרשאות, כולל תשלום וביטול</small></span><Badge tone="ink">בעלים</Badge></li>
          <li><UserPlus className="pp__ico" /><span style={{ flex: 1 }}><b>הוספת מדריך או רכז</b><br /><small className="ui-muted">יוכל לאשר דיווחים ולראות משתתפים, בלי גישה לתשלום</small></span><Btn size="sm" variant="ghost" href={`${link.dashboard(c.id, 'settings')}/team`}>הזמנה</Btn></li>
        </ul>
      </section>
    </div>
  )
}

/** Organizer bonus or correction for one participant. Same server path as score corrections: one ledger, audited reason. */
function BonusModal({ row, canBonus, onAssign, onClose, onDone }: { row: ParticipantRow | null; canBonus: boolean; onAssign: (pid: string, gid: string) => Promise<void>; onClose: () => void; onDone: () => void }) {
  const { c } = useDash()
  const toast = useToast()
  const [sign, setSign] = useState<1 | -1>(1)
  const [n, setN] = useState('')
  const [why, setWhy] = useState('')
  const [busy, setBusy] = useState(false)
  const pts = Number(n)
  const ok = canBonus && Number.isSafeInteger(pts) && pts >= 1 && pts <= 5000 && why.trim().length >= 5 && (sign === 1 || pts <= (row?.approvedPoints ?? 0))
  const [gid, setGid] = useState<string | null>(null)
  const groupNow = gid ?? row?.groupId ?? ''
  // R63 removal: the server route serves every kind of campaign, not only schools
  const remover = schoolsFor(c)
  const [sure, setSure] = useState(false)
  const remove = async () => {
    if (!row || !remover) return
    setBusy(true)
    try { await remover.removeStudent(c.id, row.profileId); toast('המשתתף הוסר, והשם נמחק', 'ok'); onDone(); close() }
    catch (e) { toast(errorText(e), 'err') } finally { setBusy(false) }
  }
  const [name, setName] = useState<string | null>(null)
  const cleaned = (name ?? '').trim().replace(/\s+/g, ' ')
  const rename = async () => {
    if (!row || !remover || !cleaned || cleaned === row.name) return
    setBusy(true)
    try { const now = await remover.rename(c.id, row.profileId, cleaned); toast(`השם עודכן: ${now}`, 'ok'); onDone(); close() }
    catch (e) { toast(errorText(e), 'err') } finally { setBusy(false) }
  }
  const close = () => { setName(null); setSure(false); setN(''); setWhy(''); setSign(1); setGid(null); onClose() }
  const send = async () => {
    if (!row || !ok) return
    setBusy(true)
    try {
      const r = await api.profiles.adjust(c.id, row.profileId, sign * pts, why.trim())
      toast(r.replayed ? 'הפעולה כבר נקלטה קודם. לא נוספו נקודות פעמיים' : sign === 1 ? `${row.name} קיבל/ה ${num(pts)} נקודות בונוס` : `הורדו ${num(pts)} נקודות מ${row.name}`, 'ok')
      onDone(); close()
    } catch (e) { toast(errorText(e), e instanceof RejectedError ? 'info' : 'err') } finally { setBusy(false) }
  }
  return (
    <Modal open={!!row} onClose={close} title={row ? row.name : ''} sub={canBonus ? 'סיבת הבונוס נשמרת ביומן הקמפיין. לשליחה חוזרת אחרי תקלה אין חשש, היא לא תיספר פעמיים.' : undefined} width={440}
      foot={<><Btn variant="ghost" onClick={close}>סגירה</Btn>{canBonus && <Btn variant="dark" busy={busy} disabled={!ok} onClick={send}>{sign === 1 ? 'הוספת בונוס' : 'הורדת נקודות'}</Btn>}</>}>
      <div className="ui-stack">
        {remover && row && (
          <form className="ui-field" onSubmit={(e) => { e.preventDefault(); void rename() }}>
            <label className="ui-field__label" htmlFor="pp-name">שם</label>
            <div className="pp__name">
              <input id="pp-name" className="ui-input" maxLength={50} value={name ?? row.name} onChange={(e) => setName(e.target.value)} />
              {name !== null && cleaned !== row.name && <Btn type="submit" size="sm" variant="dark" busy={busy} disabled={!cleaned}>שמירת השם</Btn>}
            </div>
          </form>
        )}
        {c.groups.length > 0 && row && (
          <label className="ui-field"><span className="ui-field__label">קבוצה</span>
            <select className="ui-input ui-select" value={groupNow} onChange={async (e) => { const v = e.target.value; setGid(v); await onAssign(row.profileId, v) }}>
              <option value="" disabled>בחירה…</option>{c.groups.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
            </select>
            {row.approvedPoints > 0 && <span className="ui-field__hint">במעבר קבוצה, הנקודות שכבר נצברו נשארות בקבוצה הקודמת. מעכשיו הן נספרות לקבוצה החדשה.</span>}
          </label>
        )}
        {canBonus && <>
        <Seg<'add' | 'sub'> label="סוג" value={sign === 1 ? 'add' : 'sub'} onChange={(v) => setSign(v === 'add' ? 1 : -1)} items={[{ id: 'add', label: 'בונוס' }, { id: 'sub', label: 'תיקון (הורדה)' }]} />
        <label className="ui-field"><span className="ui-field__label">כמה נקודות</span><input className="ui-input num" inputMode="numeric" value={n} onChange={(e) => setN(e.target.value.replace(/\D/g, '').slice(0, 4))} placeholder="50" /></label>
        <label className="ui-field"><span className="ui-field__label">על מה</span><input className="ui-input" maxLength={300} value={why} onChange={(e) => setWhy(e.target.value)} placeholder="למשל: הגיע/ה ראשון/ה לפעולה" /></label>
        {sign === -1 && row && pts > row.approvedPoints && <p className="ui-field__hint">אי אפשר להוריד יותר מהנקודות שיש ({num(row.approvedPoints)}).</p>}
        {why.length > 0 && why.trim().length < 5 && <p className="ui-field__hint">כתבו סיבה של 5 תווים לפחות.</p>}
        </>}
        {row && <ReturnLink key={row.profileId} c={c} who={{ id: row.profileId, name: row.name }} />}
        {remover && row && <div className="pp__rm">
          {!sure ? <Btn size="sm" variant="ghost" onClick={() => setSure(true)}><Trash2 /> הסרת המשתתף ומחיקת פרטיו</Btn> : (
            <div role="group" aria-label="אישור הסרה">
              <b>להסיר את {row.name}?</b>
              <p>השם, קוד השחזור והתשובות נמחקים, ואי אפשר לשחזר. הנקודות נשארות בלי שם, כדי שהסכומים יישארו נכונים. אם זכה או זכתה בהגרלה, השם נשאר ברישום ההגרלה.</p>
              <span><Btn size="sm" variant="danger" busy={busy} onClick={() => void remove()}>הסרה לצמיתות</Btn><Btn size="sm" variant="ghost" onClick={() => setSure(false)}>ביטול</Btn></span>
            </div>
          )}
        </div>}
      </div>
    </Modal>
  )
}

/** Every group's own link and code in one go: a sheet to print, or a table to send on. */
function GroupCards({ c, onClose }: { c: Campaign; onClose: () => void }) {
  const url = (g: Group) => link.shareUrl(c.slug, g.id)
  return (
    <Modal open onClose={onClose} width={920} title={`הקישורים של ${c.groups.length} הקבוצות`} sub="לכל קבוצה קישור וקוד משלה. מי שנכנס מהם מצטרף ישר לקבוצה שלו."
      foot={<><Btn onClick={() => window.print()}><Printer /> הדפסה</Btn><Btn variant="ghost" onClick={() => downloadCsv(`${c.name} - קישורים`, toCsv(['קבוצה', 'קישור'], c.groups.map((g) => [g.name, url(g)])))}><Download /> טבלה לאקסל</Btn><Btn variant="ghost" onClick={onClose}>סגירה</Btn></>}>
      <div className="sch-print" role="list" aria-label="קישורים לפי קבוצה">
        {c.groups.map((g) => (
          <article key={g.id} className="sch-card" role="listitem">
            <div className="sch-card__qr"><Qr value={url(g)} label={`קוד QR ל${g.name}`} download={false} /></div>
            <div className="sch-card__txt"><b>{g.name}</b><span>{c.name}</span><small>סורקים במצלמה של הטלפון ומצטרפים.</small></div>
          </article>
        ))}
      </div>
    </Modal>
  )
}

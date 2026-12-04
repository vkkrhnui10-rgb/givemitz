import { useMemo, useState } from 'react'
import { Crown, Download, FileUp, ListPlus, Plus, Search, Share2, ShieldCheck, Trash2, UserPlus, Users } from 'lucide-react'
import { api } from '../../../api'
import type { Color, Group } from '../../../domain/app'
import { COLORS } from '../../../domain/app'
import { Badge, Banner, Btn, DemoBadge, Empty, Modal, Seg, Skel, SubTabs, ago, num, useToast } from '../../../components/ui/kit'
import { MAX_GROUPS, previewGroups } from '../../../domain/groupsImport'
import { downloadCsv, toCsv } from '../../../lib/csv'
import { isExample, useDash } from '../ctx'

export function PeopleTab() {
  const [sub, setSub] = useState<'people' | 'groups' | 'access'>('people')
  return (
    <div className="ui-stack">
      <SubTabs label="משתתפים וקבוצות" value={sub} onChange={setSub} items={[{ id: 'people', label: 'משתתפים' }, { id: 'groups', label: 'קבוצות' }, { id: 'access', label: 'פרטיות והרשאות' }]} />
      {sub === 'people' && <People />}
      {sub === 'groups' && <Groups />}
      {sub === 'access' && <Access />}
    </div>
  )
}

function People() {
  const { c, people, snap, share, reports } = useDash()
  const toast = useToast()
  const [q, setQ] = useState('')
  const [g, setG] = useState('all')
  const rows = useMemo(() => (people.data ?? []).filter((p) => (!q || p.name.includes(q)) && (g === 'all' || (g === 'none' ? !p.groupId : p.groupId === g))).sort((a, b) => b.approvedPoints - a.approvedPoints), [people.data, q, g])
  const assign = async (pid: string, gid: string) => { await api.profiles.assign(c.id, pid, gid); toast('השיוך עודכן'); people.reload(); snap.reload(); reports.reload() }
  const total = people.data?.length ?? 0
  const gname = (id?: string) => c.groups.find((x) => x.id === id)?.name ?? ''
  const exportCsv = () => {
    const head = ['מקום', 'שם', ...(c.groups.length ? ['קבוצה'] : []), 'נקודות מאושרות', 'דיווחים', 'פעילות אחרונה']
    const body = rows.map((p, i) => [i + 1, p.name, ...(c.groups.length ? [gname(p.groupId)] : []), p.approvedPoints, p.reports, p.lastAt ? new Date(p.lastAt).toLocaleString('he-IL') : ''])
    downloadCsv(`${c.name} - משתתפים`, toCsv(head, body))
    toast(total >= 100 && api.mode === 'live' ? `ירד קובץ עם ${rows.length} משתתפים. כרגע נטענים עד 100 משתתפים לרשימה.` : `ירד קובץ עם ${rows.length} משתתפים`, 'ok')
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
      {people.loading && !people.data ? <div className="ui-stack"><Skel h={44} /><Skel h={44} /></div> : total === 0 ? (
        <Empty icon={<Users />} title="עוד אין משתתפים" action={<Btn variant="dark" onClick={share}><Share2 /> שיתוף הקישור</Btn>}>
          {isExample(c) ? 'בקמפיין לדוגמה הדירוג בדף הציבורי הוא להמחשה. משתתפים שתיצרו בעצמכם בדף יופיעו כאן.' : 'מי שנכנס לקישור ויוצר פרופיל יופיע כאן, עם הנקודות והדיווחים שלו.'}
        </Empty>
      ) : rows.length === 0 ? <Empty icon={<Search />} title="לא נמצאו משתתפים">נסו חיפוש אחר.</Empty> : (
        <div className="ui-scroll-x">
          <table className="ui-table">
            <thead><tr><th>#</th><th>שם</th>{c.groups.length > 0 && <th>קבוצה</th>}<th>נקודות</th><th>דיווחים</th><th>פעילות אחרונה</th></tr></thead>
            <tbody>
              {rows.map((p, i) => (
                <tr key={p.profileId}>
                  <td className="num pp__rank">{i < 3 && !q && g === 'all' ? <Crown className={`pp__crown pp__crown--${i}`} aria-label={`מקום ${i + 1}`} /> : i + 1}</td>
                  <td><b>{p.name}</b></td>
                  {c.groups.length > 0 && <td><select className="ui-input ui-select pp__assign" value={p.groupId ?? ''} onChange={(e) => assign(p.profileId, e.target.value)} aria-label={`הקבוצה של ${p.name}`}><option value="" disabled>בחירה…</option>{c.groups.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></td>}
                  <td className="num"><b>{num(p.approvedPoints)}</b></td>
                  <td className="num">{p.reports}</td>
                  <td className="ui-muted">{p.lastAt ? ago(p.lastAt) : '–'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  )
}

function Groups() {
  const { c, save, snap, people } = useDash()
  const [list, setList] = useState<Group[]>(c.groups)
  const dirty = JSON.stringify(list) !== JSON.stringify(c.groups)
  const pts = (id: string) => snap.data?.groups.find((x) => x.id === id)?.points ?? 0
  const members = (id: string) => (people.data ?? []).filter((p) => p.groupId === id).length
  const add = () => setList((l) => [...l, { id: `g${Date.now().toString(36)}`, name: '', color: COLORS[l.length % COLORS.length] }])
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
      {list.length === 0 ? <Empty icon={<Users />} title="אין קבוצות" action={<Btn variant="dark" onClick={add}><Plus /> הוספת קבוצה</Btn>}>קמפיין יכול לעבוד גם בלי קבוצות. כולם מתקדמים יחד ליעד אחד.</Empty> : (
        <ul className="gr">
          {list.map((g, i) => (
            <li key={g.id}>
              <span className="gr__sw" role="radiogroup" aria-label={`צבע לקבוצה ${g.name || i + 1}`}>
                {COLORS.map((col: Color) => <button key={col} type="button" role="radio" aria-checked={g.color === col} aria-label={col} style={{ ['--c' as string]: `var(--${col})` }} onClick={() => setList((l) => l.map((x) => (x.id === g.id ? { ...x, color: col } : x)))} />)}
              </span>
              <input className="ui-input" value={g.name} maxLength={20} placeholder={`שם קבוצה ${i + 1}`} aria-label={`שם קבוצה ${i + 1}`} onChange={(e) => setList((l) => l.map((x) => (x.id === g.id ? { ...x, name: e.target.value } : x)))} />
              <span className="gr__n"><b className="num">{num(pts(g.id))}</b><small>נק׳ · <span className="num">{members(g.id)}</span> חברים</small></span>
              <button className="ui-icon-btn" aria-label={`מחיקת ${g.name || 'הקבוצה'}`} disabled={members(g.id) > 0} title={members(g.id) > 0 ? 'יש בקבוצה משתתפים. העבירו אותם קודם.' : 'מחיקה'} onClick={() => setList((l) => l.filter((x) => x.id !== g.id))}><Trash2 /></button>
            </li>
          ))}
        </ul>
      )}
      <div className="gr__foot">
        {list.length > 0 && list.length < 12 && <Btn variant="ghost" onClick={add}><Plus /> קבוצה נוספת</Btn>}
        {list.length < MAX_GROUPS && <Btn variant="ghost" onClick={() => setImp('')}><ListPlus /> ייבוא רשימה</Btn>}
        <span style={{ flex: 1 }} />
        {dirty && <Btn variant="ghost" onClick={() => setList(c.groups)}>ביטול</Btn>}
        <Btn variant="dark" disabled={!dirty || list.some((g) => !g.name.trim())} onClick={() => save({ groups: list.map((g) => ({ ...g, name: g.name.trim() })) }, 'הקבוצות נשמרו')}>שמירה</Btn>
      </div>
      <Modal open={imp != null} onClose={() => setImp(null)} title="ייבוא רשימת קבוצות" sub="מדביקים עמודה מאקסל או מגוגל שיטס, או בוחרים קובץ CSV. רק שמות קבוצות, בלי אנשים." width={520}
        foot={<><Btn variant="ghost" onClick={() => setImp(null)}>ביטול</Btn><Btn variant="dark" disabled={!prev?.add.length} onClick={addImported}>{prev?.add.length ? `הוספת ${prev.add.length} קבוצות` : 'הוספה'}</Btn></>}>
        <div className="ui-stack">
          <label className="ui-field"><span className="ui-field__label">שם בכל שורה</span>
            <textarea className="ui-input gi__ta" rows={6} value={imp ?? ''} onChange={(e) => setImp(e.target.value)} placeholder={'אריות\nנמרים\nצבאים'} />
          </label>
          <label className="gi__file"><FileUp size={18} /> או בחירת קובץ CSV / TXT<input type="file" accept=".csv,.txt,text/csv,text/plain" onChange={(e) => readFile(e.target.files?.[0])} /></label>
          {prev && (prev.add.length + prev.dup.length + prev.long.length + prev.over.length > 0) && (
            <div className="gi__pv" aria-live="polite">
              {prev.add.length > 0 && <p><b>יתווספו:</b> {prev.add.join(' · ')}</p>}
              {prev.dup.length > 0 && <p className="gi__skip"><b>כבר קיימות, ידולגו:</b> {prev.dup.join(' · ')}</p>}
              {prev.long.length > 0 && <p className="gi__skip"><b>ארוכות מ-20 תווים, ידולגו:</b> {prev.long.join(' · ')}</p>}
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
        <Seg label="תצוגת שמות" value={v} onChange={(x) => save({ privacy: x }, 'הגדרת הפרטיות נשמרה')} items={[{ id: 'full', label: 'שם מלא' }, { id: 'initials', label: 'שם ואות ראשונה' }, { id: 'hidden', label: 'בלי שמות' }]} />
        <div className="pp__ex"><span>לדוגמה:</span><b>{v === 'full' ? 'יוסף מזרחי' : v === 'initials' ? 'יוסף מ.' : 'משתתף/ת'}</b></div>
        <p className="ui-field__hint">השרת מסנן את השמות לפני שהם נשלחים לדף, כך שהם לא נחשפים גם בקוד. מומלץ לקמפיינים של ילדים: שם ואות ראשונה.</p>
      </section>
      <section className="ui-card ui-stack">
        <div><h2 className="ui-card__title">צוות הניהול</h2><p className="ui-card__sub">מי יכול לראות פרטי משתתפים ולאשר דיווחים.</p></div>
        <ul className="ui-list">
          <li><ShieldCheck className="pp__ico" /><span style={{ flex: 1 }}><b>אתם</b><br /><small className="ui-muted">בעלים · כל ההרשאות, כולל תשלום וביטול</small></span><Badge tone="ink">בעלים</Badge></li>
          <li className="pp__soon"><UserPlus className="pp__ico" /><span style={{ flex: 1 }}><b>הוספת מדריך או רכז</b><br /><small className="ui-muted">יוכל לאשר דיווחים ולראות משתתפים, בלי גישה לתשלום</small></span><Badge>בקרוב</Badge></li>
        </ul>
      </section>
    </div>
  )
}

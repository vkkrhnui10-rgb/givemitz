/**
 * Roster import (ws-schools): Excel (.xlsx) or CSV, read in this browser. Steps: choose file → check columns (sensitive
 * columns are dropped here) → preview with problems (missing name/class, ID-like numbers, duplicates, too many) → the
 * server's own count (new / already there / room in the plan) → import. A second import of the same people updates them.
 */
import { count } from '../../lib/count'
import { useId, useState } from 'react'
import { FileSpreadsheet, ShieldCheck, Upload } from 'lucide-react'
import type { ImportPreview, ImportResult, SchoolsApi } from '../../api/schools'
import { Banner, Btn, num } from '../../components/ui/kit'
import { buildPreview, guessMapping, MAX_ROWS, PROBLEM_TEXT, readRosterFile, RosterFileError, toWireRows, type Mapping, type Role, type Table } from './rosterFile'
import { schoolErrorText } from './text'

const ROLE_LABEL: Record<Role, string> = { name: 'שם מלא', first: 'שם פרטי', last: 'שם משפחה', class: 'כיתה', grade: 'שכבה', number: 'מספר תלמיד (מוצפן)', sensitive: 'רגיש: לא נשלח', ignore: 'לא בשימוש' }
const FILE_ERR: Record<RosterFileError['code'], string> = {
  TOO_BIG: 'הקובץ גדול מדי (עד 5MB).', NOT_XLSX: 'הקובץ לא נראה כמו קובץ אקסל תקין.', EMPTY: 'הקובץ ריק.',
  UNSUPPORTED: 'קובץ .xls ישן לא נתמך. שמרו אותו מחדש כ-xlsx או כ-CSV.', CORRUPT: 'הקובץ פגום. נסו לשמור אותו מחדש.',
}

export function ImportWizard({ campaignId, classes = [], sch, onDone }: { campaignId: string; classes?: string[]; sch: SchoolsApi; onDone: (r: ImportResult) => void }) {
  const fid = useId()
  const [table, setTable] = useState<Table | null>(null)
  const [fileName, setFileName] = useState('')
  const [map, setMap] = useState<Mapping | null>(null)
  const [server, setServer] = useState<ImportPreview | null>(null)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const [result, setResult] = useState<ImportResult | null>(null)
  const preview = table && map ? buildPreview(table, map, classes) : null
  const missing = map && !(map.roles.includes('class') || map.roles.includes('grade')) ? 'כיתה' : map && !(map.roles.includes('name') || map.roles.includes('first')) ? 'שם' : null

  const pick = async (f: File | undefined) => {
    setErr(null); setServer(null); setResult(null)
    if (!f) return
    try { const t = await readRosterFile(f); setTable(t); setMap(guessMapping(t)); setFileName(f.name) }
    catch (e) { setTable(null); setMap(null); setErr(e instanceof RosterFileError ? FILE_ERR[e.code] : 'לא הצלחנו לקרוא את הקובץ.') }
  }
  const check = async () => {
    if (!preview?.ok.length) return
    setBusy(true); setErr(null)
    try { setServer(await sch.previewImport(campaignId, await toWireRows(campaignId, preview.ok))) } catch (e) { setErr(schoolErrorText(e)) } finally { setBusy(false) }
  }
  const run = async () => {
    if (!preview?.ok.length) return
    setBusy(true); setErr(null)
    try { const r = await sch.importRoster(campaignId, await toWireRows(campaignId, preview.ok)); setResult(r); onDone(r) } catch (e) { setErr(schoolErrorText(e)) } finally { setBusy(false) }
  }
  const over = server && server.room !== null && server.new > server.room

  if (result) return (
    <div className="ui-stack" role="status">
      <Banner tone="ok"><b>הייבוא הושלם.</b> {num(result.new)} תלמידים חדשים, {num(result.updated)} עודכנו, {num(result.unchanged)} בלי שינוי{result.classesNew ? `, ${num(result.classesNew)} כיתות חדשות` : ''}.{result.replayed ? ' (הייבוא הזה כבר נקלט קודם.)' : ''}</Banner>
      {!result.runActive && <Banner tone="info">הקמפיין עוד לא התחיל. התלמידים יצורפו אליו אוטומטית כשהוא יתחיל.</Banner>}
      <p className="sch__hint">השלב הבא: כרטיסי כניסה עם קוד QR לכל תלמיד, או קוד כיתה אחד.</p>
    </div>
  )
  return (
    <div className="ui-stack">
      <p className="sch__lead"><ShieldCheck aria-hidden="true" /> הקובץ נקרא רק בדפדפן הזה. נשלחים רק שם וכיתה. עמודות כמו ת"ז, טלפון, אימייל וכתובת מסוננות כאן ולא נשלחות.</p>
      <label htmlFor={fid} className="sch__drop">
        <FileSpreadsheet aria-hidden="true" />
        <b>{fileName || 'בחירת קובץ אקסל או CSV'}</b>
        <small>עמודות מומלצות: כיתה, שם (או שם פרטי ושם משפחה). מספר תלמיד אם יש. עד {num(MAX_ROWS)} תלמידים בקובץ אחד.</small>
        <input id={fid} type="file" accept=".xlsx,.csv,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" onChange={(e) => pick(e.target.files?.[0])} />
      </label>
      {!table && <p className="sch__hint">אין לכם קובץ מוכן? <a href="./files/students-example.xlsx" download="רשימת תלמידים לדוגמה.xlsx">הורידו קובץ אקסל לדוגמה</a>, מלאו אותו והעלו לכאן.</p>}
      {err && <Banner tone="danger">{err}</Banner>}
      {table && map && preview && (
        <>
          <fieldset className="sch__map"><legend>מה יש בכל עמודה</legend>
            {map.roles.map((role, i) => (
              <label key={i} className="ui-field"><span className="ui-field__label">{map.header ? String(table[0][i] ?? '') || `עמודה ${i + 1}` : `עמודה ${i + 1}`}</span>
                <select className="ui-input ui-select" value={role} onChange={(e) => { setServer(null); setMap({ ...map, roles: map.roles.map((x, k) => (k === i ? (e.target.value as Role) : x)) }) }}>
                  {(Object.keys(ROLE_LABEL) as Role[]).map((k) => <option key={k} value={k}>{ROLE_LABEL[k]}</option>)}
                </select>
              </label>
            ))}
            <label className="sch__check"><input type="checkbox" checked={map.header} onChange={(e) => { setServer(null); setMap({ ...map, header: e.target.checked }) }} /> השורה הראשונה היא כותרות</label>
          </fieldset>
          {missing && <Banner tone="warn">חסרה עמודת {missing}. בחרו אותה למעלה.</Banner>}
          {preview.dropped.length > 0 && <Banner tone="info">לא נשלחות (מידע רגיש): {preview.dropped.join(', ')}.</Banner>}
          {preview.ignored.length > 0 && <p className="sch__hint">לא בשימוש: {preview.ignored.join(', ')}.</p>}
          {preview.tooMany && <Banner tone="danger">יותר מ-{num(MAX_ROWS)} שורות. פצלו את הקובץ.</Banner>}
          {!missing && (
            <>
              <p><b>{count(preview.ok.length, 'תלמיד אחד', 'תלמידים')}</b> ב-<b className="num">{num(preview.classes.length)}</b> כיתות: {preview.classes.slice(0, 12).map((c) => `${c.name} (${c.count})`).join(' · ')}{preview.classes.length > 12 ? ' …' : ''}</p>
              {preview.bad.length > 0 && (
                <details className="sch__bad" open={preview.bad.length <= 8}>
                  <summary><b className="num">{num(preview.bad.length)}</b> שורות לא ייובאו</summary>
                  <ul>{preview.bad.slice(0, 50).map((b) => <li key={b.line}>שורה <span className="num">{b.line}</span>: {PROBLEM_TEXT[b.problem!]}{b.name && !['NAME_DIGITS', 'NAME_EMAIL'].includes(b.problem!) ? ` (${b.name})` : ''}</li>)}</ul>
                </details>
              )}
              <div className="sch__tablewrap" tabIndex={0} role="region" aria-label="תצוגה מקדימה של התלמידים">
                <table className="sch__table"><thead><tr><th scope="col">כיתה</th><th scope="col">שם</th>{preview.hasNumber && <th scope="col">מספר תלמיד</th>}</tr></thead>
                  <tbody>{preview.ok.slice(0, 30).map((r) => <tr key={r.line}><td>{r.className}</td><td>{r.name}</td>{preview.hasNumber && <td>{r.number ? 'יוצפן' : '—'}</td>}</tr>)}</tbody></table>
              </div>
              {preview.ok.length > 30 && <p className="sch__hint">ועוד {num(preview.ok.length - 30)}…</p>}
              {server && (
                <Banner tone={over ? 'danger' : 'info'}>
                  {num(server.new)} חדשים, {num(server.existing)} כבר קיימים (יעודכנו){server.classesNew ? `, ${num(server.classesNew)} כיתות חדשות` : ''}.
                  {server.room !== null && <> מקומות פנויים בחבילה: <span className="num">{num(Math.max(0, server.room))}</span>.</>}
                  {over && ' אין מספיק מקומות: שדרגו את החבילה או ייבאו פחות.'}
                </Banner>
              )}
              <div className="ui-row">
                {!server ? <Btn onClick={check} busy={busy} disabled={!preview.ok.length || preview.tooMany}><Upload /> בדיקה מול הקמפיין</Btn>
                  : <Btn onClick={run} busy={busy} disabled={!!over || !preview.ok.length || preview.tooMany}><Upload /> ייבוא {count(preview.ok.length, 'תלמיד אחד', 'תלמידים')}</Btn>}
              </div>
            </>
          )}
        </>
      )}
    </div>
  )
}

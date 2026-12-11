/**
 * Preview + per-section editing of a generated draft. Each section reads as the manager will see it, and opens an
 * editor of its own. Structure edits (tasks, groups, levels, days…) rebuild the derived texts; texts the manager
 * edited by hand (rules, messages, certificate) are kept ("locked") until they ask to rebuild them.
 */
import { useId, useState, type ReactNode } from 'react'
import { Check, Copy, Pencil, Plus, RotateCcw, Trash2 } from 'lucide-react'
import type { Color, TaskKind } from '../../domain/app'
import { COLORS, TASK_LABEL, TEMPLATE_LABEL, TEMPLATES } from '../../domain/app'
import type { Blueprint, BlueprintTask } from '../../features/generator/types'
import { daysLabel, LINK } from '../../features/generator/messages'
import { makeBoxes, makeLevels } from '../../features/generator/build'
import { levelSetFor } from '../../features/generator/catalog'
import { AUD_LABEL, OCC_LABEL } from '../../features/generator/analyze'
import type { Issue } from '../../features/generator/validate'
import { Btn, copyText, useToast } from '../../components/ui/kit'

export type Locked = Partial<Record<'rules' | 'messages' | 'certificate', true>>
type Props = { bp: Blueprint; issues: Issue[]; locked: Locked; onChange: (next: Blueprint, o?: { regen?: boolean; lock?: keyof Locked; unlock?: keyof Locked }) => void }

const COMP_LABEL: Record<Blueprint['competition'], string> = { none: 'בלי תחרות: יעד משותף', group: 'תחרות בין קבוצות', personal: 'תחרות אישית', both: 'תחרות קבוצתית ואישית' }
const REPEAT_LABEL = { once: 'פעם אחת', daily: 'פעם ביום', unlimited: 'ללא הגבלה' } as const
const KINDS = Object.keys(TASK_LABEL) as TaskKind[]
const fmtDay = (d?: string) => (d ? d.split('-').reverse().join('.') : '')

function Section({ id, title, summary, issues, children, editor, onReset }: { id: string; title: string; summary?: ReactNode; issues: Issue[]; children: ReactNode; editor?: (close: () => void) => ReactNode; onReset?: () => void }) {
  const [open, setOpen] = useState(false)
  const hid = useId()
  const mine = issues.filter((i) => i.path === id || i.path.startsWith(id + '.'))
  return (
    <section className="gn-sec" aria-labelledby={hid} data-section={id}>
      <header className="gn-sec__h">
        <h3 id={hid}>{title}</h3>
        {summary && <span className="gn-sec__sum">{summary}</span>}
        <span className="gn-sec__acts">
          {onReset && <button type="button" className="ui-link gn-link" onClick={onReset}><RotateCcw size={15} aria-hidden="true" /> לבנות מחדש</button>}
          {editor && <button type="button" className="ui-link gn-link" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? <><Check size={15} aria-hidden="true" /> סיום</> : <><Pencil size={15} aria-hidden="true" /> עריכה</>}</button>}
        </span>
      </header>
      {mine.length > 0 && <ul className="gn-issues" role="alert">{mine.map((i, k) => <li key={k}>{i.message}</li>)}</ul>}
      {open && editor ? <div className="gn-sec__edit">{editor(() => setOpen(false))}</div> : children}
    </section>
  )
}

function Copyable({ text, label }: { text: string; label: string }) {
  const toast = useToast()
  return <button type="button" className="ui-btn ui-btn--sm ui-btn--ghost gn-copy" onClick={async () => toast((await copyText(text)) ? 'הועתק' : 'לא הצלחנו להעתיק', 'ok')} aria-label={`העתקת ${label}`}><Copy size={15} aria-hidden="true" /> העתקה</button>
}

export function BlueprintEditor({ bp, issues, locked, onChange }: Props) {
  const set = (patch: Partial<Blueprint>, o: { regen?: boolean } = { regen: true }) => onChange({ ...bp, ...patch }, o)
  const setTask = (k: number, patch: Partial<BlueprintTask>) => set({ tasks: bp.tasks.map((t, i) => (i === k ? { ...t, ...patch } : t)) })
  const grp = bp.competition === 'group' || bp.competition === 'both'
  return (
    <div className="gn-ed">
      <Section id="name" title="פרטים" issues={issues} summary={`${daysLabel(bp.days)} · ${OCC_LABEL[bp.occasion]} · ${AUD_LABEL[bp.audience]}`}
        editor={() => (
          <div className="gn-form">
            <label>שם הקמפיין<input value={bp.name} maxLength={40} onChange={(e) => set({ name: e.target.value })} /></label>
            <label>תיאור<textarea rows={3} maxLength={600} value={bp.description} onChange={(e) => set({ description: e.target.value })} /></label>
            <div className="gn-row">
              <label>משך (ימים)<input type="number" min={1} max={30} value={bp.days} onChange={(e) => { const days = Math.max(1, Math.min(30, Number(e.target.value) || 1)); set({ days, levels: bp.levels.length ? makeLevels(bp.levels.length, bp.tasks, days, levelSetFor(bp.occasion, bp.audience, [])) : [], doubleHours: bp.doubleHours.filter((h) => h.day < days) }) }} /></label>
              <label>תאריך התחלה<input type="date" value={bp.startDate ?? ''} onChange={(e) => set({ startDate: e.target.value || undefined })} /></label>
            </div>
          </div>
        )}>
        <p className="gn-name">{bp.name}</p>
        <p className="gn-desc">{bp.description}</p>
        <p className="gn-meta">{bp.startDate ? `מתחילים ב-${fmtDay(bp.startDate)}` : 'מתחילים כשמפעילים'} · {daysLabel(bp.days)}</p>
      </Section>

      <Section id="groups" title="תחרות וקבוצות" issues={issues} summary={COMP_LABEL[bp.competition]}
        editor={() => (
          <div className="gn-form">
            <fieldset className="ui-chips" aria-label="סוג התחרות">
              {(['group', 'both', 'personal', 'none'] as const).map((c) => <button key={c} type="button" className="ui-chip" aria-pressed={bp.competition === c} onClick={() => set({ competition: c, groups: (c === 'group' || c === 'both') && bp.groups.length < 2 ? [{ name: `${bp.groupWord} א׳`, color: 'spark' }, { name: `${bp.groupWord} ב׳`, color: 'sky' }] : bp.groups })}>{COMP_LABEL[c]}</button>)}
            </fieldset>
            {(bp.competition === 'group' || bp.competition === 'both') && (
              <ul className="gn-list">
                {bp.groups.map((g, k) => (
                  <li key={k} className="gn-row">
                    <input aria-label={`שם קבוצה ${k + 1}`} value={g.name} maxLength={80} onChange={(e) => set({ groups: bp.groups.map((x, i) => (i === k ? { ...x, name: e.target.value } : x)) })} />
                    <select aria-label={`צבע קבוצה ${k + 1}`} value={g.color} onChange={(e) => set({ groups: bp.groups.map((x, i) => (i === k ? { ...x, color: e.target.value as Color } : x)) })}>{COLORS.map((c) => <option key={c} value={c}>{c}</option>)}</select>
                    <button type="button" className="ui-icon-btn gn-icon" aria-label={`מחיקת ${g.name}`} disabled={bp.groups.length <= 2} onClick={() => set({ groups: bp.groups.filter((_, i) => i !== k) })}><Trash2 size={16} /></button>
                  </li>
                ))}
                {bp.groups.length < 40 && <li><button type="button" className="ui-link gn-link" onClick={() => set({ groups: [...bp.groups, { name: `${bp.groupWord} ${bp.groups.length + 1}`, color: COLORS[bp.groups.length % 4] }] })}><Plus size={15} aria-hidden="true" /> קבוצה</button></li>}
              </ul>
            )}
          </div>
        )}>
        {grp ? <ul className="gn-tags">{bp.groups.map((g, k) => <li key={k} className={`gn-tag gn-tag--${g.color}`}>{g.name}</li>)}</ul> : <p className="gn-meta">{bp.competition === 'personal' ? 'כל משתתף מתקדם לעצמו, עם טבלת מובילים לפי הגדרות הפרטיות.' : 'כולם יחד ליעד משותף.'}</p>}
      </Section>

      <Section id="tasks" title={`משימות וניקוד (${bp.tasks.length})`} issues={issues} summary={bp.reporting.note}
        editor={() => (
          <ul className="gn-list">
            {bp.tasks.map((t, k) => (
              <li key={t.key} className="gn-task-ed">
                <input aria-label={`שם משימה ${k + 1}`} value={t.title} maxLength={120} onChange={(e) => setTask(k, { title: e.target.value })} />
                <div className="gn-row">
                  <label>נקודות<input type="number" min={0} max={1000} value={t.points} onChange={(e) => setTask(k, { points: Math.max(0, Math.min(1000, Math.round(Number(e.target.value) || 0))) })} /></label>
                  <label>סוג<select value={t.kind} onChange={(e) => setTask(k, { kind: e.target.value as TaskKind })}>{KINDS.map((x) => <option key={x} value={x}>{TASK_LABEL[x]}</option>)}</select></label>
                  <label>תדירות<select value={t.repeat} onChange={(e) => setTask(k, { repeat: e.target.value as BlueprintTask['repeat'], ...(e.target.value === 'daily' ? { dailyLimit: t.dailyLimit ?? 1 } : {}) })}>{(['once', 'daily', 'unlimited'] as const).map((x) => <option key={x} value={x}>{REPEAT_LABEL[x]}</option>)}</select></label>
                  {t.repeat === 'daily' && <label>עד ביום<input type="number" min={1} max={50} value={t.dailyLimit ?? 1} onChange={(e) => setTask(k, { dailyLimit: Math.max(1, Math.min(50, Math.round(Number(e.target.value) || 1))) })} /></label>}
                  <label>אישור<select value={t.approval} disabled={!!t.quiz} onChange={(e) => setTask(k, { approval: e.target.value as 'auto' | 'manual' })}><option value="auto">נספר מיד</option><option value="manual">אחרי אישור</option></select></label>
                  <button type="button" className="ui-icon-btn gn-icon" aria-label={`מחיקת המשימה ${t.title}`} disabled={bp.tasks.length <= 1} onClick={() => set({ tasks: bp.tasks.filter((_, i) => i !== k).map((x, i) => ({ ...x, key: `t${i + 1}` })) })}><Trash2 size={16} /></button>
                </div>
              </li>
            ))}
            {bp.tasks.length < 12 && <li><button type="button" className="ui-link gn-link" onClick={() => set({ tasks: [...bp.tasks, { key: `t${bp.tasks.length + 1}`, kind: 'good-deed', title: 'משימה חדשה', points: 10, repeat: 'daily', dailyLimit: 1, approval: 'auto' }] })}><Plus size={15} aria-hidden="true" /> משימה</button></li>}
          </ul>
        )}>
        <ul className="gn-tasks">
          {bp.tasks.map((t) => (
            <li key={t.key}>
              <b>{t.title}</b>
              <span className="gn-pts num">{t.points}</span>
              <small>{REPEAT_LABEL[t.repeat]}{t.repeat === 'daily' && (t.dailyLimit ?? 1) > 1 ? ` (עד ${t.dailyLimit})` : ''} · {t.approval === 'auto' ? 'נספר מיד' : 'אחרי אישור'}{t.special ? ' · מיוחדת' : ''}{t.quiz ? ' · חידון' : ''}{t.flash ? ` · בזק ביום ${(t.dayOffset ?? 0) + 1}` : t.dayOffset ? ` · נפתחת ביום ${t.dayOffset + 1}` : ''}</small>
            </li>
          ))}
        </ul>
      </Section>

      <Section id="levels" title="יעדים ודרגות" issues={issues} summary={bp.goal ? `יעד: ${bp.goal.target.toLocaleString('he-IL')} ${bp.goal.label}` : 'בלי יעד משותף'}
        editor={() => (
          <div className="gn-form">
            <div className="gn-row">
              <label>יעד משותף<input type="number" min={0} value={bp.goal?.target ?? 0} onChange={(e) => { const n = Math.round(Number(e.target.value) || 0); set({ goal: n > 0 ? { label: bp.goal?.label ?? 'מעשים טובים', target: n } : null }) }} /></label>
              <label>במה נמדד<input value={bp.goal?.label ?? ''} maxLength={60} disabled={!bp.goal} onChange={(e) => bp.goal && set({ goal: { ...bp.goal, label: e.target.value } })} /></label>
            </div>
            <label className="gn-check"><input type="checkbox" checked={bp.personalGoal} onChange={(e) => set({ personalGoal: e.target.checked })} /> כל משתתף יכול לקבוע לעצמו יעד אישי (פרטי)</label>
            <ul className="gn-list">
              {bp.levels.map((l, k) => (
                <li key={k} className="gn-row">
                  <input aria-label={`סמל דרגה ${k + 1}`} className="gn-icon-in" value={l.icon} maxLength={4} onChange={(e) => set({ levels: bp.levels.map((x, i) => (i === k ? { ...x, icon: e.target.value } : x)) })} />
                  <input aria-label={`שם דרגה ${k + 1}`} value={l.name} maxLength={16} onChange={(e) => set({ levels: bp.levels.map((x, i) => (i === k ? { ...x, name: e.target.value } : x)) })} />
                  <input aria-label={`נקודות לדרגה ${k + 1}`} type="number" min={0} disabled={k === 0} value={l.at} onChange={(e) => set({ levels: bp.levels.map((x, i) => (i === k ? { ...x, at: Math.max(0, Math.round(Number(e.target.value) || 0)) } : x)) })} />
                </li>
              ))}
            </ul>
            <div className="gn-row">
              <Btn size="sm" variant="ghost" disabled={bp.levels.length >= 8} onClick={() => { const levels = makeLevels(Math.max(2, bp.levels.length + 1), bp.tasks, bp.days, levelSetFor(bp.occasion, bp.audience, [])); set({ levels, boxes: bp.boxes ? makeBoxes(levels, 'every-2', bp.audience) : null }) }}>עוד דרגה</Btn>
              <Btn size="sm" variant="ghost" disabled={bp.levels.length <= 2} onClick={() => { const levels = makeLevels(bp.levels.length - 1, bp.tasks, bp.days, levelSetFor(bp.occasion, bp.audience, [])); set({ levels, boxes: bp.boxes ? makeBoxes(levels, 'every-2', bp.audience) : null }) }}>פחות דרגות</Btn>
            </div>
          </div>
        )}>
        {bp.levels.length ? <ol className="gn-levels">{bp.levels.map((l, k) => <li key={k}><span aria-hidden="true">{l.icon}</span> {l.name} <small className="num">{l.at}+</small></li>)}</ol> : <p className="gn-meta">בלי דרגות.</p>}
      </Section>

      <Section id="boxes" title="תיבות הפתעה" issues={issues} summary={bp.boxes ? `${bp.boxes.items.length} תיבות · תוכן קבוע, בלי הגרלה` : 'אין'}
        editor={() => (
          <div className="gn-form">
            {!bp.levels.length ? <p className="gn-meta">צריך דרגות כדי לחבר אליהן תיבות.</p> : (
              <fieldset className="ui-chips" aria-label="איפה יש תיבות">
                <button type="button" className="ui-chip" aria-pressed={!bp.boxes} onClick={() => set({ boxes: null })}>בלי תיבות</button>
                <button type="button" className="ui-chip" aria-pressed={!!bp.boxes && bp.boxes.items.length === bp.levels.length - 1} onClick={() => set({ boxes: makeBoxes(bp.levels, 'every', bp.audience) })}>בכל דרגה</button>
                <button type="button" className="ui-chip" aria-pressed={!!bp.boxes && bp.boxes.items.length !== bp.levels.length - 1} onClick={() => set({ boxes: makeBoxes(bp.levels, 'every-2', bp.audience) })}>בכל דרגה שנייה</button>
              </fieldset>
            )}
            {bp.boxes?.items.map((b, k) => <label key={k}>{b.title}<input value={b.content} maxLength={120} onChange={(e) => set({ boxes: { ...bp.boxes!, items: bp.boxes!.items.map((x, i) => (i === k ? { ...x, content: e.target.value } : x)) } }, { regen: false })} /></label>)}
          </div>
        )}>
        {bp.boxes ? <ul className="gn-boxes">{bp.boxes.items.map((b, k) => <li key={k}><b>{b.title}</b> <small>בדרגת {b.levelName}</small><span>{b.content}</span></li>)}</ul> : <p className="gn-meta">אפשר להוסיף בכתיבה חופשית: "תיבת הפתעה בכל דרגה שנייה".</p>}
        <p className="ui-fine">כשמחילים את התוכנית, כל תיבה נוצרת בקמפיין כקופסה אמיתית בדרגה שלה. אם הקמפיין לא תומך בקופסאות, היא נשמרת כתוכנית ותופיע על כך הודעה. אין בהן הגרלה ואי אפשר לקנות אותן.</p>
      </Section>

      <Section id="daily" title="תוכנית יומית" issues={issues} summary={`${bp.daily.length} ימים${bp.doubleHours.length ? ` · ${bp.doubleHours.length} שעות כפל` : ''}`}>
        <ol className="gn-days">{bp.daily.slice(0, 31).map((d) => <li key={d.day}><b>יום {d.day}</b><span>{d.challenge}</span>{d.surprise && <small>🎁 {d.surprise}</small>}{d.flash && <small>⚡ {d.flash}</small>}{d.doubleHour && <small>⏱️ {d.doubleHour}</small>}</li>)}</ol>
      </Section>

      <Section id="prizes" title="פרסים" issues={issues} summary={bp.prizes.length ? `${bp.prizes.length}` : 'אין'}
        editor={() => (
          <ul className="gn-list">
            {bp.prizes.map((p, k) => (
              <li key={k} className="gn-row">
                <input aria-label={`שם פרס ${k + 1}`} value={p.title} maxLength={90} onChange={(e) => set({ prizes: bp.prizes.map((x, i) => (i === k ? { ...x, title: e.target.value } : x)) })} />
                <input aria-label={`תיאור פרס ${k + 1}`} value={p.desc} maxLength={260} onChange={(e) => set({ prizes: bp.prizes.map((x, i) => (i === k ? { ...x, desc: e.target.value } : x)) })} />
                <button type="button" className="ui-icon-btn gn-icon" aria-label={`מחיקת ${p.title}`} onClick={() => set({ prizes: bp.prizes.filter((_, i) => i !== k) })}><Trash2 size={16} /></button>
              </li>
            ))}
            {bp.prizes.length < 8 && <li><button type="button" className="ui-link gn-link" onClick={() => set({ prizes: [...bp.prizes, { title: 'פרס', desc: 'יוענק בטקס הסיום. הפרס נקבע מראש, בלי הגרלה.' }] })}><Plus size={15} aria-hidden="true" /> פרס</button></li>}
          </ul>
        )}>
        {bp.prizes.length ? <ul className="gn-plain">{bp.prizes.map((p, k) => <li key={k}><b>{p.title}</b> {p.desc}</li>)}</ul> : <p className="gn-meta">בלי פרסים.</p>}
      </Section>

      <Section id="rules" title="תקנון" issues={issues} summary={locked.rules ? 'נערך ידנית' : 'נבנה אוטומטית'} onReset={locked.rules ? () => onChange(bp, { regen: true, unlock: 'rules' }) : undefined}
        editor={() => <label className="gn-form">נוסח התקנון<textarea rows={10} maxLength={1800} value={bp.rules} onChange={(e) => onChange({ ...bp, rules: e.target.value }, { lock: 'rules' })} /></label>}>
        <pre className="gn-pre">{bp.rules}</pre>
      </Section>

      <Section id="design" title="עיצוב" issues={issues} summary={TEMPLATE_LABEL[bp.theme]}
        editor={() => (
          <div className="gn-form">
            <label>ערכת עיצוב<select value={bp.theme} onChange={(e) => set({ theme: e.target.value as Blueprint['theme'] }, { regen: false })}>{TEMPLATES.map((t) => <option key={t} value={t}>{TEMPLATE_LABEL[t]}</option>)}</select></label>
            <div className="gn-row">
              <label>רקע<input type="color" value={bp.palette.bg} onChange={(e) => set({ palette: { ...bp.palette, bg: e.target.value } })} /></label>
              <label>הדגשה<input type="color" value={bp.palette.accent} onChange={(e) => set({ palette: { ...bp.palette, accent: e.target.value } })} /></label>
            </div>
          </div>
        )}>
        <div className="gn-swatch"><span style={{ background: bp.palette.bg }} /><span style={{ background: bp.palette.accent }} /> {TEMPLATE_LABEL[bp.theme]}</div>
      </Section>

      <Section id="flyers" title="פליירים" issues={issues} summary={`${bp.flyers.length} תקצירים`}>
        <ul className="gn-flyers">
          {bp.flyers.map((f, k) => (
            <li key={k} className="gn-flyer" style={{ ['--bg' as string]: f.palette.bg, ['--ac' as string]: f.palette.accent }}>
              <small>{f.kind === 'opening' ? 'פתיחה' : f.kind === 'mid' ? 'אמצע הדרך' : 'סיום'} · יום {f.day}</small>
              <b>{f.headline}</b><span>{f.sub}</span><i>{f.badge}</i>
            </li>
          ))}
        </ul>
        <p className="ui-fine">אלה תקצירים לעיצוב (טקסט, צבעים וסוג). מעצבים אותם בסטודיו של הקמפיין אחרי השמירה; המספרים נלקחים מהשרת בזמן העיצוב.</p>
      </Section>

      <Section id="messages" title="הודעות וואטסאפ" issues={issues} summary={`${bp.messages.daily.length + 3} הודעות${locked.messages ? ' · נערך ידנית' : ''}`} onReset={locked.messages ? () => onChange(bp, { regen: true, unlock: 'messages' }) : undefined}
        editor={() => (
          <div className="gn-form">
            <label>פתיחה<textarea rows={5} value={bp.messages.opening} onChange={(e) => onChange({ ...bp, messages: { ...bp.messages, opening: e.target.value } }, { lock: 'messages' })} /></label>
            {bp.messages.daily.map((d, k) => <label key={d.day}>יום {d.day}<textarea rows={4} value={d.text} onChange={(e) => onChange({ ...bp, messages: { ...bp.messages, daily: bp.messages.daily.map((x, i) => (i === k ? { ...x, text: e.target.value } : x)) } }, { lock: 'messages' })} /></label>)}
            <label>סיום<textarea rows={4} value={bp.messages.closing} onChange={(e) => onChange({ ...bp, messages: { ...bp.messages, closing: e.target.value } }, { lock: 'messages' })} /></label>
          </div>
        )}>
        <ul className="gn-msgs">
          <li><div className="gn-bubble">{bp.messages.opening}</div><Copyable text={bp.messages.opening} label="הודעת הפתיחה" /></li>
          {bp.messages.daily.slice(0, 3).map((d) => <li key={d.day}><div className="gn-bubble">{d.text}</div><Copyable text={d.text} label={`הודעת יום ${d.day}`} /></li>)}
        </ul>
        {bp.messages.daily.length > 3 && <p className="ui-fine">ועוד {bp.messages.daily.length - 3} הודעות יומיות. אחרי השמירה: חבילת ההודעות המלאה עם הקישור האמיתי.</p>}
        <p className="ui-fine">"{LINK}" יוחלף בקישור האמיתי אחרי שמירת הקמפיין.</p>
      </Section>

      <Section id="certificate" title="תעודת השתתפות" issues={issues} summary={locked.certificate ? 'נערך ידנית' : undefined} onReset={locked.certificate ? () => onChange(bp, { regen: true, unlock: 'certificate' }) : undefined}
        editor={() => (
          <div className="gn-form">
            <label>כותרת<input value={bp.certificate.title} maxLength={60} onChange={(e) => onChange({ ...bp, certificate: { ...bp.certificate, title: e.target.value } }, { lock: 'certificate' })} /></label>
            <label>נוסח למשתתף ({'{name}'} = שם, {'{group}'} = קבוצה)<textarea rows={4} value={bp.certificate.body} onChange={(e) => onChange({ ...bp, certificate: { ...bp.certificate, body: e.target.value } }, { lock: 'certificate' })} /></label>
            <label>חתימה<input value={bp.certificate.signature} maxLength={60} onChange={(e) => onChange({ ...bp, certificate: { ...bp.certificate, signature: e.target.value } }, { lock: 'certificate' })} /></label>
          </div>
        )}>
        <div className="gn-cert"><b>{bp.certificate.title}</b><pre>{bp.certificate.body.replaceAll('{name}', 'שם המשתתף').replaceAll('{group}', grp ? ` (${bp.groups[0]?.name ?? ''})` : '')}</pre><small>{bp.certificate.signature}</small></div>
      </Section>
    </div>
  )
}

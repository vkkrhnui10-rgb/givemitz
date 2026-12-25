/**
 * Smart campaign generator (#/new). The manager writes what they want in free Hebrew → the template/rules provider
 * analyses it → asks at most a few essential questions (chips) → proposes a full structured campaign → preview and
 * edit each section → free-text follow-up edits → save as a DRAFT through the normal create path. Activation, payment
 * and sending stay explicit manager actions in the dashboard. Library + own templates live on the same page.
 */
import { count } from '../../lib/count'
import { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowLeft, BookMarked, Check, Library, LayoutDashboard, MessageSquareText, RotateCcw, Save, Sparkles, Trash2, Wand2 } from 'lucide-react'
import { api } from '../../api'
import { generatorApi, NO_CAPS, type GeneratorCaps, type TemplateMeta } from '../../api/generator'
import { AppBar } from '../../components/app/common'
import { Badge, Banner, Btn, Empty, Skel, useToast, BackLink } from '../../components/ui/kit'
import { errorText } from '../../lib/errors'
import { link } from '../../lib/router'
import type { Blueprint, GenResult, Question } from '../../features/generator/types'
import { rulesProvider, aiProvider, type CampaignDraftProvider } from '../../features/generator/provider'
import { finish } from '../../features/generator/build'
import { normalize, validate } from '../../features/generator/validate'
import { FOLLOW_UPS } from '../../features/generator/refine'
import { LIBRARY, fromLibrary } from '../../features/generator/library'
import { CityDraftCard } from '../../features/city/generatorCity' // ws-city
import '../../features/city/city.css' // ws-city
import { saveAsDraft, type ApplyResult } from '../../features/generator/apply'
import { AutomationApply, AutomationPreview } from '../../features/glue/automationSuggestions' // ws-glue
import { todayLocal } from '../../features/generator/calendar'
import { BlueprintEditor, type Locked } from './BlueprintEditor'
import { AssistPanel } from './AssistPanel'
import './generator.css'

const OWNER_EXAMPLE = 'מבצע חנוכה לסניף לשבוע, שישה שבטים, תחרות ביניהם על לימוד תורה, תפילה ומעשים טובים, משימות יומיות, דרגות, תיבות הפתעה, פרס לשבט המנצח, הפתעה בכל יום ופליירים'
const EXAMPLES = [OWNER_EXAMPLE, 'יום המעשים הטובים לכל בית הספר, תחרות בין שש כיתות', 'שבוע של תהילים לרפואה שלמה, כל הקהילה יחד, בלי תחרות', 'החופש הגדול: חודש של קריאה ומעשים טובים לילדים, אתגר יומי ודרגות']
const KEY = 'givemitz:generator-draft:v1'
type Tab = 'write' | 'library' | 'mine'

export function GeneratorPage() {
  const toast = useToast()
  const today = useMemo(() => todayLocal(), [])
  const gen = generatorApi()
  const [tab, setTab] = useState<Tab>('write')
  const [prompt, setPrompt] = useState('')
  const [res, setRes] = useState<GenResult | null>(null)
  const [locked, setLocked] = useState<Locked>({})
  const [follow, setFollow] = useState('')
  const [lastChanges, setLastChanges] = useState<string[] | null>(null)
  const [busy, setBusy] = useState<'gen' | 'save' | 'tpl' | null>(null)
  const [saved, setSaved] = useState<ApplyResult | null>(null)
  const [authed, setAuthed] = useState<boolean | null>(null)
  const [caps, setCaps] = useState<GeneratorCaps>(NO_CAPS)
  const [provider, setProvider] = useState<CampaignDraftProvider>(rulesProvider)
  const [aiOn, setAiOn] = useState(false)
  const [help, setHelp] = useState(false)
  const resultRef = useRef<HTMLHeadingElement>(null)

  useEffect(() => { api.auth.current().then((a) => setAuthed(!!a)).catch(() => setAuthed(false)) }, [])
  useEffect(() => { gen?.capabilities().then(setCaps).catch(() => setCaps(NO_CAPS)) }, [gen])
  useEffect(() => { aiProvider(gen).available().then((on) => { setAiOn(on); if (on) setProvider(aiProvider(gen)) }) }, [gen])
  // keep the working draft in this browser (never on a server until the manager saves)
  useEffect(() => { try { const r = JSON.parse(localStorage.getItem(KEY) ?? 'null'); if (r?.blueprint) { setRes({ blueprint: normalize(r.blueprint, today), intent: r.intent, questions: [], changes: [] }); setPrompt(r.intent?.prompt ?? '') } } catch { /* ignore */ } }, [today])
  useEffect(() => { if (res && !saved) try { localStorage.setItem(KEY, JSON.stringify({ blueprint: res.blueprint, intent: res.intent })) } catch { /* ignore */ } }, [res, saved])

  const v = useMemo(() => (res ? validate(res.blueprint) : null), [res])
  // ws-unity: bring the result to the top of the screen (focus alone left it at the very bottom, under the examples)
  const focusResult = () => setTimeout(() => { const h = resultRef.current; if (!h) return; h.focus({ preventScroll: true }); h.closest('section')?.scrollIntoView?.({ block: 'start' }) }, 30)

  const generate = async (text = prompt) => {
    if (text.trim().length < 3) { toast('כתבו במשפט אחד או שניים מה אתם רוצים.', 'err'); return }
    setBusy('gen'); setSaved(null); setLastChanges(null); setLocked({})
    try { setRes(await provider.draft(text, { today })); focusResult() } catch (e) { toast(errorText(e), 'err') } finally { setBusy(null) }
  }
  const pickAnswer = async (q: Question, value: string) => { if (res) setRes(await provider.answer(res, q.id, value, { today })) }
  const skipQuestions = () => res && setRes({ ...res, questions: [] })
  const followUp = async (text: string) => {
    if (!res || !text.trim()) return
    const out = await provider.refine(res, text, { today })
    // keep the sections the manager edited by hand
    const b = { ...out.blueprint, ...(locked.rules ? { rules: res.blueprint.rules } : {}), ...(locked.messages ? { messages: res.blueprint.messages } : {}), ...(locked.certificate ? { certificate: res.blueprint.certificate } : {}) }
    setRes({ ...out, blueprint: b })
    setLastChanges(out.unknown ? [] : out.changes)
    if (!out.unknown) setFollow('')
  }
  const onEdit = (next: Blueprint, o: { regen?: boolean; lock?: keyof Locked; unlock?: keyof Locked } = {}) => {
    if (!res) return
    const lk = { ...locked, ...(o.lock ? { [o.lock]: true } : {}) }
    if (o.unlock) delete lk[o.unlock]
    let b = o.regen ? finish(next) : next
    if (lk.rules) b = { ...b, rules: next.rules }
    if (lk.messages) b = { ...b, messages: next.messages }
    if (lk.certificate) b = { ...b, certificate: next.certificate }
    setLocked(lk); setRes({ ...res, blueprint: b })
  }
  const openBlueprint = (bp: Blueprint) => { setRes({ blueprint: bp, intent: { prompt: '', occasion: bp.occasion, audience: bp.audience, orgKind: bp.orgKind, topics: [], groupWord: bp.groupWord, groupCount: bp.groups.length, groupNames: [], competition: bp.competition, days: bp.days, startDate: bp.startDate ?? null, features: { levels: null, boxes: null, dailyTasks: false, dailySurprise: false, prize: null, flyers: false, quiz: false, flash: false, doubleHour: false, messagesDaily: false, certificate: false, personalGoal: null }, approval: null, goalTarget: null, name: null, memorialName: null, understood: [] }, questions: [], changes: [] }); setLocked({}); setSaved(null); setTab('write'); focusResult() }

  const save = async () => {
    if (!res || !v?.ok) return
    setBusy('save')
    try { const r = await saveAsDraft(res.blueprint, today); setSaved(r); localStorage.removeItem(KEY); focusResult() } catch (e) { toast(errorText(e), 'err') } finally { setBusy(null) }
  }
  const saveTemplate = async () => {
    if (!res || !gen) return
    setBusy('tpl')
    try {
      const { startDate: _s, ...rest } = res.blueprint
      await gen.saveTemplate({ id: crypto.randomUUID(), version: 0, name: res.blueprint.name.slice(0, 60), description: res.blueprint.description.slice(0, 300), blueprint: compactForTemplate(rest as Blueprint) })
      toast('נשמר בתבניות שלי', 'ok')
    } catch (e) { toast(errorText(e), 'err') } finally { setBusy(null) }
  }

  return (
    <div className="gn">
      <AppBar><BackLink href="#/campaigns">הקמפיינים שלי</BackLink></AppBar>
      <main className="ui-page gn__main">
        <header className="ui-page-head gn__head">
          <div className="ui-page-head__t">
          <span className="ui-page-head__eyebrow"><Sparkles size={14} aria-hidden="true" /> העוזר החכם שלכם</span>
          <h1>העוזר שבונה לכם קמפיין תוך 2 דקות</h1>
          <p className="ui-page-head__sub">כתבו משפט אחד ונבנה לכם קמפיין מוכן: משימות, קבוצות, דרגות והודעות. הכול נערך לפני השמירה, ושום דבר לא יוצא בלי שתלחצו.</p>
          <div className="gn__badges"><Badge tone="sky">נבנה מתבניות · בלי עלות</Badge>{api.mode === 'demo' && <Badge tone="demo">מצב הדגמה</Badge>}</div>
          </div>
        </header>

        <div className="gn__tabs" role="group" aria-label="דרכים להתחיל">
          {([['write', 'כתיבה חופשית', Wand2], ['library', 'ספריית קמפיינים', Library], ...(caps.templates ? [['mine', 'התבניות שלי', BookMarked]] : [])] as [Tab, string, typeof Wand2][]).map(([id, label, Icon]) => (
            <button key={id} type="button" id={`gn-tab-${id}`} aria-pressed={tab === id} className="ui-chip gn__tab" onClick={() => setTab(id)}><Icon size={17} aria-hidden="true" /> {label}</button>
          ))}
        </div>

        {help && <AssistPanel gen={gen} aiOn={aiOn} draft={res?.blueprint ?? null} onIdea={(t) => { setTab('write'); setPrompt(t) }} />}

        {tab === 'write' && (
          <section id="gn-panel-write" aria-label="כתיבה חופשית" className="ui-card gn-card">
            <label htmlFor="gn-prompt" className="gn__lbl">מה תרצו לעשות?</label>
            <textarea id="gn-prompt" className="gn__prompt" rows={4} maxLength={600} value={prompt} onChange={(e) => setPrompt(e.target.value)} placeholder={`למשל: ${OWNER_EXAMPLE}`} />
            <div className="ui-chips gn__ex" role="group" aria-label="דוגמאות">{EXAMPLES.map((x) => <button key={x} type="button" className="ui-chip" onClick={() => { setPrompt(x); void generate(x) }}>{x.length > 46 ? x.slice(0, 44) + '…' : x}</button>)}</div>
            <div className="gn__go">
              <Btn size="lg" busy={busy === 'gen'} onClick={() => generate()}><Sparkles aria-hidden="true" /> בנו לי קמפיין</Btn>
              <button type="button" className="ui-link gn__help" aria-expanded={help} onClick={() => setHelp((x) => !x)}>{help ? 'סגירת העוזר' : 'צריכים רעיונות? לפתיחת העוזר'}</button>
            </div>
          </section>
        )}

        {tab === 'library' && (
          <section id="gn-panel-library" aria-label="ספריית קמפיינים">
            <p className="gn-meta">קמפיינים מוכנים, בלחיצה אחת. הכול נערך אחר כך.</p>
            <ul className="gn-lib">{LIBRARY.map((t) => (
              <li key={t.id}><button type="button" className="ui-tile gn-lib__card" onClick={() => { const b = fromLibrary(t.id, today); if (b) openBlueprint(b) }}>
                <span className="gn-lib__e" aria-hidden="true">{t.emoji}</span><b>{t.title}</b><span>{t.tagline}</span><small>מתאים ל: {t.for}</small>
              </button></li>
            ))}</ul>
          </section>
        )}

        {tab === 'mine' && caps.templates && gen && <MyTemplates onOpen={(bp) => openBlueprint(normalize(bp, today))} />}

        {res && !saved && (
          <section className="ui-card gn-result" aria-labelledby="gn-res-h">
            <h2 id="gn-res-h" tabIndex={-1} ref={resultRef}>הקמפיין המוצע</h2>
            {res.intent.understood.length > 0 && <div className="gn-und" aria-label="מה הבנו"><span>מה הבנו:</span>{res.intent.understood.map((u) => <span key={u} className="gn-tagx">{u}</span>)}</div>}
            {res.questions.length > 0 && (
              <div className="gn-qs" role="group" aria-label="שאלות קצרות">
                {res.questions.map((q) => (
                  <fieldset key={q.id} className="gn-q"><legend>{q.text}</legend>
                    <div className="ui-chips">{q.options.map((o) => <button className="ui-chip" key={o.value} type="button" onClick={() => pickAnswer(q, o.value)}>{o.label}</button>)}</div>
                  </fieldset>
                ))}
                <button type="button" className="ui-link gn-link" onClick={skipQuestions}>להמשיך עם ההצעה כמו שהיא</button>
              </div>
            )}
            {v && !v.ok && <Banner tone="danger"><b>יש לתקן לפני שמירה:</b> {v.errors.map((e) => e.message).join(' ')}</Banner>}
            {v && v.warnings.length > 0 && <Banner tone="info">{[...new Set(v.warnings.map((w) => w.message))].join(' ')}</Banner>}

            <form className="gn-follow" onSubmit={(e) => { e.preventDefault(); void followUp(follow) }}>
              <label htmlFor="gn-follow">רוצים לשנות משהו? כתבו במילים</label>
              <div className="gn-row"><input id="gn-follow" value={follow} maxLength={200} onChange={(e) => setFollow(e.target.value)} placeholder="למשל: יותר תחרותי, תוסיף שלוש דרגות" /><Btn type="submit" variant="dark">עדכון</Btn></div>
              <div className="ui-chips" aria-label="שינויים מוכנים">{FOLLOW_UPS.map((f) => <button className="ui-chip" key={f} type="button" onClick={() => followUp(f)}>{f}</button>)}</div>
              <div aria-live="polite" className="gn-changes">{lastChanges && (lastChanges.length ? <ul>{lastChanges.map((c, k) => <li key={k}><Check size={15} aria-hidden="true" /> {c}</li>)}</ul> : <p>לא הבנו את הבקשה. נסו במילים אחרות, למשל "תוסיף חידון" או "שבעה ימים".</p>)}</div>
            </form>

            <BlueprintEditor bp={res.blueprint} issues={v ? [...v.errors] : []} locked={locked} onChange={onEdit} />

            <ul className="gn-notes">{res.blueprint.notes.map((n, k) => <li key={k}>{n}</li>)}</ul>
            <AutomationPreview bp={res.blueprint} />{/* ws-glue */}
            <CityDraftCard templateId={res.blueprint.templateId} />{/* ws-city */}
            <div className="gn-acts">
              {authed === false ? (
                <Banner tone="info" action={<Btn variant="dark" href="#/login">התחברות</Btn>}>כדי לשמור את הקמפיין צריך להתחבר. הטיוטה נשמרת בדפדפן הזה.</Banner>
              ) : (
                <Btn size="lg" busy={busy === 'save'} disabled={!v?.ok || authed === null} onClick={save}><Save aria-hidden="true" /> שמירה כטיוטה</Btn>
              )}
              {caps.templates && authed && <Btn variant="ghost" busy={busy === 'tpl'} disabled={!v?.ok} onClick={saveTemplate}><BookMarked aria-hidden="true" /> שמירה כתבנית שלי</Btn>}
              <button type="button" className="ui-link gn-link" onClick={() => { setRes(null); setLocked({}); localStorage.removeItem(KEY) }}><RotateCcw size={15} aria-hidden="true" /> להתחיל מחדש</button>
            </div>
            <p className="ui-fine">השמירה יוצרת טיוטה בלבד, בדרך הרגילה של פתיחת קמפיין. ההפעלה, התשלום (אם צריך) ושליחת ההודעות נעשים על ידכם בדשבורד.</p>
          </section>
        )}

        {saved && (
          <section className="ui-card gn-result gn-done" aria-labelledby="gn-done-h">
            <h2 id="gn-done-h" tabIndex={-1} ref={resultRef}>הטיוטה נשמרה</h2>
            <p>"{saved.campaign.name}" נשמר כטיוטה. זה מה שנכנס:</p>
            <ul className="gn-steps">{saved.steps.map((s) => (
              <li key={s.id} className={`is-${s.status}`}><span aria-hidden="true">{s.status === 'done' ? '✓' : s.status === 'skipped' ? '–' : '!'}</span> <b>{s.label}</b> <small>{s.status === 'done' ? (s.note ?? '') : s.status === 'skipped' ? `לא נשמר: ${s.note}` : `נכשל: ${s.note}`}</small></li>
            ))}</ul>
            {res && <AutomationApply bp={res.blueprint} campaign={saved.campaign} />}{/* ws-glue */}
            <div className="gn-acts">
              <Btn size="lg" variant="dark" href={link.dashboard(saved.campaign.id)}><LayoutDashboard aria-hidden="true" /> לדשבורד: בדיקה והפעלה</Btn>
              <Btn variant="ghost" href={`#/pack/${saved.campaign.id}`}><MessageSquareText aria-hidden="true" /> חבילת הודעות ותעודות</Btn>
              <button type="button" className="ui-link gn-link" onClick={() => { setSaved(null); setRes(null); setPrompt('') }}>קמפיין נוסף <ArrowLeft size={15} aria-hidden="true" /></button>
            </div>
          </section>
        )}
      </main>
    </div>
  )
}

/** Templates are stored relative (no dates) and compact: derived texts the engine rebuilds are dropped first if large. */
export function compactForTemplate(b: Blueprint): Blueprint {
  const size = (x: unknown) => new TextEncoder().encode(JSON.stringify(x)).length
  let out = { ...b }
  if (size(out) > 14000) out = { ...out, daily: [], messages: { ...out.messages, daily: [] } }
  if (size(out) > 14000) out = { ...out, flyers: [], notes: [] }
  return out
}

function MyTemplates({ onOpen }: { onOpen: (bp: unknown) => void }) {
  const toast = useToast()
  const gen = generatorApi()!
  const [rows, setRows] = useState<TemplateMeta[] | null>(null)
  const [err, setErr] = useState(false)
  const load = () => { setErr(false); gen.listTemplates().then(setRows).catch(() => setErr(true)) }
  useEffect(load, [gen])
  return (
    <section id="gn-panel-mine" aria-label="התבניות שלי">
      {err ? <Banner tone="danger" action={<Btn size="sm" variant="dark" onClick={load}>לנסות שוב</Btn>}>לא הצלחנו לטעון את התבניות.</Banner>
        : !rows ? <div className="ui-stack" aria-busy="true" aria-label="טוענים את התבניות"><Skel h={72} /><Skel h={72} /></div>
        : !rows.length ? <Empty icon={<BookMarked />} title="עוד אין תבניות">שומרים קמפיין כתבנית מהעמוד הזה או משכפול קמפיין קיים.</Empty>
        : <ul className="gn-mine">{rows.map((t) => (
          <li key={t.id} className="ui-card gn-card">
            <div><b>{t.name}</b><small>{count(t.tasks, 'משימה אחת', 'משימות')} · {t.sourceKind === 'campaign' ? 'מקמפיין' : 'מהמחולל'}</small></div>
            <div className="gn-row">
              <Btn size="sm" variant="dark" onClick={async () => { try { onOpen((await gen.getTemplate(t.id)).blueprint) } catch (e) { toast(errorText(e), 'err') } }}>פתיחה</Btn>
              <button type="button" className="ui-icon-btn gn-icon" aria-label={`מחיקת התבנית ${t.name}`} onClick={async () => { if (!window.confirm(`למחוק את התבנית "${t.name}"?`)) return; try { await gen.deleteTemplate(t.id, t.version); load() } catch (e) { toast(errorText(e), 'err') } }}><Trash2 size={16} /></button>
            </div>
          </li>
        ))}</ul>}
    </section>
  )
}

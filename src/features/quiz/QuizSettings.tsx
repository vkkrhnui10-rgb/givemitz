/** The settings of a quiz: three plain choices first (how we play, how it looks, what it is worth), everything else folded below. */
import { Btn, Modal, Seg, Toggle } from '../../components/ui/kit'
import { LIMITS, THEMES, type CampaignLink, type QuizSettings as Settings } from './engine'
import { PRIZES, STYLES, prizeExample, prizeOf, styleOf, withPrize, type Draft, type Prize } from './studio'

export function QuizSettings({ d, set, onClose }: { d: Draft; set: (p: Partial<Draft>) => void; onClose: () => void }) {
  const s = d.settings, c = s.campaign
  const setS = (p: Partial<Settings>) => set({ settings: { ...s, ...p } })
  const setC = (p: Partial<CampaignLink>) => setS({ campaign: { ...c, ...p } })
  const style = styleOf(s), prize = prizeOf(c), eg = prizeExample(d)
  const n = (label: string, value: number, put: (v: number) => void, max = 5000) => <label className="qo__n" key={label}>{label}<input type="number" inputMode="numeric" min={0} max={max} value={value} onChange={(e) => put(Math.min(max, Math.max(0, Math.round(Number(e.target.value) || 0))))} /></label>
  return (
    <Modal open onClose={onClose} title="הגדרות החידון" width={720} foot={<Btn onClick={onClose}>סיום</Btn>}>
      <div className="qo">
        <fieldset><legend>איך משחקים</legend>
          <div className="qo__styles">{STYLES.map((x) => <button key={x.id} type="button" aria-pressed={style === x.id} onClick={() => setS(x.set)}><span aria-hidden="true">{x.emoji}</span><b>{x.label}</b><small>{x.text}</small></button>)}</div>
          {!style && <p className="qa__hint">כרגע: שילוב אישי שלכם (ראו "דיוקים" למטה).</p>}
        </fieldset>
        <fieldset><legend>איך זה נראה</legend>
          <div className="qo__themes">{THEMES.map((t) => <button key={t.id} type="button" aria-pressed={s.theme === t.id} className="qz-stage" data-theme={t.id} onClick={() => setS({ theme: t.id })}><span>{t.label}</span></button>)}</div>
        </fieldset>
        <fieldset><legend>נקודות לקמפיין</legend>
          <Seg<Prize | 'own'> label="נקודות לקמפיין" value={prize ?? 'own'} onChange={(p) => { if (p !== 'own') setS({ campaign: withPrize(c, p) }) }} items={[...PRIZES, ...(prize ? [] : [{ id: 'own' as const, label: 'אישי' }])]} />
          <p className="qa__hint">{!c.affects ? 'החידון הוא רק לכיף, והדירוג של הקמפיין לא משתנה.' : c.mode === 'winners' ? `מקום ראשון מקבל ${eg.first} נקודות. מי שלא זכה לא מקבל.` : `לדוגמה: מי שענה נכון על חצי מהשאלות יקבל בערך ${eg.mid} נקודות, ומקום ראשון שצדק בהכול בערך ${eg.first}.`}</p>
        </fieldset>
        <fieldset><legend>פרטים</legend>
          <label className="qo__f">תיאור קצר (לא חובה)<input value={d.description} maxLength={LIMITS.description} onChange={(e) => set({ description: e.target.value })} /></label>
          <label className="qo__f">מתי החידון? (מוצג בדף הקמפיין)<input type="datetime-local" value={d.scheduledAt ? toLocal(d.scheduledAt) : ''} onChange={(e) => set({ scheduledAt: e.target.value ? new Date(e.target.value).toISOString() : null })} /></label>
        </fieldset>
        <details className="qo__more"><summary>דיוקים</summary>
          <div className="qo__grid">
            <label className="qo__f">ניקוד<select value={s.scoring} onChange={(e) => setS({ scoring: e.target.value as Settings['scoring'] })}><option value="speed">נכונות ומהירות</option><option value="accuracy">נכונות בלבד</option></select></label>
            <label className="qo__f">תחרות<select value={s.competition} onChange={(e) => setS({ competition: e.target.value as Settings['competition'] })}><option value="solo">אישית</option><option value="teams">בין הקבוצות</option><option value="none">בלי דירוג</option></select></label>
            {s.competition === 'teams' && <label className="qo__f">ניקוד קבוצה<select value={s.teamScore} onChange={(e) => setS({ teamScore: e.target.value as Settings['teamScore'] })}><option value="average">ממוצע (הוגן לקבוצות קטנות)</option><option value="sum">סכום</option></select></label>}
            <label className="qo__f">אחרי כל שאלה<select value={s.flow} onChange={(e) => setS({ flow: e.target.value as Settings['flow'] })}><option value="reveal_then_board">קודם התשובה, אחר כך המובילים</option><option value="board_then_reveal">קודם המובילים, אחר כך התשובה</option></select></label>
            <label className="qo__f">טבלת מובילים<select value={s.boardEvery} onChange={(e) => setS({ boardEvery: Number(e.target.value) })}>{[1, 2, 3, 5].map((x) => <option key={x} value={x}>{x === 1 ? 'אחרי כל שאלה' : `כל ${x} שאלות`}</option>)}</select></label>
            <label className="qo__f">מעבר לשלב הבא<select value={s.autoAdvanceSec} onChange={(e) => setS({ autoAdvanceSec: Number(e.target.value) })}><option value={0}>לפי הקצב שבוחרים בהפעלה</option>{[5, 8, 12, 20].map((x) => <option key={x} value={x}>תמיד אחרי {x} שניות</option>)}</select></label>
          </div>
          <div className="qo__tg"><span aria-hidden="true">אפשר להצטרף גם באמצע</span><Toggle checked={s.lateJoin} onChange={(v) => setS({ lateJoin: v })} label="אפשר להצטרף גם באמצע" /></div>
          <div className="qo__tg"><span aria-hidden="true">בונוס על רצף תשובות נכונות</span><Toggle checked={s.streakBonus} onChange={(v) => setS({ streakBonus: v })} label="בונוס על רצף תשובות נכונות" /></div>
          <div className="qo__tg"><span aria-hidden="true">לערבב את סדר התשובות</span><Toggle checked={s.shuffleOptions} onChange={(v) => setS({ shuffleOptions: v })} label="לערבב את סדר התשובות" /></div>
          {c.affects && <>
            <b className="qo__sub">נקודות לקמפיין, במספרים</b>
            <div className="qo__nums">
              {(c.mode ?? 'all') === 'all' && <>{n('על השתתפות', c.participation, (v) => setC({ participation: v }))}{n('לכל תשובה נכונה', c.perCorrect ?? 0, (v) => setC({ perCorrect: v }))}{n('לכל 100 נק׳ בחידון', c.ratePer100, (v) => setC({ ratePer100: v }), 100)}</>}
              <label className="qo__n">כמה מקומות זוכים<select value={c.winners.length} onChange={(e) => { const k = Number(e.target.value), w = c.winners.slice(0, k); while (w.length < k) w.push(Math.max(0, (w[w.length - 1] ?? 20) - 5)); setC({ winners: w }) }}>{[1, 2, 3, 5, 10].map((x) => <option key={x}>{x}</option>)}</select></label>
              {c.winners.map((v, k) => n(`מקום ${k + 1}`, v, (x) => setC({ winners: c.winners.map((y, j) => (j === k ? x : y)) })))}
              {n('הכי הרבה למשתתף', c.cap, (v) => setC({ cap: Math.max(1, v) }), LIMITS.ledgerMax)}
            </div>
          </>}
        </details>
      </div>
    </Modal>
  )
}
const toLocal = (iso: string) => { const d = new Date(iso); const p = (n: number) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}` }

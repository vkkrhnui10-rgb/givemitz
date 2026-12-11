/**
 * Generator / library (ws-city): the three "מבצע עירוני" templates. Each one is an ordinary unit-campaign draft (what every school
 * or branch runs) PLUS a city-campaign draft section (shown on the generator result) that opens the city organiser's form
 * prefilled. The city section is never stored in the campaign blueprint (R57 keeps its key list closed).
 */
import { Landmark } from 'lucide-react'
import type { CitySpec } from '../../api/city'
import { MODE_LABEL, NORM_LABEL, cityApi, fairnessLine, metricName } from '../../api/city'
import { Btn } from '../../components/ui/kit'
import { go } from '../../lib/router'

export const CITY_DRAFT_KEY = 'gm:city:draft:v1'
export type CityDraft = Pick<CitySpec, 'mode' | 'metric' | 'impactUnit' | 'normalization' | 'minParticipants' | 'goalAmount' | 'name' | 'description'>

/** Library template id → its city section. */
export const CITY_TEMPLATES: Record<string, CityDraft> = {
  'lib-city-schools': { name: 'מבצע עירוני: בתי הספר מאירים', mode: 'schools', metric: 'approved', impactUnit: null, normalization: 'per_participant', minParticipants: 10, goalAmount: null,
    description: 'כל בתי הספר בעיר בתחרות אחת של מעשים טובים, לימוד ותפילה. הדירוג לפי ממוצע למשתתף, כדי שגם בית ספר קטן יוכל לנצח.' },
  'lib-city-movements': { name: 'מבצע עירוני: התנועות יוצאות לדרך', mode: 'movements', metric: 'approved', impactUnit: null, normalization: 'per_participant', minParticipants: 8, goalAmount: null,
    description: 'כל תנועות הנוער והסניפים בעיר מתחרים על התואר "הסניף המצטיין בעיר", בהתנדבות, חסד ולימוד.' },
  'lib-city-goal': { name: 'כל העיר יחד: 10,000 מעשים טובים', mode: 'city_goal', metric: 'approved', impactUnit: null, normalization: 'none', minParticipants: 1, goalAmount: 10000,
    description: 'בלי תחרות: כל בתי הספר, התנועות והקהילות בעיר צוברים יחד ליעד אחד גדול.' },
}

export function CityDraftCard({ templateId }: { templateId?: string }) {
  const d = templateId ? CITY_TEMPLATES[templateId] : undefined
  if (!d) return null
  const available = !!cityApi()
  const open = () => { sessionStorage.setItem(CITY_DRAFT_KEY, JSON.stringify(d)); go('#/city?new=1') }
  return (
    <section className="gn-card cty-gen" aria-labelledby="cty-gen-h">
      <h3 id="cty-gen-h"><Landmark size={18} aria-hidden="true" /> מבצע עירוני: החלק של העיר</h3>
      <p>הקמפיין למעלה הוא מה שכל יחידה מריצה בעצמה, עם המשתתפים, הצוות והפרטיות שלה. מעליו פותחים מבצע עירוני אחד שמחבר את כולן, והעיר רואה רק סיכומים.</p>
      <dl className="cty-gen__dl">
        <div><dt>סוג</dt><dd>{MODE_LABEL[d.mode]}</dd></div>
        <div><dt>מה סופרים</dt><dd>{metricName(d)}</dd></div>
        {d.mode !== 'city_goal' && <div><dt>השוואה הוגנת</dt><dd>{NORM_LABEL[d.normalization]}{d.normalization === 'per_participant' ? ` (מינימום ${d.minParticipants} משתתפים)` : ''}</dd></div>}
        {d.goalAmount && <div><dt>יעד עירוני</dt><dd className="num">{new Intl.NumberFormat('he-IL').format(d.goalAmount)}</dd></div>}
      </dl>
      <p className="ui-muted">{fairnessLine(d)}</p>
      <ol className="cty-gen__steps"><li>שומרים את הקמפיין הזה כתבנית ומשתפים אותו עם בתי הספר או הסניפים.</li><li>פותחים את המבצע העירוני ושולחים לכל יחידה קוד הצטרפות.</li><li>כל יחידה מצטרפת באישור הבעלים שלה, ומופיעה בלוח העירוני ובמסך הגדול.</li></ol>
      {available ? <Btn variant="dark" onClick={open}>פתיחת המבצע העירוני עם ההגדרות האלה</Btn> : <p className="ui-muted">מבצע עירוני עוד לא מחובר בשרת הזה.</p>}
    </section>
  )
}

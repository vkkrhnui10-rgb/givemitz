/** Two sections the audience pages share: what people wrote about the campaign it all started from, and when to run one. */
import { PRAISE } from '../../content/praise'
import { Bubble } from './Chat'
import './chat.css'

export const Praise = () => (
  <section className="pl-sec praise" aria-labelledby="pl-praise">
    <div className="container">
      <div className="pl-how__h"><h2 id="pl-praise" className="h2 rv">מה כתבו לנו<b>על המבצע שממנו זה התחיל.</b></h2><p>הודעות אמיתיות שקיבלנו על "סיירת עם כלביא", מבצע של סניף אחד. מהרעיון ההוא נולדה GiveMitz.</p></div>
      <div className="praise__wall">{PRAISE.map((p) => <Bubble key={p.id} p={p} />)}</div>
    </div>
  </section>
)

export const When = ({ id, items }: { id: string; items: [string, string][] }) => (
  <section className="pl-sec when" aria-labelledby={id}>
    <div className="container">
      <div className="pl-how__h"><h2 id={id} className="h2 rv">גיוס המונים,<b>רק שאוספים מעשים טובים.</b></h2><p>כמו בקמפיין גיוס: יש יעד, יש זמן קצוב, כולם מצטרפים מקישור ורואים את המספר עולה. ומתי כדאי להרים מבצע כזה?</p></div>
      <dl className="when__list">{items.map(([t, d]) => <div key={t}><dt>{t}</dt><dd>{d}</dd></div>)}</dl>
    </div>
  </section>
)

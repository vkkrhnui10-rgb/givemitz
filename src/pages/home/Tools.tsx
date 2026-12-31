import { SwipeDots } from '../../components/ui/Swipe'
import './tools.css'

const tools = [
  ['משימות בלי גבולות', 'תהילים, לימוד, מעשים טובים, התנדבות, חידות או כל רעיון אחר. בוחרים כמה נקודות, כמה פעמים, ואם צריך אישור.'],
  ['תחרות, או כולם יחד', 'שבטים, כיתות ושכונות במרוץ חי, או יעד אחד משותף בלי דירוג. אפשר גם לשלב.'],
  ['צוות שמנהל איתכם', 'מדריך או מחנכת לכל קבוצה, שרואים ומאשרים רק את שלהם. מאשרים כמה דיווחים בבת אחת, מהטלפון.'],
  ['עיצובים שנוצרים לבד', 'המערכת מכינה מעצמה מודעות שמדרבנות את המבצע, עם השם, הצבעים והמספרים של היום, והודעות לוואטסאפ. רוצים לשנות? יש עורך מתקדם לטקסט, לפונטים ולתמונות.'],
  ['עיצוב שמרגיש שלכם', 'שבעה עיצובים, תמונה ולוגו משלכם. חגיגי, רגוע, יוקרתי או בצבעים של יום המעשים הטובים.'],
  ['מבצע לכל העיר', 'כמה בתי ספר, סניפים או קהילות על לוח עירוני אחד, כשכל אחד מנהל את הקמפיין שלו.'],
]

export function Tools() {
  return (
    <section className="tools" id="features" aria-labelledby="tools-title">
      <div className="container tools__grid">
        <div className="tools__side">
          <h2 id="tools-title" className="h2 rv">
            כל מה שצריך כדי
            <b>להניע אנשים לפעולה</b>
          </h2>
          <p className="tools__sub rv" style={{ ['--i' as string]: 1 }}>
            אתם חולמים על המבצע. GiveMitz נותנת לכם את הכלים.
          </p>
        </div>
        <ul className="tools__list swp">
          {tools.map(([t, d], i) => (
            <li key={t} className="tcard rv" style={{ ['--i' as string]: i % 2 }}>
              <div>
                <h3>{t}</h3>
                <p>{d}</p>
              </div>
            </li>
          ))}
          <li className="tools__note">לא חייבים להשתמש בהכול. מפעילים רק את מה שמתאים לכם. <a href="#/features">לכל היכולות, בהרחבה</a></li>
        </ul>
        <SwipeDots n={tools.length + 1} />
      </div>
    </section>
  )
}

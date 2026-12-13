import arielLogo from '../../assets/img/orgs/ariel.png'
import bneiLogo from '../../assets/img/orgs/bnei-akiva.png'
import kmLogo from '../../assets/img/orgs/kiryat-malachi.png'
import shafirLogo from '../../assets/img/orgs/shafir.png'
import './orgs.css'

const orgs = [
  { name: 'סניף אריאל קריית מלאכי', logo: arielLogo },
  { name: 'בני עקיבא', logo: bneiLogo },
  { name: 'עיריית קריית מלאכי', logo: kmLogo },
  { name: 'שפיר – בית ספר יסודי תורני מדעי', logo: shafirLogo },
]

function Group({ hidden }: { hidden?: boolean }) {
  return (
    <ul className="orgs__group" aria-hidden={hidden || undefined}>
      {[0, 1, 2].flatMap((k) =>
        orgs.map((o) => (
          <li key={`${k}-${o.name}`} className="orgs__item">
            <img src={o.logo} alt={hidden || k > 0 ? '' : o.name} loading="lazy" />
          </li>
        )),
      )}
    </ul>
  )
}

export function Orgs() {
  return (
    <section className="orgs" aria-labelledby="orgs-title">
      <p id="orgs-title" className="orgs__t rv">ארגונים שעבדו איתנו</p>
      <div className="orgs__marquee rv" tabIndex={0} role="region" aria-label="ארגונים שעבדו איתנו">
        <div className="orgs__track">
          <Group />
          <Group hidden />
        </div>
      </div>
    </section>
  )
}

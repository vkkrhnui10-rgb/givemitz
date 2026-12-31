/**
 * The surprise box as it waits on a participant's phone. A press opens the system's own opener, the same one a participant gets.
 */
import boxStart from '../../assets/img/real/box-open.webp'
import './wow-art.css'

export function BoxPhone({ onOpen }: { onOpen: () => void }) {
  return (
    <div className="bxs is-shut">
    <i className="bxs__rays" aria-hidden="true" />
    <div className="wph bxp">
      <p className="bxp__bar" aria-hidden="true"><span className="num">9:41</span><i /></p>
      <p className="bxp__t">קיבלתם קופסה!</p>
      <button type="button" className="bxp__v" aria-label="לפתוח את הקופסה" onClick={onOpen}><img src={boxStart} alt="" width={1080} height={770} /></button>
      <button type="button" onClick={onOpen}>לחצו לפתוח 🎁</button>
    </div>
    </div>
  )
}

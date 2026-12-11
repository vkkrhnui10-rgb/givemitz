/**
 * Printable sheet of personal entry cards (ws-schools): one QR per student, name and class, short instructions.
 * The links carry the claim secret and are shown only here (once); printing uses the browser's own print dialog.
 */
import { Printer } from 'lucide-react'
import { Btn, Modal } from '../../components/ui/kit'
import { Qr } from '../../components/app/Qr'

export interface Card { id: string; alias: string; className: string; link: string }

export function PrintCards({ cards, campaignName, onClose }: { cards: Card[]; campaignName: string; onClose: () => void }) {
  return (
    <Modal open onClose={onClose} width={920} title={`${cards.length} כרטיסי כניסה`} sub="הכרטיסים מוצגים פעם אחת. הדפיסו עכשיו, או שמרו כ-PDF מחלון ההדפסה."
      foot={<><Btn onClick={() => window.print()}><Printer /> הדפסה</Btn><Btn variant="ghost" onClick={onClose}>סגירה</Btn></>}>
      <div className="sch-print" role="list" aria-label="כרטיסי כניסה">
        {cards.map((c) => (
          <article key={c.id} className="sch-card" role="listitem">
            <div className="sch-card__qr"><Qr value={c.link} label={`כרטיס כניסה של ${c.alias}`} download={false} /></div>
            <div className="sch-card__txt">
              <b>{c.alias}</b>
              <span>{c.className}</span>
              <small>{campaignName}</small>
              <small>סורקים במצלמה של הטלפון ונכנסים. הכרטיס אישי, לא להעביר.</small>
            </div>
          </article>
        ))}
      </div>
    </Modal>
  )
}

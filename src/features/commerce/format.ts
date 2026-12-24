/** Shared formatting for purchase screens (Hebrew, ILS, dates in the viewer's zone). */
export const ils = (agorot: number) => `₪${(agorot / 100).toLocaleString('he-IL', { maximumFractionDigits: 2 })}`
export const day = (iso?: string) => (iso ? new Date(iso).toLocaleDateString('he-IL', { day: 'numeric', month: 'numeric', year: 'numeric' }) : '')
export const dayTime = (iso?: string) => (iso ? new Date(iso).toLocaleString('he-IL', { day: 'numeric', month: 'numeric', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '')
export const campaignsN = (n: number) => (n === 1 ? 'קמפיין אחד' : `${n.toLocaleString('he-IL')} קמפיינים`)
export const participantsN = (n: number) => (n === 1 ? 'משתתף אחד' : `${n.toLocaleString('he-IL')} משתתפים`)
export const PLAN_HE: Record<string, string> = { free: 'חינם', regular: 'רגילה', extended: 'מורחבת', upgrade: 'שדרוג' }
export const KIND_HE: Record<string, string> = { REFUND: 'בקשת החזר', CHARGE: 'שאלה על חיוב', ACTIVATION: 'בעיה בהפעלה', PLAN: 'שינוי מסלול', OTHER: 'אחר' }
export const STATUS_HE: Record<string, string> = { OPEN: 'התקבלה', IN_PROGRESS: 'בטיפול', RESOLVED: 'טופלה', REJECTED: 'נדחתה' }

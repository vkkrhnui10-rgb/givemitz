/**
 * Photo step of a report for a task that requires (or allows) a photo (D6). Shown only when the deployment accepted
 * private proof AND the report hook can attach it (see proofFlow below); otherwise the page keeps the plain report.
 * The photo is re-encoded in the browser (PNG ≤2 MB, no metadata), uploaded privately with the report's own request id,
 * and only then the report is sent. The photo is seen by the organisers only; nothing about it is ever public.
 */
import { useEffect, useMemo, useRef, useState } from 'react'
import { Camera, ImagePlus, ShieldCheck } from 'lucide-react'
import { UncertainError } from '../../api/contracts'
import { PROOF_RETENTION_DAYS } from '../../api/participantKit'
import type { Report, Task } from '../../domain/app'
import type { ProofApi } from '../../api/live/proof'
import { proofErrorText } from '../../api/live/proof'
import { Banner, Btn, Modal } from '../ui/kit'

export type ReportWithOpts = (taskId: string, o?: { id?: string; before?: (reportId: string) => Promise<void> }) => Promise<Report | null>

/**
 * The photo flow is on only when BOTH are true: the proof API exists (accepted deployment, live campaign) and the
 * participant hook says it can run a step before the report with a fixed id (`proofReady`, requests/ws-fix-app.md R2).
 */
export function proofFlow(api: ProofApi | null, me: { proofReady?: boolean }): api is ProofApi {
  return !!api && me.proofReady === true
}

export function ProofSheet({ task, campaignId, profileId, api, report, onClose, onDone, demo }: { task: Task | null; campaignId: string; profileId: string | undefined; api: ProofApi; report: ReportWithOpts; onClose: () => void; onDone: (task: Task, r: Report | null) => void; demo?: boolean }) {
  const [file, setFile] = useState<File | null>(null)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const [waitNet, setWaitNet] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  // One request id per opened sheet: a retry after an unsure upload reuses it, so the server never keeps two photos
  // and never scores twice (the report that follows carries the SAME id).
  const requestId = useMemo(() => crypto.randomUUID(), [task?.id]) // eslint-disable-line react-hooks/exhaustive-deps
  // The compressed image is made once per picked file, so every retry sends identical bytes.
  const prepared = useRef<{ file: File; image: Promise<Blob> } | null>(null)
  useEffect(() => { setFile(null); setErr(null); setWaitNet(false); prepared.current = null }, [task?.id])
  const preview = useMemo(() => { try { return file ? URL.createObjectURL(file) : null } catch { return null } }, [file])
  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview) }, [preview])
  const sendRef = useRef<(withPhoto: boolean) => Promise<void>>(async () => {})
  // Back online while a send waits for the network: try again by itself, with the same id and the same bytes.
  useEffect(() => {
    if (!waitNet) return
    const on = () => { setWaitNet(false); void sendRef.current(true) }
    window.addEventListener('online', on)
    return () => window.removeEventListener('online', on)
  }, [waitNet])
  if (!task) return null
  const required = task.proof === 'required'

  const send = async (withPhoto: boolean) => {
    setBusy(true); setErr(null)
    try {
      let before: ((id: string) => Promise<void>) | undefined
      if (withPhoto && file) {
        if (!profileId) return
        if (prepared.current?.file !== file) prepared.current = { file, image: api.prepare(file) }
        const image = await prepared.current.image.catch((e) => { prepared.current = null; throw e })
        before = (id) => api.upload({ campaignId, profileId, missionId: task.id, requestId: id, image })
      }
      const r = await report(task.id, { id: requestId, before })
      onDone(task, r)
    } catch (e) {
      setErr(proofErrorText(e))
      if (e instanceof UncertainError && e.code === 'OFFLINE') setWaitNet(true)
    } finally { setBusy(false) }
  }
  sendRef.current = send

  return (
    <Modal open onClose={onClose} title={task.title} sub={required ? 'במשימה הזאת מצרפים תמונה לדיווח.' : 'אפשר לצרף תמונה לדיווח, לא חובה.'} width={460}
      foot={<>
        <Btn variant="ghost" onClick={onClose} disabled={busy}>ביטול</Btn>
        {!required && <Btn variant="ghost" busy={busy && !file} disabled={busy} onClick={() => send(false)}>דיווח בלי תמונה</Btn>}
        <Btn busy={busy} disabled={!file} onClick={() => send(true)}><Camera size={16} /> {err ? 'לנסות שוב' : 'שליחה עם התמונה'}</Btn>
      </>}>
      <div className="ui-stack md-proof-sheet">
        <p className="md-proof-sheet__note">התמונה נשלחת רק למארגנים ולא מוצגת בדף הקמפיין או למשתתפים אחרים.</p>
        <input ref={input} id={`proof-${task.id}`} className="sr-only" type="file" accept="image/png,image/jpeg,image/webp" capture="environment" onChange={(e) => { setFile(e.target.files?.[0] ?? null); setErr(null); setWaitNet(false) }} />
        <label htmlFor={`proof-${task.id}`} className="md-proof-sheet__pick">
          {preview ? <img src={preview} alt="התמונה שבחרתם" /> : <ImagePlus aria-hidden="true" />}
          <span>{file ? 'החלפת התמונה' : 'צילום או בחירת תמונה'}</span>
        </label>
        {err && <Banner tone="warn">{err}</Banner>}
        <ProofPrivacy demo={demo} />
      </div>
    </Modal>
  )
}

/** What is uploaded, who sees it and for how long. Plain words for children and parents (users include minors). */
export function ProofPrivacy({ demo }: { demo?: boolean }) {
  return (
    <details className="md-proof-sheet__why">
      <summary><ShieldCheck size={16} aria-hidden="true" /> מה נשלח ומי רואה?</summary>
      <ul>
        <li><b>רק התמונה</b>, מוקטנת. בלי מיקום, בלי פרטי המצלמה ובלי שם הקובץ.</li>
        <li><b>מי רואה:</b> רק מארגני הקמפיין ומי שמאשר דיווחים של הקבוצה שלך. היא לא מופיעה בדף הקמפיין ולא אצל משתתפים אחרים.</li>
        <li><b>כמה זמן:</b> התמונה נמחקת לכל המאוחר {PROOF_RETENTION_DAYS} יום אחרי סוף הקמפיין. המארגנים יכולים למחוק גם קודם.</li>
        <li><b>טיפ:</b> צלמו את המעשה, לא אנשים. בלי פנים של אחרים, בלי שמות, כתובות או מספרים אישיים.</li>
        {demo && <li>בהדגמה התמונה נשמרת רק בדפדפן הזה.</li>}
      </ul>
    </details>
  )
}

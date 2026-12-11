/**
 * Sensitive operator actions (ws-commerce, R60): the server refuses a write without a second-factor check from the last
 * 10 minutes (REAUTH_REQUIRED). This provider catches that refusal, asks for a fresh code, verifies it and retries the
 * same action once. It never skips the server check; it only makes the second try easy.
 */
import { createContext, useCallback, useContext, useState, type ReactNode } from 'react'
import { ShieldCheck } from 'lucide-react'
import { api, type RejectedError } from '../../../api'
import { Banner, Btn, Modal } from '../../../components/ui/kit'
import { commerceErrorText } from '../../../features/commerce/errors'

type Run = (fn: () => Promise<unknown>) => Promise<boolean>
const Ctx = createContext<Run>(async (fn) => { await fn(); return true })
export const useSensitive = () => useContext(Ctx)

export function SensitiveProvider({ children }: { children: ReactNode }) {
  const [ask, setAsk] = useState<{ retry: () => Promise<unknown>; resolve: (ok: boolean) => void; reject: (e: unknown) => void } | null>(null)
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const run = useCallback<Run>(async (fn) => {
    try { await fn(); return true } catch (x) {
      if (!(x instanceof Error && (x as RejectedError).code === 'REAUTH_REQUIRED')) throw x
      setCode(''); setErr('')
      return new Promise<boolean>((resolve, reject) => setAsk({ retry: fn, resolve, reject }))
    }
  }, [])
  const close = () => { ask?.resolve(false); setAsk(null) }
  const verify = async (e: React.FormEvent) => {
    e.preventDefault(); if (!ask) return
    setBusy(true); setErr('')
    try { await api.admin!.reauth(code.trim()) } catch (x) { setErr(commerceErrorText(x)); setCode(''); setBusy(false); return }
    try { await ask.retry(); ask.resolve(true) } catch (x) { ask.reject(x) } finally { setAsk(null); setBusy(false) }
  }
  return (
    <Ctx.Provider value={run}>
      {children}
      <Modal open={!!ask} onClose={close} title="אימות מחדש" sub="פעולה רגישה: הקלידו את הקוד הנוכחי מאפליקציית האימות. הפעולה תישלח שוב מיד אחרי האימות." width={420}
        foot={<><Btn variant="ghost" onClick={close}>ביטול</Btn><Btn variant="dark" type="submit" form="ctl-reauth" busy={busy} disabled={code.length !== 6}><ShieldCheck /> אימות והמשך</Btn></>}>
        <form id="ctl-reauth" className="ui-stack" onSubmit={verify}>
          <label className="ui-field"><span className="ui-field__label">הקוד מהאפליקציה</span>
            <input className="ui-input ui-input--ltr ctl__code" inputMode="numeric" autoComplete="one-time-code" pattern="\d{6}" maxLength={6} dir="ltr" value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} required autoFocus />
          </label>
          {api.admin?.demo && <p className="ui-field__hint">בהדגמה כל 6 ספרות מתקבלות.</p>}
          {err && <Banner tone="danger">{err}</Banner>}
        </form>
      </Modal>
    </Ctx.Provider>
  )
}

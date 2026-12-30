/** #/reset: ask for a link by mail, and (when that link was opened here) choose a new password. */
import { useEffect, useState } from 'react'
import { api } from '../../api'
import { AppBar } from '../../components/app/common'
import { Banner, Btn, Skel } from '../../components/ui/kit'
import { errorText } from '../../lib/errors'

export function ResetPage() {
  const [mode, setMode] = useState<'wait' | 'ask' | 'sent' | 'new' | 'done'>(api.auth.recovering ? 'wait' : 'ask')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  useEffect(() => {
    let live = true
    api.auth.recovering?.().then((yes) => live && setMode(yes ? 'new' : 'ask'), () => live && setMode('ask'))
    return () => { live = false }
  }, [])
  const act = async (fn: () => Promise<void>) => { setBusy(true); setErr(''); try { await fn() } catch (x) { setErr(errorText(x)) } finally { setBusy(false) } }
  return (
    <div className="mx">
      <AppBar><Btn size="sm" variant="ghost" href="#/login">התחברות</Btn></AppBar>
      <main className="mx__auth">
        <div className="ui-card mx__card">
          {mode === 'wait' && <><h1>סיסמה חדשה</h1><Skel h={120} /></>}
          {mode === 'ask' && <>
            <h1>שכחתם סיסמה?</h1>
            <p className="mx__sub">כתבו את המייל שאיתו נרשמתם, ונשלח קישור לבחירת סיסמה חדשה.</p>
            <form className="ui-stack" onSubmit={(e) => { e.preventDefault(); const email = String(new FormData(e.currentTarget).get('email')).trim(); void act(async () => { await api.auth.requestReset?.(email); setMode('sent') }) }}>
              <label className="ui-field"><span className="ui-field__label">אימייל</span><input className="ui-input ui-input--ltr" name="email" type="email" required autoComplete="email" /></label>
              {err && <Banner tone="danger">{err}</Banner>}
              <Btn type="submit" size="lg" block busy={busy} disabled={!api.auth.requestReset}>לשלוח לי קישור</Btn>
            </form>
            <p className="mx__fine">נרשמתם עם Google? <a href="#/login">מתחברים עם Google</a>, בלי סיסמה.</p>
          </>}
          {mode === 'sent' && <div role="status"><h1>בדקו את המייל</h1><p className="mx__sub">אם יש חשבון עם הכתובת הזאת, שלחנו אליו קישור. פתחו אותו באותו דפדפן שבו אתם עכשיו. לא הגיע? בדקו גם בספאם.</p><Btn variant="ghost" block onClick={() => setMode('ask')}>לשלוח שוב</Btn></div>}
          {mode === 'new' && <>
            <h1>בוחרים סיסמה חדשה</h1>
            <form className="ui-stack" onSubmit={(e) => { e.preventDefault(); const pw = String(new FormData(e.currentTarget).get('pw')); void act(async () => { await api.auth.setPassword?.(pw); setMode('done') }) }}>
              <label className="ui-field"><span className="ui-field__label">סיסמה חדשה, לפחות 8 תווים</span><input className="ui-input ui-input--ltr" name="pw" type="password" required minLength={8} autoComplete="new-password" /></label>
              {err && <Banner tone="danger">{err}</Banner>}
              <Btn type="submit" size="lg" block busy={busy}>לשמור סיסמה</Btn>
            </form>
          </>}
          {mode === 'done' && <div role="status"><h1>הסיסמה הוחלפה</h1><p className="mx__sub">אתם כבר מחוברים.</p><Btn variant="dark" block href="#/campaigns">לקמפיינים שלי</Btn></div>}
        </div>
      </main>
    </div>
  )
}

/** The host's voice (and camera): test the microphone, go live, mute, stop. Media is separate from the game and never blocks it. */
import { useEffect, useRef, useState } from 'react'
import type { QuizApi } from '../../api/quiz'
import type { Campaign } from '../../domain/app'
import type { HostAction, HostView } from './engine'
import { HostMedia, listDevices, type MediaMode } from './media'
import { quizErr } from './text'

export function HostVoice({ qa, c, runId, v, act }: { qa: QuizApi; c: Campaign; runId: string; v: HostView; act: (a: HostAction) => Promise<unknown> }) {
  const m = useRef<HostMedia | null>(null)
  const [mode, setMode] = useState<MediaMode>(v.media.mode === 'none' ? 'mic' : v.media.mode)
  const [devs, setDevs] = useState<{ mics: MediaDeviceInfo[]; cams: MediaDeviceInfo[] }>({ mics: [], cams: [] })
  const [mic, setMic] = useState('')
  const [level, setLevel] = useState(0)
  const [state, setState] = useState<'idle' | 'testing' | 'live' | 'error'>('idle')
  const [msg, setMsg] = useState('')
  const [micOn, setMicOn] = useState(true)
  const preview = useRef<HTMLVideoElement>(null)
  useEffect(() => () => { void m.current?.stop() }, [])
  useEffect(() => { if (state === 'idle') return; const t = setInterval(() => setLevel(m.current?.level() ?? 0), 100); return () => clearInterval(t) }, [state])
  const test = async () => {
    setMsg('')
    try {
      const h = (m.current ??= new HostMedia())
      const s = await h.capture(mode === 'none' ? 'mic' : mode, mic || undefined)
      setDevs(await listDevices()); setState('testing')
      if (preview.current) preview.current.srcObject = s.getVideoTracks().length ? s : null
    } catch { setState('error'); setMsg('אין גישה למיקרופון. אשרו בדפדפן ונסו שוב.') }
  }
  const goLive = async () => {
    setMsg('')
    try {
      await m.current!.publish(qa.hostMedia(c.id, runId)); setState('live'); setMicOn(true)
      await act({ t: 'media', mode, live: true, micOn: true })
    } catch (e) { setMsg(quizErr(e)); setState('testing') }
  }
  const toggleMic = async () => { const n = !micOn; m.current?.setMic(n); setMicOn(n); await act({ t: 'media', mode, live: true, micOn: n }) }
  const stop = async () => { await m.current?.stop(qa.hostMedia(c.id, runId)); setState('idle'); await act({ t: 'media', mode: 'none', live: false, micOn: false }) }
  return (
    <section className="qh__card" aria-label="שידור המנחה">
      <h3>🎙️ שידור המנחה</h3>
      <div className="qh__modes" role="radiogroup" aria-label="מצב שידור">
        {([['mic', 'מיקרופון בלבד (מומלץ)'], ['camera', 'מצלמה ומיקרופון ⭐'], ['none', 'בלי שידור']] as const).map(([k, l]) => (
          <label key={k}><input type="radio" name="qh-mode" checked={mode === k} disabled={state === 'live'} onChange={() => setMode(k)} /> {l}</label>
        ))}
      </div>
      {mode === 'camera' && <p className="qh__muted">⭐ מצלמה היא תוספת פרימיום. אם היא לא כלולה בחשבון, השרת יחזיר אתכם למיקרופון בלבד.</p>}
      {mode !== 'none' && (
        <>
          {devs.mics.length > 1 && <label className="qh__row">מיקרופון <select value={mic} onChange={(e) => setMic(e.target.value)}>{devs.mics.map((d) => <option key={d.deviceId} value={d.deviceId}>{d.label || 'מיקרופון'}</option>)}</select></label>}
          <div className="qh__meter" role="meter" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(level * 100)} aria-label="עוצמת הקול שלך"><i style={{ width: `${Math.round(level * 100)}%` }} /></div>
          {state !== 'idle' && state !== 'error' && <p className="qh__muted" role="status" aria-live="polite">{!micOn ? '🔇 המיקרופון מושתק' : level > 0.04 ? '🟢 המיקרופון שומע אתכם' : '⚪ לא שומע כלום. דברו, או בדקו מיקרופון'}</p>}
          {mode === 'camera' && <video ref={preview} className="qh__preview" autoPlay playsInline muted />}
          <div className="qh__row">
            {state === 'idle' || state === 'error' ? <button onClick={() => void test()}>בדיקת שמע</button> : null}
            {state === 'testing' && <button className="qh__onair" onClick={() => void goLive()}>🔴 התחלת שידור</button>}
            {state === 'live' && <><button onClick={() => void toggleMic()}>{micOn ? '🔇 השתקה' : '🎙️ ביטול השתקה'}</button><button onClick={() => void stop()}>סיום שידור</button></>}
          </div>
          <p className="qh__muted">{state === 'live' ? (micOn ? '🔴 משדרים. המוזיקה אצל המשתתפים יורדת כשאתם מדברים.' : 'המיקרופון מושתק.') : 'דברו, ובדקו שהפס זז. לא מקליטים את השידור.'}</p>
          <p className="qh__muted">מסך ההקרנה לא משמיע את קולכם, כדי שלא יהיה הד באולם.</p>
        </>
      )}
      {msg && <p className="qh__err" role="alert">{msg}</p>}
    </section>
  )
}

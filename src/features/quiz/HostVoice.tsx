/**
 * The host's voice (and camera): test the microphone, go live, mute, stop. Media is separate from the game and never blocks it.
 * The microphone belongs to the control room, not to the panel that shows it: moving to the big screen keeps it, and leaving the
 * room always closes it.
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import type { QuizApi } from '../../api/quiz'
import type { HostAction, HostView } from './engine'
import { HostMedia, listDevices, type MediaMode } from './media'
import { quizErr } from './text'

/** this tab is the one on air: after a reload it knows that its broadcast is gone, and says so to everybody */
const ON_AIR = 'givemitz:quiz:on-air'
const mark = (runId: string | null) => { try { if (runId) sessionStorage.setItem(ON_AIR, runId); else sessionStorage.removeItem(ON_AIR) } catch { /* private window */ } }
const marked = (runId: string) => { try { return sessionStorage.getItem(ON_AIR) === runId } catch { return false } }
type State = 'idle' | 'asking' | 'testing' | 'starting' | 'live' | 'lost' | 'error'
const OFF: HostAction = { t: 'media', mode: 'none', live: false, micOn: false }

export function useHostVoice(qa: QuizApi, cid: string, runId: string, v: HostView | null, act: (a: HostAction) => Promise<boolean>) {
  const m = useRef<HostMedia>(null!); m.current ??= new HostMedia()
  const [mode, setMode] = useState<MediaMode>('mic')
  const [devs, setDevs] = useState<MediaDeviceInfo[]>([])
  const [mic, setMic] = useState('')
  const [state, setState] = useState<State>('idle')
  const [msg, setMsg] = useState('')
  const [micOn, setMicOn] = useState(true)
  const now = useRef({ v, act, mode, micOn, state }); now.current = { v, act, mode, micOn, state }
  const redo = useRef<ReturnType<typeof setTimeout> | null>(null)

  /** Everybody moves to the new broadcast. Whoever still listens to an older one hears "off" first, and so connects again. */
  const announce = useCallback(async () => {
    const { mode: k, micOn: on } = now.current
    if (now.current.v?.media.live) await now.current.act({ t: 'media', mode: k, live: false, micOn: on })
    return now.current.act({ t: 'media', mode: k, live: true, micOn: now.current.micOn })
  }, [])
  const quit = useCallback(async (tell: boolean) => {
    if (redo.current) clearTimeout(redo.current)
    redo.current = null
    const on = marked(runId)
    mark(null)
    await m.current.stop(on ? qa.hostMedia(cid, runId) : undefined)
    if (on && tell) await now.current.act(OFF)
  }, [qa, cid, runId])

  // the connection fell while on air: the microphone is still open, so it is connected again by itself
  useEffect(() => {
    const h = m.current
    let n = 0
    const again = async () => {
      redo.current = null
      if (!h.stream) return
      try {
        await h.publish(qa.hostMedia(cid, runId))
        if (!(await announce())) throw new Error('not-announced')
        n = 0; setState('live'); setMsg('')
      } catch { if (h.stream && marked(runId)) redo.current = setTimeout(again, Math.min(2000 * 2 ** n++, 20_000)) }
    }
    h.onLost = () => { setState('lost'); redo.current = setTimeout(again, 500) }
    return () => { h.onLost = () => {} }
  }, [qa, cid, runId, announce])

  const ready = !!v, ended = v?.state === 'COMPLETED' || v?.state === 'CANCELLED'
  useEffect(() => {
    if (!ready || !marked(runId) || m.current.stream) return
    mark(null)
    if (now.current.v!.media.live) { void now.current.act(OFF); setMsg('השידור נעצר כשהדף נטען מחדש. אפשר להתחיל אותו שוב.') }
  }, [ready, runId])
  useEffect(() => { if (ended) { void quit(false); setState('idle') } }, [ended, quit])
  useEffect(() => () => { void quit(true) }, [quit])

  const test = async (id = mic, k = mode) => {
    setMsg(''); setState('asking')
    try {
      await m.current.capture(k === 'none' ? 'mic' : k, id || undefined)
      setState('testing'); setDevs((await listDevices().catch(() => ({ mics: [] }))).mics)
    } catch (e) { if ((e as Error).message !== 'gone') { setState('error'); setMsg('אין גישה למיקרופון. אשרו בדפדפן ונסו שוב.') } }
  }
  return {
    state, mode, devs, mic, micOn, msg, test,
    level: () => m.current.level(), video: () => (m.current.stream?.getVideoTracks().length ? m.current.stream : null),
    /** another way to broadcast opens the right devices again, and "no broadcast" closes them */
    setMode: (k: MediaMode) => { setMode(k); if (k === 'none') { void quit(false); setState('idle') } else if (state === 'testing') void test(mic, k) },
    pick: (id: string) => { setMic(id); if (state === 'testing') void test(id) },
    async goLive() {
      setMsg(''); setState('starting')
      try {
        await m.current.publish(qa.hostMedia(cid, runId)); mark(runId); m.current.setMic(true); setMicOn(true); now.current.micOn = true
        if (!(await announce())) throw new Error('not-announced')
        setState('live')
      } catch (e) {
        if (!m.current.stream) return
        mark(null)
        setState('testing'); setMsg((e as Error).message === 'not-announced' ? 'השידור לא התחיל. נסו שוב.' : quizErr(e))
      }
    },
    async toggleMic() { const n = !micOn; m.current.setMic(n); setMicOn(n); now.current.micOn = n; if (state === 'live') await act({ t: 'media', mode, live: true, micOn: n }) },
    async stop() { setState('idle'); await quit(true) },
  }
}

export function HostVoice({ x }: { x: ReturnType<typeof useHostVoice> }) {
  const { state, mode, micOn, msg } = x
  const [level, setLevel] = useState(0)
  const preview = useRef<HTMLVideoElement>(null)
  const read = useRef(x.level); read.current = x.level
  const open = state === 'testing' || state === 'starting' || state === 'live' || state === 'lost', air = state === 'live' || state === 'lost'
  useEffect(() => { if (!open) { setLevel(0); return } const t = setInterval(() => setLevel(read.current()), 100); return () => clearInterval(t) }, [open])
  useEffect(() => { if (preview.current) preview.current.srcObject = open ? x.video() : null }, [open, mode]) // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <section className="qh__card" aria-label="שידור המנחה">
      <h3>🎙️ שידור המנחה</h3>
      <div className="qh__modes" role="radiogroup" aria-label="מצב שידור">
        {([['mic', 'מיקרופון בלבד (מומלץ)'], ['camera', 'מצלמה ומיקרופון ⭐'], ['none', 'בלי שידור']] as const).map(([k, l]) => (
          <label key={k}><input type="radio" name="qh-mode" checked={mode === k} disabled={air || state === 'starting'} onChange={() => x.setMode(k)} /> {l}</label>
        ))}
      </div>
      {mode === 'camera' && <p className="qh__muted">⭐ מצלמה היא תוספת פרימיום. אם היא לא כלולה בחשבון, תחזרו לקול בלבד.</p>}
      {mode !== 'none' && (
        <>
          {x.devs.length > 1 && <label className="qh__row">מיקרופון <select value={x.mic} disabled={air || state === 'starting'} onChange={(e) => x.pick(e.target.value)}>{x.devs.map((d) => <option key={d.deviceId} value={d.deviceId}>{d.label || 'מיקרופון'}</option>)}</select></label>}
          <div className="qh__meter" role="meter" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(level * 100)} aria-label="עוצמת הקול שלך"><i style={{ width: `${Math.round(level * 100)}%` }} /></div>
          {open && <p className="qh__muted" role="status" aria-live="polite">{!micOn ? '🔇 המיקרופון מושתק' : level > 0.04 ? '🟢 המיקרופון שומע אתכם' : '⚪ לא שומע כלום. דברו, או בדקו מיקרופון'}</p>}
          {mode === 'camera' && <video ref={preview} className="qh__preview" autoPlay playsInline muted />}
          <div className="qh__row">
            {!open && <button disabled={state === 'asking'} onClick={() => void x.test()}>{state === 'asking' ? 'מחכים לאישור…' : 'בדיקת שמע'}</button>}
            {(state === 'testing' || state === 'starting') && <button className="qh__onair" disabled={state === 'starting'} onClick={() => void x.goLive()}>{state === 'starting' ? 'מתחילים…' : '🔴 התחלת שידור'}</button>}
            {air && <><button onClick={() => void x.toggleMic()}>{micOn ? '🔇 השתקה' : '🎙️ ביטול השתקה'}</button><button onClick={() => void x.stop()}>סיום שידור</button></>}
          </div>
          <p className="qh__muted" role={state === 'lost' ? 'alert' : undefined}>{state === 'lost' ? 'החיבור נקטע, ולא שומעים אתכם כרגע. מתחברים שוב…' : state === 'live' ? (micOn ? '🔴 משדרים. המוזיקה אצל המשתתפים יורדת כשאתם מדברים.' : 'המיקרופון מושתק.') : 'דברו, ובדקו שהפס זז. לא מקליטים את השידור.'}</p>
          <p className="qh__muted">מסך ההקרנה לא משמיע את קולכם, כדי שלא יהיה הד באולם.</p>
        </>
      )}
      {msg && <p className="qh__err" role="alert">{msg}</p>}
    </section>
  )
}

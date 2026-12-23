/**
 * #/q/<code>: the player's game. Same participant as in the campaign (no new sign-up, no name typing): the device's
 * active profile for that campaign. A device without a profile goes through the campaign's own join flow first
 * (#/c/<slug>?quiz=<code>), which keeps every join rule of the campaign, and comes back here by itself.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { api } from '../../api'
import { avatarKey, quizForCode, type CodeLookup, type QuizApi } from '../../api/quiz'
import type { Campaign } from '../../domain/app'
import { useParticipant } from '../participant/useParticipant'
import { ReactionBar } from './Reactions'
import { link } from '../../lib/router'
import type { MyView, PublicView } from './engine'
import { ACCESSORIES, ACC_LABEL, Avatar, KINDS, KIND_LABEL, PALETTE, avatarString, parseAvatar, randomAvatar, validAvatar } from './avatars'
import { phaseOf, CountUp, HostBadge, Paused, TeamsBoard, useRemaining } from './ui'
import { clockOffset, startSync } from './sync'
import { sound, type Mix } from './sound'
import { ListenerMedia } from './media'
import { isRetryable, quizErr } from './text'
import { downloadCard } from './card'
import { fit } from './beat'
import { RAIN } from './stagefx'
import { CountIn, Finish, finishMs, lookOf, Picture, QuestionCard, Race, Shape, Show, still, Tile, useFx, usePrevBoard, useReveal, useShowSound } from './show'

/** The usual quiz is remote: everyone at home, and the phone plays everything. In a hall the big screen plays, and the phone is a light in the crowd. */
type Place = 'hall' | 'home'
const PLACE = 'givemitz:quiz:place'
const readPlace = (): Place => { try { return localStorage.getItem(PLACE) === 'hall' ? 'hall' : 'home' } catch { return 'home' } }
type Pending = { q: number; choice: string[]; status: 'sending' | 'waiting' | 'ok' | 'late' | 'error'; msg?: string }

export function PlayPage({ code }: { code: string }) {
  const qa = quizForCode(code)
  const [look, setLook] = useState<CodeLookup | null | undefined>(undefined)
  const [name, setName] = useState('')
  const [err, setErr] = useState('')
  useEffect(() => {
    if (!qa) { setLook(null); return }
    let live = true
    qa.lookup(code).then(async (l) => {
      if (!live) return
      setLook(l)
      // only the campaign's name comes from its public page: a game never waits for that page or stops because of it
      if (l) { const c = await api.campaigns.bySlug(l.slug).catch(() => null); if (live && c) setName(c.name) }
    }, (e) => live && (setErr(quizErr(e)), setLook(null)))
    return () => { live = false }
  }, [qa, code])
  const camp = useMemo(() => (look ? { id: look.campaignId, slug: look.slug, name, demo: look.demo } : null), [look, name])
  if (look === undefined) return <Show theme="classic" phase="lobby" look="lobby"><main className="qs-mid" aria-busy="true"><h1 className="sr-only">חידון</h1><p className="qs-note" role="status">מתחברים לחידון…</p></main></Show>
  if (!qa || !look || !camp) return (
    <Show theme="classic" phase="lobby" look="lobby"><main className="qs-mid"><div><h1 className="qs-big">😕 החידון לא נמצא</h1><p className="qs-note">{err || 'בדקו את הקוד או את הקישור, או שהחידון כבר נסגר.'}</p><p><a className="qs-btn is-ghost" href="#/">לדף הבית</a></p></div></main></Show>
  )
  return <Player qa={qa} look={look} camp={camp} code={code} />
}

function Player({ qa, look, camp, code }: { qa: QuizApi; look: CodeLookup; camp: Pick<Campaign, 'id' | 'slug' | 'name' | 'demo'>; code: string }) {
  const me = useParticipant(camp as Campaign) // the game reads who is playing; reports (which need the tasks) are not sent from here
  const pid = me.active?.id
  const [avatar, setAvatar] = useState(() => { try { const a = localStorage.getItem(avatarKey(camp.id)) ?? ''; return validAvatar(a) ? a : randomAvatar() } catch { return randomAvatar() } })
  const [joined, setJoined] = useState(false)
  const [view, setView] = useState<PublicView | null>(null)
  const [mine, setMine] = useState<MyView | null>(null)
  const [offset, setOffset] = useState(0)
  const [joinErr, setJoinErr] = useState('')
  const [busy, setBusy] = useState(false)
  const [pending, setPending] = useState<Pending | null>(null)
  const [soundOn, setSoundOn] = useState(sound.on)
  const [place, setPlace] = useState<Place>(readPlace)
  /** the state my own numbers belong to: after a push they arrive a moment later, and old numbers must never be shown as the new result */
  const [mineAt, setMineAt] = useState('')
  const ver = useRef(0)

  // no profile on this device for the campaign: the campaign's own join flow, then back here
  useEffect(() => { if (!pid) location.hash = `${link.campaign(camp.slug)}?quiz=${code}` }, [pid, camp.slug, code])

  const take = useCallback((v: PublicView, m?: MyView) => {
    if (v.version < ver.current) return
    ver.current = v.version
    setView(v); setOffset((o) => { const n = clockOffset(v.serverNow); return Math.abs(n - o) > 120 ? n : o })
    if (m) { setMine(m); setMineAt(`${v.state}:${v.question?.index ?? -1}`) }
  }, [])
  const fetchNow = useCallback(async () => {
    if (!pid) return null
    const s = await qa.state(camp.id, pid, look.runId)
    take(s.view, s.me)
    return s.view.state
  }, [qa, camp.id, pid, look.runId, take])

  const join = async () => {
    if (!pid) return
    sound.unlock()
    try { localStorage.setItem(PLACE, place) } catch { /* ignore */ }
    sound.apply({ ...sound.mix, music: place === 'home' ? sound.mix.music || 0.5 : 0, fx: place === 'home' ? Math.max(sound.mix.fx, 0.5) : 0.4 })
    setTimeout(() => { setSoundOn(sound.on); sound.play('join') }, 60)
    setBusy(true); setJoinErr('')
    try {
      try { localStorage.setItem(avatarKey(camp.id), avatar) } catch { /* ignore */ }
      const s = await qa.join(camp.id, pid, look.runId, avatar)
      take(s.view, s.me); setJoined(true)
      syncRef.current?.stop()
      syncRef.current = startSync(s.channel, fetchNow, (v) => {
        take(v)
        // personal numbers only when they change (after a reveal/board), spread over ~1.5 s so 500 phones do not read at once
        if (['ANSWER_REVEAL', 'LEADERBOARD', 'PODIUM', 'QUESTION_INTRO', 'COMPLETED'].includes(v.state)) setTimeout(() => { void fetchNow() }, Math.random() * 1500)
      }, { renew: qa.renew ? () => qa.renew!(camp.id, pid, look.runId) : undefined })
    } catch (e) { setJoinErr(quizErr(e)) } finally { setBusy(false) }
  }
  const syncRef = useRef<ReturnType<typeof startSync> | null>(null)
  // live reactions (R76): the bar appears once the reactions topic is joined (demo: always)
  const [rxOn, setRxOn] = useState(false)
  useEffect(() => { const iv = setInterval(() => setRxOn(!!syncRef.current?.canReact()), 1500); return () => clearInterval(iv) }, [])
  useEffect(() => () => { syncRef.current?.stop(); sound.stopAll() }, [])

  useEffect(() => { if (view?.state === 'QUESTION_INTRO') setPending(null) }, [view?.state, view?.question?.index])
  const solo = place === 'home'
  const { gone, done: beats } = useReveal(view, (k) => { if (solo) sound.play('out', k) })
  const fresh = !!view && mineAt === `${view.state}:${view.question?.index ?? -1}`
  const done = beats && fresh
  useShowSound(view, soundOn, done, solo)
  const prev = usePrevBoard(view)

  // host voice: listen only while the host is live; failure never touches the game
  const media = useRef<ListenerMedia | null>(null)
  const [mState, setMState] = useState<'off' | 'connecting' | 'on' | 'failed'>('off')
  const [showVideo, setShowVideo] = useState(true)
  const [, force] = useState(0)
  const hostLive = !!view && view.media.live && view.media.mode !== 'none' && joined && soundOn
  useEffect(() => {
    if (!hostLive || !pid) { media.current?.stop(); setMState('off'); return }
    const m = (media.current ??= new ListenerMedia())
    m.onChange = () => { setMState(m.state); force((x) => x + 1) }
    let tries = 0, stop = false
    const go = () => m.start(qa.listenMedia(camp.id, pid, look.runId), view!.media.mode === 'camera' && showVideo).catch(() => { if (!stop && tries++ < 4) setTimeout(go, 1500 * 2 ** tries + Math.random() * 1000) })
    go()
    return () => { stop = true; m.stop() }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hostLive, view?.media.mode, pid])
  const [level, setLevel] = useState(0)
  useEffect(() => { if (mState !== 'on') return; const t = setInterval(() => setLevel(media.current?.level() ?? 0), 120); return () => clearInterval(t) }, [mState])

  const send = async (choice: string[], q: number) => {
    if (!pid || pending?.q === q && pending.status !== 'error' && pending.status !== 'waiting') return
    sound.play('tap')
    const req = crypto.randomUUID()
    setPending({ q, choice, status: 'sending' })
    for (let attempt = 0; attempt < 5; attempt++) {
      try { await qa.answer(camp.id, pid, look.runId, q, choice, req); setPending({ q, choice, status: 'ok' }); return }
      catch (e) {
        if (!isRetryable(e)) { setPending({ q, choice, status: /CLOSED/.test(String((e as { code?: string }).code)) ? 'late' : 'error', msg: quizErr(e) }); return }
        setPending({ q, choice, status: 'waiting' })
        await new Promise((r) => setTimeout(r, 600 * 2 ** attempt + Math.random() * 400))
      }
    }
    setPending({ q, choice, status: 'error', msg: 'לא הצלחנו לשלוח. בדקו את החיבור.' })
  }

  if (!pid) return <Show theme="classic" phase="lobby" look="lobby"><main className="qs-mid"><h1 className="sr-only">הצטרפות לחידון</h1><p className="qs-note" role="status">מעבירים להצטרפות לקמפיין…</p></main></Show>
  if (!joined || !view) return <AvatarPick name={me.active?.name ?? ''} title={look.title} avatar={avatar} setAvatar={setAvatar} place={place} setPlace={setPlace} onJoin={join} busy={busy} err={joinErr} demo={look.demo} campaignName={camp.name} />

  const right = view.reveal && !view.reveal.voided && done ? !!mine?.last?.correct : null
  const over = view.state === 'PODIUM' || view.state === 'COMPLETED'
  return (
    <Show theme={view.theme} phase={phaseOf(view.state)} look={lookOf(view, done, right)} offset={offset} className={`qs-phone${over ? ' is-over' : ''}`} fuse={view.state === 'QUESTION_OPEN' && view.endsAt ? { endsAt: view.endsAt, totalMs: (view.question?.timeSec ?? 20) * 1000 } : null}>
      <header className="qs-top">
        <b className="qs-top__t">{view.title}</b>
        {view.media.mode !== 'none' && <HostBadge name={view.host.name} avatar={view.host.avatar} level={level} mic={view.media.live && view.media.micOn ? 'on' : 'off'} />}
        {look.demo && <span className="qs-pill is-demo">הדגמה</span>}
        {!soundOn ? <button className="qs-pill is-call" onClick={() => { sound.unlock(); setTimeout(() => setSoundOn(sound.on), 60) }}>🔈 הפעלת קול</button> : <MixBar />}
      </header>
      {mState === 'failed' && view.media.live && <p className="qs-note" role="status">השידור של המנחה מתחבר מחדש. החידון ממשיך כרגיל.</p>}
      {media.current?.video && showVideo && <VideoTile stream={media.current.video} onHide={() => { setShowVideo(false); void media.current?.hideVideo(qa.listenMedia(camp.id, pid, look.runId)) }} />}
      <Phase view={view} mine={mine} offset={offset} pending={pending} onSend={send} me={me.active?.name ?? ''} avatar={avatar} gone={gone} done={done} right={right} prev={prev} solo={solo}
        reactions={(qa.react || rxOn) && view.state === 'LOBBY' ? <ReactionBar onSend={async (e) => { sound.play('tap'); if (qa.react) return qa.react(camp.id, pid, look.runId, e); syncRef.current?.react(e, avatar) }} /> : null} />
      {over && mine && <Summary view={view} mine={mine} back={link.campaign(camp.slug)} campaignName={camp.name} />}
    </Show>
  )
}

function VideoTile({ stream, onHide }: { stream: MediaStream; onHide: () => void }) {
  const ref = useRef<HTMLVideoElement>(null)
  useEffect(() => { if (ref.current) ref.current.srcObject = stream }, [stream])
  return <div className="qz-video"><video ref={ref} autoPlay playsInline muted /><button className="qz-pill" style={{ position: 'absolute', top: 6, insetInlineEnd: 6 }} onClick={onHide}>הסתרה</button></div>
}

function Phase({ view, mine, offset, pending, onSend, me, avatar, gone, done, right, prev, solo, reactions }: { view: PublicView; mine: MyView | null; offset: number; pending: Pending | null; onSend: (c: string[], q: number) => void; me: string; avatar: string; gone: Set<string>; done: boolean; right: boolean | null; prev: PublicView['board']; solo: boolean; reactions: ReactNode }) {
  const fx = useFx()
  const remaining = useRemaining(view.endsAt, offset)
  const [multi, setMulti] = useState<string[]>([])
  const q = view.question
  useEffect(() => setMulti([]), [q?.index])
  // a failed send gives the tiles back, so the player can try again
  const sent = pending && pending.q === q?.index && pending.status !== 'error' ? pending.choice : null
  const answered = sent ?? mine?.answeredCurrent ?? null
  const sec = Math.ceil(remaining / 1000), low = view.state === 'QUESTION_OPEN' && remaining > 0 && remaining <= 5000
  useEffect(() => { if (low && !answered) { if (solo) sound.play('tick'); navigator.vibrate?.(12) } }, [low, sec]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!done || right === null) return
    sound.play(right ? 'right' : 'wrong'); navigator.vibrate?.(right ? [40, 40, 90] : 25)
    if (right) fx.current?.burst(0.5, 0.3, RAIN, 130, 1.3)
  }, [done, right]) // eslint-disable-line react-hooks/exhaustive-deps
  switch (view.state) {
    case 'LOBBY': return (
      <main className="qs-mid qs-wait">
        <span className="qs-hero"><Avatar a={avatar} size={100} mood="happy" /></span>
        <h1>נכנסת!</h1>
        <p className="qs-note">{reactions ? 'מחכים שהחידון יתחיל. שלחו חיוך למנחה:' : 'מחכים שהחידון יתחיל.'}</p>
        {reactions}
        <p className="qs-wait__n"><b className="num" key={view.players}>{view.players}</b> {view.players === 1 ? 'משתתף בחדר' : 'משתתפים בחדר'}</p>
        <div className="qs-wait__faces" aria-hidden="true">{view.lobby.slice(-12).map((p, i) => <Avatar key={p.name + i} a={p.avatar} size={38} />)}</div>
      </main>
    )
    case 'STARTING': return <main className="qs-mid"><h1 className="sr-only">{view.title}</h1><CountIn onStep={(n) => { if (solo) sound.play(n ? 'count' : 'go'); navigator.vibrate?.(20) }} /></main>
    case 'PAUSED': return <main className="qs-mid"><h1 className="sr-only">{view.title}</h1><Paused /></main>
    case 'CANCELLED': return <main className="qs-mid"><h1>החידון בוטל</h1><p className="qs-note">החידון נסגר על ידי המנחה.</p></main>
    case 'PODIUM': case 'COMPLETED': return <main className="qs-mid"><h1 className="sr-only">{view.title}: המנצחים</h1><Finish rows={view.board ?? []} quiet={!solo} /></main>
    case 'LEADERBOARD': return (
      <main className="qs-boardpage">
        <h1 className="sr-only">טבלת המובילים</h1>
        <div className="qs-you" role="status">
          <span className="qs-you__a"><Avatar a={avatar} size={100} mood={mine?.last?.correct ? 'happy' : 'calm'} /></span>
          {mine && mine.score > 0
            ? <><div><small>המקום שלך</small><b className="num">{mine.rank ?? '…'}</b></div><div><small>נקודות</small><b className="num"><CountUp to={mine.score} /></b></div></>
            : <p>עוד אין לך נקודות. בשאלה הבאה זה מתחיל!</p>}
        </div>
        <Race key={q?.index} rows={view.board ?? []} prev={prev} me={me} />
        {view.teams && <TeamsBoard teams={view.teams} name={(id) => id} />}
      </main>
    )
  }
  if (!q) return null
  const rev = view.reveal
  // answered: the whole phone becomes the answer's colour and breathes on the beat. In a dark hall the audience turns into the results screen.
  if ((view.state === 'QUESTION_OPEN' || view.state === 'QUESTION_LOCKED') && answered?.length && q.options) {
    const picks = q.options.map((o, i) => ({ o, i })).filter((x) => answered.includes(x.o.id)), st = pending?.q === q.index ? pending.status : 'ok'
    return (
      <main className={`qs-mid qs-lock c${picks[0].i + 1}`}>
        <h1 className="sr-only">{q.text}</h1>
        <div className="qs-lock__shape"><Shape i={picks[0].i} /><span className="qs-hero"><Avatar a={avatar} size={100} mood={low ? 'wow' : 'calm'} /></span></div>
        <p className="qs-lock__t">{picks.map((x) => x.o.text).join(' · ')}</p>
        <p className="qs-lock__s" role="status" aria-live="polite">{st === 'sending' ? 'שולחים…' : st === 'waiting' ? 'אין חיבור כרגע. מנסים שוב…' : st === 'late' ? pending?.msg : view.state === 'QUESTION_LOCKED' ? 'הזמן נגמר. מיד תהיה תשובה' : 'התשובה נקלטה!'}</p>
      </main>
    )
  }
  if (rev && q.options) return (
    <main className={`qs-result${right === true ? ' is-right' : right === false ? ' is-wrong' : ''}`}>
      <h1 className="sr-only">{q.text}</h1>
      {rev.voided ? <p className="qs-note">השאלה הזאת בוטלה, והיא לא נספרת לאף אחד.</p> : (
        <div className="qs-result__top" role="status">
          <span className="qs-hero"><Avatar a={avatar} size={100} mood={right === null ? 'wow' : right ? 'happy' : 'sad'} /></span>
          {right === null ? <p className="qs-result__h">התשובה היא…</p> : right
            ? <><p className="qs-result__h">נכון!</p><p className="qs-result__pts num" dir="ltr">+<CountUp to={mine!.last!.points} /></p>{mine!.streak >= 2 && <p className="qs-streak">{'🔥'.repeat(Math.min(mine!.streak, 5))} <b className="num">{mine!.streak}</b> ברצף</p>}</>
            : <><p className="qs-result__h">{answered?.length ? 'לא הפעם' : 'לא ענית הפעם'}</p><p className="qs-note">הבאה שלך!</p></>}
        </div>
      )}
      <div className="qs-tiles" data-n={q.options.length}>{q.options.map((o, i) => <Tile key={o.id} o={o} i={i} mine={!!answered?.includes(o.id)} state={done && rev.correct.includes(o.id) ? 'hit' : gone.has(o.id) ? 'out' : 'wait'} pct={done && rev.dist.eligible ? Math.round(((rev.dist.counts[o.id] ?? 0) / rev.dist.eligible) * 100) : undefined} />)}</div>
      {rev.explanation && done && <p className="qs-why">{rev.explanation}</p>}
    </main>
  )
  const open = view.state === 'QUESTION_OPEN' && remaining > 0
  return (
    <main className={`qs-q is-${view.state.toLowerCase()}`}>
      {view.state === 'QUESTION_INTRO' && <QuestionCard key={q.index} index={q.index} total={q.total} double={q.points === 'double'} />}
      <div className="qs-ask">
        <div className="qs-ask__meta"><span className="qs-pill num" dir="ltr">{q.index + 1} / {q.total}</span>{q.points === 'double' && <span className="qs-pill is-x2">ניקוד כפול</span>}{view.state === 'QUESTION_OPEN' && <b key={low ? sec : 'n'} className={`num qs-sec${low ? ' is-low' : ''}`} role="timer" aria-label={`נותרו ${sec} שניות`}>{sec}</b>}</div>
        {q.image ? <Picture image={q.image} /> : q.emoji && <span className="qs-ask__e" aria-hidden="true">{q.emoji}</span>}
        <h1 data-fit={fit(q.text)}>{q.text}</h1>
      </div>
      {q.options ? (
        <div className="qs-tiles is-touch" data-n={q.options.length} data-kind={q.kind}>
          {q.options.map((o, i) => <Tile key={o.id} o={o} i={i} state={open ? 'open' : 'ready'} picked={multi.includes(o.id)} disabled={!open} onClick={() => { if (q.kind === 'multi') { sound.play('tap'); setMulti((m) => (m.includes(o.id) ? m.filter((x) => x !== o.id) : [...m, o.id])) } else onSend([o.id], q.index) }} />)}
        </div>
      ) : null}
      {q.kind === 'multi' && view.state === 'QUESTION_OPEN' && <button className="qs-btn" disabled={!multi.length || !open} onClick={() => onSend(multi, q.index)}>{multi.length ? `שליחה (${multi.length})` : 'אפשר לבחור כמה תשובות'}</button>}
      <p className="qs-note" role="status" aria-live="polite">{pending?.q === q.index && pending.status === 'error' ? pending.msg : view.state === 'QUESTION_LOCKED' ? 'הזמן נגמר' : view.state === 'QUESTION_INTRO' ? 'מקשיבים לשאלה. מיד עונים!' : open && q.kind !== 'multi' ? <span className="qs-press"><span aria-hidden="true">👆</span> לוחצים על התשובה!</span> : ''}</p>
    </main>
  )
}

function AvatarPick({ name, title, avatar, setAvatar, place, setPlace, onJoin, busy, err, demo, campaignName }: { name: string; title: string; avatar: string; setAvatar: (a: string) => void; place: Place; setPlace: (p: Place) => void; onJoin: () => void; busy: boolean; err: string; demo: boolean; campaignName: string }) {
  const p = parseAvatar(avatar)
  const set = (k: Partial<typeof p>) => { const n = { ...p, ...k }; setAvatar(avatarString(n.kind, n.color, n.acc)) }
  return (
    <Show theme="classic" phase="lobby" look="lobby" className="qs-phone qs-pickpage">
      <main className="qs-pick">
        <header>{demo && <span className="qs-pill is-demo">הדגמה</span>}<small>{campaignName}</small><h1>{title}</h1></header>
        <div className="qs-pick__stage"><span key={avatar} className="qs-hero"><Avatar a={avatar} size={100} mood="happy" label={`הדמות שלך: ${KIND_LABEL[p.kind]}`} /></span><b>{name}</b><button className="qs-pick__dice" type="button" onClick={() => setAvatar(randomAvatar())} aria-label="דמות אקראית">🎲</button></div>
        <div className="qs-pick__kinds" role="group" aria-label="דמות">
          {KINDS.map((k) => <button key={k} type="button" aria-pressed={p.kind === k} aria-label={KIND_LABEL[k]} onClick={() => set({ kind: k })}><Avatar a={avatarString(k, p.color, 0)} size={44} /></button>)}
        </div>
        <div className="qs-pick__colors" role="group" aria-label="צבע">
          {PALETTE.map((c, i) => <button key={i} type="button" aria-pressed={p.color === i} aria-label={`צבע ${i + 1}`} onClick={() => set({ color: i })}><svg viewBox="0 0 10 10" aria-hidden="true"><circle cx="5" cy="5" r="5" fill={c[0]} /></svg></button>)}
        </div>
        <div className="qs-pick__acc" role="group" aria-label="אביזר">
          {ACCESSORIES.map((_, i) => <button key={i} type="button" aria-pressed={p.acc === i} aria-label={ACC_LABEL[i]} onClick={() => set({ acc: i })}><Avatar a={avatarString(p.kind, p.color, i)} size={34} /></button>)}
        </div>
        <fieldset className="qs-place"><legend>איפה משחקים?</legend>
          {([['home', 'מהבית', 'המוזיקה והמנחה נשמעים כאן'], ['hall', 'באירוע, מול מסך', 'המוזיקה מהמסך, הטלפון שקט']] as const).map(([k, l, d]) => <label key={k}><input type="radio" name="qs-place" checked={place === k} onChange={() => setPlace(k)} /><b>{l}</b><small>{d}</small></label>)}
        </fieldset>
        <button className="qs-btn" type="button" onClick={onJoin} disabled={busy}>{busy ? 'נכנסים…' : 'כניסה לחידון'}</button>
        {err && <p className="qs-note is-err" role="alert">{err}</p>}
      </main>
    </Show>
  )
}

function MixBar() {
  const [open, setOpen] = useState(false)
  const [m, setM] = useState<Mix>(sound.mix)
  const set = (k: keyof Mix, v: number) => { const n = { ...m, [k]: v }; setM(n); sound.apply(n) }
  return (
    <div className="qs-mixer">
      <button className="qs-pill" onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-label="עוצמות קול">🎚️</button>
      {open && (
        <div className="qs-mixer__box">
          {([['voice', 'קול המנחה'], ['music', 'מוזיקה'], ['fx', 'אפקטים']] as const).map(([k, l]) => (
            <label key={k}>{l}<input type="range" min={0} max={1} step={0.05} value={m[k]} onChange={(e) => set(k, Number(e.target.value))} /></label>
          ))}
        </div>
      )}
    </div>
  )
}

function Summary({ view, mine, back, campaignName }: { view: PublicView; mine: MyView; back: string; campaignName: string }) {
  const [show, setShow] = useState(false)
  useEffect(() => { const t = setTimeout(() => setShow(true), view.state === 'COMPLETED' || still() ? 0 : finishMs(view.board ?? []) + 3500); return () => clearTimeout(t) }, [view.state])
  const total = view.question?.total ?? 0
  const data = useMemo(() => ({ name: mine.name, avatar: mine.avatar, quiz: view.title, campaign: campaignName, score: mine.score, correct: mine.correctCount, total, rank: mine.rank, achievements: mine.achievements }), [mine, view.title, campaignName, total])
  if (!show) return null
  return (
    <section className="qs-end" aria-label="הסיכום שלך">
      <div>
        <span className="qs-hero"><Avatar a={mine.avatar} size={100} mood="happy" /></span>
        <h2>כל הכבוד, {mine.name}!</h2>
        <div className="qs-end__stats">
          <div><b className="num">{mine.score.toLocaleString('he-IL')}</b><small>נקודות בחידון</small></div>
          <div><b className="num">{mine.correctCount}{total ? `/${total}` : ''}</b><small>תשובות נכונות</small></div>
          <div><b className="num">{mine.rank ?? '—'}</b><small>מקום</small></div>
        </div>
        {mine.achievements.length > 0 && <ul>{mine.achievements.map((a) => <li key={a}>{a}</li>)}</ul>}
        {view.practice ? <p className="qs-note">חידון התנסות: הנקודות לא נכנסות לקמפיין.</p> : mine.award ? <p><b>+{mine.award}</b> נקודות נכנסות לקמפיין{view.state === 'COMPLETED' ? '' : ' כשהמנחה יסיים את החידון'}</p> : null}
        <div className="qs-end__go">
          <button className="qs-btn is-ghost" onClick={() => void downloadCard(data)}>כרטיס הישג</button>
          <a className="qs-btn" href={back}>חזרה לקמפיין</a>
        </div>
      </div>
    </section>
  )
}

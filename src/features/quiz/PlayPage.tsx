/**
 * #/q/<code>: the player's game. Same participant as in the campaign (no new sign-up, no name typing): the device's
 * active profile for that campaign. A device without a profile goes through the campaign's own join flow first
 * (#/c/<slug>?quiz=<code>), which keeps every join rule of the campaign, and comes back here by itself.
 */
import { TeamNames, useTeamNames } from './teamNames'
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react'
import { api } from '../../api'
import { RateLimitedError, RejectedError } from '../../api/contracts'
import { avatarKey, quizForCode, type CodeLookup, type QuizApi } from '../../api/quiz'
import type { Campaign } from '../../domain/app'
import { useParticipant } from '../participant/useParticipant'
import { KeepCode } from '../participant/KeepCode'
import { ReactionBar } from './Reactions'
import { link } from '../../lib/router'
import { useWakeLock } from '../../lib/useWakeLock'
import { useAnswer, type Pending } from './answer'
import { useServerClock } from './clock'
import { answeredNow, mineOf, needsMine, readSpread, resultNow, type Mine } from './mine'
import type { MyView, PublicView } from './engine'
import { ACCESSORIES, ACC_LABEL, Avatar, KINDS, KIND_LABEL, PALETTE, avatarString, parseAvatar, randomAvatar, validAvatar } from './avatars'
import { phaseOf, CountUp, HostBadge, Paused, TeamsBoard, useRemaining } from './ui'
import { startSync, untilItWorks } from './sync'
import { sound, type Mix } from './sound'
import { keepListening, ListenerMedia } from './media'
import { quizErr } from './text'
import { downloadCard } from './card'
import { fit } from './beat'
import { RAIN } from './stagefx'
import { CountIn, Finish, finishMs, lookOf, Picture, QuestionCard, Race, Shape, Show, still, Tile, useFx, usePrevBoard, useReveal, useShowSound } from './show'

/** The usual quiz is remote: everyone at home, and the phone plays everything. In a hall the big screen plays, and the phone is a light in the crowd. */
type Place = 'hall' | 'home'
const PLACE = 'givemitz:quiz:place'
const readPlace = (): Place => { try { return localStorage.getItem(PLACE) === 'hall' ? 'hall' : 'home' } catch { return 'home' } }

export function PlayPage({ code }: { code: string }) {
  const qa = quizForCode(code)
  const [look, setLook] = useState<CodeLookup | null | undefined>(undefined)
  const [name, setName] = useState('')
  const [err, setErr] = useState('')
  const again = useRef<() => void>(() => {})
  useEffect(() => {
    if (!qa) { setLook(null); return }
    let live = true
    const first = untilItWorks(() => qa.lookup(code), async (l) => {
      setLook(l)
      // only the campaign's name comes from its public page: a game never waits for that page or stops because of it
      if (l) { const c = await api.campaigns.bySlug(l.slug).catch(() => null); if (live && c) setName(c.name) }
    }, (e, final) => { setErr(quizErr(e)); if (final) setLook(null) }, (e) => e instanceof RejectedError && !(e instanceof RateLimitedError))
    again.current = first.now
    return () => { live = false; first.stop() }
  }, [qa, code])
  const camp = useMemo(() => (look ? { id: look.campaignId, slug: look.slug, name, demo: look.demo } : null), [look, name])
  if (look === undefined) return <Show theme="classic" phase="lobby" look="lobby"><main className="qs-mid" aria-busy="true"><h1 className="sr-only">חידון</h1>{err
    ? <div><p className="qs-note" role="status">החיבור חלש כרגע. ממשיכים לנסות, ואפשר גם ללחוץ.</p><p><button type="button" className="qs-btn" onClick={() => again.current()}>לנסות שוב</button></p></div>
    : <p className="qs-note" role="status">מתחברים לחידון…</p>}</main></Show>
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
  const teamName = useTeamNames(camp.slug, !!view?.teams)
  /** my numbers, together with the question they belong to (mine.ts) */
  const [mine, setMine] = useState<Mine | null>(null)
  const { offset, sample, now } = useServerClock()
  const [joinErr, setJoinErr] = useState('')
  const [busy, setBusy] = useState(false)
  const soundOn = useSyncExternalStore(sound.watch, sound.isOn)
  const [place, setPlace] = useState<Place>(readPlace)
  /** the host took me out: said once, and nothing is asked any more */
  const [out, setOut] = useState(false)
  const have = useRef<{ view: PublicView | null; mine: Mine | null; alive: boolean }>({ view: null, mine: null, alive: true })

  // no profile on this device for the campaign: the campaign's own join flow, then back here
  useEffect(() => { if (!pid) location.hash = `${link.campaign(camp.slug)}?quiz=${code}` }, [pid, camp.slug, code])

  const take = useCallback((v: PublicView, m?: MyView) => {
    const h = have.current
    if (h.view && v.version < h.view.version) return
    h.view = v; setView(v); sample(v.serverNow)
    if (m) { h.mine = mineOf(v, m); setMine(h.mine); if (m.removed) setOut(true) }
  }, [sample])
  const fetchNow = useCallback(async () => {
    if (!pid) return null
    const s = await qa.state(camp.id, pid, look.runId)
    take(s.view, s.me)
    return have.current.view
  }, [qa, camp.id, pid, look.runId, take])

  const join = async () => {
    if (!pid) return
    sound.unlock()
    try { localStorage.setItem(PLACE, place) } catch { /* ignore */ }
    // a voice that was left at zero (this browser also played the big screen) would hide the host
    sound.apply({ ...sound.mix, voice: sound.mix.voice || 1, music: place === 'home' ? sound.mix.music || 0.5 : 0, fx: place === 'home' ? Math.max(sound.mix.fx, 0.5) : 0.4 })
    setTimeout(() => sound.play('join'), 60)
    setBusy(true); setJoinErr('')
    try {
      try { localStorage.setItem(avatarKey(camp.id), avatar) } catch { /* ignore */ }
      const s = await qa.join(camp.id, pid, look.runId, avatar)
      if (!have.current.alive) return // the page was left meanwhile
      take(s.view, s.me); setJoined(true)
      try { sessionStorage.setItem(`gm:quiz:in:${look.runId}`, pid) } catch { /* the character is chosen again after a refresh */ }
      syncRef.current?.stop()
      let players = s.view.players, check = false
      syncRef.current = startSync(s.channel, async () => { const v = await fetchNow(); check = false; return v }, take, {
        first: s.view, now, renew: qa.renew ? () => qa.renew!(camp.id, pid, look.runId) : undefined,
        readAfter: (v) => {
          if (v.players < players) check = true // somebody was taken out, maybe me
          players = v.players
          if (needsMine(v, have.current.mine)) return Math.random() * readSpread(v.state)
          return check ? Math.random() * 3000 : null
        },
      })
    } catch (e) { setJoinErr(quizErr(e)) } finally { setBusy(false) }
  }
  const syncRef = useRef<ReturnType<typeof startSync> | null>(null)
  // a refresh in the middle of the quiz: this player is already in, so straight back to the question
  const again = useRef(false)
  useEffect(() => {
    if (again.current || !pid || joined) return
    try { if (sessionStorage.getItem(`gm:quiz:in:${look.runId}`) !== pid) return } catch { return }
    again.current = true
    void join()
  }, [pid, joined]) // eslint-disable-line react-hooks/exhaustive-deps
  // live reactions (R76): the bar appears once the reactions topic is joined (demo: always)
  const [rxOn, setRxOn] = useState(false)
  useEffect(() => { const iv = setInterval(() => setRxOn(!!syncRef.current?.canReact()), 1500); return () => clearInterval(iv) }, [])
  useEffect(() => { const h = have.current; h.alive = true; return () => { h.alive = false; syncRef.current?.stop(); sound.stopAll() } }, [])
  useEffect(() => { if (out) { syncRef.current?.stop(); sound.stopAll() } }, [out])

  const ended = view?.state === 'COMPLETED' || view?.state === 'CANCELLED'
  useWakeLock(joined && !ended && !out)
  const solo = place === 'home'
  const { gone, done: beats } = useReveal(view, (k) => { if (solo) sound.play('out', k) })
  const result = view ? resultNow(mine, view) : null
  const done = beats && !!result
  useShowSound(view, soundOn, done, solo)
  const prev = usePrevBoard(view)

  // host voice: listen only while the host is live; failure never touches the game
  const media = useRef<ListenerMedia | null>(null)
  const [mState, setMState] = useState<'off' | 'connecting' | 'on' | 'failed'>('off')
  const [showVideo, setShowVideo] = useState(true)
  const wantVideo = useRef(showVideo); wantVideo.current = showVideo
  const [, force] = useState(0)
  // by whether sound was ever allowed, not by whether it is heard this second: a short call must not cut the connection
  const hostLive = !!view && view.media.live && view.media.mode !== 'none' && joined && !ended && !out && !!sound.ctx
  useEffect(() => {
    if (!hostLive || !pid) { setMState('off'); return }
    const m = (media.current ??= new ListenerMedia())
    return keepListening(m, qa.listenMedia(camp.id, pid, look.runId), () => have.current.view?.media.mode === 'camera' && wantVideo.current, () => { setMState(m.state); force((x) => x + 1) })
  }, [hostLive, view?.media.mode, view?.media.n, pid, qa, camp.id, look.runId])
  const [level, setLevel] = useState(0)
  useEffect(() => { if (mState !== 'on') return; const t = setInterval(() => setLevel(media.current?.level() ?? 0), 120); return () => clearInterval(t) }, [mState])

  const { pending, send } = useAnswer(view, (q, choice, request) => qa.answer(camp.id, pid!, look.runId, q, choice, request), () => have.current.view, fetchNow, () => setOut(true))

  if (out) return <Show theme="classic" phase="lobby" look="lobby"><main className="qs-mid" role="status"><div><h1 className="qs-big">יצאתם מהחידון</h1><p className="qs-note">אי אפשר להמשיך לשחק בחידון הזה. הקמפיין עדיין פתוח לכם.</p><p><a className="qs-btn" href={link.campaign(camp.slug)}>חזרה לקמפיין</a></p></div></main></Show>
  if (!pid) return <Show theme="classic" phase="lobby" look="lobby"><main className="qs-mid"><h1 className="sr-only">הצטרפות לחידון</h1><p className="qs-note" role="status">מעבירים להצטרפות לקמפיין…</p></main></Show>
  if ((!joined || !view) && again.current && !joinErr) return <Show theme="classic" phase="lobby" look="lobby"><main className="qs-mid"><h1 className="sr-only">חוזרים לחידון</h1><p className="qs-note" role="status">חוזרים לחידון…</p></main></Show>
  if (!joined || !view) return <AvatarPick name={me.active?.name ?? ''} title={look.title} avatar={avatar} setAvatar={setAvatar} place={place} setPlace={setPlace} onJoin={join} busy={busy} err={joinErr} demo={look.demo} campaignName={camp.name} />

  const me0 = result ?? mine?.me ?? null
  const right = view.reveal && !view.reveal.voided && done ? !!result?.last?.correct : null
  const over = view.state === 'PODIUM' || view.state === 'COMPLETED'
  // whoever joined the campaign from the quiz link never saw the way back to the profile: it waits here, closed, and never delays the entry
  const keep = me.active?.restoreCode ? <details className="qs-keep"><summary>קוד השחזור שלי</summary><p>מחליפים טלפון? עם הקוד הזה חוזרים לפרופיל. הוא סודי:</p><KeepCode code={me.active.restoreCode} who={me.active.name} campaign={camp.name} /></details> : null
  return (
    <TeamNames.Provider value={teamName}>
    <Show theme={view.theme} phase={phaseOf(view.state)} look={lookOf(view, done, right)} offset={offset} className={`qs-phone${over ? ' is-over' : ''}`} fuse={view.state === 'QUESTION_OPEN' && view.endsAt ? { endsAt: view.endsAt, totalMs: (view.question?.timeSec ?? 20) * 1000 } : null}>
      <header className="qs-top">
        <b className="qs-top__t">{view.title}</b>
        {view.media.mode !== 'none' && <HostBadge name={view.host.name} avatar={view.host.avatar} level={level} mic={view.media.live && view.media.micOn ? 'on' : 'off'} />}
        {look.demo && <span className="qs-pill is-demo">הדגמה</span>}
        {!soundOn ? <button className="qs-pill is-call" onClick={() => { sound.unlock(); force((x) => x + 1) }}>🔈 הפעלת קול</button> : <MixBar />}
      </header>
      {mState === 'failed' && view.media.live && <p className="qs-note" role="status">השידור של המנחה מתחבר מחדש. החידון ממשיך כרגיל.</p>}
      {media.current?.video && showVideo && <VideoTile stream={media.current.video} onHide={() => { setShowVideo(false); void media.current?.hideVideo(qa.listenMedia(camp.id, pid, look.runId)) }} />}
      <Phase view={view} mine={me0} held={answeredNow(mine, view)} offset={offset} pending={pending} onSend={(c, q) => { if (send(c, q)) sound.play('tap') }} me={me.active?.name ?? ''} avatar={avatar} gone={gone} done={done} right={right} prev={prev} solo={solo} keep={keep}
        reactions={(qa.react || rxOn) && view.state === 'LOBBY' ? <ReactionBar onSend={async (e) => { sound.play('tap'); if (qa.react) return qa.react(camp.id, pid, look.runId, e); syncRef.current?.react(e, avatar) }} /> : null} />
      {over && me0 && <Summary view={view} mine={me0} back={link.campaign(camp.slug)} campaignName={camp.name} keep={keep} />}
    </Show>
    </TeamNames.Provider>
  )
}

function VideoTile({ stream, onHide }: { stream: MediaStream; onHide: () => void }) {
  const ref = useRef<HTMLVideoElement>(null)
  useEffect(() => { if (ref.current) ref.current.srcObject = stream }, [stream])
  return <div className="qz-video"><video ref={ref} autoPlay playsInline muted /><button className="qz-pill" style={{ position: 'absolute', top: 6, insetInlineEnd: 6 }} onClick={onHide}>הסתרה</button></div>
}

function Phase({ view, mine, held, offset, pending, onSend, me, avatar, gone, done, right, prev, solo, keep, reactions }: { view: PublicView; mine: MyView | null; held: string[] | null; offset: number; pending: Pending | null; onSend: (c: string[], q: number) => void; me: string; avatar: string; gone: Set<string>; done: boolean; right: boolean | null; prev: PublicView['board']; solo: boolean; keep: ReactNode; reactions: ReactNode }) {
  const fx = useFx()
  const remaining = useRemaining(view.endsAt, offset)
  const [multi, setMulti] = useState<string[]>([])
  const q = view.question
  useEffect(() => setMulti([]), [q?.index])
  // a failed send gives the tiles back, so the player can try again. After the reveal only what was really received counts.
  const sent = pending && pending.status !== 'error' && !(view.reveal && pending.status !== 'ok') ? pending.choice : null
  const answered = (view.reveal ? held ?? sent : sent ?? held) ?? null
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
        {keep}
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
            : <p>עוד אין לך נקודות. בשאלה הבאה אפשר לעלות!</p>}
        </div>
        <Race key={q?.index} rows={view.board ?? []} prev={prev} me={me} />
        {view.teams && <TeamsBoard teams={view.teams} />}
      </main>
    )
  }
  if (!q) return null
  const rev = view.reveal
  // answered: the whole phone becomes the answer's colour and breathes on the beat. In a dark hall the audience turns into the results screen.
  if ((view.state === 'QUESTION_OPEN' || view.state === 'QUESTION_LOCKED') && answered?.length && q.options) {
    const picks = q.options.map((o, i) => ({ o, i })).filter((x) => answered.includes(x.o.id)), st = pending?.status ?? 'ok'
    return (
      <main className={`qs-mid qs-lock c${picks[0].i + 1}`}>
        <h1 className="sr-only">{q.text}</h1>
        <div className="qs-lock__shape"><Shape i={picks[0].i} /><span className="qs-hero"><Avatar a={avatar} size={100} mood={low ? 'wow' : 'calm'} /></span></div>
        <p className="qs-lock__t">{picks.map((x) => x.o.text).join(' · ')}</p>
        <p className="qs-lock__s" role="status" aria-live="polite">{st === 'sending' ? 'שולחים…' : st === 'waiting' || st === 'held' && view.state === 'QUESTION_OPEN' ? 'אין חיבור כרגע. מנסים שוב…' : st === 'late' ? pending?.msg : view.state === 'QUESTION_LOCKED' ? 'הזמן נגמר. מיד תהיה תשובה' : 'התשובה נקלטה!'}</p>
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
          {!right && done && <span className="sr-only">התשובה הנכונה: {q.options.filter((o) => rev.correct.includes(o.id)).map((o) => o.text).join(', ')}</span>}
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
      <p className="qs-note" role="status" aria-live="polite">{pending?.status === 'error' ? pending.msg : view.state === 'QUESTION_LOCKED' ? 'הזמן נגמר' : view.state === 'QUESTION_INTRO' ? 'מקשיבים לשאלה. מיד עונים!' : open && q.kind !== 'multi' ? <span className="qs-press"><span aria-hidden="true">👆</span> לוחצים על התשובה!</span> : ''}</p>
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

function Summary({ view, mine, back, campaignName, keep }: { view: PublicView; mine: MyView; back: string; campaignName: string; keep: ReactNode }) {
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
        {keep}
      </div>
    </section>
  )
}

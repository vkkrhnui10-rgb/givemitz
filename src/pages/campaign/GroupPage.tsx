import { count } from '../../lib/count'
import { useMemo, useState } from 'react'
import { NameAvatar } from '../../features/quiz/avatars'
import { ArrowRight, Flame, Link2Off, MessageCircle, RefreshCw, Share2, Sparkles, Star, Swords, Trophy, UserPlus, Users, WifiOff } from 'lucide-react'
import { api } from '../../api'
import { tplClass } from '../../components/app/common'
import { Btn, Confetti, Empty, Skel, StateScreen, ago, num, useToast } from '../../components/ui/kit'
import { WordMark } from '../../components/ui/Logo'
import { CountNum, useFeedStream } from '../../features/live/liveFeel'
import { useParticipant } from '../../features/participant/useParticipant'
import { link } from '../../lib/router'
import { usePublicView } from '../../features/live/usePublicView'
import type { Campaign, Snapshot } from '../../domain/app'
import { placeOf } from '../../domain/place'
import { privacyOf } from '../../domain/modules'
import { ProfileSheet } from './CampaignPage'
import './campaign-page.css'
import './themes.css'
import './group-page.css'

const REFRESH_MS = api.mode === 'live' ? 90_000 : 30_000

/** One page per group: a link its members share, so each group recruits its own people. Reads the same snapshot as the main page. */
export function GroupPage({ slug, groupId }: { slug: string; groupId: string }) {
  const { view, retry } = usePublicView(slug)
  if (view.status === 'loading') return <div className="cp tpl tpl-blank gp" aria-busy="true"><div className="container gp__in"><Skel h={220} r={24} /><Skel h={160} r={20} /></div></div>
  if (view.status === 'unavailable' && view.code !== 'NOT_AVAILABLE') return <StateScreen alert icon={<WifiOff />} color="coral" title="משהו השתבש בטעינה" actions={<Btn onClick={retry}><RefreshCw /> לנסות שוב</Btn>}>לא הצלחנו לטעון את העמוד. בדקו את החיבור ונסו שוב.</StateScreen>
  const camp = view.status === 'ready' ? view.campaign : null
  const g = camp?.groups.find((x) => x.id === groupId)
  if (!camp || !g || view.status !== 'ready') return <StateScreen icon={<Link2Off />} title="לא מצאנו את הקבוצה" actions={<Btn variant="dark" href={camp ? link.campaign(camp.slug) : '#'}>{camp ? 'לדף הקמפיין' : 'לדף הבית'}</Btn>}>הקישור אולי שונה. בקשו מהקבוצה קישור עדכני.</StateScreen>
  return <GroupLive camp={camp} snapshot={view.snapshot} gid={g.id} />
}

function GroupLive({ camp: c, snapshot, gid }: { camp: Campaign; snapshot: Snapshot; gid: string }) {
  const toast = useToast()
  const me = useParticipant(c)
  const [sheet, setSheet] = useState(false)
  const [fire, setFire] = useState(0)
  const s = snapshot
  const stream = useFeedStream(s?.feed, REFRESH_MS)
  const group = c.groups.find((x) => x.id === gid)!
  const live = c.state === 'active'
  const mine = me.active?.groupId === gid

  const ranking = useMemo(() => {
    const rows = c.groups.map((g) => ({ id: g.id, name: g.name, color: g.color, points: s?.groups.find((x) => x.id === g.id)?.points ?? 0 }))
    return rows.sort((a, b) => b.points - a.points)
  }, [c.groups, s])
  const pos = ranking.findIndex((r) => r.id === gid), place = placeOf(ranking, ranking[pos]), tied = ranking.some((r) => r.id !== gid && r.points === ranking[pos].points)
  const word = c.orgKind === 'school' ? 'כיתה' : c.orgKind === 'youth' ? 'שבט' : 'קבוצה', ended = c.state === 'results'
  const total = ranking.reduce((n, r) => n + r.points, 0)
  const my = ranking[pos]?.points ?? 0
  const share = total > 0 ? Math.round((my / total) * 100) : 0
  const above = place > 1 ? [...ranking].reverse().find((r) => r.points > ranking[pos].points)! : null
  const below = pos >= 0 && pos < ranking.length - 1 ? ranking[pos + 1] : null
  const people = (s?.people ?? []).filter((p) => p.groupId === gid)
  const feed = stream.shown.filter((f) => f.groupId === gid)
  const goalPct = c.goal && s ? Math.min(100, Math.round(((s.goalValue ?? s.approvedReports) / c.goal.target) * 100)) : 0

  const push = ended ? (my === 0 ? 'הקמפיין הסתיים.' : place === 1 ? (tied ? 'הקמפיין הסתיים, ואנחנו בתיקו במקום הראשון!' : 'הקמפיין הסתיים, והגענו למקום הראשון!') : `הקמפיין הסתיים. הגענו למקום ${place}.`)
    : tied && my > 0 && place === 1 ? 'תיקו במקום הראשון! הנקודה הבאה מכריעה.'
    : above ? `עוד ${count(above.points - my + 1, 'נקודה אחת', 'נקודות')} ואנחנו עוקפים את ${above.name}!`
    : below && my > 0 ? `אנחנו מובילים! הפער מ${below.name}: ${count(my - below.points, 'נקודה אחת', 'נקודות')}. שומרים על המקום.`
      : live ? 'הנקודה הראשונה של הקבוצה מחכה לכם.' : 'הקבוצה מתכוננת.'

  const url = link.shareUrl(c.slug, gid)
  const text = `${above ? `קבוצת ${group.name} במקום ה-${place}` : my > 0 ? `קבוצת ${group.name} מובילה` : `קבוצת ${group.name}`} ב"${c.name}". ${ended ? 'תודה לכל מי שהשתתף!' : above ? 'עזרו לנו לעקוף!' : 'בואו להצטרף!'}`
  const share_ = async () => {
    try { if (navigator.share) { await navigator.share({ title: `${group.name} · ${c.name}`, text, url }); return } } catch { return }
    try { await navigator.clipboard.writeText(`${text}\n${url}`); toast('הקישור והמסר הועתקו') } catch { toast('לא הצלחנו להעתיק', 'err') }
  }
  const wa = `https://wa.me/?text=${encodeURIComponent(`${text}\n${url}`)}`

  return (
    <div className={`cp gp ${tplClass(c.template)} is-compete`} style={{ ['--gc' as string]: `var(--${group.color})` }}>
      <Confetti fire={fire} />
      <header className="gp__hero">
        <span className="gp__mark" aria-hidden="true">{group.name.slice(0, 1)}</span>
        <div className="gp__sparks" aria-hidden="true">{Array.from({ length: 16 }, (_, i) => <i key={i} style={{ ['--i' as string]: i }} />)}</div>
        <div className="container gp__in">
          <div className="gp__top">
            <a href="#" className="cp__brand" aria-label="GiveMitz"><WordMark /></a>
            <a className="gp__back" href={link.campaign(c.slug)}><ArrowRight size={16} /> {c.name}</a>
          </div>
          <div className="gp__title">
            <span className="gp__badge"><i /> {word}</span>
            <h1>{group.name}</h1>
            <div className="gp__rank" role="group" aria-label="מיקום">
              <span className={`gp__pos ${place === 1 && my > 0 ? 'is-first' : ''}`}><span className="gp__medal" aria-hidden="true">{(my > 0 && ['🥇', '🥈', '🥉'][place - 1]) || '🏁'}</span> מקום <b className="num">{place}</b> מתוך <span className="num">{ranking.length}</span></span>
            </div>
            <div className="gp__score"><b className="num"><CountNum value={my} ms={1600} /></b><span>נקודות ל{word}</span></div>
            <p className="gp__push"><Swords size={18} /> {push}</p>
            <div className="gp__ctas">
              {ended ? (
                <a className="cp__go" href={link.campaign(c.slug)}><Trophy size={19} /> לתוצאות הקמפיין</a>
              ) : mine ? (
                <a className="cp__go" href={link.campaign(c.slug)}><Sparkles size={19} /> לדיווח על משימה</a>
              ) : (
                <button className="cp__go" disabled={!live} onClick={() => setSheet(true)}><UserPlus size={19} /> {live ? 'מצטרפים לקבוצה' : 'ההצטרפות תיפתח בהפעלה'}</button>
              )}
              <button className="cp__share" onClick={share_}><Share2 size={18} /> שיתוף הקבוצה</button>
              <a className="cp__share gp__wa" href={wa} target="_blank" rel="noopener noreferrer"><MessageCircle size={18} /> וואטסאפ</a>
            </div>
          </div>
        </div>
      </header>

      {s && ranking.length > 1 && live && <Duel me={ranking[pos]} foe={above ?? below!} leading={!above} />}

      <main className="container gp__grid">
        <div className="gp__col">
          {!s ? <Skel h={120} r={20} /> : (
            <section className="sb gp__share-card" aria-labelledby="gp-share">
              <div className="sb__head"><h2 id="gp-share"><Flame /> החלק שלנו בקמפיין</h2></div>
              <div className="gp__meter" role="img" aria-label={`${share}% מנקודות הקמפיין`}>
                <i style={{ width: `${Math.max(2, share)}%` }} />
              </div>
              <p className="gp__sub"><b className="num">{share}%</b> מכל הנקודות שנצברו בקמפיין הן שלנו{c.goal ? <> · הקמפיין כולו הגיע ל-<b className="num">{goalPct}%</b> מהיעד</> : null}</p>
            </section>
          )}

          <section className="sb" aria-labelledby="gp-ppl">
            <div className="sb__head"><h2 id="gp-ppl"><Star /> המובילים בקבוצה</h2></div>
            {!s ? <Skel h={140} r={16} /> : people.length ? (
              <ol className="cp__people">
                {people.slice(0, 8).map((p, i) => <li key={p.name + i}><span className="cp__rank num">{i + 1}</span><span className="ui-ellipsis">{p.name}</span><b className="num"><CountNum value={p.points} /></b></li>)}
              </ol>
            ) : <Empty icon={<Users />} title={privacyOf(c) === 'hidden' ? 'בקמפיין הזה לא מציגים שמות' : my > 0 ? 'עוד אף אחד מהקבוצה לא בעשירייה הראשונה' : 'עוד אין מובילים בקבוצה'}>{privacyOf(c) === 'hidden' ? 'כך בחרו המארגנים. הנקודות של כולם נספרות לקבוצה.' : my > 0 ? 'הנקודות של הקבוצה נספרות כרגיל. מי שייכנס לעשרת המובילים של הקמפיין יופיע כאן.' : 'הדיווח המאושר הראשון יופיע כאן.'}</Empty>}
          </section>

          <section className="sb" aria-labelledby="gp-all">
            <div className="sb__head"><h2 id="gp-all"><Trophy /> כל הקבוצות</h2></div>
            <ol className="gp__mini">
              {ranking.map((r) => (
                <li key={r.id} className={r.id === gid ? 'is-me' : ''} style={{ ['--c' as string]: `var(--${r.color})`, ['--p' as string]: r.points && Math.max(0.04, r.points / Math.max(1, ranking[0].points)) }}>
                  <span className="num">{placeOf(ranking, r)}</span>
                  <a href={link.group(c.slug, r.id)}>{r.name}</a>
                  <b className="num">{num(r.points)}</b>
                  <i className="gp__minibar" aria-hidden="true"><u /></i>
                </li>
              ))}
            </ol>
          </section>
        </div>

        <aside className="gp__col">
          <section className="cp__card" aria-labelledby="gp-feed">
            <div className="cp__cardh"><h2 id="gp-feed"><span className="cp__pulse" aria-hidden="true" /> מה קורה אצלנו</h2>{s && <span className="cp__upd">עודכן {ago(s.generatedAt)}</span>}</div>
            {!s ? <div className="ui-stack"><Skel h={44} /><Skel h={44} /></div> : feed.length ? (
              <ul className="cp__feed" aria-live="polite">
                {feed.slice(0, 8).map((f, i) => (
                  <li key={f.id} className={f.id === stream.latest?.id ? 'is-new' : ''} style={{ ['--i' as string]: i }}>
                    <span className="cp__av" style={{ ['--c' as string]: 'var(--gc)' }}><NameAvatar name={f.name} size={34} /></span>
                    <span className="cp__ft"><b className="ui-ellipsis">{f.name}</b><small className="ui-ellipsis">{f.task}</small></span>
                    <span className="cp__fm"><b className="num">+{f.points}</b><small>{ago(f.at)}</small></span>
                  </li>
                ))}
              </ul>
            ) : <Empty icon={<Sparkles />} title="עוד שקט כאן">כל דיווח מאושר של הקבוצה יופיע כאן.</Empty>}
          </section>
        </aside>
      </main>

      <footer className="cp__foot"><a href="#">נבנה עם <span dir="ltr">GiveMitz</span> · לא מגייסים כסף. עושים טוב.</a> · <a href="#/privacy">פרטיות</a> · <a href="#/accessibility">נגישות</a></footer>

      <ProfileSheet open={sheet} mode="new" setMode={() => undefined} fixedGroup={gid} c={c} me={me} onClose={() => setSheet(false)} onDone={() => { setSheet(false); setFire((f) => f + 1); toast(`ברוכים הבאים לקבוצת ${group.name}!`) }} />
    </div>
  )
}

/** Head-to-head: this group against the one directly above (or below when leading). Pure display from snapshot points. */
function Duel({ me, foe, leading }: { me: { name: string; color: string; points: number }; foe: { name: string; color: string; points: number }; leading: boolean }) {
  const total = Math.max(1, me.points + foe.points)
  const mine = Math.min(0.92, Math.max(0.08, me.points / total))
  const gap = Math.abs(me.points - foe.points)
  return (
    <section className="container gp__duel" aria-label="הקרב על המקום">
      <div className="gp__duelin">
        <small className="gp__duelt"><Swords size={15} /> {leading ? 'מי שמאיים עלינו' : 'הקרב על המקום'}</small>
        <div className="gp__vs">
          <span className="gp__side" style={{ ['--c' as string]: `var(--${me.color})` }}><b>{me.name}</b><em className="num"><CountNum value={me.points} /></em></span>
          <span className="gp__vsbadge">מול</span>
          <span className="gp__side gp__side--foe" style={{ ['--c' as string]: `var(--${foe.color})` }}><b>{foe.name}</b><em className="num"><CountNum value={foe.points} /></em></span>
        </div>
        <div className="gp__tug" role="img" aria-label={`פער של ${count(gap, 'נקודה אחת', 'נקודות')}`}>
          <i className="gp__tugme" style={{ width: `${mine * 100}%`, background: `var(--${me.color})` }} />
          <i className="gp__tugfoe" style={{ background: `var(--${foe.color})` }} />
          <span className="gp__tugknot" style={{ insetInlineStart: `${mine * 100}%` }} />
        </div>
        <p className="gp__gap">{gap === 0 ? 'תיקו! הדיווח הבא מכריע' : leading ? <>אנחנו מקדימים ב-<b>{count(gap, 'נקודה אחת', 'נקודות')}</b>. לא מרפים!</> : <>{gap === 0 ? 'חסרה' : 'חסרות'} לנו <b>{count(gap + 1, 'נקודה אחת', 'נקודות')}</b> לעקיפה</>}</p>
      </div>
    </section>
  )
}

import { useMemo } from 'react'
import { Award, Gift, Pause, Play, RotateCcw, Users, CheckCircle2, Target, TrendingUp } from 'lucide-react'
import { Button } from '../../components/ui/Button'
import { useCampaignSimulation } from '../../features/simulation/useCampaignSimulation'
import { demoCampaign, demoParticipants, demoSeedCompleted, demoSeedScores, demoTasks } from '../../mocks/demoCampaign'
import { Avatar, Countdown, FeedItem, GoalBar, Leaderboard, n } from '../../components/campaign/widgets'
import './demo.css'

export function LiveDemo() {
  const sim = useCampaignSimulation({
    campaign: demoCampaign,
    participants: demoParticipants,
    tasks: demoTasks,
    seedScores: demoSeedScores,
    seedCompleted: demoSeedCompleted,
    intervalMs: 950,
    feedSize: 5,
  })

  const pointsToday = useMemo(() => sim.rows.reduce((a, r) => a + r.delta, 0), [sim.rows])
  const active = 36 + new Set(sim.feed.map((f) => f.participantId)).size + Math.min(sim.ticks, 9)
  const surprise = sim.feed.find((f) => f.kind === 'surprise' && Date.now() - f.at < 4200)
  const started = sim.ticks > 0 || sim.running

  return (
    <section className="demo on-ink" id="demo" aria-labelledby="demo-title">
      <svg className="demo__arc" viewBox="0 0 1440 120" preserveAspectRatio="none" aria-hidden="true">
        <path d="M0 0H1440V120C1080 20 360 20 0 120Z" fill="var(--paper)" />
      </svg>
      <div className="container">
        <div className="demo__head">
          <h2 id="demo-title" className="h2 rv" style={{ ['--i' as string]: 1 }}>
            לא עוד טופס משימות.
            <b>
              מבצע שכולם רוצים להשתתף בו<span className="spark">.</span>
            </b>
          </h2>
          <p className="demo__lead rv" style={{ ['--i' as string]: 2 }}>
            כל משימה שהושלמה מקדמת את כולם לעבר מטרה גדולה. השעון מתקתק, הקבוצות מתקדמות, הדירוגים משתנים והפתעות מחכות למשתתפים. כל אחד רואה איך המעשה שלו הופך לחלק ממשהו גדול יותר. לחצו כדי להפעיל הדמיה.
          </p>
          <div className="demo__controls rv" style={{ ['--i' as string]: 3 }}>
            <Button size="lg" onClick={sim.toggle} iconStart={sim.running ? <Pause /> : <Play />} ariaPressed={sim.running}>
              {sim.running ? 'השהיית ההדמיה' : started ? 'המשך הדמיה' : 'החיו את הקמפיין'}
            </Button>
            {started && (
              <Button size="lg" variant="ghost-light" onClick={() => { sim.pause(); sim.reset() }} iconStart={<RotateCcw />}>
                איפוס
              </Button>
            )}
          </div>
        </div>

        <div className="rv" style={{ ['--i' as string]: 2 }}>
        <div className={`browser ${sim.running ? 'is-live' : ''}`}>
          <div className="browser__bar" aria-hidden="true">
            <span className="browser__dots">
              <i /> <i /> <i />
            </span>
            <span className="browser__url">דף הקמפיין שלכם · קישור לשיתוף</span>
            <span />
          </div>

          <div className="simbar" role="status">
            <span className="demo-badge">
              <span className="demo-badge__dot" />
              מצב הדמיה
            </span>
            <span>משתתפים ונתונים לדוגמה בלבד. אין כאן פעילות אמיתית.</span>
          </div>

          <div className="cp">
            <header className="cp__head">
              <div>
                <p className="cp__org">{demoCampaign.orgName}</p>
                <p className="cp__title">{demoCampaign.title}</p>
                <p className="cp__sub">ארבע קבוצות, יעד אחד: 2,000 מעשים טובים עד סוף החודש.</p>
              </div>
              <div className="cp__timer">
                <p className="cp__timer-l">נשארו</p>
                <Countdown tone="ink" />
              </div>
            </header>

            <div className="cp__kpis">
              <div className="kpi">
                <span className="kpi__ic" style={{ ['--c' as string]: 'var(--sky)' }}><Users /></span>
                <span className="kpi__v num">{active}</span>
                <span className="kpi__l">פעילים עכשיו</span>
              </div>
              <div className="kpi">
                <span className="kpi__ic" style={{ ['--c' as string]: 'var(--mint)' }}><CheckCircle2 /></span>
                <span className="kpi__v num">{n(sim.completed)}</span>
                <span className="kpi__l">מעשים שהושלמו</span>
              </div>
              <div className="kpi">
                <span className="kpi__ic" style={{ ['--c' as string]: 'var(--spark)' }}><TrendingUp /></span>
                <span className="kpi__v num">+{n(pointsToday)}</span>
                <span className="kpi__l">נקודות בהדמיה</span>
              </div>
              <div className="kpi kpi--goal">
                <span className="kpi__ic" style={{ ['--c' as string]: 'var(--sun)' }}><Target /></span>
                <GoalBar value={sim.completed} goal={sim.goal} label="מעשים" />
              </div>
            </div>

            <div className="cp__cols">
              <div className="cp__panel cp__panel--lb">
                <p className="cp__ph">דירוג קבוצות</p>
                <Leaderboard rows={sim.rows} rowH={62} lastGroup={sim.lastGroup} />
              </div>

              <div className="cp__panel cp__panel--feed">
                <p className="cp__ph">
                  פעילות אחרונה
                  {sim.running && <span className="cp__live">חי</span>}
                </p>
                <ul className="feed" aria-live="polite" aria-relevant="additions">
                  {sim.feed.length === 0 && (
                    <li className="feed__empty">
                      <span>
                        לחצו על <b>החיו את הקמפיין</b> וצפו בפעילות שנכנסת.
                      </span>
                    </li>
                  )}
                  {sim.feed.map((ev) => (
                    <FeedItem key={ev.id} ev={ev} participant={sim.participantById[ev.participantId]} group={sim.groupById[ev.groupId]} />
                  ))}
                </ul>
              </div>

              <div className="cp__panel cp__panel--fame">
                <p className="cp__ph">
                  <Award aria-hidden="true" /> מובילי ההדמיה
                </p>
                <ol className="fame">
                  {[0, 1, 2].map((i) => {
                    const p = sim.topPeople[i]
                    const g = p ? sim.groupById[p.groupId] : null
                    return (
                      <li key={i} className={`fame__row ${p ? '' : 'is-empty'}`}>
                        <span className="fame__place num">{i + 1}</span>
                        {p && g ? (
                          <>
                            <Avatar name={p.displayName} color={g.color} size={36} />
                            <span className="fame__name">
                              {p.displayName}
                              <small>{g.name}</small>
                            </span>
                            <span className="fame__pts num">{p.points}</span>
                          </>
                        ) : (
                          <span className="fame__wait">ממתין למשימה הראשונה</span>
                        )}
                      </li>
                    )
                  })}
                </ol>
              </div>
            </div>
          </div>

          {surprise && (
            <div className="toast" key={surprise.id} role="status">
              <span className="toast__ic"><Gift /></span>
              <span>
                <b>הפתעה נפתחה</b>
                <small>{sim.participantById[surprise.participantId]?.displayName} קיבל בונוס כפול</small>
              </span>
            </div>
          )}
        </div>
        </div>
      </div>
    </section>
  )
}

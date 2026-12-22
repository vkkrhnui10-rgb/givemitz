/** The report of one run: who played, which question was hard, and every player's points. Opens from the list and from the end of a game. */
import { useEffect, useState } from 'react'
import type { QuizApi, RunSummary } from '../../api/quiz'
import type { Campaign } from '../../domain/app'
import { Banner, Btn, Modal, Skel } from '../../components/ui/kit'
import { downloadCsv, toCsv } from '../../lib/csv'
import type { RunReport } from './engine'
import { quizErr } from './text'
import './report.css'

export function QuizReport({ qa, c, run, onClose }: { qa: QuizApi; c: Campaign; run: Pick<RunSummary, 'runId' | 'title' | 'createdAt' | 'practice'>; onClose: () => void }) {
  const [r, setR] = useState<RunReport | null>(null)
  const [err, setErr] = useState('')
  useEffect(() => { qa.report(c.id, run.runId).then(setR, (e) => setErr(quizErr(e))) }, [qa, c.id, run.runId])
  const csv = () => {
    if (!r) return
    downloadCsv(`${run.title}-תוצאות.csv`, toCsv(['מקום', 'שם', 'ניקוד', 'נכונות', 'ענה', 'נקודות לקמפיין'], r.standings.map((s, i) => [s.rank, s.name, s.score, s.correct, s.answered, r.awards[i]?.points ?? 0])))
  }
  const hardest = r ? r.questions.filter((q) => !q.voided).slice().sort((a, b) => a.correctPct - b.correctPct)[0] : null
  return (
    <Modal open onClose={onClose} title={`דוח: ${run.title}`} sub={`${new Date(run.createdAt).toLocaleString('he-IL')}${run.practice ? ' · התנסות' : ''}`} width={860}
      foot={<><Btn onClick={csv} disabled={!r}>⬇ ייצוא ל-CSV (נפתח באקסל)</Btn><Btn variant="ghost" onClick={onClose}>סגירה</Btn></>}>
      {err ? <Banner tone="danger">{err}</Banner> : !r ? <Skel h={200} /> : (
        <div className="qrep">
          <div className="qrep__kpis">
            <div><b className="num">{r.players}</b><small>משתתפים</small></div>
            <div><b className="num">{r.active}</b><small>ענו לפחות פעם</small></div>
            <div><b className="num">{r.finished}</b><small>ענו על הכול</small></div>
            <div><b className="num">{r.awards.reduce((s, a) => s + a.points, 0)}</b><small>נקודות לקמפיין</small></div>
          </div>
          {hardest && <p>השאלה הקשה ביותר: <b>{hardest.text}</b> ({hardest.correctPct}% ענו נכון)</p>}
          <h4>שאלה אחר שאלה</h4>
          <table className="qrep__t"><thead><tr><th>#</th><th>שאלה</th><th>ענו</th><th>נכון</th></tr></thead>
            <tbody>{r.questions.map((q, i) => <tr key={i}><td className="num">{i + 1}</td><td>{q.text}{q.voided ? ' (בוטלה)' : ''}</td><td className="num">{q.answeredPct}%</td><td className="num"><span className="qrep__bar"><i style={{ width: `${q.correctPct}%` }} /></span>{q.correctPct}%</td></tr>)}</tbody>
          </table>
          {r.teams && <><h4>קבוצות</h4><ol>{r.teams.map((t) => <li key={t.teamId}>{c.groups.find((g) => g.id === t.teamId)?.name ?? t.teamId}: <b className="num">{t.score}</b></li>)}</ol></>}
          <h4>דירוג</h4>
          <ol className="qrep__rank">{r.standings.slice(0, 100).map((s, i) => <li key={s.playerId}><span className="num">{s.rank}</span><span>{s.name}</span><b className="num">{s.score.toLocaleString('he-IL')}</b><small>{s.correct} נכונות · +{r.awards[i]?.points ?? 0} לקמפיין</small></li>)}</ol>
        </div>
      )}
    </Modal>
  )
}

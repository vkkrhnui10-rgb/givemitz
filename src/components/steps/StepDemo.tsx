/**
 * "How it works" shown, not photographed: three small scenes with large words. You choose what counts, the link goes out and somebody
 * taps done, the report is approved and the number climbs. Each loops by itself; with reduced motion it stands in its final state.
 */
import { Check, Send } from 'lucide-react'
import './step-demo.css'

export interface StepWords { pick: [string, string, string]; msg: string; done: string; rows: [string, string]; total: [number, number]; unit: string }
export const STEP_WORDS: StepWords = { pick: ['מעשים טובים', 'לימוד', 'תהילים'], msg: 'המבצע שלנו התחיל! נכנסים מכאן', done: 'עזרתי בבית', rows: ['נועה · עזרתי בבית', 'איתי · דף משניות'], total: [196, 231], unit: 'נקודות לקבוצה' }

export function StepDemo({ step, words = STEP_WORDS }: { step: 0 | 1 | 2; words?: StepWords }) {
  return (
    <div className={`sdm sdm--${step + 1}`} aria-hidden="true">
      {step === 0 && <>
        <b className="sdm__q">על מה צוברים?</b>
        <ul>{words.pick.map((x, i) => <li key={x} style={{ ['--i' as string]: i }}><span><Check /></span>{x}</li>)}</ul>
      </>}
      {step === 1 && <>
        <p className="sdm__wa">{words.msg}<i><Send />קישור לקמפיין</i></p>
        <p className="sdm__do"><span>{words.done}</span><b><Check />עשיתי!</b></p>
        <em className="num">+20</em>
      </>}
      {step === 2 && <>
        <ul>{words.rows.map((x, i) => <li key={x} style={{ ['--i' as string]: i }}>{x}<span><Check /></span></li>)}</ul>
        <p className="sdm__sum"><b className="num"><s>{words.total[0]}</s><s>{words.total[1]}</s></b><span>{words.unit}</span></p>
        <i className="sdm__bar"><u /></i>
      </>}
    </div>
  )
}

import { describe, expect, it } from 'vitest'
import { dailyChallengeWarning } from '../src/domain/dailyChallenge'
import { PRESETS } from '../src/domain/presets'

/** "יום בחיי קמפיין" (סבב 2): האתגר היומי מתחלף רק בין משימות מיוחדות. עם משימה מיוחדת אחת הוא אותה משימה בכל יום. */
const t = (title: string, special: boolean, repeat: 'once' | 'daily' | 'unlimited' = 'daily', active = true) => ({ title, special, repeat, active })

describe('dailyChallengeWarning', () => {
  it('two special tasks or more: no warning, the challenge rotates', () => {
    expect(dailyChallengeWarning([t('א', true), t('ב', true), t('ג', false)])).toBeNull()
  })
  it('one special task: says it stays the same every day, and that a once-only task can be reported once', () => {
    const w = dailyChallengeWarning([t('משימה שבטית', true, 'once'), t('מעשה טוב', false)])!
    expect(w).toContain('"משימה שבטית"')
    expect(w).toContain('בכל יום')
    expect(w).toContain('רק פעם אחת')
    expect(dailyChallengeWarning([t('פרק תהילים', true, 'daily')])).not.toContain('רק פעם אחת')
  })
  it('an inactive special task does not count, and none at all says how to add one', () => {
    expect(dailyChallengeWarning([t('א', true, 'daily', false), t('ב', true)])).toContain('"ב"')
    expect(dailyChallengeWarning([t('א', false)])).toContain('עוד אין משימה מיוחדת')
  })
  it('the youth-movement model "מלחמת השבטים" (what a branch gets from the wizard) has a challenge that changes', () => {
    const tribes = PRESETS.find((p) => p.id === 'tribes')!
    expect(dailyChallengeWarning(tribes.tasks.map((x) => ({ title: x.title, special: !!x.special, repeat: x.repeat ?? 'daily', active: true })))).toBeNull()
  })
})

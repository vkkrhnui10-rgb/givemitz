// @vitest-environment jsdom
/** The check of all the features, 31.12: a waiting report and a live quiz, report hours, the free text about classes, automations, the first missions. */
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { describe, expect, it, vi } from 'vitest'
import { api } from '../src/api'
import type { Campaign, Task } from '../src/domain/app'
import { inHours } from '../src/domain/modules'
import { useParticipant } from '../src/features/participant/useParticipant'
import { analyze } from '../src/features/generator/analyze'
import { describe as say } from '../src/features/ops/labels'
import { PRESETS } from '../src/domain/presets'
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

describe('the feature check', () => {
  it('a person with a waiting report enters a live quiz: the quiz knows the campaign without its missions, and does not fall', async () => {
    const c = { id: 'demo', slug: 'demo', name: 'x', demo: true } as Campaign
    localStorage.setItem('givemitz:device:demo', JSON.stringify({ profiles: [{ id: 'p1', name: 'נועה', color: 'sky', restoreCode: 'A' }], activeId: 'p1' }))
    vi.spyOn(api.reports, 'forProfile').mockResolvedValue([{ id: 'r', campaignId: 'demo', taskId: 't', profileId: 'p1', profileName: 'נועה', createdAt: 1, status: 'pending', points: 0 }])
    let mine = -1
    const Probe = () => { mine = useParticipant(c).mine.length; return null }
    const host = document.createElement('div'), root = createRoot(host)
    await act(async () => { root.render(<Probe />) })
    await act(async () => { await new Promise((r) => setTimeout(r, 60)) })
    expect(mine).toBeGreaterThanOrEqual(1)
    act(() => root.unmount())
  })
  it('report hours, Israel time, also over midnight', () => {
    const t = (from: string, to: string) => ({ hours: { from, to } }) as Task
    const at = Date.parse('2026-12-31T06:30:00Z') // 08:30 in Israel
    expect([inHours(t('08:00', '14:00'), at), inHours(t('09:00', '14:00'), at), inHours(t('22:00', '09:00'), at), inHours({} as Task, at)]).toEqual([true, false, true, true])
  })
  it('"classes 7 to 10" are those classes', () => {
    expect(analyze('4 כיתות ז עד י, מעשים טובים לשבוע', '2026-12-31').groupNames).toEqual(['כיתה ז׳', 'כיתה ח׳', 'כיתה ט׳', 'כיתה י׳'])
  })
  it('a new automation never says "undefined"', () => {
    for (const action of ['show_banner', 'publish_message', 'grant_bonus'] as const) expect(say({ trigger: 'campaign_start', triggerParams: {}, action, actionParams: {} })).not.toContain('undefined')
  })
  it('"a bit of everything" has nothing of a branch in it', () => {
    expect(JSON.stringify(PRESETS.find((p) => p.id === 'mixed'))).not.toMatch(/שבט|סניף/)
  })
})

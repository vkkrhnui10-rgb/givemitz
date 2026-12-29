/** What a visitor typed on an audience page reaches the wizard: the draft, and the city form's way back after signing in. */
import { afterEach, describe, expect, it } from 'vitest'
import { AFTER_LOGIN_KEY, afterLogin } from '../src/lib/afterLogin'
import { DRAFT_KEY, seedWizard } from '../src/lib/seedWizard'

afterEach(() => { localStorage.clear(); sessionStorage.clear() })
const draft = () => JSON.parse(localStorage.getItem(DRAFT_KEY)!)

describe('seedWizard', () => {
  it('keeps the name and the typed groups, without empty ones', () => {
    seedWizard({ orgKind: 'youth', name: ' המבצע של סניף אריאל ', groups: ['אורות', '  ', 'ניצנים'] })
    expect(draft()).toMatchObject({ fromPage: true, orgKind: 'youth', name: 'המבצע של סניף אריאל', competition: 'group' })
    expect(draft().groups.map((g: { name: string }) => g.name)).toEqual(['אורות', 'ניצנים'])
  })
  it('one group is no competition: the wizard offers its own', () => {
    seedWizard({ orgKind: 'youth', groups: ['אורות'] })
    expect(draft().groups).toBeUndefined()
  })
  it('one day of good deeds: focus and 24 hours', () => {
    seedWizard({ orgKind: 'nonprofit', focus: 'goodday', hours: 24, competition: 'none' })
    expect(draft()).toMatchObject({ focus: 'goodday', durationHours: 24, competition: 'none' })
  })
})
it('signing in returns to the filled city form, and still never to another site', () => {
  sessionStorage.setItem(AFTER_LOGIN_KEY, '#/city?new=1'); expect(afterLogin()).toBe('#/city?new=1')
  for (const bad of ['#/city?new=1&x=//evil', 'https://evil.example', '#/city?next=https://evil.example']) { sessionStorage.setItem(AFTER_LOGIN_KEY, bad); expect(afterLogin()).toBeNull() }
})

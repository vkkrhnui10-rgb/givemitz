/** The font list under the font's name in the top bar. */
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'
import { BUNDLED_FONTS } from '../src/domain/studioFonts'
import type { ProText } from '../src/domain/studio'
import { FontPicker } from '../src/pages/dashboard/studio/FontPicker'
import { TextBar } from '../src/pages/dashboard/studio/TextTools'

it('opens under the name, picks without moving the rows, and closes by Escape or a press outside', async () => {
  ;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true
  const onPick = vi.fn(), noop = () => {}
  const line = { id: 'a', kind: 'text', align: 'right', weight: 400 } as unknown as ProText
  const el = document.createElement('div'); document.body.append(el)
  const root = createRoot(el)
  await act(async () => { root.render(<TextBar l={line} size={80} onSize={noop} fontName="Heebo" family="Heebo" color="#fff" weights={[]} set={noop} onColor={noop} onEffects={noop}
    fontMenu={<FontPicker names fonts={BUNDLED_FONTS.slice(0, 6)} value={null} sample="" onPick={onPick} onPeek={noop} />} />) })
  const list = () => el.querySelector('[role="dialog"]')
  const button = el.querySelector<HTMLButtonElement>('.tb__font')!
  expect(list()).toBeNull()
  await act(async () => { button.click() })
  const rows = list()!.querySelectorAll<HTMLButtonElement>('.fp__row')
  expect(rows[0].querySelector('em')!.textContent).toBe('Heebo')
  await act(async () => { rows[1].click() })
  expect(onPick).toHaveBeenCalledTimes(1)
  expect(list()!.querySelector('[aria-label="בשימוש לאחרונה"]')).toBeNull()
  await act(async () => { document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })) })
  expect(list()).toBeNull()
  await act(async () => { button.click() })
  expect(list()).toBeTruthy()
  await act(async () => { document.body.dispatchEvent(new Event('pointerdown', { bubbles: true })) })
  expect(list()).toBeNull()
  await act(async () => { root.unmount() })
})

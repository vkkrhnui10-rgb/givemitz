import { expect, test } from '../fixtures'
import { activate, createCampaign } from '../flows'

// קמפיין שהסתיים בלי שנספר בו כלום: סיום מכובד, בלי 0 ענק ובלי לדרג אפסים.
test('סיום של קמפיין בלי פעילות', async ({ page, health }) => {
  test.setTimeout(150_000)
  const { dashboard, campaign } = await createCampaign(page, health)
  await activate(page, dashboard)
  await page.goto(dashboard.replace(/\/?$/, '/settings/publish'))
  await page.getByRole('button', { name: 'סיום', exact: true }).click()
  const box = page.getByRole('dialog')
  await box.getByRole('textbox').fill((await page.getByRole('heading', { level: 1 }).first().innerText()).trim())
  await box.getByRole('button', { name: 'כן, לסיים' }).click()
  await expect(box).toBeHidden()
  await page.goto('/#/')
  await page.goto(campaign)
  await expect(page.getByText('הקמפיין הסתיים לפני שנספרו בו משימות.')).toBeVisible()
  await expect(page.locator('.res__big')).toHaveCount(0)
  await expect(page.getByText('הדירוג הסופי')).toHaveCount(0)
  await expect(page.locator('.cp__resnums')).toHaveCount(0)
})

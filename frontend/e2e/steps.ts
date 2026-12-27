import { expect, test, type Locator, type Page } from '@playwright/test'

export const field = (page: Page) => page.getByRole('combobox')
export const next = (page: Page) => page.locator('main footer .button-primary')
export const isAt = (page: Page, screen: string) => expect(page).toHaveURL(new RegExp(`#/${screen}$`))
/** A small phone with every bar of the browser, or a small laptop. */
export const smallScreen = (isMobile: boolean) =>
  isMobile ? { width: 360, height: 616 } : { width: 1366, height: 625 }

/** Takes a look at the screen. A press that comes sooner would count as the second one of a double press. */
export const look = (page: Page) => page.waitForTimeout(450)

export async function pick(page: Page, title: string) {
  await field(page).fill(title)
  await page.getByRole('option', { name: title }).click()
}

/**
 * Presses a point of the screen, like a finger. Unlike `click`, it does not try again when the page
 * moves under it.
 */
export async function press(page: Page, target: Locator, times = 1) {
  // Also waits until the button stands still.
  await target.scrollIntoViewIfNeeded()
  const box = await target.boundingBox()
  if (!box) throw new Error('Nothing to press.')
  const point = [box.x + box.width / 2, box.y + box.height / 2] as const
  for (let count = 0; count < times; count += 1) {
    if (count) await page.waitForTimeout(130)
    if (test.info().project.use.hasTouch) await page.touchscreen.tap(...point)
    else await page.mouse.click(...point, { delay: 60 })
  }
}

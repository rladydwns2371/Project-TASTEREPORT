import { expect, test, type Page } from '@playwright/test'
import axe from 'axe-core'
import { fakeApi, MOVIE_ANSWERS, MUSIC_ANSWERS, openWith } from './fakeApi'

async function expectNoViolations(page: Page) {
  // Colours are only final once the entrance animations have ended.
  await page.evaluate(() => {
    const entrances = document
      .getAnimations()
      .filter((animation) => animation.effect?.getComputedTiming().endTime !== Infinity)
    return Promise.allSettled(entrances.map((animation) => animation.finished)).then(() => undefined)
  })
  await page.evaluate(axe.source)
  const violations = await page.evaluate(async () => {
    const { axe } = window as unknown as { axe: typeof import('axe-core') }
    const result = await axe.run(document)
    return result.violations.map((rule) => `${rule.id}: ${rule.nodes.map((node) => node.target).join(', ')}`)
  })
  expect(violations).toEqual([])
}

test('home and questions', async ({ page }) => {
  await fakeApi(page)
  await page.goto('/')
  await expectNoViolations(page)

  await openWith(page, 'movie', {}, 'question/1')
  await expectNoViolations(page)

  await openWith(page, 'movie', MOVIE_ANSWERS, 'question/7')
  await page.getByRole('combobox').fill('기생')
  await page.getByRole('option', { name: '기생충' }).waitFor()
  await expectNoViolations(page)

  await openWith(page, 'music', MUSIC_ANSWERS, 'question/5')
  await expectNoViolations(page)
})

test('review, analysis and report', async ({ page }) => {
  await fakeApi(page, { delay: 2500 })
  await openWith(page, 'movie', MOVIE_ANSWERS, 'review')
  await expectNoViolations(page)

  await page.getByRole('button', { name: '내 취향 분석하기' }).click()
  await expect(page).toHaveURL(/analyzing$/)
  await expectNoViolations(page)

  await expect(page.getByRole('heading', { name: '컨택트' })).toBeVisible()
  await expectNoViolations(page)
})

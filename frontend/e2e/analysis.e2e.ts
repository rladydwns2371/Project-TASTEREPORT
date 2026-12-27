import { expect, test } from '@playwright/test'
import { fakeApi, MOVIE_ANSWERS, openWith } from './fakeApi'
import { isAt, look, smallScreen } from './steps'

test('Back stops a running analysis', async ({ page }) => {
  await fakeApi(page, { delay: 1200 })
  await openWith(page, 'movie', MOVIE_ANSWERS, 'review')
  await page.getByRole('button', { name: '내 취향 분석하기' }).click()
  await isAt(page, 'movie/analyzing')
  await page.goBack()
  await isAt(page, 'movie/review')
  await page.waitForTimeout(1500)
  await isAt(page, 'movie/review')
})

test('an analysis can be stopped without scrolling', async ({ page, isMobile }) => {
  await fakeApi(page, { delay: 5000 })
  await page.setViewportSize(smallScreen(isMobile))
  await openWith(page, 'movie', MOVIE_ANSWERS, 'review')
  await page.getByRole('button', { name: '내 취향 분석하기' }).click()
  const stop = page.getByRole('button', { name: '멈추고 답변으로 돌아가기' })
  await expect(stop).toBeInViewport({ ratio: 1 })
  await look(page)
  await stop.click()
  await isAt(page, 'movie/review')
})

test('no press of Back is lost after an analysis', async ({ page }) => {
  await fakeApi(page, { isRuleBased: true })
  await openWith(page, 'movie', MOVIE_ANSWERS, 'question/11')
  await page.getByRole('button', { name: '답변 확인하기' }).click()
  await isAt(page, 'movie/review')

  await look(page)
  await page.getByRole('button', { name: '내 취향 분석하기' }).click()
  await page.getByRole('button', { name: '멈추고 답변으로 돌아가기' }).click()
  await isAt(page, 'movie/review')
  await page.goBack()
  await isAt(page, 'movie/question/11')
  await page.goForward()
  await isAt(page, 'movie/review')

  await look(page)
  await page.getByRole('button', { name: '내 취향 분석하기' }).click()
  await isAt(page, 'movie/report')
  await look(page)
  await page.getByRole('button', { name: 'AI로 다시 분석' }).click()
  await isAt(page, 'movie/analyzing')
  await isAt(page, 'movie/report')
  await expect(page.getByRole('heading', { name: '컨택트' })).toBeVisible()
  expect(await page.evaluate(() => window.scrollY)).toBe(0)
  await page.goBack()
  await isAt(page, 'movie/review')
})

test('the recommendations come after all when a second analysis is stopped', async ({ page }) => {
  await fakeApi(page, { isRuleBased: true, picksDelay: 2500 })
  await openWith(page, 'movie', MOVIE_ANSWERS, 'review')
  await page.getByRole('button', { name: '내 취향 분석하기' }).click()
  await isAt(page, 'movie/report')
  await page.getByRole('button', { name: 'AI로 다시 분석' }).click()
  await isAt(page, 'movie/analyzing')
  await page.goBack()
  await isAt(page, 'movie/report')
  await expect(page.getByRole('heading', { name: '컨택트' })).toBeVisible()
})

test('recommendations stay on the screen while more are looked up', async ({ page }) => {
  await fakeApi(page, { picks: 1, picksDelay: 800 })
  await openWith(page, 'movie', MOVIE_ANSWERS, 'review')
  await page.getByRole('button', { name: '내 취향 분석하기' }).click()
  const pick = page.getByRole('heading', { name: '컨택트' })
  await expect(pick).toBeVisible()
  await page.getByRole('button', { name: '추천 다시 받기' }).click()
  await expect(page.getByText('하나씩 확인하고 있어요')).toBeVisible()
  expect(await pick.isVisible()).toBe(true)
})

test('a failed analysis can be tried again', async ({ page }) => {
  await fakeApi(page, { failures: 1 })
  await openWith(page, 'movie', MOVIE_ANSWERS, 'review')
  await page.getByRole('button', { name: '내 취향 분석하기' }).click()
  // Whatever had the focus is gone both times, so the title takes it and screen readers go on there.
  await expect(page.getByRole('heading', { name: '아직 다 읽지 못했어요' })).toBeFocused()
  await expect(page.getByRole('alert')).toBeVisible()
  await page.getByRole('button', { name: '다시 분석하기' }).click()
  await expect(page.getByRole('heading', { name: '취향의 모양을 찾고 있어요.' })).toBeFocused()
  await isAt(page, 'movie/report')
})

test('a card that cannot be drawn again stays as it was', async ({ page }) => {
  await fakeApi(page, { picksDelay: 3000 })
  await openWith(page, 'movie', MOVIE_ANSWERS, 'review')
  await page.getByRole('button', { name: '내 취향 분석하기' }).click()
  const card = page.getByRole('link', { name: '이미지 저장' })
  await expect(card).toBeVisible()
  // The browser can run out of memory for the second picture, the one with the recommendations.
  await page.evaluate(() => {
    HTMLCanvasElement.prototype.toBlob = (done) => done(null)
  })
  await expect(page.getByRole('heading', { name: '컨택트' })).toBeVisible()
  await page.waitForTimeout(700)
  await expect(card).toBeVisible()
})

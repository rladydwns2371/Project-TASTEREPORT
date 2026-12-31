import { expect, test, type Page } from '@playwright/test'
import axe from 'axe-core'
import { fakeApi, MOVIE_ANSWERS, MUSIC_ANSWERS, openWith } from './fakeApi'
import { smallScreen } from './steps'

async function expectNoViolations(page: Page) {
  // The page counts as loaded before React has drawn anything.
  await page.getByRole('heading', { level: 1 }).waitFor()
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

test('the page about the results', async ({ page }) => {
  await fakeApi(page)
  await page.goto('/')
  await page.getByRole('link', { name: '소개와 결과 읽는 법' }).click()
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('내 취향 성적표, 이렇게 읽어요')
  await expectNoViolations(page)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)

  // The pictures come from their own files, which nothing else would miss.
  for (const card of await page.locator('.cards img').all()) {
    await expect(card).toHaveJSProperty('naturalWidth', 720)
  }

  await page.getByRole('link', { name: '영화 취향 보기' }).click()
  await expect(page.getByRole('heading', { level: 1 })).toContainText('좋아하는 영화 장르')
})

test('the page about the results needs no script', async ({ browser }) => {
  const context = await browser.newContext({ javaScriptEnabled: false })
  const page = await context.newPage()
  const response = await page.goto('/about.html')
  expect(response?.status()).toBe(200)
  await expect(page.getByRole('heading', { name: '음악 취향 나이' })).toBeVisible()
  await context.close()
})

for (const [theme, name, firstQuestion] of [
  ['movie', '영화', '좋아하는 영화 장르'],
  ['music', '음악', '어떤 장르의 음악'],
] as const) {
  test(`the ${theme} page has its own address and starts the questions`, async ({ page }) => {
    await fakeApi(page)
    await page.goto('/')
    await page.getByRole('link', { name: `${name} 테스트 소개` }).click()
    await expect(page).toHaveURL(new RegExp(`/${theme}$`))
    await expect(page).toHaveTitle(`${name} 취향 테스트 · Taste Report`)
    await expectNoViolations(page)
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    await expect(page.locator('.cards img')).toHaveJSProperty('naturalWidth', 720)

    await page.getByRole('link', { name: `${name} 취향 보기` }).click()
    await expect(page.getByRole('heading', { level: 1 })).toContainText(firstQuestion)
  })

  test(`the ${theme} page needs no script`, async ({ browser }) => {
    const context = await browser.newContext({ javaScriptEnabled: false })
    const page = await context.newPage()
    const response = await page.goto(`/${theme}`)
    expect(response?.status()).toBe(200)
    await expect(page.getByRole('heading', { level: 1 })).toContainText(`${name} 취향 테스트`)
    await context.close()
  })
}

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

test('the focus never ends up behind the buttons at the bottom', async ({ page, isMobile }) => {
  await fakeApi(page)
  await page.setViewportSize(smallScreen(isMobile))
  const hiddenFocus = () =>
    page.evaluate(() => {
      const focused = document.activeElement
      if (!focused || focused === document.body) return null
      const target = focused.closest('label') ?? focused
      const { left, top, width, height } = target.getBoundingClientRect()
      const parts = [0.1, 0.5, 0.9]
      const isSeen = parts.some((x) =>
        parts.some((y) => target.contains(document.elementFromPoint(left + width * x, top + height * y))),
      )
      return isSeen ? null : target.textContent
    })
  const walk = async (screen: string) => {
    await page.getByRole('heading', { level: 1 }).waitFor()
    for (let step = 0; step < 40; step += 1) {
      await page.keyboard.press('Tab')
      await expect.poll(hiddenFocus, { message: screen }).toBeNull()
    }
  }

  await openWith(page, 'movie', MOVIE_ANSWERS, 'question/1')
  await walk('question')
  await openWith(page, 'movie', MOVIE_ANSWERS, 'review')
  await walk('review')
  await page.getByRole('button', { name: '내 취향 분석하기' }).click()
  await expect(page.getByRole('heading', { name: '컨택트' })).toBeVisible()
  await walk('report')
})

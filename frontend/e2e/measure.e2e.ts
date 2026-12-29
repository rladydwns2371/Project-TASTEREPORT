import { devices, expect, test, type Page } from '@playwright/test'
import { fakeApi, MOVIE_ANSWERS, openWith } from './fakeApi'
import { isAt, look, next, pick } from './steps'

type Sent = { event: string; distinct_id: string; properties: Record<string, unknown> }

async function listen(page: Page): Promise<Sent[]> {
  const sent: Sent[] = []
  await page.route('**/measured/**', async (route) => {
    sent.push(route.request().postDataJSON() as Sent)
    await route.fulfill({ status: 200, json: { status: 'Ok' } })
  })
  return sent
}

test('what visitors do is counted, and nothing they say is sent', async ({ page }) => {
  await fakeApi(page)
  const sent = await listen(page)
  await page.goto('/?utm_source=instagram&utm_medium=bio&utm_content=r01-score')
  await page.getByRole('link', { name: /영화 취향/ }).click()
  await page.getByText('SF', { exact: true }).click()
  await next(page).click()
  await pick(page, '인터스텔라')
  await next(page).click()
  await page.getByRole('textbox').fill('아빠와 딸의 이야기라서요.')
  await look(page)
  await next(page).click()
  await page.getByRole('combobox').fill('없는 영화 제목')
  await page.getByRole('button', { name: /적은 그대로 답하기/ }).click()
  await next(page).click()
  await isAt(page, 'movie/question/5')

  await openWith(page, 'movie', MOVIE_ANSWERS, 'review')
  await page.getByRole('button', { name: '내 취향 분석하기' }).click()
  await isAt(page, 'movie/report')
  await expect(page.getByRole('heading', { name: '컨택트' })).toBeVisible()
  await page.getByRole('link', { name: '이미지 저장' }).click()
  await expect.poll(() => sent.map(({ event }) => event)).toContain('card_save')

  expect([...new Set(sent.map(({ event }) => event))]).toEqual([
    'visit',
    'quiz_start',
    'question_done',
    'search_missed',
    'analysis_start',
    'analysis_done',
    'picks_done',
    'card_save',
  ])
  expect(sent.filter(({ event }) => event === 'visit')).toHaveLength(1)
  expect(new Set(sent.map((one) => one.distinct_id)).size).toBe(1)
  for (const { properties } of sent) {
    expect(properties).toMatchObject({ utm_content: 'r01-score', $process_person_profile: false })
  }
  // No Korean at all: titles, searches, written answers and the result are all in Korean.
  expect(JSON.stringify(sent)).not.toMatch(/[가-힣]/)
})

test('a visitor who asks not to be tracked is not counted', async ({ page }) => {
  await fakeApi(page)
  const sent = await listen(page)
  await page.addInitScript(() => Object.defineProperty(navigator, 'doNotTrack', { get: () => '1' }))
  await page.goto('/')
  await page.getByRole('link', { name: /영화 취향/ }).click()
  await page.getByText('SF', { exact: true }).click()
  await next(page).click()
  await isAt(page, 'movie/question/2')
  expect(sent).toEqual([])
})

test('the quiz works when the counter does not', async ({ page }) => {
  await fakeApi(page)
  await page.route('**/measured/**', (route) => route.abort())
  await page.addInitScript(() =>
    Object.defineProperty(window, 'sessionStorage', {
      get: () => {
        throw new DOMException('blocked', 'SecurityError')
      },
    }),
  )
  await page.goto('/')
  await page.getByRole('link', { name: /영화 취향/ }).click()
  await page.getByText('SF', { exact: true }).click()
  await next(page).click()
  await isAt(page, 'movie/question/2')
})

test.describe('inside the Instagram app', () => {
  test.use({ userAgent: `${devices['Pixel 7'].userAgent} Instagram 400.0.0.0 Android` })

  test('saving does not claim more than it knows', async ({ page, isMobile }) => {
    test.skip(!isMobile, 'Wide screens have no tip about pressing the picture.')
    await fakeApi(page)
    const sent = await listen(page)
    await openWith(page, 'movie', MOVIE_ANSWERS, 'review')
    await page.getByRole('button', { name: '내 취향 분석하기' }).click()
    await isAt(page, 'movie/report')
    await expect(page.getByText('저장이 안 되면 이미지를 길게 누르거나 화면을 캡처해 주세요.')).toBeVisible()
    await page.getByRole('link', { name: '이미지 저장' }).click()
    await expect(page.getByText('사진첩에 없으면 화면을 캡처해 주세요')).toBeVisible()
    await expect.poll(() => sent.at(-1)?.properties.in_app).toBe('instagram')
  })
})

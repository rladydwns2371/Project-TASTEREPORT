import { expect, test, type Page } from '@playwright/test'
import { fakeApi, MOVIE_ANSWERS, MUSIC_ANSWERS, openWith } from './fakeApi'

const field = (page: Page) => page.getByRole('combobox')
const next = (page: Page) => page.locator('main footer .button-primary')
const isAt = (page: Page, screen: string) => expect(page).toHaveURL(new RegExp(`#/${screen}$`))

async function pick(page: Page, title: string) {
  await field(page).fill(title)
  await page.getByRole('option', { name: title }).click()
}

/** Touches a point of the screen. Unlike `click`, it does not wait or try again when the page moves. */
async function touch(page: Page, target: ReturnType<Page['locator']>) {
  const box = await target.boundingBox()
  if (!box) throw new Error('Nothing to touch.')
  const point = [box.x + box.width / 2, box.y + box.height / 2] as const
  if (test.info().project.name === 'phone') await page.touchscreen.tap(...point)
  else await page.mouse.click(...point, { delay: 60 })
}

test('a visit from the first question to the saved card', async ({ page }) => {
  await fakeApi(page)
  await page.goto('/')
  await page.getByRole('link', { name: /영화 취향/ }).click()

  await expect(next(page)).toHaveText('하나 이상 골라주세요')
  await page.getByText('SF', { exact: true }).click()
  await next(page).click()
  await pick(page, '인터스텔라')
  await next(page).click()
  await page.getByRole('textbox').fill('아빠와 딸의 이야기라서요.')
  await next(page).click()
  await pick(page, '헤어질 결심')
  await next(page).click()
  await expect(page.getByRole('heading', { level: 1 })).toContainText('SF 장르에는 속하지 않지만')
  for (const number of [5, 6, 7, 8]) {
    await isAt(page, `movie/question/${number}`)
    await page.getByRole('button', { name: '딱히 없어요' }).click()
  }
  // A film from an earlier answer is offered without a search.
  await page.getByRole('button', { name: '인터스텔라' }).click()
  await next(page).click()
  await expect(next(page)).toHaveText('건너뛰기')
  await next(page).click()
  await next(page).click()

  await isAt(page, 'movie/review')
  await page.getByRole('button', { name: '내 취향 분석하기' }).click()
  await isAt(page, 'movie/report')
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('블랙홀 앞 울보 항해사')
  await expect(page.getByRole('heading', { name: '컨택트' })).toBeVisible()

  const saving = page.waitForEvent('download')
  await page.getByRole('link', { name: '이미지 저장' }).click()
  expect((await saving).suggestedFilename()).toBe('영화-취향-성적표-블랙홀-앞-울보-항해사.png')

  await page.reload()
  await expect(page.getByRole('heading', { name: '컨택트' })).toBeVisible()
})

test('a touch counts while the search field has the focus', async ({ page }) => {
  await fakeApi(page)
  await openWith(page, 'movie', { movie_primary_genre: MOVIE_ANSWERS.movie_primary_genre }, 'question/2')
  await field(page).click()
  await field(page).fill('인터')
  const option = page.getByRole('option', { name: '인터스텔라' })
  await option.waitFor()
  await page.waitForTimeout(500)
  await touch(page, option)
  await expect(next(page)).toHaveText('다음 질문')

  await openWith(page, 'music', MUSIC_ANSWERS, 'question/5')
  await field(page).click()
  await page.waitForTimeout(500)
  await touch(page, page.getByRole('button', { name: 'Ditto 순위 올리기' }))
  await expect(page.locator('main ol li').first()).toContainText('Ditto')
})

test('films can be picked with the keyboard alone', async ({ page, isMobile }) => {
  test.skip(isMobile)
  await fakeApi(page)
  await openWith(page, 'movie', { movie_primary_genre: MOVIE_ANSWERS.movie_primary_genre }, 'question/2')
  await expect(field(page)).toBeFocused()
  await page.keyboard.type('라라')
  await page.getByRole('option', { name: '라라랜드' }).waitFor()
  await page.keyboard.press('Enter')
  await expect(next(page)).toBeFocused()
  await page.keyboard.press('Enter')
  await isAt(page, 'movie/question/3')
})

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

test('a busy catalog does not stop the visit', async ({ page }) => {
  await fakeApi(page, { isBusy: true })
  await openWith(page, 'music', MUSIC_ANSWERS, 'question/2')
  await field(page).fill('잔나비')
  await expect(page.getByRole('alert')).toContainText('초 뒤에 이어서 찾아요')
  await page.getByRole('button', { name: '적은 그대로 답하기' }).click()
  await expect(page.locator('main ol li')).toContainText('잔나비')
  await expect(next(page)).toHaveText('다음 질문')
})

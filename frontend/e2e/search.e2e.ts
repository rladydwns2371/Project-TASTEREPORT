import { expect, test } from '@playwright/test'
import { fakeApi, MOVIE_ANSWERS, MUSIC_ANSWERS, openWith } from './fakeApi'
import { field, next } from './steps'

test('a busy catalog does not stop the visit', async ({ page }) => {
  await fakeApi(page, { isBusy: true })
  await openWith(page, 'music', MUSIC_ANSWERS, 'question/2')
  await field(page).fill('잔나비')
  await expect(page.getByRole('alert')).toContainText('초 뒤에 이어서 찾아요')
  await page.getByRole('button', { name: '적은 그대로 답하기' }).click()
  await expect(page.locator('main ol li')).toContainText('잔나비')
  await expect(next(page)).toHaveText('다음 질문')
})

test('a typed title can be added only once', async ({ page }) => {
  await fakeApi(page)
  await openWith(page, 'music', { music_primary_genre: MUSIC_ANSWERS.music_primary_genre }, 'question/5')
  const useTyped = page.getByRole('button', { name: '적은 그대로 답하기' })
  await field(page).fill('우리 밴드 데모')
  await useTyped.click()
  await expect(page.locator('main ol li')).toHaveCount(1)

  await field(page).fill('우리  밴드 데모')
  await expect(page.getByText('이미 고른 작품만 나왔어요.')).toBeVisible()
  await expect(useTyped).toBeHidden()
})

test('letters that are no syllable end in an empty result, not in an error', async ({ page }) => {
  await fakeApi(page)
  await openWith(page, 'movie', { movie_primary_genre: MOVIE_ANSWERS.movie_primary_genre }, 'question/2')
  await field(page).fill('ㅠㅠ')
  await expect(page.getByText('검색 결과가 없어요. 다른 표기로 적어보세요.')).toBeVisible()
  await page.waitForTimeout(700)
  await expect(page.getByRole('alert')).toBeHidden()
})

test('one syllable is enough to find a song', async ({ page }) => {
  await fakeApi(page)
  await openWith(page, 'music', { music_primary_genre: MUSIC_ANSWERS.music_primary_genre }, 'question/5')
  await field(page).fill('밤')
  await expect(page.getByRole('option', { name: '밤편지' })).toBeVisible()
})

test('the same search is sent again after a while', async ({ page }) => {
  await page.clock.install()
  await fakeApi(page)
  await openWith(page, 'music', { music_primary_genre: MUSIC_ANSWERS.music_primary_genre }, 'question/5')
  let requests = 0
  page.on('request', (request) => {
    if (request.url().includes('/catalog/')) requests += 1
  })
  const search = async () => {
    await field(page).fill('밤편지')
    await page.getByRole('option', { name: '밤편지' }).waitFor()
    await field(page).fill('')
    await page.getByRole('option', { name: '밤편지' }).waitFor({ state: 'hidden' })
  }
  await search()
  await search()
  expect(requests).toBe(1)
  // The first answer may have been incomplete, so it must not stay for the whole visit.
  await page.clock.fastForward(60_000)
  await search()
  expect(requests).toBe(2)
})

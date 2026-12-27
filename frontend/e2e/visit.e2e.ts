import { expect, test, type Locator } from '@playwright/test'
import { fakeApi, MOVIE_ANSWERS, MUSIC_ANSWERS, openWith } from './fakeApi'
import { field, isAt, look, next, pick, press, smallScreen } from './steps'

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
  await look(page)
  await next(page).click()
  await pick(page, '헤어질 결심')
  await next(page).click()
  await expect(page.getByRole('heading', { level: 1 })).toContainText('SF 장르에는 속하지 않지만')
  for (const number of [5, 6, 7, 8]) {
    await isAt(page, `movie/question/${number}`)
    await look(page)
    await page.getByRole('button', { name: '딱히 없어요' }).click()
  }
  // A film from an earlier answer is offered without a search.
  await page.getByRole('button', { name: '인터스텔라' }).click()
  await next(page).click()
  await expect(next(page)).toHaveText('건너뛰기')
  await look(page)
  await next(page).click()
  await look(page)
  await next(page).click()

  await isAt(page, 'movie/review')
  await look(page)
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
  await press(page, option)
  await expect(next(page)).toHaveText('다음 질문')

  await openWith(page, 'music', MUSIC_ANSWERS, 'question/5')
  await field(page).click()
  await page.waitForTimeout(500)
  await press(page, page.getByRole('button', { name: 'Ditto 순위 올리기' }))
  await expect(page.locator('main ol li').first()).toContainText('Ditto')
})

test('two quick presses count as one', async ({ page }) => {
  await fakeApi(page)
  const { movie_primary_genre, movie_life_movie } = MOVIE_ANSWERS
  // Nothing moves the second press away from whatever took the place of the first button.
  const pressTwice = async (target: ReturnType<typeof next>) => {
    await press(page, target, 2)
    await page.waitForTimeout(700)
  }

  await openWith(page, 'movie', {}, 'question/1')
  await pressTwice(page.getByText('SF', { exact: true }))
  await expect(page.getByRole('checkbox', { name: 'SF' })).toBeChecked()

  await openWith(page, 'movie', { movie_primary_genre, movie_life_movie }, 'question/2')
  await pressTwice(next(page))
  await isAt(page, 'movie/question/3')

  await openWith(page, 'movie', { movie_primary_genre, movie_life_movie }, 'question/5')
  await pressTwice(page.getByRole('button', { name: '딱히 없어요' }))
  await isAt(page, 'movie/question/6')

  await openWith(page, 'movie', { movie_primary_genre }, 'question/2')
  await field(page).fill('인터')
  await page.getByRole('option', { name: '인터스텔라' }).waitFor()
  await page.waitForTimeout(500)
  await pressTwice(page.getByRole('option', { name: '인터스텔라' }))
  await expect(next(page)).toHaveText('다음 질문')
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

test('choosing a question in the answer list closes the list', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'Wide screens show the list next to the question.')
  await fakeApi(page)
  await openWith(page, 'movie', MOVIE_ANSWERS, 'question/4')
  const list = page.getByRole('dialog', { name: '내 답변' })
  const openList = async () => {
    await look(page)
    await page.getByRole('button', { name: '내 답변' }).click()
    await expect(list).toBeVisible()
  }

  await openList()
  await list.getByRole('link').nth(1).click()
  await isAt(page, 'movie/question/2')
  await expect(list).toBeHidden()
  await expect(page.getByRole('heading', { level: 1 })).toBeFocused()

  // The question on the screen can be chosen too. The address does not change then.
  await openList()
  await list.locator('[aria-current]').click()
  await expect(list).toBeHidden()

  await openList()
  await page.goBack()
  await isAt(page, 'movie/question/4')
  await expect(list).toBeHidden()
  await page.goForward()
  await isAt(page, 'movie/question/2')
  await expect(list).toBeHidden()

  await openList()
  await list.getByRole('link', { name: '답변 확인' }).click()
  await isAt(page, 'movie/review')
  await expect(page.getByRole('heading', { level: 1 })).toBeFocused()
})

test('a corrected answer leads back to the review', async ({ page }) => {
  await fakeApi(page)
  const answers = { ...MOVIE_ANSWERS, movie_not_for_me: MOVIE_ANSWERS.movie_life_movie }
  await openWith(page, 'movie', answers, 'question/6')
  await page.getByRole('button', { name: '다시 고르기' }).click()
  await look(page)
  await page.getByRole('button', { name: '딱히 없어요' }).click()
  await isAt(page, 'movie/review')

  await openWith(page, 'movie', answers, 'question/3')
  await page.getByRole('textbox').fill('')
  await expect(next(page)).toHaveText('건너뛰고 답변 확인')
  await next(page).click()
  await isAt(page, 'movie/review')
})

test('a long word stays inside the screen', async ({ page }) => {
  await fakeApi(page)
  const text = 'ㅋ'.repeat(60)
  const works = [{ provider: 'manual', id: 'manual:long', type: 'movie', title: '가'.repeat(80) }]
  const answers = {
    ...MOVIE_ANSWERS,
    movie_life_movie: { works },
    movie_life_movie_pitch: { text },
    movie_favorite_character: { works, text },
    movie_memorable_quote: { works, text },
  }
  const cutOff = () =>
    page.evaluate(() =>
      [...document.querySelectorAll('main *')]
        .filter((element) => element.getBoundingClientRect().right > document.documentElement.clientWidth)
        .map((element) => element.outerHTML.slice(0, 60)),
    )
  for (const screen of ['question/2', 'question/3', 'question/7', 'question/8', 'review']) {
    await openWith(page, 'movie', answers, screen)
    await page.getByRole('heading', { level: 1 }).waitFor()
    // A new question slides in from the side, so its parts need a moment.
    await expect.poll(cutOff, { message: screen }).toEqual([])
  }
})

test('every answer is within reach on a small screen', async ({ page, isMobile }) => {
  await fakeApi(page)
  await page.setViewportSize(smallScreen(isMobile))
  // The bar with the buttons always stays at the bottom, in front of whatever reaches down there.
  const roomAboveButtons = () =>
    page.evaluate(() => {
      const box = (element: Element | null) => element?.getBoundingClientRect() ?? new DOMRect()
      const answers = document.querySelectorAll('main :is(button, input, textarea, label):not(footer *)')
      const lowest = Math.max(...Array.from(answers, (answer) => box(answer).bottom))
      return box(document.querySelector('main footer .button-primary')).top - lowest
    })
  const { movie_life_movie, movie_recent_favorite } = MOVIE_ANSWERS
  const visits = [
    { theme: 'movie', count: 11, answers: { movie_life_movie, movie_recent_favorite } },
    { theme: 'music', count: 10, answers: { music_recent_repeat: MUSIC_ANSWERS.music_recent_repeat } },
  ] as const
  for (const { theme, count, answers } of visits) {
    await openWith(page, theme, answers, 'question/1')
    for (let number = 1; number <= count; number += 1) {
      await page.goto(`/#/${theme}/question/${number}`)
      await expect(page).toHaveTitle(new RegExp(`^${number}/${count} `))
      // Until its font is there, the text is taller for a moment.
      await expect.poll(roomAboveButtons, { message: `${theme} ${number}` }).toBeGreaterThanOrEqual(0)
    }
  }
})

test('what a press adds below the answers can be seen', async ({ page, isMobile }) => {
  await fakeApi(page)
  await page.setViewportSize(smallScreen(isMobile))
  const roomAboveButtons = async (part: Locator) => {
    const [box, button] = [await part.boundingBox(), await next(page).boundingBox()]
    return (button?.y ?? 0) - (box ? box.y + box.height : Infinity)
  }

  await openWith(page, 'music', {}, 'question/1')
  for (const name of ['발라드', '팝', '힙합·랩', '록']) await press(page, page.getByText(name, { exact: true }))
  await expect.poll(() => roomAboveButtons(page.getByText('3개까지 고를 수 있어요.'))).toBeGreaterThan(0)

  await openWith(page, 'music', {}, 'question/1')
  await press(page, page.getByText('기타', { exact: true }))
  await expect.poll(() => roomAboveButtons(page.getByRole('textbox'))).toBeGreaterThan(0)
})

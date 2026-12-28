import type { Page } from '@playwright/test'

const FILMS = [
  { id: 'Q13417189', title: '인터스텔라', original: 'Interstellar', director: '크리스토퍼 놀런', year: 2014 },
  { id: 'Q110146973', title: '헤어질 결심', original: null, director: '박찬욱', year: 2022 },
  { id: 'Q20856802', title: '라라랜드', original: 'La La Land', director: '데이미언 셔젤', year: 2016 },
  { id: 'Q61448040', title: '기생충', original: null, director: '봉준호', year: 2019 },
]

const SONGS = [
  { id: '1', title: '밤편지', artist: '아이유' },
  { id: '2', title: 'Ditto', artist: 'NewJeans' },
  { id: '3', title: '사건의 지평선', artist: '윤하' },
]

const attribution = { provider: 'test', label: '테스트 카탈로그', notice: '고정된 답이에요.', url: 'https://example.com' }

function films(query: string) {
  return FILMS.filter((film) => film.title.includes(query)).map((film) => ({
    provider: 'wikidata',
    provider_id: film.id,
    item_type: 'movie',
    title: film.title,
    subtitle: film.original,
    detail: film.director,
    release_year: film.year,
    image_url: null,
  }))
}

function songs(query: string, entity: string) {
  return SONGS.filter((song) => (entity === 'artist' ? song.artist : song.title).includes(query)).map((song) => ({
    provider: 'itunes',
    provider_id: `${entity}-${song.id}`,
    item_type: entity,
    title: entity === 'artist' ? song.artist : song.title,
    subtitle: entity === 'artist' ? '발라드' : song.artist,
    image_url: null,
  }))
}

const card = {
  generated_by: 'claude',
  fallback_reason: null,
  character: {
    name: '블랙홀 앞 울보 항해사',
    emoji: '👾',
    tagline: '우주를 보러 갔다가 사람 때문에 우는 관객이에요.',
    keywords: ['긴 여운', '큰 세계', '작은 사람'],
    visual_id: 'alien',
  },
  one_liner: '스케일은 우주까지 키우고, 눈물은 한 사람 앞에서 흘려요.',
  highlight: '세계가 커져도 결국 한 사람의 선택을 따라가는 이야기를 기억해요.',
  axes: [
    { left: '사건 추진', right: '감정의 여운', score: 82 },
    { left: '인물 중심', right: '세계·아이디어', score: 41 },
    { left: '익숙한 안정감', right: '낯선 실험성', score: 58 },
    { left: '현실 밀착', right: '상상 확장', score: 74 },
    { left: '명확한 결말', right: '열린 해석', score: 66 },
  ],
}

const REPORTS = {
  movie: {
    ...card,
    theme: 'movie',
    palette_id: 'electric_blue',
    score: 87,
    grade: 'A+',
    representative_title: '인터스텔라',
    evidence: [
      { question_id: 'movie_life_movie', observation: '인생 영화로 인터스텔라를 골랐어요.' },
      { question_id: 'movie_primary_genre', observation: 'SF와 드라마를 함께 골랐어요.' },
    ],
  },
  music: {
    ...card,
    theme: 'music',
    palette_id: 'midnight_violet',
    rarity_percent: 12,
    taste_age: 27,
    taste_age_label: '가사집을 넘기던 스물일곱',
    teto_percent: 34,
    egen_percent: 66,
    energy_reason: '가사와 목소리를 먼저 듣는다고 답했어요.',
    representative_title: '밤편지',
    evidence: [
      { question_id: 'music_recent_repeat', observation: '요즘 밤편지를 가장 많이 듣는다고 했어요.' },
      { question_id: 'music_decisive_element', observation: '가사가 가장 중요하다고 했어요.' },
    ],
  },
}

const PICKS = ['컨택트', '벌새', '그래비티'].map((title) => ({
  title,
  display_title: title,
  creator: '감독',
  release_year: 2016,
  genre: 'SF',
  origin: 'global',
  reason: '큰 세계 안에서 한 사람의 마음을 따라가요.',
}))

const FAN_LINE = { about: '인터스텔라', line: '낮잠이 길어지면 다른 행성에 다녀왔다고 말해요.' }

type FakeApi = {
  /** How long the card takes. */
  delay?: number
  /** How many analyses fail before one works. */
  failures?: number
  /** The card is the one that the server makes without AI. */
  isRuleBased?: boolean
  /** How long the recommendations take. */
  picksDelay?: number
  /** How many recommendations the catalog confirms. */
  picks?: number
  /** How long the line for fans takes. */
  fanLineDelay?: number
  /** The server knows nothing about the favourite. */
  hasNoFanLine?: boolean
  /** The catalog turns every search away. */
  isBusy?: boolean
}

/** Answers every request of the app, so the tests need no backend, network or API key. */
export async function fakeApi(page: Page, options: FakeApi = {}) {
  const { delay = 300, isRuleBased = false, picksDelay = 0, picks = PICKS.length, isBusy = false } = options
  const { fanLineDelay = 0, hasNoFanLine = false } = options
  let { failures = 0 } = options
  await page.route(/^http:\/\/[^/]+\/api\//, async (route) => {
    const url = new URL(route.request().url())
    const [, , area, theme, action] = url.pathname.split('/')
    const query = url.searchParams.get('query') ?? ''

    if (area === 'catalog' && isBusy) {
      const error = { code: 'RATE_LIMITED', message: '검색이 몰리고 있어요.', retry_after: 30 }
      return route.fulfill({ status: 429, json: { error } })
    }
    if (area === 'catalog' && !query) return route.fulfill({ status: 422, json: { detail: [] } })
    if (area === 'catalog') {
      const items = theme === 'movies' ? films(query) : songs(query, url.searchParams.get('entity') ?? 'track')
      const has_more = url.searchParams.get('scope') === 'index'
      return route.fulfill({ json: { items, page: 1, has_more, attribution } })
    }
    if (action === 'analyze') {
      await new Promise((resolve) => setTimeout(resolve, delay))
      const report = REPORTS[theme as 'movie' | 'music']
      const json = isRuleBased ? { ...report, generated_by: 'fallback', fallback_reason: 'timeout' } : report
      failures -= 1
      // The page may have cancelled the request in the meantime.
      return route.fulfill(failures < 0 ? { json } : { status: 500, json: {} }).catch(() => undefined)
    }
    if (action === 'fan-line') {
      await new Promise((resolve) => setTimeout(resolve, fanLineDelay))
      const json = hasNoFanLine ? { about: null, line: null } : FAN_LINE
      return route.fulfill({ json }).catch(() => undefined)
    }
    await new Promise((resolve) => setTimeout(resolve, picksDelay))
    const complete = picks === PICKS.length
    const message = complete ? null : '실제로 있는지 확인된 작품만 먼저 보여드려요.'
    return route
      .fulfill({ json: { items: PICKS.slice(0, picks), complete, message, retryable: true } })
      .catch(() => undefined)
  })
  // The full web fonts only matter for letters that the app does not know beforehand.
  await page.route(/fonts\.googleapis\.com|cdn\.jsdelivr\.net/, (route) => route.abort())
}

const work = (type: 'movie' | 'track', id: string, title: string) => ({
  provider: type === 'movie' ? 'wikidata' : 'itunes',
  id,
  type,
  title,
})

const none = { skip: 'none' }

export const MOVIE_ANSWERS = {
  movie_primary_genre: { options: ['SF', '드라마'] },
  movie_life_movie: { works: [work('movie', 'Q13417189', '인터스텔라')] },
  movie_life_movie_pitch: { text: '우주보다 아빠와 딸의 이야기라서 오래 남았어요.' },
  movie_recent_favorite: { works: [work('movie', 'Q110146973', '헤어질 결심')] },
  movie_outside_taste: none,
  movie_not_for_me: none,
  movie_favorite_character: none,
  movie_memorable_quote: none,
  movie_friend_recommendation: { works: [work('movie', 'Q20856802', '라라랜드')] },
  movie_friend_intention: none,
  movie_additional_favorites: none,
}

export const MUSIC_ANSWERS = {
  music_primary_genre: { options: ['발라드'] },
  music_recent_repeat: { works: [work('track', '1', '밤편지'), work('track', '2', 'Ditto')] },
}

/** Opens a screen as if these answers had been given before. */
export async function openWith(page: Page, theme: 'movie' | 'music', answers: object, screen: string) {
  const key = { movie: 'taste-report:movie:v4', music: 'taste-report:music:v3' }[theme]
  await page.goto('/')
  await page.evaluate(
    ([name, value]) => window.sessionStorage.setItem(name, value),
    [key, JSON.stringify({ answers, result: null })],
  )
  await page.goto('about:blank')
  await page.goto(`/#/${theme}/${screen}`)
}

import type { MovieReport, MusicReport } from '../../api/reports'

/** Written by hand for the home page, where they are labelled as examples. */
const movie: MovieReport = {
  theme: 'movie',
  fallbackReason: null,
  palette: 'electric_blue',
  score: 87,
  grade: 'A+',
  character: {
    id: 'alien',
    emoji: '👾',
    name: '엔딩 크레딧 끝까지 앉은 외계인',
    tagline: '우주를 보러 갔다가 사람 때문에 울고 나오는 관객이에요.',
    keywords: ['긴 여운', '큰 세계', '작은 사람'],
  },
  oneLiner: '스케일은 우주까지 키우고, 눈물은 꼭 한 사람 앞에서 흘려요.',
  highlight: '세계가 아무리 커도 결국 한 사람의 선택을 따라가는 영화를 오래 기억해요.',
  evidence: [],
  axes: [
    { left: '사건 추진', right: '감정의 여운', score: 82 },
    { left: '인물 중심', right: '세계·아이디어', score: 41 },
    { left: '익숙한 안정감', right: '낯선 실험성', score: 58 },
    { left: '현실 밀착', right: '상상 확장', score: 74 },
    { left: '명확한 결말', right: '열린 해석', score: 66 },
  ],
  representativeTitle: '인터스텔라',
}

const music: MusicReport = {
  theme: 'music',
  fallbackReason: null,
  palette: 'sunset_pop',
  rarityPercent: 12,
  tasteAge: 27,
  tasteAgeLabel: '가사집을 손으로 넘기던 스물일곱',
  tetoPercent: 34,
  egenPercent: 66,
  energyReason: '가사와 목소리를 먼저 듣는다고 답해서 여운 쪽 에너지가 커요.',
  character: {
    id: 'cat',
    emoji: '🐱',
    name: '새벽 두 시의 가사 수집가',
    tagline: '하루의 온도를 재고 딱 맞는 목소리를 골라 트는 리스너예요.',
    keywords: ['목소리 먼저', '퇴근길', '느린 박자'],
  },
  oneLiner: '신나는 곡도 결국 가사 한 줄 때문에 다시 틀어요.',
  highlight: '빠른 곡을 고를 때도 목소리가 앞에 나오는 노래를 찾았어요.',
  evidence: [],
  axes: [],
  representativeTitle: '밤편지',
}

export const SAMPLES = [
  { report: movie, picks: ['컨택트', '벌새', '그래비티'] },
  { report: music, picks: ['사건의 지평선', '한 페이지가 될 수 있게'] },
]

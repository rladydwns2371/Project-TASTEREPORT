import { answerState } from '../../session/answers'
import { cut } from '../../shared/cut'
import { quoted } from '../../shared/josa'
import type { Answers, Theme, Work } from '../../themes'

/** `work` is the pick the line is about. */
export type ReadingLine = { text: string; work?: Work }

type LineWriter = (work: Work | undefined, text: string | undefined) => string | undefined

/** How each answer is meant to be read. The prompts on the server give Claude the same rules. */
const LINES: Record<string, LineWriter> = {
  movie_life_movie: (work) => work && `${quoted(work.title, '을')} 취향의 중심에 놓고 봐요`,
  movie_life_movie_pitch: (_, text) => text && '직접 쓴 이유를 작품 정보보다 먼저 읽어요',
  movie_recent_favorite: (work) => work && `올해의 ${quoted(work.title, '이')} 인생 영화와 닮았는지 봐요`,
  movie_outside_taste: (work) => work && `장르 밖의 ${quoted(work.title, '이')} 취향을 어디까지 넓히는지 봐요`,
  movie_not_for_me: (work) => work && `${quoted(work.title, '은')} 이유를 짐작하지 않고 경계로만 남겨요`,
  movie_favorite_character: (_, text) => text && `${quoted(text)}에게 마음이 간 지점을 따로 읽어요`,
  movie_friend_recommendation: (work) => work && `친구에게 건넨 ${quoted(work.title, '은')} 최애와 나눠서 봐요`,
  music_favorite_artist: (work) => work && `${quoted(work.title)}의 노래와 다른 선곡이 이어지는지 봐요`,
  music_recent_repeat: (work) => work && `요즘 반복하는 ${quoted(work.title, '을')} 가장 무겁게 읽어요`,
  music_last_played: (work) => work && `마지막에 들은 ${quoted(work.title, '은')} 가벼운 단서로만 써요`,
  music_drive_first_song: (work) => work && `함께 듣는 ${quoted(work.title, '은')} 혼자 듣는 곡과 나눠서 봐요`,
  music_study_song: (work) => work && `집중할 때의 ${quoted(work.title, '이')} 배경인지 주인공인지 봐요`,
  music_way_home_song: (work) => work && `${quoted(work.title, '이')} 하루를 어떻게 닫는지 들어봐요`,
}

export function readingLines(theme: Theme, answers: Answers): ReadingLine[] {
  const lines: ReadingLine[] = []
  for (const question of theme.questions) {
    const answer = answers[question.id]
    if (answerState(question, answer) !== 'answered') continue
    const work = answer?.works?.[0]
    const text = LINES[question.id]?.(work, cut(answer?.text?.trim() ?? '', 24))
    if (text) lines.push({ text, work })
  }
  return [...lines, { text: '다섯 개의 축에 답변을 올려보고 있어요' }]
}

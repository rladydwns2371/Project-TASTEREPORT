import type { Report } from '../../api/reports'
import { loadLetters } from '../../shared/fonts'
import { CARD_HEIGHT, CARD_WIDTH, FAMILIES } from './canvas'
import { drawCard } from './drawCard'

const FONT_WAIT_MS = 4_000

/** Every letter that the drawing adds to the report. */
const FIXED_LETTERS =
  '내 영화 음악 취향은 몇 점 살일까? 재미로 매긴 취향 점수 나이 희소성 상위 테토력 에겐력 세 : %… ' +
  '실제 통계가 아닌 재미용 추정이에요 다음에 볼 들을 노래, TASTE REPORT 캐릭터: OpenMoji · CC BY-SA 4.0 # AI 생성 결과 나도 해보기'

/** Web fonts for Korean come in many small files. Loading them for these exact letters keeps rare
 * syllables such as 곱 or 낯 from falling back to another font in the picture. */
async function loadFonts(text: string) {
  await Promise.race([
    Promise.allSettled([
      loadLetters('400 98px', FAMILIES.display, text),
      loadLetters('500 36px', FAMILIES.body, text),
      loadLetters('400 98px', FAMILIES.figures, 'TASTE REPORT 0123456789 ABCDF+-%:'),
    ]),
    new Promise((resolve) => window.setTimeout(resolve, FONT_WAIT_MS)),
  ])
}

async function loadCharacter(id: string): Promise<HTMLImageElement> {
  const image = new Image(512, 512)
  image.src = `/characters/${id}.svg`
  await image.decode()
  return image
}

/** The picture on the page and the saved file are the same drawing. */
export async function renderCard(report: Report, picks: string[]): Promise<Blob> {
  const letters = JSON.stringify([report, picks]) + FIXED_LETTERS + window.location.host
  const [character] = await Promise.all([loadCharacter(report.character.id), loadFonts(letters)])
  const canvas = document.createElement('canvas')
  canvas.width = CARD_WIDTH
  canvas.height = CARD_HEIGHT
  const context = canvas.getContext('2d')
  if (!context) throw new Error('Canvas is not available.')
  drawCard(context, report, picks, character, window.location.host)
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error('The card could not be encoded.'))),
      'image/png',
    )
  })
}

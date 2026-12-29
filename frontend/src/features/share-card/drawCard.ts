import type { Axis, MovieReport, MusicReport, Report } from '../../api/reports'
import { BRAND, EDITIONS, PALETTES, type Palette } from '../../shared/palettes'
import { strongestAxes } from '../report/axes'
import {
  CARD_HEIGHT,
  CARD_WIDTH,
  fillCircle,
  fontOf,
  layoutKeywords,
  layoutText,
  paintFigures,
  paintLine,
  paintText,
  type TextStyle,
} from './canvas'

/*
 * Every card has the same spine at its left edge, like the records of one label. It carries the
 * wordmark in the colour of the edition, so a card is known before anything on it is read.
 *
 * Instagram and similar apps lay their own controls over the top and bottom of a story. The result
 * itself therefore sits between 230 and 1600. Only the comment, the recommendations and the
 * credits are lower. No text of the result is smaller than 30 px, which is 11 px on a phone.
 */
const SPINE = 184
const LEFT = SPINE + 54
const RIGHT = CARD_WIDTH - 54
const WIDTH = RIGHT - LEFT
const SHEET_BOTTOM = 1600
const HOOK_MIDDLE = 262

const { ink: INK, inkSoft: INK_SOFT, line: LINE, surface: WHITE } = BRAND

const NAME: TextStyle = {
  face: 'display',
  steps: [
    [104, 2],
    [90, 2],
    [76, 2],
    [66, 2],
    [60, 3],
  ],
  lineHeight: 1.08,
}
const TAGLINE: TextStyle = {
  face: 'body',
  weight: 500,
  steps: [
    [38, 2],
    [35, 2],
    [33, 3],
  ],
  lineHeight: 1.42,
}
const ONE_LINER: TextStyle = {
  face: 'display',
  steps: [
    [48, 2],
    [42, 2],
    [37, 2],
    [33, 3],
  ],
  lineHeight: 1.24,
}

type Context = CanvasRenderingContext2D

/** `picks` are the titles of the recommendations. They arrive later than the report. */
export function drawCard(
  context: Context,
  report: Report,
  picks: string[],
  character: CanvasImageSource,
  site: string,
) {
  const palette = PALETTES[report.palette]
  context.fillStyle = palette.background
  context.fillRect(0, 0, CARD_WIDTH, CARD_HEIGHT)
  if (report.theme === 'movie') drawMovie(context, report, palette, character)
  else drawMusic(context, report, palette, character)
  drawClosing(context, report, picks, palette, site)
  drawSpine(context, report.theme, palette)
}

/** A ticket is torn off along its holes. The paper band around a record has a plain edge. */
function drawSpine(context: Context, theme: Report['theme'], palette: Palette) {
  const { spine, onSpine } = EDITIONS[theme]
  context.fillStyle = spine
  context.fillRect(0, 0, SPINE, CARD_HEIGHT)
  if (theme === 'movie') {
    for (let y = 20; y < CARD_HEIGHT; y += 40) fillCircle(context, SPINE, y, 10, palette.background)
  }
  const size = 212
  // Capital letters of this face are 0.69 of its size.
  const capitals = size * 0.69
  context.save()
  context.translate((SPINE - capitals) / 2, 236)
  context.rotate(Math.PI / 2)
  paintFigures(context, 'TASTE REPORT', 0, 0, size, onSpine)
  context.restore()
}

/** The score is the picture of the card, next to the character. */
function drawMovie(
  context: Context,
  report: MovieReport,
  palette: Palette,
  character: CanvasImageSource,
) {
  const top = 740
  const tear = 1286
  drawHook(context, '내 영화 취향은 몇 점일까?', palette)

  const score = String(report.score)
  const size = score.length > 2 ? 380 : 450
  const end = paintFigures(context, score, LEFT - 8, 648, size, palette.accent)
  context.textBaseline = 'alphabetic'
  context.font = fontOf('display', 84)
  context.fillText('점', end - 4, 648)
  context.drawImage(character, RIGHT - 290, 356, 300, 300)
  const label = fontOf('body', 32, 600)
  paintLine(context, '재미로 매긴 취향 점수', LEFT, 692, label, palette.text)

  fillSheet(context, top)
  drawProfile(context, report, top + 40, tear - 34)
  // A ticket is torn where the notches are.
  fillCircle(context, CARD_WIDTH, tear, 30, palette.background)
  drawDashes(context, LEFT, RIGHT, tear)

  const mark = 112
  drawGrade(context, report.grade, RIGHT - mark, (tear + SHEET_BOTTOM) / 2, mark, palette)
  drawAxes(context, strongestAxes(report.axes, 2), LEFT, RIGHT - mark * 2 - 48, tear + 62)
}

function drawMusic(
  context: Context,
  report: MusicReport,
  palette: Palette,
  character: CanvasImageSource,
) {
  const top = 864
  const x = (LEFT + RIGHT) / 2
  const middle = 660
  drawHook(context, '내 음악 취향은 몇 살일까?', palette)
  drawRecord(context, x, middle, 326)
  context.drawImage(character, x - 118, middle - 118, 236, 236)

  // The record is halfway out of its sleeve.
  fillSheet(context, top)
  drawProfile(context, report, top + 36, 1334)

  context.fillStyle = INK
  context.fillRect(LEFT, 1346, WIDTH, 4)
  const columns = [
    { label: '음악 취향 나이', before: '', value: String(report.tasteAge), after: '세' },
    { label: '희소성', before: '상위 ', value: `${report.rarityPercent}%`, after: '' },
    { label: '테토력 : 에겐력', before: '', value: `${report.tetoPercent}:${report.egenPercent}`, after: '' },
  ]
  const starts = [0, 0.33, 0.68]
  const baseline = 1516
  columns.forEach(({ label, before, value, after }, index) => {
    const left = LEFT + WIDTH * starts[index]
    paintLine(context, label, left, 1392, fontOf('body', 32, 600), INK_SOFT)
    const unit = (text: string, at: number) => {
      context.font = fontOf('body', 34, 750)
      context.fillStyle = INK
      context.textBaseline = 'alphabetic'
      context.fillText(text, at, baseline)
      return at + context.measureText(text).width
    }
    const end = paintFigures(context, value, before ? unit(before, left) : left, baseline, 116, INK)
    if (after) unit(after, end + 6)
  })
  paintLine(context, '실제 통계가 아닌 재미용 추정이에요', LEFT, 1560, fontOf('body', 30, 500), INK_SOFT)
}

function drawHook(context: Context, text: string, palette: Palette) {
  paintLine(context, text, LEFT, HOOK_MIDDLE, fontOf('display', 64), palette.text)
}

/** White paper from the spine to the right edge */
function fillSheet(context: Context, top: number) {
  context.fillStyle = WHITE
  context.fillRect(SPINE, top, CARD_WIDTH - SPINE, SHEET_BOTTOM - top)
}

/** Name, tagline and keywords between `top` and `bottom`. */
function drawProfile(context: Context, { character }: Report, top: number, bottom: number) {
  const name = layoutText(context, character.name, WIDTH, NAME)
  const tagline = layoutText(context, character.tagline, WIDTH, TAGLINE)
  const keywords = layoutKeywords(context, character.keywords, WIDTH)
  const room = bottom - top - name.height - tagline.height - keywords.height
  // Long texts take the space between the three parts before they take the margins.
  const gap = Math.min(Math.max(room / 3, 8), 26)
  let y = top + Math.max((room - gap * 2) / 2, 0)
  y = paintText(context, name, LEFT, y, INK) + gap
  y = paintText(context, tagline, LEFT, y, INK_SOFT) + gap
  keywords.rows.forEach((row, index) => {
    const middle = y + (index + 0.5) * keywords.lineHeight
    paintLine(context, row, LEFT, middle, keywords.font, INK)
  })
}

/** Both words above their scale. The marker moves away from the middle, which stands for no lean. */
function drawAxes(context: Context, axes: Axis[], left: number, right: number, top: number) {
  axes.forEach((axis, index) => {
    const y = top + index * 128
    const isLeft = axis.score < 50
    const strong = fontOf('body', 34, 750)
    const weak = fontOf('body', 34, 450)
    paintLine(context, axis.left, left, y, isLeft ? strong : weak, isLeft ? INK : INK_SOFT)
    paintLine(context, axis.right, right, y, isLeft ? weak : strong, isLeft ? INK_SOFT : INK, 'right')
    const middle = y + 52
    context.fillStyle = LINE
    context.fillRect(left, middle - 3, right - left, 6)
    context.fillStyle = INK_SOFT
    context.fillRect((left + right) / 2 - 1.5, middle - 14, 3, 28)
    context.fillStyle = INK
    context.fillRect(left + ((right - left - 16) * axis.score) / 100, middle - 18, 16, 36)
  })
}

/** Solid like the rating mark on a film poster */
function drawGrade(
  context: Context,
  grade: string,
  x: number,
  y: number,
  radius: number,
  palette: Palette,
) {
  fillCircle(context, x, y, radius, palette.accent === INK ? INK : palette.background)
  const color = palette.accent === INK ? EDITIONS.movie.spine : palette.accent
  const maxLines = grade.includes(' ') ? 2 : 1
  const text = layoutText(context, grade, radius * 1.5, {
    face: 'figures',
    steps: (maxLines > 1 ? [64, 52, 40, 32] : [150, 100, 64, 52, 40, 32]).map((size) => [size, maxLines]),
    lineHeight: 1.1,
  })
  paintText(context, text, x, y + 4 - text.height / 2, color, 'center')
}

function drawRecord(context: Context, x: number, y: number, radius: number) {
  fillCircle(context, x, y, radius, BRAND.film)
  context.strokeStyle = BRAND.groove
  context.lineWidth = 2
  for (let groove = radius - 14; groove > 156; groove -= 9) {
    context.beginPath()
    context.arc(x, y, groove, 0, Math.PI * 2)
    context.stroke()
  }
  // Light catches a record in two opposite wedges.
  const shine = context.createConicGradient(0.5, x, y)
  for (const [stop, alpha] of [
    [0, 0.22],
    [0.09, 0],
    [0.41, 0],
    [0.5, 0.22],
    [0.59, 0],
    [0.91, 0],
    [1, 0.22],
  ]) {
    shine.addColorStop(stop, `rgb(255 255 255 / ${alpha})`)
  }
  fillCircle(context, x, y, radius, shine)
  fillCircle(context, x, y, 148, WHITE)
}

function drawDashes(context: Context, from: number, to: number, y: number) {
  context.save()
  context.strokeStyle = LINE
  context.lineWidth = 5
  context.lineCap = 'round'
  context.setLineDash([2, 17])
  context.beginPath()
  context.moveTo(from, y)
  context.lineTo(to, y)
  context.stroke()
  context.restore()
}

/** The saved picture travels without its page, so the address and the mark for AI texts are in it. */
function drawClosing(
  context: Context,
  report: Report,
  picks: string[],
  palette: Palette,
  site: string,
) {
  const oneLiner = layoutText(context, report.oneLiner, WIDTH, ONE_LINER)
  const bottom = picks.length ? 1754 : 1800
  const top = SHEET_BOTTOM + 26 + Math.max((bottom - SHEET_BOTTOM - 26 - oneLiner.height) / 2, 0)
  paintText(context, oneLiner, LEFT, top, palette.text)
  if (picks.length) drawPicks(context, report, picks, palette)
  paintLine(context, `나도 해보기 ${site}`, LEFT, 1840, fontOf('body', 34, 750), palette.accent)
  const isWrittenByAi = !report.fallbackReason || picks.length > 0
  paintLine(
    context,
    `${isWrittenByAi ? 'AI 생성 결과 · ' : ''}캐릭터: OpenMoji · CC BY-SA 4.0`,
    LEFT,
    1888,
    fontOf('body', 26, 500),
    palette.text,
  )
}

/** One line with as many titles as fit. */
function drawPicks(context: Context, report: Report, picks: string[], palette: Palette) {
  const middle = 1788
  const label = report.theme === 'movie' ? '다음에 볼 영화' : '다음에 들을 노래'
  const labelFont = fontOf('body', 34, 750)
  const titleFont = fontOf('body', 34, 500)
  const gap = 18
  context.font = labelFont
  const labelWidth = context.measureText(label).width
  const room = WIDTH - labelWidth - gap
  let titles = picks.join(', ')
  context.font = titleFont
  for (let count = picks.length; count > 1 && context.measureText(titles).width > room; count -= 1) {
    titles = picks.slice(0, count - 1).join(', ')
  }
  const line = layoutText(context, titles, room, {
    face: 'body',
    weight: 500,
    steps: [[34, 1]],
    lineHeight: 1,
  })
  paintLine(context, label, LEFT, middle, labelFont, palette.accent)
  paintLine(context, line.lines[0], LEFT + labelWidth + gap, middle, titleFont, palette.text)
}

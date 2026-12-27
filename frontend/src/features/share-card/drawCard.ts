import type { Axis, MovieReport, MusicReport, Report } from '../../api/reports'
import { PALETTES, type Palette } from '../../shared/palettes'
import { strongestAxes } from '../report/axes'
import {
  CARD_HEIGHT,
  CARD_WIDTH,
  fillCircle,
  fillRound,
  fontOf,
  layoutKeywords,
  layoutText,
  paintKeywords,
  paintLine,
  paintText,
  type TextStyle,
} from './canvas'

/*
 * Instagram and similar apps lay their own controls over the top and bottom of a story. The result
 * itself therefore sits between 230 and 1600. Only the comment, the recommendations and the
 * credits are lower. No text of the result is smaller than 30 px, which is 11 px on a phone.
 */
const CENTER = CARD_WIDTH / 2
const SHEET = { x: 90, width: 900, bottom: 1600 }
const TEXT_WIDTH = SHEET.width - 116
const HOOK_MIDDLE = 262

const INK = '#1d1d1b'
const INK_SOFT = '#57554d'
const CREAM = '#fbfaf4'
const LINE = '#d3cfc2'
const STAMP = '#b8371a'

const NAME: TextStyle = {
  face: 'display',
  steps: [
    [98, 2],
    [84, 2],
    [70, 2],
    [62, 2],
  ],
  lineHeight: 1.12,
}
const TAGLINE: TextStyle = {
  face: 'body',
  weight: 500,
  steps: [
    [40, 2],
    [37, 2],
    [34, 3],
  ],
  lineHeight: 1.4,
}
const ONE_LINER: TextStyle = {
  face: 'display',
  steps: [
    [46, 2],
    [41, 2],
    [36, 2],
    [33, 3],
  ],
  lineHeight: 1.27,
}

type Context = CanvasRenderingContext2D

/** `picks` are the titles of the recommendations. They arrive later than the report. */
export function drawCard(
  context: Context,
  report: Report,
  picks: string[],
  character: CanvasImageSource,
) {
  const palette = PALETTES[report.palette]
  context.fillStyle = palette.background
  context.fillRect(0, 0, CARD_WIDTH, CARD_HEIGHT)
  if (report.theme === 'movie') drawMovie(context, report, palette, character)
  else drawMusic(context, report, palette, character)
  drawClosing(context, report, picks, palette)
}

function drawMovie(
  context: Context,
  report: MovieReport,
  palette: Palette,
  character: CanvasImageSource,
) {
  const top = 452
  const tear = 1166
  // Film perforations along both edges
  context.save()
  context.globalAlpha = 0.2
  for (let y = 34; y < CARD_HEIGHT; y += 118) {
    fillRound(context, 20, y, 44, 66, 14, palette.text)
    fillRound(context, CARD_WIDTH - 64, y, 44, 66, 14, palette.text)
  }
  context.restore()

  drawHook(context, '내 영화 취향은 몇 점일까?', palette)
  fillRound(context, SHEET.x, top, SHEET.width, SHEET.bottom - top, 44, CREAM)
  // A ticket is torn where the notches are.
  fillCircle(context, SHEET.x, tear, 32, palette.background)
  fillCircle(context, SHEET.x + SHEET.width, tear, 32, palette.background)
  drawDashes(context, SHEET.x + 56, SHEET.x + SHEET.width - 56, tear)

  fillCircle(context, CENTER, 470, 140, palette.accent)
  context.drawImage(character, CENTER - 125, 345, 250, 250)
  drawProfile(context, report, palette, 628, tear - 40)

  const left = SHEET.x + 64
  const right = SHEET.x + SHEET.width - 64
  const label = fontOf('body', 34, 600)
  paintLine(context, '재미로 매긴 취향 점수', left, 1226, label, INK_SOFT)
  const scoreFont = fontOf('display', 206)
  paintLine(context, String(report.score), left - 6, 1358, scoreFont, INK)
  const scoreWidth = context.measureText(String(report.score)).width
  paintLine(context, '점', left + scoreWidth, 1396, fontOf('display', 70), INK)
  drawStamp(context, report.grade, right - 118, 1328)
  drawAxes(context, strongestAxes(report.axes, 2), left, right, 1484, palette)
}

function drawMusic(
  context: Context,
  report: MusicReport,
  palette: Palette,
  character: CanvasImageSource,
) {
  const top = 824
  const middle = 610
  context.save()
  context.globalAlpha = 0.14
  context.strokeStyle = palette.text
  context.lineWidth = 3
  for (let radius = 350; radius < 1000; radius += 78) {
    context.beginPath()
    context.arc(CENTER, middle, radius, 0, Math.PI * 2)
    context.stroke()
  }
  context.restore()

  drawHook(context, '내 음악 취향은 몇 살일까?', palette)
  drawRecord(context, CENTER, middle, 280, palette)
  context.drawImage(character, CENTER - 105, middle - 105, 210, 210)

  // The record is halfway out of its sleeve.
  context.save()
  context.shadowColor = 'rgb(0 0 0 / 0.35)'
  context.shadowBlur = 40
  context.shadowOffsetY = -8
  fillRound(context, SHEET.x, top, SHEET.width, SHEET.bottom - top, 28, CREAM)
  context.restore()
  drawProfile(context, report, palette, top + 34, 1330)

  context.fillStyle = LINE
  context.fillRect(SHEET.x + 58, 1346, TEXT_WIDTH, 3)
  const columns = [
    { label: '음악 취향 나이', value: `${report.tasteAge}세` },
    { label: '희소성', value: `상위 ${report.rarityPercent}%` },
    { label: '테토력 : 에겐력', value: `${report.tetoPercent}:${report.egenPercent}` },
  ]
  columns.forEach(({ label, value }, index) => {
    const x = SHEET.x + 58 + (TEXT_WIDTH * (index + 0.5)) / columns.length
    paintLine(context, label, x, 1404, fontOf('body', 33, 600), INK_SOFT, 'center')
    paintLine(context, value, x, 1478, fontOf('display', 68), INK, 'center')
  })
  paintLine(
    context,
    '실제 통계가 아닌 재미용 추정이에요',
    CENTER,
    1556,
    fontOf('body', 30, 500),
    INK_SOFT,
    'center',
  )
}

function drawHook(context: Context, text: string, palette: Palette) {
  paintLine(context, text, CENTER, HOOK_MIDDLE, fontOf('display', 62), palette.accent, 'center')
}

/** Name, tagline and keywords, centred in the space between `top` and `bottom`. */
function drawProfile(
  context: Context,
  { character }: Report,
  palette: Palette,
  top: number,
  bottom: number,
) {
  const name = layoutText(context, character.name, TEXT_WIDTH, NAME)
  const tagline = layoutText(context, character.tagline, TEXT_WIDTH, TAGLINE)
  const keywords = layoutKeywords(context, character.keywords, TEXT_WIDTH + 40)
  const room = bottom - top - name.height - tagline.height - keywords.height
  // Long texts take the space between the three parts before they take the margins.
  const gap = Math.min(Math.max(room / 3, 8), 24)
  let y = top + Math.max((room - gap * 2) / 2, 0)
  y = paintText(context, name, CENTER, y, INK, 'center') + gap
  y = paintText(context, tagline, CENTER, y, INK_SOFT, 'center') + gap
  paintKeywords(context, keywords, CENTER, y, { background: palette.accent, text: palette.onAccent })
}

function drawAxes(
  context: Context,
  axes: Axis[],
  left: number,
  right: number,
  top: number,
  palette: Palette,
) {
  const track = { left: left + 262, right: right - 262 }
  axes.forEach((axis, index) => {
    const y = top + index * 62
    const isLeft = axis.score < 50
    const strong = fontOf('body', 34, 750)
    const weak = fontOf('body', 34, 450)
    paintLine(context, axis.left, left, y, isLeft ? strong : weak, isLeft ? INK : INK_SOFT)
    paintLine(context, axis.right, right, y, isLeft ? weak : strong, isLeft ? INK_SOFT : INK, 'right')
    fillRound(context, track.left, y - 3, track.right - track.left, 6, 3, LINE)
    context.fillStyle = INK_SOFT
    context.fillRect((track.left + track.right) / 2 - 1.5, y - 12, 3, 24)
    const x = track.left + ((track.right - track.left) * axis.score) / 100
    fillCircle(context, x, y, 19, CREAM)
    fillCircle(context, x, y, 14, palette.background)
  })
}

function drawStamp(context: Context, grade: string, x: number, y: number) {
  context.save()
  context.translate(x, y)
  context.rotate(-0.2)
  context.strokeStyle = STAMP
  context.lineWidth = 9
  context.beginPath()
  context.arc(0, 0, 112, 0, Math.PI * 2)
  context.stroke()
  context.lineWidth = 3
  context.beginPath()
  context.arc(0, 0, 97, 0, Math.PI * 2)
  context.stroke()
  const maxLines = grade.includes(' ') ? 2 : 1
  const text = layoutText(context, grade, 158, {
    face: 'display',
    steps: [104, 72, 52, 40, 32].map((size) => [size, maxLines]),
    lineHeight: 1.1,
  })
  paintText(context, text, 0, 4 - text.height / 2, STAMP, 'center')
  context.restore()
}

function drawRecord(context: Context, x: number, y: number, radius: number, palette: Palette) {
  fillCircle(context, x, y, radius, '#141412')
  context.strokeStyle = '#33322e'
  context.lineWidth = 2
  for (let groove = radius - 14; groove > 142; groove -= 9) {
    context.beginPath()
    context.arc(x, y, groove, 0, Math.PI * 2)
    context.stroke()
  }
  // Light catches a record in two opposite wedges.
  const shine = context.createConicGradient(0.5, x, y)
  for (const [stop, alpha] of [
    [0, 0.2],
    [0.09, 0],
    [0.41, 0],
    [0.5, 0.2],
    [0.59, 0],
    [0.91, 0],
    [1, 0.2],
  ]) {
    shine.addColorStop(stop, `rgb(255 255 255 / ${alpha})`)
  }
  context.beginPath()
  context.arc(x, y, radius, 0, Math.PI * 2)
  context.fillStyle = shine
  context.fill()
  fillCircle(context, x, y, 134, palette.accent === INK ? CREAM : palette.accent)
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

function drawClosing(context: Context, report: Report, picks: string[], palette: Palette) {
  const oneLiner = layoutText(context, report.oneLiner, SHEET.width, ONE_LINER)
  const bottom = picks.length ? 1756 : 1812
  const top = 1628 + Math.max((bottom - 1628 - oneLiner.height) / 2, 0)
  paintText(context, oneLiner, CENTER, top, palette.text, 'center')
  if (picks.length) drawPicks(context, report, picks, palette)
  paintLine(context, 'TASTE REPORT', SHEET.x, 1868, fontOf('display', 38), palette.text)
  context.save()
  context.globalAlpha = 0.86
  paintLine(
    context,
    '캐릭터: OpenMoji · CC BY-SA 4.0',
    SHEET.x + SHEET.width,
    1868,
    fontOf('body', 26, 500),
    palette.text,
    'right',
  )
  context.restore()
}

/** One line with as many titles as fit. */
function drawPicks(context: Context, report: Report, picks: string[], palette: Palette) {
  const middle = 1794
  const label = report.theme === 'movie' ? '다음에 볼 영화' : '다음에 들을 노래'
  const labelFont = fontOf('body', 34, 750)
  const titleFont = fontOf('body', 34, 500)
  const gap = 18
  context.font = labelFont
  const labelWidth = context.measureText(label).width
  const room = SHEET.width - labelWidth - gap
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
  const width = labelWidth + gap + context.measureText(line.lines[0]).width
  const left = CENTER - width / 2
  paintLine(context, label, left, middle, labelFont, palette.accent)
  paintLine(context, line.lines[0], left + labelWidth + gap, middle, titleFont, palette.text)
}

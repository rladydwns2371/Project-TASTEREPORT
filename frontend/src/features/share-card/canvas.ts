import { wrapText } from './text'

export const CARD_WIDTH = 1080
export const CARD_HEIGHT = 1920

type Align = 'left' | 'center' | 'right'

export type TextStyle = {
  face: 'display' | 'body' | 'figures'
  weight?: number
  /** Font size and the lines it may use. The first step that holds the whole text is used. */
  steps: Array<[size: number, maxLines: number]>
  lineHeight: number
}

export type TextBlock = {
  lines: string[]
  font: string
  lineHeight: number
  height: number
}

/** The same order as in `tokens.css`. */
export const FAMILIES: Record<TextStyle['face'], string[]> = {
  display: ['Taste Display', 'Black Han Sans', 'Taste Body', 'Pretendard Variable'],
  body: ['Taste Body', 'Pretendard Variable'],
  figures: ['Taste Figures', 'Taste Display', 'Black Han Sans'],
}

export function fontOf(face: TextStyle['face'], size: number, weight = 400): string {
  const families = FAMILIES[face].map((family) => `"${family}"`).join(', ')
  return `${weight} ${size}px ${families}, "Malgun Gothic", sans-serif`
}

/** Measures a text before anything is drawn, so blocks can be placed by their real height. */
export function layoutText(
  context: CanvasRenderingContext2D,
  text: string,
  width: number,
  style: TextStyle,
): TextBlock {
  let block: TextBlock | undefined
  for (const [size, maxLines] of style.steps) {
    const font = fontOf(style.face, size, style.weight)
    context.font = font
    const { lines, isCut } = wrapText(
      text,
      width,
      maxLines,
      (part) => context.measureText(part).width,
    )
    const lineHeight = size * style.lineHeight
    block = { lines, font, lineHeight, height: lines.length * lineHeight }
    if (!isCut) break
  }
  if (!block) throw new Error('A text style needs at least one step.')
  return block
}

/** Draws from the top edge `y` and returns the bottom edge. */
export function paintText(
  context: CanvasRenderingContext2D,
  block: TextBlock,
  x: number,
  y: number,
  color: string,
  align: Align = 'left',
): number {
  context.font = block.font
  context.fillStyle = color
  context.textAlign = align
  context.textBaseline = 'middle'
  block.lines.forEach((line, index) => {
    context.fillText(line, x, y + (index + 0.5) * block.lineHeight)
  })
  return y + block.height
}

export function paintLine(
  context: CanvasRenderingContext2D,
  text: string,
  x: number,
  middle: number,
  font: string,
  color: string,
  align: Align = 'left',
) {
  context.font = font
  context.fillStyle = color
  context.textAlign = align
  context.textBaseline = 'middle'
  context.fillText(text, x, middle)
}

/** A number or a grade, placed by its baseline because its size differs from the text beside it. */
export function paintFigures(
  context: CanvasRenderingContext2D,
  text: string,
  x: number,
  baseline: number,
  size: number,
  color: string,
): number {
  context.font = fontOf('figures', size)
  context.fillStyle = color
  context.textAlign = 'left'
  context.textBaseline = 'alphabetic'
  context.fillText(text, x, baseline)
  return x + context.measureText(text).width
}

export function fillCircle(
  context: CanvasRenderingContext2D,
  x: number,
  y: number,
  radius: number,
  color: string | CanvasGradient,
) {
  context.beginPath()
  context.arc(x, y, radius, 0, Math.PI * 2)
  context.fillStyle = color
  context.fill()
}

export type KeywordBlock = { rows: string[]; font: string; lineHeight: number; height: number }

const KEYWORD_GAP = '   '

/** Keywords in one row, in smaller type if needed. Long ones take a second or third row. */
export function layoutKeywords(
  context: CanvasRenderingContext2D,
  keywords: string[],
  maxWidth: number,
): KeywordBlock {
  const tags = keywords.map((keyword) => `#${keyword}`)
  const lineHeight = 52
  let font = ''
  for (const size of [38, 36, 34]) {
    font = fontOf('body', size, 750)
    context.font = font
    const row = tags.join(KEYWORD_GAP)
    if (context.measureText(row).width <= maxWidth) return { rows: [row], font, lineHeight, height: lineHeight }
  }
  const rows: string[] = []
  for (const tag of tags) {
    const longer = rows.length ? `${rows[rows.length - 1]}${KEYWORD_GAP}${tag}` : tag
    if (rows.length && context.measureText(longer).width <= maxWidth) rows[rows.length - 1] = longer
    else rows.push(tag)
  }
  return { rows, font, lineHeight, height: rows.length * lineHeight }
}

import { wrapText } from './text'

export const CARD_WIDTH = 1080
export const CARD_HEIGHT = 1920

type Align = 'left' | 'center' | 'right'

export type TextStyle = {
  face: 'display' | 'body'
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
  display: ['Taste Display', 'Taste Body', 'Jua', 'Pretendard Variable'],
  body: ['Taste Body', 'Pretendard Variable'],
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

export function fillRound(
  context: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number,
  color: string,
) {
  context.beginPath()
  context.roundRect(x, y, width, height, radius)
  context.fillStyle = color
  context.fill()
}

export function fillCircle(
  context: CanvasRenderingContext2D,
  x: number,
  y: number,
  radius: number,
  color: string,
) {
  context.beginPath()
  context.arc(x, y, radius, 0, Math.PI * 2)
  context.fillStyle = color
  context.fill()
}

type Pill = { text: string; width: number }
export type PillBlock = { rows: Pill[][]; font: string; height: number }

const PILL = { height: 68, gap: 14 }

const rowWidth = (row: Pill[]) =>
  row.reduce((sum, pill) => sum + pill.width, PILL.gap * (row.length - 1))

/** Keywords in one row, in smaller type if needed. Long ones take a second or third row. */
export function layoutKeywords(
  context: CanvasRenderingContext2D,
  keywords: string[],
  maxWidth: number,
): PillBlock {
  const measure = (size: number) => {
    const font = fontOf('body', size, 650)
    context.font = font
    const pills = keywords.map((keyword) => ({
      text: `#${keyword}`,
      width: context.measureText(`#${keyword}`).width + size * 1.5,
    }))
    return { font, pills }
  }
  for (const size of [36, 34, 32]) {
    const { font, pills } = measure(size)
    if (rowWidth(pills) <= maxWidth) return { rows: [pills], font, height: PILL.height }
  }
  const { font, pills } = measure(32)
  const rows: Pill[][] = [[]]
  for (const pill of pills) {
    const row = rows[rows.length - 1]
    if (row.length && rowWidth([...row, pill]) > maxWidth) rows.push([pill])
    else row.push(pill)
  }
  return { rows, font, height: rows.length * (PILL.height + PILL.gap) - PILL.gap }
}

export function paintKeywords(
  context: CanvasRenderingContext2D,
  block: PillBlock,
  center: number,
  top: number,
  colors: { background: string; text: string },
) {
  block.rows.forEach((row, index) => {
    const y = top + index * (PILL.height + PILL.gap)
    let x = center - rowWidth(row) / 2
    for (const { text, width } of row) {
      fillRound(context, x, y, width, PILL.height, PILL.height / 2, colors.background)
      const middle = y + PILL.height / 2 + 1
      paintLine(context, text, x + width / 2, middle, block.font, colors.text, 'center')
      x += width + PILL.gap
    }
  })
}

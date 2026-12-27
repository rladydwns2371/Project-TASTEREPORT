export type Measure = (text: string) => number

export type WrappedText = { lines: string[]; isCut: boolean }

function fill(words: string[], width: number, measure: Measure): string[] {
  const lines: string[] = []
  let line = ''
  for (const word of words) {
    const longer = line ? `${line} ${word}` : word
    if (line && measure(longer) > width) {
      lines.push(line)
      line = word
    } else {
      line = longer
    }
  }
  return line ? [...lines, line] : lines
}

/** Only a word that is wider than a whole line is split between letters. */
function splitWide(word: string, width: number, measure: Measure): string[] {
  if (measure(word) <= width) return [word]
  const parts: string[] = []
  let part = ''
  for (const letter of word) {
    if (part && measure(part + letter) > width) {
      parts.push(part)
      part = ''
    }
    part += letter
  }
  return [...parts, part]
}

function shorten(line: string, width: number, measure: Measure): string {
  const letters = [...line]
  while (letters.length && measure(`${letters.join('').trimEnd()}…`) > width) letters.pop()
  return `${letters.join('').trimEnd()}…`
}

/**
 * Breaks a text between words into lines of about equal length. Canvas has no text layout of its
 * own, and breaking after any letter cut Korean words in half.
 */
export function wrapText(
  text: string,
  width: number,
  maxLines: number,
  measure: Measure,
): WrappedText {
  const words = text
    .trim()
    .split(/\s+/)
    .flatMap((word) => splitWide(word, width, measure))
  const lines = fill(words, width, measure)
  if (lines.length > maxLines) {
    const kept = lines.slice(0, maxLines)
    kept[maxLines - 1] = shorten(kept[maxLines - 1], width, measure)
    return { lines: kept, isCut: true }
  }
  // Find the narrowest width that still needs no extra line, so no single word is left over.
  let narrow = width / 2
  let wide = width
  while (wide - narrow > 2) {
    const middle = (narrow + wide) / 2
    if (fill(words, middle, measure).length > lines.length) narrow = middle
    else wide = middle
  }
  return { lines: fill(words, wide, measure), isCut: false }
}

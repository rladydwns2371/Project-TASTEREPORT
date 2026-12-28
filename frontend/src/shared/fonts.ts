/** The complete fonts, which their CDNs serve in many small files. */
const FULL_FONTS = [
  { href: 'https://fonts.googleapis.com/css2?family=Black+Han+Sans&display=swap' },
  {
    href: 'https://cdn.jsdelivr.net/gh/orioncactus/pretendard@v1.3.9/dist/web/variable/pretendardvariable-dynamic-subset.css',
    integrity: 'sha384-2nNKoOPayicGa+aRguOQuiZP+RqQ4G3jalfDeOgftkKD7zBM2gJXTwcFqCZltdv0',
  },
]

let fullFonts: Promise<unknown> | undefined

/**
 * The files in `styles/fonts` hold every fixed text of the app. Titles and names can need other
 * letters, but the list of those files is not worth a wait before the first screen.
 */
export function addFullFonts(): Promise<unknown> {
  fullFonts ??= Promise.allSettled(
    FULL_FONTS.map(
      ({ href, integrity }) =>
        new Promise((resolve, reject) => {
          const link = document.createElement('link')
          link.rel = 'stylesheet'
          if (integrity) {
            link.integrity = integrity
            link.crossOrigin = 'anonymous'
          }
          link.onload = resolve
          link.onerror = reject
          link.href = href
          document.head.append(link)
        }),
    ),
  )
  return fullFonts
}

/** `unicodeRange` is the text of a font rule, for example `U+20-7E, U+AC00`. */
export function hasLetter(unicodeRange: string, letter: string): boolean {
  const code = letter.codePointAt(0) ?? 0
  return unicodeRange.split(',').some((range) => {
    const [first, last = first] = range
      .trim()
      .slice(2)
      .split('-')
      .map((hex) => Number.parseInt(hex, 16))
    return code >= first && code <= last
  })
}

/**
 * Loads only the files that hold these letters. Each family is asked for what the one before it did
 * not have, the way text on a page falls back. Canvas does not wait for fonts by itself.
 */
export async function loadLetters(font: string, families: string[], text: string): Promise<void> {
  let missing = [...new Set(text)]
  for (const family of families) {
    if (!missing.length) return
    if (!family.startsWith('Taste')) await addFullFonts()
    const faces = await document.fonts.load(`${font} "${family}"`, missing.join(''))
    missing = missing.filter((letter) => !faces.some((face) => hasLetter(face.unicodeRange, letter)))
  }
}

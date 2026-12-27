/** Korean particles depend on whether the word before them ends in a consonant. */
export function endsInConsonant(word: string): boolean {
  const text = word.trim().replace(/[\s"'’”)\]!?.,~]+$/, '')
  const last = text.slice(-1)
  const code = last.charCodeAt(0)
  if (code >= 0xac00 && code <= 0xd7a3) return (code - 0xac00) % 28 !== 0
  // Digits as they are read in Korean: 영, 일, 삼, 육, 칠, 팔 end in a consonant.
  if (/\d/.test(last)) return '013678'.includes(last)
  // English as it is said in Korean: Pokemon 포켓몬 and King 킹 end in one, Joker 조커 does not.
  return /([lmn]|ng)$/i.test(text) || /(^|[^a-z])[A-Z]*R$/.test(text)
}

const PAIRS = { 을: '를', 은: '는', 이: '가', 과: '와' } as const

export function withJosa(word: string, josa: keyof typeof PAIRS): string {
  return `${word}${endsInConsonant(word) ? josa : PAIRS[josa]}`
}

/** `‘기생충’을`: the quotes do not change the particle. */
export function quoted(title: string, josa?: keyof typeof PAIRS): string {
  const text = `‘${title}’`
  return josa ? `${text}${withJosa(title, josa).slice(title.length)}` : text
}

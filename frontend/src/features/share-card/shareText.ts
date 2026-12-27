import type { Report } from '../../api/reports'

export function reportNumbers(report: Report): string {
  return report.theme === 'movie'
    ? `취향 점수 ${report.score}점, ${report.grade}`
    : `음악 취향 나이 ${report.tasteAge}세, 희소성 상위 ${report.rarityPercent}%`
}

/** The text that is shared or copied with the picture. */
export function shareText(report: Report, link: string): string {
  const theme = report.theme === 'movie' ? '영화' : '음악'
  return [
    `내 ${theme} 취향 캐릭터는 ‘${report.character.name}’`,
    report.oneLiner,
    reportNumbers(report),
    report.character.keywords.map((keyword) => `#${keyword.replace(/\s+/g, '')}`).join(' '),
    `나도 해보기 ${link}`,
  ].join('\n')
}

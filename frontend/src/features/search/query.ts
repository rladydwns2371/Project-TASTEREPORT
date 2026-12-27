import type { Work, WorkType } from '../../themes'

export function tidyQuery(text: string): string {
  return text.replace(/\s+/g, ' ').trim()
}

/**
 * Drops letters that are not a syllable yet, so `인터ㅅ` searches for `인터`.
 * Outside catalogs find nothing for half a syllable. Our own film list reads it key by key.
 */
export function dropPartialSyllable(query: string): string {
  return query.replace(/[ㄱ-ㅎㅏ-ㅣ]+$/, '').trim()
}

/** One letter is enough for the film list. Apple needs two, or a whole syllable such as 비 or 숨. */
export function isSearchable(type: WorkType, query: string): boolean {
  return type === 'movie' ? query.length >= 1 : query.length >= 2 || /^[가-힣]$/.test(query)
}

export function describeWork(work: Work): string {
  if (work.provider === 'manual') return '직접 입력한 제목'
  const parts =
    work.type === 'movie'
      ? [work.year, work.subtitle, work.detail]
      : work.type === 'track'
        ? [work.subtitle, work.detail]
        : [work.subtitle, work.detail && `노래 ‘${work.detail}’`]
  return parts.filter(Boolean).join(' · ')
}

/** Splits a title around the typed part, so the list can highlight it. */
export function splitMatch(title: string, query: string): [string, string, string] {
  const start = query ? title.toLowerCase().indexOf(query.toLowerCase()) : -1
  if (start < 0) return [title, '', '']
  return [title.slice(0, start), title.slice(start, start + query.length), title.slice(start + query.length)]
}

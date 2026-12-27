import { useEffect, useState } from 'react'
import type { Report } from '../../api/reports'
import { renderCard } from './renderCard'

export type ShareCard =
  | { status: 'drawing' }
  | { status: 'ready'; file: File; url: string }
  | { status: 'failed' }

const NAMES = { movie: '영화', music: '음악' }

const NO_PICKS: string[] = []

/** Draws the card, and once more when the recommendations arrive. */
export function useShareCard(report: Report | null, picks = NO_PICKS): ShareCard {
  const [card, setCard] = useState<ShareCard>({ status: 'drawing' })
  const titles = picks.join('\n')

  useEffect(() => {
    if (!report) return
    let isCurrent = true
    renderCard(report, titles ? titles.split('\n') : NO_PICKS).then(
      (blob) => {
        if (!isCurrent) return
        const name = `${NAMES[report.theme]}-취향-성적표-${report.character.name.replace(/[\\/:*?"<>|\s]+/g, '-')}.png`
        const file = new File([blob], name, { type: 'image/png' })
        setCard({ status: 'ready', file, url: URL.createObjectURL(blob) })
      },
      () => {
        // The card without the recommendations is still a good card.
        if (isCurrent) setCard((drawn) => (drawn.status === 'ready' ? drawn : { status: 'failed' }))
      },
    )
    return () => {
      isCurrent = false
    }
  }, [report, titles])

  // The old picture stays usable until the new one has taken its place.
  useEffect(() => {
    if (card.status === 'ready') return () => URL.revokeObjectURL(card.url)
  }, [card])

  return card
}

import type { Report } from '../../api/reports'
import { useInView } from '../../shared/useInView'
import { reportNumbers } from '../share-card/shareText'
import { useShareCard } from '../share-card/useShareCard'
import styles from './SampleCards.module.css'
import { SAMPLES } from './samples'

/** Drawn by the same code as the card that users save, so the examples cannot go out of date. */
export function SampleCards() {
  const [ref, isInView] = useInView<HTMLDivElement>()
  return (
    <div className={styles.cards} ref={ref}>
      {SAMPLES.map(({ report, picks }) => (
        <SampleCard isInView={isInView} key={report.theme} picks={picks} report={report} />
      ))}
    </div>
  )
}

function SampleCard({ report, picks, isInView }: { report: Report; picks: string[]; isInView: boolean }) {
  const card = useShareCard(isInView ? report : null, picks)
  return (
    <figure className={styles.card}>
      <span className={styles.frame}>
        {card.status === 'ready' ? (
          <img alt={`${report.character.name}, ${reportNumbers(report)}`} src={card.url} />
        ) : null}
      </span>
      <figcaption>예시: {report.theme === 'movie' ? '영화' : '음악'} 취향</figcaption>
    </figure>
  )
}

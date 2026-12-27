import type { MovieReport } from '../../api/reports'
import styles from './Sheet.module.css'

/** A ticket: the score on the stub, the comment on the part you keep. */
export function MovieScore({ report }: { report: MovieReport }) {
  return (
    <section className={`${styles.sheet} ${styles.ticket}`}>
      <div className={styles.stub}>
        <div>
          <h2>재미로 매긴 취향 점수</h2>
          <p className={styles.score}>
            {report.score}
            <span>점</span>
          </p>
        </div>
        <p className={report.grade.length > 3 ? styles.stamp : `${styles.stamp} ${styles.short}`}>
          <span className="sr-only">등급</span> {report.grade}
        </p>
      </div>
      <Comment highlight={report.highlight} oneLiner={report.oneLiner} />
    </section>
  )
}

export function Comment({ oneLiner, highlight }: { oneLiner: string; highlight: string }) {
  return (
    <div className={styles.comment}>
      <h2>종합 의견</h2>
      <blockquote>{oneLiner}</blockquote>
      <p>{highlight}</p>
    </div>
  )
}

import type { CSSProperties } from 'react'
import type { MusicReport } from '../../api/reports'
import { Comment } from './MovieScore'
import styles from './Sheet.module.css'

type MusicProfileProps = { report: MusicReport; hasRecord: boolean }

/** The back of a record sleeve, with the record looking out at the top if there is room. */
export function MusicProfile({ report, hasRecord }: MusicProfileProps) {
  return (
    <div className={styles.album}>
      {hasRecord ? <div aria-hidden="true" className={styles.record} /> : null}
      <section className={`${styles.sheet} ${styles.sleeve}`}>
        <div className={styles.facts}>
          <div>
            <h2>음악 취향 나이</h2>
            <p className={styles.score}>
              {report.tasteAge}
              <span>세</span>
            </p>
            <p>{report.tasteAgeLabel}</p>
          </div>
          <div>
            <h2>취향의 희소성</h2>
            <p className={styles.score}>
              <span>상위</span>
              {report.rarityPercent}
              <span>%</span>
            </p>
            <p>통계가 아닌 재미용 추정이에요</p>
          </div>
        </div>
        <div className={styles.energy}>
          <h2>선곡 에너지</h2>
          <div
            aria-label={`테토력 ${report.tetoPercent}, 에겐력 ${report.egenPercent}`}
            className={styles.split}
            role="img"
            style={{ '--teto': `${report.tetoPercent}fr`, '--egen': `${report.egenPercent}fr` } as CSSProperties}
          >
            <span>
              테토력 <b>{report.tetoPercent}</b>
            </span>
            <span>
              에겐력 <b>{report.egenPercent}</b>
            </span>
            <i />
            <i />
          </div>
          <p>{report.energyReason}</p>
        </div>
        <Comment highlight={report.highlight} oneLiner={report.oneLiner} />
      </section>
    </div>
  )
}

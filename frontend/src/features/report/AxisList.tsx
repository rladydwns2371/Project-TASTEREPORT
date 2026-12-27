import type { CSSProperties } from 'react'
import type { Axis } from '../../api/reports'
import styles from './AxisList.module.css'
import { describeLean, NEUTRAL, strongestAxes } from './axes'

/** Both words of an axis are good things, so the scale shows a position and not an amount. */
export function AxisList({ axes }: { axes: Axis[] }) {
  const [strongest] = strongestAxes(axes, 1)
  return (
    <ul className={styles.list}>
      {axes.map((axis) => (
        <li data-strongest={axis === strongest} key={`${axis.left}:${axis.right}`}>
          <span className={styles.left} data-lean={axis.score < NEUTRAL}>
            {axis.left}
          </span>
          <span className={styles.right} data-lean={axis.score > NEUTRAL}>
            {axis.right}
          </span>
          <span
            aria-hidden="true"
            className={styles.track}
            style={{ '--score': `${axis.score}%` } as CSSProperties}
          >
            <i />
          </span>
          <span className={styles.summary}>
            {describeLean(axis)}
            {axis === strongest ? <b>가장 뚜렷한 축</b> : null}
          </span>
        </li>
      ))}
    </ul>
  )
}

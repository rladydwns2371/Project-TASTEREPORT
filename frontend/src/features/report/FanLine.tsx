import type { FanLine as Line } from '../../api/reports'
import styles from './FanLine.module.css'

/** Holds its place while the line is on its way, so the report below does not jump. */
export function FanLine({ fanLine }: { fanLine: Line | null | undefined }) {
  if (fanLine === null) return null
  return (
    <div aria-busy={!fanLine} aria-live="polite" className={styles.fanLine}>
      <p className={styles.about}>{fanLine ? `‘${fanLine.about}’ 팬끼리는 알죠` : '팬끼리는 알죠'}</p>
      <p className={styles.line}>{fanLine ? fanLine.line : '통하는 이야기를 떠올리고 있어요.'}</p>
    </div>
  )
}

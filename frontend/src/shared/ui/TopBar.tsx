import type { ReactNode } from 'react'
import styles from './TopBar.module.css'

type TopBarProps = { children?: ReactNode; below?: ReactNode; inverted?: boolean }

/** Going home keeps the answers, so the logo is a plain link and needs no warning. */
export function TopBar({ children, below, inverted = false }: TopBarProps) {
  return (
    <header>
      <div className={inverted ? `${styles.bar} ${styles.inverted}` : styles.bar}>
        <a aria-label="TASTE REPORT 홈" className={styles.logo} href="#/">
          TASTE <b>REPORT</b>
        </a>
        {children ? <div className={styles.side}>{children}</div> : null}
      </div>
      {below}
    </header>
  )
}

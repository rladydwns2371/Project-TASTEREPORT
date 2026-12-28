import type { ReactNode } from 'react'
import styles from './TopBar.module.css'

type TopBarProps = { children?: ReactNode; below?: ReactNode }

/** Going home keeps the answers, so the logo is a plain link and needs no warning. */
export function TopBar({ children, below }: TopBarProps) {
  return (
    <header>
      <div className={styles.bar}>
        <a aria-label="TASTE REPORT 홈" className={styles.logo} href="#/">
          TASTE REPORT
        </a>
        {children ? <div className={styles.side}>{children}</div> : null}
      </div>
      {below}
    </header>
  )
}

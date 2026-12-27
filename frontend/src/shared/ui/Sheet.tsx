import { useEffect, useRef, type ReactNode } from 'react'
import { Icon } from './Icon'
import styles from './Sheet.module.css'

type SheetProps = {
  isOpen: boolean
  onClose: () => void
  title: string
  /** `dialog` is a small centred question. `sheet` slides up from the bottom on phones. */
  variant?: 'dialog' | 'sheet'
  children: ReactNode
}

/** The browser's own dialog brings the focus trap, the Escape key and the inert background. */
export function Sheet({ isOpen, onClose, title, variant = 'dialog', children }: SheetProps) {
  const ref = useRef<HTMLDialogElement>(null)

  useEffect(() => {
    const dialog = ref.current
    if (!dialog) return
    if (isOpen && !dialog.open) dialog.showModal()
    if (!isOpen && dialog.open) dialog.close()
  }, [isOpen])

  return (
    <dialog
      aria-label={title}
      className={`${styles.dialog} ${styles[variant]}`}
      onClick={(event) => {
        // The dialog element itself is only hit when the click lands on the backdrop.
        if (event.target === event.currentTarget) onClose()
      }}
      onClose={onClose}
      ref={ref}
    >
      <div className={styles.panel}>
        <div className={styles.header}>
          <h2>{title}</h2>
          <button aria-label="닫기" className={styles.close} onClick={onClose} type="button">
            <Icon name="close" />
          </button>
        </div>
        {children}
      </div>
    </dialog>
  )
}

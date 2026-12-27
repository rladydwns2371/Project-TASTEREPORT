import { useState } from 'react'
import { navigate } from '../../app/useRoute'
import { resetTheme } from '../../session/analysis'
import type { Theme } from '../../themes'
import { Icon } from './Icon'
import styles from './RestartButton.module.css'
import { Sheet } from './Sheet'

/** Deleting answers cannot be undone, so this is the one place that asks first. */
export function RestartButton({ theme, label = '처음부터 다시' }: { theme: Theme; label?: string }) {
  const [isAsking, setAsking] = useState(false)
  return (
    <>
      <button className="text-button" onClick={() => setAsking(true)} type="button">
        <Icon name="refresh" size={17} /> {label}
      </button>
      <Sheet isOpen={isAsking} onClose={() => setAsking(false)} title="처음부터 다시 할까요?">
        <p>{theme.name} 답변과 결과가 모두 지워지고, 되돌릴 수 없어요.</p>
        <div className={styles.actions}>
          <button className="button" onClick={() => setAsking(false)} type="button">
            그대로 둘게요
          </button>
          <button
            className="button button-primary"
            onClick={() => {
              setAsking(false)
              resetTheme(theme.id)
              navigate({ page: 'question', theme: theme.id, index: 0 })
            }}
            type="button"
          >
            지우고 다시 하기
          </button>
        </div>
      </Sheet>
    </>
  )
}

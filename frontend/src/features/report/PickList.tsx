import { useRef } from 'react'
import type { Recommendation } from '../../api/reports'
import type { Picks } from '../../session/store'
import { measure } from '../../shared/measure'
import { Cover } from '../../shared/ui/Cover'
import { Icon } from '../../shared/ui/Icon'
import type { Theme } from '../../themes'
import styles from './PickList.module.css'

const PICK_COUNT = 3

export function PickList({ theme, picks, onRetry }: { theme: Theme; picks: Picks; onRetry: () => void }) {
  const isLoading = picks.status === 'loading'
  const statusRef = useRef<HTMLParagraphElement>(null)
  return (
    <div>
      <p className={styles.status} ref={statusRef} role="status" tabIndex={-1}>
        {isLoading
          ? `추천할 ${theme.workName}가 실제로 있는지 하나씩 확인하고 있어요.`
          : picks.items.length
            ? '고른 작품은 빼고, 실제로 있는 것만 골랐어요.'
            : ''}
      </p>
      <ol aria-busy={isLoading} className={styles.list}>
        {picks.items.map((item, index) => (
          <Pick item={item} key={`${item.title}:${item.creator}`} position={index + 1} theme={theme} />
        ))}
        {isLoading
          ? Array.from({ length: PICK_COUNT - picks.items.length }, (_, index) => (
              <li aria-hidden="true" className={styles.waiting} key={index}>
                <span className={theme.id === 'movie' ? styles.poster : styles.square} />
                <span className={styles.bars}>
                  <i />
                  <i />
                  <i />
                </span>
              </li>
            ))
          : null}
      </ol>
      {picks.message ? (
        <div className={styles.message}>
          <p>{picks.message}</p>
          {picks.retryable ? (
            <button
              className="button"
              onClick={() => {
                onRetry()
                // This button disappears. Without a new place, the keyboard would start at the top again.
                statusRef.current?.focus({ preventScroll: true })
              }}
              type="button"
            >
              <Icon name="refresh" size={18} /> 추천 다시 받기
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  )
}

function Pick({ theme, item, position }: { theme: Theme; item: Recommendation; position: number }) {
  const isMovie = theme.id === 'movie'
  const facts = isMovie ? [item.year, item.creator] : [item.creator, item.year]
  return (
    <li className={styles.pick}>
      <Cover
        className={isMovie ? styles.poster : styles.square}
        imageUrl={item.imageUrl}
        note={isMovie ? item.year : undefined}
        shape={isMovie ? 'poster' : 'square'}
        title={item.title}
      />
      <div className={styles.text}>
        <h3>{item.title}</h3>
        <p className={styles.facts}>{[...facts, item.genre].filter(Boolean).join(' · ')}</p>
        <p>{item.reason}</p>
        <p className={styles.links}>
          {item.url ? (
            <a
              href={item.url}
              onClick={() => measure('pick_click', { theme: theme.id, position })}
              rel="noreferrer"
              target="_blank"
            >
              {isMovie ? '작품 정보' : 'Apple에서 듣기'} <Icon name="external" size={15} />
            </a>
          ) : null}
          {item.imageUrl && item.imageCredit ? (
            <small>
              {item.imageCredit.url ? (
                <a href={item.imageCredit.url} rel="noreferrer" target="_blank">
                  이미지: {item.imageCredit.label}
                </a>
              ) : (
                `이미지: ${item.imageCredit.label}`
              )}
            </small>
          ) : null}
        </p>
      </div>
    </li>
  )
}

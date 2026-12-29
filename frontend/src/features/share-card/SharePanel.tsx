import { useEffect, useState } from 'react'
import type { Report } from '../../api/reports'
import { inAppBrowser, measure } from '../../shared/measure'
import { Icon } from '../../shared/ui/Icon'
import styles from './SharePanel.module.css'
import { reportNumbers, shareText } from './shareText'
import { useShareCard } from './useShareCard'

/** The tags tell a visitor who came through a shared card from one who came through a reel. */
const siteLink = () =>
  `${window.location.origin}${window.location.pathname}?utm_source=share&utm_medium=card`

/** Browsers inside apps can drop a download without telling the page. */
const IS_IN_APP = inAppBrowser() !== null

export function SharePanel({ report, picks }: { report: Report; picks: string[] }) {
  const card = useShareCard(report, picks)
  const [message, setMessage] = useState('')
  const file = card.status === 'ready' ? card.file : null
  const canShare = file !== null && Boolean(navigator.canShare?.({ files: [file] }))

  useEffect(() => {
    if (!message) return
    const timer = window.setTimeout(() => setMessage(''), 3_000)
    return () => window.clearTimeout(timer)
  }, [message])

  const share = async () => {
    if (!file) return
    measure('share_open', { theme: report.theme })
    try {
      await navigator.share({ files: [file], text: shareText(report, siteLink()) })
      measure('share_done', { theme: report.theme })
    } catch (error) {
      // Closing the share menu is not a problem worth a message.
      if (error instanceof DOMException && error.name === 'AbortError') return
      setMessage('공유 창을 열지 못했어요. 이미지로 저장해 주세요.')
    }
  }

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(shareText(report, siteLink()))
      measure('text_copy', { theme: report.theme })
      setMessage('결과를 글로 복사했어요')
    } catch {
      setMessage('복사하지 못했어요. 이미지로 저장해 주세요.')
    }
  }

  return (
    <aside aria-label="공유 카드" className={styles.panel}>
      <div className={styles.sticky}>
        <h2>한 장으로 간직하기</h2>
        <div className={styles.frame}>
          {card.status === 'ready' ? (
            <img
              alt={`공유 카드: ${report.character.name}. ${reportNumbers(report)}. ${report.oneLiner}`}
              height="1920"
              src={card.url}
              width="1080"
            />
          ) : (
            <p role="status">
              {card.status === 'drawing' ? '카드를 그리고 있어요' : '이 브라우저에서는 카드를 그리지 못했어요'}
            </p>
          )}
        </div>
        <p className={styles.tip}>
          {IS_IN_APP
            ? '저장이 안 되면 이미지를 길게 누르거나 화면을 캡처해 주세요.'
            : '이미지를 길게 눌러도 저장할 수 있어요.'}
        </p>

        <div className={styles.actions}>
          {canShare ? (
            <button className="button button-primary" onClick={() => void share()} type="button">
              <Icon name="share" /> 공유하기
            </button>
          ) : null}
          {card.status === 'ready' ? (
            <a
              className={canShare ? 'button' : 'button button-primary'}
              download={card.file.name}
              href={card.url}
              onClick={() => {
                measure('card_save', { theme: report.theme })
                setMessage(IS_IN_APP ? '사진첩에 없으면 화면을 캡처해 주세요' : '카드 이미지를 저장했어요')
              }}
            >
              <Icon name="download" /> 이미지 저장
            </a>
          ) : null}
          <button aria-label="결과를 글로 복사" className="button" onClick={() => void copy()} type="button">
            <Icon name="copy" /> <span>글로 복사</span>
          </button>
          <p className={message ? styles.toast : 'sr-only'} role="status">
            {message}
          </p>
        </div>
      </div>
    </aside>
  )
}

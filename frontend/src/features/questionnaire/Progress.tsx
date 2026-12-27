import { answerState } from '../../session/answers'
import type { Answers, Theme } from '../../themes'
import styles from './Progress.module.css'

type ProgressProps = { theme: Theme; answers: Answers; currentIndex: number }

export function Progress({ theme, answers, currentIndex }: ProgressProps) {
  const total = theme.questions.length
  return (
    <div
      aria-label="질문 진행"
      aria-valuemax={total}
      aria-valuemin={1}
      aria-valuenow={currentIndex + 1}
      aria-valuetext={`${total}개 중 ${currentIndex + 1}번째 질문`}
      className={styles.progress}
      role="progressbar"
    >
      <span className={styles.steps}>
        {theme.questions.map((question, index) => (
          <i
            className={index === currentIndex ? styles.current : undefined}
            data-state={answerState(question, answers[question.id])}
            key={question.id}
          />
        ))}
      </span>
      <span className={styles.count}>
        <b>{currentIndex + 1}</b> / {total}
      </span>
    </div>
  )
}

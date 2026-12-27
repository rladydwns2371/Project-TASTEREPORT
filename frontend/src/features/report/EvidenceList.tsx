import type { Report } from '../../api/reports'
import { toHash } from '../../app/routes'
import { Cover } from '../../shared/ui/Cover'
import { Icon } from '../../shared/ui/Icon'
import type { Answers, Theme } from '../../themes'
import styles from './EvidenceList.module.css'

type EvidenceListProps = { theme: Theme; answers: Answers; evidence: Report['evidence'] }

/** Every finding points back to the answer it came from. */
export function EvidenceList({ theme, answers, evidence }: EvidenceListProps) {
  return (
    <ul className={styles.list}>
      {evidence.map(({ questionId, observation }) => {
        const index = theme.questions.findIndex((question) => question.id === questionId)
        const question = theme.questions[index]
        const works = answers[questionId]?.works?.slice(0, 3) ?? []
        return (
          <li key={`${questionId}:${observation}`}>
            {works.length ? (
              <span className={styles.covers}>
                {works.map((work) => (
                  <Cover
                    className={work.type === 'movie' ? styles.poster : styles.square}
                    imageUrl={work.imageUrl}
                    key={`${work.provider}:${work.id}`}
                    shape={work.type === 'movie' ? 'poster' : 'square'}
                    title={work.title}
                  />
                ))}
              </span>
            ) : null}
            <div>
              <p>{observation}</p>
              {question ? (
                <a href={toHash({ page: 'question', theme: theme.id, index })}>
                  {question.label} 답변 보기 <Icon name="arrow-right" size={16} />
                </a>
              ) : null}
            </div>
          </li>
        )
      })}
    </ul>
  )
}

import { toHash } from '../../app/routes'
import { answerState, countMissing, describeAnswer, firstMissing, missingPart } from '../../session/answers'
import { isResultCurrent, useSession } from '../../session/store'
import { Cover } from '../../shared/ui/Cover'
import { Icon } from '../../shared/ui/Icon'
import { RestartButton } from '../../shared/ui/RestartButton'
import { TopBar } from '../../shared/ui/TopBar'
import { useDocumentTitle } from '../../shared/useDocumentTitle'
import { useScreenFocus } from '../../shared/useScreenFocus'
import type { Answer, Question, Theme } from '../../themes'
import { analyze } from '../analysis/analyze'
import styles from './ReviewScreen.module.css'

export function ReviewScreen({ theme }: { theme: Theme }) {
  const session = useSession(theme.id)
  const { answers } = session
  const headingRef = useScreenFocus<HTMLHeadingElement>()
  const missing = countMissing(theme, answers)
  useDocumentTitle(`답변 확인 · ${theme.name} 취향 성적표`)

  return (
    <div className={styles.screen}>
      <TopBar>
        <RestartButton theme={theme} />
      </TopBar>
      <main className={styles.main}>
        <header className={styles.heading}>
          <h1 ref={headingRef} tabIndex={-1}>
            이 {theme.id === 'movie' ? '답변' : '선곡'}들로 취향을 읽어볼게요.
          </h1>
          <p>답마다 읽는 무게가 달라요. 바꾸고 싶은 답은 눌러서 고칠 수 있어요.</p>
          <p>분석을 누르면 생성형 AI가 이 답변을 읽고 결과를 써요.</p>
        </header>

        <div className={styles.groups}>
          {theme.groups.map((group) => (
            <section className={styles.group} key={group.title}>
              <h2>{group.title}</h2>
              <p>{group.note}</p>
              <ul>
                {group.questionIds.map((id) => {
                  const index = theme.questions.findIndex((question) => question.id === id)
                  return (
                    <li key={id}>
                      <AnswerRow
                        answer={answers[id]}
                        href={toHash({ page: 'question', theme: theme.id, index })}
                        question={theme.questions[index]}
                      />
                    </li>
                  )
                })}
              </ul>
            </section>
          ))}
        </div>

        <footer className={styles.actions}>
          <p>
            {missing ? (
              <>
                <b>{missing}개 질문</b>이 비어 있어요
              </>
            ) : (
              <>
                <b>{theme.questions.length}개 질문</b>을 모두 확인했어요
              </>
            )}
          </p>
          {isResultCurrent(session) ? (
            <a className="button" href={toHash({ page: 'report', theme: theme.id })}>
              지난 결과 보기
            </a>
          ) : null}
          {missing ? (
            <a
              className="button button-primary"
              href={toHash({ page: 'question', theme: theme.id, index: firstMissing(theme, answers) })}
            >
              빈 질문으로 가기 <Icon name="arrow-right" />
            </a>
          ) : (
            <button className="button button-primary" onClick={() => analyze(theme)} type="button">
              내 취향 분석하기 <Icon name="arrow-right" />
            </button>
          )}
        </footer>
      </main>
    </div>
  )
}

function AnswerRow({ question, answer, href }: { question: Question; answer?: Answer; href: string }) {
  const isMissing = missingPart(question, answer) !== null
  const works = answer?.works ?? []
  const isPlain = answerState(question, answer) !== 'answered'
  return (
    <a className={isMissing ? `${styles.row} ${styles.missing}` : styles.row} href={href}>
      {works.length ? (
        <span className={styles.covers}>
          {works.slice(0, 3).map((work) => (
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
      <span className={styles.text}>
        <small>{question.label}</small>
        <span data-plain={isPlain}>{describeAnswer(question, answer)}</span>
      </span>
      <span className={styles.edit}>
        <Icon name={isMissing ? 'plus' : 'pencil'} size={17} />
        <span>{isMissing ? '답하기' : '고치기'}</span>
      </span>
    </a>
  )
}

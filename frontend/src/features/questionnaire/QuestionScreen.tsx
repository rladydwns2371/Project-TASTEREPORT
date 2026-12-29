import { useEffect, useRef, useState } from 'react'
import type { Location } from '../../app/useRoute'
import { navigate } from '../../app/useRoute'
import { answerState, missingPart, worksElsewhere } from '../../session/answers'
import { saveAnswer, useSession } from '../../session/store'
import { measure } from '../../shared/measure'
import { prefersReducedMotion } from '../../shared/motion'
import { Icon } from '../../shared/ui/Icon'
import { Sheet } from '../../shared/ui/Sheet'
import { TopBar } from '../../shared/ui/TopBar'
import { useDocumentTitle } from '../../shared/useDocumentTitle'
import type { Answer, Theme } from '../../themes'
import { AnswerTray } from './AnswerTray'
import { ChoiceField } from './ChoiceField'
import { Progress } from './Progress'
import styles from './QuestionScreen.module.css'
import { TextField } from './TextField'
import { WorkField } from './WorkField'

type QuestionScreenProps = {
  theme: Theme
  index: number
  direction: Location['direction']
  /** The very first screen of a visit does not take the focus away from the address bar. */
  isFirst: boolean
}

/** Draws the eye to the part that is still missing. */
function shake(element: HTMLElement) {
  if (prefersReducedMotion()) return
  const steps = [0, -7, 7, -7, 7, 0].map((x) => `translateX(${x}px)`)
  element.animate({ transform: steps }, { duration: 360, easing: 'ease' })
}

export function QuestionScreen({ theme, index, direction, isFirst }: QuestionScreenProps) {
  const { answers } = useSession(theme.id)
  const question = theme.questions[index]
  const answer = answers[question.id]
  const total = theme.questions.length
  const missing = missingPart(question, answer)
  const isEmpty = answerState(question, answer) === 'empty'
  const isLast = index === total - 1
  // With all other questions done the user is only correcting something, so go straight back.
  const isCorrecting = theme.questions.every(
    (other) => other === question || answerState(other, answers[other.id]) !== 'empty',
  )
  const isEnd = isLast || isCorrecting
  const title = question.personalTitle?.(answers) ?? question.title

  const headingRef = useRef<HTMLHeadingElement>(null)
  const inputRef = useRef<HTMLInputElement & HTMLTextAreaElement>(null)
  const nextRef = useRef<HTMLButtonElement>(null)
  const fieldRef = useRef<HTMLDivElement>(null)
  const [isNudged, setNudged] = useState(false)
  // The question the answer list was opened on, so the list is gone as soon as another one is shown.
  // Clearing a flag later would be too late: the heading cannot take the focus behind an open dialog.
  const [trayQuestion, setTrayQuestion] = useState<string | null>(null)
  const isTrayOpen = trayQuestion === question.id
  const closeTray = () => setTrayQuestion(null)
  useDocumentTitle(`${index + 1}/${total} ${question.label} · ${theme.name} 취향 성적표`)

  useEffect(() => {
    setNudged(false)
    setTrayQuestion(null)
    window.scrollTo(0, 0)
    // On a phone, focusing the field would open the keyboard over the question.
    const canType = window.matchMedia('(hover: hover) and (pointer: fine)').matches
    if (canType && inputRef.current) inputRef.current.focus({ preventScroll: true })
    else if (!isFirst) headingRef.current?.focus({ preventScroll: true })
  }, [question.id, isFirst])

  const update = (next: Answer) => {
    if (!Object.keys(answers).length) measure('quiz_start', { theme: theme.id })
    saveAnswer(theme.id, question.id, next)
  }

  const goNext = (skipped: boolean) => {
    measure('question_done', { theme: theme.id, question: question.id, step: index + 1, skipped })
    if (isEnd) navigate({ page: 'review', theme: theme.id })
    else navigate({ page: 'question', theme: theme.id, index: index + 1 })
  }

  const onNext = () => {
    if (missing) {
      setNudged(true)
      if (fieldRef.current) shake(fieldRef.current)
      if (inputRef.current) inputRef.current.focus()
      else headingRef.current?.focus()
      return
    }
    if (isEmpty) update({ skip: 'none' })
    goNext(isEmpty || Boolean(answer?.skip))
  }

  const nextLabel =
    missing ??
    (isEmpty
      ? isEnd
        ? '건너뛰고 답변 확인'
        : '건너뛰기'
      : isEnd
        ? '답변 확인하기'
        : '다음 질문')

  const trayProps = { answers, currentIndex: index, theme }

  return (
    <div className={styles.screen}>
      <TopBar below={<Progress answers={answers} currentIndex={index} theme={theme} />}>
        <button className={styles.trayButton} onClick={() => setTrayQuestion(question.id)} type="button">
          <Icon name="list" size={18} /> 내 답변
        </button>
      </TopBar>

      <div className={styles.layout}>
        <main className={styles.main} data-direction={direction} key={question.id}>
          <header className={styles.heading}>
            <h1 id="question-title" ref={headingRef} tabIndex={-1}>
              {title.split('\n').map((line) => (
                <span key={line}>{line} </span>
              ))}
            </h1>
            {question.guide ? <p>{question.guide}</p> : null}
          </header>

          <div className={styles.field} ref={fieldRef}>
            {question.input === 'choices' ? (
              <ChoiceField answer={answer} onChange={update} question={question} />
            ) : null}
            {question.input === 'works' ? (
              <WorkField
                answer={answer}
                inputRef={inputRef}
                nextRef={nextRef}
                onChange={update}
                question={question}
                used={worksElsewhere(theme, answers, question.id, question.workType)}
              />
            ) : null}
            {question.input === 'text' ? (
              <TextField
                about={answers[question.about]?.works?.[0]}
                answer={answer}
                inputRef={inputRef}
                onChange={update}
                question={question}
              />
            ) : null}

            {question.skips ? (
              <div className={styles.skips}>
                {question.skips.map((skip) => (
                  <button
                    aria-pressed={answer?.skip === skip.reason}
                    key={skip.reason}
                    onClick={() => {
                      update({ skip: skip.reason })
                      goNext(true)
                    }}
                    type="button"
                  >
                    {answer?.skip === skip.reason ? <Icon name="check" size={16} /> : null}
                    {skip.label}
                  </button>
                ))}
              </div>
            ) : null}
          </div>

          <footer className={styles.actions}>
            {index > 0 ? (
              <button
                className={`button ${styles.back}`}
                onClick={() => navigate({ page: 'question', theme: theme.id, index: index - 1 })}
                type="button"
              >
                <Icon name="arrow-left" /> <span>이전</span>
              </button>
            ) : (
              <a className={`button ${styles.back}`} href="#/">
                <Icon name="arrow-left" /> <span>홈</span>
              </a>
            )}
            <button
              aria-disabled={Boolean(missing)}
              className={`button button-primary ${styles.next}`}
              onClick={onNext}
              ref={nextRef}
              type="button"
            >
              {nextLabel} {missing ? null : <Icon name="arrow-right" />}
            </button>
            <p className="sr-only" role="status">
              {isNudged && missing ? missing : ''}
            </p>
          </footer>
        </main>

        <aside className={styles.tray}>
          <AnswerTray {...trayProps} />
        </aside>
      </div>

      <Sheet isOpen={isTrayOpen} onClose={closeTray} title="내 답변" variant="sheet">
        {isTrayOpen ? <AnswerTray {...trayProps} onFollow={closeTray} /> : null}
      </Sheet>
    </div>
  )
}

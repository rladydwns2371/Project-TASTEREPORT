import { toHash } from '../../app/routes'
import { answerState, describeAnswer } from '../../session/answers'
import { Cover } from '../../shared/ui/Cover'
import { Icon } from '../../shared/ui/Icon'
import type { Answer, Answers, Question, Theme } from '../../themes'
import styles from './AnswerTray.module.css'

type AnswerTrayProps = {
  theme: Theme
  answers: Answers
  currentIndex: number
  /** Called for every link, also for the question that is already on the screen. */
  onFollow?: () => void
}

/** Shows every answer so far and jumps to any question. Films become a contact sheet, songs a track list. */
export function AnswerTray(props: AnswerTrayProps) {
  return (
    <nav aria-label="질문 이동">
      {props.theme.id === 'movie' ? <ContactSheet {...props} /> : <TrackList {...props} />}
    </nav>
  )
}

function linkProps({ theme, currentIndex, onFollow }: AnswerTrayProps, index: number) {
  return {
    'aria-current': index === currentIndex ? ('step' as const) : undefined,
    href: toHash({ page: 'question', theme: theme.id, index }),
    onClick: onFollow,
  }
}

function ContactSheet(props: AnswerTrayProps) {
  const { theme, answers, currentIndex } = props
  return (
    <ol className={styles.sheet}>
      {theme.questions.map((question, index) => (
        <li key={question.id}>
          <a className={styles.frame} {...linkProps(props, index)}>
            <span className={styles.edge}>
              <b>{question.number}</b> {question.label}
            </span>
            <span className="sr-only">{describeAnswer(question, answers[question.id])}</span>
            <span aria-hidden="true" className={styles.picture}>
              <Exposure answer={answers[question.id]} question={question} />
              {index === currentIndex ? <GreasePencil /> : null}
            </span>
          </a>
        </li>
      ))}
      <li>
        <a className={styles.frame} href={toHash({ page: 'review', theme: theme.id })}>
          <span className={styles.edge}>
            <b>END</b>
          </span>
          <span className={`${styles.exposure} ${styles.end}`}>
            답변 확인 <Icon name="arrow-right" size={16} />
          </span>
        </a>
      </li>
    </ol>
  )
}

function Exposure({ question, answer }: { question: Question; answer: Answer | undefined }) {
  const state = answerState(question, answer)
  if (state === 'skipped') return <span className={`${styles.exposure} ${styles.blank}`}>건너뜀</span>
  const work = answer?.works?.[0]
  if (work) {
    return (
      <span className={styles.exposure}>
        <Cover imageUrl={work.imageUrl} shape="frame" title={work.title} />
        {answer.works && answer.works.length > 1 ? (
          <span className={styles.more}>+{answer.works.length - 1}</span>
        ) : null}
      </span>
    )
  }
  if (state === 'empty') return <span className={`${styles.exposure} ${styles.unexposed}`} />
  if (question.input === 'choices') return <OptionIcons options={answer?.options} question={question} />
  return <span className={`${styles.exposure} ${styles.words}`}>{answer?.text}</span>
}

function OptionIcons({ question, options = [] }: { question: Question; options?: string[] }) {
  if (question.input !== 'choices') return null
  const icons = question.options.filter((option) => options.includes(option.value)).slice(0, 4)
  return (
    <span className={`${styles.exposure} ${styles.icons}`}>
      {icons.map(({ value, icon }) => (
        <img alt="" className="one-ink" key={value} src={`/openmoji/${icon}.svg`} />
      ))}
    </span>
  )
}

/** Editors circle the frame they are looking at on a contact sheet with a grease pencil. */
function GreasePencil() {
  return (
    <svg className={styles.pencil} preserveAspectRatio="none" viewBox="0 0 100 80">
      {/* The dark line underneath keeps the pencil visible on light frames. */}
      {[
        { stroke: 'var(--film)', strokeWidth: 8 },
        { stroke: 'var(--movie)', strokeWidth: 4 },
      ].map((line) => (
        <path
          d="M58 5C24 1 3 16 4 41c1 24 24 35 50 34 27-1 43-16 42-38C95 14 70 1 34 8"
          fill="none"
          key={line.stroke}
          strokeLinecap="round"
          vectorEffect="non-scaling-stroke"
          {...line}
        />
      ))}
    </svg>
  )
}

function TrackList(props: AnswerTrayProps) {
  const { theme } = props
  return (
    <div className={styles.sleeve}>
      <p className={styles.side}>
        <b>A</b> 나를 말하는 답
      </p>
      <ol>{theme.questions.slice(0, 5).map((question, index) => track(props, question, index))}</ol>
      <p className={styles.side}>
        <b>B</b> 순간의 선곡
      </p>
      <ol>
        {theme.questions.slice(5).map((question, offset) => track(props, question, offset + 5))}
      </ol>
      <a className={styles.finish} href={toHash({ page: 'review', theme: theme.id })}>
        답변 확인 <Icon name="arrow-right" size={17} />
      </a>
    </div>
  )
}

function track(props: AnswerTrayProps, question: Question, index: number) {
  const answer = props.answers[question.id]
  const work = answer?.works?.[0]
  return (
    <li key={question.id}>
      <a
        className={styles.track}
        data-state={answerState(question, answer)}
        {...linkProps(props, index)}
      >
        <span className={styles.number}>
          {index === props.currentIndex ? <Icon name="play" size={15} /> : index + 1}
        </span>
        <span className={styles.trackText}>
          <small>{question.label}</small>
          <span>{answerState(question, answer) === 'empty' ? '비어 있어요' : describeAnswer(question, answer)}</span>
        </span>
        {work ? <Cover className={styles.thumb} imageUrl={work.imageUrl} shape="square" title={work.title} /> : null}
      </a>
    </li>
  )
}

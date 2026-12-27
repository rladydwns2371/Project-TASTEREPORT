import type { RefObject } from 'react'
import { Cover } from '../../shared/ui/Cover'
import type { Answer, TextQuestion, Work } from '../../themes'
import styles from './TextField.module.css'

type TextFieldProps = {
  question: TextQuestion
  answer: Answer | undefined
  /** The work this text is about, picked one question earlier. */
  about: Work | undefined
  inputRef: RefObject<HTMLTextAreaElement | null>
  onChange: (answer: Answer) => void
}

export function TextField({ question, answer, about, inputRef, onChange }: TextFieldProps) {
  const text = answer?.text ?? ''
  return (
    <div className={styles.letter}>
      {about ? (
        <div className={styles.about}>
          <Cover imageUrl={about.imageUrl} note={about.year} shape="poster" title={about.title} />
          <p>{about.title}</p>
        </div>
      ) : null}
      <div className={styles.paper}>
        <textarea
          aria-labelledby="question-title"
          maxLength={question.maxLength}
          onChange={(event) => onChange({ text: event.target.value })}
          placeholder={question.placeholder}
          ref={inputRef}
          rows={5}
          value={text}
        />
        <Counter length={text.length} max={question.maxLength} />
      </div>
    </div>
  )
}

export function Counter({ length, max }: { length: number; max: number }) {
  return (
    <span className={styles.counter} data-near={length >= max * 0.9}>
      <span className="sr-only">글자 수</span> {length} / {max}
    </span>
  )
}

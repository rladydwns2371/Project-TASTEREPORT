import { useEffect, useRef, useState } from 'react'
import { toggleOption } from '../../session/answers'
import { Icon } from '../../shared/ui/Icon'
import type { Answer, ChoiceQuestion } from '../../themes'
import styles from './ChoiceField.module.css'

type ChoiceFieldProps = {
  question: ChoiceQuestion
  answer: Answer | undefined
  onChange: (answer: Answer) => void
}

export function ChoiceField({ question, answer, onChange }: ChoiceFieldProps) {
  const selected = answer?.options ?? []
  const [isOverLimit, setOverLimit] = useState(false)
  const otherRef = useRef<HTMLInputElement>(null)
  const isOther = selected.includes(question.other.option)
  // Twelve short names fit in three columns on a phone. Longer phrases need two.
  const isCompact = question.options.length > 10

  useEffect(() => {
    if (!isOverLimit) return
    const timer = window.setTimeout(() => setOverLimit(false), 3200)
    return () => window.clearTimeout(timer)
  }, [isOverLimit])

  const toggle = (option: string) => {
    const next = toggleOption(question, answer, option)
    setOverLimit(!next)
    if (!next) return
    onChange(next)
    if (option === question.other.option && !isOther) {
      window.requestAnimationFrame(() => otherRef.current?.focus())
    }
  }

  return (
    <fieldset aria-labelledby="question-title">
      <div className={isCompact ? `${styles.grid} ${styles.compact}` : styles.grid}>
        {question.options.map(({ value, icon }) => {
          const [name, note] = value.split(' · ')
          return (
            <label className={styles.option} key={value}>
              <input
                checked={selected.includes(value)}
                onChange={() => toggle(value)}
                type="checkbox"
              />
              <img alt="" className="one-ink" height="44" src={`/openmoji/${icon}.svg`} width="44" />
              <span className={styles.name}>
                {name}
                {note ? <small>{note}</small> : null}
              </span>
              <span className={styles.tick}>
                <Icon name="check" size={14} />
              </span>
            </label>
          )
        })}
      </div>

      <p className={isOverLimit ? `${styles.count} ${styles.warning}` : styles.count} role="status">
        {isOverLimit
          ? `${question.max}개까지 고를 수 있어요. 하나를 빼고 다시 골라주세요.`
          : question.max
            ? `${selected.length} / ${question.max} 선택`
            : `${selected.length}개 선택`}
      </p>

      {isOther ? (
        <label className={styles.other}>
          <span>{question.other.label}</span>
          <input
            maxLength={40}
            onChange={(event) => onChange({ ...answer, text: event.target.value })}
            placeholder={question.other.placeholder}
            ref={otherRef}
            type="text"
            value={answer?.text ?? ''}
          />
        </label>
      ) : null}
    </fieldset>
  )
}

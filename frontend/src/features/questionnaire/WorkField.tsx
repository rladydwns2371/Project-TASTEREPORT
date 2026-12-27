import type { RefObject } from 'react'
import { isSameWork } from '../../session/answers'
import { Cover } from '../../shared/ui/Cover'
import { Icon } from '../../shared/ui/Icon'
import type { Answer, Work, WorkQuestion } from '../../themes'
import { describeWork } from '../search/query'
import { WorkSearch } from '../search/WorkSearch'
import { Counter } from './TextField'
import styles from './WorkField.module.css'

type WorkFieldProps = {
  question: WorkQuestion
  answer: Answer | undefined
  /** Works from the other questions. */
  used: Work[]
  inputRef: RefObject<(HTMLInputElement & HTMLTextAreaElement) | null>
  nextRef: RefObject<HTMLButtonElement | null>
  onChange: (answer: Answer) => void
}

const afterRender = (run: () => void) => window.requestAnimationFrame(run)

export function WorkField({ question, answer, used, inputRef, nextRef, onChange }: WorkFieldProps) {
  const works = answer?.works ?? []
  const isSingle = question.max === 1

  const setWorks = (next: Work[]) => onChange({ works: next, text: answer?.text })

  const add = (work: Work) => {
    setWorks([...works, work])
    // Enter picks a work and moves on to whatever is needed next: the text, or the button.
    afterRender(() => {
      if (works.length + 1 < question.max || question.text) inputRef.current?.focus()
      else nextRef.current?.focus({ preventScroll: true })
    })
  }

  const remove = (work: Work) => {
    setWorks(works.filter((item) => !isSameWork(item, work)))
    afterRender(() => inputRef.current?.focus())
  }

  const move = (index: number, step: -1 | 1) => {
    const next = [...works]
    ;[next[index], next[index + step]] = [next[index + step], next[index]]
    setWorks(next)
  }

  return (
    <>
      {isSingle && works[0] ? <Pick onChangeWork={() => remove(works[0])} work={works[0]} /> : null}

      {!isSingle && works.length ? (
        <ol className={styles.list}>
          {works.map((work, index) => (
            <li key={`${work.provider}:${work.id}`}>
              {question.ranked ? <b className={styles.rank}>{index + 1}</b> : null}
              <Cover
                className={work.type === 'movie' ? styles.poster : styles.square}
                imageUrl={work.imageUrl}
                shape={work.type === 'movie' ? 'poster' : 'square'}
                title={work.title}
              />
              <span className={styles.text}>
                <strong>{work.title}</strong>
                <small>{describeWork(work)}</small>
              </span>
              {question.ranked && works.length > 1 ? (
                <span className={styles.order}>
                  <button
                    aria-label={`${work.title} 순위 올리기`}
                    disabled={index === 0}
                    onClick={() => move(index, -1)}
                    type="button"
                  >
                    <Icon name="up" size={18} />
                  </button>
                  <button
                    aria-label={`${work.title} 순위 내리기`}
                    className={styles.down}
                    disabled={index === works.length - 1}
                    onClick={() => move(index, 1)}
                    type="button"
                  >
                    <Icon name="down" size={18} />
                  </button>
                </span>
              ) : null}
              <button
                aria-label={`${work.title} 빼기`}
                className={styles.remove}
                onClick={() => remove(work)}
                type="button"
              >
                <Icon name="close" size={18} />
              </button>
            </li>
          ))}
        </ol>
      ) : null}

      {works.length < question.max ? (
        <WorkSearch
          hidden={question.hideUsed ? [...works, ...used] : works}
          inputRef={inputRef}
          key={question.id}
          labelledBy="question-title"
          onPick={add}
          placeholder={question.placeholder}
          suggestions={question.hideUsed || !isSingle ? [] : used}
          type={question.workType}
        />
      ) : null}

      {isSingle ? null : (
        <p className={styles.count}>
          {works.length} / {question.max} 선택
          {question.hideUsed && used.length ? `, 앞에서 고른 ${used.length}개는 이미 포함돼요` : ''}
        </p>
      )}

      {question.text && works[0] ? (
        <label className={styles.note}>
          <span>{question.text.label}</span>
          <span className={styles.noteBox}>
            <textarea
              maxLength={question.text.maxLength}
              onChange={(event) => onChange({ ...answer, text: event.target.value })}
              placeholder={question.text.placeholder}
              ref={inputRef}
              rows={question.text.maxLength > 100 ? 3 : 1}
              value={answer?.text ?? ''}
            />
            <Counter length={answer?.text?.length ?? 0} max={question.text.maxLength} />
          </span>
        </label>
      ) : null}
    </>
  )
}

function Pick({ work, onChangeWork }: { work: Work; onChangeWork: () => void }) {
  return (
    <div className={styles.pick}>
      <Cover
        className={styles.pickCover}
        imageUrl={work.imageUrl}
        note={work.year}
        shape={work.type === 'movie' ? 'poster' : 'square'}
        title={work.title}
      />
      <div className={styles.pickText}>
        <strong>{work.title}</strong>
        <p>{describeWork(work)}</p>
        {work.imageCredit ? (
          <a href={work.imageCredit.sourceUrl} rel="noreferrer" target="_blank">
            이미지: {work.imageCredit.creator} · {work.imageCredit.license}
          </a>
        ) : null}
        {work.provider === 'itunes' && work.url ? (
          <a href={work.url} rel="noreferrer" target="_blank">
            Apple에서 보기
          </a>
        ) : null}
        <button className="text-button" onClick={onChangeWork} type="button">
          <Icon name="refresh" size={17} /> 다시 고르기
        </button>
      </div>
    </div>
  )
}

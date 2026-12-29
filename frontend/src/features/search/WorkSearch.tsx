import { useEffect, useId, useRef, useState, type KeyboardEvent, type RefObject } from 'react'
import { isSameWork, manualWork } from '../../session/answers'
import { Cover } from '../../shared/ui/Cover'
import { measure } from '../../shared/measure'
import { prefersReducedMotion } from '../../shared/motion'
import { Icon } from '../../shared/ui/Icon'
import { useCountdown } from '../../shared/useCountdown'
import type { Work, WorkType } from '../../themes'
import { describeWork, splitMatch } from './query'
import styles from './WorkSearch.module.css'
import { useWorkSearch } from './useWorkSearch'

type WorkSearchProps = {
  type: WorkType
  placeholder: string
  labelledBy: string
  /** Works that cannot be picked again. */
  hidden: Work[]
  /** Works from earlier answers, offered before anything is typed. */
  suggestions: Work[]
  inputRef: RefObject<HTMLInputElement | null>
  onPick: (work: Work) => void
}

const HINTS: Record<WorkType, { tip: string; example: string }> = {
  movie: { tip: '제목 앞부분이나 초성만 적어도 찾아요.', example: '인터스, ㅇㅌㅅㅌㄹ' },
  artist: { tip: '한글 이름과 영어 이름 모두 찾을 수 있어요.', example: '아이유, IU' },
  track: { tip: '곡명과 가수를 같이 적으면 더 정확해요.', example: '밤편지 아이유' },
}

const SUGGESTION_TITLES: Record<WorkType, string> = {
  movie: '앞에서 고른 영화',
  artist: '앞에서 고른 가수',
  track: '앞에서 고른 곡',
}

export function WorkSearch(props: WorkSearchProps) {
  const { type, placeholder, labelledBy, hidden, suggestions, inputRef, onPick } = props
  const listId = useId()
  const [input, setInput] = useState('')
  const [active, setActive] = useState(-1)
  const [isRoomy, setRoomy] = useState(false)
  const search = useWorkSearch(type, input)
  const waitSeconds = search.status === 'failed' ? search.error?.retryAfter : undefined
  const secondsLeft = useCountdown(waitSeconds, search.retry)

  const isHidden = (work: Work) => hidden.some((other) => isSameWork(other, work))
  const works = search.works.filter((work) => !isHidden(work))
  const typedWork = manualWork(search.typed, type)
  const isTypedHidden = isHidden(typedWork)
  const isStale = search.status === 'loading' && works.length > 0
  const isOpen = search.status !== 'idle'
  const listRef = useRef<HTMLUListElement>(null)
  const searchRef = useRef<HTMLDivElement>(null)

  useEffect(() => setActive(-1), [search.query, search.status])
  useEffect(() => {
    if (search.error) measure('search_error', { kind: type, code: search.error.code })
  }, [search.error, type])
  useEffect(() => {
    if (active >= 0) listRef.current?.children[active]?.scrollIntoView({ block: 'nearest' })
  }, [active])

  // The keyboard covers half of a phone screen, so the field moves up to leave room for results.
  // The extra height stays when the field loses the focus. Without it the page would jump back
  // under the finger, and the tap that took the focus away would miss its button.
  const makeRoom = () => {
    if (!window.matchMedia('(max-width: 719px)').matches) return
    setRoomy(true)
    window.requestAnimationFrame(() =>
      searchRef.current?.scrollIntoView({
        behavior: prefersReducedMotion() ? 'instant' : 'smooth',
        block: 'start',
      }),
    )
  }

  const pick = (work: Work) => {
    setInput('')
    onPick(work)
    makeRoom()
  }

  const pickTyped = () => {
    measure('search_missed', { kind: type, had_results: works.length > 0 })
    pick(typedWork)
  }

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    // While a Korean syllable is being composed, the keys belong to the input method.
    if (event.nativeEvent.isComposing) return
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      if (!works.length) return
      event.preventDefault()
      const step = event.key === 'ArrowDown' ? 1 : -1
      setActive((current) => (current + step + works.length + (current < 0 && step < 0 ? 1 : 0)) % works.length)
    } else if (event.key === 'Enter') {
      event.preventDefault()
      const choice = works[Math.max(active, 0)]
      if (choice && search.isCurrent) pick(choice)
    } else if (event.key === 'Escape' && input) {
      setInput('')
    }
  }

  return (
    <div className={isRoomy ? `${styles.search} ${styles.roomy}` : styles.search} ref={searchRef}>
      <div className={styles.box}>
        <Icon name="search" size={22} />
        <input
          aria-activedescendant={active >= 0 ? `${listId}-${active}` : undefined}
          aria-autocomplete="list"
          aria-controls={listId}
          aria-expanded={isOpen}
          aria-labelledby={labelledBy}
          autoComplete="off"
          enterKeyHint="search"
          onChange={(event) => setInput(event.target.value)}
          onFocus={makeRoom}
          onKeyDown={onKeyDown}
          placeholder={placeholder}
          ref={inputRef}
          role="combobox"
          spellCheck={false}
          type="text"
          value={input}
        />
        {input ? (
          <button
            aria-label="검색어 지우기"
            className={styles.clear}
            onClick={() => {
              setInput('')
              inputRef.current?.focus()
            }}
            type="button"
          >
            <Icon name="close" size={18} />
          </button>
        ) : null}
      </div>

      <p className="sr-only" role="status">
        {search.status === 'ready' ? `검색 결과 ${works.length}개` : ''}
      </p>

      {isOpen ? null : <Suggestions onPick={pick} type={type} works={suggestions} />}

      {isOpen ? (
        // Pressing a result must not take the focus, or the phone keyboard closes between two picks.
        <div className={styles.results} onMouseDown={(event) => event.preventDefault()}>
          {search.status === 'loading' && !works.length ? <Skeleton type={type} /> : null}
          <ul
            aria-busy={search.status === 'loading'}
            aria-label="검색 결과"
            className={isStale ? `${styles.list} ${styles.stale}` : styles.list}
            id={listId}
            ref={listRef}
            role="listbox"
          >
            {works.map((work, index) => (
              <li
                aria-selected={index === active}
                className={styles.option}
                id={`${listId}-${index}`}
                key={`${work.provider}:${work.id}`}
                onClick={() => pick(work)}
                role="option"
              >
                <Cover
                  className={type === 'movie' ? styles.poster : styles.square}
                  imageUrl={work.imageUrl}
                  shape={type === 'movie' ? 'poster' : 'square'}
                  title={work.title}
                />
                <span className={styles.text}>
                  <Highlighted query={search.typed} title={work.title} />
                  <small>{describeWork(work)}</small>
                </span>
                <span className={styles.add}>
                  <Icon name="plus" size={18} />
                </span>
              </li>
            ))}
          </ul>

          {search.status === 'ready' && !works.length ? (
            <p className={styles.message}>
              {search.works.length || isTypedHidden
                ? '이미 고른 작품만 나왔어요.'
                : '검색 결과가 없어요. 다른 표기로 적어보세요.'}
            </p>
          ) : null}
          {search.status === 'failed' ? (
            <div className={styles.message} role="alert">
              <p>
                {secondsLeft === undefined
                  ? search.error?.message
                  : `검색이 몰려 잠시 쉬는 중이에요. ${secondsLeft}초 뒤에 이어서 찾아요.`}
              </p>
              {secondsLeft === undefined ? (
                <button className="text-button" onClick={search.retry} type="button">
                  <Icon name="refresh" size={17} /> 다시 찾기
                </button>
              ) : null}
            </div>
          ) : null}

          {search.canSearchMore && search.status === 'ready' ? (
            <button className={styles.extra} onClick={search.searchMore} type="button">
              <Icon name="search" size={18} />
              <span>
                <b>찾는 영화가 없나요?</b> 온라인에서 더 찾아볼게요
              </span>
            </button>
          ) : null}
          {isTypedHidden || (search.status === 'loading' && works.length && !search.canSearchMore) ? null : (
            <button className={styles.extra} onClick={pickTyped} type="button">
              <Icon name="pencil" size={18} />
              <span>
                <b>‘{search.typed}’</b> 적은 그대로 답하기
              </span>
            </button>
          )}
          <Credits search={search} />
        </div>
      ) : null}
    </div>
  )
}

function Suggestions({ type, works, onPick }: { type: WorkType; works: Work[]; onPick: (work: Work) => void }) {
  if (!works.length) {
    return (
      <p className={styles.hint}>
        {HINTS[type].tip} <span>예: {HINTS[type].example}</span>
      </p>
    )
  }
  return (
    <div className={styles.suggestions}>
      <h2>{SUGGESTION_TITLES[type]}</h2>
      <ul>
        {works.map((work) => (
          <li key={`${work.provider}:${work.id}`}>
            <button onClick={() => onPick(work)} type="button">
              <Cover
                className={type === 'movie' ? styles.thumb : `${styles.thumb} ${styles.wide}`}
                imageUrl={work.imageUrl}
                shape={type === 'movie' ? 'poster' : 'square'}
                title={work.title}
              />
              <span>{work.title}</span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  )
}

function Highlighted({ title, query }: { title: string; query: string }) {
  const [before, match, after] = splitMatch(title, query)
  return (
    <strong>
      {before}
      {match ? <mark>{match}</mark> : null}
      {after}
    </strong>
  )
}

function Skeleton({ type }: { type: WorkType }) {
  return (
    <div aria-hidden="true" className={styles.list}>
      {[0, 1, 2].map((row) => (
        <div className={`${styles.option} ${styles.skeleton}`} key={row}>
          <span className={type === 'movie' ? styles.poster : styles.square} />
          <span className={styles.text}>
            <i />
            <i />
          </span>
        </div>
      ))}
    </div>
  )
}

/** Picture credits sit next to the pictures. Links are not allowed inside list options. */
function Credits({ search }: { search: ReturnType<typeof useWorkSearch> }) {
  const pictures = search.works.filter((work) => work.imageCredit)
  if (!search.attribution || search.status !== 'ready') return null
  return (
    <p className={styles.credits}>
      <a href={search.attribution.url} rel="noreferrer" target="_blank">
        {search.attribution.label}
      </a>{' '}
      {search.attribution.notice}
      {pictures.map(({ id, title, imageCredit }) => (
        <a href={imageCredit?.sourceUrl} key={id} rel="noreferrer" target="_blank">
          {title} 이미지: {imageCredit?.creator} · {imageCredit?.license}
        </a>
      ))}
    </p>
  )
}

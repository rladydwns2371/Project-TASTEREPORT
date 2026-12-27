export type ThemeId = 'movie' | 'music'
export type WorkType = 'movie' | 'artist' | 'track'

export type ImageCredit = {
  creator: string
  license: string
  sourceUrl: string
  licenseUrl?: string
}

/** A film, artist or song. `manual` is a title the user typed because the catalog had none. */
export type Work = {
  provider: 'wikidata' | 'itunes' | 'manual'
  id: string
  type: WorkType
  title: string
  /** Film: original title. Song: artist. Artist: genre. */
  subtitle?: string
  /** Film: directors. Song: album. Artist: one of their songs. */
  detail?: string
  year?: number
  imageUrl?: string
  imageCredit?: ImageCredit
  url?: string
}

/** `none` is a plain skip. The other reasons are answers of their own and reach the analysis. */
export type SkipReason = 'none' | 'forgot' | 'no_music' | 'no_specific_song'

export type Answer = {
  options?: string[]
  works?: Work[]
  text?: string
  skip?: SkipReason
}

export type Answers = Readonly<Record<string, Answer | undefined>>

export type Option = { value: string; icon: string }

type QuestionBase = {
  id: string
  /** Meaning of the answer for the analysis. The server rejects a role that does not match. */
  role: string
  /** Position in the original questionnaire, such as `02-1`. */
  number: string
  /** Shown to the user. `\n` marks the line break the question was written with. */
  title: string
  /** Rewrites the title with earlier answers. `null` when there is nothing to use yet. */
  personalTitle?: (answers: Answers) => string | null
  guide?: string
  /** Name of the question in lists where the full sentence does not fit. */
  label: string
  optional?: boolean
  /** Answers that replace a pick, for example `기억이 안 나요`. */
  skips?: Array<{ reason: SkipReason; label: string }>
}

export type ChoiceQuestion = QuestionBase & {
  input: 'choices'
  options: Option[]
  max?: number
  /** Cannot be combined with other options. */
  exclusive?: string
  /** Picking this option opens a text field. */
  other: { option: string; label: string; placeholder: string }
}

export type WorkQuestion = QuestionBase & {
  input: 'works'
  workType: WorkType
  max: number
  ranked?: boolean
  placeholder: string
  /** Works from other questions are already part of the analysis, so they are not offered. */
  hideUsed?: boolean
  text?: { label: string; placeholder: string; maxLength: number; unit: string }
}

export type TextQuestion = QuestionBase & {
  input: 'text'
  placeholder: string
  maxLength: number
  /** The question whose pick this text is about. */
  about: string
}

export type Question = ChoiceQuestion | WorkQuestion | TextQuestion

/** Questions whose answers are read the same way. */
export type ReadingGroup = { title: string; note: string; questionIds: string[] }

export type Theme = {
  id: ThemeId
  name: string
  workName: string
  questions: Question[]
  groups: ReadingGroup[]
}

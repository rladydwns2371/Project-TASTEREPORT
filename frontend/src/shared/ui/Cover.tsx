import { useState, type CSSProperties, type ReactNode } from 'react'
import { coverDesign, type CoverDesign } from '../art'
import styles from './Cover.module.css'

type CoverProps = {
  title: string
  imageUrl?: string
  /** Films are portrait posters, songs and artists square sleeves. `frame` is a film negative. */
  shape: 'poster' | 'square' | 'frame'
  /** Small line at the bottom of a drawn cover, such as the year. */
  note?: string | number
  className?: string
}

/**
 * Picture of a work. The title is always written next to it, so it is decoration for screen
 * readers. Films rarely have a free picture, and a drawn cover keeps the page from looking empty.
 */
export function Cover({ title, imageUrl, shape, note, className = '' }: CoverProps) {
  const [brokenUrl, setBrokenUrl] = useState<string>()
  const frame = `${styles.cover} ${styles[shape]} ${className}`
  if (imageUrl && imageUrl !== brokenUrl) {
    return (
      <span className={frame}>
        <img
          alt=""
          className={styles.image}
          decoding="async"
          loading="lazy"
          onError={() => setBrokenUrl(imageUrl)}
          src={imageUrl}
        />
      </span>
    )
  }
  const design = coverDesign(title)
  const size = title.length <= 4 ? styles.short : title.length <= 9 ? styles.medium : styles.long
  return (
    <span
      aria-hidden="true"
      className={frame}
      style={{ '--cover-background': design.background, '--cover-ink': design.ink } as CSSProperties}
    >
      <Motif design={design} />
      <span className={`${styles.title} ${size}`}>{title}</span>
      {note ? <span className={styles.note}>{note}</span> : null}
    </span>
  )
}

function Motif({ design: { motif, turn, shape, accent } }: { design: CoverDesign }) {
  return (
    <svg className={styles.motif} preserveAspectRatio="xMidYMin slice" viewBox="0 0 120 120">
      {MOTIFS[motif](shape, accent, turn)}
    </svg>
  )
}

const MOTIFS: Array<(shape: string, accent: string, turn: number) => ReactNode> = [
  // Low sun over water
  (shape, accent, turn) => (
    <>
      <circle cx={38 + turn * 14} cy="46" fill={shape} r="27" />
      {[60, 68, 76, 84].map((y, i) => (
        <rect fill={accent} height={2 + i} key={y} width={104 - i * 14} x={8 + i * 7} y={y} />
      ))}
    </>
  ),
  // Rings
  (shape, accent, turn) => (
    <g fill="none" strokeWidth="6">
      {[12, 25, 38, 51].map((r, i) => (
        <circle cx={30 + turn * 20} cy="42" key={r} r={r} stroke={i % 2 ? accent : shape} />
      ))}
    </g>
  ),
  // Spotlight
  (shape, accent, turn) => (
    <>
      <path d={`M${24 + turn * 22} 0 L6 92 H${70 + turn * 14} Z`} fill={accent} opacity="0.75" />
      <ellipse cx={38 + turn * 7} cy="92" fill={shape} rx="34" ry="9" />
      <circle cx={38 + turn * 7} cy="68" fill={shape} r="10" />
    </>
  ),
  // Windows at night
  (shape, accent, turn) => (
    <>
      {Array.from({ length: 20 }, (_, i) => (
        <rect
          fill={(i * 7 + turn * 3) % 5 === 0 ? accent : shape}
          height="14"
          key={i}
          opacity={(i * 5 + turn) % 4 === 0 ? 0.3 : 1}
          width="16"
          x={10 + (i % 5) * 21}
          y={12 + Math.floor(i / 5) * 20}
        />
      ))}
    </>
  ),
  // Stairs
  (shape, accent, turn) => (
    <g transform={turn % 2 ? 'matrix(-1 0 0 1 120 0)' : undefined}>
      <path d="M0 92 V76 H24 V60 H48 V44 H72 V28 H96 V12 H120 V92 Z" fill={shape} />
      <circle cx="26" cy="28" fill={accent} r="13" />
    </g>
  ),
  // Moon and hills
  (shape, accent, turn) => (
    <>
      <path d={`M${66 + turn * 6} 14 a24 24 0 1 0 16 41 a19 19 0 1 1 -16 -41 Z`} fill={accent} />
      <path d="M0 92 Q22 52 48 74 T92 62 T120 74 V92 Z" fill={shape} />
    </>
  ),
  // Sunburst
  (shape, accent, turn) => (
    <g transform={`rotate(${turn * 11} 60 50)`}>
      {Array.from({ length: 12 }, (_, i) => (
        <path d="M60 50 L54 -40 H66 Z" fill={shape} key={i} transform={`rotate(${i * 30} 60 50)`} />
      ))}
      <circle cx="60" cy="50" fill={accent} r="19" />
    </g>
  ),
  // Waves
  (shape, accent, turn) => (
    <g fill="none" strokeLinecap="round" strokeWidth="7">
      {[18, 34, 50, 66, 82].map((y, i) => (
        <path
          d={`M-${10 + turn * 5} ${y} q15 -15 30 0 t30 0 t30 0 t30 0 t30 0`}
          key={y}
          stroke={i === turn + 1 ? accent : shape}
        />
      ))}
    </g>
  ),
  // Eye
  (shape, accent, turn) => (
    <>
      <path d="M8 50 Q60 -2 112 50 Q60 102 8 50 Z" fill={shape} />
      <circle cx={48 + turn * 8} cy="50" fill={accent} r="20" />
      <circle cx={48 + turn * 8} cy="50" fill={shape} r="8" />
    </>
  ),
]

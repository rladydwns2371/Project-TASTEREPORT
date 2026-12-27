import { useEffect, useEffectEvent, useState } from 'react'

/** Counts down from `seconds` and calls `onEnd` once. `undefined` means nothing to wait for. */
export function useCountdown(seconds: number | undefined, onEnd: () => void): number | undefined {
  const [left, setLeft] = useState(seconds)
  const finish = useEffectEvent(onEnd)

  useEffect(() => {
    setLeft(seconds)
    if (seconds === undefined) return
    const endsAt = Date.now() + seconds * 1000
    const timer = window.setInterval(() => {
      const rest = Math.ceil((endsAt - Date.now()) / 1000)
      setLeft(Math.max(rest, 0))
      if (rest <= 0) {
        window.clearInterval(timer)
        finish()
      }
    }, 250)
    return () => window.clearInterval(timer)
  }, [seconds])

  return left
}

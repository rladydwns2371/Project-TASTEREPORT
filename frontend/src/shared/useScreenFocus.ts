import { useEffect, useRef } from 'react'

/** Moves the focus to the title of a new screen, so screen readers announce it. */
export function useScreenFocus<T extends HTMLElement>() {
  const ref = useRef<T>(null)
  useEffect(() => {
    window.scrollTo(0, 0)
    ref.current?.focus({ preventScroll: true })
  }, [])
  return ref
}

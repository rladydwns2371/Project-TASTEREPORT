const DOUBLE_PRESS_MS = 400
/** A label passes its press on to its field, which arrives here as a second press. */
const PASSED_ON_MS = 40
const SAME_PLACE_PX = 40

/**
 * Many people press everything twice. The second press would hit whatever took the place of the first
 * button, for example the one that skips the next question, so two quick presses count as one.
 */
export function ignoreDoublePresses() {
  let last = { time: -Infinity, x: 0, y: 0 }
  const check = (event: MouseEvent) => {
    // Keys and screen readers press without a pointer.
    if (event.detail === 0) return
    const press = { time: event.timeStamp, x: event.clientX, y: event.clientY }
    const wait = press.time - last.time
    const isSamePlace = Math.hypot(press.x - last.x, press.y - last.y) < SAME_PLACE_PX
    if (isSamePlace && wait < PASSED_ON_MS) return
    if (isSamePlace && wait < DOUBLE_PRESS_MS) {
      event.preventDefault()
      event.stopImmediatePropagation()
      return
    }
    last = press
  }
  window.addEventListener('click', check, { capture: true })
}

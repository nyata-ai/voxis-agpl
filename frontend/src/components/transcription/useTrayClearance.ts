import { useEffect, useState, type RefObject } from 'react'
import type { ScrollMode } from '@/hooks/useTranscriptAutoScroll'

/** How the transcript keeps clear of the activity tray, which floats over the
 *  page's bottom-right corner. */
export interface TrayClearance {
  /** Container mode: room to add at the foot of the scroll box, so its last
   *  turn can scroll above the tray. 0 when the tray does not cover the box. */
  boxPadding: number
  /** Container mode: the tray stands on the box's bottom-right corner, so the
   *  Follow pill moves to the bottom-left. */
  pillAtLeft: boolean
  /** Window mode: how far above the window's foot the Follow pill must stand
   *  to clear the tray, or null when the two do not share a column. */
  pillLift: number | null
}

const NONE: TrayClearance = { boxPadding: 0, pillAtLeft: false, pillLift: null }

/** Air between the tray and what keeps clear of it. */
const GAP_PX = 12

function overlapsHorizontally(a: DOMRect, b: DOMRect): boolean {
  return a.right > b.left && a.left < b.right
}

/** The tray's parts a tray could hold; past this the rest are not measured. */
const MAX_TRAY_PARTS = 8

function findTray(): HTMLElement | null {
  return document.querySelector<HTMLElement>('[data-activity-tray]')
}

/**
 * What the tray actually draws, or null when it is absent or empty. Its own
 * box is a fixed-width column that ignores the pointer, wider than a folded
 * pill, so the drawn parts (its children with a size) are what count.
 */
function trayRect(tray: HTMLElement | null): DOMRect | null {
  if (!tray) return null
  let top = Infinity
  let left = Infinity
  let right = -Infinity
  let bottom = -Infinity
  const parts = Array.from(tray.children).slice(0, MAX_TRAY_PARTS)
  for (const part of parts) {
    const rect = part.getBoundingClientRect()
    // A visually hidden part (a live region) measures 1 px; it draws nothing.
    if (rect.width <= 1 || rect.height <= 1) continue
    top = Math.min(top, rect.top)
    left = Math.min(left, rect.left)
    right = Math.max(right, rect.right)
    bottom = Math.max(bottom, rect.bottom)
  }
  if (top === Infinity) return null
  return new DOMRect(left, top, right - left, bottom - top)
}

function measure(
  mode: ScrollMode,
  trayElement: HTMLElement | null,
  box: HTMLElement | null,
  pill: HTMLElement | null,
): TrayClearance {
  const tray = trayRect(trayElement)
  if (!tray || !box) return NONE
  if (mode === 'container') {
    const boxRect = box.getBoundingClientRect()
    if (!overlapsHorizontally(tray, boxRect) || tray.top >= boxRect.bottom) return NONE
    return { boxPadding: Math.ceil(boxRect.bottom - tray.top) + GAP_PX, pillAtLeft: true, pillLift: null }
  }
  if (!pill || !overlapsHorizontally(tray, pill.getBoundingClientRect())) return NONE
  return { boxPadding: 0, pillAtLeft: false, pillLift: Math.ceil(window.innerHeight - tray.top) + GAP_PX }
}

function same(a: TrayClearance, b: TrayClearance): boolean {
  return a.boxPadding === b.boxPadding && a.pillAtLeft === b.pillAtLeft && a.pillLift === b.pillLift
}

/**
 * Measures where the activity tray stands against the transcript, from the
 * tray's own `data-activity-tray` box rather than an assumption about its
 * size: it is a pill or a stack of cards depending on the width and on how
 * much is running. Re-measured at most once a frame when the tray comes or
 * goes (any change to the page's element tree), resizes, or moves (it stands
 * on the docked player, which the page's scroll can lift).
 */
export function useTrayClearance(
  mode: ScrollMode,
  boxRef: RefObject<HTMLElement | null>,
  pillRef: RefObject<HTMLElement | null>,
): TrayClearance {
  const [clearance, setClearance] = useState<TrayClearance>(NONE)

  useEffect(() => {
    let frame = 0
    let watchedTray: HTMLElement | null = null
    // jsdom has no ResizeObserver; the tree and the window still keep it right.
    const sizes = typeof ResizeObserver === 'function' ? new ResizeObserver(() => schedule()) : null
    const update = () => {
      frame = 0
      const tray = findTray()
      // The tray changes size on its own (a card opens, a pill unfolds).
      if (tray !== watchedTray) {
        if (watchedTray) sizes?.unobserve(watchedTray)
        if (tray) sizes?.observe(tray)
        watchedTray = tray
      }
      const next = measure(mode, tray, boxRef.current, pillRef.current)
      setClearance((current) => (same(current, next) ? current : next))
    }
    function schedule() {
      if (frame === 0) frame = requestAnimationFrame(update)
    }
    update()
    const mutations = new MutationObserver(schedule)
    mutations.observe(document.body, { childList: true, subtree: true })
    if (boxRef.current) sizes?.observe(boxRef.current)
    window.addEventListener('resize', schedule)
    window.addEventListener('scroll', schedule, { passive: true })
    return () => {
      mutations.disconnect()
      sizes?.disconnect()
      window.removeEventListener('resize', schedule)
      window.removeEventListener('scroll', schedule)
      cancelAnimationFrame(frame)
    }
  }, [mode, boxRef, pillRef])

  return clearance
}

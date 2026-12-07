import { useEffect, useRef, useState } from 'react'
import { useActivity } from '@/hooks/useActivity'
import type { ActivityItem } from '@/types/activity'
import type { LibraryItem } from './library'

/** How long a finished item stays eligible to be tinted when its Recent row
 * arrives. The list refetch that brings the row in starts the moment the
 * activity feed settles, so a few seconds is ample; the tint itself is 1.5s. */
const ARRIVAL_WINDOW_MS = 8_000

/** Upper bound on remembered arrivals, so a burst of finishes cannot grow
 * the set without limit. */
const MAX_ARRIVALS = 20

interface Arrival {
  refId: string
  link?: string
}

/**
 * Watches the activity feed (the same cached query the In-motion band reads)
 * and remembers, briefly, the items that just finished: ones that were in
 * flight on the previous poll and are now completed or gone. Failures are not
 * arrivals. The first poll only seeds the comparison, so loading the Desk
 * never tints anything.
 */
export function useRecentArrivals(): Arrival[] {
  const { data } = useActivity()
  const prevRef = useRef<Map<string, ActivityItem> | null>(null)
  const [arrivals, setArrivals] = useState<Arrival[]>([])
  const timersRef = useRef<Set<number>>(new Set())

  useEffect(() => {
    const items = data?.items
    if (!items) return
    const prev = prevRef.current
    prevRef.current = new Map(
      items.filter((item) => item.status === 'in_progress').map((item) => [item.ref_id, item])
    )
    if (prev === null) return

    const byRef = new Map(items.map((item) => [item.ref_id, item] as const))
    const finished: Arrival[] = []
    for (const [refId, before] of prev) {
      const now = byRef.get(refId)
      if (now?.status === 'failed' || now?.status === 'in_progress') continue
      finished.push({ refId, link: now?.link ?? before.link })
    }
    if (finished.length === 0) return

    setArrivals((current) => [...finished, ...current].slice(0, MAX_ARRIVALS))
    // Not returned as the effect's cleanup: the next poll would cancel it and
    // strand the arrival. Pending timers are cleared on unmount below.
    const timer = window.setTimeout(() => {
      timersRef.current.delete(timer)
      setArrivals((current) => current.filter((a) => !finished.includes(a)))
    }, ARRIVAL_WINDOW_MS)
    timersRef.current.add(timer)
  }, [data?.items])

  useEffect(() => {
    const timers = timersRef.current
    return () => timers.forEach((timer) => window.clearTimeout(timer))
  }, [])

  return arrivals
}

/** True when a Recent row is the session behind a just-finished activity item:
 * the transcription id for transcription rows, the link for recordings. */
export function isArrival(item: LibraryItem, arrivals: Arrival[]): boolean {
  return arrivals.some(
    (a) => a.refId === item.signature || (a.link !== undefined && a.link === item.to)
  )
}

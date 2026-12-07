import { useCallback, useEffect, useId, useRef, useState, type RefObject } from 'react'
import { Link } from 'react-router-dom'
import { ChevronUp } from 'lucide-react'
import type { TFunction } from 'i18next'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/button'
import { useActivity } from '@/hooks/useActivity'
import { cn } from '@/lib/utils'
import type { ActivityItem } from '@/types/activity'
import { activityLabel } from './activity-labels'
import { ActivityCard } from './ActivityCard'
import { useDismissedActivity } from './useDismissedActivity'
import { useRefreshListsOnSettle } from './useRefreshListsOnSettle'

const MAX_VISIBLE_CARDS = 4

/** A label for the first of several items: its own words, then "+N more". */
function withMore(label: string, total: number, t: TFunction): string {
  return total > 1 ? `${label} ${t('activity.more', { count: total - 1 })}` : label
}

/**
 * What the tray says about itself, read from the items' real status: a failure
 * first, then the step the running work is on (the same words Home and the
 * cards use, never a vaguer "processing"), and "Ready" once nothing runs. It
 * is the only text the folded tray shows.
 */
function trayStatus(items: ActivityItem[], t: TFunction): { label: string; failed: boolean } {
  const failed = items.filter((item) => item.status === 'failed')
  const firstFailed = failed[0]
  if (firstFailed) return { label: withMore(activityLabel(firstFailed, t), failed.length, t), failed: true }
  const running = items.filter((item) => item.status === 'in_progress')
  const firstRunning = running[0]
  if (firstRunning) return { label: withMore(activityLabel(firstRunning, t), running.length, t), failed: false }
  return { label: t('activity.ready'), failed: false }
}

/** Shown above the cards only when some do not fit, to carry the overflow link. */
function TrayHeader({ label, overflow, onOpen }: { label: string; overflow: number; onOpen: () => void }) {
  const { t } = useTranslation('common')
  return (
    <div className="flex items-center justify-between rounded-lg border bg-card px-3 py-2 text-sm text-foreground shadow-sm">
      <span className="font-semibold">{label}</span>
      <Button asChild variant="link" size="sm" className="h-7 px-0">
        <Link to="/library" onClick={onOpen}>
          {t('activity.more', { count: overflow })}
        </Link>
      </Button>
    </div>
  )
}

interface TrayPillProps {
  label: string
  failed: boolean
  running: boolean
  expanded: boolean
  cardsId: string
  onToggle: () => void
}

/** The folded tray: one line that opens the cards above it on click or tap. */
function TrayPill({ label, failed, running, expanded, cardsId, onToggle }: TrayPillProps) {
  return (
    <button
      type="button"
      aria-expanded={expanded}
      aria-controls={cardsId}
      onClick={onToggle}
      className="pointer-events-auto inline-flex min-h-11 max-w-full items-center gap-2 rounded-full border bg-card px-4 py-1.5 text-sm font-semibold text-foreground shadow-sm transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 md:min-h-9"
    >
      {running && (
        <span
          aria-hidden="true"
          className="h-1.5 w-1.5 shrink-0 rounded-full border border-foreground motion-safe:animate-[status-pulse_1.8s_ease-in-out_infinite]"
        />
      )}
      <span
        data-testid="activity-pill-label"
        className={cn('min-w-0 truncate text-left', failed && 'text-destructive')}
      >
        {label}
      </span>
      <ChevronUp
        aria-hidden="true"
        className={cn('h-4 w-4 shrink-0 transition-transform duration-200 motion-reduce:transition-none', expanded && 'rotate-180')}
      />
    </button>
  )
}

/**
 * Open/closed state for the cards. Closed by default and never remembered:
 * the folded pill is what rests over the page. Once open, Escape, a press
 * outside the tray, or following one of its links folds it again.
 */
function useTrayExpansion(trayRef: RefObject<HTMLElement | null>) {
  const [expanded, setExpanded] = useState(false)

  useEffect(() => {
    if (!expanded) return
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') setExpanded(false)
    }
    function onPointerDown(event: PointerEvent) {
      if (event.target instanceof Node && trayRef.current?.contains(event.target)) return
      setExpanded(false)
    }
    document.addEventListener('keydown', onKeyDown)
    document.addEventListener('pointerdown', onPointerDown)
    return () => {
      document.removeEventListener('keydown', onKeyDown)
      document.removeEventListener('pointerdown', onPointerDown)
    }
  }, [expanded, trayRef])

  const toggle = useCallback(() => setExpanded((open) => !open), [])
  const collapse = useCallback(() => setExpanded(false), [])
  return { expanded, toggle, collapse }
}

export function ActivityTray() {
  const { t } = useTranslation('common')
  const { data } = useActivity()
  // The Library and session lists cache their own queries; refresh them the
  // moment an item here finishes or fails so no row sits on a stale status.
  useRefreshListsOnSettle(data?.items)
  const { visibleItems, dismiss } = useDismissedActivity(data?.items)
  const trayRef = useRef<HTMLElement>(null)
  const { expanded, toggle, collapse } = useTrayExpansion(trayRef)
  const cardsId = useId()

  if (visibleItems.length === 0) return null

  const cards = visibleItems.slice(0, MAX_VISIBLE_CARDS)
  const overflow = visibleItems.length - cards.length

  const running = visibleItems.some((item) => item.status === 'in_progress')
  const status = trayStatus(visibleItems, t)

  return (
    // While the reader's docked player is on screen the tray stands on top of
    // it at every width, so it never covers the transport: the dock publishes
    // how far its top edge stands above the window's foot as
    // `--reader-dock-lift` (see PlayerDock), and the tray adds a gap. Until the
    // first measure the fallbacks are the dock's rendered heights: 114 px below
    // `lg`, where the player takes two rows, and 74 px from `lg`, one row.
    // `data-activity-tray` lets the transcript's Follow pill step above the
    // tray on phones. The aside itself ignores the pointer so the empty part of
    // its box never blocks the page under it. Below `md` it sits under the
    // phone drawer (z-40); from `md` there is no drawer to clear.
    <aside
      ref={trayRef}
      aria-label={t('activity.title')}
      data-activity-tray=""
      className={cn(
        'pointer-events-none fixed bottom-4 right-4 z-30 md:z-50 flex w-80 max-w-[calc(100vw-2rem)] flex-col items-end gap-2',
        '[body:has([data-reader-dock])_&]:bottom-[calc(var(--reader-dock-lift,7.125rem)_+_0.5rem)]',
        'lg:[body:has([data-reader-dock])_&]:bottom-[calc(var(--reader-dock-lift,4.625rem)_+_1rem)]',
      )}
    >
      {/* Announces only the pill's words, never the cards' ticking clocks.
          The cards stay mounted while folded so a finished job still toasts
          and leaves on its own timer. */}
      <span role="status" className="sr-only">
        {status.label}
      </span>
      <div id={cardsId} hidden={!expanded} className="pointer-events-auto w-full space-y-2">
        {overflow > 0 && <TrayHeader label={status.label} overflow={overflow} onOpen={collapse} />}
        <div className={cn('space-y-2', visibleItems.length > 1 && 'max-h-[70vh] overflow-hidden')}>
          {cards.map((item) => (
            <ActivityCard key={item.ref_id} item={item} onDismiss={dismiss} onOpen={collapse} />
          ))}
        </div>
      </div>
      <TrayPill
        label={status.label}
        failed={status.failed}
        running={running}
        expanded={expanded}
        cardsId={cardsId}
        onToggle={toggle}
      />
    </aside>
  )
}

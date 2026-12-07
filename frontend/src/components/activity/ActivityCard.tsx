import { useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { toast } from '@/lib/toast'
import type { ActivityItem } from '@/types/activity'
import { activityIntake, activityLabel, activitySteps, elapsedLabel } from './activity-labels'
import { IntakeIcon } from './IntakeIcon'
import { StepTrack } from './StepTrack'

interface ActivityCardProps {
  item: ActivityItem
  onDismiss: (refID: string) => void
  /** Runs when the reader follows one of the card's links (the tray folds). */
  onOpen?: () => void
}

const TERMINAL_DISMISS_MS = 10_000

/** The step name: ink at 600 while the job runs (the pulsing ring in the step
 *  track marks it as live; running work is never green), the error colour when
 *  it failed, plain ink once it is ready. */
const STEP_LABEL_CLASS: Record<ActivityItem['status'], string> = {
  in_progress: 'font-semibold text-foreground',
  failed: 'font-semibold text-destructive',
  completed: 'text-foreground',
}

function titleForItem(item: ActivityItem, fallback: string): string {
  return item.title?.trim() || fallback
}

/** How long the job has been running, ticking once a second while it runs. */
function useElapsed(item: ActivityItem): string {
  const { i18n } = useTranslation()
  const locale = i18n.language
  const [now, setNow] = useState(() => Date.now())

  useEffect(() => {
    if (item.status !== 'in_progress') return
    setNow(Date.now())
    const timer = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(timer)
  }, [item.status])

  return useMemo(() => elapsedLabel(item.started_at, now, locale), [item.started_at, now, locale])
}

/** The toast when a job this card watched finishes, and the card's own exit. */
function useCompletion(item: ActivityItem, onDismiss: ActivityCardProps['onDismiss']): void {
  const { t } = useTranslation('common')
  const wasInProgress = useRef(false)
  const didToastReady = useRef(false)

  useEffect(() => {
    if (item.status === 'in_progress') {
      wasInProgress.current = true
      return
    }
    if (item.status !== 'completed' || !wasInProgress.current || didToastReady.current) return
    didToastReady.current = true
    toast.success(
      item.kind === 'recording'
        ? t('activity.toast.recordingReady')
        : t('activity.toast.transcriptionReady'),
    )
  }, [item.kind, item.ref_id, item.status, t])

  // Only success dismisses itself. A failure stays until the reader dismisses
  // it (remembered for the session: see useDismissedActivity) or the feed lets it
  // go: on a phone the card is folded behind the pill, and its reason would
  // otherwise vanish before anyone opened it.
  useEffect(() => {
    if (item.status !== 'completed') return
    const timer = window.setTimeout(() => onDismiss(item.ref_id), TERMINAL_DISMISS_MS)
    return () => window.clearTimeout(timer)
  }, [item.ref_id, item.status, onDismiss])
}

function CardActions({ item, onDismiss, onOpen }: ActivityCardProps) {
  const { t } = useTranslation('common')
  return (
    <div className="mt-3 flex items-center gap-2">
      {/* Failed items get View too: the session page carries the full
          reason and the retry controls this card deliberately lacks. */}
      {item.status !== 'in_progress' && item.link && (
        <Button asChild variant="outline" size="sm" className="h-11 px-3 md:h-8">
          <Link to={item.link} onClick={onOpen}>{t('activity.view')}</Link>
        </Button>
      )}
      <Button
        type="button"
        variant="ghost"
        size="sm"
        className="h-11 px-2.5 text-muted-foreground hover:text-foreground md:h-8"
        onClick={() => onDismiss(item.ref_id)}
      >
        <X className="h-3.5 w-3.5" />
        {t('activity.dismiss')}
      </Button>
    </div>
  )
}

/** The card's title: a link to the session as soon as the feed gives one (a
 *  transcription has a page from the moment it is queued; a recording only
 *  once its file is ready), plain text until then. */
function CardTitle({ title, link, onOpen }: { title: string; link?: string; onOpen?: () => void }) {
  if (!link) return <p className="truncate text-sm font-semibold">{title}</p>
  return (
    <p className="truncate text-sm font-semibold">
      <Link
        to={link}
        onClick={onOpen}
        className="rounded-sm underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
      >
        {title}
      </Link>
    </p>
  )
}

export function ActivityCard({ item, onDismiss, onOpen }: ActivityCardProps) {
  const { t } = useTranslation('common')
  const title = titleForItem(item, item.kind === 'recording' ? t('activity.recordingTitle') : t('activity.title'))
  const elapsed = useElapsed(item)
  useCompletion(item, onDismiss)

  return (
    <article
      data-testid="activity-card"
      className="rounded-lg border bg-card p-3 text-foreground shadow-sm"
    >
      <div className="flex items-start gap-3">
        <IntakeIcon intake={activityIntake(item)} className="-mt-0.5" />

        <div className="min-w-0 flex-1">
          <CardTitle title={title} link={item.link} onOpen={onOpen} />
          <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
            <StepTrack
              steps={activitySteps(item)}
              label={activityLabel(item, t)}
              labelClassName={STEP_LABEL_CLASS[item.status]}
            />
            {item.status === 'in_progress' && elapsed && (
              <>
                <span aria-hidden="true" className="opacity-50">·</span>
                <span>{elapsed}</span>
              </>
            )}
          </div>

          {/* The stored reason is the only actionable thing on a failed card —
              clamped to two lines here, in full on hover and on the session
              page behind View. */}
          {item.status === 'failed' && item.error_message && (
            <p
              data-testid="activity-error-message"
              title={item.error_message}
              className="mt-1 line-clamp-2 text-xs text-muted-foreground"
            >
              {item.error_message}
            </p>
          )}

          <CardActions item={item} onDismiss={onDismiss} onOpen={onOpen} />
        </div>
      </div>
    </article>
  )
}

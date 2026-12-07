import { useMemo } from 'react'
import { Link } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/button'
import {
  ACTIVE_STATUSES,
  FAILED_STATUSES,
  buildLibrary,
  pickContinueItem,
  type LibraryItem,
} from '@/components/dashboard/library'
import { ActionTriad } from '@/components/dashboard/ActionTriad'
import { ContinueCard } from '@/components/dashboard/ContinueCard'
import { DashboardSkeleton } from '@/components/dashboard/DashboardSkeleton'
import { DateHeader } from '@/components/dashboard/DateHeader'
import { DispatchRow } from '@/components/dashboard/DispatchRow'
import { WelcomeHero } from '@/components/dashboard/WelcomeHero'
import { isArrival, useRecentArrivals } from '@/components/dashboard/useRecentArrivals'
import { InMotionBand } from '@/components/activity/InMotionBand'
import { SessionRow } from '@/components/session/SessionRow'
import { PageHeader } from '@/components/layout/Page'
import { useCurrentUser } from '@/hooks/useCurrentUser'
import { useDashboardStats } from '@/hooks/useDashboard'
import { useSearchMedia } from '@/hooks/useMedia'
import { useTranscriptionList } from '@/hooks/useTranscription'
import { statusTone } from '@/lib/status-tone'

/** The desk shows the shortest useful tail of recent work; /library holds the rest. */
const RECENT_LIMIT = 5

export function DashboardPage() {
  const { t } = useTranslation('auth')
  const { data: user, isLoading: userLoading } = useCurrentUser()
  const { data: stats, isLoading: statsLoading, isError, refetch } = useDashboardStats()
  const { data: mediaResponse, isError: mediaError } = useSearchMedia({ limit: 12 })
  const { data: transResponse, isError: transError } = useTranscriptionList(15, 0)
  const arrivals = useRecentArrivals()

  const media = !mediaError && mediaResponse?.items ? mediaResponse.items : []
  const transcriptions = !transError && transResponse?.items ? transResponse.items : []

  // Hooks must run unconditionally on every render, so this is computed before
  // the loading/error early returns below rather than beside the other derived
  // values further down. Derives its own media/transcriptions locals from the
  // raw (referentially stable) query responses instead of depending on the
  // `media`/`transcriptions` consts above, which fall back to a fresh `[]`
  // literal on every render and would defeat the memo.
  const library = useMemo(() => {
    const memoMedia = !mediaError && mediaResponse?.items ? mediaResponse.items : []
    const memoTranscriptions = !transError && transResponse?.items ? transResponse.items : []
    return buildLibrary(memoMedia, memoTranscriptions)
  }, [mediaResponse, mediaError, transResponse, transError])

  const isLoading = userLoading || statsLoading
  if (isLoading) return <DashboardSkeleton />

  if (isError) {
    return (
      <div className="page-standard space-y-4">
        <PageHeader title={t('dashboard.title')} />
        <p className="text-destructive">{t('dashboard.loadFailed')}</p>
        <Button variant="outline" size="sm" onClick={() => refetch()}>
          {t('dashboard.tryAgain')}
        </Button>
      </div>
    )
  }

  const displayName = user?.name || user?.email?.split('@')[0] || 'there'

  // Treat missing/undefined `total_media` as zero so a malformed or partial stats payload
  // still routes a brand-new user to WelcomeHero instead of an empty Library + null Hero.
  // `media.length` is the second opinion for exactly that case: the stats call is
  // what can go missing, and a user with files on screen is not a first-timer.
  const isFirstTime =
    (stats?.total_media ?? 0) === 0 && media.length === 0 && transcriptions.length === 0

  const activeCount =
    transcriptions.filter((t) => ACTIVE_STATUSES.has(t.status)).length +
    media.filter(
      (m) => ACTIVE_STATUSES.has(m.status) || ACTIVE_STATUSES.has(m.scan_status || '')
    ).length

  const failedCount =
    transcriptions.filter((t) => FAILED_STATUSES.has(t.status)).length +
    media.filter(
      (m) => FAILED_STATUSES.has(m.status) || FAILED_STATUSES.has(m.scan_status || '')
    ).length

  if (isFirstTime) {
    return (
      <div className="page-standard">
        <DateHeader activeCount={0} failedCount={0} />
        <div className="page-stack mt-6">
          {/* The band belongs here most of all: a first upload or recording is
              in flight for minutes before it becomes a row, and this is the one
              branch where nothing else on the page would show it. It renders
              nothing while the desk is quiet, so the welcome stays clean. */}
          <InMotionBand />
          {/* Welcome first, then the two ways in it hands over to: one
              group, so the strip sits 16px under the card, not a section away. */}
          <div className="space-y-4">
            <WelcomeHero displayName={displayName} />
            <ActionTriad variant="full" />
          </div>
        </div>
      </div>
    )
  }

  const continueItem = pickContinueItem(library)
  // Running work is already listed under In progress, and the Latest session
  // card above already shows the newest finished one; Recent is the rest.
  const recentItems = library
    .filter((item) => statusTone(item.status) !== 'live' && item.key !== continueItem?.key)
    .slice(0, RECENT_LIMIT)

  return (
    <div className="page-standard">
      <DateHeader activeCount={activeCount} failedCount={failedCount} />

      <div className="page-stack mt-6">
        <ActionTriad variant="compact" />

        <InMotionBand />

        {continueItem && <ContinueCard item={continueItem} />}

        <RecentSection items={recentItems} isArrival={(item) => isArrival(item, arrivals)} />

        {stats && <DispatchRow stats={stats} />}
      </div>
    </div>
  )
}

/**
 * Home's tail of recent work, as ruled rows. Rows are navigation-only here — no delete or
 * retranscribe handlers — because destructive and re-run actions belong on
 * /library, where the user is deliberately managing sessions rather than
 * glancing at them. A row whose job just finished gets a one-off tint as it
 * lands (`desk-arrival`, none under reduced motion).
 */
function RecentSection({
  items,
  isArrival,
}: {
  items: LibraryItem[]
  isArrival: (item: LibraryItem) => boolean
}) {
  const { t } = useTranslation('auth')

  return (
    <section aria-labelledby="recent-heading">
      <div className="mb-2 flex items-baseline justify-between gap-4">
        <h2 id="recent-heading" className="text-body font-semibold text-muted-foreground">
          {t('dashboard.recent.title')}
        </h2>
        <Link
          to="/library"
          className="rounded-sm text-body text-mark underline-offset-4 hover:underline max-sm:inline-flex max-sm:min-h-11 max-sm:items-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
        >
          {t('dashboard.recent.viewAll')}
        </Link>
      </div>

      {items.length === 0 ? (
        <div className="rounded-xl border border-dashed border-border px-5 py-8 text-body text-muted-foreground">
          {t('dashboard.recent.empty')}
        </div>
      ) : (
        <div className="border-b border-border">
          {items.map((item) => (
            <SessionRow
              key={item.key}
              item={item}
              className={isArrival(item) ? 'desk-arrival' : undefined}
            />
          ))}
        </div>
      )}
    </section>
  )
}

import { Trans, useTranslation } from 'react-i18next'
import { useFormatters } from '@/i18n/useFormatters'
import type { DashboardStats } from '@/types/dashboard'
import type { AppFormatters } from '@/i18n/formatters'

type TranslateFn = (key: string, options?: Record<string, unknown>) => string

interface DispatchRowProps {
  stats: DashboardStats
}

/** A figure inside a sentence: the number large, its words around it. */
interface Figure {
  /** i18n key whose `<num>` tag wraps the number. */
  key: string
  /** The number, for choosing the plural form. */
  count: number
  /** The same number formatted for the reader's locale. */
  value: string
}

// All date arithmetic uses UTC to match the backend's UTC-anchored month
// boundaries in GetDashboardStats. Using local time here causes label/data
// drift in non-UTC timezones (Voxis ships to UTC+7 Jakarta).
function daysInMonthUTC(year: number, monthIndex: number): number {
  return new Date(Date.UTC(year, monthIndex + 1, 0)).getUTCDate()
}

/** "4.5 hours transcribed", or minutes while the month holds under an hour. */
function hoursFigure(seconds: number, formatters: AppFormatters): Figure {
  const safeSeconds = Number.isFinite(seconds) && seconds > 0 ? seconds : 0
  if (safeSeconds < 3600) {
    const minutes = Math.round(safeSeconds / 60)
    return { key: 'dashboard.dispatch.minutesTranscribed', count: minutes, value: formatters.integer(minutes) }
  }
  const hours = Number((safeSeconds / 3600).toFixed(1))
  return { key: 'dashboard.dispatch.hoursTranscribed', count: hours, value: formatters.number(hours) }
}

function finishedFigure(count: number, formatters: AppFormatters): Figure {
  const safeCount = Math.max(0, count)
  return { key: 'dashboard.dispatch.transcriptsFinished', count: safeCount, value: formatters.integer(safeCount) }
}

/** How this month's finished count compares with last month's, in words. */
function comparisonLede(
  thisMonth: number,
  lastMonth: number,
  now: Date,
  t: TranslateFn,
  formatters: AppFormatters
): string {
  if (thisMonth === 0) return t('dashboard.dispatch.noCompletions')
  if (lastMonth === 0) return t('dashboard.dispatch.firstThisMonth')
  const diff = thisMonth - lastMonth
  const month = formatters.monthNameUTC(
    new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1))
  )
  if (diff === 0) return t('dashboard.dispatch.evenWith', { month })
  const count = Math.abs(diff)
  return t(diff > 0 ? 'dashboard.dispatch.moreThan' : 'dashboard.dispatch.fewerThan', {
    count,
    number: formatters.integer(count),
    month,
  })
}

function dayProgressLede(
  now: Date,
  hasHours: boolean,
  t: TranslateFn,
  formatters: AppFormatters
): string {
  if (!hasHours) return t('dashboard.dispatch.freshMonth')
  const day = now.getUTCDate()
  const total = daysInMonthUTC(now.getUTCFullYear(), now.getUTCMonth())
  return t('dashboard.dispatch.daysInMonth', {
    day: formatters.integer(day),
    total: formatters.integer(total),
    month: formatters.monthNameUTC(now),
  })
}

interface CellProps {
  figure: Figure
  lede: string
}

/** One sentence with its number set large, then a quieter line of context.
 *  The sentence is one translation, so each language puts the number where
 *  its grammar wants it. */
function DispatchCell({ figure, lede }: CellProps) {
  const { t } = useTranslation('auth')
  return (
    <div className="flex flex-col gap-2 bg-card px-4 py-5 sm:px-6">
      <p className="text-body text-muted-foreground">
        <Trans
          t={t}
          i18nKey={figure.key}
          count={figure.count}
          values={{ value: figure.value }}
          components={{
            num: <span className="text-page leading-none tabular-nums text-foreground" />,
          }}
        />
      </p>
      <p className="text-body text-muted-foreground">{lede}</p>
    </div>
  )
}

export function DispatchRow({ stats }: DispatchRowProps) {
  const { t } = useTranslation('auth')
  const formatters = useFormatters()
  const now = new Date()
  const hasHours = stats.seconds_this_month > 0

  return (
    <section aria-labelledby="dispatch-heading">
      <div className="mb-3 flex items-baseline justify-between">
        <h2
          id="dispatch-heading"
          className="text-body font-semibold text-muted-foreground"
        >
          {t('dashboard.dispatch.thisMonth')}
        </h2>
        <p className="text-body text-muted-foreground">
          {formatters.monthRangeUTC(now)}
        </p>
      </div>

      <div className="grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-border bg-border">
        <DispatchCell
          figure={hoursFigure(stats.seconds_this_month, formatters)}
          lede={dayProgressLede(now, hasHours, t, formatters)}
        />
        <DispatchCell
          figure={finishedFigure(stats.completed_this_month, formatters)}
          lede={comparisonLede(
            stats.completed_this_month,
            stats.completed_last_month,
            now,
            t,
            formatters,
          )}
        />
      </div>
    </section>
  )
}

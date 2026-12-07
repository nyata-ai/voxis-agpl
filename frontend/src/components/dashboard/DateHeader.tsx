import { useTranslation } from 'react-i18next'
import { useFormatters } from '@/i18n/useFormatters'
import { PageHeader } from '@/components/layout/Page'
import { formatDateLong } from './library'

interface DateHeaderProps {
  activeCount: number
  failedCount: number
}

/** Home's page header: today's date as the title, and under it one quiet
 * status line counting anything moving or failed (nothing when all is still). */
export function DateHeader({ activeCount, failedCount }: DateHeaderProps) {
  const { t } = useTranslation('auth')
  const formatters = useFormatters()
  const formatted = formatDateLong(new Date(), formatters)
  const hasCounts = activeCount > 0 || failedCount > 0

  return (
    <PageHeader
      title={formatted}
      description={
        hasCounts ? (
          <>
            {activeCount > 0 && t('dashboard.inMotionCount', { count: activeCount })}
            {activeCount > 0 && failedCount > 0 && ' · '}
            {failedCount > 0 && (
              <span className="text-destructive">
                {t('dashboard.failedCount', { count: failedCount })}
              </span>
            )}
          </>
        ) : undefined
      }
    />
  )
}

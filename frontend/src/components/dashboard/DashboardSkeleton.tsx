import { useTranslation } from 'react-i18next'
import { Skeleton } from '@/components/ui/skeleton'

/**
 * Drawn to the returning-user Home (the common case): same 1024px width, same
 * section order and the same heights — header, Start a transcript strip,
 * five 56px Recent rows, This month — so nothing jumps when data lands.
 */
export function DashboardSkeleton() {
  const { t } = useTranslation('auth')

  return (
    <div className="page-standard" role="status">
      <div className="space-y-2">
        <Skeleton className="h-8 w-72 max-w-full" />
      </div>
      <div className="page-stack mt-6">
        <div>
          <Skeleton className="mb-3 h-5 w-40" />
          <div className="grid grid-cols-1 gap-px overflow-hidden rounded-xl border border-border bg-border lg:grid-cols-3">
            {Array.from({ length: 3 }).map((_, i) => (
              <div key={i} className="flex min-h-18 items-start gap-3 bg-card p-4">
                <Skeleton className="h-4 w-4 shrink-0" />
                <div className="flex-1 space-y-2">
                  <Skeleton className="h-3.5 w-24" />
                  <Skeleton className="h-3 w-40 max-w-full" />
                </div>
              </div>
            ))}
          </div>
        </div>
        <div>
          <Skeleton className="mb-2 h-5 w-20" />
          <div className="border-b border-border">
            {Array.from({ length: 5 }).map((_, i) => (
              <SkeletonRow key={i} />
            ))}
          </div>
        </div>
        <div>
          <Skeleton className="mb-3 h-5 w-28" />
          <div className="grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-border bg-border">
            {Array.from({ length: 2 }).map((_, i) => (
              <div key={i} className="space-y-2 bg-card px-4 py-5 sm:px-6">
                <Skeleton className="h-3 w-16" />
                <Skeleton className="h-7 w-24" />
                <Skeleton className="h-3 w-32 max-w-full" />
              </div>
            ))}
          </div>
        </div>
      </div>
      <span className="sr-only">{t('dashboard.loading')}</span>
    </div>
  )
}

/** A 56px ruled placeholder shaped like SessionRow: title, meta, duration. */
export function SkeletonRow() {
  return (
    <div className="flex h-14 items-center gap-4 border-t border-border px-2">
      <div className="flex-1 space-y-1.5">
        <Skeleton className="h-3.5 w-2/5" />
        <Skeleton className="h-3 w-1/4" />
      </div>
      <Skeleton className="h-3 w-10" />
    </div>
  )
}

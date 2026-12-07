import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { ExternalLink } from 'lucide-react'
import { useAuth } from '@/contexts/AuthContext'
import { useUsageStats } from '@/hooks/useUsageStats'
import { useFormatters } from '@/i18n/useFormatters'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { UsageBar } from '@/components/ui/usage-bar'
import { StorageQuotaNotice } from '@/components/media/StorageQuotaNotice'
import { getKeycloakAccountSecurityUrl } from '@/lib/keycloak'
import type { UsageStats, UserStorageState } from '@/types/usage'

type TranslateFn = (key: string, options?: Record<string, unknown>) => string

function formatDuration(totalSeconds: number, t: TranslateFn): string {
  if (totalSeconds === 0) return t('profile.usage.duration.zero')
  const hours = Math.floor(totalSeconds / 3600)
  const minutes = Math.floor((totalSeconds % 3600) / 60)
  if (hours === 0 && minutes === 0) return t('profile.usage.duration.lessThanMinute')
  if (hours === 0) return t('profile.usage.duration.minutes', { count: minutes })
  if (minutes === 0) return t('profile.usage.duration.hours', { count: hours })
  return t('profile.usage.duration.hoursMinutes', { hours, minutes })
}

function formatBytes(bytes: number, formatNumber: (value: number) => string): string {
  const units = ['B', 'KB', 'MB', 'GB', 'TB']
  let value = Math.max(bytes, 0)
  let unitIndex = 0
  while (value >= 1024 && unitIndex < units.length - 1) {
    value /= 1024
    unitIndex += 1
  }
  return `${formatNumber(value)} ${units[unitIndex]}`
}

function usageBarState(state: UserStorageState): 'ok' | 'warning' | 'full' {
  return state === 'warning' || state === 'full' ? state : 'ok'
}

export function ProfileSection() {
  const { t } = useTranslation('settings')
  const { user, isLoading } = useAuth()
  const { data: usageStats, isLoading: usageLoading, isError } = useUsageStats()

  return (
    <div className="space-y-6">
      <div className="border-b pb-4">
        <h2 className="text-section font-normal">{user?.name || t('profile.title')}</h2>
        <p className="text-sm text-muted-foreground">{t('profile.description')}</p>
      </div>

      {isLoading || !user ? (
        <div className="space-y-4 rounded-lg border bg-card p-4">
          <Skeleton className="h-5 w-48" />
          <Skeleton className="h-4 w-64" />
          <Skeleton className="h-4 w-32" />
        </div>
      ) : (
        <div className="space-y-4 rounded-lg border bg-card p-4">
          <div className="grid gap-1">
            <p className="text-sm text-muted-foreground">{t('profile.email')}</p>
            <p className="text-sm">{user.email}</p>
          </div>
          <div className="grid gap-1">
            <p className="text-sm text-muted-foreground">{t('profile.username')}</p>
            <p className="text-sm">{user.username}</p>
          </div>
          <p className="text-xs text-muted-foreground">{t('profile.ssoNote')}</p>
          {/* Password and MFA are managed on the local Keycloak account page. */}
          <div className="pt-2">
            <Button asChild variant="outline" size="sm">
              <a href={getKeycloakAccountSecurityUrl()} target="_blank" rel="noreferrer">
                {t('profile.securityAction')}
                <ExternalLink className="ml-1 h-3.5 w-3.5" aria-hidden="true" />
              </a>
            </Button>
          </div>
        </div>
      )}

      <div className="border-b pb-4">
        <h2 className="text-section font-normal">{t('profile.usage.title')}</h2>
        <p className="text-sm text-muted-foreground">{t('profile.usage.description')}</p>
      </div>

      {usageLoading ? (
        <div className="space-y-3">
          {Array.from({ length: 3 }, (_, index) => (
            <Skeleton key={index} className="h-6 w-full" />
          ))}
        </div>
      ) : isError ? (
        <p className="text-sm text-muted-foreground">{t('profile.usage.error')}</p>
      ) : usageStats ? (
        <UsageList stats={usageStats} />
      ) : null}
    </div>
  )
}

function UsageRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid gap-1 py-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:gap-x-6">
      <dt className="text-sm text-muted-foreground">{label}</dt>
      <dd className="text-sm tabular-nums sm:text-right">{children}</dd>
    </div>
  )
}

/** A quiet definition list. Rows that do not apply (no storage cap, retention
 *  off) are left out rather than shown as "Unlimited" or "Not enabled". */
function UsageList({ stats }: { stats: UsageStats }) {
  const { t } = useTranslation('settings')
  const formatters = useFormatters()
  const storage = stats.user_storage
  return (
    <>
      <dl className="divide-y border-b">
        <UsageRow label={t('profile.usage.audioProcessed')}>
          <span data-testid="audio-duration">
            {formatDuration(stats.total_duration_seconds, t)}
          </span>
        </UsageRow>
        {stats.live_recording_retention_enabled && (
          <UsageRow label={t('profile.usage.liveRecordingRetention')}>
            <span data-testid="recording-retention">
              {t('profile.usage.retentionDays', { count: stats.live_recording_retention_days })}
            </span>
          </UsageRow>
        )}
        {storage?.enforced && (
          <UsageRow label={t('profile.usage.storage')}>
            <span data-testid="storage-usage">
              {formatBytes(storage.used_bytes, formatters.number)} /{' '}
              {formatBytes(storage.limit_bytes, formatters.number)}
            </span>
            <span className="block text-xs text-muted-foreground" data-testid="storage-remaining">
              {t('profile.usage.remaining', {
                value: formatBytes(storage.remaining_bytes, formatters.number),
              })}
            </span>
            <UsageBar
              className="mt-2 sm:ml-auto sm:w-48"
              used={storage.used_bytes}
              total={storage.limit_bytes}
              state={usageBarState(storage.state)}
            />
          </UsageRow>
        )}
      </dl>
      <StorageQuotaNotice storage={storage} className="mt-3" />
    </>
  )
}

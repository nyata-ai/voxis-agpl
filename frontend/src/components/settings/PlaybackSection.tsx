import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { usePreferences, useUpdatePreferences } from '@/hooks/useSettings'
import { Label } from '@/components/ui/label'
import { Slider } from '@/components/ui/slider'
import { Skeleton } from '@/components/ui/skeleton'

/** Same form as the player: 1x, 1.25x, 1.5x. */
function formatSpeed(speed: number): string {
  return `${speed}x`
}

/**
 * Default playback speed. Rendered inside the Appearance section under
 * "Reading and playback"; it is not a settings section of its own.
 */
export function PlaybackSection() {
  const { t } = useTranslation('settings')
  const { data: preferences, isLoading } = usePreferences()
  const { mutate: updatePreferences } = useUpdatePreferences()
  const [localSpeed, setLocalSpeed] = useState<number | null>(null)

  const heading = (
    <div className="border-b pb-4">
      <h3 className="text-title">{t('appearance.readingPlayback.title')}</h3>
      <p className="text-sm text-muted-foreground">{t('appearance.readingPlayback.description')}</p>
    </div>
  )

  if (isLoading || !preferences) {
    return (
      <div className="space-y-6">
        {heading}
        <div className="space-y-4 rounded-lg border bg-card p-4">
          <Skeleton className="h-6 w-32" />
          <Skeleton className="h-4 w-full" />
        </div>
      </div>
    )
  }

  const displaySpeed = localSpeed ?? preferences.playback_speed

  return (
    <div className="space-y-6">
      {heading}

      <div className="space-y-4 rounded-lg border bg-card p-4">
        <div className="flex items-center justify-between">
          <Label>{t('playback.speed')}</Label>
          <span className="text-sm tabular-nums">{formatSpeed(displaySpeed)}</span>
        </div>
        <Slider
          aria-label={t('playback.speed')}
          min={0.5}
          max={2}
          step={0.25}
          value={[displaySpeed]}
          onValueChange={([value]) => setLocalSpeed(value)}
          onValueCommit={([value]) => {
            setLocalSpeed(null)
            updatePreferences({ playback_speed: value })
          }}
        />
        <div className="flex justify-between text-xs text-muted-foreground">
          {[0.5, 1, 1.5, 2].map((mark) => (
            <span key={mark}>{formatSpeed(mark)}</span>
          ))}
        </div>
      </div>
    </div>
  )
}

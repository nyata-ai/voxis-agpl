import { Sun, Moon, Monitor } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { useThemeStore, type Theme } from '@/stores/theme'
import { useUpdatePreferences } from '@/hooks/useSettings'
import { cn } from '@/lib/utils'
import { PlaybackSection } from './PlaybackSection'

const themes: { value: Theme; labelKey: string; icon: typeof Sun; descriptionKey: string }[] = [
  {
    value: 'light',
    labelKey: 'appearance.light',
    icon: Sun,
    descriptionKey: 'appearance.lightDescription',
  },
  {
    value: 'dark',
    labelKey: 'appearance.dark',
    icon: Moon,
    descriptionKey: 'appearance.darkDescription',
  },
  {
    value: 'system',
    labelKey: 'appearance.system',
    icon: Monitor,
    descriptionKey: 'appearance.systemDescription',
  },
]

export function AppearanceSection() {
  const { t } = useTranslation('settings')
  const { theme, setTheme } = useThemeStore()
  const { mutate: updatePreferences } = useUpdatePreferences()

  function handleThemeChange(newTheme: Theme) {
    setTheme(newTheme)
    updatePreferences({ theme: newTheme })
  }

  return (
    <div className="space-y-10">
      <div className="space-y-6">
        <div className="border-b pb-4">
          <h2 className="text-section font-normal">{t('appearance.title')}</h2>
          <p className="text-sm text-muted-foreground">{t('appearance.description')}</p>
        </div>

        <div className="grid grid-cols-3 gap-4">
          {themes.map(({ value, labelKey, icon: Icon, descriptionKey }) => {
            const isActive = theme === value
            return (
              <button
                key={value}
                type="button"
                aria-pressed={isActive}
                onClick={() => handleThemeChange(value)}
                className={cn(
                  // Counsel: the chosen option is an ink border on the accent
                  // fill, never green.
                  'flex flex-col items-center gap-2 rounded-lg border bg-card p-4 transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2',
                  isActive && 'border-foreground bg-accent'
                )}
              >
                <Icon className="h-5 w-5" strokeWidth={1.75} aria-hidden="true" />
                <span className="text-sm font-semibold">{t(labelKey)}</span>
                <span className="text-xs text-muted-foreground text-center">
                  {t(descriptionKey)}
                </span>
              </button>
            )
          })}
        </div>
      </div>
      <PlaybackSection />
    </div>
  )
}

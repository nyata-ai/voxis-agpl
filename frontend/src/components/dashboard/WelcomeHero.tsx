import { useTranslation } from 'react-i18next'
import { ArrowDown } from 'lucide-react'
import { HeroWaveform } from './HeroWaveform'

interface WelcomeHeroProps {
  displayName: string
}

/** First-visit welcome: a white panel in the same calm language as the rest
 * of Home, sitting above the "Start a transcript" strip and handing over to
 * it with "Start with one of these". The strip's cells are the actions, so the
 * panel carries no button of its own. */
export function WelcomeHero({ displayName }: WelcomeHeroProps) {
  const { t } = useTranslation('auth')

  return (
    <section aria-labelledby="welcome-heading">
      <div className="overflow-hidden rounded-xl border border-border bg-card">
        <div className="grid gap-0 md:grid-cols-[minmax(0,1fr)_minmax(0,1.6fr)]">
          <div className="hidden items-center overflow-hidden border-border bg-muted px-6 md:flex md:border-r">
            <HeroWaveform seed={`welcome-${displayName}`} className="text-ink-faint" />
          </div>
          <div className="flex flex-col gap-3 p-6 sm:p-8">
            <p className="text-caption font-semibold text-muted-foreground">{t('dashboard.welcome.eyebrow')}</p>
            <h2 id="welcome-heading" className="text-page text-foreground sm:text-display">
              {t('dashboard.welcome.title', { name: displayName })}
            </h2>
            <p className="max-w-md text-body text-muted-foreground">{t('dashboard.welcome.body')}</p>
            <p className="text-body text-muted-foreground">{t('dashboard.welcome.security')}</p>
            <p className="mt-1 flex items-center gap-1.5 text-body font-semibold text-foreground">
              {t('dashboard.welcome.startWith')}
              <ArrowDown className="h-4 w-4" aria-hidden="true" />
            </p>
          </div>
        </div>
      </div>
    </section>
  )
}

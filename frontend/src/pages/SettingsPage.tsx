import { useEffect, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { useSearchParams } from 'react-router-dom'
import { ProfileSection } from '@/components/settings/ProfileSection'
import { AppearanceSection } from '@/components/settings/AppearanceSection'
import { LanguageSection } from '@/components/settings/LanguageSection'
import { TranscriptionSection } from '@/components/settings/TranscriptionSection'
import { SummarySection } from '@/components/settings/SummarySection'
import { ApiKeysSection } from '@/components/settings/ApiKeysSection'
import { Page, PageHeader } from '@/components/layout/Page'
import { cn } from '@/lib/utils'

/** Sections that were folded into another: old `?section=` links still land. */
const SECTION_ALIASES: Record<string, string> = { playback: 'appearance' }

/** The phone tab strip's end padding (`px-6`), which the trailing fade covers. */
const TAB_STRIP_END_PAD_PX = 24

export function SettingsPage() {
  const { t } = useTranslation('settings')
  // The open section lives in `?section=`, so Back, refresh and links from the
  // guide land on it. An unknown or absent value means Profile.
  const [searchParams, setSearchParams] = useSearchParams()

  const sections = [
    { id: 'profile', labelKey: 'nav.profile', component: ProfileSection },
    { id: 'appearance', labelKey: 'nav.appearance', component: AppearanceSection },
    { id: 'language', labelKey: 'nav.language', component: LanguageSection },
    { id: 'transcription', labelKey: 'nav.transcription', component: TranscriptionSection },
    { id: 'summary', labelKey: 'nav.summary', component: SummarySection },
    { id: 'api-keys', labelKey: 'nav.apiKeys', component: ApiKeysSection },
  ]

  const raw = searchParams.get('section')
  const requested = raw ? (SECTION_ALIASES[raw] ?? raw) : null
  const active = sections.find((s) => s.id === requested) ?? sections[0]
  const ActiveComponent = active.component

  // On phones the tabs are one scrolling row: bring the open one clear of the
  // trailing fade, so a deep link to API keys does not open with its own tab
  // off-screen. scrollLeft, not scrollIntoView: Chrome's scrollIntoView also
  // moves the Tab starting point to the tab, and the first Tab press would then
  // pass over the skip link and the phone bar. In the desktop column every tab
  // already fits, so nothing overflows and nothing moves.
  const listRef = useRef<HTMLUListElement>(null)
  useEffect(() => {
    const list = listRef.current
    const current = list?.querySelector<HTMLElement>('[aria-current="page"]')
    if (!list || !current) return
    const overflow =
      current.getBoundingClientRect().right -
      (list.getBoundingClientRect().right - TAB_STRIP_END_PAD_PX)
    if (overflow > 0) list.scrollLeft += overflow
  }, [active.id])

  function openSection(id: string) {
    const next = new URLSearchParams(searchParams)
    if (id === sections[0].id) next.delete('section')
    else next.set('section', id)
    // A section is a view of one page: Back leaves Settings, not the last tab.
    setSearchParams(next, { replace: true })
  }

  return (
    <Page header={<PageHeader title={t('page.title')} description={t('page.subtitle')} />}>
      <div className="flex flex-col gap-6 md:flex-row md:gap-8">
        {/* Phones: one horizontally scrolling row of 44px tabs whose trailing
            edge fades out (over the row's end padding, so the last tab is
            clear once scrolled to) to say there is more. md+: a list pinned
            near the window top. Both mark the open tab like the sidebar: stone
            fill and 600 ink, no underline. */}
        <nav
          aria-label={t('page.title')}
          className="-mx-6 shrink-0 md:sticky md:top-[calc(var(--app-header-h)_+_1.5rem)] md:mx-0 md:w-48 md:self-start lg:w-56"
        >
          <ul
            ref={listRef}
            className="flex gap-1 overflow-x-auto px-6 [mask-image:linear-gradient(to_right,black_calc(100%_-_1.5rem),transparent)] md:flex-col md:gap-px md:overflow-visible md:px-0 md:[mask-image:none]"
          >
            {sections.map((section) => {
              const isActive = section.id === active.id
              return (
                <li key={section.id} className="shrink-0">
                  <button
                    type="button"
                    onClick={() => openSection(section.id)}
                    aria-current={isActive ? 'page' : undefined}
                    className={cn(
                      'flex min-h-11 w-full items-center whitespace-nowrap rounded-md px-3 text-left text-body transition-colors md:min-h-9',
                      'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring',
                      isActive
                        ? 'bg-accent font-semibold text-foreground'
                        : 'text-muted-foreground hover:bg-accent/60 hover:text-foreground'
                    )}
                  >
                    {t(section.labelKey)}
                  </button>
                </li>
              )
            })}
          </ul>
        </nav>

        <div className="min-w-0 flex-1">
          <ActiveComponent />
        </div>
      </div>
    </Page>
  )
}

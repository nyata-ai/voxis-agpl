import { Link, useLocation } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { ExternalLink, Plus } from 'lucide-react'
import { cn, formatDuration } from '@/lib/utils'
import { getVisibleNavGroups, routes, type NavGroup, type RouteConfig } from '@/config/routes'
import { useAdmin } from '@/hooks/useAdmin'
import { useCaptureStore } from '@/stores/capture'
import { useRecordingStore } from '@/stores/recording'
import { Button } from '@/components/ui/button'
import { ConfidentialityNote } from './ConfidentialityNote'
import { LanguageSwitcher } from './LanguageSwitcher'
import { SearchTrigger } from './SearchTrigger'
import { UserButton } from './UserButton'

// Session pages sit under their own paths but belong to the Library, so the
// Library item stays current while one is open.
const LIBRARY_SESSION_PREFIXES = [
  routes.transcriptions.path,
  routes.media.path,
  routes.summaries.path,
].map((path) => `${path}/`)

/** Whether a nav item is the page the reader is on. */
function isNavItemCurrent(routePath: string, pathname: string): boolean {
  if (pathname === routePath) return true
  if (routePath !== routes.library.path) return false
  return LIBRARY_SESSION_PREFIXES.some((prefix) => pathname.startsWith(prefix))
}

interface SidebarProps {
  id?: string
  className?: string
  onNavigate?: () => void
}

/**
 * The whole desktop chrome, top to bottom: wordmark, search (Ctrl/⌘ K), the one
 * "New transcript" entry point, the Work links, a flexible gap and the
 * Account links, then the account menu, language and the confidentiality line.
 * Below `md` the same element is the phone drawer (MainLayout positions it).
 */
export function Sidebar({ id, className, onNavigate }: SidebarProps) {
  const { t } = useTranslation('auth')
  const location = useLocation()
  const { data: admin } = useAdmin()
  const openCapture = useCaptureStore((s) => s.openCapture)
  const groups = getVisibleNavGroups({ isAdmin: admin?.admin === true })
  const workGroup = groups.find((group) => group.id === 'work')
  const accountGroup = groups.find((group) => group.id === 'account')

  const handleNewTranscript = () => {
    openCapture('upload')
    onNavigate?.()
  }

  const renderGroup = (group: NavGroup | undefined) =>
    group && (
      <ul aria-label={t(group.labelKey)} className="space-y-px">
        {group.routes.map((route) => (
          <li key={route.path}>
            <NavLink
              route={route}
              isActive={isNavItemCurrent(route.path, location.pathname)}
              onNavigate={onNavigate}
            />
          </li>
        ))}
      </ul>
    )

  return (
    <aside id={id} aria-label={t('layout.sidebar')} className={cn('flex flex-col border-r bg-muted', className)}>
      <div className="space-y-3 px-3 pt-4">
        {/* The phone bar already carries the wordmark above the drawer. */}
        <Link
          to={routes.dashboard.path}
          onClick={onNavigate}
          className="hidden rounded-md px-2 py-1 text-section tracking-tight focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring md:block"
        >
          {t('layout.brand')}
        </Link>
        <SearchTrigger onOpen={onNavigate} />
        <Button className="w-full max-md:h-11" onClick={handleNewTranscript}>
          <Plus aria-hidden="true" />
          {t('layout.newTranscription')}
        </Button>
        <LiveRecordingLink onNavigate={onNavigate} />
      </div>
      {/* flex-1 + min-h-0 let the links scroll on their own when everything
          does not fit a short viewport — min-h-0 overrides flexbox's default
          min-height:auto, which would otherwise make the aside overflow. The
          top block and the account footer stay pinned. */}
      <nav
        className="flex min-h-0 flex-1 flex-col overflow-y-auto px-3 pt-5"
        aria-label={t('layout.mainNavigation')}
      >
        {renderGroup(workGroup)}
        <div className="mt-auto space-y-2 pt-6 pb-3">
          {renderGroup(accountGroup)}
        </div>
      </nav>
      <div className="space-y-2 border-t px-3 pt-2 pb-3">
        <div className="flex items-center gap-1">
          <UserButton />
          <LanguageSwitcher />
        </div>
        <ConfidentialityNote className="px-2" />
        <SourceLink />
      </div>
    </aside>
  )
}

/**
 * The AGPL source offer, on every page of the app: anyone who uses this
 * installation over a network can download the source it runs.
 */
function SourceLink() {
  const { t } = useTranslation('oss')
  return (
    <a
      href="/source.tar.gz"
      className="block rounded-md px-2 text-caption text-ink-faint underline-offset-2 hover:text-foreground hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      {t('legal.source')}
    </a>
  )
}

/**
 * While this tab records, a way back to the recorder: the live-red pulsing dot
 * (paused: the dot holds still) and the running time. Nothing otherwise.
 * Recording state lives in this tab's recording store; the activity feed only
 * learns of a session once it is being saved.
 */
function LiveRecordingLink({ onNavigate }: { onNavigate?: () => void }) {
  const { t } = useTranslation('auth')
  const status = useRecordingStore((s) => s.status)
  const elapsed = useRecordingStore((s) => s.elapsed)
  if (status !== 'recording' && status !== 'paused') return null

  const time = formatDuration(elapsed)
  return (
    <Link
      to={routes.record.path}
      onClick={onNavigate}
      className="flex min-h-11 items-center gap-2.5 rounded-md px-2.5 text-body font-semibold text-foreground transition-colors hover:bg-accent/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring md:min-h-9"
    >
      <span
        aria-hidden="true"
        className={cn('h-2 w-2 shrink-0 rounded-full bg-live', status === 'recording' && 'status-pulse')}
      />
      <span className="min-w-0 truncate tabular-nums">
        {status === 'paused'
          ? t('layout.liveIndicatorPaused', { time })
          : t('layout.liveIndicator', { time })}
      </span>
    </Link>
  )
}

interface NavLinkProps {
  route: RouteConfig
  isActive: boolean
  onNavigate?: () => void
}

function NavLink({ route, isActive, onNavigate }: NavLinkProps) {
  const { t } = useTranslation('auth')
  const Icon = route.icon
  const label = route.labelKey ? t(route.labelKey) : route.label

  const className = cn(
    // 44px rows in the phone drawer (touch-target rule); 36px from md. The
    // current page gets the stone accent fill and weight; green is kept for
    // actions, links, focus and playback, never for navigation.
    'group flex min-h-11 items-center gap-2.5 rounded-md px-2.5 text-body transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring md:min-h-9',
    isActive
      ? 'bg-accent font-semibold text-foreground'
      : 'text-muted-foreground hover:bg-accent/60 hover:text-foreground'
  )
  const content = (
    <>
      <Icon
        className={cn(
          'h-4 w-4 shrink-0 transition-opacity',
          isActive ? 'opacity-100' : 'opacity-70 group-hover:opacity-100'
        )}
        aria-hidden="true"
      />
      <span className="flex-1">{label}</span>
      {route.openInNewTab && (
        <>
          <ExternalLink
            className="h-3.5 w-3.5 shrink-0 opacity-70 group-hover:opacity-100"
            aria-hidden="true"
          />
          <span className="sr-only"> {t('layout.opensInNewTab')}</span>
        </>
      )}
    </>
  )

  // Some nav destinations (e.g. the user guide) are their own standalone page
  // outside the app shell — open them in a new tab via a plain anchor instead
  // of a router Link, and skip the active-state highlight since the current
  // route is never this one.
  if (route.openInNewTab) {
    return (
      // onNavigate still fires so the mobile drawer closes in the original tab,
      // matching every other nav item.
      <a
        href={route.path}
        target="_blank"
        rel="noopener noreferrer"
        onClick={onNavigate}
        className={className}
      >
        {content}
      </a>
    )
  }

  return (
    <Link
      to={route.path}
      onClick={onNavigate}
      className={className}
      aria-current={isActive ? 'page' : undefined}
    >
      {content}
    </Link>
  )
}

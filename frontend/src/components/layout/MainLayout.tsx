import { useState, useEffect, useCallback, useRef } from 'react'
import { useLocation, useSearchParams } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { Header } from './Header'
import { Sidebar } from './Sidebar'
import { ActivityTray } from '@/components/activity/ActivityTray'
import { CaptureModal } from '@/components/capture/CaptureModal'
import { useCaptureStore } from '@/stores/capture'
import { isCaptureTab, routes } from '@/config/routes'
import { cn } from '@/lib/utils'

const SIDEBAR_ID = 'app-sidebar'
const MAIN_ID = 'main-content'

interface MainLayoutProps {
  children: React.ReactNode
}

export function MainLayout({ children }: MainLayoutProps) {
  const { t } = useTranslation('auth')
  const [sidebarOpen, setSidebarOpen] = useState(false)
  const mainRef = useRef<HTMLElement>(null)
  // No useSyncLanguage() here: App mounts it once above the router so the public
  // routes get the saved language too.
  const captureOpen = useCaptureStore((s) => s.open)
  const openCapture = useCaptureStore((s) => s.openCapture)
  const [searchParams, setSearchParams] = useSearchParams()
  // Home carries the same activity items inline in its In progress band (and
  // finished ones in Recent), so the floating tray there would be a second
  // copy of one truth.
  const showActivityTray = useLocation().pathname !== routes.dashboard.path

  const closeSidebar = useCallback(() => setSidebarOpen(false), [])

  // `?capture=<tab>` is a trigger, not state: consume it, then strip it so a
  // refresh or a Back press doesn't reopen the modal. Mounted at the layout so
  // the deep link works on every authenticated route.
  useEffect(() => {
    const tab = searchParams.get('capture')
    if (!isCaptureTab(tab)) return

    openCapture(tab)
    const nextParams = new URLSearchParams(searchParams)
    nextParams.delete('capture')
    setSearchParams(nextParams, { replace: true })
  }, [searchParams, setSearchParams, openCapture])

  useEffect(() => {
    if (!sidebarOpen) return

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        closeSidebar()
      }
    }

    document.addEventListener('keydown', handleKeyDown)
    return () => document.removeEventListener('keydown', handleKeyDown)
  }, [sidebarOpen, closeSidebar])

  return (
    // A column at least one dynamic viewport tall. No footer: the legal links
    // live in the account menu, so app pages end where their content does.
    <div className="relative flex min-h-dvh flex-col">
      {/* First stop for the keyboard: past the phone bar and the sidebar,
          straight to the page. Hidden until it takes focus. Focus moves in
          script so the URL keeps no #fragment for the router to see. */}
      <a
        href={`#${MAIN_ID}`}
        onClick={(event) => {
          event.preventDefault()
          mainRef.current?.focus()
        }}
        className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-[60] focus:inline-flex focus:h-10 focus:items-center focus:rounded-full focus:border focus:bg-card focus:px-4 focus:text-body focus:font-semibold focus:text-foreground focus:shadow-md focus:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
      >
        {t('layout.skipToMain')}
      </a>
      <Header
        onMenuClick={() => setSidebarOpen(!sidebarOpen)}
        menuOpen={sidebarOpen}
        menuId={SIDEBAR_ID}
      />
      <div className="flex flex-1">
        {/* Mobile sidebar overlay */}
        {sidebarOpen && (
          <div
            className="fixed inset-0 z-40 bg-background/80 backdrop-blur-sm md:hidden"
            onClick={closeSidebar}
            aria-hidden="true"
          />
        )}
        {/* The sidebar is the whole desktop chrome. Below md it is a drawer
            under the phone bar; --app-header-h is that bar's height there and
            0 from md, so one top/height pair serves both. dvh, not vh: on
            phones 100vh runs under the browser's bottom bar and would hide
            the account row pinned to the drawer's foot. */}
        <Sidebar
          id={SIDEBAR_ID}
          className={cn(
            'fixed left-0 top-[var(--app-header-h)] z-40 h-[calc(100dvh_-_var(--app-header-h))] w-[var(--app-sidebar-w)] transition-[transform,visibility] md:translate-x-0',
            // A closed drawer is also invisible below md, so its links leave
            // the tab order and the accessibility tree instead of sitting
            // focusable off-screen. visibility flips after the slide ends.
            sidebarOpen ? 'translate-x-0' : 'max-md:invisible -translate-x-full'
          )}
          onNavigate={closeSidebar}
        />
        {/* tabIndex -1 lets the skip link move focus here, not just scroll. */}
        <main
          ref={mainRef}
          id={MAIN_ID}
          tabIndex={-1}
          className="flex-1 min-w-0 focus:outline-none md:ml-[var(--app-sidebar-w)]"
        >
          <div className="px-6 py-8 lg:px-10">{children}</div>
        </main>
      </div>
      {/* Conditional mount — the capture modal eagerly calls the upload and URL
          transcription hooks on render, so deferring construction until first open
          keeps the hook tree quiet for routes/tests that never start a capture. */}
      {captureOpen && <CaptureModal />}
      {showActivityTray && <ActivityTray />}
    </div>
  )
}

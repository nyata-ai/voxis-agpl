import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import { Menu, Plus, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useCaptureStore } from '@/stores/capture'
import { cn } from '@/lib/utils'

interface HeaderProps {
  onMenuClick?: () => void
  /** Whether the phone drawer is open, for the menu button's aria-expanded. */
  menuOpen?: boolean
  /** The drawer's element id, for the menu button's aria-controls. */
  menuId?: string
}

/**
 * The phone top bar (below `md` only): the menu button that opens the sidebar
 * as a drawer, the wordmark, and "New transcript". From `md` up the sidebar is
 * the whole chrome and this bar does not render. Its `h-14` is
 * `--app-header-h` in globals.css; change one and the other must follow.
 */
export function Header({ onMenuClick, menuOpen = false, menuId }: HeaderProps) {
  const { t } = useTranslation('auth')
  const openCapture = useCaptureStore((s) => s.openCapture)

  return (
    <header className="sticky top-0 z-50 flex h-14 w-full items-center gap-1 border-b bg-muted px-2 md:hidden">
      <Button
        variant="ghost"
        size="icon"
        className="h-11 w-11"
        onClick={onMenuClick}
        aria-label={menuOpen ? t('layout.closeMenu') : t('layout.openMenu')}
        aria-expanded={menuOpen}
        aria-controls={menuId}
      >
        {menuOpen ? (
          <X className="h-4 w-4" aria-hidden="true" />
        ) : (
          <Menu className="h-4 w-4" aria-hidden="true" />
        )}
      </Button>

      <Link
        to="/dashboard"
        className="flex min-h-11 items-center rounded-md px-1 text-title font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        {t('layout.brand')}
      </Link>

      {/* The open drawer carries its own New transcript; hiding this one keeps
          a single filled green button in view. `invisible` also takes it out
          of the tab order without shifting the bar. */}
      <Button
        className={cn('ml-auto h-11', menuOpen && 'invisible')}
        onClick={() => openCapture('upload')}
      >
        <Plus aria-hidden="true" />
        {t('layout.newTranscription')}
      </Button>
    </header>
  )
}

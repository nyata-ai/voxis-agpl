import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Search } from 'lucide-react'
import { SearchOmnibar } from '@/components/dashboard/SearchOmnibar'

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  const tag = target.tagName
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true
  return target.isContentEditable
}

function isMacUserAgent(): boolean {
  return typeof navigator !== 'undefined' && /Mac/i.test(navigator.userAgent)
}

/** Open Radix overlays the shortcut must not stack on: dialogs (capture modal,
 * the omnibar itself), alert dialogs (delete confirmations) and menus (the
 * account and language menus). Radix tags its content with data-state="open"
 * whatever the role. */
const OPEN_OVERLAYS = [
  '[role="dialog"][data-state="open"]',
  '[role="alertdialog"][data-state="open"]',
  '[role="menu"][data-state="open"]',
].join(', ')

interface SearchTriggerProps {
  /** Runs after a click opens search — the phone drawer closes itself here. */
  onOpen?: () => void
}

/**
 * The sidebar's search field. It only looks like an input: a click, or the
 * global Ctrl/⌘ K shortcut it owns, opens the search omnibar. The sidebar is
 * mounted on every MainLayout route (as the phone drawer too), so the shortcut
 * works everywhere the shell does.
 */
export function SearchTrigger({ onOpen }: SearchTriggerProps) {
  const { t } = useTranslation('auth')
  const [searchOpen, setSearchOpen] = useState(false)
  const isMac = isMacUserAgent()
  // One string for what the chip shows and what the button is called.
  const shortcut = isMac ? '⌘K' : 'Ctrl K'

  useEffect(() => {
    function handler(event: KeyboardEvent) {
      // Only the bare Meta/Ctrl + K opens the omnibar. Ctrl+Shift+K is Firefox devtools;
      // Alt+K is reserved for browser/OS access keys; key-repeat would just flicker.
      if (event.shiftKey || event.altKey || event.repeat) return
      if (isEditableTarget(event.target)) return
      const metaKey = isMacUserAgent() ? event.metaKey : event.ctrlKey
      if (!metaKey || event.key.toLowerCase() !== 'k') return
      // Don't stack on top of any already-open Radix overlay (see OPEN_OVERLAYS).
      if (document.querySelector(OPEN_OVERLAYS)) return
      event.preventDefault()
      setSearchOpen(true)
    }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [])

  function handleClick() {
    setSearchOpen(true)
    onOpen?.()
  }

  return (
    <>
      <button
        type="button"
        onClick={handleClick}
        aria-label={t('layout.openSearchWithShortcut', { shortcut })}
        aria-keyshortcuts={isMac ? 'Meta+K' : 'Control+K'}
        // 44px on phones (touch-target rule); input height from md.
        className="flex min-h-11 w-full items-center gap-2 rounded-md border border-input bg-card px-3 text-body text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 md:min-h-9"
      >
        <Search className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        <span className="flex-1 text-left">{t('layout.search')}</span>
        <kbd className="hidden rounded-sm border border-border px-1 text-caption text-muted-foreground md:inline">
          {shortcut}
        </kbd>
      </button>

      {searchOpen && <SearchOmnibar open={searchOpen} onOpenChange={setSearchOpen} />}
    </>
  )
}

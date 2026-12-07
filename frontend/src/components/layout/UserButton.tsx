import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { ExternalLink, LogOut, Monitor, Moon, Settings, Sun } from 'lucide-react'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { useAuth } from '@/contexts/AuthContext'
import { useThemeStore, type Theme } from '@/stores/theme'
import { useUpdatePreferences } from '@/hooks/useSettings'
import { countAllUnsent } from '@/lib/chunk-outbox'
import { SignOutWarningDialog } from './SignOutWarningDialog'

function firstGrapheme(value: string | undefined): string | null {
  if (!value) return null
  // Array.from handles astral-plane characters (emoji, some CJK) correctly,
  // whereas `value[0]` returns a lone UTF-16 surrogate half.
  const first = Array.from(value)[0]
  return first?.toUpperCase() ?? null
}

export function UserButton() {
  const { t } = useTranslation('auth')
  const { user, logout } = useAuth()
  const theme = useThemeStore((s) => s.theme)
  const setTheme = useThemeStore((s) => s.setTheme)
  const { mutate: updatePreferences } = useUpdatePreferences()
  const [confirmSignOut, setConfirmSignOut] = useState(false)

  if (!user) return null

  function handleThemeChange(next: Theme) {
    setTheme(next)
    // Mirror AppearanceSection — persist server-side so the choice survives device changes.
    updatePreferences({ theme: next })
  }

  // Sign-out wipes the browser's unsent recording audio; warn before that
  // loses anything. If the store cannot be read, sign out anyway.
  async function handleSignOut() {
    let unsent = 0
    try {
      unsent = await countAllUnsent()
    } catch {
      unsent = 0
    }
    if (unsent > 0) {
      setConfirmSignOut(true)
      return
    }
    void logout()
  }

  const initial = firstGrapheme(user.name) ?? firstGrapheme(user.email) ?? '?'
  const displayName = user.name || user.username || user.email

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          {/* Fills the sidebar's account row; 44px tall so it is a phone-sized
              target in the drawer too. */}
          <button
            type="button"
            className="flex min-h-11 min-w-0 flex-1 items-center gap-2 rounded-md px-2 py-1 text-left transition-colors hover:bg-accent/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            aria-label={t('layout.accountMenu', { name: displayName })}
          >
            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-foreground text-caption font-semibold text-background">
              {initial}
            </span>
            <span className="min-w-0 leading-tight">
              <span className="block truncate text-caption font-semibold text-foreground">{displayName}</span>
              <span className="block truncate text-caption text-muted-foreground">{user.email}</span>
            </span>
          </button>
        </DropdownMenuTrigger>

        <DropdownMenuContent side="top" align="start" sideOffset={8} className="w-56">
          <DropdownMenuLabel className="font-normal">
            <div className="space-y-0.5">
              <p className="truncate text-sm font-semibold leading-none">{displayName}</p>
              <p className="truncate text-xs text-muted-foreground">{user.email}</p>
            </div>
          </DropdownMenuLabel>
          <DropdownMenuSeparator />

          <DropdownMenuItem asChild>
            <Link to="/settings" className="flex w-full items-center">
              <Settings className="mr-2 h-3.5 w-3.5" aria-hidden="true" />
              {t('layout.settings')}
            </Link>
          </DropdownMenuItem>

          <DropdownMenuSub>
            <DropdownMenuSubTrigger>
              <ThemeIcon theme={theme} />
              <span className="ml-2">{t('layout.theme')}</span>
            </DropdownMenuSubTrigger>
            <DropdownMenuSubContent>
              <DropdownMenuRadioGroup
                value={theme}
                onValueChange={(v) => handleThemeChange(v as Theme)}
              >
                <DropdownMenuRadioItem value="light">
                  <Sun className="mr-2 h-3.5 w-3.5" aria-hidden="true" />
                  {t('layout.light')}
                </DropdownMenuRadioItem>
                <DropdownMenuRadioItem value="dark">
                  <Moon className="mr-2 h-3.5 w-3.5" aria-hidden="true" />
                  {t('layout.dark')}
                </DropdownMenuRadioItem>
                <DropdownMenuRadioItem value="system">
                  <Monitor className="mr-2 h-3.5 w-3.5" aria-hidden="true" />
                  {t('layout.system')}
                </DropdownMenuRadioItem>
              </DropdownMenuRadioGroup>
            </DropdownMenuSubContent>
          </DropdownMenuSub>

          <DropdownMenuSeparator />
          <LegalMenuItems />
          <DropdownMenuSeparator />

          <DropdownMenuItem onClick={() => void handleSignOut()} className="text-foreground">
            <LogOut className="mr-2 h-3.5 w-3.5" aria-hidden="true" />
            {t('layout.signOut')}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <SignOutWarningDialog
        open={confirmSignOut}
        onOpenChange={setConfirmSignOut}
        onConfirm={() => void logout()}
      />
    </>
  )
}

/** The edition's terms and licensing, its data-flow page and the source
 *  download, each opening in a new tab so the work behind the menu stays put.
 *  App pages carry no footer; this is where those documents live inside the
 *  app (the sidebar foot also links the source, see Sidebar). */
const LEGAL_LINKS = [
  { href: '/terms', labelKey: 'oss:landing.terms' },
  { href: '/privacy', labelKey: 'oss:landing.security' },
  { href: '/source.tar.gz', labelKey: 'oss:legal.source' },
] as const

function LegalMenuItems() {
  const { t } = useTranslation(['oss', 'auth'])

  return (
    <>
      {LEGAL_LINKS.map((link) => (
        <DropdownMenuItem key={link.href} asChild>
          <a href={link.href} target="_blank" rel="noopener noreferrer" className="flex w-full items-center">
            <ExternalLink className="mr-2 h-3.5 w-3.5" aria-hidden="true" />
            {t(link.labelKey)}
            <span className="sr-only"> {t('auth:layout.opensInNewTab')}</span>
          </a>
        </DropdownMenuItem>
      ))}
    </>
  )
}

function ThemeIcon({ theme }: { theme: Theme }) {
  if (theme === 'light') return <Sun className="h-3.5 w-3.5" aria-hidden="true" />
  if (theme === 'dark') return <Moon className="h-3.5 w-3.5" aria-hidden="true" />
  return <Monitor className="h-3.5 w-3.5" aria-hidden="true" />
}

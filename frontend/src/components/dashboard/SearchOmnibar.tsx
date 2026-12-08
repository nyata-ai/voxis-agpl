import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router-dom'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { FileAudio, FileText, Search, X } from 'lucide-react'
import { useDebounce } from '@/hooks/useDebounce'
import { useUnifiedSearch } from '@/hooks/useSearch'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import type { SearchItem, SearchResponse } from '@/types/search'

interface SearchOmnibarProps {
  open: boolean
  onOpenChange: (open: boolean) => void
}

type ResultKind = 'media' | 'transcription'
type TranslateFn = (key: string, options?: Record<string, unknown>) => string

interface OmnibarResult {
  id: string
  kind: ResultKind
  title: string
  caption: string
  to: string
}

const MAX_RESULTS = 10

export function SearchOmnibar({ open, onOpenChange }: SearchOmnibarProps) {
  const { t } = useTranslation('auth')
  const navigate = useNavigate()
  const [query, setQuery] = useState('')
  const [activeIndex, setActiveIndex] = useState(0)
  const inputRef = useRef<HTMLInputElement | null>(null)

  const debounced = useDebounce(query.trim(), 180)
  const hasQuery = debounced.length > 0

  const searchQuery = useUnifiedSearch({
    search: debounced,
    limit: MAX_RESULTS,
    enabled: hasQuery,
  })

  const results = useMemo<OmnibarResult[]>(() => {
    if (debounced.length === 0) return []
    return toOmnibarResults(searchQuery.data, t)
  }, [debounced, searchQuery.data, t])

  useEffect(() => {
    setActiveIndex(0)
  }, [results.length])

  useEffect(() => {
    if (!open) {
      setQuery('')
      setActiveIndex(0)
      return
    }
    const id = requestAnimationFrame(() => inputRef.current?.focus())
    return () => cancelAnimationFrame(id)
  }, [open])

  /** The Library filters its own list, so it still works when search is down. */
  function searchInLibrary(text: string) {
    onOpenChange(false)
    navigate('/library', { state: { search: text } })
  }

  function commit(result: OmnibarResult) {
    onOpenChange(false)
    navigate(result.to)
  }

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'ArrowDown') {
      event.preventDefault()
      if (results.length > 0) {
        setActiveIndex((i) => (i + 1) % results.length)
      }
    } else if (event.key === 'ArrowUp') {
      event.preventDefault()
      if (results.length > 0) {
        setActiveIndex((i) => (i - 1 + results.length) % results.length)
      }
    } else if (event.key === 'Enter') {
      event.preventDefault()
      const target = results[activeIndex]
      if (target) commit(target)
    }
  }

  const isLoading = searchQuery.isFetching
  const isError = searchQuery.isError
  const hasResults = results.length > 0

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="top-[18%] translate-y-0 max-w-xl gap-0 overflow-hidden p-0"
      >
        <DialogTitle className="sr-only">{t('dashboard.search.title')}</DialogTitle>
        <DialogDescription className="sr-only">{t('dashboard.search.description')}</DialogDescription>

        {/* pr-12 keeps the ESC hint clear of the dialog's close button (right-4). */}
        <div className="flex items-center gap-3 border-b py-3 pl-4 pr-12">
          <Search className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={onKeyDown}
            placeholder={t('dashboard.search.placeholder')}
            className="w-full bg-transparent text-sm outline-none placeholder:text-muted-foreground"
            aria-label={t('dashboard.search.title')}
          />
          <kbd className="hidden shrink-0 rounded-md border border-border/70 bg-muted/40 px-1.5 py-0.5 text-caption uppercase tracking-wider text-muted-foreground md:inline-flex">
            ESC
          </kbd>
        </div>

        <div className="max-h-[60vh] min-h-[160px] overflow-y-auto">
          {!hasQuery && <OmnibarHint />}
          {hasQuery && isError && (
            <OmnibarError
              retrying={isLoading}
              onRetry={() => void searchQuery.refetch()}
              onSearchLibrary={() => searchInLibrary(debounced)}
            />
          )}
          {hasQuery && !isError && !hasResults && !isLoading && (
            <OmnibarEmpty query={debounced} onSearchLibrary={() => searchInLibrary(debounced)} />
          )}
          {hasResults && (
            <ul role="listbox" aria-label={t('dashboard.search.results')}>
              {results.map((result, index) => (
                <OmnibarRow
                  key={result.id}
                  result={result}
                  active={index === activeIndex}
                  onActivate={() => commit(result)}
                  onHover={() => setActiveIndex(index)}
                />
              ))}
            </ul>
          )}
        </div>

        <OmnibarFooter />
      </DialogContent>
    </Dialog>
  )
}

/**
 * Title and file matches first, then matches inside transcript text: one row
 * per transcription, none that is already listed, and no more than
 * MAX_RESULTS rows in all.
 */
function toOmnibarResults(data: SearchResponse | undefined, t: TranslateFn): OmnibarResult[] {
  const results = (data?.items ?? []).map((item) => toOmnibarResult(item, t))
  const listed = new Set(results.map((result) => result.to))
  for (const item of data?.transcript_items ?? []) {
    if (results.length >= MAX_RESULTS) break
    const result: OmnibarResult = {
      ...toOmnibarResult(item, t),
      id: `transcript-${item.latest_transcription_id ?? item.id}`,
      kind: 'transcription',
    }
    if (listed.has(result.to)) continue
    listed.add(result.to)
    results.push(result)
  }
  return results
}

function toOmnibarResult(item: SearchItem, t: TranslateFn): OmnibarResult {
  return {
    id: `media-${item.id}`,
    kind: 'media',
    title: item.title?.trim() || t('dashboard.search.untitledFile'),
    caption: item.snippet || item.filename || item.status,
    to: item.latest_transcription_id
      ? `/transcriptions/${item.latest_transcription_id}`
      : `/media/${item.id}`,
  }
}

interface OmnibarErrorProps {
  retrying: boolean
  onRetry: () => void
  onSearchLibrary: () => void
}

/** Search is down: say so, and offer the two ways on. */
function OmnibarError({ retrying, onRetry, onSearchLibrary }: OmnibarErrorProps) {
  const { t } = useTranslation('auth')
  return (
    <div role="alert" className="space-y-4 px-5 py-8">
      <p className="flex items-center gap-3 text-sm text-destructive">
        <X className="h-4 w-4 shrink-0" aria-hidden="true" />
        <span>{t('dashboard.search.unavailable')}</span>
      </p>
      <div className="flex flex-wrap gap-2 pl-7">
        <Button variant="outline" size="sm" className="max-sm:h-11" onClick={onRetry} disabled={retrying}>
          {t('dashboard.search.retry')}
        </Button>
        <Button variant="ghost" size="sm" className="max-sm:h-11" onClick={onSearchLibrary}>
          {t('dashboard.search.searchLibrary')}
        </Button>
      </div>
    </div>
  )
}

function OmnibarHint() {
  const { t } = useTranslation('auth')
  return (
    <div className="px-5 py-6 text-xs text-muted-foreground">
      <p className="text-caption font-semibold text-foreground">
        {t('dashboard.search.tips')}
      </p>
      <ul className="mt-2 space-y-1.5">
        <li>{t('dashboard.search.tipQuery')}</li>
        <li>{t('dashboard.search.tipKeys')}</li>
      </ul>
    </div>
  )
}

interface OmnibarEmptyProps {
  query: string
  onSearchLibrary: () => void
}

/** Nothing here; the Library walks on through older transcripts. */
function OmnibarEmpty({ query, onSearchLibrary }: OmnibarEmptyProps) {
  const { t } = useTranslation('auth')
  return (
    <div className="space-y-4 px-5 py-8">
      <p className="flex items-center gap-3 text-sm text-muted-foreground">
        <X className="h-4 w-4 shrink-0" aria-hidden="true" />
        <span>
          {t('dashboard.search.noResults')}<span className="font-semibold text-foreground">"{query}"</span>.
        </span>
      </p>
      <div className="pl-7">
        <Button variant="ghost" size="sm" className="max-sm:h-11" onClick={onSearchLibrary}>
          {t('dashboard.search.searchLibrary')}
        </Button>
      </div>
    </div>
  )
}

function OmnibarFooter() {
  const { t } = useTranslation('auth')
  return (
    <div className="flex items-center justify-between border-t bg-muted px-4 py-2 text-caption text-muted-foreground">
      <span>{t('dashboard.search.footer')}</span>
      <span className="flex items-center gap-3">
        <FooterKey label="⏎" hint={t('dashboard.search.open')} />
        <FooterKey label="↑ ↓" hint={t('dashboard.search.navigate')} />
        <FooterKey label="ESC" hint={t('dashboard.search.close')} />
      </span>
    </div>
  )
}

function FooterKey({ label, hint }: { label: string; hint: string }) {
  return (
    <span className="flex items-center gap-1">
      <kbd className="rounded-md border border-border/70 bg-card px-1 py-0.5 text-caption text-foreground">
        {label}
      </kbd>
      <span className="lowercase">{hint}</span>
    </span>
  )
}

function OmnibarRow({
  result,
  active,
  onActivate,
  onHover,
}: {
  result: OmnibarResult
  active: boolean
  onActivate: () => void
  onHover: () => void
}) {
  const Icon = result.kind === 'media' ? FileAudio : FileText
  const { t } = useTranslation('auth')
  const kindLabel =
    result.kind === 'media' ? t('dashboard.search.kindFile') : t('dashboard.search.kindTranscript')

  return (
    // Listbox keyboard navigation is handled on the input above (arrow keys + Enter),
    // per the ARIA listbox pattern. Option rows are not tab stops, so onKeyDown here
    // would be unreachable — onClick is for mouse users only.
    // eslint-disable-next-line jsx-a11y/click-events-have-key-events
    <li
      role="option"
      aria-selected={active}
      onClick={onActivate}
      onMouseEnter={onHover}
      className={cn(
        'flex cursor-pointer items-center gap-3 border-b border-border/50 px-4 py-3 text-sm transition-colors',
        active ? 'bg-accent/60 text-foreground' : 'text-foreground hover:bg-accent/35'
      )}
    >
      <span
        className={cn(
          'flex h-7 w-7 shrink-0 items-center justify-center rounded-md border bg-background/70',
          active ? 'border-primary/60 text-primary' : 'text-muted-foreground'
        )}
      >
        <Icon className="h-3.5 w-3.5" aria-hidden="true" />
      </span>

      <div className="min-w-0 flex-1">
        <p className="truncate font-semibold">{result.title}</p>
        <p className="truncate text-xs text-muted-foreground">{result.caption}</p>
      </div>

      <span className="kicker ml-2 shrink-0">
        {kindLabel}
      </span>
    </li>
  )
}

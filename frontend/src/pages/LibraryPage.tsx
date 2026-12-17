import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import type { TFunction } from 'i18next'
import { Link, useLocation, useSearchParams } from 'react-router-dom'
import { Mic, Plus, Upload as UploadIcon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { Page, PageHeader } from '@/components/layout/Page'
import { LibraryToolbar } from '@/components/library/LibraryToolbar'
import { LibrarySelectionBar } from '@/components/library/LibrarySelectionBar'
import { BulkDeleteDialog } from '@/components/library/BulkDeleteDialog'
import { readSortParam, sortLibrary, type LibrarySort } from '@/components/library/library-sort'
import { useBulkDelete } from '@/components/library/useBulkDelete'
import { useLibrarySelection } from '@/components/library/useLibrarySelection'
import { useStepLabels } from '@/components/library/useStepLabels'
import { SkeletonRow } from '@/components/dashboard/DashboardSkeleton'
import { SessionRow } from '@/components/session/SessionRow'
import { RetranscribeDialog } from '@/components/transcription/RetranscribeDialog'
import { PaginationControls } from '@/components/media/PaginationControls'
import {
  LIBRARY_FETCH_LIMIT,
  useLibrarySessions,
  applyLibraryFilter,
  type LibraryFilter,
} from '@/hooks/useLibrarySessions'
import { useUnifiedSearch } from '@/hooks/useSearch'
import { ACTIVE_STATUSES, groupByDate, type LibraryItem } from '@/components/dashboard/library'
import { useDeleteMedia } from '@/hooks/useMedia'
import { useCaptureStore } from '@/stores/capture'
import { useDebounce } from '@/hooks/useDebounce'
import { routes } from '@/config/routes'
import { toast } from '@/lib/toast'
import type { TranscriptionItem } from '@/types/transcription'
import type { SearchItem } from '@/types/search'

const PAGE_SIZE = 12

/** Page size of the transcript-content search the server walks for us. */
const TRANSCRIPT_SEARCH_LIMIT = 50

type LibraryT = TFunction<['transcription', 'media', 'common']>

// `?source=` speaks the toolbar's vocabulary. Anything else, including the
// older audio and media values, reads as the whole list: every session in
// this edition is audio. A Map, not a plain object, so `?source=__proto__` or
// `?source=constructor` finds nothing instead of a prototype member.
const FILTER_PARAM_ALIASES: ReadonlyMap<string, LibraryFilter> = new Map<string, LibraryFilter>([
  ['all', 'all'],
  ['inMotion', 'inMotion'],
])
function readFilterParam(value: string | null): LibraryFilter {
  return (value && FILTER_PARAM_ALIASES.get(value)) || 'all'
}

/** A row's delete action removes the audio file and everything derived from
 * it (transcriptions, summaries, the stored object), so it needs a media ID. */
function canDelete(item: LibraryItem): boolean {
  return !!item.mediaId
}

/** How a finished bulk delete is reported: all gone, some left, or none. */
function reportBulkDelete(deleted: number, failed: number, t: LibraryT): void {
  if (failed === 0) {
    toast.success(t('media:library.bulkDelete.success', { count: deleted }))
    return
  }
  if (deleted === 0) {
    toast.error(t('media:library.bulkDelete.noneDeleted'))
    return
  }
  toast.error(
    t('media:library.bulkDelete.partial', { count: failed, done: deleted, total: deleted + failed })
  )
}

/** Longest search text taken from another page's hand-over. */
const MAX_HANDED_SEARCH = 200

/** The search dialog hands its text over in router state (never the URL, so a
 *  search for a client's name stays out of the address bar and history). */
function readHandedSearch(state: unknown): string | null {
  if (typeof state !== 'object' || state === null || !('search' in state)) return null
  const { search } = state
  return typeof search === 'string' ? search.slice(0, MAX_HANDED_SEARCH) : null
}

/** The Library's search text, taking over any text another page hands it,
 *  including while the Library is already open. */
function useLibrarySearch() {
  const location = useLocation()
  const [search, setSearch] = useState(() => readHandedSearch(location.state) ?? '')
  useEffect(() => {
    const handed = readHandedSearch(location.state)
    if (handed !== null) setSearch(handed)
  }, [location.key, location.state])
  return [search, setSearch] as const
}

export function LibraryPage() {
  const { t, i18n } = useTranslation(['transcription', 'media', 'common'])
  const [searchParams, setSearchParams] = useSearchParams()
  // Derived, not seeded: `?source=` is the single source of truth for the
  // active chip, so a link that moves the URL while the page is mounted moves
  // the list with it.
  const filter = readFilterParam(searchParams.get('source'))
  const sort = readSortParam(searchParams.get('sort'))
  const [search, setSearch] = useLibrarySearch()
  const [offset, setOffset] = useState(0)
  const [deleteTarget, setDeleteTarget] = useState<LibraryItem | null>(null)
  const [retranscribeTarget, setRetranscribeTarget] = useState<TranscriptionItem | null>(null)

  const debouncedSearch = useDebounce(search, 350)
  const query = debouncedSearch.trim()
  // Fetched unfiltered on purpose: the chips need a count for every filter,
  // including "in progress", which has no server-side total to read.
  const {
    items,
    totals,
    windowed,
    isLoading,
    isError,
    isPartialError,
    lensClipped,
    refetch,
    rawTranscriptions,
  } = useLibrarySessions(query)
  const deleteMutation = useDeleteMedia()

  useEffect(() => {
    setOffset(0)
  }, [query, filter, sort])

  const filtered = useMemo(
    () => sortLibrary(applyLibraryFilter(items, filter), sort, i18n.language),
    [items, filter, sort, i18n.language]
  )
  const selection = useLibrarySelection(filtered, canDelete)
  const bulkDelete = useBulkDelete()
  const [bulkOpen, setBulkOpen] = useState(false)
  const stepLabels = useStepLabels()
  const totalFiltered = filtered.length

  // Guard against the offset pointing past the (possibly shrunk) filtered set
  // after a delete, refetch, or polling update.
  useEffect(() => {
    if (offset > 0 && offset >= totalFiltered) {
      const lastPageStart = Math.max(0, Math.floor((totalFiltered - 1) / PAGE_SIZE) * PAGE_SIZE)
      setOffset(lastPageStart)
    }
  }, [offset, totalFiltered])

  const pageItems = useMemo(() => filtered.slice(offset, offset + PAGE_SIZE), [filtered, offset])

  const inMotionCount = useMemo(
    () => items.filter((item) => ACTIVE_STATUSES.has(item.status)).length,
    [items]
  )

  const handleFilterChange = useCallback(
    (next: LibraryFilter) => {
      const params = new URLSearchParams(searchParams)
      if (next === 'all') params.delete('source')
      else params.set('source', next)
      setSearchParams(params, { replace: true })
    },
    [searchParams, setSearchParams]
  )

  const handleSortChange = useCallback(
    (next: LibrarySort) => {
      const params = new URLSearchParams(searchParams)
      if (next === 'newest') params.delete('sort')
      else params.set('sort', next)
      setSearchParams(params, { replace: true })
    },
    [searchParams, setSearchParams]
  )

  const selectableOnPage = pageItems.filter(canDelete)
  const selectedOnPage = selectableOnPage.filter(selection.isSelected).length

  async function confirmBulkDelete() {
    const { deleted, failed } = await bulkDelete.run(selection.selectedItems)
    selection.replace(failed)
    setBulkOpen(false)
    reportBulkDelete(deleted.length, failed.length, t)
  }

  const handleDelete = useCallback((item: LibraryItem) => {
    setDeleteTarget(item)
  }, [])

  // A LibraryItem is a display projection; the dialog edits the server record,
  // so look it up by signature. A miss means the row outlived its source list:
  // do nothing rather than open a dialog over stale data.
  const handleRetranscribe = useCallback(
    (item: LibraryItem) => {
      const raw = rawTranscriptions.find((tx) => tx.id === item.signature)
      if (raw) setRetranscribeTarget(raw)
    },
    [rawTranscriptions]
  )

  const confirmDelete = useCallback(() => {
    if (!deleteTarget?.mediaId) return
    deleteMutation.mutate(deleteTarget.mediaId, {
      onSuccess: () => {
        setDeleteTarget(null)
        toast.success(t('media:delete.success'))
      },
      onError: () => {
        setDeleteTarget(null)
        toast.error(t('media:delete.failed'))
      },
    })
  }, [deleteTarget, deleteMutation, t])

  // Either list's window can clip; both produce the same kind of row.
  const clipped = totals.mediaList > windowed.mediaList || totals.media > windowed.media

  // Any failed source makes every count suspect (the rows come from a join
  // across both lists), so they read as an em-dash rather than a confident,
  // possibly wrong number. The total counts the raw media list: one media
  // file is one row whether or not it has been transcribed.
  const countOf = (value: number): number | null => (isPartialError || isError ? null : value)

  return (
    <Page header={<PageHeader title={t('desk.title')} description={t('desk.subtitle')} />}>
      <LibraryToolbar
        search={search}
        onSearchChange={setSearch}
        filter={filter}
        onFilterChange={handleFilterChange}
        counts={{ all: countOf(totals.mediaList), inMotion: countOf(inMotionCount) }}
      />

      {!isLoading && !isError && totalFiltered > 0 && (
        <LibrarySelectionBar
          selectableOnPage={selectableOnPage.length}
          selectedOnPage={selectedOnPage}
          selectedCount={selection.selectedItems.length}
          onSelectPage={(selected) => selection.setSelected(selectableOnPage, selected)}
          onClear={selection.clear}
          onDelete={() => setBulkOpen(true)}
          sort={sort}
          onSortChange={handleSortChange}
        />
      )}

      {isPartialError && !isLoading && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-dashed border-destructive/40 bg-destructive/5 px-4 py-2.5 text-body text-foreground"
        >
          <span>{t('list.loadFailedPartial')}</span>
          <Button variant="outline" size="sm" className="h-7 px-2.5 text-caption" onClick={refetch}>
            {t('list.retry')}
          </Button>
        </div>
      )}

      {(clipped || lensClipped) && !isLoading && (
        <p className="rounded-lg border border-dashed border-border/60 bg-muted/30 px-4 py-2 text-body text-muted-foreground">
          {clipped &&
            t('list.clipped', { limit: LIBRARY_FETCH_LIMIT, sources: t('list.clippedFiles') })}
          {clipped && lensClipped && ' '}
          {lensClipped && t('list.lensClipped')}
        </p>
      )}

      {isLoading ? (
        <LoadingState t={t} />
      ) : isError ? (
        <ErrorState onRetry={refetch} t={t} />
      ) : items.length === 0 && !query ? (
        <EmptyDeskState t={t} />
      ) : totalFiltered === 0 ? (
        <NoMatchState filterLabel={filter === 'inMotion' ? t('toolbar.inMotion') : null} t={t} />
      ) : (
        <LibraryList
          items={pageItems}
          grouped={sort === 'newest'}
          renderRow={(item) => (
            <SessionRow
              key={item.key}
              item={item}
              withOpenActions
              statusLabel={stepLabels.get(item.signature)}
              selection={{
                selectable: canDelete(item),
                selected: selection.isSelected(item),
                onSelectedChange: selection.toggle,
              }}
              onDelete={canDelete(item) ? handleDelete : undefined}
              onRetranscribe={item.retranscribable ? handleRetranscribe : undefined}
            />
          )}
        />
      )}

      <PaginationControls
        offset={offset}
        limit={PAGE_SIZE}
        total={totalFiltered}
        onPageChange={setOffset}
      />

      {/* The list's search matches titles and file names only, so a search
          also walks the text of completed transcripts. Keyed by the query: a
          new search starts again from the first page. */}
      {query && filter === 'all' && <TranscriptMatches key={query} query={query} />}

      {/* Delete confirmation: deletes the audio file and everything derived
          from it. */}
      <AlertDialog open={!!deleteTarget} onOpenChange={(open) => !open && setDeleteTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t('media:delete.title')}</AlertDialogTitle>
            <AlertDialogDescription>
              {t('media:delete.descriptionBefore')}
              <strong>{deleteTarget?.title}</strong>
              {t('media:delete.descriptionAfter')}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleteMutation.isPending}>
              {t('common:actions.cancel')}
            </AlertDialogCancel>
            <AlertDialogAction
              onClick={confirmDelete}
              disabled={deleteMutation.isPending}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {deleteMutation.isPending ? t('media:delete.deleting') : t('list.delete')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <BulkDeleteDialog
        open={bulkOpen}
        count={selection.selectedItems.length}
        progress={bulkDelete.progress}
        onConfirm={() => void confirmBulkDelete()}
        onCancel={() => setBulkOpen(false)}
      />

      {retranscribeTarget && (
        <RetranscribeDialog
          open={!!retranscribeTarget}
          onOpenChange={(open) => !open && setRetranscribeTarget(null)}
          transcription={retranscribeTarget}
        />
      )}
    </Page>
  )
}

interface LibraryListProps {
  items: LibraryItem[]
  /** Newest first reads as date groups; any other order is one plain list. */
  grouped: boolean
  renderRow: (item: LibraryItem) => ReactNode
}

/** One page of rows as ruled lists, under Today / This week / Earlier when
 *  the order is by date, newest first. */
function LibraryList({ items, grouped, renderRow }: LibraryListProps) {
  const { t } = useTranslation('transcription')
  if (!grouped) {
    return (
      <section aria-label={t('list.ariaLabel')} className="border-b border-border">
        {items.map(renderRow)}
      </section>
    )
  }
  return (
    <section aria-label={t('list.ariaLabel')} className="space-y-6">
      {groupByDate(items, new Date()).map((group) => (
        <div key={group.id} role="group" aria-labelledby={`library-group-${group.id}`}>
          <h2
            id={`library-group-${group.id}`}
            className="mb-2 px-2 text-body font-semibold text-muted-foreground"
          >
            {t(`list.group.${group.id}`)}
          </h2>
          <div className="border-b border-border">{group.items.map(renderRow)}</div>
        </div>
      ))}
    </section>
  )
}

/** One media file can have several transcriptions that each match. */
function transcriptResultKey(item: SearchItem): string {
  return item.latest_transcription_id ?? item.id
}

/** Adds the next page's matches, keeping one row per transcription. */
function appendDistinctSearchItems(current: SearchItem[], next: SearchItem[]): SearchItem[] {
  const known = new Set(current.map(transcriptResultKey))
  return [...current, ...next.filter((item) => !known.has(transcriptResultKey(item)))]
}

/**
 * Matches inside transcript text for one query. The server checks completed
 * transcripts a bounded page at a time; "Load more transcript matches" walks
 * on from where the last page stopped, and matches already found stay listed.
 */
function TranscriptMatches({ query }: { query: string }) {
  const { t } = useTranslation('oss')
  const [cursor, setCursor] = useState<string>()
  const [earlier, setEarlier] = useState<SearchItem[]>([])
  const search = useUnifiedSearch({
    search: query,
    limit: TRANSCRIPT_SEARCH_LIMIT,
    offset: 0,
    transcriptCursor: cursor,
  })
  const page = search.data
  const matches = appendDistinctSearchItems(earlier, page?.transcript_items ?? [])
  const moreRemain = page?.transcript_complete === false
  const nextCursor = page?.transcript_complete === false ? page.next_transcript_cursor : undefined

  function loadMore() {
    if (!nextCursor) return
    setEarlier(matches)
    setCursor(nextCursor)
  }

  // Nothing found and nothing left to check: the section has nothing to say.
  if (!search.isError && page && matches.length === 0 && !moreRemain) return null

  return (
    <section aria-label={t('library.transcriptMatches')} className="space-y-3">
      <h2 className="px-2 text-body font-semibold text-muted-foreground">
        {t('library.transcriptMatches')}
      </h2>
      {matches.length > 0 && <TranscriptMatchList matches={matches} />}
      {search.isError ? (
        <div
          role="alert"
          className="flex flex-wrap items-center gap-3 px-2 text-body text-destructive"
        >
          <span>{t('library.error')}</span>
          <Button variant="outline" size="sm" onClick={() => void search.refetch()}>
            {t('library.retry')}
          </Button>
        </div>
      ) : !page ? (
        <p className="px-2 text-body text-muted-foreground">{t('library.transcriptSearching')}</p>
      ) : (
        matches.length === 0 && (
          <p className="px-2 text-body text-muted-foreground">
            {t('library.transcriptPageNoMatches')}
          </p>
        )
      )}
      {moreRemain && (
        <div className="flex flex-wrap items-center gap-3 px-2">
          <p className="text-body text-muted-foreground">{t('library.transcriptSearchLimited')}</p>
          {nextCursor && (
            <Button variant="outline" size="sm" onClick={loadMore}>
              {t('library.moreTranscriptMatches')}
            </Button>
          )}
        </div>
      )}
    </section>
  )
}

/** Ruled rows like the session list: the title over the matching passage. */
function TranscriptMatchList({ matches }: { matches: SearchItem[] }) {
  const { t } = useTranslation('oss')
  return (
    <div className="border-b border-border">
      {matches.map((item) => (
        <Link
          key={transcriptResultKey(item)}
          to={
            item.latest_transcription_id
              ? `/transcriptions/${item.latest_transcription_id}`
              : `/media/${item.id}`
          }
          className="block border-t border-border px-2 py-2.5 transition-colors hover:bg-muted/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
        >
          <span className="block truncate text-body text-foreground">
            {item.title || item.filename || t('library.untitled')}
          </span>
          {item.snippet && (
            <span className="block truncate text-caption text-muted-foreground">{item.snippet}</span>
          )}
        </Link>
      ))}
    </div>
  )
}

function LoadingState({ t }: { t: LibraryT }) {
  return (
    <div className="border-b border-border" role="status">
      <span className="sr-only">{t('list.loading')}</span>
      {Array.from({ length: 6 }).map((_, i) => (
        <SkeletonRow key={i} />
      ))}
    </div>
  )
}

function ErrorState({ onRetry, t }: { onRetry: () => void; t: LibraryT }) {
  return (
    <div className="rounded-lg border border-dashed border-destructive/40 bg-destructive/5 px-6 py-12 text-center">
      <p className="text-lg font-normal text-foreground">{t('list.errorTitle')}</p>
      <p className="mt-1 text-sm text-muted-foreground">{t('list.errorBody')}</p>
      <Button variant="outline" size="sm" className="mt-4" onClick={onRetry}>
        {t('list.tryAgain')}
      </Button>
    </div>
  )
}

/** An empty Library says what it is for and offers the way to fill it: the
 * green "New transcript" button, plus Record (straight to the recorder, which
 * runs its own browser check) and Upload (the capture dialog on its tab). */
function EmptyDeskState({ t }: { t: LibraryT }) {
  const { t: tAuth } = useTranslation('auth')
  const openCapture = useCaptureStore((s) => s.openCapture)

  return (
    <div className="rounded-lg border border-dashed border-border/60 px-6 py-12 text-center">
      <p className="text-section font-normal text-foreground">{t('list.emptyTitle')}</p>
      <p className="mx-auto mt-2 max-w-md text-body text-muted-foreground">{t('list.emptyBody')}</p>
      <div className="mt-6 flex flex-wrap items-center justify-center gap-2">
        <Button onClick={() => openCapture('upload')}>
          <Plus aria-hidden="true" />
          {tAuth('layout.newTranscription')}
        </Button>
        <Button variant="outline" asChild>
          <Link to={routes.record.path}>
            <Mic aria-hidden="true" />
            {tAuth('layout.quickAction.record')}
          </Link>
        </Button>
        <Button variant="outline" onClick={() => openCapture('upload')}>
          <UploadIcon aria-hidden="true" />
          {tAuth('layout.quickAction.upload')}
        </Button>
      </div>
    </div>
  )
}

function NoMatchState({ filterLabel, t }: { filterLabel: string | null; t: LibraryT }) {
  return (
    <div className="rounded-lg border border-dashed border-border/60 px-6 py-12 text-center">
      <p className="text-lg font-normal text-foreground">
        {filterLabel ? t('list.noMatchFiltered', { filter: filterLabel }) : t('list.noMatch')}
      </p>
      <p className="mt-1 text-sm text-muted-foreground">{t('list.noMatchBody')}</p>
    </div>
  )
}

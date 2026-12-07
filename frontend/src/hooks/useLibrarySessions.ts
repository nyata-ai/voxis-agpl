import { useMemo } from 'react'
import { useTranscriptionList } from '@/hooks/useTranscription'
import { useSearchMedia } from '@/hooks/useMedia'
import { useLensCounts } from '@/hooks/useLensCounts'
import { ACTIVE_STATUSES, buildLibrary, type LibraryItem } from '@/components/dashboard/library'
import type { TranscriptionItem } from '@/types/transcription'

// Fetch a generous window from each list and join in the browser. Raise this,
// or move the join to the server, if the windowed totals start clipping rows.
export const LIBRARY_FETCH_LIMIT = 100

export type LibraryFilter = 'all' | 'inMotion'

export interface UseLibrarySessionsResult {
  items: LibraryItem[]
  isLoading: boolean
  /** Both sources failed: nothing renderable at all. */
  isError: boolean
  /** One source failed while the other still renders. */
  isPartialError: boolean
  /** Window accounting for the page's clipped-window banner. `media` describes
   * the transcription list; `mediaList` the raw media list, which can clip on
   * its own because untranscribed uploads are rows of their own. */
  totals: { media: number; mediaList: number }
  windowed: { media: number; mediaList: number }
  /** The lens-count join's own window missed summaries; row counts may be low. */
  lensClipped: boolean
  refetch: () => void
  /** The server records behind the rows: the retranscribe dialog needs the
   * full transcription, which it looks up by `LibraryItem.signature`. */
  rawTranscriptions: TranscriptionItem[]
}

/** The filter semantics, exported so the page can narrow the unfiltered set
 * it also counts for the filter chips. */
export function applyLibraryFilter(items: LibraryItem[], filter: LibraryFilter): LibraryItem[] {
  switch (filter) {
    case 'inMotion':
      return items.filter((item) => ACTIVE_STATUSES.has(item.status))
    case 'all':
      return items
    default: {
      const exhaustive: never = filter
      return exhaustive
    }
  }
}

/**
 * The Library's session list: one join (buildLibrary) over the raw media list
 * and the transcription list, annotated with client-side summary counts for
 * rows that have a transcription. Always returns the UNFILTERED set; the page
 * narrows it with `applyLibraryFilter`.
 */
export function useLibrarySessions(search: string): UseLibrarySessionsResult {
  const trimmed = search.trim()
  const transcriptionQuery = useTranscriptionList(LIBRARY_FETCH_LIMIT, 0, trimmed)
  const mediaQuery = useSearchMedia({ search: trimmed, limit: LIBRARY_FETCH_LIMIT })

  const media = useMemo(() => mediaQuery.data?.items ?? [], [mediaQuery.data])
  const transcriptions = useMemo(
    () => transcriptionQuery.data?.items ?? EMPTY_TRANSCRIPTIONS,
    [transcriptionQuery.data]
  )

  const baseItems = useMemo(() => buildLibrary(media, transcriptions), [media, transcriptions])

  // Untranscribed media can never have summaries, so skip the summary fetch
  // when no row has a transcription to annotate.
  const hasTranscribedRows = useMemo(
    () => baseItems.some((item) => item.kind === 'transcription'),
    [baseItems]
  )
  const lens = useLensCounts(hasTranscribedRows)

  const items = useMemo(
    () =>
      baseItems.map((item) => {
        // lens.counts is keyed by transcription id: an untranscribed row's
        // media-id signature must not look it up.
        if (item.kind !== 'transcription') return item
        const count = lens.counts.get(item.signature)
        if (count === undefined) return item
        return { ...item, lensCount: count }
      }),
    [baseItems, lens.counts]
  )

  const isError = transcriptionQuery.isError && mediaQuery.isError
  const isPartialError = !isError && (transcriptionQuery.isError || mediaQuery.isError)

  return {
    items,
    isLoading: transcriptionQuery.isLoading || mediaQuery.isLoading,
    isError,
    isPartialError,
    totals: {
      media: transcriptionQuery.data?.total ?? 0,
      mediaList: mediaQuery.data?.total ?? 0,
    },
    windowed: { media: transcriptions.length, mediaList: media.length },
    lensClipped: lens.clipped,
    rawTranscriptions: transcriptions,
    refetch: () => {
      void transcriptionQuery.refetch()
      void mediaQuery.refetch()
      lens.refetch()
    },
  }
}

// Referentially stable fallback: a fresh [] would defeat the memos above on
// every render while the query is unresolved.
const EMPTY_TRANSCRIPTIONS: TranscriptionItem[] = []

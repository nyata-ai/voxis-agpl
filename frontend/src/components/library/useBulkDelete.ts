import { useCallback, useState } from 'react'
import { useDeleteMedia } from '@/hooks/useMedia'
import type { LibraryItem } from '@/components/dashboard/library'

export interface BulkDeleteProgress {
  done: number
  total: number
}

export interface BulkDeleteResult {
  deleted: LibraryItem[]
  failed: LibraryItem[]
}

/**
 * Deletes sessions one at a time through the same media delete the row menu
 * uses, so the server sees one request at a time and a failure halfway leaves
 * a clear split of what went and what stayed. The loop is bounded by the
 * list it is given (at most one Library fetch window). Every item must carry
 * a `mediaId`; callers pass only rows that can be deleted.
 */
export function useBulkDelete() {
  const { mutateAsync } = useDeleteMedia()
  const [progress, setProgress] = useState<BulkDeleteProgress | null>(null)

  const run = useCallback(
    async (items: LibraryItem[]): Promise<BulkDeleteResult> => {
      const result: BulkDeleteResult = { deleted: [], failed: [] }
      setProgress({ done: 0, total: items.length })
      for (const [index, item] of items.entries()) {
        try {
          if (!item.mediaId) throw new Error('row has no media to delete')
          await mutateAsync(item.mediaId)
          result.deleted.push(item)
        } catch {
          // Reported to the reader as a count; the rows stay selected.
          result.failed.push(item)
        }
        setProgress({ done: index + 1, total: items.length })
      }
      setProgress(null)
      return result
    },
    [mutateAsync]
  )

  return { run, progress, isRunning: progress !== null }
}

import { useCallback, useMemo, useState } from 'react'
import type { LibraryItem } from '@/components/dashboard/library'

/**
 * The Library's picked rows, by row key. Only rows that are in the current
 * filtered list and pass `isSelectable` count, so a filter or search change
 * can never leave an invisible row queued for deletion.
 */
export function useLibrarySelection(visible: LibraryItem[], isSelectable: (item: LibraryItem) => boolean) {
  const [keys, setKeys] = useState<ReadonlySet<string>>(() => new Set())

  const selectedItems = useMemo(
    () => visible.filter((item) => keys.has(item.key) && isSelectable(item)),
    [visible, keys, isSelectable]
  )

  const setSelected = useCallback((items: LibraryItem[], selected: boolean) => {
    setKeys((current) => {
      const next = new Set(current)
      for (const item of items) {
        if (selected) next.add(item.key)
        else next.delete(item.key)
      }
      return next
    })
  }, [])

  const toggle = useCallback(
    (item: LibraryItem, selected: boolean) => setSelected([item], selected),
    [setSelected]
  )

  /** Keeps exactly these rows picked (after a partial bulk delete). */
  const replace = useCallback((items: LibraryItem[]) => {
    setKeys(new Set(items.map((item) => item.key)))
  }, [])

  const clear = useCallback(() => setKeys(new Set()), [])

  const isSelected = useCallback((item: LibraryItem) => keys.has(item.key), [keys])

  return { selectedItems, isSelected, toggle, setSelected, replace, clear }
}

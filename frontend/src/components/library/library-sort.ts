import type { LibraryItem } from '@/components/dashboard/library'

export const LIBRARY_SORTS = ['newest', 'oldest', 'longest', 'name'] as const

export type LibrarySort = (typeof LIBRARY_SORTS)[number]

/** `?sort=` is user-editable like any URL input: anything unknown is newest. */
export function readSortParam(value: string | null): LibrarySort {
  return LIBRARY_SORTS.find((sort) => sort === value) ?? 'newest'
}

const byNewest = (a: LibraryItem, b: LibraryItem) => b.timestamp - a.timestamp

/** A row with no known length sorts after every row that has one. */
function lengthOf(item: LibraryItem): number {
  return item.durationSeconds !== undefined && item.durationSeconds > 0 ? item.durationSeconds : -1
}

/**
 * The rows in the order the reader asked for, as a new array. Ties fall back
 * to newest first, so the order never shuffles between polls. Names compare
 * in the reader's language, numbers inside names by value ("Part 2" before
 * "Part 10"), and untitled rows go last.
 */
export function sortLibrary(items: LibraryItem[], sort: LibrarySort, locale: string): LibraryItem[] {
  const sorted = [...items]
  switch (sort) {
    case 'newest':
      return sorted.sort(byNewest)
    case 'oldest':
      return sorted.sort((a, b) => a.timestamp - b.timestamp)
    case 'longest':
      return sorted.sort((a, b) => lengthOf(b) - lengthOf(a) || byNewest(a, b))
    case 'name': {
      const collator = new Intl.Collator(locale, { sensitivity: 'base', numeric: true })
      return sorted.sort((a, b) => {
        const titleA = a.title.trim()
        const titleB = b.title.trim()
        if (!titleA || !titleB) return Number(!titleA) - Number(!titleB) || byNewest(a, b)
        return collator.compare(titleA, titleB) || byNewest(a, b)
      })
    }
    default: {
      const exhaustive: never = sort
      return exhaustive
    }
  }
}

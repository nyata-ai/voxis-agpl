import { useId } from 'react'
import { useTranslation } from 'react-i18next'
import { Trash2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { LIBRARY_SORTS, readSortParam, type LibrarySort } from './library-sort'

interface LibrarySelectionBarProps {
  /** How many rows on this page can be picked; 0 hides the page checkbox. */
  selectableOnPage: number
  /** How many of those are picked. */
  selectedOnPage: number
  /** Picked rows across every page of the current filter. */
  selectedCount: number
  onSelectPage: (selected: boolean) => void
  onClear: () => void
  onDelete: () => void
  sort: LibrarySort
  onSortChange: (sort: LibrarySort) => void
}

/**
 * The row above the Library list: pick every row on the page, then (once
 * something is picked) how many, Clear and Delete selected; and on the right
 * the sort order. The list itself is the selection's evidence: picked rows sit
 * on a stone fill.
 */
export function LibrarySelectionBar({
  selectableOnPage,
  selectedOnPage,
  selectedCount,
  onSelectPage,
  onClear,
  onDelete,
  sort,
  onSortChange,
}: LibrarySelectionBarProps) {
  const { t } = useTranslation('media')
  const sortLabelId = useId()
  const pageState =
    selectedOnPage === 0 ? false : selectedOnPage === selectableOnPage ? true : 'indeterminate'

  return (
    <div className="flex min-h-11 flex-wrap items-center justify-between gap-x-4 gap-y-2">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        {selectableOnPage > 0 && (
          <label className="flex min-h-11 cursor-pointer items-center gap-2.5 rounded-md pl-4 pr-2 text-body text-muted-foreground sm:min-h-8 sm:pl-3">
            <Checkbox checked={pageState} onCheckedChange={(checked) => onSelectPage(checked === true)} />
            {t('library.select.page')}
          </label>
        )}
        {selectedCount > 0 && (
          <>
            <span role="status" className="text-body font-semibold text-foreground">
              {t('library.select.count', { count: selectedCount })}
            </span>
            <Button variant="ghost" size="sm" className="max-sm:h-11" onClick={onClear}>
              {t('library.select.clear')}
            </Button>
            <Button
              variant="outline"
              size="sm"
              className="text-destructive hover:text-destructive max-sm:h-11"
              onClick={onDelete}
            >
              <Trash2 aria-hidden="true" />
              {t('library.select.delete')}
            </Button>
          </>
        )}
      </div>

      <div className="flex items-center gap-2">
        <span id={sortLabelId} className="text-body text-muted-foreground">
          {t('library.sort.label')}
        </span>
        <Select value={sort} onValueChange={(value) => onSortChange(readSortParam(value))}>
          <SelectTrigger aria-labelledby={sortLabelId} className="h-11 w-auto min-w-40 gap-2 sm:h-8">
            <SelectValue />
          </SelectTrigger>
          <SelectContent align="end">
            {LIBRARY_SORTS.map((option) => (
              <SelectItem key={option} value={option}>
                {t(`library.sort.${option}`)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
    </div>
  )
}

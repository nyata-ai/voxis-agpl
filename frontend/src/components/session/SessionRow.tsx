import { Link } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { Download, FileText, MoreHorizontal, Pencil, RefreshCw, Trash2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { StatusChip } from '@/components/ui/status-chip'
import { LanguageBadge } from './LanguageBadge'
import { statusTone } from '@/lib/status-tone'
import { formatDuration, cn } from '@/lib/utils'
import { formatLanguageCodes } from '@/lib/languages'
import { useFormatters } from '@/i18n/useFormatters'
import type { LibraryItem } from '@/components/dashboard/library'

/** A row's place in a multi-select list (the Library). */
export interface RowSelection {
  /** Whether this row can be picked at all; when false the row keeps the
   *  column's space so titles still line up, but shows no checkbox. */
  selectable: boolean
  selected: boolean
  onSelectedChange: (item: LibraryItem, selected: boolean) => void
}

export interface SessionRowProps {
  item: LibraryItem
  /**
   * Caller must gate applicability per item (e.g. only pass this for rows
   * the user is allowed to delete) — SessionRow shows the overflow menu
   * whenever a handler is present, with no eligibility check of its own.
   */
  onDelete?: (item: LibraryItem) => void
  /**
   * Unlike the other handlers, eligibility travels with the row: the menu
   * item renders only when `item.retranscribable` is also true, so callers
   * may pass this unconditionally.
   */
  onRetranscribe?: (item: LibraryItem) => void
  /**
   * Caller must gate applicability per item before exposing rename —
   * SessionRow shows the overflow menu whenever a handler is present, with no
   * eligibility check of its own.
   */
  onRename?: (item: LibraryItem) => void
  /** Adds Open (and Export, once a transcript is finished) to the row menu. */
  withOpenActions?: boolean
  /** Words for a running row's status chip, e.g. the activity step
   *  ("Transcribing") instead of the stored status ("Processing"). */
  statusLabel?: string
  /** Present in a multi-select list; draws the checkbox column. */
  selection?: RowSelection
  /** Extra classes on the row (Home's one-off arrival tint). */
  className?: string
}

/** The reader opens its Details tab at the export section for this hash. */
function exportLink(item: LibraryItem): string | null {
  if (item.kind !== 'transcription' || item.status !== 'completed') return null
  return `${item.to}#export`
}

/**
 * One row for each audio session, transcribed or not, built entirely from a
 * LibraryItem. Home's Recent list and the Library both use it. A ruled row
 * (hairline on top, no card): title and a muted meta line, then fixed-width languages and date columns and a
 * length column, so they line up down the list, and an optional overflow
 * menu. A running or failed row keeps its date and shows its status chip in
 * the length column. Below `sm` it folds to two columns: title over meta on
 * the left, and the date over the length (or chip) on the right.
 */
export function SessionRow({
  item,
  onDelete,
  onRetranscribe,
  onRename,
  withOpenActions = false,
  statusLabel,
  selection,
  className,
}: SessionRowProps) {
  const { t } = useTranslation('common')
  const title = item.title.trim() || t('session.untitled')
  const showDropdown =
    withOpenActions || !!onDelete || !!onRename || (!!onRetranscribe && item.retranscribable)
  const selected = selection?.selected === true

  return (
    <div
      className={cn('group/row relative border-t border-border', selected && 'bg-accent', className)}
    >
      <Link
        to={item.to}
        className={cn(
          'grid min-h-14 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 px-2 py-2.5',
          'sm:grid-cols-[minmax(0,1fr)_5rem_7rem_minmax(7rem,max-content)]',
          'transition-colors hover:bg-muted/60',
          'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring',
          selection && 'pl-12 sm:pl-11',
          showDropdown && 'pr-14 sm:pr-11'
        )}
      >
        <RowTitle item={item} title={title} selected={selected} />

        <span className="hidden min-w-0 sm:block">
          {item.languages.length > 0 && !item.languages.includes('auto') && (
            <span title={t('session.languages', { codes: formatLanguageCodes(item.languages) })}>
              <LanguageBadge languages={item.languages} />
            </span>
          )}
        </span>

        <RowFacts item={item} statusLabel={statusLabel} />
      </Link>

      {selection?.selectable && (
        <RowCheckbox item={item} title={title} selection={selection} />
      )}

      {showDropdown && (
        <RowMenu
          item={item}
          title={title}
          withOpenActions={withOpenActions}
          onDelete={onDelete}
          onRetranscribe={onRetranscribe}
          onRename={onRename}
        />
      )}
    </div>
  )
}

/** Title, with source context for screen readers, over the meta line. */
function RowTitle({ item, title, selected }: { item: LibraryItem; title: string; selected: boolean }) {
  const { t } = useTranslation('common')
  const lensCount = item.lensCount ?? 0
  const meta = [
    item.speakerCount && item.speakerCount > 0 ? t('session.speaker', { count: item.speakerCount }) : null,
    lensCount > 0 ? t('session.lens', { count: lensCount }) : null,
  ]
    .filter(Boolean)
    .join(' · ')

  return (
    <span className="min-w-0">
      <span className="sr-only">{t('session.source.audio')}. </span>
      <span className="flex min-w-0 items-center gap-1.5">
        <span className={cn('truncate text-body text-foreground', selected && 'font-semibold')}>{title}</span>
      </span>
      {meta && <span className="block truncate text-caption text-muted-foreground">{meta}</span>}
    </span>
  )
}

/**
 * The date and the length. On phones the date stacks over the length at the
 * row's end, the fact people scan for; from `sm` the wrapper dissolves and
 * each takes its own column. A status chip takes the length's place: a
 * running job has no final length yet, and its date still says when it began.
 */
function RowFacts({ item, statusLabel }: { item: LibraryItem; statusLabel?: string }) {
  const formatters = useFormatters()
  const date = item.dateValue ? formatters.relativeDate(item.dateValue) : ''
  const tone = statusTone(item.status)
  const showStatusChip = tone !== 'neutral'
  const showDuration = !showStatusChip && item.durationSeconds !== undefined && item.durationSeconds > 0

  return (
    <span className="flex flex-col items-end gap-0.5 sm:contents">
      <span className="whitespace-nowrap text-caption text-muted-foreground sm:truncate">{date}</span>
      {showStatusChip ? (
        <span className="flex justify-end">
          <StatusChip status={item.status} label={tone === 'live' ? statusLabel : undefined} />
        </span>
      ) : (
        <span className="text-right text-caption tabular-nums text-muted-foreground">
          {showDuration ? formatDuration(item.durationSeconds ?? 0) : ''}
        </span>
      )}
    </span>
  )
}

/** The row's checkbox, laid over the row link like the menu. Its label is a
 *  44px target on phones and 32px from `sm`, well past the 24px floor. */
function RowCheckbox({ item, title, selection }: { item: LibraryItem; title: string; selection: RowSelection }) {
  const { t } = useTranslation('media')
  return (
    <label className="absolute left-0.5 top-1/2 flex h-11 w-11 -translate-y-1/2 cursor-pointer items-center justify-center rounded-md sm:left-1 sm:h-8 sm:w-8">
      <Checkbox
        checked={selection.selected}
        onCheckedChange={(checked) => selection.onSelectedChange(item, checked === true)}
        aria-label={t('library.select.row', { title })}
      />
    </label>
  )
}

type RowMenuProps = Pick<
  SessionRowProps,
  'item' | 'onDelete' | 'onRetranscribe' | 'onRename' | 'withOpenActions'
> & {
  title: string
}

/** The row's overflow menu, laid over the row link rather than inside it. */
function RowMenu({ item, title, withOpenActions, onDelete, onRetranscribe, onRename }: RowMenuProps) {
  const { t } = useTranslation(['transcription', 'media'])
  const exportTo = withOpenActions ? exportLink(item) : null
  return (
    <div className="pointer-events-none absolute right-1 top-1/2 -translate-y-1/2">
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            variant="ghost"
            size="icon"
            // 44px on phones (touch-target rule), 32px from sm.
            className="pointer-events-auto h-11 w-11 shrink-0 sm:h-8 sm:w-8"
            aria-label={t('row.actionsLabel', { title })}
            // preventDefault + stopPropagation guards against the phantom
            // click iOS Safari can synthesize on a touch that drifts off
            // the button onto the parent anchor. Same guard as
            // TranscriptionRow's overflow trigger.
            onClick={(e) => {
              e.preventDefault()
              e.stopPropagation()
            }}
          >
            <MoreHorizontal className="h-4 w-4" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" onClick={(e) => e.stopPropagation()}>
          {withOpenActions && (
            <DropdownMenuItem asChild>
              <Link to={item.to}>
                <FileText className="mr-2 h-4 w-4" aria-hidden="true" />
                {t('media:library.row.open')}
              </Link>
            </DropdownMenuItem>
          )}
          {exportTo && (
            <DropdownMenuItem asChild>
              <Link to={exportTo}>
                <Download className="mr-2 h-4 w-4" aria-hidden="true" />
                {t('media:library.row.export')}
              </Link>
            </DropdownMenuItem>
          )}
          {onRetranscribe && item.retranscribable && (
            <DropdownMenuItem onClick={() => onRetranscribe(item)}>
              <RefreshCw className="mr-2 h-4 w-4" />
              {t('row.retranscribe')}
            </DropdownMenuItem>
          )}
          {onRename && (
            <DropdownMenuItem onClick={() => onRename(item)}>
              <Pencil className="mr-2 h-4 w-4" />
              {t('row.rename')}
            </DropdownMenuItem>
          )}
          {onDelete && (
            <DropdownMenuItem
              className="text-destructive focus:text-destructive"
              onClick={() => onDelete(item)}
            >
              <Trash2 className="mr-2 h-4 w-4" />
              {t('row.delete')}
            </DropdownMenuItem>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  )
}

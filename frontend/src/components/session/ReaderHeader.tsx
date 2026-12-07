import { useMemo, useRef, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import { ArrowLeft, Download, MoreHorizontal, Pencil, RefreshCw, Trash2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { StatusChip } from '@/components/ui/status-chip'
import { InlineEditableText } from '@/components/media/InlineEditableText'
import { useFormatters } from '@/i18n/useFormatters'
import { statusTone } from '@/lib/status-tone'
import { cn, formatBytes, formatDuration } from '@/lib/utils'
import { languageList, sessionLanguageKeys } from './reader-facts'
import type { SessionView } from './session-view'

/** Where the session came from, as the last item of the metadata line: the
 *  uploaded file and its size. */
function SourceFact({ session }: { session: SessionView }) {
  const { t } = useTranslation(['transcription'])
  if (!session.sizeBytes) return <>{t('transcription:reader.meta.uploadedFile')}</>
  return <>{t('transcription:reader.meta.uploadedFileSize', { size: formatBytes(session.sizeBytes) })}</>
}

/**
 * One quiet line of what the session is: date, length, speakers, languages and
 * where it came from. Every item is conditional — "0 speakers" is worse than
 * nothing. The rest of the file's facts live in the Details tab.
 */
function ReaderMetaLine({ session }: { session: SessionView }) {
  const { t, i18n } = useTranslation(['transcription', 'common'])
  const formatters = useFormatters()
  const { languages: requested, utterances } = session
  // One pass over the turns when the request was automatic, so not per render.
  const languageKeys = useMemo(
    () => sessionLanguageKeys({ languages: requested, utterances }),
    [requested, utterances],
  )

  const items: { key: string; node: ReactNode }[] = []
  const date = session.createdAt ? formatters.date(session.createdAt) : ''
  if (date) items.push({ key: 'date', node: date })
  if (session.durationSeconds > 0) {
    items.push({ key: 'length', node: <span className="tabular-nums">{formatDuration(session.durationSeconds)}</span> })
  }
  if (session.speakerCount > 0) {
    items.push({ key: 'speakers', node: t('common:session.speaker', { count: session.speakerCount }) })
  }
  const languages = languageList(languageKeys, t, i18n.language)
  if (languages) items.push({ key: 'languages', node: languages })
  if (session.createdAt) {
    items.push({ key: 'source', node: <SourceFact session={session} /> })
  }

  return (
    <div className="space-y-0.5 text-body text-ink-faint">
      <p data-testid="reader-meta" className="flex flex-wrap items-center gap-x-2 gap-y-1">
        {statusTone(session.status) !== 'neutral' && <StatusChip status={session.status} />}
        {/* The dot trails its item, so a line that wraps ends on a dot
            rather than starting with one. */}
        {items.map((item, index) => (
          <span key={item.key} className="inline-flex items-center gap-x-2">
            {item.node}
            {index < items.length - 1 && <span aria-hidden="true">·</span>}
          </span>
        ))}
      </p>
    </div>
  )
}

/** Retranscribe and Delete: the two rare, consequential actions. Both keep the
 *  confirmation dialog they always had — the menu only moves them out of the
 *  way of the ones a reader uses every visit. On a phone it also holds Export,
 *  so the top of a reading page carries one filled button (the top bar's New
 *  transcript) and no outline one competing under it. */
function ReaderMoreMenu({
  session,
  onDelete,
  onRetranscribe,
  onAddDescription,
  onExport,
}: {
  session: SessionView
  onDelete: () => void
  onRetranscribe: () => void
  /** Present only while the session has no description to click on. */
  onAddDescription?: () => void
  /** Present when there is something to export; shown in the menu on phones. */
  onExport?: () => void
}) {
  const { t } = useTranslation(['transcription'])
  const canRetranscribe = session.can.retranscribe && Boolean(session.retranscribeSource)
  const canDelete = session.can.delete && Boolean(session.actions.delete)
  // Closing the menu hands focus back to its trigger, which would blur (and so
  // close) the description editor the Add item just opened.
  const keepFocus = useRef(false)
  const phoneOnly = !canRetranscribe && !canDelete && !onAddDescription
  if (phoneOnly && !onExport) return null

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          // With Export its only item, the menu is a phone's alone.
          className={cn('h-11 w-11 shrink-0 lg:h-9 lg:w-9', phoneOnly && 'sm:hidden')}
          aria-label={t('transcription:reader.more')}
        >
          <MoreHorizontal className="h-5 w-5" aria-hidden="true" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="end"
        onCloseAutoFocus={(event) => {
          if (!keepFocus.current) return
          keepFocus.current = false
          event.preventDefault()
        }}
      >
        {onExport && (
          <DropdownMenuItem className="sm:hidden" onSelect={onExport}>
            <Download className="mr-2 h-4 w-4" aria-hidden="true" />
            {t('transcription:reader.sections.export')}
          </DropdownMenuItem>
        )}
        {onAddDescription && (
          <DropdownMenuItem
            onSelect={() => {
              keepFocus.current = true
              onAddDescription()
            }}
          >
            <Pencil className="mr-2 h-4 w-4" aria-hidden="true" />
            {t('transcription:detail.descriptionPlaceholder')}
          </DropdownMenuItem>
        )}
        {canRetranscribe && (
          <DropdownMenuItem onSelect={onRetranscribe}>
            <RefreshCw className="mr-2 h-4 w-4" aria-hidden="true" />
            {t('transcription:reader.retranscribe')}
          </DropdownMenuItem>
        )}
        {canDelete && (
          <DropdownMenuItem
            onSelect={onDelete}
            className="text-destructive focus:text-destructive"
          >
            <Trash2 className="mr-2 h-4 w-4" aria-hidden="true" />
            {t('transcription:detail.delete')}
          </DropdownMenuItem>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

export interface ReaderHeaderProps {
  session: SessionView
  onDelete: () => void
  onRetranscribe: () => void
  /** Opens the Details tab at the export panel. Absent when there is nothing
   *  to export, and then the button is not drawn. */
  onExport?: () => void
}

/** The editable description, shown once there is one to read or the reader
 *  asked to add one from the More menu (`autoEdit` then opens the editor). */
function ReaderDescription({ session, autoEdit }: { session: SessionView; autoEdit: boolean }) {
  const { t } = useTranslation(['transcription'])
  return (
    // A div, not a p: the multiline editor renders a wrapper div.
    <div className="max-w-[720px] text-reading text-foreground">
      {session.can.editDescription ? (
        <InlineEditableText
          value={session.description}
          placeholder={t('transcription:detail.descriptionPlaceholder')}
          ariaLabel={t('transcription:detail.descriptionLabel')}
          onSave={session.actions.saveDescription}
          multiline
          maxLength={1000}
          as="span"
          className="text-reading"
          inputClassName="text-reading"
          defaultEditing={autoEdit}
        />
      ) : (
        <span>{session.description}</span>
      )}
    </div>
  )
}

/** One line from `sm`, whatever its length: the editable title's button and
 *  text are allowed to shrink so the ellipsis lands inside the heading. A phone
 *  wraps instead, because one line there would cut most titles to a word. It
 *  wraps `pretty`, not balanced, so a dash never opens the second line, and the
 *  edit button turns inline so its pencil follows the last word rather than
 *  standing apart at the far edge. */
const TITLE_ONE_LINE =
  // `sm:p-1 sm:-m-1`: room inside the truncating clip for the edit button's
  // 2 px focus ring and its 2 px offset, without moving the title.
  'min-w-0 sm:-m-1 sm:p-1 max-sm:[text-wrap:pretty] max-sm:[&>button]:inline max-sm:[&>button>svg]:ml-2 max-sm:[&>button>svg]:inline ' +
  'sm:truncate sm:[&>button]:max-w-full sm:[&>button>span]:block sm:[&>button>span]:min-w-0 sm:[&>button>span]:truncate'

/**
 * The reader's identity block, kept short so the transcript starts high: a
 * small way back to the Library with the page's actions opposite it (Export,
 * and the More menu with the rare ones), the title in regular weight, and one
 * muted line of what the session is. The description shows once there is one;
 * adding it lives in the More menu with Retranscribe and Delete.
 */
export function ReaderHeader({ session, onDelete, onRetranscribe, onExport }: ReaderHeaderProps) {
  const { t } = useTranslation(['transcription'])
  const [addingDescription, setAddingDescription] = useState(false)
  const titleClass = 'text-page font-normal'
  const fullTitle = session.title || session.titlePlaceholder
  const hasDescription = session.description.trim() !== ''
  const showDescription = hasDescription || addingDescription
  const canAddDescription = session.can.editDescription && !showDescription

  return (
    <header className="flex flex-col gap-2">
      <div data-testid="reader-bar" className="flex items-center gap-2">
        <Link
          to="/library"
          aria-label={t('transcription:reader.backLabel')}
          className="inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-md text-body text-ink-faint hover:text-mark focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring lg:min-h-9"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          {t('transcription:reader.library')}
        </Link>
        <span className="ml-auto flex shrink-0 items-center gap-1">
          {onExport && (
            <Button variant="outline" size="sm" className="h-11 max-sm:hidden lg:h-9" onClick={onExport}>
              <Download aria-hidden="true" />
              {t('transcription:reader.sections.export')}
            </Button>
          )}
          <ReaderMoreMenu
            session={session}
            onDelete={onDelete}
            onRetranscribe={onRetranscribe}
            onAddDescription={canAddDescription ? () => setAddingDescription(true) : undefined}
            onExport={onExport}
          />
        </span>
      </div>

      <h1 className={cn(titleClass, TITLE_ONE_LINE)} title={fullTitle}>
        {session.can.editTitle ? (
          <InlineEditableText
            value={session.title}
            placeholder={session.titlePlaceholder}
            ariaLabel={t('transcription:detail.titleLabel')}
            onSave={session.actions.saveTitle}
            as="span"
            maxLength={255}
            className={titleClass}
            inputClassName={titleClass}
          />
        ) : (
          <span>{fullTitle}</span>
        )}
      </h1>

      <ReaderMetaLine session={session} />

      {showDescription && <ReaderDescription session={session} autoEdit={addingDescription} />}
    </header>
  )
}

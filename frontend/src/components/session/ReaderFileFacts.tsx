import { useMemo, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Panel, PanelTitle, PANEL_ROW_CLASS } from '@/components/ui/panel'
import { useFormatters } from '@/i18n/useFormatters'
import { cn, formatBytes, formatDuration } from '@/lib/utils'
import { languageList, sessionLanguageKeys } from './reader-facts'
import type { SessionView } from './session-view'

function FactRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className={cn(PANEL_ROW_CLASS, 'grid grid-cols-1 gap-1 sm:grid-cols-[132px_minmax(0,1fr)] sm:gap-4')}>
      <dt className="text-body text-ink-faint">{label}</dt>
      <dd className="min-w-0 break-words text-body text-foreground">{children}</dd>
    </div>
  )
}

/** The source row: the stored file's name and size. */
function SourceValue({ session }: { session: SessionView }) {
  const parts = [session.titlePlaceholder, session.sizeBytes ? formatBytes(session.sizeBytes) : null]
  return <>{parts.filter(Boolean).join(' · ')}</>
}

/**
 * The facts about the file behind the session that the header's one line
 * leaves out: where it came from, when, how long, how many words, which
 * languages, and how it is stored. Every row is conditional.
 */
export function ReaderFileFacts({ session }: { session: SessionView }) {
  const { t, i18n } = useTranslation(['transcription', 'common', 'media'])
  const formatters = useFormatters()
  const { languages: requested, utterances } = session
  const languageKeys = useMemo(
    () => sessionLanguageKeys({ languages: requested, utterances }),
    [requested, utterances],
  )
  const languages = languageList(languageKeys, t, i18n.language)
  const date = session.createdAt ? formatters.date(session.createdAt) : ''
  const hasSource = Boolean(session.titlePlaceholder)

  return (
    <Panel aria-labelledby="reader-file-title" data-testid="reader-file-facts">
      <PanelTitle id="reader-file-title">{t('transcription:reader.details.title')}</PanelTitle>
      <dl>
        {hasSource && (
          <FactRow label={t('transcription:reader.sourceLabel')}>
            <SourceValue session={session} />
          </FactRow>
        )}
        {date && <FactRow label={t('transcription:reader.details.added')}>{date}</FactRow>}
        {session.durationSeconds > 0 && (
          <FactRow label={t('transcription:reader.details.length')}>
            <span className="tabular-nums">{formatDuration(session.durationSeconds)}</span>
          </FactRow>
        )}
        {session.wordCount > 0 && (
          <FactRow label={t('transcription:reader.details.words')}>
            <span className="tabular-nums">{formatters.integer(session.wordCount)}</span>
          </FactRow>
        )}
        {languages && <FactRow label={t('transcription:reader.details.languages')}>{languages}</FactRow>}
        {session.encryptionAlgo && (
          <FactRow label={t('transcription:reader.details.storage')}>
            {t('media:detail.encrypted')} · {session.encryptionAlgo}
          </FactRow>
        )}
        {session.preprocessorUsed && (
          <FactRow label={t('transcription:reader.details.audio')}>
            {t('transcription:detail.enhanced')}
          </FactRow>
        )}
      </dl>
    </Panel>
  )
}

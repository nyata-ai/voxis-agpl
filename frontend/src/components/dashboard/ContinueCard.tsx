import { Link } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/button'
import { useSummariesByTranscription } from '@/hooks/useSummary'
import { SUMMARY_TYPE_ORDER, getSummaryTypeMeta } from '@/components/summary/SummaryTypeMeta'
import { formatDuration } from '@/lib/utils'
import type { SummaryItem, SummaryType } from '@/types/summary'
import type { LibraryItem } from './library'

/** Completed briefing types, in the reader's tab order. */
function readyBriefingTypes(summaries: SummaryItem[] | undefined): SummaryType[] {
  if (!summaries) return []
  const ready = new Set(summaries.filter((s) => s.status === 'completed').map((s) => s.summary_type))
  return SUMMARY_TYPE_ORDER.filter((type) => ready.has(type))
}

interface ContinueCardProps {
  item: LibraryItem
}

/**
 * Home's way back into the latest finished session: a "Latest session"
 * label, then a white panel with a hairline border holding the session's
 * title, one meta line (length, speakers and which briefings are ready;
 * nothing about briefings when none exist) and an outline Open button.
 */
export function ContinueCard({ item }: ContinueCardProps) {
  const { t } = useTranslation(['auth', 'common', 'summary'])
  // `signature` is the transcription's id on a completed transcription row. A
  // privilege session has no briefings and the server answers 404, so don't ask.
  const { data: summaries } = useSummariesByTranscription(item.privilege ? '' : item.signature)
  const briefings = readyBriefingTypes(summaries)
  const title = item.title.trim() || t('common:session.untitled')

  const meta = [
    item.durationSeconds && item.durationSeconds > 0 ? formatDuration(item.durationSeconds) : null,
    item.speakerCount && item.speakerCount > 0
      ? t('common:session.speaker', { count: item.speakerCount })
      : null,
    briefings.length > 0
      ? `${t('auth:dashboard.continue.briefingsReady')} ${briefings
          .map((type) => t(`summary:${getSummaryTypeMeta(type).shortLabelKey}`))
          .join(', ')}`
      : null,
  ].filter(Boolean)

  // The heading sits above the panel in the Section label role, like Home's
  // other sections, so the session title is the first thing inside the card.
  return (
    <section aria-labelledby="continue-heading">
      <h2 id="continue-heading" className="mb-2 text-body font-semibold text-muted-foreground">
        {t('auth:dashboard.continue.kicker')}
      </h2>
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-4 rounded-xl border border-border bg-card p-5 sm:p-6">
        <div className="min-w-0 flex-1">
          <p className="text-section break-words text-foreground">{title}</p>
          {meta.length > 0 && (
            <p className="mt-1 text-body tabular-nums text-muted-foreground">{meta.join(' · ')}</p>
          )}
        </div>
        <Button asChild variant="outline" className="shrink-0 max-sm:h-11">
          <Link to={item.to} aria-label={t('auth:dashboard.continue.openLabel', { title })}>
            {t('auth:dashboard.continue.open')}
          </Link>
        </Button>
      </div>
    </section>
  )
}

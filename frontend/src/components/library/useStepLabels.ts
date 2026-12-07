import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { useActivity } from '@/hooks/useActivity'
import { activityLabel } from '@/components/activity/activity-labels'

/**
 * The step each running transcription is on ("Transcribing", "Briefing 1 of
 * 3"), keyed by transcription id, from the same activity feed Home and the
 * tray read. The Library's status chips use it so one job never goes by two
 * names; a row the feed does not know keeps its stored status.
 */
export function useStepLabels(): ReadonlyMap<string, string> {
  const { t } = useTranslation('common')
  const { data } = useActivity()
  const items = data?.items

  return useMemo(() => {
    const running = (items ?? []).filter(
      (item) => item.kind === 'transcription' && item.status === 'in_progress'
    )
    return new Map(running.map((item) => [item.ref_id, activityLabel(item, t)] as const))
  }, [items, t])
}

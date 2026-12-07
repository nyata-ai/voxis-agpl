import type { SessionView } from './session-view'

/** The reader's tabs. Briefings is a tab only below `xl`; from `xl` the
 *  briefings are a rail beside the transcript instead. */
export type ReaderTab = 'transcript' | 'briefings' | 'speakers' | 'details'

/** Speakers are editable only when there are speakers and a transcription to
 *  attach the names to. */
export function showsSpeakers(session: SessionView): boolean {
  return session.can.speakers && session.speakerCount > 0 && Boolean(session.transcriptionId)
}

/** The tab a request may open, given what this session and this screen have:
 *  no Briefings tab from `xl` (the rail is beside the transcript) or without
 *  briefings, no Speakers tab without speakers. */
export function availableTab(
  tab: ReaderTab,
  session: SessionView,
  { isWide, hasBriefings }: { isWide: boolean; hasBriefings: boolean },
): ReaderTab {
  if (tab === 'briefings' && (isWide || !hasBriefings)) return 'transcript'
  if (tab === 'speakers' && !showsSpeakers(session)) return 'transcript'
  return tab
}

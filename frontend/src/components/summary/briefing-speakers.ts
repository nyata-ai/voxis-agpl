import { getStructuredSummaryContent } from '@/lib/summary-content'
import type { SummaryCitation, SummaryDetail } from '@/types/summary'
import type { SpeakerSuggestion, Utterance } from '@/types/transcription'

/**
 * What a briefing needs to know about the transcript's speakers so it never
 * names a person the transcript does not: the turns (to find who spoke at a
 * citation's time), the confirmed names, and the unconfirmed suggestions.
 */
export interface BriefingSpeakers {
  utterances: Utterance[]
  speakerMap?: Record<string, string>
  suggestedSpeakerMap?: Record<string, SpeakerSuggestion>
}

/** The source behind one citation chip, in the transcript's own words. */
export interface CitationSource {
  /** The transcript's label: the confirmed name, else "Speaker N". */
  speaker?: string
  /** An unconfirmed suggestion the briefing used for that speaker. */
  suggested?: string
  time?: number
}

/** A citation's start and the turn it points into come from the same source
 *  segment, so they agree to the millisecond; the slack only absorbs rounding. */
const START_SLACK_SECONDS = 0.5

function sameName(a: string, b: string): boolean {
  return a.trim().toLocaleLowerCase() === b.trim().toLocaleLowerCase()
}

export function confirmedSpeakerName(
  speakerMap: Record<string, string> | undefined,
  speaker: number,
): string {
  return speakerMap?.[String(speaker)]?.trim() ?? ''
}

/** The speaker of the turn a time falls in. A time in the gap before a turn
 *  that starts within the slack is that turn's (a rounded start); any other
 *  gap belongs to the turn before it. Turns are in time order, so the walk is
 *  bounded by the transcript's length. */
export function speakerAt(utterances: Utterance[], seconds: number): number | undefined {
  let before: number | undefined
  for (const utterance of utterances) {
    if (utterance.start <= seconds && seconds < utterance.end) return utterance.speaker
    if (utterance.start > seconds) {
      return utterance.start - seconds <= START_SLACK_SECONDS ? utterance.speaker : before
    }
    before = utterance.speaker
  }
  return before
}

function validStart(citation: SummaryCitation): number | undefined {
  const start = citation.start_seconds
  return typeof start === 'number' && Number.isFinite(start) && start >= 0 ? start : undefined
}

/** Whether a citation carries anything a reader can use: a speaker or a time. */
export function hasSourceDetail(citation: SummaryCitation): boolean {
  return Boolean(citation.speaker?.trim()) || validStart(citation) !== undefined
}

/**
 * What a chip shows. With the transcript at hand the speaker is the
 * transcript's own label for the turn the citation points at; the name the
 * briefing carried is kept only when it is an unconfirmed suggestion for that
 * speaker, so the reader sees it is a guess. Without the transcript, the
 * citation's own name is all there is.
 */
export function citationSource(
  citation: SummaryCitation,
  speakers: BriefingSpeakers | undefined,
  defaultLabel: (speaker: number) => string,
): CitationSource {
  const time = validStart(citation)
  const named = citation.speaker?.trim() || undefined
  const speaker =
    speakers && time !== undefined ? speakerAt(speakers.utterances, time) : undefined
  if (speaker === undefined) return { speaker: named, time }

  const confirmed = confirmedSpeakerName(speakers?.speakerMap, speaker)
  const label = confirmed || defaultLabel(speaker)
  const suggestion = speakers?.suggestedSpeakerMap?.[String(speaker)]
  const usesSuggestion =
    !confirmed && suggestion !== undefined && named !== undefined && sameName(named, suggestion.name)
  return { speaker: label, suggested: usesSuggestion ? suggestion.name : undefined, time }
}

/** Every string in a briefing that can carry a person's name. */
function briefingTexts(summary: SummaryDetail): string[] {
  const texts = [summary.content ?? '']
  for (const citation of summary.citations ?? []) texts.push(citation.speaker ?? '')
  const structured = getStructuredSummaryContent(summary)
  if (!structured) return texts
  if ('paragraphs' in structured) {
    for (const paragraph of structured.paragraphs) texts.push(paragraph.text, paragraph.speaker ?? '')
    return texts
  }
  for (const item of structured.items) {
    if ('question' in item) {
      texts.push(item.question, item.answer, item.question_speaker ?? '', item.answer_speaker ?? '')
    } else {
      texts.push(item.text, item.speaker ?? '')
      if ('owner' in item) texts.push(item.owner ?? '')
    }
  }
  return texts
}

/** The unconfirmed suggested names this briefing uses anywhere: in its prose,
 *  its owners and speakers, or its citations. A name counts once. */
export function suggestedNamesIn(
  summary: SummaryDetail,
  speakers: BriefingSpeakers | undefined,
): string[] {
  const suggestions = speakers?.suggestedSpeakerMap
  if (!suggestions) return []
  const haystack = briefingTexts(summary).join('\n').toLocaleLowerCase()
  const names = new Set<string>()
  for (const [key, suggestion] of Object.entries(suggestions)) {
    const name = suggestion?.name?.trim()
    if (!name || confirmedSpeakerName(speakers.speakerMap, Number(key))) continue
    if (haystack.includes(name.toLocaleLowerCase())) names.add(name)
  }
  return [...names]
}

/**
 * True when the speaker names changed after this briefing was made. The server
 * returns citations only while the transcript still rebuilds to the exact
 * source the briefing was generated from, and speaker names are the only part
 * of a finished transcript a user can change: a structured briefing that
 * cites sources yet comes back without them was written under other names.
 */
export function speakerNamesChangedSince(summary: SummaryDetail): boolean {
  if (summary.status !== 'completed') return false
  if (!summary.generation_metadata?.source_version) return false
  if ((summary.citations ?? []).length > 0) return false
  const structured = getStructuredSummaryContent(summary)
  if (!structured) return false
  const entries = 'paragraphs' in structured ? structured.paragraphs : structured.items
  return entries.some((entry) => entry.citation_ids.length > 0)
}

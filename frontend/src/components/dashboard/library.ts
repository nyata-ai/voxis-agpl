import type { MediaItem } from '@/types/media'
import type { TranscriptionItem } from '@/types/transcription'
import { createFormatters, type AppFormatters } from '@/i18n/formatters'

export const ACTIVE_STATUSES = new Set(['processing', 'submitted', 'pending', 'scan_pending'])
export const FAILED_STATUSES = new Set(['failed', 'scan_infected', 'scan_error'])

function getTranscriptionTimestamp(item: TranscriptionItem): number {
  return Date.parse(item.completed_at || item.created_at || '') || 0
}

function getMediaTimestamp(item: MediaItem): number {
  return Date.parse(item.created_at || '') || 0
}

export function formatDateLong(
  date: Date,
  formatters: AppFormatters = createFormatters()
): string {
  return formatters.longDate(date)
}

export interface LibraryItem {
  key: string
  title: string
  to: string
  timestamp: number
  status: string
  kind: 'media' | 'transcription'
  variant: 'audio'
  /** Always false here; privileged recording is not part of this edition. */
  privilege: boolean
  languages: string[]
  /** Completed summaries, annotated later by the Library's lens-count join. */
  lensCount?: number
  durationSeconds?: number
  retranscribable: boolean
  speakerCount?: number
  wordCount?: number
  dateValue?: string
  /** The transcription's ID when the row has one, else the media ID. */
  signature: string
  mediaId?: string
}

/** A stuck or failed scan matters more than the row's other status. */
const PRIORITY_SCAN_STATUSES = new Set(['scan_pending', 'scan_infected', 'scan_error'])

function mediaRowStatus(m: MediaItem, t?: TranscriptionItem): string {
  if (m.scan_status && PRIORITY_SCAN_STATUSES.has(m.scan_status)) return m.scan_status
  return t?.status || m.status
}

export function buildLibrary(media: MediaItem[], transcriptions: TranscriptionItem[]): LibraryItem[] {
  const consumedMediaIds = new Set<string>()
  const latestPerMedia = new Map<string, TranscriptionItem>()

  for (const t of transcriptions) {
    if (!t.media_id) continue
    const existing = latestPerMedia.get(t.media_id)
    if (!existing || getTranscriptionTimestamp(t) > getTranscriptionTimestamp(existing)) {
      latestPerMedia.set(t.media_id, t)
    }
  }

  const items: LibraryItem[] = []

  for (const m of media) {
    const t = latestPerMedia.get(m.id)
    consumedMediaIds.add(m.id)
    items.push({
      key: `media-${m.id}`,
      title: m.title || m.filename,
      to: t ? `/transcriptions/${t.id}` : `/media/${m.id}`,
      timestamp: Math.max(getMediaTimestamp(m), t ? getTranscriptionTimestamp(t) : 0),
      status: mediaRowStatus(m, t),
      kind: t ? 'transcription' : 'media',
      variant: 'audio',
      privilege: false,
      retranscribable: Boolean(t) && m.status === 'ready',
      languages: t?.languages ?? [],
      durationSeconds: t?.duration_seconds ?? m.duration,
      speakerCount: t?.speaker_count,
      wordCount: t?.word_count,
      dateValue: t?.completed_at || t?.created_at || m.created_at,
      signature: t?.id || m.id,
      mediaId: m.id,
    })
  }

  for (const t of transcriptions) {
    if (t.media_id && consumedMediaIds.has(t.media_id)) continue
    items.push({
      key: `trans-${t.id}`,
      title: t.media_title || t.media_filename || '',
      to: `/transcriptions/${t.id}`,
      timestamp: getTranscriptionTimestamp(t),
      status: t.status,
      kind: 'transcription',
      variant: 'audio',
      privilege: false,
      retranscribable: t.media_status === 'ready',
      languages: t.languages ?? [],
      durationSeconds: t.duration_seconds,
      speakerCount: t.speaker_count,
      wordCount: t.word_count,
      dateValue: t.completed_at || t.created_at,
      signature: t.id,
      mediaId: t.media_id || undefined,
    })
  }

  return items.sort((a, b) => b.timestamp - a.timestamp)
}

/**
 * The session the Desk leads with: the newest completed transcription. The list
 * is the whole organization's, so it can be a colleague's: the card says
 * "Latest session" and never "where you left off".
 */
export function pickContinueItem(items: LibraryItem[]): LibraryItem | undefined {
  return items.find((item) => item.kind === 'transcription' && item.status === 'completed')
}

export type DateGroupId = 'today' | 'thisWeek' | 'earlier'

/** Start of the ISO week (Monday 00:00, local time) containing `now`. */
function startOfWeek(now: Date): number {
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  const daysSinceMonday = (start.getDay() + 6) % 7
  start.setDate(start.getDate() - daysSinceMonday)
  return start.getTime()
}

/**
 * Splits an already newest-first page of rows into Today / This week /
 * Earlier (local time, weeks start on Monday), keeping order and dropping
 * empty groups. A row with no usable timestamp (0) falls into Earlier.
 */
export function groupByDate(
  items: LibraryItem[],
  now: Date
): { id: DateGroupId; items: LibraryItem[] }[] {
  const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()
  const weekStart = startOfWeek(now)
  const groups: Record<DateGroupId, LibraryItem[]> = { today: [], thisWeek: [], earlier: [] }
  for (const item of items) {
    if (item.timestamp >= todayStart) groups.today.push(item)
    else if (item.timestamp >= weekStart) groups.thisWeek.push(item)
    else groups.earlier.push(item)
  }
  const order: DateGroupId[] = ['today', 'thisWeek', 'earlier']
  return order.filter((id) => groups[id].length > 0).map((id) => ({ id, items: groups[id] }))
}

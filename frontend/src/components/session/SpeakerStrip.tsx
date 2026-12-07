import { useEffect, useMemo, useState, type MouseEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { speakerTone } from '@/lib/speaker-tone'
import { cn, formatDuration } from '@/lib/utils'
import type { Utterance } from '@/types/transcription'
import {
  layoutStrip,
  seekTimeInStrip,
  turnAt,
  type StripLane,
  type StripLayout,
} from './speaker-strip'

/** The width the strip lays out for until it has measured itself (and in
 *  jsdom, which never does): about the player's narrowest scrubber. Positions are drawn
 *  as percentages, so this only sets how finely turns merge. */
const FALLBACK_WIDTH = 320

/** Speakers named in the screen-reader summary; anyone past this is left out
 *  rather than reading a list nobody could follow. */
const MAX_SUMMARY_SPEAKERS = 10

export interface SpeakerStripProps {
  utterances: Utterance[]
  speakerMap?: Record<string, string>
  /** The audio's duration; 0 while unknown, when the last turn's end stands in. */
  duration: number
  currentTime: number
  onSeek: (time: number) => void
}

/** The end of the last turn, bounded by one pass. */
function transcriptEnd(utterances: Utterance[]): number {
  let end = 0
  for (const utterance of utterances) end = Math.max(end, utterance.end)
  return end
}

/** "Ana Vidal 38 %, Tomas Bergh 22 %", busiest first: what the strip shows,
 *  for a screen reader, which cannot see lane widths. */
function speakingTimeSummary(
  layout: StripLayout,
  nameOf: (speaker: number) => string,
  locale: string,
): string {
  if (layout.totalTalk <= 0) return ''
  const percent = new Intl.NumberFormat(locale, { style: 'percent', maximumFractionDigits: 0 })
  const shares = [...layout.talkTime.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, MAX_SUMMARY_SPEAKERS)
    .map(([speaker, seconds]) => `${nameOf(speaker)} ${percent.format(seconds / layout.totalTalk)}`)
  return shares.join(", ")
}

/** Measures the strip's own width, so turns merge at real pixel resolution. */
function useStripWidth() {
  // A callback ref held in state: the strip renders nothing until it has data,
  // so the node can arrive after the first effect pass.
  const [node, ref] = useState<HTMLSpanElement | null>(null)
  const [width, setWidth] = useState(0)
  useEffect(() => {
    if (!node || typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver((entries) => {
      const measured = entries[0]?.contentRect.width
      if (measured && measured > 0) setWidth(Math.round(measured))
    })
    observer.observe(node)
    return () => observer.disconnect()
  }, [node])
  return { node, ref, width: width > 0 ? width : FALLBACK_WIDTH }
}

/** One lane: its segments in the speakers' mark colours and the playing turn
 *  in ink. Each segment names its speaker and time in a native tooltip; the
 *  click itself is the strip's, so a pixel-wide turn is no smaller a target
 *  than the strip. */
function Lane({
  lane,
  width,
  span,
  playingTurn,
  nameOf,
}: {
  lane: StripLane
  width: number
  span: number
  playingTurn: Utterance | undefined
  nameOf: (speaker: number) => string
}) {
  return (
    <span className="relative block h-1 rounded-full bg-secondary">
      {lane.segments.map((segment) => (
        <span
          key={segment.start}
          title={`${nameOf(segment.speaker)} · ${formatDuration(segment.start)}`}
          className={cn('absolute inset-y-0 rounded-[1px]', speakerTone(segment.speaker).fill)}
          style={{ left: `${(segment.x / width) * 100}%`, width: `${(segment.w / width) * 100}%` }}
        />
      ))}
      {/* Ink for the turn itself, not the merged segment around it, and
          never under 2 px, so a 10-second turn in a long hearing shows.
          Not green: green is one of the speaker marks. */}
      {playingTurn && lane.speakers.includes(playingTurn.speaker) && (
        <span
          data-playing="true"
          className="pointer-events-none absolute -inset-y-px min-w-0.5 rounded-[1px] bg-foreground"
          style={{
            left: `${(playingTurn.start / span) * 100}%`,
            width: `${((playingTurn.end - playingTurn.start) / span) * 100}%`,
          }}
        />
      )}
    </span>
  )
}

/**
 * Who spoke when, inside the docked player: one 4 px lane per speaker (five at
 * most), each turn a segment in the speaker's mark colour, the playing turn in
 * ink and a playhead through every lane.
 *
 * With a mouse, the whole strip is one target at least 24 px tall: a click
 * seeks to the turn under the pointer in the lane it is level with, so on a
 * long hearing, where one segment stands for many turns, it lands where it was
 * aimed. On a touch screen the strip is a picture only: 4 px lanes cannot take
 * a finger, and the scrubber under them is the touch control.
 *
 * Decorative for assistive technology: the transcript list is the accessible
 * version of the same facts, and the slider stays the keyboard control. A
 * screen reader gets the speaking-time shares instead. Nothing moves except
 * the playhead following playback.
 */
export function SpeakerStrip({
  utterances,
  speakerMap,
  duration,
  currentTime,
  onSeek,
}: SpeakerStripProps) {
  const { t, i18n } = useTranslation(['media', 'transcription'])
  const { node, ref, width } = useStripWidth()
  const span = duration > 0 ? duration : transcriptEnd(utterances)
  const layout = useMemo(() => layoutStrip(utterances, span, width), [utterances, span, width])

  if (layout.lanes.length === 0) return null

  const nameOf = (speaker: number) =>
    speakerMap?.[String(speaker)]?.trim() ||
    t('transcription:speakers.speakerLabel', { index: speaker + 1 })
  const playhead = Math.min(100, Math.max(0, (currentTime / span) * 100))
  const playingTurn = turnAt(utterances, currentTime)
  const summary = speakingTimeSummary(layout, nameOf, i18n.language)

  const seekAt = (event: MouseEvent<HTMLButtonElement>) => {
    const box = node?.getBoundingClientRect()
    if (!box || box.width <= 0 || box.height <= 0) return
    const lanes = layout.lanes.length
    const row = Math.floor(((event.clientY - box.top) / box.height) * lanes)
    const lane = layout.lanes[Math.min(lanes - 1, Math.max(0, row))]!
    const x = ((event.clientX - box.left) / box.width) * width
    onSeek(seekTimeInStrip(utterances, lane, x, width, span))
  }

  return (
    <div>
      {/* Out of the tab order and hidden from assistive technology, like the
          lanes inside it; a mouse press keeps focus where it was, so the
          player's shortcuts carry on working. */}
      <button
        type="button"
        tabIndex={-1}
        aria-hidden="true"
        data-testid="speaker-strip"
        onMouseDown={(event) => event.preventDefault()}
        onClick={seekAt}
        className="flex w-full cursor-pointer flex-col justify-center pointer-fine:min-h-6 pointer-coarse:pointer-events-none pointer-coarse:cursor-auto"
      >
        <span ref={ref} data-strip-lanes="" className="relative block w-full space-y-0.5">
          {layout.lanes.map((lane) => (
            <Lane
              key={lane.speakers.join('-')}
              lane={lane}
              width={width}
              span={span}
              playingTurn={playingTurn}
              nameOf={nameOf}
            />
          ))}
          <span
            className="pointer-events-none absolute -inset-y-0.5 w-px bg-foreground"
            style={{ left: `${playhead}%` }}
          />
        </span>
      </button>
      {summary && <p className="sr-only">{t('media:player.speakingTime', { shares: summary })}</p>}
    </div>
  )
}

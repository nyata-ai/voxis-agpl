import {
  memo,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FocusEvent,
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
} from 'react'
import { useTranslation } from 'react-i18next'
import { ArrowDown } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { formatDuration } from '@/lib/utils'
import { cn } from '@/lib/utils'
import { useTranscriptAutoScroll, type ScrollMode } from '@/hooks/useTranscriptAutoScroll'
import type { TFunction } from 'i18next'
import type { Utterance } from '@/types/transcription'
import { SpeakerDot } from './SpeakerDot'
import { buildTurnMeta, findTurnAt, htmlLang, type TurnMeta } from './turn-meta'
import { useReaderScrollMode } from './useReaderScrollMode'
import { useTrayClearance } from './useTrayClearance'

/**
 * Upper bound on the `<mark>` runs rendered for one utterance. A one-character
 * query against a long segment would otherwise build a node per character.
 * Past this point the tail renders unmarked — the row is still flagged as a
 * match, which is what the reader navigates by.
 */
const MAX_MARKS_PER_ROW = 50

/** Turns PageUp and PageDown move the keyboard focus by. */
const PAGE_TURNS = 10

/** Air kept between a focused turn and the edge of what covers it. */
const FOCUS_MARGIN_PX = 8

/** The Follow pill's room at the box's foot from `lg`: 36 px and 12 px of
 *  air either side (`lg:pb-14`). */
const PILL_ROOM_PX = 56

interface TranscriptViewerProps {
  utterances: Utterance[]
  currentTime?: number
  speakerMap?: Record<string, string>
  /** Seeks playback to a turn's start. Passed straight to the rows: a click is
   *  a seek and nothing more. It deliberately does NOT re-engage `following` —
   *  that is a switch the reader set, and re-engaging would additionally scroll
   *  to the turn that was playing before the seek, not the one just clicked. */
  onSeek?: (time: number) => void
  /** Find-in-transcript needle. Matching rows are marked, non-matching rows are
   *  dimmed — never removed. Rows are addressed by array index (auto-scroll
   *  refs, React keys), so filtering them out would misaddress every segment
   *  after the first hidden one. */
  searchQuery?: string
  /** Ordinal into the reported match list (not an utterance index): 0 is the
   *  first match. Changing it scrolls that match into view. -1 means the reader
   *  has not stepped yet: the first match is flagged, and nothing scrolls. */
  activeMatch?: number
  /** Reports the matching utterance indices, in document order, whenever the
   *  query or the utterances change. Pass a stable (memoized) callback. */
  onMatchesChange?: (matches: number[]) => void
  /** Controlled: true while the list follows playback. The reader's toolbar
   *  switch and this component's Follow pill are two faces of one state, so it
   *  lives above both rather than inside either. */
  following: boolean
  /** Called with `false` when the reader scrolls away from playback (or steps
   *  to a search match) and with `true` when the Follow pill is pressed. */
  onFollowingChange: (following: boolean) => void
  /** A citation landing: the turn at `time` is brought on screen and ringed
   *  while this is set. `nonce` restarts the ring when the same citation is
   *  clicked twice; the owner clears the value after the ring's 1.2 s. */
  landing?: CitationLanding | null
  /** Whether the audio is playing; see the auto-scroll hook's window mode. */
  isPlaying?: boolean
  /** True while the transcript is mounted but out of sight (another reader
   *  tab is open). Following holds still: scrolling the page to a turn nobody
   *  can see would move whatever tab the reader is actually on. */
  paused?: boolean
}

export interface CitationLanding {
  time: number
  nonce: number
}

/** Splits `text` into plain runs and `<mark>` runs on a case-insensitive
 *  needle. Returns the raw string when nothing matches, so unmatched rows
 *  render exactly as they did before find existed. */
function markMatches(text: string, needle: string): ReactNode {
  if (!needle) return text
  const haystack = text.toLowerCase()
  // Indices into the lowercased copy only address the original when lowercasing
  // preserved every character's position. It does not always: `İ` (U+0130)
  // lowercases to two code units, which would shift every slice after it and
  // render mangled words. Unicode lowercase mappings never contract, so equal
  // lengths mean equal positions — and when they differ, the row is still
  // reported as a match and navigable, it just renders unmarked.
  if (haystack.length !== text.length) return text
  const parts: ReactNode[] = []
  let cursor = 0

  for (let run = 0; run < MAX_MARKS_PER_ROW; run++) {
    const at = haystack.indexOf(needle, cursor)
    if (at === -1) break
    if (at > cursor) parts.push(text.slice(cursor, at))
    parts.push(
      <mark
        key={at}
        className="rounded-[3px] bg-warning/20 px-0.5 text-foreground dark:bg-warning/30"
      >
        {text.slice(at, at + needle.length)}
      </mark>
    )
    cursor = at + needle.length
  }

  if (parts.length === 0) return text
  if (cursor < text.length) parts.push(text.slice(cursor))
  return parts
}

interface UtteranceRowProps {
  index: number
  utterance: Utterance
  isActive: boolean
  speakerLabel: string
  /** First turn of a run by this speaker: dot and name show. */
  showSpeaker: boolean
  /** "ID → EN", when this turn's language tag differs from the turn before. */
  languageSwitchText?: string
  languageSwitchLabel?: string
  /** Set while a citation is landing on this turn; keys the ring. */
  landingNonce?: number
  /** The one turn Tab lands on: the list is a single stop, and the arrows
   *  move between turns from there. */
  tabbable: boolean
  onSeek?: (time: number) => void
  registerRef: (id: number, el: HTMLElement | null) => void
  t: TFunction<'transcription'>
  /** Normalized (lowercased, trimmed) needle; empty when find is idle. */
  needle: string
  isMatch: boolean
  isActiveMatch: boolean
}

const UtteranceRow = memo(function UtteranceRow({
  index,
  utterance,
  isActive,
  speakerLabel,
  showSpeaker,
  languageSwitchText,
  languageSwitchLabel,
  landingNonce,
  tabbable,
  onSeek,
  registerRef,
  t,
  needle,
  isMatch,
  isActiveMatch,
}: UtteranceRowProps) {
  const setRef = useCallback(
    (el: HTMLButtonElement | null) => registerRef(index, el),
    [index, registerRef]
  )

  const isSearching = needle !== ''
  // A const alias so the narrowing survives into the JSX branch below — the
  // score is only ever read where it is known to exist.
  const confidence = utterance.confidence
  const isLowConfidence = confidence !== undefined && confidence < 0.8

  // `role="listitem"` rides a wrapper, never the button: on the button it would
  // replace the button role, and a screen reader would lose the one thing that
  // says the turn can be pressed to seek. The wrapper draws the rule between
  // turns and carries the find-state hooks.
  return (
    <div
      role="listitem"
      data-match={isSearching ? String(isMatch) : undefined}
      data-active-match={isActiveMatch ? 'true' : undefined}
      className="border-t border-border py-1 first:border-t-0"
    >
      <button
        ref={setRef}
        type="button"
        tabIndex={tabbable ? 0 : -1}
        data-turn={index}
        onClick={() => onSeek?.(utterance.start)}
        data-playing={isActive ? 'true' : undefined}
        className={cn(
          // Ruled rows: a fixed 132 px meta column beside the words on a tablet
          // and up, stacked on a phone where 132 px would halve the line. The
          // playing turn is a soft green wash with rounded corners, inset from
          // the rules by the wrapper's padding, so nothing shifts when it
          // lights up.
          'relative grid w-full grid-cols-1 gap-1 rounded-lg px-3 py-3 text-left',
          'sm:grid-cols-[132px_minmax(0,1fr)] sm:gap-4',
          'transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
          isActive ? 'bg-playing' : 'hover:bg-muted/60',
          // Dim, never remove: the row stays addressable by its index.
          isSearching && !isMatch && 'opacity-40',
          isActiveMatch && 'ring-2 ring-mark/70'
        )}
      >
        {landingNonce !== undefined && (
          <span key={landingNonce} aria-hidden="true" className="citation-landing" />
        )}
        <span className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 sm:flex-col sm:items-start sm:gap-y-1">
          {showSpeaker ? (
            <span className="flex min-w-0 items-center gap-2">
              <SpeakerDot speakerIndex={utterance.speaker} />
              <span className="min-w-0 break-words text-body font-semibold text-foreground">
                {speakerLabel}
              </span>
            </span>
          ) : (
            // A follow-on turn hides the name from sight, not from a screen
            // reader: each turn is its own button and must say who speaks.
            <span className="sr-only">{speakerLabel}</span>
          )}
          <span className="text-caption tabular-nums text-ink-faint">
            {formatDuration(utterance.start)}
          </span>
          {languageSwitchText && (
            <span className="text-caption text-ink-faint" title={languageSwitchLabel}>
              {/* Dotted, like an abbreviation: the codes have a spelled-out
                  meaning on hover (the title) and for a screen reader. */}
              <span aria-hidden="true" className="underline decoration-dotted underline-offset-2">
                {languageSwitchText}
              </span>
              <span className="sr-only">{languageSwitchLabel}</span>
            </span>
          )}
          {isLowConfidence && (
            <span
              className="text-caption text-warning"
              title={t('viewer.confidenceTitle', { percent: Math.round(confidence * 100) })}
            >
              {t('viewer.lowConfidence')}
            </span>
          )}
        </span>
        <p
          lang={htmlLang(utterance.language)}
          className="min-w-0 max-w-[68ch] text-reading text-foreground"
        >
          {isMatch ? markMatches(utterance.text, needle) : utterance.text}
        </p>
      </button>
    </div>
  )
})

/** Where a navigation key moves the focus from turn `current` of `count`, or
 *  null when the key is not one the list handles. */
function turnForKey(key: string, current: number, count: number): number | null {
  const last = count - 1
  const clamp = (index: number) => Math.min(last, Math.max(0, index))
  switch (key) {
    case 'ArrowDown':
      return clamp(current + 1)
    case 'ArrowUp':
      return clamp(current - 1)
    case 'PageDown':
      return clamp(current + PAGE_TURNS)
    case 'PageUp':
      return clamp(current - PAGE_TURNS)
    case 'Home':
      return 0
    case 'End':
      return last
    default:
      return null
  }
}

/** The band of the screen a turn shows in: the box's own from `lg`; below it
 *  the window, less the find row stuck under the top bar and the docked
 *  player along the foot. Either way the Follow pill, when it shows, floats
 *  over the band's foot. */
function visibleBand(
  mode: ScrollMode,
  box: HTMLElement,
  pill: HTMLElement | null,
): { top: number; bottom: number } {
  const pillTop = pill?.getBoundingClientRect().top ?? Infinity
  if (mode === 'container') {
    const rect = box.getBoundingClientRect()
    return { top: rect.top, bottom: Math.min(rect.bottom, pillTop) }
  }
  const find = document.querySelector('[data-reader-find]')?.getBoundingClientRect()
  const dock = document.querySelector('[data-reader-dock]')?.getBoundingClientRect()
  return {
    top: Math.max(0, find?.bottom ?? 0),
    bottom: Math.min(window.innerHeight, dock?.top ?? window.innerHeight, pillTop),
  }
}

/**
 * Scrolls the least distance that shows a turn the keyboard just reached,
 * clear of the sticky bars: the browser's own focus scroll knows nothing of
 * them, and `scrollIntoView` would also scroll the app shell. A turn taller
 * than the band shows from its top.
 */
function revealTurn(
  turn: HTMLElement,
  mode: ScrollMode,
  box: HTMLElement,
  pill: HTMLElement | null,
): void {
  const rect = turn.getBoundingClientRect()
  const band = visibleBand(mode, box, pill)
  const top = band.top + FOCUS_MARGIN_PX
  const bottom = band.bottom - FOCUS_MARGIN_PX
  let delta = 0
  if (rect.top < top || rect.height > bottom - top) delta = rect.top - top
  else if (rect.bottom > bottom) delta = rect.bottom - bottom
  if (delta === 0) return
  if (mode === 'window') window.scrollBy({ top: delta })
  else box.scrollBy({ top: delta })
}

/** The turn index a focus or key event came from, or null. */
function turnIndexOf(target: EventTarget): number | null {
  if (!(target instanceof HTMLElement)) return null
  const index = Number(target.dataset.turn)
  return Number.isInteger(index) ? index : null
}

/**
 * The transcript as one Tab stop. Tab lands on the turn last focused, or the
 * playing one when focus comes from elsewhere; the arrows, PageUp/PageDown and
 * Home/End move between turns; Enter and Space are each turn's own button
 * press, a seek. Real focus on real buttons, not `aria-activedescendant`: a
 * screen reader reads the focused turn's name (speaker, time, words) the same
 * way in every browser, and the list stays a plain list that browse mode reads
 * line by line, where a listbox would push it into focus mode.
 */
function useRovingTurns(
  count: number,
  playingIndex: number,
  mode: ScrollMode,
  boxRef: RefObject<HTMLDivElement | null>,
  pillRef: RefObject<HTMLElement | null>,
) {
  // The focused turn while focus is inside the list; null once it leaves.
  const [focused, setFocused] = useState<number | null>(null)
  const tabbable = focused ?? Math.max(0, Math.min(playingIndex, count - 1))

  const onFocus = useCallback((event: FocusEvent<HTMLDivElement>) => {
    const index = turnIndexOf(event.target)
    if (index !== null) setFocused(index)
  }, [])

  const onBlur = useCallback((event: FocusEvent<HTMLDivElement>) => {
    const next = event.relatedTarget
    if (!(next instanceof Node) || !event.currentTarget.contains(next)) setFocused(null)
  }, [])

  const onKeyDown = useCallback(
    (event: KeyboardEvent<HTMLDivElement>) => {
      if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
      const current = turnIndexOf(event.target)
      if (current === null) return
      const next = turnForKey(event.key, current, count)
      if (next === null) return
      event.preventDefault()
      const box = boxRef.current
      const turn = box?.querySelector<HTMLElement>(`[data-turn="${next}"]`)
      if (!box || !turn) return
      turn.focus({ preventScroll: true })
      revealTurn(turn, mode, box, pillRef.current)
    },
    [count, mode, boxRef, pillRef],
  )

  return { tabbable, onFocus, onBlur, onKeyDown }
}

export function TranscriptViewer({
  utterances,
  currentTime,
  speakerMap,
  onSeek,
  searchQuery,
  activeMatch,
  onMatchesChange,
  following,
  onFollowingChange,
  landing,
  isPlaying,
  paused = false,
}: TranscriptViewerProps) {
  const { t, i18n } = useTranslation('transcription')
  const scrollContainerRef = useRef<HTMLDivElement>(null)
  const followPillRef = useRef<HTMLButtonElement>(null)
  const scrollMode = useReaderScrollMode()
  const tray = useTrayClearance(scrollMode, scrollContainerRef, followPillRef)

  const needle = searchQuery?.trim().toLowerCase() ?? ''

  // Lowercase once per transcript, not once per keystroke — long transcripts
  // make the per-keystroke pass an O(n) string-allocation sweep otherwise.
  const lowercasedTexts = useMemo(() => utterances.map((u) => u.text.toLowerCase()), [utterances])

  const matches = useMemo(() => {
    if (needle === '') return []
    const found: number[] = []
    for (let i = 0; i < lowercasedTexts.length; i++) {
      if (lowercasedTexts[i]!.indexOf(needle) !== -1) found.push(i)
    }
    return found
  }, [needle, lowercasedTexts])

  const activeIndex =
    currentTime !== undefined
      ? utterances.findIndex((u) => currentTime >= u.start && currentTime < u.end)
      : -1

  const roving = useRovingTurns(utterances.length, activeIndex, scrollMode, scrollContainerRef, followPillRef)

  const { followPlayback, jumpToSegment, revealSegment, registerSegmentRef } =
    useTranscriptAutoScroll({
      containerRef: scrollContainerRef,
      activeSegmentId: activeIndex >= 0 ? activeIndex : null,
      // The scroll box only exists once there is something to scroll; the hook
      // needs to know so it can subscribe when the container finally appears.
      segmentCount: utterances.length,
      isFollowing: following,
      onFollowingChange,
      scrollMode,
      isPlaying,
      paused,
    })

  // Speaker runs and language switches, once per transcript (and per UI
  // language, which names the languages for a screen reader).
  const turnMeta = useMemo(
    () => buildTurnMeta(utterances, t, i18n.language),
    [utterances, t, i18n.language],
  )

  // A citation lands: bring its turn on screen. Keyed on the nonce so a
  // second click on the same citation lands again, and so the index settling
  // under playback cannot scroll a second time.
  const landingIndex = landing ? findTurnAt(utterances, landing.time) : -1
  const landingNonce = landing?.nonce
  const landedNonce = useRef<number | undefined>(undefined)
  useEffect(() => {
    if (landingNonce === undefined || landingIndex < 0) return
    if (landedNonce.current === landingNonce) return
    landedNonce.current = landingNonce
    revealSegment(landingIndex)
  }, [landingNonce, landingIndex, revealSegment])

  useEffect(() => {
    onMatchesChange?.(matches)
  }, [matches, onMatchesChange])

  // The active match owns the viewport while the reader is *stepping*; jumping
  // releases playback follow so the next time update cannot pull it away.
  //
  // Only a step counts. The reader shell resets `activeMatch` to -1 on every
  // match-list change, so a jump keyed on the resolved index alone fired on the
  // first character of a query — silently switching "Follow playback" off, with
  // nothing to switch it back on when the query was cleared. An `activeMatch`
  // that moved to a real match while the needle stood still is the reader
  // stepping; anything else is the query changing under it.
  const activeMatchIndex = activeMatch !== undefined ? matches[Math.max(activeMatch, 0)] : undefined
  const lastStep = useRef({ needle, activeMatch })
  useEffect(() => {
    const previous = lastStep.current
    lastStep.current = { needle, activeMatch }
    if (previous.needle !== needle) return
    if (previous.activeMatch === activeMatch) return
    if (activeMatch === undefined || activeMatch < 0) return
    if (activeMatchIndex === undefined) return
    jumpToSegment(activeMatchIndex)
  }, [needle, activeMatch, activeMatchIndex, jumpToSegment])

  if (!utterances.length) {
    return <p className="text-sm text-muted-foreground py-4">{t('viewer.noUtterances')}</p>
  }

  const matchSet = new Set(matches)

  return (
    <div className="relative lg:h-full lg:min-h-0">
      <div
        ref={scrollContainerRef}
        data-testid="transcript-scroll-container"
        data-scroll-mode={scrollMode}
        // From `lg` the reader fills the window and the transcript scrolls in
        // its own box, as tall as the column leaves it; the gutter is reserved
        // so the words never sit under the scrollbar that appears on hover.
        // Below `lg` there is no box: the page is the one scroll.
        // While the Follow pill floats over the box's foot, the last turn can
        // scroll clear of it.
        className={cn(
          'lg:h-full lg:overflow-y-auto lg:overscroll-contain lg:pr-2 lg:[scrollbar-gutter:stable]',
          !following && 'lg:pb-14',
        )}
        // Room for the activity tray where it stands over the box, measured
        // from the tray itself (see `useTrayClearance`); never less than the
        // pill's room.
        style={
          tray.boxPadding > 0
            ? { paddingBottom: Math.max(tray.boxPadding, following ? 0 : PILL_ROOM_PX) }
            : undefined
        }
      >
        {/* The handlers serve the turns' buttons inside, which are what takes
            focus; the list itself is never a stop. */}
        {/* eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions -- delegated arrow-key navigation between the turn buttons inside */}
        <div
          role="list"
          aria-label={t('viewer.ariaLabel')}
          onKeyDown={roving.onKeyDown}
          onFocus={roving.onFocus}
          onBlur={roving.onBlur}
        >
          {utterances.map((utterance, index) => {
            const isActive = activeIndex === index
            const speakerName = speakerMap?.[String(utterance.speaker)]?.trim() ?? ''
            const speakerLabel =
              speakerName || t('speakers.speakerLabel', { index: utterance.speaker + 1 })
            const meta: TurnMeta | undefined = turnMeta[index]

            return (
              <UtteranceRow
                key={index}
                index={index}
                utterance={utterance}
                isActive={isActive}
                speakerLabel={speakerLabel}
                showSpeaker={meta?.showSpeaker ?? true}
                languageSwitchText={meta?.switchText}
                languageSwitchLabel={meta?.switchLabel}
                landingNonce={landingIndex === index ? landingNonce : undefined}
                tabbable={roving.tabbable === index}
                onSeek={onSeek}
                registerRef={registerSegmentRef}
                t={t}
                needle={needle}
                isMatch={matchSet.has(index)}
                isActiveMatch={activeMatchIndex === index}
              />
            )
          })}
        </div>
      </div>

      {!following && (
        <Button
          ref={followPillRef}
          variant="secondary"
          size="sm"
          // Below `lg` the page scrolls, so the pill is pinned to the viewport,
          // centred above the docked player. From `md` to `lg` the tray's card
          // stands at the right and the centre of a 768 px window reaches it,
          // so the pill sits at the left of the content instead. From `lg` it
          // sits in the box's bottom-right corner.
          className={cn(
            'fixed bottom-[calc(var(--reader-dock-h,0rem)_+_1rem)] left-1/2 z-20 min-h-11 -translate-x-1/2 gap-1.5 shadow-md',
            'md:max-lg:left-[calc(var(--app-sidebar-w)_+_1.5rem)] md:max-lg:translate-x-0',
            'lg:absolute lg:bottom-3 lg:left-auto lg:right-3 lg:min-h-9 lg:translate-x-0',
            // Where the tray stands on that corner, the pill takes the other.
            tray.pillAtLeft && 'lg:left-3 lg:right-auto',
          )}
          // Where the tray shares the pill's column (a phone), the pill rises
          // clear of it, however tall the tray is.
          style={tray.pillLift === null ? undefined : { bottom: `max(calc(var(--reader-dock-h, 0rem) + 1rem), ${tray.pillLift}px)` }}
          onClick={followPlayback}
          aria-label={t('viewer.followLabel')}
        >
          <ArrowDown className="h-3.5 w-3.5" />
          {t('viewer.follow')}
        </Button>
      )}
    </div>
  )
}

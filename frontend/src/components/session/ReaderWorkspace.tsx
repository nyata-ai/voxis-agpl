import { useCallback, useMemo, useState, type KeyboardEvent, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { ChevronLeft, ChevronRight, Search, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { cn } from '@/lib/utils'
import { AudioAnalysisCard } from '@/components/media/AudioAnalysisCard'
import { SpeakerEditor } from '@/components/transcription/SpeakerEditor'
import {
  TranscriptViewer,
  type CitationLanding,
} from '@/components/transcription/TranscriptViewer'
import { ExportPanel } from './ExportPanel'
import { ReaderFileFacts } from './ReaderFileFacts'
import { showsSpeakers, type ReaderTab } from './reader-tabs'
import { speakingShares } from './speaker-strip'
import type { SessionView } from './session-view'

/** DOM ids a link, the header's Export button or a skip link can land on. */
export const READER_SECTION_ID = {
  transcript: 'transcript',
  export: 'export',
  briefings: 'reader-briefings',
} as const

/** Where a scrolled-to section lands: under the phone's top bar, with air. */
export const READER_SECTION_SCROLL_MARGIN = 'scroll-mt-[calc(var(--app-header-h)_+_0.5rem)]'

/** A 36×20 switch — the toolbar's control, not the settings page's. */
const FOLLOW_SWITCH =
  'h-5 w-9 [&>span]:h-4 [&>span]:w-4 [&>span]:data-[state=checked]:translate-x-4'

/** Below `lg` the page is the one scroll, so the find row pins itself under
 *  the phone's top bar, opaque, or stepping through matches would carry the
 *  Next button off the screen. From `lg` the transcript scrolls in its own box
 *  under the row, so the row stays put without sticking. The auto-scroll hook
 *  finds it by `data-reader-find` to land turns below it. */
const FIND_ROW =
  'sticky top-[var(--app-header-h)] z-10 bg-background lg:static lg:z-auto'

/** 44 px below `sm`, the toolbar's quieter 28 px above it. */
const FIND_BUTTON = 'h-11 w-11 sm:h-7 sm:w-7'

/** Underline tabs: the open one in ink with a 2 px ink rule, the rest quiet.
 *  44 px tall on a phone. */
const TAB_TRIGGER =
  '-mb-px h-11 shrink-0 rounded-none border-0 border-b-2 border-transparent bg-transparent px-0 py-0 ' +
  'text-body text-ink-faint hover:text-foreground lg:h-10 ' +
  'data-[state=active]:border-foreground data-[state=active]:bg-transparent data-[state=active]:text-foreground'

/** Room at the foot of a scrolling region while the activity tray floats over
 *  it (a 44 px pill on phones, a card from `md`), so its end can scroll clear. */
const TRAY_CLEARANCE =
  'max-md:[body:has([data-activity-tray])_&]:pb-20 md:[body:has([data-activity-tray])_&]:pb-36'

/** A tab's body from `lg`, where the reader is exactly one window tall: it
 *  takes the height left under the tabs and scrolls inside itself. */
const TAB_PANEL = cn('mt-0 lg:min-h-0 lg:flex-1 lg:overflow-y-auto', TRAY_CLEARANCE)

interface FindState {
  query: string
  matchCount: number
  activeMatch: number
  onQueryChange: (value: string) => void
  onStep: (delta: number) => void
}

/**
 * Find-in-transcript. Enter goes to the first match, then steps and wraps,
 * Shift+Enter steps back, Escape clears the query and blurs — none of which
 * touches follow-playback; stepping goes through the viewer's own jump, which
 * releases follow on its own.
 */
function FindField({ query, matchCount, activeMatch, onQueryChange, onStep }: FindState) {
  const { t } = useTranslation(['transcription'])
  const handleKeyDown = useCallback(
    (event: KeyboardEvent<HTMLInputElement>) => {
      // Enter/Escape during IME composition confirm or cancel the candidate
      // (ja/zh/ko input) — they must never step matches or clear the query.
      if (event.nativeEvent.isComposing) return
      if (event.key === 'Enter') {
        event.preventDefault()
        onStep(event.shiftKey ? -1 : 1)
        return
      }
      if (event.key === 'Escape') {
        event.preventDefault()
        onQueryChange('')
        event.currentTarget.blur()
      }
    },
    [onQueryChange, onStep],
  )

  const isSearching = query.trim() !== ''

  return (
    <>
      <div className="relative min-w-24 flex-1 basis-0 sm:basis-60">
        <Search
          className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
          aria-hidden="true"
        />
        <Input
          type="text"
          value={query}
          onChange={(event) => onQueryChange(event.target.value)}
          onKeyDown={handleKeyDown}
          aria-label={t('transcription:reader.find.label')}
          placeholder={t('transcription:reader.find.placeholder')}
          className="h-11 rounded-full pl-10 text-body sm:h-10"
        />
      </div>
      {isSearching && (
        <>
          <span
            data-testid="reader-find-count"
            role="status"
            className="shrink-0 tabular-nums text-caption text-ink-faint"
          >
            {matchCount > 0
              ? t('transcription:reader.find.count', { current: Math.max(activeMatch, 0) + 1, total: matchCount })
              : t('transcription:reader.find.none')}
          </span>
          <span className="flex min-h-11 items-center sm:gap-1">
            <Button
              variant="ghost"
              size="icon"
              className={FIND_BUTTON}
              disabled={matchCount === 0}
              onClick={() => onStep(-1)}
              aria-label={t('transcription:reader.find.prev')}
            >
              <ChevronLeft className="h-4 w-4" />
            </Button>
            <Button
              variant="ghost"
              size="icon"
              className={FIND_BUTTON}
              disabled={matchCount === 0}
              onClick={() => onStep(1)}
              aria-label={t('transcription:reader.find.next')}
            >
              <ChevronRight className="h-4 w-4" />
            </Button>
            <Button
              variant="ghost"
              size="icon"
              className={FIND_BUTTON}
              onClick={() => onQueryChange('')}
              aria-label={t('transcription:reader.find.clear')}
            >
              <X className="h-4 w-4" />
            </Button>
          </span>
        </>
      )}
    </>
  )
}

interface TranscriptState {
  currentTime: number
  query: string
  activeMatch: number
  following: boolean
  onSeek: (time: number) => void
  onMatchesChange: (matches: number[]) => void
  onFollowingChange: (following: boolean) => void
  landing?: CitationLanding | null
  isPlaying?: boolean
  /** The transcript tab is mounted but not open. */
  paused: boolean
}

/**
 * The transcript column, in order of what the session actually has: the
 * adapter's call to action when there is no transcript at all, a plain-text
 * fallback when there is text but no segments, and the viewer otherwise.
 */
function TranscriptBody({ session, state }: { session: SessionView; state: TranscriptState }) {
  if (session.transcriptCta) return <>{session.transcriptCta}</>

  if (session.utterances.length === 0 && session.fullTranscript) {
    return (
      <pre className="max-w-[68ch] whitespace-pre-wrap font-sans text-reading lg:h-full lg:overflow-y-auto">
        {session.fullTranscript}
      </pre>
    )
  }

  return (
    <TranscriptViewer
      utterances={session.utterances}
      currentTime={state.currentTime}
      speakerMap={session.speakerMap}
      onSeek={state.onSeek}
      searchQuery={state.query}
      activeMatch={state.activeMatch}
      onMatchesChange={state.onMatchesChange}
      // B contract, see plan C1: the viewer's follow state is controlled here
      // so the toolbar switch and the floating pill cannot disagree.
      following={state.following}
      onFollowingChange={state.onFollowingChange}
      landing={state.landing}
      isPlaying={state.isPlaying}
      paused={state.paused}
    />
  )
}

function hasFilePanels(session: SessionView): boolean {
  return showsSpeakers(session) || Boolean(session.forensics)
}

function SpeakersPanel({ session }: { session: SessionView }) {
  const shares = useMemo(() => speakingShares(session.utterances), [session.utterances])
  if (!showsSpeakers(session) || !session.transcriptionId) return null
  return (
    <SpeakerEditor
      transcriptionId={session.transcriptionId}
      speakerMap={session.speakerMap ?? {}}
      speakerCount={session.speakerCount}
      suggestedSpeakerMap={session.suggestedSpeakerMap}
      suggestionsGenerated={session.suggestionsGenerated}
      speakingShare={shares}
    />
  )
}

function AnalysisPanel({ session }: { session: SessionView }) {
  if (!session.forensics) return null
  return (
    <AudioAnalysisCard
      analysis={session.forensics.analysis}
      fileHash={session.forensics.fileHash}
    />
  )
}

/**
 * Speakers and provenance: the two panels that describe the FILE rather than
 * the transcript. Exported because the page renders them even when it withholds
 * the workspace — a failed or still-running transcription is exactly when
 * someone wants the SHA-256 and the integrity checks. Renders nothing when the
 * session has neither.
 */
export function ReaderFilePanels({ session }: { session: SessionView }) {
  if (!hasFilePanels(session)) return null
  return (
    <>
      <SpeakersPanel session={session} />
      <AnalysisPanel session={session} />
    </>
  )
}

/** The find query and its matches, and the follow switch: state that belongs
 *  to the transcript tab but outlives switching away from it. */
function useTranscriptControls() {
  const [query, setQuery] = useState('')
  const [matches, setMatches] = useState<number[]>([])
  // -1 until the reader steps, so the first Enter goes to match 1 rather than 2.
  const [activeMatch, setActiveMatch] = useState(-1)
  const [following, setFollowing] = useState(true)

  const handleMatchesChange = useCallback((next: number[]) => {
    setMatches(next)
    setActiveMatch(-1)
  }, [])

  const stepMatch = useCallback(
    (delta: number) => {
      setActiveMatch((current) => {
        const total = matches.length
        if (total === 0) return -1
        if (current < 0) return delta > 0 ? 0 : total - 1
        return (current + delta + total) % total
      })
    },
    [matches.length],
  )

  return { query, setQuery, matches, activeMatch, following, setFollowing, handleMatchesChange, stepMatch }
}

export interface ReaderWorkspaceProps {
  session: SessionView
  currentTime: number
  onSeek: (time: number) => void
  bapEligible: boolean
  /** The open tab, owned by the page: deep links, the header's Export button
   *  and a citation all move it. Already narrowed by `availableTab`. */
  tab: ReaderTab
  onTabChange: (tab: ReaderTab) => void
  /** From `xl` (1280 px): the briefings sit in a rail beside the transcript.
   *  Below it they are a tab, because a 240 px sidebar, a rail and the 132 px
   *  meta column leave the transcript about five words a line. */
  isWide: boolean
  /** The briefing pane, built by the page; absent when the session has none. */
  briefings?: ReactNode
  /** A briefing citation landing on its transcript turn. */
  landing?: CitationLanding | null
  /** Whether the audio is playing: below `lg`, follow only lets go of a page
   *  scrolled by hand while it is. */
  isPlaying?: boolean
}

/** The briefings wherever they sit, as the target of the reader's "Skip to
 *  briefings" link: focusable by script only, and quiet when it has focus,
 *  like the main column the app's own skip link lands on. */
function BriefingsTarget({ children }: { children: ReactNode }) {
  return (
    <div id={READER_SECTION_ID.briefings} tabIndex={-1} className="focus:outline-none">
      {children}
    </div>
  )
}

/** Find, and the follow switch beside it: the transcript tab's toolbar. */
function TranscriptToolbar({ find }: { find: ReturnType<typeof useTranscriptControls> }) {
  const { t } = useTranslation(['transcription'])
  return (
    <div
      data-reader-find=""
      className={cn('flex flex-wrap items-center gap-2 py-3 sm:gap-3 lg:shrink-0', FIND_ROW)}
    >
      <FindField
        query={find.query}
        matchCount={find.matches.length}
        activeMatch={find.activeMatch}
        onQueryChange={find.setQuery}
        onStep={find.stepMatch}
      />
      {/* A phone has one row for find. While it is searching, the switch
          steps aside: stepping releases follow, and the Follow pill is
          the way back. */}
      <span className={cn('inline-flex min-h-11 items-center gap-2', find.query.trim() !== '' && 'max-sm:hidden')}>
        <Switch
          id="reader-follow"
          checked={find.following}
          onCheckedChange={find.setFollowing}
          className={FOLLOW_SWITCH}
        />
        <Label htmlFor="reader-follow" className="cursor-pointer text-body font-normal">
          {t('transcription:reader.followPlayback')}
        </Label>
      </span>
    </div>
  )
}

/** The transcript tab: mounted on every tab, and hidden while another is open,
 *  so its scroll position and find marks survive a look at Details. */
function TranscriptTab({
  session,
  state,
  find,
  open,
}: {
  session: SessionView
  state: TranscriptState
  find: ReturnType<typeof useTranscriptControls>
  open: boolean
}) {
  // Find needs something to search: an untranscribed session's column holds a
  // call to action, not text.
  const hasTranscriptText = session.utterances.length > 0 || Boolean(session.fullTranscript)
  return (
    <TabsContent
      value="transcript"
      forceMount
      hidden={!open}
      className="mt-0 lg:flex lg:min-h-0 lg:flex-1 lg:flex-col"
    >
      <div
        id={READER_SECTION_ID.transcript}
        className={cn('min-w-0 lg:flex lg:min-h-0 lg:flex-1 lg:flex-col', READER_SECTION_SCROLL_MARGIN)}
      >
        {hasTranscriptText && <TranscriptToolbar find={find} />}
        {/* Tray clearance: below `lg` on this wrapper, where the page is the
            scroll. From `lg` the viewer keeps its own scroll box and Follow
            pill clear of the tray; padding here would only shrink the box. */}
        <div className={cn('pb-6', TRAY_CLEARANCE, 'lg:min-h-0 lg:flex-1 lg:pb-0 lg:[body:has([data-activity-tray])_&]:pb-0')}>
          <TranscriptBody session={session} state={state} />
        </div>
      </div>
    </TabsContent>
  )
}

/** Export, the file's facts and its provenance. */
function DetailsTab({ session, bapEligible }: { session: SessionView; bapEligible: boolean }) {
  const showExport = session.can.export || session.can.downloadAudio
  return (
    <TabsContent value="details" className={cn(TAB_PANEL, 'py-6')}>
      <div className="max-w-3xl space-y-6">
        {showExport && (
          <div id={READER_SECTION_ID.export} className={READER_SECTION_SCROLL_MARGIN}>
            <ExportPanel session={session} bapEligible={bapEligible} />
          </div>
        )}
        <ReaderFileFacts session={session} />
        <AnalysisPanel session={session} />
      </div>
    </TabsContent>
  )
}

/** The briefings rail from `xl`, beside every tab. It sets its briefings at
 *  body size rather than the reading size they carry in a full-width tab: its
 *  330 px measure holds about 48 characters of reading type against about 54
 *  at body size, and bulleted points lose more to their indent. */
function BriefingsRail({ children }: { children: ReactNode }) {
  const { t } = useTranslation(['transcription'])
  return (
    <aside
      aria-label={t('transcription:reader.sections.briefings')}
      className={cn('min-h-0 overflow-y-auto overscroll-contain border-l border-border bg-card px-6 py-5 [&_.text-reading]:text-body', TRAY_CLEARANCE)}
    >
      <BriefingsTarget>{children}</BriefingsTarget>
    </aside>
  )
}

function ReaderTabsList({ session, briefingsTab }: { session: SessionView; briefingsTab: boolean }) {
  const { t } = useTranslation(['transcription'])
  return (
    <TabsList
      aria-label={t('transcription:reader.sections.label')}
      className="h-auto w-full shrink-0 justify-start gap-6 overflow-x-auto rounded-none border-b border-border bg-transparent p-0 text-inherit"
    >
      <TabsTrigger value="transcript" className={TAB_TRIGGER}>
        {t('transcription:reader.sections.transcript')}
      </TabsTrigger>
      {briefingsTab && (
        <TabsTrigger value="briefings" className={TAB_TRIGGER}>
          {t('transcription:reader.sections.briefings')}
        </TabsTrigger>
      )}
      {showsSpeakers(session) && (
        <TabsTrigger value="speakers" className={TAB_TRIGGER}>
          {t('transcription:reader.sections.speakers')}
        </TabsTrigger>
      )}
      <TabsTrigger value="details" className={TAB_TRIGGER}>
        {t('transcription:reader.sections.details')}
      </TabsTrigger>
    </TabsList>
  )
}

/**
 * The reading surface, as tabs: Transcript, Briefings (below `xl` only),
 * Speakers and Details, with the briefings rail beside every tab from `xl`, so
 * the layout holds still as the tabs change. The transcript tab stays mounted
 * while another is open, so its scroll position, find marks and the rail's
 * state survive a look at Details; the others mount on demand.
 */
export function ReaderWorkspace({
  session,
  currentTime,
  onSeek,
  bapEligible,
  tab,
  onTabChange,
  isWide,
  briefings,
  landing,
  isPlaying,
}: ReaderWorkspaceProps) {
  const find = useTranscriptControls()
  const transcriptOpen = tab === 'transcript'
  const showRail = isWide && Boolean(briefings)
  const briefingsTab = !isWide && Boolean(briefings)

  const transcriptState: TranscriptState = {
    currentTime,
    query: find.query,
    activeMatch: find.activeMatch,
    following: find.following,
    onSeek,
    onMatchesChange: find.handleMatchesChange,
    onFollowingChange: find.setFollowing,
    landing,
    isPlaying,
    paused: !transcriptOpen,
  }

  return (
    <Tabs
      value={tab}
      onValueChange={(value) => onTabChange(value as ReaderTab)}
      className="flex flex-col lg:min-h-0 lg:flex-1"
    >
      <ReaderTabsList session={session} briefingsTab={briefingsTab} />
      {/* The open tab, and the rail beside it from `xl`: one row exactly as
          tall as the reader leaves (`minmax(0, 1fr)`, not `auto`, or a long
          transcript would grow the row to its own height and nothing would
          scroll). */}
      <div
        className={cn(
          'flex flex-col lg:min-h-0 lg:flex-1',
          showRail && 'xl:grid xl:grid-cols-[minmax(0,1fr)_380px] xl:grid-rows-[minmax(0,1fr)]',
        )}
      >
        <div className={cn('flex min-w-0 flex-col lg:min-h-0 lg:flex-1', showRail && 'xl:pr-6')}>
          <TranscriptTab session={session} state={transcriptState} find={find} open={transcriptOpen} />
          {briefingsTab && (
            <TabsContent value="briefings" className={cn(TAB_PANEL, 'pb-6 pt-2')}>
              <BriefingsTarget>{briefings}</BriefingsTarget>
            </TabsContent>
          )}
          {showsSpeakers(session) && (
            <TabsContent value="speakers" className={cn(TAB_PANEL, 'py-6')}>
              <div className="max-w-3xl">
                <SpeakersPanel session={session} />
              </div>
            </TabsContent>
          )}
          <DetailsTab session={session} bapEligible={bapEligible} />
        </div>
        {showRail && <BriefingsRail>{briefings}</BriefingsRail>}
      </div>
    </Tabs>
  )
}

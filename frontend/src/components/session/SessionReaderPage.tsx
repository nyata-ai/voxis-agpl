import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { useTranslation } from 'react-i18next'
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { ArrowLeft, Loader2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { DeleteConfirmDialog } from '@/components/media/DeleteConfirmDialog'
import { RetranscribeDialog } from '@/components/transcription/RetranscribeDialog'
import { SUMMARY_TYPE_ORDER } from '@/components/summary/SummaryTypeMeta'
import { useFeatures } from '@/hooks/useFeatures'
import { usePreferences } from '@/hooks/useSettings'
import { scrollBehavior } from '@/hooks/useTranscriptAutoScroll'
import { cn } from '@/lib/utils'
import { normalizeSummaryProfile } from '@/types/settings'
import type { SummaryType } from '@/types/summary'
import type { CitationLanding } from '@/components/transcription/TranscriptViewer'
import { BriefingPane } from './BriefingPane'
import { PlayerDock } from './PlayerDock'
import { ReaderHeader } from './ReaderHeader'
import { READER_SECTION_ID, ReaderFilePanels, ReaderWorkspace } from './ReaderWorkspace'
import { availableTab, type ReaderTab } from './reader-tabs'
import { SpeakerStrip } from './SpeakerStrip'
import { useReaderPlayback } from './useReaderPlayback'
import type { SessionAudio, SessionLens, SessionView } from './session-view'

/** Statuses where there is nothing to read yet. */
const IN_FLIGHT_STATUSES = new Set(['pending', 'submitted', 'processing'])

/** What each non-playable audio state says. */
const AUDIO_STATE_MESSAGE: Record<SessionAudio['state'], string | null> = {
  available: null,
  unavailable: null,
  deleted: 'media:detail.audioDeleted',
  scan_pending: 'media:detail.scanPending',
  scan_blocked: 'media:detail.scanFailed',
  failed: 'media:detail.streamFailed',
}

/** How long a citation's ring stays on its transcript turn. */
const CITATION_LANDING_MS = 1200

/** Frames to wait for a section to mount before giving up on scrolling to it. */
const SCROLL_ATTEMPTS = 5

/** The app's skip-link look (see `MainLayout`): hidden until it has focus,
 *  then a pill at the top-left corner of the window. */
const SKIP_LINK =
  'sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-[60] focus:inline-flex focus:h-10 focus:items-center focus:rounded-full focus:border focus:bg-card focus:px-4 focus:text-body focus:font-semibold focus:text-foreground focus:shadow-md focus:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background'

/** Tailwind's `xl`: where the briefings get a rail beside the transcript. At
 *  `lg` a 240 px sidebar, a rail and the transcript's 132 px meta column left
 *  about five words a line, so below `xl` the briefings are a tab instead. */
const RAIL_QUERY = '(min-width: 1280px)'

function subscribeRail(onChange: () => void): () => void {
  if (typeof window.matchMedia !== 'function') return () => {}
  const query = window.matchMedia(RAIL_QUERY)
  query.addEventListener('change', onChange)
  return () => query.removeEventListener('change', onChange)
}

/** Without `matchMedia` (jsdom) the reader keeps its widest layout, as
 *  `useReaderScrollMode` does. */
function railSnapshot(): boolean {
  if (typeof window.matchMedia !== 'function') return true
  return window.matchMedia(RAIL_QUERY).matches
}

/** Whether the screen has room for the briefings rail. */
function useHasRail(): boolean {
  return useSyncExternalStore(subscribeRail, railSnapshot, () => true)
}

/** The `#hash` a link may carry, and the tab it opens. `#briefing` is the
 *  briefing pane's own id, so an old link to it lands too. */
const HASH_TAB: Record<string, ReaderTab> = {
  '#transcript': 'transcript',
  '#briefings': 'briefings',
  '#briefing': 'briefings',
  '#speakers': 'speakers',
  '#export': 'details',
  '#details': 'details',
}

export interface SessionReaderPageProps {
  session: SessionView
}

function isSummaryType(value: string | null | undefined): value is SummaryType {
  return value !== null && value !== undefined && (SUMMARY_TYPE_ORDER as string[]).includes(value)
}

/**
 * The tab to open: the one a `?lens=` link named, otherwise the first briefing
 * already readable, otherwise the reader's saved default. Called once, when
 * every input has settled — see `lensLatchReady` — because each of those three
 * arrives from a different place and answering as they land walks the open tab
 * through two wrong answers on the way to the right one.
 */
function initialLensFor(
  requested: string | null,
  lenses: SessionLens[],
  preferred: string | undefined,
): SummaryType {
  if (isSummaryType(requested)) return requested
  const ready = lenses.find((lens) => lens.status === 'completed')
  if (ready) return ready.type
  return isSummaryType(preferred) ? preferred : 'general'
}


function ReaderSkeleton() {
  const { t } = useTranslation(['transcription'])
  return (
    <div className="space-y-6" role="status">
      <span className="sr-only">{t('transcription:detail.loading')}</span>
      <Skeleton className="h-8 w-64" />
      <Skeleton className="h-64 w-full" />
    </div>
  )
}

/** A session that would not load at all. There is no header to keep — the row
 *  it would describe is exactly what is missing — so this replaces the page. */
function ReaderNotFound({ onRetry }: { onRetry: () => void }) {
  const { t } = useTranslation(['transcription'])
  const navigate = useNavigate()
  return (
    <div className="space-y-4">
      <Button variant="ghost" onClick={() => navigate('/library')}>
        <ArrowLeft className="mr-2 h-4 w-4" /> {t('transcription:reader.back')}
      </Button>
      <div className="py-8 text-center">
        <p className="text-destructive">{t('transcription:detail.notFound')}</p>
        <Button variant="outline" size="sm" className="mt-2" onClick={() => onRetry()}>
          {t('transcription:detail.tryAgain')}
        </Button>
      </div>
    </div>
  )
}

/** Why there is no workspace: still working, or finished badly. */
function ReaderStatusNotice({ isInFlight, errorMessage }: { isInFlight: boolean; errorMessage?: string }) {
  const { t } = useTranslation(['transcription'])
  if (isInFlight) {
    return (
      <Card>
        <CardContent className="flex items-center justify-center gap-3 py-8">
          <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
          <p className="text-muted-foreground">{t('transcription:detail.processing')}</p>
        </CardContent>
      </Card>
    )
  }
  if (!errorMessage) return null
  return (
    <Card>
      <CardContent className="py-6">
        <p className="text-destructive">{errorMessage}</p>
      </CardContent>
    </Card>
  )
}

/** Why the audio cannot be played, and a retry when one would help. */
function AudioStateNotice({ session }: { session: SessionView }) {
  const { t } = useTranslation(['media', 'transcription'])
  const { audio } = session
  const messageKey = AUDIO_STATE_MESSAGE[audio.state]
  if (!messageKey) return null
  return (
    <div className="flex flex-wrap items-center gap-3">
      <p className="text-sm text-muted-foreground">{t(messageKey)}</p>
      {/* Only `failed` is worth retrying: a deleted file, a pending scan and a
          refused one are all answers, not transient errors. */}
      {audio.state === 'failed' && audio.retry && (
        <Button variant="outline" size="sm" onClick={audio.retry}>
          {t('transcription:detail.tryAgain')}
        </Button>
      )}
    </div>
  )
}

/**
 * Seeks to a citation and rings the turn it lands on for 1.2 s. The timer
 * lives here, not in a CSS animation's end, so the ring also disappears on
 * time under reduced motion, where it does not fade.
 */
function useCitationLanding(seek: (time: number) => void) {
  const [landing, setLanding] = useState<CitationLanding | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  // Never reused: TranscriptViewer scrolls once per nonce, and `landing` is
  // cleared between citations, so counting from it would repeat a spent nonce.
  const nonce = useRef(0)

  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current)
    },
    [],
  )

  const land = useCallback(
    (time: number) => {
      seek(time)
      nonce.current += 1
      setLanding({ time, nonce: nonce.current })
      if (timer.current) clearTimeout(timer.current)
      timer.current = setTimeout(() => setLanding(null), CITATION_LANDING_MS)
    },
    [seek],
  )

  return { landing, land }
}

/**
 * The open reader tab, and the ways it moves besides a click: a `#hash` in the
 * URL (on load or later, from a link or the back button), and the header's
 * Export button, which opens Details and brings the export panel on screen.
 */
function useReaderTab() {
  const { hash } = useLocation()
  // A `?lens=` alone only picks the briefing: the page writes it back to the
  // URL on its own, so treating it as "open the briefings" would send every
  // refresh on a phone to the Briefings tab. A link that means the briefings
  // says so with `#briefings` (see `SummaryRedirect`).
  const [tab, setTab] = useState<ReaderTab>(() => HASH_TAB[hash] ?? 'transcript')
  // The section to scroll to once the tab that holds it has rendered.
  const [pendingScroll, setPendingScroll] = useState<string | null>(() =>
    hash === '#export' ? READER_SECTION_ID.export : null,
  )
  const seenHash = useRef(hash)

  useEffect(() => {
    if (seenHash.current === hash) return
    seenHash.current = hash
    const next = HASH_TAB[hash]
    if (!next) return
    setTab(next)
    if (hash === '#export') setPendingScroll(READER_SECTION_ID.export)
  }, [hash])

  // A tab's panel mounts a frame after the tab is chosen (Radix renders it
  // through a presence step), so the target is looked for over a few frames.
  useEffect(() => {
    if (!pendingScroll) return
    let frame = 0
    let attempts = 0
    const tryScroll = () => {
      const target = document.getElementById(pendingScroll)
      if (!target) {
        attempts += 1
        if (attempts < SCROLL_ATTEMPTS) frame = requestAnimationFrame(tryScroll)
        else setPendingScroll(null)
        return
      }
      setPendingScroll(null)
      // `?.()` and not a call: jsdom leaves scrollIntoView undefined.
      target.scrollIntoView?.({ block: 'start', behavior: scrollBehavior() })
    }
    tryScroll()
    return () => cancelAnimationFrame(frame)
  }, [pendingScroll, tab])

  const openExport = useCallback(() => {
    setTab('details')
    setPendingScroll(READER_SECTION_ID.export)
  }, [])

  return { tab, setTab, openExport }
}

/** Focuses the element with `id` once it has mounted: a tab's panel renders a
 *  frame after the tab is chosen, so it is looked for over a few frames. */
function focusWhenMounted(id: string): void {
  let attempts = 0
  const tryFocus = () => {
    const target = document.getElementById(id)
    if (target) {
      target.focus()
      return
    }
    attempts += 1
    if (attempts < SCROLL_ATTEMPTS) requestAnimationFrame(tryFocus)
  }
  tryFocus()
}

/** Puts the keyboard on the player's play button, or on the dock itself while
 *  the button is disabled (the audio still loading). */
function focusPlayer(): void {
  const dock = document.querySelector<HTMLElement>('[data-reader-dock]')
  const play = dock?.querySelector<HTMLButtonElement>('[data-player-play]')
  if (play && !play.disabled) play.focus()
  else dock?.focus()
}

/**
 * The reader's own skip links, first in its tab order, after the app's "Skip
 * to main content": straight to the player past a long transcript, and to the
 * briefings, which below `xl` means opening their tab first. Links rather than
 * buttons, like the app's, with focus moved in script so the URL keeps no
 * `#fragment` for the reader's hash handling to read as a tab change.
 */
function ReaderSkipLinks({
  player,
  briefings,
  onOpenBriefings,
}: {
  player: boolean
  briefings: boolean
  /** Opens the Briefings tab; absent when the briefings are a rail. */
  onOpenBriefings?: () => void
}) {
  const { t } = useTranslation(['transcription'])
  if (!player && !briefings) return null
  return (
    <>
      {player && (
        <a
          href="#reader-player"
          className={SKIP_LINK}
          onClick={(event) => {
            event.preventDefault()
            focusPlayer()
          }}
        >
          {t('transcription:reader.skipToPlayer')}
        </a>
      )}
      {briefings && (
        <a
          href={`#${READER_SECTION_ID.briefings}`}
          className={SKIP_LINK}
          onClick={(event) => {
            event.preventDefault()
            onOpenBriefings?.()
            focusWhenMounted(READER_SECTION_ID.briefings)
          }}
        >
          {t('transcription:reader.skipToBriefings')}
        </a>
      )}
    </>
  )
}

/** The two confirmations the header's More menu opens. Kept out of the page's
 *  return so what is left there reads as composition. */
function ReaderDialogs({
  session,
  showDelete,
  onShowDelete,
  showRetranscribe,
  onShowRetranscribe,
}: {
  session: SessionView
  showDelete: boolean
  onShowDelete: (open: boolean) => void
  showRetranscribe: boolean
  onShowRetranscribe: (open: boolean) => void
}) {
  return (
    <>
      <DeleteConfirmDialog
        open={showDelete}
        onOpenChange={onShowDelete}
        filename={session.title || session.titlePlaceholder}
        onConfirm={() => session.actions.delete?.()}
        isDeleting={session.actions.isDeleting}
      />
      {showRetranscribe && session.retranscribeSource && (
        <RetranscribeDialog
          open
          onOpenChange={onShowRetranscribe}
          transcription={session.retranscribeSource}
        />
      )}
    </>
  )
}

/**
 * The open briefing lens: latched from a `?lens=` link, the first ready
 * briefing or the saved default, and written back to the URL so a refresh or
 * a bookmark comes back to the briefing that was being read.
 */
function useBriefingLens(session: SessionView, requestedLens: string | null) {
  const [, setSearchParams] = useSearchParams()
  const preferencesQuery = usePreferences()
  // Null until something decides: a `?lens=` link, the first ready briefing, or
  // a reader's click. From then on it is the answer — nothing re-derives it.
  const [lensChoice, setLensChoice] = useState<SummaryType | null>(null)

  /** `replace`, because stepping through lenses is not history the back
   *  button should have to walk. */
  const syncLensParam = useCallback(
    (type: SummaryType) => {
      setSearchParams(
        (current) => {
          const next = new URLSearchParams(current)
          next.set('lens', type)
          return next
        },
        { replace: true },
      )
    },
    [setSearchParams],
  )

  const chooseLens = useCallback(
    (type: SummaryType) => {
      setLensChoice(type)
      syncLensParam(type)
    },
    [syncLensParam],
  )

  const preferred = preferencesQuery.data?.default_summary_type
  // A `?lens=` answers on sight. Everything else waits for BOTH queries behind
  // the answer — the saved default and the briefing list — because resolving
  // against whichever landed first opens one lens, then another, then the right
  // one, under a reader who has already started reading.
  const lensLatchReady =
    isSummaryType(requestedLens) || (!preferencesQuery.isLoading && session.lensesReady !== false)

  // Latched, not derived: once anything has answered, a briefing completing
  // later cannot move the lens.
  useEffect(() => {
    if (lensChoice !== null || !lensLatchReady) return
    const resolved = initialLensFor(requestedLens, session.lenses, preferred)
    setLensChoice(resolved)
    if (requestedLens !== resolved) syncLensParam(resolved)
  }, [lensChoice, lensLatchReady, requestedLens, session.lenses, preferred, syncLensParam])

  // Until the latch fires there is nothing to be right about, so the panes get
  // the neutral lens rather than a guess that would have to move.
  return { activeLens: lensChoice ?? 'general', chooseLens }
}

/**
 * The Session Reader shell: one presentational component over the `SessionView`
 * contract. It owns the page's single audio element, the open tab and lens and
 * the dialogs — every capability, action and piece of content comes from the
 * adapter that built the view.
 */
function ReaderBody({ session }: SessionReaderPageProps) {
  const [searchParams] = useSearchParams()
  const preferences = usePreferences().data
  const { data: features } = useFeatures()
  const hasRail = useHasRail()

  // The lens the URL named when this session opened. Read once, because the
  // page writes the open lens back to the URL and that write must not read as
  // a fresh deep link.
  const deepLink = useRef(searchParams.get('lens'))
  const [showDelete, setShowDelete] = useState(false)
  const [showRetranscribe, setShowRetranscribe] = useState(false)

  const isInFlight = IN_FLIGHT_STATUSES.has(session.status)
  const isFailed = session.status === 'failed'
  const showWorkspace = !isInFlight && !isFailed
  // `available` with neither a URL nor a fetch in flight would render an empty
  // bar; the adapter should not produce that, but the shell must not show it.
  const showPlayer =
    showWorkspace &&
    session.audio.state === 'available' &&
    (session.audio.streamUrl !== null || session.audio.isLoading === true)
  const hasBriefings = showWorkspace && session.can.briefings
  const canExport = showWorkspace && (session.can.export || session.can.downloadAudio)

  const playback = useReaderPlayback()
  const citation = useCitationLanding(playback.handlers.seek)
  const { activeLens, chooseLens } = useBriefingLens(session, deepLink.current)
  const readerTab = useReaderTab()
  const { setTab } = readerTab
  const { land } = citation
  const tab = availableTab(readerTab.tab, session, { isWide: hasRail, hasBriefings })

  // Below `xl` the citation was clicked in the Briefings tab: open the
  // transcript first, so the turn it lands on is there to be seen.
  const landCitation = useCallback(
    (time: number) => {
      setTab('transcript')
      land(time)
    },
    [setTab, land],
  )

  // The BAP draft export needs the flag on, a media-backed transcription, and
  // a completed Q&A summary to build the draft from.
  const bapEligible =
    features?.bap_export === true &&
    session.source === 'media' &&
    session.lenses.some((lens) => lens.type === 'q_and_a' && lens.status === 'completed')

  const briefings = hasBriefings ? (
    <BriefingPane
      lenses={session.lenses}
      briefing={session.briefing}
      defaultSummaryProfile={normalizeSummaryProfile(preferences?.summary_profile)}
      summaryProfilesEnabled={features?.summary_profiles === true}
      onCitationSeek={session.audio.state === 'available' ? landCitation : undefined}
      // Below `xl` the open tab already says "Briefings"; the pane keeps the
      // heading for a screen reader only.
      hideHeading={!hasRail}
      // Citations name their speaker the way the transcript does, and a
      // briefing that leans on an unconfirmed suggested name says so, with a
      // way to the Speakers tab to confirm it.
      speakers={{
        utterances: session.utterances,
        speakerMap: session.speakerMap,
        suggestedSpeakerMap: session.suggestedSpeakerMap,
      }}
      onOpenSpeakers={() => setTab('speakers')}
      // B contract, see plan C2: the lens is controlled from here so a
      // `?lens=` link and the export panel agree on which briefing is open.
      activeLens={activeLens}
      onActiveLensChange={chooseLens}
    />
  ) : undefined

  return (
    // From `lg` the reader is exactly one window tall (the main column's top
    // padding aside, its bottom padding taken back), so the transcript and the
    // rail scroll inside it and the player is its last row. Below `lg` it is
    // an ordinary page and the player sticks to the foot of the screen.
    // `--reader-dock-h` lifts the floating Follow pill above that player.
    <div
      className={cn(
        'flex flex-col',
        showWorkspace && '-mb-8 lg:h-[calc(100dvh_-_2rem)]',
        showPlayer && '[--reader-dock-h:7rem]',
      )}
    >
      <div className="mx-auto flex w-full max-w-[1280px] flex-col gap-5 lg:min-h-0 lg:flex-1">
        <ReaderSkipLinks
          player={showPlayer}
          briefings={hasBriefings}
          onOpenBriefings={hasRail ? undefined : () => setTab('briefings')}
        />
        <ReaderHeader
          session={session}
          onDelete={() => setShowDelete(true)}
          onRetranscribe={() => setShowRetranscribe(true)}
          onExport={canExport ? readerTab.openExport : undefined}
        />

        {!showWorkspace && (
          <ReaderStatusNotice isInFlight={isInFlight} errorMessage={session.errorMessage} />
        )}

        <AudioStateNotice session={session} />

        {/* Outside the workspace gate on purpose: the hash and the integrity
            checks describe the uploaded file, not the transcript, and a
            transcription that failed or is still running is exactly when
            someone asks for them. The workspace shows the same panels in its
            Speakers and Details tabs. */}
        {!showWorkspace && (
          <div className="max-w-3xl space-y-6">
            <ReaderFilePanels session={session} />
          </div>
        )}

        {showWorkspace && (
          <ReaderWorkspace
            session={session}
            currentTime={playback.currentTime}
            onSeek={playback.handlers.seek}
            bapEligible={bapEligible}
            tab={tab}
            onTabChange={setTab}
            isWide={hasRail}
            briefings={briefings}
            landing={citation.landing}
            isPlaying={playback.isPlaying}
          />
        )}
      </div>

      {showPlayer && (
        <PlayerDock
          ref={playback.playerRef}
          audio={session.audio}
          onTimeUpdate={playback.handlers.onTimeUpdate}
          onPlayStateChange={playback.handlers.onPlayStateChange}
          onDurationChange={playback.handlers.onDurationChange}
          speakerStrip={
            <SpeakerStrip
              utterances={session.utterances}
              speakerMap={session.speakerMap}
              duration={playback.duration}
              currentTime={playback.currentTime}
              onSeek={playback.handlers.seek}
            />
          }
        />
      )}

      <ReaderDialogs
        session={session}
        showDelete={showDelete}
        onShowDelete={setShowDelete}
        showRetranscribe={showRetranscribe}
        onShowRetranscribe={setShowRetranscribe}
      />
    </div>
  )
}

/**
 * Resolves the two states that replace the page outright, then hands the
 * session to a body keyed by its id. The key is the point: navigating from one
 * reader to another reuses this component, and the find query, the follow
 * switch, the open tab and lens all belong to the session they were set on.
 */
export function SessionReaderPage({ session }: SessionReaderPageProps) {
  if (session.isLoading) return <ReaderSkeleton />
  if (session.isError) return <ReaderNotFound onRetry={session.refetch} />
  return <ReaderBody key={session.id} session={session} />
}

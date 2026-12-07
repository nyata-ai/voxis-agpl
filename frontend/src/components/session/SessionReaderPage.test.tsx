import { afterEach, describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, useLocation } from 'react-router-dom'
import { SessionReaderPage } from './SessionReaderPage'
import type { SessionView } from './session-view'
import type { Utterance } from '@/types/transcription'

type PreferencesResult = {
  data:
    | { playback_speed: number; default_summary_type: string; summary_profile?: string }
    | undefined
  isLoading?: boolean
}
const mockPreferences = vi.fn<() => PreferencesResult>(() => ({ data: undefined }))
vi.mock('@/hooks/useSettings', () => ({
  usePreferences: () => mockPreferences(),
}))

vi.mock('@/hooks/useFeatures', () => ({
  useFeatures: () => ({ data: { summary_profiles: true } }),
}))

// The panes belong to the other half of this redesign (plan C1–C3). They are
// stubbed down to their contract here so this suite tests the shell — what it
// composes, what it passes, what it withholds — and not their internals.
vi.mock('@/components/transcription/TranscriptViewer', () => ({
  TranscriptViewer: ({ utterances }: { utterances: Utterance[] }) => (
    <div data-testid="transcript-scroll-container">{utterances.length} turns</div>
  ),
}))

vi.mock('@/components/transcription/SpeakerEditor', () => ({
  SpeakerEditor: () => <div data-testid="speaker-editor">Speakers</div>,
}))

vi.mock('@/components/media/AudioAnalysisCard', () => ({
  AudioAnalysisCard: () => <div data-testid="audio-analysis">Audio integrity</div>,
}))

vi.mock('./BriefingPane', () => ({
  BriefingPane: ({
    activeLens,
    onActiveLensChange,
    onCitationSeek,
    hideHeading,
    speakers,
    onOpenSpeakers,
  }: {
    activeLens?: string
    onActiveLensChange?: (type: string) => void
    onCitationSeek?: (time: number) => void
    hideHeading?: boolean
    speakers?: { utterances: unknown[]; speakerMap?: Record<string, string> }
    onOpenSpeakers?: () => void
  }) => (
    <section
      id="briefing"
      data-testid="briefing-band"
      data-hide-heading={String(Boolean(hideHeading))}
      aria-label="Briefing"
    >
      <span data-testid="briefing-active-lens">{activeLens}</span>
      <button type="button" onClick={() => onActiveLensChange?.('q_and_a')}>
        Pick Q&amp;A
      </button>
      <button type="button" onClick={() => onCitationSeek?.(4)}>
        Cite 00:04
      </button>
      <span data-testid="briefing-speakers">
        {speakers?.utterances.length} turns, {Object.values(speakers?.speakerMap ?? {}).join(', ')}
      </span>
      <button type="button" onClick={() => onOpenSpeakers?.()}>
        Confirm names
      </button>
    </section>
  ),
}))

/** Below `lg`: the reader's media query stops matching. jsdom has no
 *  matchMedia at all, which the reader reads as a wide screen. */
function narrowScreen() {
  window.matchMedia = vi.fn((query: string) => ({
    matches: false,
    media: query,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  })) as unknown as typeof window.matchMedia
}

/** From `lg` to just under `xl` (a 1024–1279 px laptop): the transcript has
 *  its own scroll box, but the briefings are a tab, not a rail. */
function laptopScreen() {
  window.matchMedia = vi.fn((query: string) => ({
    matches: query.includes('1024px'),
    media: query,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  })) as unknown as typeof window.matchMedia
}

const utterances: Utterance[] = [
  {
    id: 1,
    speaker: 0,
    language: 'id',
    start: 0,
    end: 3.5,
    text: 'Hello, welcome to the meeting.',
    confidence: 0.95,
    words: [],
  },
  {
    id: 2,
    speaker: 1,
    language: 'id',
    start: 3.5,
    end: 7,
    text: 'Thank you for having me.',
    confidence: 0.9,
    words: [],
  },
]

function makeSession(overrides: Partial<SessionView> = {}): SessionView {
  return {
    source: 'media',
    id: 'tx-1',
    transcriptionId: 'tx-1',
    mediaId: 'media-1',
    status: 'completed',
    title: 'Board meeting',
    titlePlaceholder: 'board-meeting.mp3',
    description: 'Quarterly review',
    languages: ['id', 'en'],
    durationSeconds: 125,
    wordCount: 320,
    speakerCount: 2,
    createdAt: '2026-08-01T10:00:00Z',
    utterances,
    speakerMap: { '0': 'Alice', '1': 'Bob' },
    audio: {
      streamUrl: 'https://example.com/audio.mp3',
      isLoading: false,
      state: 'available',
      onError: vi.fn(),
    },
    lenses: [
      { type: 'general' },
      { type: 'key_points' },
      { type: 'action_items' },
      { type: 'q_and_a' },
    ],
    briefing: {
      generateType: vi.fn(),
      generateTypeError: null,
      generateAll: vi.fn(),
      isGeneratingAll: false,
      error: null,
      regenerate: vi.fn(),
      regenerateError: null,
    },
    can: {
      editTitle: true,
      editDescription: true,
      delete: true,
      export: true,
      downloadAudio: true,
      retranscribe: false,
      speakers: true,
      briefings: true,
    },
    actions: {
      saveTitle: vi.fn(),
      saveDescription: vi.fn(),
      delete: vi.fn(),
      isDeleting: false,
    },
    isLoading: false,
    isError: false,
    refetch: vi.fn(),
    ...overrides,
  }
}

const briefingBand = () => screen.getByTestId('briefing-band')
const queryBriefingBand = () => screen.queryByTestId('briefing-band')
const activeLens = () => screen.getByTestId('briefing-active-lens').textContent

/** Reads back what the page wrote to the URL. */
function SearchProbe() {
  const { search } = useLocation()
  return <span data-testid="search">{search}</span>
}

const search = () => screen.getByTestId('search').textContent
const openTab = () => screen.getByRole('tab', { selected: true }).textContent

function reader(session: SessionView, entry = '/sessions/tx-1') {
  return (
    <MemoryRouter initialEntries={[entry]}>
      <SessionReaderPage session={session} />
      <SearchProbe />
    </MemoryRouter>
  )
}

function renderReader(session: SessionView, entry = '/sessions/tx-1') {
  return render(reader(session, entry))
}

describe('SessionReaderPage', () => {
  beforeEach(() => {
    mockPreferences.mockReturnValue({ data: undefined })
    Element.prototype.scrollTo = vi.fn()
    Element.prototype.scrollIntoView = vi.fn()
  })

  afterEach(() => {
    // `narrowScreen` installs one; jsdom itself has none.
    Reflect.deleteProperty(window, 'matchMedia')
  })

  describe('shell states', () => {
    it('renders a loading state', () => {
      renderReader(makeSession({ isLoading: true }))
      expect(screen.getByRole('status')).toHaveTextContent('Loading transcription')
      expect(screen.queryByText('Board meeting')).not.toBeInTheDocument()
    })

    it('renders a not-found state with a retry', async () => {
      const session = makeSession({ isError: true })
      renderReader(session)

      expect(screen.getByText('Transcription not found or failed to load.')).toBeInTheDocument()

      const user = userEvent.setup()
      await user.click(screen.getByRole('button', { name: 'Try again' }))
      expect(session.refetch).toHaveBeenCalled()
    })

    it('renders the processing state instead of the workspace', () => {
      renderReader(makeSession({ status: 'submitted', utterances: [] }))
      expect(screen.getByText('Processing transcription...')).toBeInTheDocument()
      expect(screen.queryByTestId('transcript-scroll-container')).not.toBeInTheDocument()
      expect(queryBriefingBand()).not.toBeInTheDocument()
      expect(screen.queryByTestId('reader-player')).not.toBeInTheDocument()
    })

    it('renders the failure message and keeps the header', () => {
      renderReader(
        makeSession({ status: 'failed', errorMessage: 'Provider rejected the audio', utterances: [] }),
      )
      expect(screen.getByText('Provider rejected the audio')).toBeInTheDocument()
      expect(screen.getByText('Board meeting')).toBeInTheDocument()
      expect(screen.queryByTestId('transcript-scroll-container')).not.toBeInTheDocument()
    })
  })

  describe('skip links', () => {
    it('skips to the player, landing on its play button', async () => {
      renderReader(makeSession())
      const user = userEvent.setup()
      await user.click(screen.getByRole('link', { name: 'Skip to player' }))
      expect(screen.getByRole('button', { name: 'Play' })).toHaveFocus()
    })

    it('skips to the briefings rail from xl', async () => {
      renderReader(makeSession())
      await userEvent.setup().click(screen.getByRole('link', { name: 'Skip to summaries' }))
      const target = document.getElementById('reader-briefings')
      expect(target).toHaveFocus()
      expect(target).toContainElement(briefingBand())
    })

    it('opens the Briefings tab first below xl', async () => {
      narrowScreen()
      renderReader(makeSession())
      await userEvent.setup().click(screen.getByRole('link', { name: 'Skip to summaries' }))
      expect(openTab()).toBe('Summaries')
      await waitFor(() => expect(document.getElementById('reader-briefings')).toHaveFocus())
    })

    it('offers no briefings link for a session without briefings', () => {
      const session = makeSession()
      renderReader({ ...session, can: { ...session.can, briefings: false } })
      expect(screen.getByRole('link', { name: 'Skip to player' })).toBeInTheDocument()
      expect(screen.queryByRole('link', { name: 'Skip to summaries' })).not.toBeInTheDocument()
    })

    it('comes before the header in the tab order', () => {
      renderReader(makeSession())
      const skip = screen.getByRole('link', { name: 'Skip to player' })
      const back = screen.getByRole('link', { name: 'Back to library' })
      expect(skip.compareDocumentPosition(back) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    })
  })

  describe('composition', () => {
    it("hands the briefings the transcript's speakers and a way to the Speakers tab", async () => {
      renderReader(makeSession())
      expect(screen.getByTestId('briefing-speakers')).toHaveTextContent(/^2 turns/)
      await userEvent.setup().click(screen.getByRole('button', { name: 'Confirm names' }))
      expect(openTab()).toBe('Speakers')
    })

    // The Briefings tab already says "Briefings"; the pane's own heading
    // under it repeated the word.
    it('hides the pane heading in the Briefings tab and keeps it in the rail', async () => {
      const { unmount } = renderReader(makeSession())
      expect(briefingBand()).toHaveAttribute('data-hide-heading', 'false')
      unmount()

      narrowScreen()
      renderReader(makeSession())
      await userEvent.setup().click(screen.getByRole('tab', { name: 'Summaries' }))
      expect(briefingBand()).toHaveAttribute('data-hide-heading', 'true')
    })

    it('lays out header, transcript, briefings rail and the docked player', () => {
      renderReader(makeSession())

      expect(screen.getByTestId('reader-meta')).toBeInTheDocument()
      expect(screen.getByTestId('reader-player')).toBeInTheDocument()
      expect(screen.getByTestId('transcript-scroll-container')).toBeInTheDocument()
      expect(openTab()).toBe('Transcript')
      // From `xl` the briefings sit in a rail beside the tabs, not in one.
      expect(screen.getByRole('complementary', { name: 'Summaries' })).toContainElement(briefingBand())
      expect(screen.getByRole('tabpanel', { name: 'Transcript' })).not.toContainElement(briefingBand())
      expect(screen.queryByRole('tab', { name: 'Summaries' })).not.toBeInTheDocument()
    })

    it('gives phones a Briefings tab instead of the rail', async () => {
      narrowScreen()
      renderReader(makeSession())

      expect(screen.getAllByRole('tab').map((tab) => tab.textContent)).toEqual([
        'Transcript',
        'Summaries',
        'Speakers',
        'Details',
      ])
      expect(queryBriefingBand()).not.toBeInTheDocument()

      await userEvent.setup().click(screen.getByRole('tab', { name: 'Summaries' }))
      expect(briefingBand()).toBeInTheDocument()
    })

    it('withholds the briefing band when briefings are not permitted', () => {
      const session = makeSession()
      renderReader({ ...session, can: { ...session.can, briefings: false } })

      expect(screen.getByTestId('transcript-scroll-container')).toBeInTheDocument()
      expect(queryBriefingBand()).not.toBeInTheDocument()
    })

    it('puts the speaker editor on Speakers and export and the forensics on Details', async () => {
      renderReader(
        makeSession({
          forensics: { analysis: { checks: [], trust: 'high' } as never, fileHash: 'abc' },
        }),
      )
      const user = userEvent.setup()

      await user.click(screen.getByRole('tab', { name: 'Speakers' }))
      expect(screen.getByTestId('speaker-editor')).toBeInTheDocument()

      await user.click(screen.getByRole('tab', { name: 'Details' }))
      expect(screen.getByTestId('reader-export')).toBeInTheDocument()
      expect(screen.getByTestId('audio-analysis')).toBeInTheDocument()
    })
  })

  describe('audio', () => {
    it('docks one player along the bottom when audio is available', () => {
      renderReader(makeSession())
      const dock = screen.getByTestId('reader-player')
      expect(dock).toHaveAccessibleName('Audio player')
      expect(dock).toHaveClass('sticky', 'bottom-0', 'bg-card', 'border-t')
      expect(within(dock).getByRole('button', { name: 'Play' })).toBeInTheDocument()
      expect(screen.getAllByRole('button', { name: 'Play' })).toHaveLength(1)
      expect(document.querySelectorAll('audio')).toHaveLength(1)
    })

    // One element for the whole page: a tab that unmounted it would stop the
    // audio the moment the reader opened Speakers to name someone.
    it('keeps the player on every tab', async () => {
      renderReader(makeSession())
      const user = userEvent.setup()
      for (const name of ['Speakers', 'Details', 'Transcript']) {
        await user.click(screen.getByRole('tab', { name }))
        expect(screen.getByTestId('reader-player')).toBeInTheDocument()
      }
    })

    it('explains a pending scan instead of rendering a card', () => {
      const session = makeSession()
      renderReader({
        ...session,
        audio: { ...session.audio, streamUrl: null, state: 'scan_pending' },
      })

      expect(screen.queryByTestId('reader-player')).not.toBeInTheDocument()
      expect(screen.getByText(/This file is undergoing a security scan/)).toBeInTheDocument()
    })

    it('explains deleted audio', () => {
      const session = makeSession()
      renderReader({ ...session, audio: { ...session.audio, streamUrl: null, state: 'deleted' } })
      expect(
        screen.getByText(/Audio was deleted under your live recording retention policy/),
      ).toBeInTheDocument()
    })

    it('offers a retry only for a failed stream', async () => {
      const retry = vi.fn()
      const session = makeSession()
      renderReader({
        ...session,
        audio: { ...session.audio, streamUrl: null, state: 'failed', retry },
      })

      const user = userEvent.setup()
      await user.click(screen.getByRole('button', { name: 'Try again' }))
      expect(retry).toHaveBeenCalled()
    })

    it('draws no player while the stream URL is withheld', () => {
      const session = makeSession()
      renderReader({ ...session, audio: { ...session.audio, streamUrl: null, isLoading: false } })
      expect(screen.queryByTestId('reader-player')).not.toBeInTheDocument()
      expect(screen.queryByRole('button', { name: 'Play' })).not.toBeInTheDocument()
    })
  })

  describe('briefing lens', () => {
    it('opens the general lens by default', () => {
      renderReader(makeSession())
      expect(activeLens()).toBe('general')
    })

    it('opens the lens a ?lens= deep link names', () => {
      renderReader(makeSession(), '/sessions/tx-1?lens=action_items')
      expect(activeLens()).toBe('action_items')
    })

    it('ignores a lens param that names no real briefing type', () => {
      renderReader(makeSession(), '/sessions/tx-1?lens=not_a_lens')
      expect(activeLens()).toBe('general')
    })

    it('opens the first ready lens when the URL names none', () => {
      renderReader(
        makeSession({
          lenses: [
            { type: 'general' },
            { type: 'key_points', summaryId: 's-2', status: 'completed' },
            { type: 'action_items' },
            { type: 'q_and_a' },
          ],
        }),
      )
      expect(activeLens()).toBe('key_points')
    })

    it('falls back to the preferred lens when nothing is ready', () => {
      mockPreferences.mockReturnValue({
        data: { playback_speed: 1, default_summary_type: 'action_items' },
      })
      renderReader(makeSession())
      expect(activeLens()).toBe('action_items')
    })

    // Auto-briefings complete in whatever order the workers finish them. Once
    // the tab has been decided, one finishing later must not move it out from
    // under a reader who is already reading.
    it('does not move the open tab as later briefings complete', () => {
      const { rerender } = renderReader(makeSession())
      expect(activeLens()).toBe('general')

      rerender(
        reader(
          makeSession({
            lenses: [
              { type: 'general' },
              { type: 'key_points' },
              { type: 'action_items', summaryId: 's-3', status: 'completed' },
              { type: 'q_and_a' },
            ],
          }),
        ),
      )
      expect(activeLens()).toBe('general')
    })

    // The saved default and the briefing list are separate requests. Answering
    // as each lands walks the tab through two wrong answers on the way to the
    // right one, under a reader who has already started reading.
    it('waits for both the preference and the briefing list before it opens one', () => {
      mockPreferences.mockReturnValue({ data: undefined, isLoading: true })
      const { rerender } = renderReader(makeSession({ lensesReady: false }))
      expect(activeLens()).toBe('general')

      // The preference lands first; the briefing list still has not.
      mockPreferences.mockReturnValue({
        data: { playback_speed: 1, default_summary_type: 'action_items' },
      })
      rerender(reader(makeSession({ lensesReady: false })))
      expect(activeLens()).toBe('general')

      // Both settled: one answer, and the completed briefing outranks the
      // preference.
      rerender(
        reader(
          makeSession({
            lensesReady: true,
            lenses: [
              { type: 'general' },
              { type: 'key_points', summaryId: 's-2', status: 'completed' },
              { type: 'action_items' },
              { type: 'q_and_a' },
            ],
          }),
        ),
      )
      expect(activeLens()).toBe('key_points')

      // A preference that arrives (or refetches) afterwards cannot move it.
      mockPreferences.mockReturnValue({
        data: { playback_speed: 1, default_summary_type: 'q_and_a' },
      })
      rerender(reader(makeSession({ lensesReady: true })))
      expect(activeLens()).toBe('key_points')
    })

    it("keeps the reader's own tab when a later briefing completes", async () => {
      const { rerender } = renderReader(makeSession())
      const user = userEvent.setup()
      await user.click(screen.getByRole('button', { name: 'Pick Q&A' }))
      expect(activeLens()).toBe('q_and_a')

      rerender(
        reader(
          makeSession({
            lenses: [
              { type: 'general', summaryId: 's-1', status: 'completed' },
              { type: 'key_points' },
              { type: 'action_items' },
              { type: 'q_and_a' },
            ],
          }),
        ),
      )

      expect(activeLens()).toBe('q_and_a')
    })

    it("lets the pane's own tab choice win afterwards", async () => {
      renderReader(makeSession(), '/sessions/tx-1?lens=general')
      const user = userEvent.setup()

      await user.click(screen.getByRole('button', { name: 'Pick Q&A' }))

      expect(activeLens()).toBe('q_and_a')
    })

    // The page writes `?lens=` back on its own, so it cannot also mean "open
    // the briefings": every refresh on a phone would land there.
    it('preselects the lens a ?lens= link names without leaving the transcript', () => {
      narrowScreen()
      renderReader(makeSession(), '/sessions/tx-1?lens=key_points')
      expect(openTab()).toBe('Transcript')
      expect(Element.prototype.scrollIntoView).not.toHaveBeenCalled()
    })

    it('does not scroll when no lens was named', () => {
      renderReader(makeSession())
      expect(Element.prototype.scrollIntoView).not.toHaveBeenCalled()
    })
  })

  describe('the lens in the URL', () => {
    // Refresh and bookmark have to come back to the briefing being read.
    it('writes the open lens back to the URL when the reader picks a tab', async () => {
      renderReader(makeSession())
      const user = userEvent.setup()

      await user.click(screen.getByRole('button', { name: 'Pick Q&A' }))

      expect(search()).toBe('?lens=q_and_a')
    })

    it('writes the lens it resolved on its own', () => {
      renderReader(
        makeSession({
          lenses: [
            { type: 'general' },
            { type: 'key_points', summaryId: 's-2', status: 'completed' },
            { type: 'action_items' },
            { type: 'q_and_a' },
          ],
        }),
      )
      expect(search()).toBe('?lens=key_points')
    })

    it('keeps the rest of the query string', async () => {
      renderReader(makeSession(), '/sessions/tx-1?tab=notes')
      const user = userEvent.setup()

      await user.click(screen.getByRole('button', { name: 'Pick Q&A' }))

      expect(search()).toBe('?tab=notes&lens=q_and_a')
    })

    // The write-back looks exactly like a deep link. If the scroll effect read
    // it as one, picking a tab would yank the page down to the briefing band.
    it('does not scroll to the band when it writes the lens itself', async () => {
      renderReader(makeSession())
      const user = userEvent.setup()

      await user.click(screen.getByRole('button', { name: 'Pick Q&A' }))

      expect(Element.prototype.scrollIntoView).not.toHaveBeenCalled()
    })
  })

  describe('deep links and the Export button', () => {
    it('opens Details at the export panel for #export', () => {
      renderReader(makeSession(), '/sessions/tx-1#export')
      expect(openTab()).toBe('Details')
      expect(screen.getByTestId('reader-export')).toBeInTheDocument()
      expect(Element.prototype.scrollIntoView).toHaveBeenCalledTimes(1)
      expect(vi.mocked(Element.prototype.scrollIntoView).mock.contexts[0]).toHaveAttribute('id', 'export')
    })

    it('opens the Briefings tab for #briefings below xl, on a laptop too', () => {
      laptopScreen()
      renderReader(makeSession(), '/sessions/tx-1?lens=key_points#briefings')
      expect(openTab()).toBe('Summaries')
      expect(screen.getAllByRole('tab').map((tab) => tab.textContent)).toContain('Summaries')
      expect(activeLens()).toBe('key_points')
    })

    it('opens the Briefings tab for #briefings below lg', () => {
      narrowScreen()
      renderReader(makeSession(), '/sessions/tx-1?lens=key_points#briefings')
      expect(openTab()).toBe('Summaries')
      expect(activeLens()).toBe('key_points')
    })

    it('stays on the transcript, with the rail in view, for #briefings from xl', () => {
      renderReader(makeSession(), '/sessions/tx-1?lens=key_points#briefings')
      expect(openTab()).toBe('Transcript')
      expect(briefingBand()).toBeInTheDocument()
      expect(activeLens()).toBe('key_points')
    })

    it('opens Speakers for #speakers, and ignores it for a session with none', () => {
      const { unmount } = renderReader(makeSession(), '/sessions/tx-1#speakers')
      expect(openTab()).toBe('Speakers')
      unmount()

      renderReader(makeSession({ speakerCount: 0 }), '/sessions/tx-1#speakers')
      expect(openTab()).toBe('Transcript')
    })

    it('opens Details from the Export button and brings the panel on screen', async () => {
      renderReader(makeSession())
      await userEvent.setup().click(screen.getByRole('button', { name: 'Export' }))

      expect(openTab()).toBe('Details')
      await waitFor(() => {
        const { contexts } = vi.mocked(Element.prototype.scrollIntoView).mock
        expect(contexts[contexts.length - 1]).toHaveAttribute('id', 'export')
      })
    })

    it('offers no Export button when nothing may be exported', () => {
      const base = makeSession()
      renderReader({ ...base, can: { ...base.can, export: false, downloadAudio: false } })
      expect(screen.queryByRole('button', { name: 'Export' })).not.toBeInTheDocument()
    })

    // Below `xl` the citation was clicked on the Briefings tab: the turn it
    // lands on has to be on screen, so the transcript opens first.
    it('opens the transcript when a citation is followed from the Briefings tab', async () => {
      narrowScreen()
      renderReader(makeSession())
      const user = userEvent.setup()

      await user.click(screen.getByRole('tab', { name: 'Summaries' }))
      await user.click(screen.getByRole('button', { name: 'Cite 00:04' }))

      expect(openTab()).toBe('Transcript')
    })
  })

  describe('a session without a workspace', () => {
    // The hash and the integrity checks describe the uploaded file, not the
    // transcript: a failed transcription is exactly when someone wants them.
    it('still shows audio integrity for a failed transcription', () => {
      renderReader(
        makeSession({
          status: 'failed',
          errorMessage: 'Provider rejected the audio',
          utterances: [],
          forensics: { analysis: { checks: [], trust: 'high' } as never, fileHash: 'abc' },
        }),
      )

      expect(screen.getByText('Provider rejected the audio')).toBeInTheDocument()
      expect(screen.queryByTestId('transcript-scroll-container')).not.toBeInTheDocument()
      expect(screen.getByTestId('audio-analysis')).toBeInTheDocument()
    })

    it('still shows audio integrity while the transcription is running', () => {
      renderReader(
        makeSession({
          status: 'processing',
          utterances: [],
          forensics: { analysis: { checks: [], trust: 'high' } as never, fileHash: 'abc' },
        }),
      )
      expect(screen.getByTestId('audio-analysis')).toBeInTheDocument()
    })

    it('shows nothing extra when the session has no forensics', () => {
      renderReader(makeSession({ status: 'failed', utterances: [], speakerCount: 0 }))
      expect(screen.queryByTestId('audio-analysis')).not.toBeInTheDocument()
      expect(screen.queryByTestId('speaker-editor')).not.toBeInTheDocument()
    })
  })

  describe('moving between sessions', () => {
    // Reader to reader reuses this component: every piece of reading state
    // belongs to the session it was set on.
    it('resets the find query when a different session arrives', async () => {
      const { rerender } = renderReader(makeSession())
      const user = userEvent.setup()

      const find = screen.getByRole('textbox', { name: 'Find in transcript' })
      await user.type(find, 'agenda')
      expect(find).toHaveValue('agenda')

      rerender(reader(makeSession({ id: 'tx-2', transcriptionId: 'tx-2' })))

      expect(screen.getByRole('textbox', { name: 'Find in transcript' })).toHaveValue('')
    })

    it('resets the follow switch when a different session arrives', async () => {
      const { rerender } = renderReader(makeSession())
      const user = userEvent.setup()

      await user.click(screen.getByRole('switch', { name: 'Follow playback' }))
      expect(screen.getByRole('switch', { name: 'Follow playback' })).not.toBeChecked()

      rerender(reader(makeSession({ id: 'tx-2', transcriptionId: 'tx-2' })))

      expect(screen.getByRole('switch', { name: 'Follow playback' })).toBeChecked()
    })
  })

  describe('dialogs', () => {
    it('opens the delete dialog from the More menu', async () => {
      const session = makeSession()
      renderReader(session)
      const user = userEvent.setup()

      await user.click(screen.getByRole('button', { name: 'More actions' }))
      await user.click(screen.getByRole('menuitem', { name: 'Delete' }))

      expect(screen.getByRole('alertdialog')).toBeInTheDocument()
    })
  })
})

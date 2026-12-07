import { useState } from 'react'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { ReaderWorkspace } from './ReaderWorkspace'
import type { ReaderTab } from './reader-tabs'
import type { SessionView } from './session-view'
import type { Utterance } from '@/types/transcription'

// A stand-in for the viewer (plan C1): it reports matches the way the real one
// does and exposes the two contract props, so this suite tests the toolbar's
// wiring rather than the transcript's rendering.
vi.mock('@/components/transcription/TranscriptViewer', async () => {
  const { useEffect } = await import('react')
  return {
    TranscriptViewer: ({
      utterances,
      searchQuery,
      activeMatch,
      following,
      onMatchesChange,
      onFollowingChange,
      paused,
    }: {
      utterances: Utterance[]
      searchQuery?: string
      activeMatch?: number
      following?: boolean
      onMatchesChange?: (matches: number[]) => void
      onFollowingChange?: (following: boolean) => void
      paused?: boolean
    }) => {
      const needle = (searchQuery ?? '').trim().toLowerCase()
      const matches = needle
        ? utterances.flatMap((u, i) => (u.text.toLowerCase().includes(needle) ? [i] : []))
        : []
      const signature = matches.join(',')
      useEffect(() => {
        onMatchesChange?.(signature === '' ? [] : signature.split(',').map(Number))
      }, [signature, onMatchesChange])
      return (
        <div data-testid="transcript-scroll-container" data-paused={String(paused)}>
          <span data-testid="viewer-following">{String(following)}</span>
          <span data-testid="viewer-active-match">{activeMatch}</span>
          <button type="button" onClick={() => onFollowingChange?.(false)}>
            Release follow
          </button>
        </div>
      )
    },
  }
})

vi.mock('@/components/transcription/SpeakerEditor', () => ({
  SpeakerEditor: () => <div data-testid="speaker-editor">Speakers</div>,
}))

vi.mock('@/components/media/AudioAnalysisCard', () => ({
  AudioAnalysisCard: () => <div data-testid="audio-analysis">Audio integrity</div>,
}))

vi.mock('./ExportPanel', () => ({
  ExportPanel: () => <div data-testid="reader-export">Export</div>,
}))

const utterances: Utterance[] = [
  { id: 1, speaker: 0, language: 'id', start: 0, end: 3, text: 'Hello, welcome to the meeting.', confidence: 0.9, words: [] },
  { id: 2, speaker: 1, language: 'id', start: 3, end: 6, text: 'Thank you for having me.', confidence: 0.9, words: [] },
  { id: 3, speaker: 0, language: 'id', start: 6, end: 9, text: 'Let us discuss the agenda.', confidence: 0.9, words: [] },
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
    description: '',
    languages: [],
    durationSeconds: 60,
    wordCount: 10,
    speakerCount: 2,
    createdAt: '2026-08-01T10:00:00Z',
    utterances,
    audio: { streamUrl: null, isLoading: false, state: 'unavailable', onError: vi.fn() },
    lenses: [{ type: 'general' }],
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
    actions: { saveTitle: vi.fn(), saveDescription: vi.fn() },
    isLoading: false,
    isError: false,
    refetch: vi.fn(),
    ...overrides,
  }
}

/** The page owns the open tab; this stands in for it. */
function Harness({
  session,
  initialTab = 'transcript',
  isWide = true,
  withBriefings = true,
}: {
  session: SessionView
  initialTab?: ReaderTab
  isWide?: boolean
  withBriefings?: boolean
}) {
  const [tab, setTab] = useState<ReaderTab>(initialTab)
  return (
    <ReaderWorkspace
      session={session}
      currentTime={0}
      onSeek={vi.fn()}
      bapEligible={false}
      tab={tab}
      onTabChange={setTab}
      isWide={isWide}
      briefings={withBriefings ? <section data-testid="briefing-band">Briefings</section> : undefined}
    />
  )
}

function renderWorkspace(
  session: SessionView,
  options: { initialTab?: ReaderTab; isWide?: boolean; withBriefings?: boolean } = {},
) {
  return render(<Harness session={session} {...options} />)
}

const tabNames = () => screen.getAllByRole('tab').map((tab) => tab.textContent)

const followSwitch = () => screen.getByRole('switch', { name: 'Follow playback' })
const findField = () => screen.getByRole('textbox', { name: 'Find in transcript' })

describe('ReaderWorkspace', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  describe('tabs', () => {
    it('opens on the transcript, with Speakers and Details beside it', () => {
      renderWorkspace(makeSession())
      expect(tabNames()).toEqual(['Transcript', 'Speakers', 'Details'])
      expect(screen.getByRole('tab', { name: 'Transcript' })).toHaveAttribute('aria-selected', 'true')
      expect(screen.getByRole('tablist', { name: 'Sections' })).toBeInTheDocument()
    })

    it('draws the open tab in ink with an ink underline and the rest quiet', () => {
      renderWorkspace(makeSession())
      const open = screen.getByRole('tab', { name: 'Transcript' })
      expect(open).toHaveClass(
        'border-b-2',
        'data-[state=active]:border-foreground',
        'data-[state=active]:text-foreground',
      )
      expect(screen.getByRole('tab', { name: 'Details' })).toHaveClass('text-ink-faint')
    })

    it('puts the briefings in a rail beside the transcript from xl', () => {
      renderWorkspace(makeSession())
      const rail = screen.getByRole('complementary', { name: 'Summaries' })
      expect(rail).toContainElement(screen.getByTestId('briefing-band'))
      expect(rail).toHaveClass('border-l', 'bg-card', 'overflow-y-auto')
      expect(tabNames()).not.toContain('Summaries')
    })

    // The rail used to live inside the Transcript tab, so Speakers and Details
    // dropped it and the layout jumped between tabs.
    it('keeps the rail beside every tab from xl', async () => {
      renderWorkspace(makeSession())
      const user = userEvent.setup()
      for (const name of ['Speakers', 'Details', 'Transcript']) {
        await user.click(screen.getByRole('tab', { name }))
        expect(screen.getByRole('complementary', { name: 'Summaries' })).toContainElement(
          screen.getByTestId('briefing-band'),
        )
      }
    })

    it('gives the briefings a skip-link target in the rail and in their tab', async () => {
      const { unmount } = renderWorkspace(makeSession())
      expect(document.getElementById('reader-briefings')).toContainElement(screen.getByTestId('briefing-band'))
      expect(document.getElementById('reader-briefings')).toHaveAttribute('tabindex', '-1')
      unmount()

      renderWorkspace(makeSession(), { isWide: false })
      await userEvent.setup().click(screen.getByRole('tab', { name: 'Summaries' }))
      expect(document.getElementById('reader-briefings')).toContainElement(screen.getByTestId('briefing-band'))
    })

    it('makes the briefings a tab of their own below xl', async () => {
      renderWorkspace(makeSession(), { isWide: false })
      expect(tabNames()).toEqual(['Transcript', 'Summaries', 'Speakers', 'Details'])
      expect(screen.queryByTestId('briefing-band')).not.toBeInTheDocument()

      await userEvent.setup().click(screen.getByRole('tab', { name: 'Summaries' }))
      expect(screen.getByRole('tabpanel', { name: 'Summaries' })).toContainElement(
        screen.getByTestId('briefing-band'),
      )
    })

    it('offers no Briefings at all for a session without them', () => {
      renderWorkspace(makeSession(), { isWide: false, withBriefings: false })
      expect(tabNames()).toEqual(['Transcript', 'Speakers', 'Details'])
    })

    it('keeps the transcript mounted, and paused, while another tab is open', async () => {
      renderWorkspace(makeSession())
      expect(screen.getByTestId('transcript-scroll-container')).toHaveAttribute('data-paused', 'false')

      await userEvent.setup().click(screen.getByRole('tab', { name: 'Details' }))

      const viewer = screen.getByTestId('transcript-scroll-container')
      expect(viewer).toHaveAttribute('data-paused', 'true')
      expect(viewer.closest('[role="tabpanel"]')).toHaveAttribute('hidden')
    })

    it('moves between tabs with the arrow keys', async () => {
      renderWorkspace(makeSession())
      const user = userEvent.setup()
      await user.click(screen.getByRole('tab', { name: 'Transcript' }))
      await user.keyboard('{ArrowRight}')
      expect(screen.getByRole('tab', { name: 'Speakers' })).toHaveAttribute('aria-selected', 'true')
    })

    it('shows the speaker editor on the Speakers tab', async () => {
      renderWorkspace(makeSession())
      expect(screen.queryByTestId('speaker-editor')).not.toBeInTheDocument()
      await userEvent.setup().click(screen.getByRole('tab', { name: 'Speakers' }))
      expect(screen.getByTestId('speaker-editor')).toBeInTheDocument()
    })

    it('puts export, the file facts and provenance on Details, in that order', () => {
      renderWorkspace(
        makeSession({
          forensics: { analysis: { checks: [], trust: 'high' } as never, fileHash: 'abc' },
        }),
        { initialTab: 'details' },
      )
      const order = ['reader-export', 'reader-file-facts', 'audio-analysis'].map((id) =>
        screen.getByTestId(id),
      )
      for (let i = 1; i < order.length; i++) {
        expect(
          order[i - 1]!.compareDocumentPosition(order[i]!) & Node.DOCUMENT_POSITION_FOLLOWING,
        ).toBeTruthy()
      }
      expect(screen.getByTestId('reader-export').closest('#export')).not.toBeNull()
    })

    it('gives the transcript the id a link lands on', () => {
      renderWorkspace(makeSession())
      expect(screen.getByTestId('transcript-scroll-container').closest('#transcript')).not.toBeNull()
    })

    it('withholds the Speakers tab when the capability is off', () => {
      const base = makeSession()
      renderWorkspace({ ...base, can: { ...base.can, speakers: false } })
      expect(tabNames()).toEqual(['Transcript', 'Details'])
    })

    it('withholds the export panel when nothing may be exported', () => {
      const base = makeSession()
      renderWorkspace(
        { ...base, can: { ...base.can, export: false, downloadAudio: false } },
        { initialTab: 'details' },
      )
      expect(screen.queryByTestId('reader-export')).not.toBeInTheDocument()
      expect(screen.getByTestId('reader-file-facts')).toBeInTheDocument()
    })
  })

  describe('follow playback', () => {
    it('starts on and passes the state down', () => {
      renderWorkspace(makeSession())
      expect(followSwitch()).toBeChecked()
      expect(screen.getByTestId('viewer-following')).toHaveTextContent('true')
    })

    it('releases follow from the switch', async () => {
      renderWorkspace(makeSession())
      const user = userEvent.setup()

      await user.click(followSwitch())

      expect(followSwitch()).not.toBeChecked()
      expect(screen.getByTestId('viewer-following')).toHaveTextContent('false')
    })

    it('follows the viewer when the reader scrolls away from playback', async () => {
      renderWorkspace(makeSession())
      const user = userEvent.setup()

      await user.click(screen.getByRole('button', { name: 'Release follow' }))

      expect(followSwitch()).not.toBeChecked()
    })

    it('is reachable by its label', async () => {
      renderWorkspace(makeSession())
      const user = userEvent.setup()

      await user.click(screen.getByText('Follow playback'))
      expect(followSwitch()).not.toBeChecked()
    })
  })

  describe('find in transcript', () => {
    it('reports the match count', async () => {
      renderWorkspace(makeSession())
      const user = userEvent.setup()

      await user.type(findField(), 'the')

      expect(screen.getByTestId('reader-find-count')).toHaveTextContent('1 of 2')
    })

    it('goes to the first match on the first Enter, then steps and wraps', async () => {
      renderWorkspace(makeSession())
      const user = userEvent.setup()

      await user.type(findField(), 'the')
      expect(screen.getByTestId('viewer-active-match')).toHaveTextContent('-1')

      await user.type(findField(), '{Enter}')
      expect(screen.getByTestId('reader-find-count')).toHaveTextContent('1 of 2')
      expect(screen.getByTestId('viewer-active-match')).toHaveTextContent('0')

      await user.type(findField(), '{Enter}')
      expect(screen.getByTestId('reader-find-count')).toHaveTextContent('2 of 2')
      expect(screen.getByTestId('viewer-active-match')).toHaveTextContent('1')

      await user.type(findField(), '{Enter}')
      expect(screen.getByTestId('reader-find-count')).toHaveTextContent('1 of 2')
    })

    // Below `lg` the page is the one scroll: without this the Next button left
    // the screen on the second step (y 714, 104, -163, -324 at 375x812).
    it('pins the find row under the phone bar, opaque, with 44 px buttons on phones', async () => {
      renderWorkspace(makeSession())
      const user = userEvent.setup()
      await user.type(findField(), 'the')

      const row = screen.getByTestId('reader-find-count').closest('[data-reader-find]')
      expect(row).toHaveClass('sticky', 'top-[var(--app-header-h)]', 'z-10', 'bg-background', 'lg:static')
      expect(screen.getByRole('button', { name: 'Next match' })).toHaveClass('h-11', 'w-11', 'sm:h-7', 'sm:w-7')
    })

    it('steps backward on Shift+Enter', async () => {
      renderWorkspace(makeSession())
      const user = userEvent.setup()

      await user.type(findField(), 'the')
      await user.type(findField(), '{Shift>}{Enter}{/Shift}')

      expect(screen.getByTestId('reader-find-count')).toHaveTextContent('2 of 2')
    })

    it('clears the query on Escape', async () => {
      renderWorkspace(makeSession())
      const user = userEvent.setup()

      await user.type(findField(), 'the')
      await user.type(findField(), '{Escape}')

      expect(findField()).toHaveValue('')
      expect(screen.queryByTestId('reader-find-count')).not.toBeInTheDocument()
    })

    // ja/zh/ko input composes candidates in the field itself: Enter commits the
    // candidate and Escape cancels it. Acting on either would step or clear the
    // search out from under a user who was still typing a word.
    it('ignores Enter and Escape while an IME candidate is composing', async () => {
      renderWorkspace(makeSession())
      const user = userEvent.setup()

      await user.type(findField(), 'the')
      expect(screen.getByTestId('reader-find-count')).toHaveTextContent('1 of 2')

      fireEvent.keyDown(findField(), { key: 'Enter', isComposing: true })
      expect(screen.getByTestId('reader-find-count')).toHaveTextContent('1 of 2')

      fireEvent.keyDown(findField(), { key: 'Escape', isComposing: true })
      expect(findField()).toHaveValue('the')

      fireEvent.keyDown(findField(), { key: 'Enter' })
      expect(screen.getByTestId('viewer-active-match')).toHaveTextContent('0')
    })

    it('reports no matches without disabling the field', async () => {
      renderWorkspace(makeSession())
      const user = userEvent.setup()

      await user.type(findField(), 'zzzz')

      expect(screen.getByTestId('reader-find-count')).toHaveTextContent('No matches')
      expect(screen.getByRole('button', { name: 'Next match' })).toBeDisabled()
    })

    it('clears the query from the clear button', async () => {
      renderWorkspace(makeSession())
      const user = userEvent.setup()

      await user.type(findField(), 'the')
      await user.click(screen.getByRole('button', { name: 'Clear search' }))

      expect(findField()).toHaveValue('')
    })
  })

  describe('transcript body', () => {
    it('renders the adapter call to action instead of the viewer', () => {
      renderWorkspace(
        makeSession({ utterances: [], transcriptCta: <button type="button">Transcribe</button> }),
      )

      expect(screen.getByRole('button', { name: 'Transcribe' })).toBeInTheDocument()
      expect(screen.queryByTestId('transcript-scroll-container')).not.toBeInTheDocument()
    })

    it('hides the toolbar when there is no text to search or follow', () => {
      renderWorkspace(
        makeSession({ utterances: [], transcriptCta: <button type="button">Transcribe</button> }),
      )

      expect(screen.queryByRole('textbox', { name: 'Find in transcript' })).not.toBeInTheDocument()
      expect(screen.queryByRole('switch')).not.toBeInTheDocument()
    })

    it('falls back to the plain transcript when there are no segments', () => {
      renderWorkspace(makeSession({ utterances: [], fullTranscript: 'A flat transcript.' }))
      expect(screen.getByText('A flat transcript.')).toBeInTheDocument()
    })
  })
})

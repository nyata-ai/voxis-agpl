import { describe, it, expect, vi, beforeEach } from 'vitest'
import { act, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { SessionReaderPage } from './SessionReaderPage'
import type { SessionView } from './session-view'
import type { Utterance } from '@/types/transcription'

/**
 * The rest of the reader suite stubs the transcript and the player down to
 * their contracts, which leaves the one path nobody was covering: a reader
 * clicks a turn and the audio moves. This file mocks neither — the real
 * `TranscriptViewer` renders the turns, the real `AudioPlayer` owns the
 * element, and the assertions read the transport the way a reader would.
 */

const mockPreferences = vi.fn(() => ({ data: undefined as undefined }))
vi.mock('@/hooks/useSettings', () => ({
  usePreferences: () => mockPreferences(),
}))

vi.mock('@/hooks/useFeatures', () => ({
  useFeatures: () => ({ data: {} }),
}))

vi.mock('./BriefingPane', () => ({
  BriefingPane: ({ onCitationSeek }: { onCitationSeek?: (time: number) => void }) => (
    <section id="briefing" data-testid="briefing-band">
      <button type="button" onClick={() => onCitationSeek?.(43)}>
        00:43
      </button>
    </section>
  ),
}))

vi.mock('@/components/transcription/SpeakerEditor', () => ({
  SpeakerEditor: () => <div data-testid="speaker-editor" />,
}))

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
    start: 42,
    end: 47,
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
    description: '',
    languages: [],
    durationSeconds: 1796,
    wordCount: 10,
    speakerCount: 0,
    createdAt: '2026-08-01T10:00:00Z',
    utterances,
    audio: {
      streamUrl: 'https://example.com/audio.mp3',
      isLoading: false,
      state: 'available',
      onError: vi.fn(),
    },
    lenses: [],
    lensesReady: true,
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
      editTitle: false,
      editDescription: false,
      delete: false,
      export: false,
      downloadAudio: false,
      retranscribe: false,
      speakers: false,
      briefings: false,
    },
    actions: { saveTitle: vi.fn(), saveDescription: vi.fn() },
    isLoading: false,
    isError: false,
    refetch: vi.fn(),
    ...overrides,
  }
}

/** Gives the element a duration, which jsdom never reports, so the readout has
 *  a total to print beside the elapsed time. */
function primeDuration(container: HTMLElement, seconds: number) {
  const audio = container.querySelector('audio')
  if (!audio) throw new Error('no audio element rendered')
  Object.defineProperty(audio, 'duration', { value: seconds, configurable: true })
  Object.defineProperty(audio, 'currentTime', { value: 0, writable: true, configurable: true })
  act(() => {
    audio.dispatchEvent(new Event('loadedmetadata'))
  })
  return audio
}

/** The turn button a reader clicks, found by its words. */
const turn = (text: RegExp) => screen.getByRole('button', { name: text })

function renderReader(session: SessionView = makeSession()) {
  return render(
    <MemoryRouter initialEntries={['/sessions/tx-1']}>
      <SessionReaderPage session={session} />
    </MemoryRouter>,
  )
}

describe('SessionReaderPage — transcript and transport', () => {
  beforeEach(() => {
    // jsdom implements neither, and the real viewer auto-scrolls to the turn.
    Element.prototype.scrollIntoView = vi.fn()
    Element.prototype.scrollTo = vi.fn()
  })

  it('moves the audio to the turn a reader clicks', async () => {
    const { container } = renderReader()
    const audio = primeDuration(container, 1796)
    const user = userEvent.setup()

    expect(screen.getByText('00:00 / 29:56')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: /Thank you for having me/ }))

    expect(audio.currentTime).toBe(42)
    expect(screen.getByText('00:42 / 29:56')).toBeInTheDocument()
  })

  // The player keeps its own time, so it would follow a click either way. The
  // page's copy — what the transcript highlight reads — is the one behind the
  // 250 ms throttle, and a second click inside that window is exactly the case
  // the throttle used to swallow.
  it('reports a seek to the rest of the page even inside the throttle window', async () => {
    const { container } = renderReader()
    primeDuration(container, 1796)
    const user = userEvent.setup()

    await user.click(turn(/Thank you for having me/))
    expect(turn(/Thank you for having me/)).toHaveAttribute('data-playing', 'true')

    await user.click(turn(/Hello, welcome to the meeting/))
    expect(turn(/Hello, welcome to the meeting/)).toHaveAttribute('data-playing', 'true')
    expect(turn(/Thank you for having me/)).not.toHaveAttribute('data-playing')
  })

  // The playing turn is a soft green wash, not a bar at its edge.
  it('washes the playing turn and nothing else', async () => {
    const { container } = renderReader()
    primeDuration(container, 1796)

    await userEvent.setup().click(turn(/Thank you for having me/))

    expect(turn(/Thank you for having me/)).toHaveClass('bg-playing', 'rounded-lg')
    expect(turn(/Thank you for having me/).className).not.toMatch(/before:/)
    expect(turn(/Hello, welcome to the meeting/)).not.toHaveClass('bg-playing')
  })

  // A citation in the briefings rail moves the audio and rings the turn it
  // lands on, a time inside the turn rather than its start.
  it('seeks to a citation and lands on its turn', async () => {
    const base = makeSession()
    const { container } = renderReader({ ...base, can: { ...base.can, briefings: true } })
    const audio = primeDuration(container, 1796)

    await userEvent.setup().click(screen.getByRole('button', { name: '00:43' }))

    expect(audio.currentTime).toBe(43)
    expect(turn(/Thank you for having me/)).toHaveAttribute('data-playing', 'true')
    expect(turn(/Thank you for having me/).querySelector('.citation-landing')).not.toBeNull()
    expect(turn(/Hello, welcome to the meeting/).querySelector('.citation-landing')).toBeNull()
  })

  it('moves the audio from the docked player', async () => {
    const { container } = renderReader()
    const audio = primeDuration(container, 1000)
    const dock = screen.getByTestId('reader-player')

    within(dock).getByRole('slider', { name: 'Playback position' }).focus()
    await userEvent.setup().keyboard('{ArrowRight}')

    expect(audio.currentTime).toBeGreaterThan(0)
  })
})

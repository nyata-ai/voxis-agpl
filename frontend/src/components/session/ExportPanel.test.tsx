import { describe, it, expect, vi, beforeEach } from 'vitest'
import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { ExportPanel } from './ExportPanel'
import type { SessionView } from './session-view'

vi.mock('@/lib/api-client', () => {
  class ApiError extends Error {
    status: number
    constructor(status: number, message: string) {
      super(message)
      this.status = status
      this.name = 'ApiError'
    }
  }
  return { apiClient: { download: vi.fn() }, ApiError }
})

vi.mock('@/lib/toast', () => ({
  toast: { success: vi.fn(), error: vi.fn() },
}))

import { apiClient } from '@/lib/api-client'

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
    utterances: [],
    audio: { streamUrl: null, isLoading: false, state: 'unavailable', onError: vi.fn() },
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
    actions: { saveTitle: vi.fn(), saveDescription: vi.fn() },
    isLoading: false,
    isError: false,
    refetch: vi.fn(),
    ...overrides,
  }
}

function renderPanel(session: SessionView, bapEligible = false) {
  return render(<ExportPanel session={session} bapEligible={bapEligible} />)
}

/** Summary and Q&A finished, Key points failed, To-dos never asked for. */
const MIXED_LENSES: SessionView['lenses'] = [
  { type: 'general', summaryId: 'sum-g', status: 'completed' },
  { type: 'key_points', summaryId: 'sum-k', status: 'failed' },
  { type: 'action_items' },
  { type: 'q_and_a', summaryId: 'sum-q', status: 'completed' },
]

describe('ExportPanel', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  describe('rows', () => {
    it('lists transcript, briefings and audio', () => {
      renderPanel(makeSession({ lenses: MIXED_LENSES }))

      expect(screen.getByText('Transcript')).toBeInTheDocument()
      expect(screen.getByText('Summary')).toBeInTheDocument()
      expect(screen.getByText('Original audio')).toBeInTheDocument()
      expect(screen.getByRole('button', { name: 'Download audio' })).toBeInTheDocument()
    })

    // Every finished briefing, whichever the rail has open; a failed or
    // never-generated one has nothing to export and no row.
    it('lists one row per ready briefing, in lens order', () => {
      renderPanel(makeSession({ lenses: MIXED_LENSES }))

      const rows = screen.getAllByText(/^(Summary|Key points|To-dos|Q&A)$/).map((row) => row.textContent)
      expect(rows).toEqual(['Summary', 'Q&A'])
      expect(screen.getByRole('button', { name: 'Q&A as DOCX' })).not.toHaveAttribute('aria-disabled')
    })

    // `DownloadAudioButton` renders nothing until the row is completed, so a
    // label with no control beside it is all the row would be.
    it('drops the audio row until the media row is completed', () => {
      renderPanel(makeSession({ status: 'processing' }))

      expect(screen.queryByText('Original audio')).not.toBeInTheDocument()
      expect(screen.queryByRole('button', { name: 'Download audio' })).not.toBeInTheDocument()
    })

    it('drops the transcript row when export is not permitted', () => {
      const base = makeSession()
      renderPanel({ ...base, can: { ...base.can, export: false } })

      expect(screen.queryByText('Transcript')).not.toBeInTheDocument()
      expect(screen.getByText('Original audio')).toBeInTheDocument()
    })

    // `can.briefings` gates the briefing band; a session that may not read its
    // briefings must not be offered a row that exports them either.
    it('drops the briefing row when briefings are not permitted', () => {
      const base = makeSession({ lenses: MIXED_LENSES })
      renderPanel({ ...base, can: { ...base.can, briefings: false } })

      expect(screen.queryByText(/^(Summary|Key points|To-dos|Q&A)$/)).not.toBeInTheDocument()
      expect(screen.queryByText('Summaries')).not.toBeInTheDocument()
      expect(screen.getByText('Transcript')).toBeInTheDocument()
    })

    it('renders nothing at all when only briefings were permitted and they are not', () => {
      const base = makeSession()
      const { container } = renderPanel({
        ...base,
        transcriptionId: undefined,
        can: { ...base.can, briefings: false, downloadAudio: false },
      })
      expect(container).toBeEmptyDOMElement()
    })

    it('renders nothing at all when neither export nor download is permitted', () => {
      const base = makeSession()
      const { container } = renderPanel({
        ...base,
        can: { ...base.can, export: false, downloadAudio: false },
      })
      expect(container).toBeEmptyDOMElement()
    })

    it('shows the Berita Acara row only when the session is eligible', () => {
      renderPanel(makeSession(), false)
      expect(screen.queryByText('Berita Acara draft')).not.toBeInTheDocument()

      renderPanel(makeSession(), true)
      expect(screen.getByText('Berita Acara draft')).toBeInTheDocument()
    })
  })

  describe('pills', () => {
    it('downloads the transcript in the format clicked', async () => {
      vi.mocked(apiClient.download).mockResolvedValueOnce(undefined)
      renderPanel(makeSession())
      const user = userEvent.setup()

      await user.click(screen.getByRole('button', { name: 'Transcript as DOCX' }))

      expect(apiClient.download).toHaveBeenCalledWith(
        '/transcriptions/tx-1/export?format=docx',
        'board-meeting.docx',
      )
    })

    it('offers all three transcript formats and no fourth', () => {
      renderPanel(makeSession())
      expect(screen.getByRole('button', { name: 'Transcript as PDF' })).toBeInTheDocument()
      expect(screen.getByRole('button', { name: 'Transcript as DOCX' })).toBeInTheDocument()
      expect(screen.getByRole('button', { name: 'Transcript as JSON' })).toBeInTheDocument()
      expect(screen.queryByRole('button', { name: /as TXT/ })).not.toBeInTheDocument()
    })

    it('downloads a ready briefing', async () => {
      vi.mocked(apiClient.download).mockResolvedValueOnce(undefined)
      renderPanel(
        makeSession({
          lenses: [
            { type: 'general', summaryId: 'sum-9', status: 'completed' },
            { type: 'key_points' },
            { type: 'action_items' },
            { type: 'q_and_a' },
          ],
        }),
      )
      const user = userEvent.setup()

      await user.click(screen.getByRole('button', { name: 'Summary as PDF' }))

      expect(apiClient.download).toHaveBeenCalledWith(
        '/summaries/sum-9/export?format=pdf',
        'board-meeting.pdf',
      )
    })

    // `disabled` would make the pill unfocusable, and an unfocusable button
    // never surfaces its hint or its tooltip to a keyboard or screen-reader
    // user. It stays focusable and refuses the click instead.
    it('holds one Summaries row without disabling it when none is ready, and says why', async () => {
      renderPanel(makeSession())
      expect(screen.queryByText(/^(Summary|Key points|To-dos|Q&A)$/)).not.toBeInTheDocument()
      const pill = screen.getByRole('button', { name: 'Summaries as PDF' })

      expect(pill).toBeEnabled()
      expect(pill).toHaveAttribute('aria-disabled', 'true')
      expect(pill).toHaveAccessibleDescription('Generate a summary first to export it.')

      const user = userEvent.setup()
      await user.tab()
      await user.click(pill)

      expect(pill).toHaveFocus()
      expect(apiClient.download).not.toHaveBeenCalled()
    })

    it('offers no row for a lens that only failed', () => {
      renderPanel(
        makeSession({
          lenses: [
            { type: 'general', summaryId: 'sum-9', status: 'failed' },
            { type: 'key_points' },
            { type: 'action_items' },
            { type: 'q_and_a' },
          ],
        }),
      )
      expect(screen.queryByRole('button', { name: /^Summary as / })).not.toBeInTheDocument()
      const pill = screen.getByRole('button', { name: 'Summaries as JSON' })
      expect(pill).toHaveAttribute('aria-disabled', 'true')
    })

    // A ready briefing carries no hint at all — nothing to describe.
    it('leaves a ready briefing pill unblocked and undescribed', () => {
      renderPanel(
        makeSession({
          lenses: [
            { type: 'general', summaryId: 'sum-9', status: 'completed' },
            { type: 'key_points' },
            { type: 'action_items' },
            { type: 'q_and_a' },
          ],
        }),
      )
      const pill = screen.getByRole('button', { name: 'Summary as PDF' })

      expect(pill).not.toHaveAttribute('aria-disabled')
      expect(pill).toHaveAccessibleDescription('')
    })

    it('sends the Berita Acara draft to the BAP template', async () => {
      vi.mocked(apiClient.download).mockResolvedValueOnce(undefined)
      renderPanel(makeSession(), true)
      const user = userEvent.setup()

      await user.click(screen.getByRole('button', { name: 'Berita Acara draft as DOCX' }))

      expect(apiClient.download).toHaveBeenCalledWith(
        '/transcriptions/tx-1/export?format=docx&template=bap',
        'board-meeting-BAP-draf.docx',
      )
    })

    // Two blob downloads at once is not something a reader asked for.
    it('holds every pill while one export is in flight', async () => {
      let finish!: () => void
      vi.mocked(apiClient.download).mockReturnValueOnce(
        new Promise<void>((resolve) => { finish = resolve }),
      )
      renderPanel(makeSession())
      const user = userEvent.setup()

      await user.click(screen.getByRole('button', { name: 'Transcript as PDF' }))

      expect(screen.getByRole('button', { name: 'Transcript as PDF' })).toHaveAttribute(
        'aria-busy',
        'true',
      )
      expect(screen.getByRole('button', { name: 'Transcript as JSON' })).toBeDisabled()

      await act(async () => { finish() })
      expect(screen.getByRole('button', { name: 'Transcript as JSON' })).toBeEnabled()
    })
  })
})

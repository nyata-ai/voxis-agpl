import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { ReaderHeader } from './ReaderHeader'
import type { SessionView } from './session-view'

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
    sizeBytes: 24_536_000,
    createdAt: '2026-08-01T10:00:00Z',
    utterances: [],
    audio: { streamUrl: null, isLoading: false, state: 'unavailable', onError: vi.fn() },
    lenses: [],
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

function renderHeader(
  session: SessionView,
  handlers: Partial<{ onDelete: () => void; onRetranscribe: () => void; onExport: () => void }> = {},
) {
  const onDelete = handlers.onDelete ?? vi.fn()
  const onRetranscribe = handlers.onRetranscribe ?? vi.fn()
  render(
    <MemoryRouter>
      <ReaderHeader
        session={session}
        onDelete={onDelete}
        onRetranscribe={onRetranscribe}
        onExport={handlers.onExport}
      />
    </MemoryRouter>,
  )
  return { onDelete, onRetranscribe }
}

const meta = () => screen.getByTestId('reader-meta')

describe('ReaderHeader', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  describe('metadata line', () => {
    it('reads date, length, speakers, languages and source on one line', () => {
      renderHeader(makeSession())
      // The dots are drawn apart by the layout's gap, not by spaces.
      expect(meta()).toHaveTextContent(
        /^Aug 1, 2026\s*·\s*02:05\s*·\s*2 speakers\s*·\s*Indonesian · English\s*·\s*Uploaded file, 23\.4 MB$/,
      )
    })

    it('names the languages the provider heard when the request was automatic', () => {
      renderHeader(
        makeSession({
          languages: ['auto'],
          utterances: [
            { id: 1, speaker: 0, language: 'en-US', start: 0, end: 1, text: 'a', words: [] },
            { id: 2, speaker: 0, language: 'id', start: 1, end: 2, text: 'b', words: [] },
            { id: 3, speaker: 0, language: 'en', start: 2, end: 3, text: 'c', words: [] },
          ],
        }),
      )
      expect(meta()).toHaveTextContent('English · Indonesian')
    })

    it('omits every fact the session cannot fill', () => {
      renderHeader(
        makeSession({ durationSeconds: 0, speakerCount: 0, languages: [], sizeBytes: undefined }),
      )
      expect(meta()).toHaveTextContent(/^Aug 1, 2026\s*·\s*Uploaded file$/)
    })

    // The rest of the facts live on the Details tab, not in the header.
    it('leaves words, encryption and enhancement to the Details tab', () => {
      renderHeader(makeSession({ encryptionAlgo: 'AES-256-GCM', preprocessorUsed: 'deepfilternet' }))
      expect(meta()).not.toHaveTextContent(/words|Encrypted|Enhanced/)
    })

    // Finished work is not news; only live work and failures earn a status chip.
    it('carries a status chip only for a live or failed session', () => {
      renderHeader(makeSession({ status: 'completed' }))
      expect(within(meta()).queryByText('Completed')).not.toBeInTheDocument()

      screen.getByTestId('reader-meta').remove()
      renderHeader(makeSession({ status: 'processing' }))
      expect(within(meta()).getByText('Processing')).toBeInTheDocument()
    })
  })

  describe('export', () => {
    it('offers Export as an outline pill that opens the export panel', async () => {
      const onExport = vi.fn()
      renderHeader(makeSession(), { onExport })
      const button = screen.getByRole('button', { name: 'Export' })
      expect(button).toHaveClass('rounded-full', 'border')

      await userEvent.setup().click(button)
      expect(onExport).toHaveBeenCalledTimes(1)
    })

    // On a phone the top bar's green New transcript sits right above; an
    // outline Export under it competed for the top of a reading page.
    it('moves Export into the More menu on phones', async () => {
      const onExport = vi.fn()
      renderHeader(makeSession(), { onExport })
      expect(screen.getByRole('button', { name: 'Export' })).toHaveClass('max-sm:hidden')
      const user = userEvent.setup()

      await user.click(screen.getByRole('button', { name: 'More actions' }))
      const item = screen.getByRole('menuitem', { name: 'Export' })
      expect(item).toHaveClass('sm:hidden')
      await user.click(item)
      expect(onExport).toHaveBeenCalledTimes(1)
    })

    it('keeps a menu holding only Export to phones', () => {
      const base = makeSession()
      renderHeader(
        { ...base, can: { ...base.can, delete: false, retranscribe: false, editDescription: false } },
        { onExport: vi.fn() },
      )
      expect(screen.getByRole('button', { name: 'More actions' })).toHaveClass('sm:hidden')
    })

    it('draws no Export button when the page offers nothing to export', () => {
      renderHeader(makeSession())
      expect(screen.queryByRole('button', { name: 'Export' })).not.toBeInTheDocument()
    })
  })

  describe('more menu', () => {
    it('offers delete and retranscribe when both are permitted', async () => {
      const session = makeSession({
        can: { ...makeSession().can, retranscribe: true },
        retranscribeSource: { id: 'tx-1' } as never,
      })
      const { onDelete, onRetranscribe } = renderHeader(session)
      const user = userEvent.setup()

      await user.click(screen.getByRole('button', { name: 'More actions' }))
      expect(screen.getByRole('menuitem', { name: 'Retranscribe' })).toBeInTheDocument()
      await user.click(screen.getByRole('menuitem', { name: 'Delete' }))
      expect(onDelete).toHaveBeenCalled()

      await user.click(screen.getByRole('button', { name: 'More actions' }))
      await user.click(screen.getByRole('menuitem', { name: 'Retranscribe' }))
      expect(onRetranscribe).toHaveBeenCalled()
    })

    it('drops retranscribe when the session has no row to re-run', async () => {
      renderHeader(makeSession({ can: { ...makeSession().can, retranscribe: true } }))
      const user = userEvent.setup()

      await user.click(screen.getByRole('button', { name: 'More actions' }))
      expect(screen.queryByRole('menuitem', { name: 'Retranscribe' })).not.toBeInTheDocument()
    })

    it('hides the whole menu when neither action is permitted', () => {
      const base = makeSession()
      renderHeader({ ...base, can: { ...base.can, delete: false, retranscribe: false } })
      expect(screen.queryByRole('button', { name: 'More actions' })).not.toBeInTheDocument()
    })

    // Download audio lives in the export panel; a duplicate here would be a
    // second, differently-shaped way to do the same thing.
    it('carries no download', async () => {
      renderHeader(makeSession())
      await userEvent.setup().click(screen.getByRole('button', { name: 'More actions' }))
      expect(screen.queryByRole('menuitem', { name: /download|export/i })).not.toBeInTheDocument()
    })
  })

  describe('editing', () => {
    it('saves an inline title edit', async () => {
      const session = makeSession()
      renderHeader(session)
      const user = userEvent.setup()

      await user.click(screen.getByText('Board meeting'))
      const input = screen.getByRole('textbox', { name: 'Audio title' })
      await user.clear(input)
      await user.type(input, 'Renamed session{Enter}')

      expect(session.actions.saveTitle).toHaveBeenCalledWith('Renamed session')
    })

    it('renders title and description as plain text when editing is not permitted', () => {
      const base = makeSession()
      renderHeader({ ...base, can: { ...base.can, editTitle: false, editDescription: false } })

      expect(screen.getByText('Board meeting')).toBeInTheDocument()
      expect(screen.getByText('Quarterly review')).toBeInTheDocument()
      expect(screen.queryByRole('button', { name: 'Audio title' })).not.toBeInTheDocument()
    })
  })

  it('links back to the library', () => {
    renderHeader(makeSession())
    const back = screen.getByRole('link', { name: 'Back to library' })
    expect(back).toHaveAttribute('href', '/library')
    expect(back).toHaveTextContent('Library')
  })

  describe('description', () => {
    it('shows an existing description and keeps the menu free of an add item', async () => {
      renderHeader(makeSession())
      expect(screen.getByText('Quarterly review')).toBeInTheDocument()
      const user = userEvent.setup()
      await user.click(screen.getByRole('button', { name: 'More actions' }))
      expect(screen.queryByRole('menuitem', { name: /Add a description/ })).not.toBeInTheDocument()
    })

    // An empty "Add a description" line cost a row of height on every visit;
    // the empty case now lives in the More menu and opens the editor directly.
    it('moves adding a description into the More menu and opens the editor from there', async () => {
      const session = makeSession({ description: '' })
      renderHeader(session)
      expect(screen.queryByText(/Add a description/)).not.toBeInTheDocument()

      const user = userEvent.setup()
      await user.click(screen.getByRole('button', { name: 'More actions' }))
      await user.click(screen.getByRole('menuitem', { name: /Add a description/ }))

      const editor = await screen.findByRole('textbox', { name: 'Audio description' })
      await user.type(editor, 'Site visit notes{Control>}{Enter}{/Control}')
      expect(session.actions.saveDescription).toHaveBeenCalledWith('Site visit notes')
    })

    it('offers the menu for adding a description even when no rare action is permitted', async () => {
      const base = makeSession({ description: '' })
      renderHeader({ ...base, can: { ...base.can, delete: false, retranscribe: false } })
      const user = userEvent.setup()
      await user.click(screen.getByRole('button', { name: 'More actions' }))
      expect(screen.getAllByRole('menuitem')).toHaveLength(1)
    })
  })
})

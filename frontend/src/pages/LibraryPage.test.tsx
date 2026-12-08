import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, useNavigate } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { LibraryPage } from './LibraryPage'
import { useCaptureStore } from '@/stores/capture'
import { toast } from '@/lib/toast'
import type { ActivityItem } from '@/types/activity'
import type { MediaItem } from '@/types/media'
import type { TranscriptionItem } from '@/types/transcription'

const mockUseTranscriptionList = vi.fn()
const mockUseSearchMedia = vi.fn()
const mockUseUnifiedSearch = vi.fn()
const mockDeleteMutate = vi.fn()
const mockDeleteMutateAsync = vi.fn()
const mockUseActivity = vi.fn()
const mockUseDeleteMedia = vi.fn()

vi.mock('@/hooks/useTranscription', () => ({
  useTranscriptionList: (...args: unknown[]) => mockUseTranscriptionList(...args),
  transcriptionKeys: { all: ['transcriptions'] },
  getTranscriptionListRefetchInterval: () => false,
}))

vi.mock('@/hooks/useMedia', () => ({
  useSearchMedia: (...args: unknown[]) => mockUseSearchMedia(...args),
  useDeleteMedia: () => mockUseDeleteMedia(),
}))

vi.mock('@/hooks/useSearch', () => ({
  useUnifiedSearch: (...args: unknown[]) => mockUseUnifiedSearch(...args),
}))

// The summary-count join is its own query; the page only forwards its output
// to the rows, so a stable empty map keeps these tests focused.
const mockUseLensCounts = vi.fn(() => ({ counts: new Map(), clipped: false, refetch: vi.fn() }))
vi.mock('@/hooks/useLensCounts', () => ({
  useLensCounts: () => mockUseLensCounts(),
}))

// The status chips read the activity feed for the step a running job is on.
vi.mock('@/hooks/useActivity', () => ({
  useActivity: () => mockUseActivity(),
}))

vi.mock('@/lib/toast', () => ({
  toast: { success: vi.fn(), error: vi.fn() },
}))

/** Moves the address bar while the page stays mounted. */
function NavProbe({ to }: { to: string }) {
  const navigate = useNavigate()
  return (
    <button type="button" onClick={() => navigate(to)}>
      go
    </button>
  )
}

function renderPage(initialPath = '/library', probeTo?: string) {
  // The source hooks are mocked, but RetranscribeDialog invalidates queries
  // through the real client, so the page still needs a provider.
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[initialPath]}>
        {probeTo !== undefined && <NavProbe to={probeTo} />}
        <LibraryPage />
      </MemoryRouter>
    </QueryClientProvider>
  )
}

const mediaFile: MediaItem = {
  id: 'media-1',
  title: 'Q1 Planning Meeting',
  filename: 'meeting.mp3',
  content_type: 'audio/mpeg',
  size: 2048,
  duration: 600,
  status: 'ready',
  scan_status: 'scan_clean',
  created_at: '2026-02-10T10:00:00Z',
}

const mediaItem: TranscriptionItem = {
  id: 'tx-media-1',
  organization_id: 'org-1',
  media_id: 'media-1',
  media_filename: 'meeting.mp3',
  media_title: 'Q1 Planning Meeting',
  media_description: 'Notes from the planning session',
  media_status: 'ready',
  status: 'completed',
  languages: ['id'],
  diarization: true,
  speaker_count: 3,
  word_count: 1200,
  duration_seconds: 600,
  created_at: '2026-02-10T10:00:00Z',
  completed_at: '2026-02-10T10:02:00Z',
}

/** A media row with no transcription yet: a row of its own. */
const processingMedia: MediaItem = {
  id: 'media-2',
  title: 'Site visit recording',
  filename: 'site.m4a',
  content_type: 'audio/mp4',
  size: 4096,
  duration: 120,
  status: 'processing',
  scan_status: 'scan_clean',
  created_at: '2026-02-12T10:00:00Z',
}

/** The oldest and longest session, untranscribed. */
const olderMedia: MediaItem = {
  id: 'media-4',
  title: 'Annual review',
  filename: 'annual.wav',
  content_type: 'audio/wav',
  size: 8192,
  duration: 900,
  status: 'ready',
  scan_status: 'scan_clean',
  created_at: '2026-02-01T10:00:00Z',
}

const TITLES = ['Q1 Planning Meeting', 'Site visit recording', 'Annual review']

function queryResult(data: unknown, overrides: Record<string, unknown> = {}) {
  return { data, isLoading: false, isError: false, refetch: vi.fn(), ...overrides }
}

function searchResponse(query: string, overrides: Record<string, unknown> = {}) {
  return {
    items: [],
    total: 0,
    query,
    search_mode: 'lexical',
    semantic_available: false,
    transcript_items: [],
    transcript_complete: true,
    ...overrides,
  }
}

function transcriptMatch(id: number, overrides: Record<string, unknown> = {}) {
  return {
    id: `search-media-${id}`,
    entity_type: 'media',
    title: `Search result ${id}`,
    filename: `search-result-${id}.mp3`,
    status: 'completed',
    created_at: `2026-09-01T01:${String(id).padStart(2, '0')}:00Z`,
    latest_transcription_id: `search-tx-${id}`,
    score: 1,
    match_fields: ['transcript'],
    ...overrides,
  }
}

function withAllSources() {
  mockUseSearchMedia.mockReturnValue(
    queryResult({ items: [mediaFile, processingMedia, olderMedia], total: 3 })
  )
  mockUseTranscriptionList.mockReturnValue(queryResult({ items: [mediaItem], total: 1 }))
}

async function typeSearch(text: string) {
  const user = userEvent.setup()
  await user.type(screen.getByRole('textbox', { name: 'Search audio and transcripts' }), text)
  return user
}

describe('Voxis-OSS LibraryPage', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockUseLensCounts.mockReturnValue({ counts: new Map(), clipped: false, refetch: vi.fn() })
    mockUseTranscriptionList.mockReturnValue(queryResult({ items: [], total: 0 }))
    mockUseSearchMedia.mockReturnValue(queryResult({ items: [], total: 0 }))
    mockUseUnifiedSearch.mockReturnValue(queryResult(searchResponse('')))
    mockUseDeleteMedia.mockReturnValue({
      mutate: mockDeleteMutate,
      mutateAsync: mockDeleteMutateAsync,
      isPending: false,
    })
    mockDeleteMutateAsync.mockResolvedValue(undefined)
    mockUseActivity.mockReturnValue({ data: { items: [] } })
  })

  it('renders the Library header', () => {
    renderPage()
    expect(screen.getByRole('heading', { level: 1, name: 'Library' })).toBeInTheDocument()
  })

  it('heads each date group with the Section label over ruled rows', () => {
    withAllSources()
    renderPage()
    const groups = screen.getAllByRole('group').filter((g) => g.hasAttribute('aria-labelledby'))
    expect(groups.length).toBeGreaterThan(0)
    for (const group of groups) {
      const heading = within(group).getByRole('heading', { level: 2 })
      expect(heading).toHaveClass('text-body', 'font-semibold', 'text-muted-foreground')
      expect(group.querySelector('.border-b.border-border')).toBeInTheDocument()
    }
  })

  it('shows the empty state when both sources are empty', () => {
    renderPage()
    expect(screen.getByText('No transcriptions yet.')).toBeInTheDocument()
  })

  it('offers New transcript, Record and Upload in an empty Library, and nothing for links', async () => {
    const user = userEvent.setup()
    useCaptureStore.setState({ open: false, tab: 'record' })
    renderPage()

    expect(screen.getByRole('button', { name: 'New transcript' })).toBeInTheDocument()
    // Record goes straight to the recorder, like Home's Record cell.
    expect(screen.getByRole('link', { name: 'Record' })).toHaveAttribute('href', '/record')
    expect(screen.queryByRole('button', { name: /from a link/i })).not.toBeInTheDocument()
    expect(screen.queryByText(/\blinks?\b/i)).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Upload' }))
    expect(useCaptureStore.getState()).toMatchObject({ open: true, tab: 'upload' })
  })

  it('groups rows under date dividers', () => {
    withAllSources()
    renderPage()
    // The fixtures are from February 2026, long before "this week".
    expect(screen.getByRole('group', { name: 'Earlier' })).toBeInTheDocument()
    expect(screen.queryByRole('group', { name: 'Today' })).not.toBeInTheDocument()
  })

  it('shows the loading state while a source is loading', () => {
    mockUseTranscriptionList.mockReturnValue(queryResult(undefined, { isLoading: true }))
    renderPage()
    expect(screen.getByText('Loading transcriptions…')).toBeInTheDocument()
  })

  it('draws the loading skeleton as 56px ruled rows, like the real ones', () => {
    mockUseTranscriptionList.mockReturnValue(queryResult(undefined, { isLoading: true }))
    renderPage()
    const skeleton = screen.getByRole('status')
    expect(skeleton.querySelectorAll(':scope > .h-14.border-t').length).toBeGreaterThan(0)
  })

  it('shows the error state only when both sources error', () => {
    mockUseTranscriptionList.mockReturnValue(queryResult(undefined, { isError: true }))
    mockUseSearchMedia.mockReturnValue(queryResult(undefined, { isError: true }))
    renderPage()
    expect(screen.getByText(/couldn['’]t load transcriptions/i)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument()
    // A total failure has the most to be wrong about: every count is an em-dash.
    expect(screen.getAllByText('—').length).toBeGreaterThan(0)
    expect(screen.queryByText('0')).not.toBeInTheDocument()
  })

  it('renders one row per session, transcribed or not', () => {
    withAllSources()
    renderPage()

    expect(screen.getByRole('region', { name: 'Transcriptions' })).toBeInTheDocument()
    for (const title of TITLES) expect(screen.getByText(title)).toBeInTheDocument()
    // Media rows link to their transcription when they have one.
    expect(screen.getByRole('link', { name: /Q1 Planning Meeting/ })).toHaveAttribute(
      'href',
      '/transcriptions/tx-media-1'
    )
    expect(screen.getByRole('link', { name: /Site visit recording/ })).toHaveAttribute(
      'href',
      '/media/media-2'
    )
  })

  it('reads the list from both sources with the fetch window, unsearched', () => {
    renderPage()
    expect(mockUseTranscriptionList).toHaveBeenLastCalledWith(100, 0, '')
    expect(mockUseSearchMedia).toHaveBeenLastCalledWith({ search: '', limit: 100 })
  })

  it('offers only the All and In progress filters, with their counts', () => {
    withAllSources()
    renderPage()

    expect(screen.getByRole('button', { name: /^All/ })).toHaveTextContent('All3')
    expect(screen.getByRole('button', { name: /^In progress/ })).toHaveTextContent('In progress1')
    expect(screen.queryByRole('button', { name: /^Links/ })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /^Audio/ })).not.toBeInTheDocument()
  })

  it('the In progress chip filters the list', async () => {
    withAllSources()
    renderPage()
    const user = userEvent.setup()

    await user.click(screen.getByRole('button', { name: /^In progress/ }))

    expect(screen.getByText('Site visit recording')).toBeInTheDocument()
    expect(screen.queryByText('Q1 Planning Meeting')).not.toBeInTheDocument()
    expect(screen.queryByText('Annual review')).not.toBeInTheDocument()
  })

  it('honours ?source=inMotion on first render', () => {
    withAllSources()
    renderPage('/library?source=inMotion')
    expect(screen.getByText('Site visit recording')).toBeInTheDocument()
    expect(screen.queryByText('Q1 Planning Meeting')).not.toBeInTheDocument()
  })

  it.each(['links', 'url', 'audio', 'media', 'nonsense', '__proto__', 'constructor', 'toString'])(
    'reads ?source=%s as the whole list',
    (source) => {
      withAllSources()
      renderPage(`/library?source=${source}`)
      for (const title of TITLES) expect(screen.getByText(title)).toBeInTheDocument()
    }
  )

  it('follows ?source= when it changes while the page is mounted', async () => {
    withAllSources()
    renderPage('/library', '/library?source=inMotion')
    const user = userEvent.setup()

    expect(screen.getByText('Q1 Planning Meeting')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'go' }))

    expect(screen.getByText('Site visit recording')).toBeInTheDocument()
    expect(screen.queryByText('Q1 Planning Meeting')).not.toBeInTheDocument()
  })

  it('offers delete and retranscribe, and never rename, on a transcribed row', async () => {
    withAllSources()
    renderPage()
    const user = userEvent.setup()

    await user.click(screen.getByRole('button', { name: /actions for q1 planning meeting/i }))
    expect(screen.getByRole('menuitem', { name: /retranscribe/i })).toBeInTheDocument()
    expect(screen.getByRole('menuitem', { name: /delete/i })).toBeInTheDocument()
    expect(screen.queryByRole('menuitem', { name: /rename/i })).not.toBeInTheDocument()
  })

  // Delete removes the audio file, so an untranscribed upload has something to
  // delete too: it is the only way to clear a file that never got transcribed.
  it('offers delete, and no retranscribe, on media with no transcription yet', async () => {
    withAllSources()
    renderPage()
    const user = userEvent.setup()

    await user.click(screen.getByRole('button', { name: /actions for site visit recording/i }))
    expect(screen.getByRole('menuitem', { name: /delete/i })).toBeInTheDocument()
    expect(screen.queryByRole('menuitem', { name: /retranscribe/i })).not.toBeInTheDocument()
  })

  it('deletes the media behind a row, not its transcription', async () => {
    mockDeleteMutate.mockImplementation((_id: string, opts: { onSuccess: () => void }) => {
      opts.onSuccess()
    })
    withAllSources()
    renderPage()
    const user = userEvent.setup()

    await user.click(screen.getByRole('button', { name: /actions for q1 planning meeting/i }))
    await user.click(screen.getByRole('menuitem', { name: /delete/i }))
    expect(screen.getByText('Delete audio file?')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: /^delete$/i }))
    expect(mockDeleteMutate).toHaveBeenCalledWith('media-1', expect.any(Object))
    expect(vi.mocked(toast.success)).toHaveBeenCalledWith('Audio file deleted')
  })

  it('opens the retranscribe dialog from the raw transcription', async () => {
    withAllSources()
    renderPage()
    const user = userEvent.setup()

    await user.click(screen.getByRole('button', { name: /actions for q1 planning meeting/i }))
    await user.click(screen.getByRole('menuitem', { name: /retranscribe/i }))

    expect(screen.getByRole('heading', { name: /retranscribe audio/i })).toBeInTheDocument()
  })

  it('offers Open and Export in the row menu of a finished session', async () => {
    withAllSources()
    renderPage()
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: /actions for q1 planning meeting/i }))
    expect(await screen.findByRole('menuitem', { name: 'Open' })).toHaveAttribute(
      'href',
      '/transcriptions/tx-media-1'
    )
    expect(screen.getByRole('menuitem', { name: 'Export' })).toHaveAttribute(
      'href',
      '/transcriptions/tx-media-1#export'
    )
  })

  it('warns when the transcription window clips', () => {
    withAllSources()
    mockUseTranscriptionList.mockReturnValue(queryResult({ items: [mediaItem], total: 200 }))
    renderPage()
    expect(screen.getByText(/showing the most recent 100/i)).toBeInTheDocument()
  })

  it('warns when the raw media window clips', () => {
    withAllSources()
    mockUseSearchMedia.mockReturnValue(
      queryResult({ items: [mediaFile, processingMedia, olderMedia], total: 500 })
    )
    renderPage()
    expect(screen.getByText(/showing the most recent 100/i)).toBeInTheDocument()
  })

  it('warns when the summary-count join clips, even with no clipped row source', () => {
    withAllSources()
    mockUseLensCounts.mockReturnValue({ counts: new Map(), clipped: true, refetch: vi.fn() })
    renderPage()
    expect(screen.getByText(/summary counts may be incomplete/i)).toBeInTheDocument()
    expect(screen.queryByText(/showing the most recent/i)).not.toBeInTheDocument()
  })

  it('shows a partial-error banner with retry while surviving rows still render', () => {
    withAllSources()
    mockUseTranscriptionList.mockReturnValue(queryResult(undefined, { isError: true }))
    renderPage()

    expect(screen.getByRole('alert')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Retry' })).toBeInTheDocument()
    expect(screen.getByText('Site visit recording')).toBeInTheDocument()
    // Counts read as em-dash rather than risk a confidently wrong number.
    expect(screen.getAllByText('—').length).toBeGreaterThan(0)
  })

  it('shows a no-match state when the In progress filter empties the list', async () => {
    mockUseSearchMedia.mockReturnValue(queryResult({ items: [mediaFile], total: 1 }))
    mockUseTranscriptionList.mockReturnValue(queryResult({ items: [mediaItem], total: 1 }))
    renderPage()
    const user = userEvent.setup()

    await user.click(screen.getByRole('button', { name: /^In progress/ }))
    expect(screen.getByText(/match your search/i)).toBeInTheDocument()
    expect(screen.queryByText('No transcriptions yet.')).not.toBeInTheDocument()
  })

  // One job, one name: the chip says the step Home and the tray say.
  it('names a running row by its activity step', () => {
    const running: TranscriptionItem = {
      ...mediaItem,
      id: 'tx-2',
      media_id: 'media-2',
      status: 'processing',
    }
    mockUseSearchMedia.mockReturnValue(queryResult({ items: [processingMedia], total: 1 }))
    mockUseTranscriptionList.mockReturnValue(queryResult({ items: [running], total: 1 }))
    const step: ActivityItem = {
      kind: 'transcription',
      ref_id: 'tx-2',
      link: '/transcriptions/tx-2',
      stage: 'transcribing',
      status: 'in_progress',
      started_at: '2026-02-12T10:00:00Z',
    }
    mockUseActivity.mockReturnValue({ data: { items: [step] } })
    renderPage()
    expect(screen.getByText('Transcribing')).toBeInTheDocument()
    expect(screen.queryByText('Processing')).not.toBeInTheDocument()
  })

  describe('sorting', () => {
    function rowTitles(): string[] {
      const list = screen.getByRole('region', { name: 'Transcriptions' })
      return within(list)
        .getAllByRole('link')
        .map((link) => TITLES.find((title) => (link.textContent ?? '').includes(title)) ?? '')
    }

    it('lists newest first under date groups by default', () => {
      withAllSources()
      renderPage()
      expect(rowTitles()).toEqual(['Site visit recording', 'Q1 Planning Meeting', 'Annual review'])
      expect(screen.getByRole('group', { name: 'Earlier' })).toBeInTheDocument()
      expect(screen.getByRole('combobox', { name: 'Sort' })).toHaveTextContent('Newest first')
    })

    it('sorts oldest first as one plain list', () => {
      withAllSources()
      renderPage('/library?sort=oldest')
      expect(rowTitles()).toEqual(['Annual review', 'Q1 Planning Meeting', 'Site visit recording'])
      expect(screen.queryByRole('group', { name: 'Earlier' })).not.toBeInTheDocument()
    })

    it('sorts by name and by length', () => {
      withAllSources()
      const byName = renderPage('/library?sort=name')
      expect(rowTitles()).toEqual(['Annual review', 'Q1 Planning Meeting', 'Site visit recording'])
      byName.unmount()

      withAllSources()
      renderPage('/library?sort=longest')
      expect(rowTitles()).toEqual(['Annual review', 'Q1 Planning Meeting', 'Site visit recording'])
    })

    it('reads an unknown sort as newest first', () => {
      withAllSources()
      renderPage('/library?sort=bogus')
      expect(screen.getByRole('combobox', { name: 'Sort' })).toHaveTextContent('Newest first')
    })
  })

  describe('selection and bulk delete', () => {
    it('offers a checkbox on every row that has audio to delete', () => {
      withAllSources()
      renderPage()
      for (const title of TITLES) {
        expect(screen.getByRole('checkbox', { name: `Select ${title}` })).toBeInTheDocument()
      }
    })

    it('picks every row on the page at once', async () => {
      withAllSources()
      renderPage()
      const user = userEvent.setup()
      await user.click(screen.getByRole('checkbox', { name: 'Select all on this page' }))
      expect(screen.getByRole('status')).toHaveTextContent('3 selected')
      await user.click(screen.getByRole('button', { name: 'Clear selection' }))
      expect(screen.queryByText('3 selected')).not.toBeInTheDocument()
    })

    it('deletes the picked sessions one at a time after one confirmation', async () => {
      withAllSources()
      renderPage()
      const user = userEvent.setup()
      await user.click(screen.getByRole('checkbox', { name: 'Select Q1 Planning Meeting' }))
      await user.click(screen.getByRole('checkbox', { name: 'Select Site visit recording' }))
      await user.click(screen.getByRole('button', { name: 'Delete selected' }))

      expect(screen.getByRole('alertdialog', { name: 'Delete 2 sessions?' })).toBeInTheDocument()
      await user.click(screen.getByRole('button', { name: 'Delete 2 sessions' }))

      expect(mockDeleteMutateAsync.mock.calls.map(([id]) => id)).toEqual(['media-2', 'media-1'])
      expect(vi.mocked(toast.success)).toHaveBeenCalledWith('2 sessions deleted')
      expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
    })

    it('says plainly what failed and keeps it picked', async () => {
      mockDeleteMutateAsync.mockImplementation((id: string) =>
        id === 'media-1' ? Promise.reject(new Error('boom')) : Promise.resolve(undefined)
      )
      withAllSources()
      renderPage()
      const user = userEvent.setup()
      await user.click(screen.getByRole('checkbox', { name: 'Select all on this page' }))
      await user.click(screen.getByRole('button', { name: 'Delete selected' }))
      await user.click(screen.getByRole('button', { name: 'Delete 3 sessions' }))

      expect(vi.mocked(toast.error)).toHaveBeenCalledWith(
        'Deleted 2 of 3. 1 session could not be deleted and is still selected.'
      )
      expect(screen.getByRole('checkbox', { name: 'Select Q1 Planning Meeting' })).toBeChecked()
      expect(screen.getByRole('checkbox', { name: 'Select Site visit recording' })).not.toBeChecked()
    })
  })

  describe('search', () => {
    it('narrows both lists on the server by the typed text', async () => {
      renderPage()
      await typeSearch('quarterly')

      await waitFor(() =>
        expect(mockUseTranscriptionList).toHaveBeenLastCalledWith(100, 0, 'quarterly')
      )
      expect(mockUseSearchMedia).toHaveBeenLastCalledWith({ search: 'quarterly', limit: 100 })
    })

    it('says nothing matches, rather than showing the empty Library, when a search finds no title', async () => {
      renderPage()
      await typeSearch('nothing like this')

      expect(await screen.findByText(/match your search/i)).toBeInTheDocument()
      expect(screen.queryByText('No transcriptions yet.')).not.toBeInTheDocument()
    })

    it('finds a transcript-only match through the search endpoint and opens its transcript', async () => {
      mockUseUnifiedSearch.mockImplementation((params: { search: string }) =>
        queryResult(
          searchResponse(params.search, {
            transcript_items: [
              transcriptMatch(42, {
                id: 'media-42',
                title: 'Quarterly review',
                latest_transcription_id: 'tx-42',
                snippet: 'The audit-only phrase appears in this transcript.',
              }),
            ],
          })
        )
      )
      renderPage()
      await typeSearch('audit-only phrase')

      expect(
        await screen.findByText('The audit-only phrase appears in this transcript.')
      ).toBeInTheDocument()
      expect(mockUseUnifiedSearch).toHaveBeenLastCalledWith({
        search: 'audit-only phrase',
        limit: 50,
        offset: 0,
        transcriptCursor: undefined,
      })
      expect(screen.getByRole('link', { name: /Quarterly review/ })).toHaveAttribute(
        'href',
        '/transcriptions/tx-42'
      )
    })

    it('does not search transcript text until something is typed', () => {
      withAllSources()
      renderPage()
      expect(mockUseUnifiedSearch).not.toHaveBeenCalled()
    })

    it('continues a transcript search after an empty candidate page', async () => {
      mockUseUnifiedSearch.mockImplementation(
        (params: { search: string; transcriptCursor?: string }) => {
          if (params.transcriptCursor === 'cursor-after-empty') {
            return queryResult(
              searchResponse(params.search, {
                transcript_items: [transcriptMatch(99, { title: 'Later transcript match' })],
              })
            )
          }
          return queryResult(
            searchResponse(params.search, {
              next_transcript_cursor: 'cursor-after-empty',
              transcript_complete: false,
            })
          )
        }
      )
      renderPage()
      const user = await typeSearch('budget')

      expect(
        await screen.findByText(
          'No transcript matches in this page. More completed transcripts remain to search.'
        )
      ).toBeInTheDocument()
      await user.click(screen.getByRole('button', { name: 'Load more transcript matches' }))

      expect(mockUseUnifiedSearch).toHaveBeenLastCalledWith({
        search: 'budget',
        limit: 50,
        offset: 0,
        transcriptCursor: 'cursor-after-empty',
      })
      expect(await screen.findByText('Later transcript match')).toBeInTheDocument()
    })

    it('resets the transcript cursor when the query changes', async () => {
      mockUseUnifiedSearch.mockImplementation(
        (params: { search: string; transcriptCursor?: string }) =>
          queryResult(
            searchResponse(params.search, {
              transcript_items:
                params.search === 'revised'
                  ? [transcriptMatch(2, { title: 'Revised content match' })]
                  : [],
              next_transcript_cursor:
                params.search === 'budget' && !params.transcriptCursor
                  ? 'budget-cursor'
                  : undefined,
              transcript_complete: params.search !== 'budget' || Boolean(params.transcriptCursor),
            })
          )
      )
      renderPage()
      const user = await typeSearch('budget')
      await user.click(await screen.findByRole('button', { name: 'Load more transcript matches' }))

      const input = screen.getByRole('textbox', { name: 'Search audio and transcripts' })
      await user.clear(input)
      await user.type(input, 'revised')

      expect(await screen.findByText('Revised content match')).toBeInTheDocument()
      expect(mockUseUnifiedSearch).toHaveBeenLastCalledWith({
        search: 'revised',
        limit: 50,
        offset: 0,
        transcriptCursor: undefined,
      })
    })

    it('keeps transcript matches when only whitespace changes', async () => {
      mockUseUnifiedSearch.mockImplementation((params: { search: string }) =>
        queryResult(
          searchResponse(params.search, {
            transcript_items: [transcriptMatch(3, { title: 'Budget transcript match' })],
          })
        )
      )
      renderPage()
      const user = await typeSearch('budget')
      expect(await screen.findByText('Budget transcript match')).toBeInTheDocument()

      await user.type(screen.getByRole('textbox', { name: 'Search audio and transcripts' }), ' ')

      expect(screen.getByText('Budget transcript match')).toBeInTheDocument()
      expect(mockUseUnifiedSearch).toHaveBeenLastCalledWith({
        search: 'budget',
        limit: 50,
        offset: 0,
        transcriptCursor: undefined,
      })
    })

    it('keeps distinct transcription matches for one media file across pages', async () => {
      const sharedMedia = 'media-with-multiple-transcriptions'
      mockUseUnifiedSearch.mockImplementation(
        (params: { search: string; transcriptCursor?: string }) =>
          queryResult(
            searchResponse(params.search, {
              transcript_items: params.transcriptCursor
                ? [
                    transcriptMatch(3, {
                      id: sharedMedia,
                      latest_transcription_id: 'transcription-third',
                      title: 'Third transcription match',
                    }),
                  ]
                : [
                    transcriptMatch(1, {
                      id: sharedMedia,
                      latest_transcription_id: 'transcription-first',
                      title: 'First transcription match',
                    }),
                    transcriptMatch(2, {
                      id: sharedMedia,
                      latest_transcription_id: 'transcription-second',
                      title: 'Second transcription match',
                    }),
                  ],
              next_transcript_cursor: params.transcriptCursor ? undefined : 'next-page',
              transcript_complete: Boolean(params.transcriptCursor),
            })
          )
      )
      renderPage()
      const user = await typeSearch('contract')

      expect(await screen.findByText('First transcription match')).toBeInTheDocument()
      expect(screen.getByRole('link', { name: /Second transcription match/ })).toHaveAttribute(
        'href',
        '/transcriptions/transcription-second'
      )
      await user.click(screen.getByRole('button', { name: 'Load more transcript matches' }))

      expect(await screen.findByText('Third transcription match')).toBeInTheDocument()
      expect(screen.getByRole('link', { name: /First transcription match/ })).toHaveAttribute(
        'href',
        '/transcriptions/transcription-first'
      )
    })

    it('shows a transcript search failure instead of hiding it', async () => {
      mockUseUnifiedSearch.mockReturnValue(queryResult(undefined, { isError: true }))
      renderPage()
      await typeSearch('budget')

      expect(
        await screen.findByText('The library could not be loaded. Try again shortly.')
      ).toBeInTheDocument()
    })
  })
})

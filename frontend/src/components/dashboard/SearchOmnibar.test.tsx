import { describe, it, expect, vi, beforeEach } from 'vitest'
import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { SearchOmnibar } from './SearchOmnibar'

const mockUseUnifiedSearch = vi.fn()

vi.mock('@/hooks/useSearch', () => ({
  useUnifiedSearch: (...args: unknown[]) => mockUseUnifiedSearch(...args),
}))

function searchItem(id: string, transcriptionId: string, title: string, snippet: string) {
  return {
    id,
    entity_type: 'media',
    title,
    status: 'completed',
    created_at: '2026-01-01T00:00:00Z',
    latest_transcription_id: transcriptionId,
    score: 80,
    snippet,
  }
}

function setupHooks(items: unknown[] = [], transcriptItems: unknown[] = []) {
  mockUseUnifiedSearch.mockReturnValue({
    data: {
      items,
      total: items.length,
      transcript_items: transcriptItems,
      transcript_complete: true,
    },
    isFetching: false,
    isError: false,
  })
}

/** Shows where the omnibar sent the reader, and what it handed over. */
function LocationProbe() {
  const location = useLocation()
  return (
    <p>
      at:{location.pathname}:{(location.state as { search?: string } | null)?.search}
    </p>
  )
}

function renderOmnibar(open = true) {
  const onOpenChange = vi.fn()
  const result = render(
    <MemoryRouter>
      <Routes>
        <Route path="/" element={<SearchOmnibar open={open} onOpenChange={onOpenChange} />} />
        <Route path="*" element={<LocationProbe />} />
      </Routes>
    </MemoryRouter>
  )
  return { ...result, onOpenChange }
}

async function typeQuery(text: string) {
  const user = userEvent.setup()
  await user.type(screen.getByRole('textbox', { name: /search voxis/i }), text)
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 220))
  })
  return user
}

describe('SearchOmnibar', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    setupHooks()
  })

  it('shows the hint tips when the query is empty', () => {
    renderOmnibar()
    expect(screen.getByText(/try a title/i)).toBeInTheDocument()
    expect(mockUseUnifiedSearch).toHaveBeenCalledWith(expect.objectContaining({ enabled: false }))
  })

  it('searches once the user has typed', async () => {
    renderOmnibar()
    await typeQuery('casey')
    expect(mockUseUnifiedSearch).toHaveBeenLastCalledWith(
      expect.objectContaining({ enabled: true, search: 'casey' })
    )
  })

  it('lists a title match as a file', async () => {
    setupHooks([searchItem('m1', 't1', 'Important Recording', 'rec.mp3')])
    renderOmnibar()
    await typeQuery('important')
    expect(await screen.findByText('Important Recording')).toBeInTheDocument()
    expect(screen.getByText('File')).toBeInTheDocument()
  })

  // Words said in a meeting are found too, not only titles and file names.
  it('lists a match inside transcript text and opens that transcription', async () => {
    setupHooks([], [searchItem('m9', 't9', 'Board meeting', 'the budget was approved...')])
    const { onOpenChange } = renderOmnibar()
    const user = await typeQuery('budget')

    expect(screen.getByText('the budget was approved...')).toBeInTheDocument()
    expect(screen.getByText('Transcript')).toBeInTheDocument()
    expect(screen.queryByText(/no results/i)).not.toBeInTheDocument()

    await user.click(screen.getByText('Board meeting'))
    expect(onOpenChange).toHaveBeenCalledWith(false)
    expect(screen.getByText('at:/transcriptions/t9:')).toBeInTheDocument()
  })

  it('lists each transcription once, title match first', async () => {
    setupHooks(
      [searchItem('m1', 't1', 'Budget review', 'budget.mp3')],
      [
        searchItem('m1', 't1', 'Budget review', 'the budget line...'),
        searchItem('m2', 't2', 'Planning', 'our budget for May...'),
        searchItem('m2', 't2', 'Planning', 'budget again...'),
      ]
    )
    renderOmnibar()
    await typeQuery('budget')
    const rows = screen.getAllByRole('option')
    expect(rows).toHaveLength(2)
    expect(rows[0]).toHaveTextContent('Budget review')
    expect(rows[1]).toHaveTextContent('Planning')
  })

  it('offers the Library when nothing matches', async () => {
    const { onOpenChange } = renderOmnibar()
    const user = await typeQuery('zzz')
    expect(screen.getByText(/no results/i)).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Search in Library instead' }))
    expect(onOpenChange).toHaveBeenCalledWith(false)
    expect(screen.getByText('at:/library:zzz')).toBeInTheDocument()
  })

  // "Unavailable" alone is a dead end: offer a retry, and the Library's own
  // filter, which works without the search service.
  it('offers Try again and Search in Library instead when search fails', async () => {
    const refetch = vi.fn(() => Promise.resolve())
    mockUseUnifiedSearch.mockReturnValue({ data: undefined, isFetching: false, isError: true, refetch })
    const { onOpenChange } = renderOmnibar()
    const user = await typeQuery('casey')
    expect(screen.getByText(/search is unavailable/i)).toBeInTheDocument()
    expect(screen.queryByText(/no results/i)).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Try again' }))
    expect(refetch).toHaveBeenCalledTimes(1)

    await user.click(screen.getByRole('button', { name: 'Search in Library instead' }))
    expect(onOpenChange).toHaveBeenCalledWith(false)
    expect(screen.getByText('at:/library:casey')).toBeInTheDocument()
  })

  it('does not render the dialog when open is false', () => {
    renderOmnibar(false)
    expect(screen.queryByRole('textbox', { name: /search voxis/i })).not.toBeInTheDocument()
  })
})

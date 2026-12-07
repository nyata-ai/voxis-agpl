import { describe, it, expect, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { LibraryToolbar } from './LibraryToolbar'
import type { LibraryFilter } from '@/hooks/useLibrarySessions'

const fullCounts = { all: 12, inMotion: 2 }

function renderToolbar(
  overrides: Partial<React.ComponentProps<typeof LibraryToolbar>> = {}
) {
  const props: React.ComponentProps<typeof LibraryToolbar> = {
    search: '',
    onSearchChange: vi.fn(),
    filter: 'all' as LibraryFilter,
    onFilterChange: vi.fn(),
    counts: fullCounts,
    ...overrides,
  }
  render(<LibraryToolbar {...props} />)
  return props
}

describe('LibraryToolbar', () => {
  it('renders two filter chips with their counts, and no Links or Audio chip', () => {
    renderToolbar()

    const chips = screen.getAllByRole('button')
    expect(chips.map((chip) => chip.textContent)).toEqual(['All12', 'In progress2'])
    expect(screen.queryByRole('button', { name: /^Links/ })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /^Audio/ })).not.toBeInTheDocument()
  })

  it('renders an em-dash for an unknown (null) count', () => {
    renderToolbar({ counts: { all: null, inMotion: 0 } })

    expect(screen.getByRole('button', { name: /^All/ })).toHaveTextContent('All—')
    expect(screen.getByRole('button', { name: /^In progress/ })).toHaveTextContent('In progress0')
  })

  it('marks only the active chip as pressed', () => {
    renderToolbar({ filter: 'inMotion' })

    expect(screen.getByRole('button', { name: /^In progress/ })).toHaveAttribute(
      'aria-pressed',
      'true'
    )
    expect(screen.getByRole('button', { name: /^All/ })).toHaveAttribute('aria-pressed', 'false')
  })

  // Selection is ink on stone with a border; green stays for the primary action.
  it('shows the selected chip in ink on the accent fill, never green', () => {
    renderToolbar({ filter: 'all' })
    const selected = screen.getByRole('button', { name: /^All/ })
    expect(selected).toHaveClass('bg-accent', 'text-foreground', 'border-input')
    expect(selected.className).not.toMatch(/primary/)
  })

  it.each([
    ['All', 'all', 'inMotion'],
    ['In progress', 'inMotion', 'all'],
  ] as const)('emits %s as the %s filter', async (label, expected, current) => {
    const props = renderToolbar({ filter: current })
    const user = userEvent.setup()

    await user.click(screen.getByRole('button', { name: new RegExp(`^${label}`) }))

    expect(props.onFilterChange).toHaveBeenCalledWith(expected)
  })

  it('reports search input changes', async () => {
    const props = renderToolbar()
    const user = userEvent.setup()

    await user.type(screen.getByRole('textbox', { name: 'Search audio and transcripts' }), 'ab')

    expect(props.onSearchChange).toHaveBeenCalledTimes(2)
    expect(props.onSearchChange).toHaveBeenLastCalledWith('b')
  })

  it('shows the current search value', () => {
    renderToolbar({ search: 'quarterly' })

    expect(screen.getByRole('textbox', { name: 'Search audio and transcripts' })).toHaveValue(
      'quarterly'
    )
  })
})

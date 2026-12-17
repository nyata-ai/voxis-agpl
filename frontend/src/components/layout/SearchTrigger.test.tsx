import { describe, it, expect, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { SearchTrigger } from './SearchTrigger'

vi.mock('@/components/dashboard/SearchOmnibar', () => ({
  SearchOmnibar: ({ open }: { open: boolean }) =>
    open ? <div data-testid="search-omnibar">Omnibar</div> : null,
}))

describe('SearchTrigger', () => {
  it('looks like a quiet search field with the shortcut hint', () => {
    render(<SearchTrigger />)

    const trigger = screen.getByRole('button', { name: /open search/i })
    expect(trigger).toHaveTextContent('Search')
    // jsdom has no real platform, so `isMacUserAgent()` is false: Ctrl K.
    expect(trigger).toHaveTextContent('Ctrl K')
    expect(trigger).toHaveAttribute('aria-keyshortcuts', 'Control+K')
  })

  // The name says the same shortcut the chip shows, never a Mac key on Windows.
  it('names the shortcut the way the chip shows it', () => {
    render(<SearchTrigger />)
    expect(screen.getByRole('button', { name: 'Open search (Ctrl K)' })).toBeInTheDocument()
  })

  it('opens the omnibar on click and reports it to onOpen', async () => {
    const user = userEvent.setup()
    const onOpen = vi.fn()
    render(<SearchTrigger onOpen={onOpen} />)

    expect(screen.queryByTestId('search-omnibar')).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /open search/i }))
    expect(screen.getByTestId('search-omnibar')).toBeInTheDocument()
    expect(onOpen).toHaveBeenCalledTimes(1)
  })

  it('opens the omnibar on Ctrl+K', async () => {
    const user = userEvent.setup()
    render(<SearchTrigger />)

    await user.keyboard('{Control>}k{/Control}')
    expect(screen.getByTestId('search-omnibar')).toBeInTheDocument()
  })

  it('does not open the omnibar when Ctrl+Shift+K is pressed (devtools shortcut)', async () => {
    const user = userEvent.setup()
    render(<SearchTrigger />)

    await user.keyboard('{Control>}{Shift>}k{/Shift}{/Control}')
    expect(screen.queryByTestId('search-omnibar')).not.toBeInTheDocument()
  })

  it('does not open the omnibar when the user is typing in an input field', async () => {
    const user = userEvent.setup()
    render(
      <>
        <SearchTrigger />
        <input data-testid="other-input" />
      </>
    )

    screen.getByTestId('other-input').focus()
    await user.keyboard('{Control>}k{/Control}')
    expect(screen.queryByTestId('search-omnibar')).not.toBeInTheDocument()
  })

  // alertdialog is the bulk-delete confirmation: the omnibar must not open
  // over a delete the user is still deciding on.
  it.each(['dialog', 'alertdialog', 'menu'])(
    'does not stack the omnibar on top of an open %s',
    async (role) => {
      const user = userEvent.setup()
      render(
        <>
          <SearchTrigger />
          <div role={role} data-state="open" />
        </>
      )

      await user.keyboard('{Control>}k{/Control}')
      expect(screen.queryByTestId('search-omnibar')).not.toBeInTheDocument()
    }
  )

  it('opens the omnibar when an overlay is closed', async () => {
    const user = userEvent.setup()
    render(
      <>
        <SearchTrigger />
        <div role="alertdialog" data-state="closed" />
      </>
    )

    await user.keyboard('{Control>}k{/Control}')
    expect(screen.getByTestId('search-omnibar')).toBeInTheDocument()
  })
})

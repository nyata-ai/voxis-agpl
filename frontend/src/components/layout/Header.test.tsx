import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { Header } from './Header'
import { useCaptureStore } from '@/stores/capture'

const renderHeader = (ui: React.ReactElement) => render(<MemoryRouter>{ui}</MemoryRouter>)

// The phone top bar. MainLayout.test covers it opening the sidebar drawer.
describe('Header (phone bar)', () => {
  beforeEach(() => {
    useCaptureStore.setState({ open: false, tab: 'upload' })
  })

  it('renders only below md: the sidebar is the desktop chrome', () => {
    renderHeader(<Header />)
    expect(screen.getByRole('banner')).toHaveClass('md:hidden')
  })

  it('links the wordmark to the dashboard', () => {
    renderHeader(<Header />)
    expect(screen.getByRole('link', { name: 'Voxis' })).toHaveAttribute('href', '/dashboard')
  })

  it('calls onMenuClick and reports the drawer state on the menu button', async () => {
    const user = userEvent.setup()
    const onMenuClick = vi.fn()
    renderHeader(<Header onMenuClick={onMenuClick} menuOpen menuId="app-sidebar" />)

    const menuButton = screen.getByRole('button', { name: /(open|close) menu/i })
    expect(menuButton).toHaveAttribute('aria-expanded', 'true')
    expect(menuButton).toHaveAttribute('aria-controls', 'app-sidebar')
    await user.click(menuButton)
    expect(onMenuClick).toHaveBeenCalledTimes(1)
  })

  // The toggle says what it will do: open while the drawer is shut, and an
  // X that closes it while it is open.
  it('turns the menu button into Close menu with an X while the drawer is open', () => {
    const { rerender } = renderHeader(<Header menuOpen={false} />)
    const open = screen.getByRole('button', { name: 'Open menu' })
    expect(open.querySelector('svg.lucide-menu')).toBeInTheDocument()

    rerender(
      <MemoryRouter>
        <Header menuOpen />
      </MemoryRouter>,
    )
    const close = screen.getByRole('button', { name: 'Close menu' })
    expect(close.querySelector('svg.lucide-x')).toBeInTheDocument()
  })

  it('does not throw when onMenuClick is not provided', async () => {
    const user = userEvent.setup()
    renderHeader(<Header />)
    await user.click(screen.getByRole('button', { name: /(open|close) menu/i }))
  })

  it('opens the capture modal on the upload tab from New transcript', async () => {
    const user = userEvent.setup()
    renderHeader(<Header />)

    await user.click(screen.getByRole('button', { name: 'New transcript' }))
    expect(useCaptureStore.getState()).toMatchObject({ open: true, tab: 'upload' })
  })

  it('hides its New transcript while the drawer, which has its own, is open', () => {
    renderHeader(<Header menuOpen />)
    expect(screen.getByRole('button', { name: 'New transcript', hidden: true })).toHaveClass('invisible')
  })

  it('keeps every control at the 44px phone touch target', () => {
    renderHeader(<Header />)
    expect(screen.getByRole('button', { name: /(open|close) menu/i })).toHaveClass('h-11', 'w-11')
    expect(screen.getByRole('button', { name: 'New transcript' })).toHaveClass('h-11')
    expect(screen.getByRole('link', { name: 'Voxis' })).toHaveClass('min-h-11')
  })

  it('carries no quick-action toolbar, search or account controls any more', () => {
    renderHeader(<Header />)
    expect(screen.queryByRole('toolbar')).not.toBeInTheDocument()
    expect(screen.queryByRole('navigation')).not.toBeInTheDocument()
    expect(screen.getAllByRole('button')).toHaveLength(2)
  })
})

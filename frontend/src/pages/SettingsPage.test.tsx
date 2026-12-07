import { describe, it, expect, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes, useLocation, useNavigate } from 'react-router-dom'
import { SettingsPage } from './SettingsPage'

function LocationProbe() {
  const location = useLocation()
  return <output data-testid="location">{location.search}</output>
}

function renderSettings(initialEntry = '/settings') {
  return render(
    <MemoryRouter initialEntries={[initialEntry]}>
      <SettingsPage />
      <LocationProbe />
    </MemoryRouter>
  )
}

// Mock child sections to isolate layout testing
vi.mock('@/components/settings/ProfileSection', () => ({
  ProfileSection: () => <div data-testid="profile-section">Profile Content</div>,
}))
vi.mock('@/components/settings/AppearanceSection', () => ({
  AppearanceSection: () => <div data-testid="appearance-section">Appearance Content</div>,
}))
vi.mock('@/components/settings/LanguageSection', () => ({
  LanguageSection: () => <div data-testid="language-section">Language Content</div>,
}))
vi.mock('@/components/settings/TranscriptionSection', () => ({
  TranscriptionSection: () => <div data-testid="transcription-section">Transcription Content</div>,
}))
vi.mock('@/components/settings/SummarySection', () => ({
  SummarySection: () => <div data-testid="summary-section">Summary Content</div>,
}))
vi.mock('@/components/settings/ApiKeysSection', () => ({
  ApiKeysSection: () => <div data-testid="apikeys-section">API Keys Content</div>,
}))
describe('SettingsPage', () => {
  it('renders with sidebar navigation showing internal-profile section names', () => {
    renderSettings()
    expect(screen.getByText('Profile')).toBeInTheDocument()
    expect(screen.getByText('Appearance')).toBeInTheDocument()
    expect(screen.getByText('Language')).toBeInTheDocument()
    expect(screen.getByText('Transcription')).toBeInTheDocument()
    expect(screen.getByText('Summaries & export')).toBeInTheDocument()
    // Playback folded into Appearance: no tab of its own.
    expect(screen.queryByText('Playback')).not.toBeInTheDocument()
    expect(screen.queryByText('Recording retention')).not.toBeInTheDocument()
    expect(screen.queryByText('Notifications')).not.toBeInTheDocument()
    expect(screen.getByText('API keys')).toBeInTheDocument()
  })

  it('does not expose email notification controls', () => {
    renderSettings()
    expect(screen.queryByText('Notifications')).not.toBeInTheDocument()
  })

  it('default active section is Profile', () => {
    renderSettings()
    expect(screen.getByTestId('profile-section')).toBeInTheDocument()
  })

  it('clicking Appearance shows AppearanceSection', async () => {
    const user = userEvent.setup()
    renderSettings()
    await user.click(screen.getByText('Appearance'))
    expect(screen.getByTestId('appearance-section')).toBeInTheDocument()
  })

  it('clicking each nav item switches content area', async () => {
    const user = userEvent.setup()
    renderSettings()

    await user.click(screen.getByText('Language'))
    expect(screen.getByTestId('language-section')).toBeInTheDocument()

    await user.click(screen.getByText('Transcription'))
    expect(screen.getByTestId('transcription-section')).toBeInTheDocument()

    await user.click(screen.getByText('Summaries & export'))
    expect(screen.getByTestId('summary-section')).toBeInTheDocument()

    await user.click(screen.getByText('API keys'))
    expect(screen.getByTestId('apikeys-section')).toBeInTheDocument()
  })

  it('renders page title', () => {
    renderSettings()
    expect(screen.getByRole('heading', { name: /settings/i })).toBeInTheDocument()
  })

  describe('section in the URL', () => {
    it('opens the section named by ?section=', () => {
      renderSettings('/settings?section=api-keys')
      expect(screen.getByTestId('apikeys-section')).toBeInTheDocument()
      expect(screen.getByRole('button', { name: 'API keys' })).toHaveAttribute(
        'aria-current',
        'page'
      )
    })

    it('maps the old ?section=playback link to Appearance', () => {
      renderSettings('/settings?section=playback')
      expect(screen.getByTestId('appearance-section')).toBeInTheDocument()
      expect(screen.getByRole('button', { name: 'Appearance' })).toHaveAttribute('aria-current', 'page')
    })

    it('falls back to Profile for an unknown section', () => {
      renderSettings('/settings?section=nope')
      expect(screen.getByTestId('profile-section')).toBeInTheDocument()
    })

    it('writes the chosen section to the URL, and drops it for Profile', async () => {
      const user = userEvent.setup()
      renderSettings()

      await user.click(screen.getByRole('button', { name: 'Language' }))
      expect(screen.getByTestId('location')).toHaveTextContent('?section=language')

      await user.click(screen.getByRole('button', { name: 'Profile' }))
      expect(screen.getByTestId('location')).toBeEmptyDOMElement()
    })
  })

  it('leaves Settings on Back, however many sections were opened', async () => {
    const user = userEvent.setup()
    function BackButton() {
      const navigate = useNavigate()
      return <button onClick={() => navigate(-1)}>Back</button>
    }
    render(
      <MemoryRouter initialEntries={['/desk', '/settings']} initialIndex={1}>
        <Routes>
          <Route path="/settings" element={<SettingsPage />} />
          <Route path="/desk" element={<p>The Desk</p>} />
        </Routes>
        <BackButton />
      </MemoryRouter>
    )

    await user.click(screen.getByRole('button', { name: 'Language' }))
    await user.click(screen.getByRole('button', { name: 'Summaries & export' }))
    await user.click(screen.getByRole('button', { name: 'Back' }))

    expect(screen.getByText('The Desk')).toBeInTheDocument()
  })

  it('marks the active item with the stone accent fill only, never green or an underline, like the sidebar', () => {
    renderSettings('/settings?section=appearance')
    const active = screen.getByRole('button', { name: 'Appearance' })
    expect(active).toHaveClass('bg-accent', 'font-semibold', 'text-foreground')
    expect(active.className).not.toMatch(/border-b|border-mark|border-foreground/)
    expect(screen.getByRole('button', { name: 'Profile' })).not.toHaveAttribute('aria-current')
  })

  it('scrolls the open tab clear of the phone strip fade, without scrollIntoView', () => {
    // jsdom lays nothing out: give the strip a 390px edge and API keys a right
    // edge past it, and record what the page writes to the strip's scrollLeft.
    const rect = vi
      .spyOn(HTMLElement.prototype, 'getBoundingClientRect')
      .mockImplementation(function (this: HTMLElement) {
        const right = this.tagName === 'UL' ? 390 : this.textContent === 'API keys' ? 500 : 0
        return { right } as DOMRect
      })
    const writes: number[] = []
    Object.defineProperty(HTMLUListElement.prototype, 'scrollLeft', {
      configurable: true,
      get: () => 0,
      set: (value: number) => writes.push(value),
    })
    try {
      renderSettings('/settings?section=api-keys')
      // 500 - (390 - 24px end padding) = 134
      expect(writes).toEqual([134])
    } finally {
      rect.mockRestore()
      delete (HTMLUListElement.prototype as Partial<HTMLUListElement>).scrollLeft
    }
  })
})

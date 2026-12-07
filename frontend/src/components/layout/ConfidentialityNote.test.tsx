import { afterEach, describe, it, expect, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import { ConfidentialityNote } from './ConfidentialityNote'

const AUDIO = /Audio is sent to the configured transcription service/
const TRANSCRIPT = /Transcript is sent to local Gemma/
const BOUNDARY = /Host administrators are in the trust boundary/

describe('ConfidentialityNote', () => {
  afterEach(() => {
    vi.unstubAllEnvs()
  })

  it('renders the three data-flow claims separated by middots', () => {
    render(<ConfidentialityNote />)

    expect(screen.getByText(AUDIO)).toBeInTheDocument()
    expect(screen.getByText(TRANSCRIPT)).toBeInTheDocument()
    expect(screen.getByText(BOUNDARY)).toBeInTheDocument()

    const note = screen.getByRole('note', { name: 'Data flow' })
    // Two separators between three claims.
    expect(note.textContent?.split('·').length).toBe(3)
  })

  // An installation stores data wherever its owner runs it. Setting a public
  // site URL for search engines must not make the note claim a region.
  it.each([
    ['unset', undefined],
    ['set', 'https://voxis.example.com'],
  ])('never claims a storage location when the public site URL is %s', (_state, value) => {
    vi.stubEnv('VITE_PUBLIC_SITE_URL', value as string)
    render(<ConfidentialityNote />)

    const note = screen.getByRole('note', { name: 'Data flow' })
    expect(note.textContent).not.toMatch(/Switzerland|Stored in/i)
  })

  // The sidebar doubles as the phone drawer, so nothing is folded away.
  it('shows every claim in full, with nothing hidden on small screens', () => {
    render(<ConfidentialityNote />)

    for (const claim of [AUDIO, TRANSCRIPT, BOUNDARY]) {
      expect(screen.getByText(claim)).not.toHaveClass('hidden')
    }
    expect(screen.queryByRole('button')).not.toBeInTheDocument()
  })

  it('never renders "24h", "purge" or "zero retention" claim copy', () => {
    render(<ConfidentialityNote />)

    const note = screen.getByRole('note', { name: 'Data flow' })
    expect(note.textContent).not.toMatch(/24/)
    expect(note.textContent?.toLowerCase()).not.toMatch(/purge|zero/)
  })
})

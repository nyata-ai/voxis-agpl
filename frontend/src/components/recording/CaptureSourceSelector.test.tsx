import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import { CaptureSourceSelector } from './CaptureSourceSelector'

const MIXED_UNSUPPORTED = "Meeting audio needs Chrome or Edge on a computer. This browser cannot share meeting audio."

/** What Chrome and Edge expose: display capture that can carry shared audio. */
function chromiumMediaDevices() {
  return {
    getDisplayMedia: vi.fn(),
    getSupportedConstraints: () => ({ deviceId: true, suppressLocalAudioPlayback: true }),
  }
}

describe('CaptureSourceSelector', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('selects microphone capture by default', () => {
    render(
      <CaptureSourceSelector
        value="microphone"
        onChange={vi.fn()}
      />,
    )

    expect(screen.getByRole('radio', { name: /microphone/i })).toBeChecked()
    expect(screen.getByRole('radio', { name: /meeting audio/i })).not.toBeChecked()
  })

  it('calls onChange when meeting audio is selected', () => {
    const onChange = vi.fn()
    Object.defineProperty(navigator, 'mediaDevices', {
      value: chromiumMediaDevices(),
      configurable: true,
    })

    render(
      <CaptureSourceSelector
        value="microphone"
        onChange={onChange}
      />,
    )

    fireEvent.click(screen.getByRole('radio', { name: /meeting audio/i }))

    expect(onChange).toHaveBeenCalledWith('mixed_audio')
  })

  it('disables meeting audio when display capture is unavailable', () => {
    Object.defineProperty(navigator, 'mediaDevices', {
      value: {},
      configurable: true,
    })

    render(
      <CaptureSourceSelector
        value="microphone"
        onChange={vi.fn()}
      />,
    )

    expect(screen.getByRole('radio', { name: /meeting audio/i })).toBeDisabled()
    expect(
      screen.getByText(MIXED_UNSUPPORTED),
    ).toBeInTheDocument()
  })

  it('disables meeting audio where the sharing picker cannot carry sound (Firefox, Safari)', () => {
    Object.defineProperty(navigator, 'mediaDevices', {
      value: {
        getDisplayMedia: vi.fn(),
        getSupportedConstraints: () => ({ deviceId: true, displaySurface: true }),
      },
      configurable: true,
    })

    render(<CaptureSourceSelector value="microphone" onChange={vi.fn()} />)

    expect(screen.getByRole('radio', { name: /meeting audio/i })).toBeDisabled()
    expect(screen.getByText(MIXED_UNSUPPORTED)).toBeInTheDocument()
  })

  it('keeps meeting audio available from the display-capture API without browser sniffing', () => {
    Object.defineProperty(navigator, 'mediaDevices', {
      value: chromiumMediaDevices(),
      configurable: true,
    })

    render(<CaptureSourceSelector value="mixed_audio" onChange={vi.fn()} />)

    expect(screen.getByRole('radio', { name: /meeting audio/i })).toBeEnabled()
    expect(
      screen.getByText('Chrome and Edge can share tab audio. Full-screen, native-app, and system audio depend on your browser and operating system.'),
    ).toBeInTheDocument()
  })
})

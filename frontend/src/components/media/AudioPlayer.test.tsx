import { act, fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { AudioPlayer, type AudioPlayerHandle } from './AudioPlayer'

// AudioPlayer reads the user's playback-speed preference. Mocking the hook
// keeps these tests provider-free — the query client is not what's under test.
const mockPreferences = vi.fn(() => ({ data: undefined as { playback_speed: number } | undefined }))
vi.mock('@/hooks/useSettings', () => ({
  usePreferences: () => mockPreferences(),
}))

/** Gives the media element a real duration, which jsdom never reports. */
function primeDuration(container: HTMLElement, seconds: number): HTMLAudioElement {
  const audio = container.querySelector('audio')
  if (!audio) throw new Error('no audio element rendered')
  Object.defineProperty(audio, 'duration', { value: seconds, configurable: true })
  fireEvent.loadedMetadata(audio)
  return audio
}

describe('AudioPlayer', () => {
  beforeEach(() => {
    mockPreferences.mockReturnValue({ data: undefined })
  })

  it('renders play button', () => {
    render(<AudioPlayer src="https://example.com/audio.mp3" />)
    expect(screen.getByRole('button', { name: 'Play' })).toBeInTheDocument()
  })

  it('renders mute button', () => {
    render(<AudioPlayer src="https://example.com/audio.mp3" />)
    expect(screen.getByRole('button', { name: 'Mute' })).toBeInTheDocument()
  })

  // The speaker lanes and the scrubber read as one timeline: lanes on top,
  // the scrubber right under them.
  it('draws the reader timeline directly above the scrubber', () => {
    render(<AudioPlayer src="https://example.com/audio.mp3" timeline={<div data-testid="strip" />} />)
    const strip = screen.getByTestId('strip')
    const slider = screen.getByRole('slider')
    expect(strip.compareDocumentPosition(slider) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(strip.parentElement?.contains(slider)).toBe(true)
  })

  it('renders nothing when no src', () => {
    render(<AudioPlayer src={null} />)
    expect(screen.queryByRole('button', { name: 'Play' })).not.toBeInTheDocument()
  })

  it('disables play when loading', () => {
    render(<AudioPlayer src="https://example.com/audio.mp3" isLoading />)
    expect(screen.getByRole('button', { name: 'Play' })).toBeDisabled()
  })

  it('renders time display', () => {
    render(<AudioPlayer src="https://example.com/audio.mp3" />)
    expect(screen.getByText('00:00 / 00:00')).toBeInTheDocument()
  })

  it('renders playback slider', () => {
    render(<AudioPlayer src="https://example.com/audio.mp3" />)
    expect(screen.getByRole('slider')).toBeInTheDocument()
  })

  it('calls onTimeUpdate when seek is invoked via ref', () => {
    const onTimeUpdate = vi.fn()
    const ref = { current: null as AudioPlayerHandle | null }

    render(
      <AudioPlayer
        ref={(r) => { ref.current = r }}
        src="https://example.com/audio.mp3"
        onTimeUpdate={onTimeUpdate}
      />,
    )

    act(() => {
      ref.current?.seek(42.5)
    })

    expect(onTimeUpdate).toHaveBeenCalledWith(42.5)
  })

  describe('skipping and speed', () => {
    it('skips backward by 5 seconds, clamped at zero', () => {
      const onTimeUpdate = vi.fn()
      const ref = { current: null as AudioPlayerHandle | null }
      const { container } = render(
        <AudioPlayer
          ref={(r) => { ref.current = r }}
          src="https://example.com/audio.mp3"
          onTimeUpdate={onTimeUpdate}
        />,
      )
      primeDuration(container, 100)

      act(() => { ref.current?.seek(20) })
      fireEvent.click(screen.getByRole('button', { name: 'Back 5 seconds' }))
      expect(onTimeUpdate).toHaveBeenLastCalledWith(15)

      act(() => { ref.current?.seek(2) })
      fireEvent.click(screen.getByRole('button', { name: 'Back 5 seconds' }))
      expect(onTimeUpdate).toHaveBeenLastCalledWith(0)
    })

    it('skips forward by 5 seconds, clamped at the duration', () => {
      const onTimeUpdate = vi.fn()
      const ref = { current: null as AudioPlayerHandle | null }
      const { container } = render(
        <AudioPlayer
          ref={(r) => { ref.current = r }}
          src="https://example.com/audio.mp3"
          onTimeUpdate={onTimeUpdate}
        />,
      )
      primeDuration(container, 100)

      act(() => { ref.current?.seek(20) })
      fireEvent.click(screen.getByRole('button', { name: 'Forward 5 seconds' }))
      expect(onTimeUpdate).toHaveBeenLastCalledWith(25)

      act(() => { ref.current?.seek(98) })
      fireEvent.click(screen.getByRole('button', { name: 'Forward 5 seconds' }))
      expect(onTimeUpdate).toHaveBeenLastCalledWith(100)
    })

    it('applies the chosen speed to the media element', async () => {
      const user = userEvent.setup()
      const { container } = render(
        <AudioPlayer src="https://example.com/audio.mp3" />,
      )
      const audio = container.querySelector('audio')!
      expect(audio.playbackRate).toBe(1)

      await user.click(screen.getByRole('combobox', { name: 'Playback speed' }))
      await user.click(screen.getByRole('option', { name: '1.5x' }))

      expect(audio.playbackRate).toBe(1.5)
    })

    it('takes its initial rate from the playback-speed preference', () => {
      mockPreferences.mockReturnValue({ data: { playback_speed: 1.25 } })
      const { container } = render(
        <AudioPlayer src="https://example.com/audio.mp3" />,
      )
      expect(container.querySelector('audio')!.playbackRate).toBe(1.25)
      expect(screen.getByRole('combobox', { name: 'Playback speed' })).toHaveTextContent('1.25x')
    })

    it('seek() via the ref reports the new position', () => {
      const onTimeUpdate = vi.fn()
      const ref = { current: null as AudioPlayerHandle | null }
      render(
        <AudioPlayer
          ref={(r) => { ref.current = r }}
          src="https://example.com/audio.mp3"
          onTimeUpdate={onTimeUpdate}
        />,
      )

      act(() => { ref.current?.seek(42.5) })
      expect(onTimeUpdate).toHaveBeenCalledWith(42.5)
    })
  })

  describe('the docked bar', () => {
    it('renders the transport, scrubber, speed and mute, with no ink slab', () => {
      const { container } = render(
        <AudioPlayer src="https://example.com/audio.mp3" />,
      )

      expect(screen.getByRole('button', { name: 'Play' })).toBeInTheDocument()
      expect(screen.getByRole('button', { name: 'Back 5 seconds' })).toBeInTheDocument()
      expect(screen.getByRole('button', { name: 'Forward 5 seconds' })).toBeInTheDocument()
      expect(screen.getByRole('combobox', { name: 'Playback speed' })).toHaveTextContent('1x')
      expect(screen.getByRole('button', { name: 'Mute' })).toBeInTheDocument()
      expect(screen.getByRole('slider', { name: 'Playback position' })).toBeInTheDocument()
      expect(container.querySelector('.bg-ink, .on-ink')).toBeNull()
    })

    // The one round ink button: 44 px on a phone, 40 px from lg. Every other
    // control keeps a 44 px target on a phone too.
    it('draws play as a round ink button with phone-sized targets', () => {
      render(<AudioPlayer src="https://example.com/audio.mp3" />)

      expect(screen.getByRole('button', { name: 'Play' })).toHaveClass(
        'rounded-full',
        'bg-foreground',
        'h-11',
        'w-11',
        'lg:h-10',
        'lg:w-10',
      )
      for (const name of ['Back 5 seconds', 'Forward 5 seconds', 'Mute']) {
        expect(screen.getByRole('button', { name })).toHaveClass('h-11', 'w-11')
      }
      expect(screen.getByRole('combobox', { name: 'Playback speed' })).toHaveClass('h-11')
    })

    it('reads elapsed over total in one line', () => {
      const { container } = render(
        <AudioPlayer src="https://example.com/audio.mp3" />,
      )
      primeDuration(container, 1796)
      expect(screen.getByText('00:00 / 29:56')).toBeInTheDocument()
    })
  })

  describe('play and pause', () => {
    beforeEach(() => {
      vi.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(() => Promise.resolve())
      vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {})
    })

    // The element's own events own the state — the button asks, it does not
    // assume. Without that, a rejected play() leaves a "playing" nothing can
    // correct.
    it('plays and pauses, following the element rather than guessing', () => {
      const onPlayStateChange = vi.fn()
      const { container } = render(
        <AudioPlayer src="https://example.com/audio.mp3" onPlayStateChange={onPlayStateChange} />,
      )
      const audio = container.querySelector('audio')!

      fireEvent.click(screen.getByRole('button', { name: 'Play' }))
      expect(HTMLMediaElement.prototype.play).toHaveBeenCalled()
      // Nothing has changed yet: the element has not said it started.
      expect(screen.getByRole('button', { name: 'Play' })).toBeInTheDocument()

      act(() => { fireEvent.play(audio) })
      expect(onPlayStateChange).toHaveBeenLastCalledWith(true)

      fireEvent.click(screen.getByRole('button', { name: 'Pause' }))
      expect(HTMLMediaElement.prototype.pause).toHaveBeenCalled()

      act(() => { fireEvent.pause(audio) })
      expect(onPlayStateChange).toHaveBeenLastCalledWith(false)
      expect(screen.getByRole('button', { name: 'Play' })).toBeInTheDocument()
    })

    // A play() the browser aborts (a second toggle, an expired signed URL)
    // rejects and fires no `pause` of its own.
    it('settles to paused when play() rejects', async () => {
      let reject!: (reason: Error) => void
      vi.spyOn(HTMLMediaElement.prototype, 'play').mockReturnValueOnce(
        new Promise<void>((_resolve, rej) => { reject = rej }),
      )
      const onPlayStateChange = vi.fn()
      const { container } = render(
        <AudioPlayer src="https://example.com/audio.mp3" onPlayStateChange={onPlayStateChange} />,
      )
      const audio = container.querySelector('audio')!

      fireEvent.click(screen.getByRole('button', { name: 'Play' }))
      act(() => { fireEvent.play(audio) })
      expect(screen.getByRole('button', { name: 'Pause' })).toBeInTheDocument()

      await act(async () => { reject(new DOMException('interrupted', 'AbortError')) })

      expect(onPlayStateChange).toHaveBeenLastCalledWith(false)
      expect(screen.getByRole('button', { name: 'Play' })).toBeInTheDocument()
    })
  })

  describe('reporting', () => {
    it('reports the duration once metadata lands', () => {
      const onDurationChange = vi.fn()
      const { container } = render(
        <AudioPlayer
          src="https://example.com/audio.mp3"
          onDurationChange={onDurationChange}
        />,
      )

      primeDuration(container, 1796)
      expect(onDurationChange).toHaveBeenLastCalledWith(1796)
    })

    // A live stream reports Infinity and a truncated header NaN. Either would
    // reach the bar as "NaN:NaN".
    it('reports an unstatable duration as 0 rather than NaN or Infinity', () => {
      const onDurationChange = vi.fn()
      const { container } = render(
        <AudioPlayer
          src="https://example.com/audio.mp3"
          onDurationChange={onDurationChange}
        />,
      )

      primeDuration(container, 1796)
      expect(onDurationChange).toHaveBeenLastCalledWith(1796)

      primeDuration(container, Number.NaN)
      expect(onDurationChange).toHaveBeenLastCalledWith(0)
      expect(screen.getByText('00:00 / 00:00')).toBeInTheDocument()

      primeDuration(container, Number.POSITIVE_INFINITY)
      expect(onDurationChange).toHaveBeenLastCalledWith(0)
      expect(screen.getByText('00:00 / 00:00')).toBeInTheDocument()
    })
  })

  describe('keyboard shortcuts', () => {
    beforeEach(() => {
      // The media spies outlive a test; their counts must not.
      vi.clearAllMocks()
      vi.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(() => Promise.resolve())
      vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {})
    })

    function renderWithTime() {
      const onTimeUpdate = vi.fn()
      const ref = { current: null as AudioPlayerHandle | null }
      const view = render(
        <AudioPlayer
          ref={(r) => { ref.current = r }}
          src="https://example.com/audio.mp3"
          onTimeUpdate={onTimeUpdate}
        />,
      )
      const audio = primeDuration(view.container, 100)
      act(() => { ref.current?.seek(20) })
      return { ...view, audio, onTimeUpdate }
    }

    it('plays on K and on Space with nothing focused', async () => {
      const user = userEvent.setup()
      const { audio } = renderWithTime()
      await user.keyboard('k')
      expect(HTMLMediaElement.prototype.play).toHaveBeenCalledTimes(1)
      act(() => { fireEvent.play(audio) })
      await user.keyboard(' ')
      expect(HTMLMediaElement.prototype.pause).toHaveBeenCalledTimes(1)
    })

    it('skips 5 seconds back on J and forward on L', async () => {
      const user = userEvent.setup()
      const { onTimeUpdate } = renderWithTime()
      await user.keyboard('j')
      expect(onTimeUpdate).toHaveBeenLastCalledWith(15)
      await user.keyboard('l')
      await user.keyboard('l')
      expect(onTimeUpdate).toHaveBeenLastCalledWith(25)
    })

    it('steps the speed with < and >, stopping at the end rungs', async () => {
      const user = userEvent.setup()
      const { audio } = renderWithTime()
      await user.keyboard('>')
      expect(audio.playbackRate).toBe(1.25)
      expect(screen.getByRole('combobox', { name: 'Playback speed' })).toHaveTextContent('1.25x')
      await user.keyboard('<<<<')
      expect(audio.playbackRate).toBe(0.75)
    })

    it('leaves Space to a focused button and every key to a text field', async () => {
      const user = userEvent.setup()
      render(
        <>
          <input aria-label="Notes" />
          <AudioPlayer src="https://example.com/audio.mp3" />
        </>,
      )
      const mute = screen.getByRole('button', { name: 'Mute' })
      mute.focus()
      await user.keyboard(' ')
      // Space pressed the focused Mute button, not play.
      expect(HTMLMediaElement.prototype.play).not.toHaveBeenCalled()
      expect(screen.getByRole('button', { name: 'Unmute' })).toBeInTheDocument()

      await user.click(screen.getByRole('textbox', { name: 'Notes' }))
      await user.keyboard('k ')
      expect(HTMLMediaElement.prototype.play).not.toHaveBeenCalled()
    })

    it('opens the shortcut list on ? and from its button, and stays out of the way while it is open', async () => {
      const user = userEvent.setup()
      renderWithTime()
      await user.keyboard('?')
      const dialog = screen.getByRole('dialog', { name: 'Keyboard shortcuts' })
      expect(dialog).toHaveTextContent('Play or pause')
      expect(dialog).toHaveTextContent('Previous or next speaker turn')
      await user.keyboard('k')
      expect(HTMLMediaElement.prototype.play).not.toHaveBeenCalled()
      await user.keyboard('{Escape}')
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()

      await user.click(screen.getByRole('button', { name: 'Keyboard shortcuts' }))
      expect(screen.getByRole('dialog', { name: 'Keyboard shortcuts' })).toBeInTheDocument()
    })

    it('names the keys on the transport for assistive technology', () => {
      render(<AudioPlayer src="https://example.com/audio.mp3" />)
      expect(screen.getByRole('button', { name: 'Play' })).toHaveAttribute('aria-keyshortcuts', 'K')
      expect(screen.getByRole('button', { name: 'Back 5 seconds' })).toHaveAttribute('aria-keyshortcuts', 'J')
      expect(screen.getByRole('button', { name: 'Forward 5 seconds' })).toHaveAttribute('aria-keyshortcuts', 'L')
    })

    it('stops listening once the player is gone', async () => {
      const user = userEvent.setup()
      const { unmount } = renderWithTime()
      unmount()
      await user.keyboard('k')
      expect(HTMLMediaElement.prototype.play).not.toHaveBeenCalled()
    })
  })
})

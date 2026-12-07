import { describe, it, expect, vi, afterEach } from 'vitest'
import { act, render } from '@testing-library/react'
import type { AudioPlayerHandle } from '@/components/media/AudioPlayer'
import { useReaderPlayback, type ReaderPlayback } from './useReaderPlayback'

/** Mounts the hook the way the reader does and reads the last value it
 *  returned. */
let latest!: ReaderPlayback

function Harness() {
  latest = useReaderPlayback()
  return null
}

function makeHandle(): AudioPlayerHandle {
  return { seek: vi.fn() }
}

describe('useReaderPlayback', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  describe('time reporting', () => {
    it('throttles the transcript highlight rather than passing every tick on', () => {
      vi.useFakeTimers()
      render(<Harness />)

      act(() => { latest.handlers.onTimeUpdate(1) })
      expect(latest.currentTime).toBe(1)

      act(() => {
        vi.advanceTimersByTime(100)
        latest.handlers.onTimeUpdate(1.1)
      })
      expect(latest.currentTime).toBe(1)

      act(() => {
        vi.advanceTimersByTime(200)
        latest.handlers.onTimeUpdate(1.3)
      })
      expect(latest.currentTime).toBe(1.3)
    })

    // A seek is not a tick. The player echoes the new position back through the
    // same callback, so a throttle left closed would swallow a transcript click
    // that landed within 250 ms of the previous report — leaving the active
    // turn on the old time.
    it('lets a seek through the throttle that would otherwise drop it', () => {
      vi.useFakeTimers()
      const handle = makeHandle()
      render(<Harness />)
      act(() => { latest.playerRef.current = handle })

      act(() => { latest.handlers.onTimeUpdate(10) })
      expect(latest.currentTime).toBe(10)

      act(() => {
        vi.advanceTimersByTime(20)
        latest.handlers.seek(120)
      })

      expect(handle.seek).toHaveBeenCalledWith(120)
      expect(latest.currentTime).toBe(120)

      // The element echoes the seek back through the same callback, still
      // inside the 250 ms window. The throttle has to be open for it, or the
      // page runs a quarter-second behind the audio from here on.
      act(() => { latest.handlers.onTimeUpdate(120.2) })
      expect(latest.currentTime).toBe(120.2)
    })

    it('moves the time even with no element to seek', () => {
      render(<Harness />)
      act(() => { latest.handlers.seek(42) })
      expect(latest.currentTime).toBe(42)
    })
  })

  describe('element state', () => {
    it('mirrors what the player reports', () => {
      render(<Harness />)

      act(() => {
        latest.handlers.onPlayStateChange(true)
        latest.handlers.onDurationChange(1796)
      })

      expect(latest.isPlaying).toBe(true)
      expect(latest.duration).toBe(1796)
    })
  })
})

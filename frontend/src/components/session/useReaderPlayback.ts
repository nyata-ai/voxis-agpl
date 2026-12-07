import { useCallback, useRef, useState, type RefObject } from 'react'
import type { AudioPlayerHandle } from '@/components/media/AudioPlayer'

/** Playback ticks arrive ~4x/second per element; this is the transcript's
 *  highlight budget, not the player's. */
const TIME_UPDATE_INTERVAL_MS = 250

export interface ReaderPlaybackHandlers {
  /** Wired to the player. Throttled — see `TIME_UPDATE_INTERVAL_MS`. */
  onTimeUpdate: (time: number) => void
  onPlayStateChange: (playing: boolean) => void
  onDurationChange: (seconds: number) => void
  /** Moves the element. Every seeker goes through here: a transcript turn, a
   *  citation chip, a speaker lane. */
  seek: (time: number) => void
}

export interface ReaderPlayback {
  /** Goes on the docked player, which forwards it to the `<audio>` element. */
  playerRef: RefObject<AudioPlayerHandle | null>
  isPlaying: boolean
  currentTime: number
  duration: number
  handlers: ReaderPlaybackHandlers
}

/**
 * Everything the Session Reader needs to drive its single `<audio>` element:
 * the handle and the mirrored element state the transcript and the speaker
 * lanes read.
 *
 * It lives outside `SessionReaderPage` because none of it is composition: the
 * page reads the returned values and hands them to the player and the
 * transcript, and owns no transport logic of its own.
 */
export function useReaderPlayback(): ReaderPlayback {
  const playerRef = useRef<AudioPlayerHandle>(null)
  const lastTick = useRef(0)

  const [currentTime, setCurrentTime] = useState(0)
  const [isPlaying, setIsPlaying] = useState(false)
  const [duration, setDuration] = useState(0)

  const onTimeUpdate = useCallback((time: number) => {
    const now = Date.now()
    if (now - lastTick.current < TIME_UPDATE_INTERVAL_MS) return
    lastTick.current = now
    setCurrentTime(time)
  }, [])

  // A seek is not a tick. `AudioPlayer.seek` reports the new position back
  // through `onTimeUpdate`, so without opening the throttle first a transcript
  // click landing less than 250 ms after the previous report would be dropped —
  // leaving the highlighted turn on the old time. Setting the state here as
  // well covers a seek with no element yet.
  const seek = useCallback((time: number) => {
    lastTick.current = 0
    setCurrentTime(time)
    playerRef.current?.seek(time)
  }, [])

  return {
    playerRef,
    isPlaying,
    currentTime,
    duration,
    handlers: {
      onTimeUpdate,
      onPlayStateChange: setIsPlaying,
      onDurationChange: setDuration,
      seek,
    },
  }
}

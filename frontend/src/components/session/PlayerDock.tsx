import { forwardRef, useEffect, useRef, type ReactNode, type RefObject } from 'react'
import { useTranslation } from 'react-i18next'
import { AudioPlayer, type AudioPlayerHandle } from '@/components/media/AudioPlayer'
import type { SessionAudio } from './session-view'

export interface PlayerDockProps {
  audio: SessionAudio
  onTimeUpdate: (time: number) => void
  onPlayStateChange: (isPlaying: boolean) => void
  onDurationChange: (seconds: number) => void
  /** Above the scrubber: who spoke when. */
  speakerStrip?: ReactNode
}

/** The root property the activity tray stands on; see `useDockLift`. */
const DOCK_LIFT_PROPERTY = '--reader-dock-lift'

/**
 * Publishes how far the dock's top edge stands above the window's foot, as
 * `--reader-dock-lift` on the root, for the activity tray: it is mounted
 * outside the reader but must stand on the dock. A height alone is not enough,
 * because the page footer pushes the dock up once the page scrolls to its end
 * (or a short tab brings the footer on screen). Measured once a frame at most,
 * on scroll, resize and any change in the dock's or the page's size; removed
 * with the dock.
 */
function useDockLift(dockRef: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const dock = dockRef.current
    if (!dock) return
    const root = document.documentElement
    let frame = 0
    const measure = () => {
      frame = 0
      const lift = Math.max(0, window.innerHeight - dock.getBoundingClientRect().top)
      root.style.setProperty(DOCK_LIFT_PROPERTY, `${Math.round(lift)}px`)
    }
    const schedule = () => {
      if (frame === 0) frame = requestAnimationFrame(measure)
    }
    measure()
    window.addEventListener('scroll', schedule, { passive: true })
    window.addEventListener('resize', schedule)
    // jsdom has no ResizeObserver; scroll and resize still keep it right.
    const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(schedule) : null
    observer?.observe(dock)
    observer?.observe(document.body)
    return () => {
      window.removeEventListener('scroll', schedule)
      window.removeEventListener('resize', schedule)
      observer?.disconnect()
      cancelAnimationFrame(frame)
      root.style.removeProperty(DOCK_LIFT_PROPERTY)
    }
  }, [dockRef])
}

/**
 * The reader's one player, holding the page's only `<audio>` element. It is
 * docked along the bottom of the reader: from `lg` it is the last row of a
 * reader that fills the window, below it a sticky bar at the foot of the
 * screen, so the transport is always one reach away and never appears or
 * disappears as the page scrolls. It stays mounted on every tab, so switching
 * to Speakers or Details never stops the audio.
 *
 * The handle is forwarded because seeking belongs to the transcript: clicking a
 * turn calls `seek` on it, and `SessionReaderPage` owns that wiring.
 * `data-reader-dock` is how the transcript's follow-scroll measures what the
 * bar covers, and how the activity tray knows to stand on it.
 */
export const PlayerDock = forwardRef<AudioPlayerHandle, PlayerDockProps>(function PlayerDock(
  { audio, onTimeUpdate, onPlayStateChange, onDurationChange, speakerStrip },
  ref,
) {
  const { t } = useTranslation('media')
  const dockRef = useRef<HTMLElement>(null)
  useDockLift(dockRef)
  return (
    <section
      ref={dockRef}
      id="reader-player"
      aria-label={t('player.dock')}
      data-testid="reader-player"
      data-reader-dock=""
      // The reader's "Skip to player" lands here while the play button is
      // still disabled; script-focusable only, and quiet when focused.
      tabIndex={-1}
      // Sticky below `lg`; from `lg` the reader is exactly a window tall and
      // this is simply its last row. Bleeds to the main column's edges (its
      // padding is px-6, lg:px-10) so the hairline runs the full width.
      className="sticky bottom-0 z-20 -mx-6 border-t border-border bg-card px-4 py-2 focus:outline-none sm:px-6 lg:-mx-10 lg:px-10 lg:py-3"
    >
      <AudioPlayer
        ref={ref}
        src={audio.streamUrl}
        isLoading={audio.isLoading}
        onError={audio.onError}
        onLoaded={audio.onLoaded}
        onTimeUpdate={onTimeUpdate}
        onPlayStateChange={onPlayStateChange}
        onDurationChange={onDurationChange}
        timeline={speakerStrip}
      />
    </section>
  )
})

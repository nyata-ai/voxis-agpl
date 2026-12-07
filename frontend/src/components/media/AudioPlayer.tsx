import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { useTranslation } from 'react-i18next'
import { Keyboard, Pause, Play, RotateCcw, RotateCw, Volume2, VolumeX } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { PILL_CLASS } from '@/components/ui/chip'
import { Slider } from '@/components/ui/slider'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { usePreferences } from '@/hooks/useSettings'
import { cn, formatDuration } from '@/lib/utils'
import { speedRungs } from './playback-speeds'
import { stepRung, usePlayerShortcuts, type PlayerShortcut } from './player-shortcuts'
import { PlayerShortcutsDialog } from './PlayerShortcutsDialog'

export interface AudioPlayerHandle {
  seek: (time: number) => void
}

/** Step size for the skip buttons. */
const SKIP_SECONDS = 5

/** The scrubber: a 3 px stone track with a green fill and a small handle,
 *  kept visible because it is the keyboard target. */
const SCRUBBER =
  'py-2 [&>span:first-child]:h-[3px] [&>span:first-child]:bg-secondary ' +
  '[&>span:first-child>span]:bg-mark [&_[role=slider]]:h-3 [&_[role=slider]]:w-3 ' +
  '[&_[role=slider]]:border-mark'

/** Skip and mute: quiet round buttons, 44 px on a phone, 36 px from `lg`. */
const QUIET_BUTTON = 'h-11 w-11 shrink-0 text-ink-faint hover:text-foreground lg:h-9 lg:w-9'

/** What the bar needs from the element's state. Kept as one object so the
 *  layout stays short and does not own playback. */
interface PlayerViewProps {
  src: string | null
  isLoading: boolean
  isPlaying: boolean
  currentTime: number
  duration: number
  isMuted: boolean
  speed: number
  speedOptions: number[]
  onToggle: () => void
  onSkip: (delta: number) => void
  onScrub: (value: number[]) => void
  onSpeedChange: (rate: number) => void
  onToggleMute: () => void
  onShowShortcuts: () => void
  timeline?: ReactNode
}

/** The playback-rate control: a "1x" pill that opens the rungs. */
function SpeedSelect({
  speed,
  speedOptions,
  onSpeedChange,
}: {
  speed: number
  speedOptions: number[]
  onSpeedChange: (rate: number) => void
}) {
  const { t } = useTranslation('media')
  return (
    <Select value={String(speed)} onValueChange={(value) => onSpeedChange(Number(value))}>
      <SelectTrigger
        aria-label={t('player.speed')}
        className={cn(PILL_CLASS, 'h-11 w-auto gap-1 px-3 text-caption tabular-nums lg:h-8 lg:px-2.5')}
      >
        <SelectValue>{t('player.speedValue', { speed })}</SelectValue>
      </SelectTrigger>
      <SelectContent>
        {speedOptions.map((option) => (
          <SelectItem key={option} value={String(option)}>
            {t('player.speedValue', { speed: option })}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}

/** Skip back, play/pause, skip forward. */
function Transport(props: PlayerViewProps & { disabled: boolean }) {
  const { t } = useTranslation('media')
  const { disabled, isPlaying } = props
  return (
    <div className="flex items-center gap-1">
      <Button
        variant="ghost"
        size="icon"
        className={QUIET_BUTTON}
        onClick={() => props.onSkip(-SKIP_SECONDS)}
        disabled={disabled}
        aria-label={t('player.skipBack', { seconds: SKIP_SECONDS })}
        aria-keyshortcuts="J"
      >
        <RotateCcw />
      </Button>
      {/* The one round ink button: 44 px on a phone, 40 px from `lg`. The
          reader's "Skip to player" link lands here, by its data attribute. */}
      <Button
        data-player-play=""
        size="icon"
        className="h-11 w-11 shrink-0 bg-foreground text-background hover:bg-foreground/85 lg:h-10 lg:w-10 [&_svg]:size-5"
        onClick={props.onToggle}
        disabled={disabled}
        aria-label={isPlaying ? t('player.pause') : t('player.play')}
        aria-keyshortcuts="K"
      >
        {isPlaying ? <Pause /> : <Play className="translate-x-px" />}
      </Button>
      <Button
        variant="ghost"
        size="icon"
        className={QUIET_BUTTON}
        onClick={() => props.onSkip(SKIP_SECONDS)}
        disabled={disabled}
        aria-label={t('player.skipForward', { seconds: SKIP_SECONDS })}
        aria-keyshortcuts="L"
      >
        <RotateCw />
      </Button>
    </div>
  )
}

/** Opens the shortcut list. Keyboard only matters from a tablet up, so a phone
 *  keeps its row for the transport. */
function ShortcutsButton({ onClick }: { onClick: () => void }) {
  const { t } = useTranslation('transcription')
  const label = t('shortcuts.open')
  return (
    <Button
      variant="ghost"
      size="icon"
      className={cn(QUIET_BUTTON, 'max-md:hidden')}
      onClick={onClick}
      aria-label={label}
      aria-keyshortcuts="?"
      title={label}
    >
      <Keyboard />
    </Button>
  )
}

/**
 * The reader's player bar. On a phone: the timeline across the top, then the
 * time, the transport and speed and volume on one row. From `lg` everything
 * sits on one line, the timeline taking the space left over.
 */
function DockLayout(props: PlayerViewProps) {
  const { t } = useTranslation('media')
  const { src, isLoading, currentTime, duration, isMuted } = props
  const disabled = !src || isLoading

  return (
    <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-x-2 gap-y-1 lg:flex lg:gap-4">
      <div className="col-span-3 row-start-1 min-w-0 lg:order-3 lg:flex-1">
        {props.timeline}
        <Slider
          value={[currentTime]}
          max={duration || 100}
          step={0.1}
          onValueChange={props.onScrub}
          disabled={disabled}
          aria-label={t('player.position')}
          className={SCRUBBER}
        />
      </div>
      <div className="col-start-2 row-start-2 lg:order-1">
        <Transport {...props} disabled={disabled} />
      </div>
      {/* No live region: this ticks four times a second, and a screen reader
          announcing every tick would bury everything else on the page. */}
      <span className="col-start-1 row-start-2 justify-self-start whitespace-nowrap text-caption tabular-nums text-ink-faint lg:order-2">
        {formatDuration(currentTime)} / {formatDuration(duration)}
      </span>
      <div className="col-start-3 row-start-2 flex items-center justify-self-end gap-1 lg:order-4">
        <SpeedSelect
          speed={props.speed}
          speedOptions={props.speedOptions}
          onSpeedChange={props.onSpeedChange}
        />
        <Button
          variant="ghost"
          size="icon"
          className={QUIET_BUTTON}
          onClick={props.onToggleMute}
          disabled={!src}
          aria-label={isMuted ? t('player.unmute') : t('player.mute')}
        >
          {isMuted ? <VolumeX /> : <Volume2 />}
        </Button>
        <ShortcutsButton onClick={props.onShowShortcuts} />
      </div>
    </div>
  )
}

interface AudioPlayerProps {
  src: string | null
  isLoading?: boolean
  onError?: () => void
  /** Fired once the element has metadata for `src` — i.e. the URL is good.
   *  Callers that count stream failures use it to retire the count. */
  onLoaded?: () => void
  onTimeUpdate?: (time: number) => void
  /** Mirrors play/pause outward, so the transcript can tell reading from
   *  listening without a second element. */
  onPlayStateChange?: (isPlaying: boolean) => void
  /** Reports the element's duration once metadata lands, and 0 while unknown. */
  onDurationChange?: (seconds: number) => void
  /** Drawn above the scrubber, as one control with it: the reader's speaker
   *  lanes. */
  timeline?: ReactNode
}

export const AudioPlayer = forwardRef<AudioPlayerHandle, AudioPlayerProps>(function AudioPlayer(
  { src, isLoading = false, onError, onLoaded, onTimeUpdate, onPlayStateChange, onDurationChange, timeline },
  ref,
) {
  const audioRef = useRef<HTMLAudioElement>(null)
  const [isPlaying, setIsPlaying] = useState(false)
  const [currentTime, setCurrentTime] = useState(0)
  const [duration, setDuration] = useState(0)
  const [isMuted, setIsMuted] = useState(false)
  const [speed, setSpeed] = useState(1)

  const { data: preferences } = usePreferences()
  const preferredSpeed = preferences?.playback_speed
  // The preference seeds the initial rate once and is never written back — a
  // per-session speed change is not a settings change.
  const seededSpeed = useRef(false)
  useEffect(() => {
    if (seededSpeed.current || preferredSpeed === undefined || preferredSpeed <= 0) return
    seededSpeed.current = true
    setSpeed(preferredSpeed)
  }, [preferredSpeed])

  const seekTo = useCallback((time: number) => {
    const audio = audioRef.current
    if (!audio) return
    audio.currentTime = time
    setCurrentTime(time)
    onTimeUpdate?.(time)
  }, [onTimeUpdate])

  // The element's own `play`/`pause` events own `isPlaying` — an optimistic
  // flip here could never be corrected, and `play()` rejects more often than it
  // looks: AbortError when a second toggle interrupts it, NotSupportedError on
  // an expired signed URL. A rejected play() fires no `pause` of its own, so
  // that one case settles the state explicitly.
  const togglePlay = useCallback(() => {
    const audio = audioRef.current
    if (!audio) return
    if (isPlaying) {
      audio.pause()
      return
    }
    void audio.play().catch(() => setIsPlaying(false))
  }, [isPlaying])

  // A zero or negative rate would silence the element rather than fail loudly.
  const changeSpeed = useCallback((rate: number) => {
    if (!Number.isFinite(rate) || rate <= 0) return
    setSpeed(rate)
  }, [])

  useImperativeHandle(ref, () => ({ seek: seekTo }), [seekTo])

  // A new source is a new recording: everything the old one reported is stale.
  useEffect(() => {
    setIsPlaying(false)
    setCurrentTime(0)
    setDuration(0)
  }, [src])

  useEffect(() => {
    const audio = audioRef.current
    if (audio) audio.playbackRate = speed
  }, [speed, src])

  // Reported rather than pushed from each handler: one place to change, and a
  // consumer can never miss a transition (an `ended` event included).
  useEffect(() => { onPlayStateChange?.(isPlaying) }, [isPlaying, onPlayStateChange])
  useEffect(() => { onDurationChange?.(duration) }, [duration, onDurationChange])

  const toggleMute = useCallback(() => {
    const audio = audioRef.current
    if (!audio) return
    audio.muted = !isMuted
    setIsMuted(!isMuted)
  }, [isMuted])

  const skip = useCallback((delta: number) => {
    // An unknown duration (metadata not loaded) has no upper bound to clamp to.
    const upper = duration > 0 ? duration : Number.POSITIVE_INFINITY
    seekTo(Math.min(Math.max(currentTime + delta, 0), upper))
  }, [currentTime, duration, seekTo])

  const handleTimeUpdate = useCallback(() => {
    const audio = audioRef.current
    if (audio) {
      setCurrentTime(audio.currentTime)
      onTimeUpdate?.(audio.currentTime)
    }
  }, [onTimeUpdate])

  const handleLoadedMetadata = useCallback(() => {
    const audio = audioRef.current
    // A live stream reports Infinity and a truncated header NaN; either would
    // reach the bar as "NaN:NaN". 0 means "unknown", which the bar handles.
    if (audio) {
      const reported = audio.duration
      setDuration(Number.isFinite(reported) && reported > 0 ? reported : 0)
    }
    onLoaded?.()
  }, [onLoaded])

  const handleEnded = useCallback(() => {
    setIsPlaying(false)
    setCurrentTime(0)
  }, [])

  const handleScrub = useCallback((value: number[]) => {
    if (value[0] !== undefined) seekTo(value[0])
  }, [seekTo])

  const speedOptions = useMemo(() => speedRungs(speed), [speed])
  const [shortcutsOpen, setShortcutsOpen] = useState(false)
  const runShortcut = useCallback(
    (action: PlayerShortcut) => {
      if (action === 'help') setShortcutsOpen(true)
      else if (action === 'toggle') togglePlay()
      else if (action === 'back' || action === 'forward') skip(action === 'back' ? -SKIP_SECONDS : SKIP_SECONDS)
      else changeSpeed(stepRung(speedOptions, speed, action === 'faster' ? 1 : -1))
    },
    [togglePlay, skip, changeSpeed, speedOptions, speed],
  )
  usePlayerShortcuts(Boolean(src) || isLoading, runShortcut)

  if (!src && !isLoading) return null

  const view: PlayerViewProps = {
    src,
    isLoading,
    isPlaying,
    currentTime,
    duration,
    isMuted,
    speed,
    speedOptions,
    onToggle: togglePlay,
    onSkip: skip,
    onScrub: handleScrub,
    onSpeedChange: changeSpeed,
    onToggleMute: toggleMute,
    onShowShortcuts: () => setShortcutsOpen(true),
    timeline,
  }

  return (
    <>
      {src && (
        <audio
          ref={audioRef}
          src={src}
          onTimeUpdate={handleTimeUpdate}
          onLoadedMetadata={handleLoadedMetadata}
          onEnded={handleEnded}
          onPlay={() => setIsPlaying(true)}
          onPause={() => setIsPlaying(false)}
          onError={onError}
          preload="metadata"
        />
      )}
      <DockLayout {...view} />
      <PlayerShortcutsDialog
        open={shortcutsOpen}
        onOpenChange={setShortcutsOpen}
        skipSeconds={SKIP_SECONDS}
      />
    </>
  )
})

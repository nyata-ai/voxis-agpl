import { cn } from '@/lib/utils'
import { speakerTone } from '@/lib/speaker-tone'

export interface SpeakerDotProps {
  /** Zero-based provider speaker number: it picks the colour. */
  speakerIndex: number
  className?: string
}

/**
 * A speaker's 8 px colour mark, drawn beside their name. Always decorative
 * (`aria-hidden`): the name next to it is what a screen reader hears, and what
 * anyone who cannot tell the colours apart reads. From the sixth speaker the
 * dot is hollow, so speaker 1 and speaker 6 still differ.
 */
export function SpeakerDot({ speakerIndex, className }: SpeakerDotProps) {
  const tone = speakerTone(speakerIndex)
  return (
    <span
      aria-hidden="true"
      data-testid="speaker-dot"
      className={cn(
        'inline-block h-2 w-2 shrink-0 rounded-full',
        tone.hollow ? cn('border-[1.5px]', tone.border) : tone.fill,
        className,
      )}
    />
  )
}

/**
 * Speaker marks (DESIGN.md, Speaker Palette Rule). Keyed on the provider's
 * speaker number, never on the name, so renaming a speaker keeps their colour.
 * The colours only ever fill a small dot or a lane segment in the player; the
 * name beside them carries the meaning, so nothing depends on colour alone.
 */

/** Fill utilities in palette order: slate, ochre, green, brick, grey. Literal
 *  class names so Tailwind generates them. The tokens live in globals.css. */
const SPEAKER_FILLS = [
  'bg-speaker-1',
  'bg-speaker-2',
  'bg-speaker-3',
  'bg-speaker-4',
  'bg-speaker-5',
] as const

/** The same colours as a border, for the hollow dot of a second pass. */
const SPEAKER_BORDERS = [
  'border-speaker-1',
  'border-speaker-2',
  'border-speaker-3',
  'border-speaker-4',
  'border-speaker-5',
] as const

export const SPEAKER_PALETTE_SIZE = SPEAKER_FILLS.length

export interface SpeakerTone {
  /** Background utility for the dot or lane segment. */
  fill: string
  /** Border utility in the same colour. */
  border: string
  /** True from the second pass through the palette (speaker 6 on): the dot is
   *  drawn hollow so speaker 1 and speaker 6 still differ. Past speaker 10 a
   *  colour and shape repeat; the name still tells them apart. */
  hollow: boolean
}

/**
 * The tone for a zero-based provider speaker number. Anything that is not a
 * non-negative integer (a malformed row) falls back to the first tone rather
 * than throwing inside a render.
 */
export function speakerTone(speakerIndex: number): SpeakerTone {
  const index = Number.isInteger(speakerIndex) && speakerIndex >= 0 ? speakerIndex : 0
  const slot = index % SPEAKER_PALETTE_SIZE
  return {
    fill: SPEAKER_FILLS[slot]!,
    border: SPEAKER_BORDERS[slot]!,
    hollow: index >= SPEAKER_PALETTE_SIZE,
  }
}

import { describe, expect, it } from 'vitest'
import { SPEAKER_PALETTE_SIZE, speakerTone } from './speaker-tone'

describe('speakerTone', () => {
  it('gives the first five speakers the five Counsel marks in palette order', () => {
    expect([0, 1, 2, 3, 4].map((i) => speakerTone(i).fill)).toEqual([
      'bg-speaker-1',
      'bg-speaker-2',
      'bg-speaker-3',
      'bg-speaker-4',
      'bg-speaker-5',
    ])
    expect([0, 1, 2, 3, 4].every((i) => !speakerTone(i).hollow)).toBe(true)
  })

  it('reuses the colours as hollow dots for speakers 6 to 10, so 1 and 6 still differ', () => {
    expect(SPEAKER_PALETTE_SIZE).toBe(5)
    expect(speakerTone(5)).toEqual({ fill: 'bg-speaker-1', border: 'border-speaker-1', hollow: true })
    expect(speakerTone(9)).toEqual({ fill: 'bg-speaker-5', border: 'border-speaker-5', hollow: true })
    expect(speakerTone(5)).not.toEqual(speakerTone(0))
  })

  it('stays hollow past ten, so a later speaker never looks like one of the first five', () => {
    expect(speakerTone(10).hollow).toBe(true)
    expect(speakerTone(16).fill).toBe('bg-speaker-2')
  })

  it('is keyed on the number alone, so it is stable across calls', () => {
    expect(speakerTone(3)).toEqual(speakerTone(3))
  })

  it('falls back to the first tone for a malformed number instead of throwing', () => {
    expect(speakerTone(-1)).toEqual(speakerTone(0))
    expect(speakerTone(Number.NaN)).toEqual(speakerTone(0))
    expect(speakerTone(1.5)).toEqual(speakerTone(0))
  })
})

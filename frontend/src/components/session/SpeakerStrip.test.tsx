import { describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { Utterance } from '@/types/transcription'
import { SpeakerStrip } from './SpeakerStrip'

function turn(speaker: number, start: number, end: number): Utterance {
  return { id: start, speaker, start, end, text: 'x', words: [] }
}

const TURNS = [turn(0, 0, 30), turn(1, 36, 40), turn(0, 40, 60)]

function renderStrip(props: Partial<React.ComponentProps<typeof SpeakerStrip>> = {}) {
  const onSeek = props.onSeek ?? vi.fn()
  render(
    <SpeakerStrip
      utterances={TURNS}
      speakerMap={{ '0': 'Ana Vidal' }}
      duration={60}
      currentTime={0}
      {...props}
      onSeek={onSeek}
    />,
  )
  return { onSeek }
}

describe('SpeakerStrip', () => {
  it('is hidden from assistive technology, which gets the speaking-time shares instead', () => {
    renderStrip()
    expect(screen.getByTestId('speaker-strip')).toHaveAttribute('aria-hidden', 'true')
    expect(screen.getByText('Speaking time: Ana Vidal 93%, Speaker 2 7%')).toHaveClass('sr-only')
  })

  /** Lays the lanes box out at 320 x 10 px from x = 100, y = 50 (two lanes). */
  function placeLanes() {
    const lanes = screen.getByTestId('speaker-strip').querySelector('[data-strip-lanes]') as HTMLElement
    vi.spyOn(lanes, 'getBoundingClientRect').mockReturnValue({
      left: 100,
      top: 50,
      width: 320,
      height: 10,
    } as DOMRect)
  }

  it('names each segment by speaker and start time, and seeks there on click', async () => {
    const user = userEvent.setup()
    const { onSeek } = renderStrip()
    const strip = screen.getByTestId('speaker-strip')
    const segment = strip.querySelector('[title="Speaker 2 · 00:36"]') as HTMLElement
    expect(segment).not.toBeNull()
    // One target, out of the tab order: the slider and the transcript are the
    // keyboard path.
    expect(strip.tagName).toBe('BUTTON')
    expect(strip).toHaveAttribute('tabindex', '-1')
    placeLanes()
    // Second lane (speaker 2), 38 s in: 100 + 320 * 38 / 60.
    await user.pointer({ keys: '[MouseLeft]', target: segment, coords: { clientX: 302.6, clientY: 58 } })
    expect(onSeek).toHaveBeenCalledWith(36)
  })

  it('reads the lane from the pointer height, and seeks to the turn playing off a segment', () => {
    const { onSeek } = renderStrip()
    placeLanes()
    const strip = screen.getByTestId('speaker-strip')
    // Top lane (speaker 1), 10 s in: inside its first turn.
    fireEvent.click(strip, { clientX: 100 + (320 * 10) / 60, clientY: 51 })
    expect(onSeek).toHaveBeenLastCalledWith(0)
    // Bottom lane (speaker 2) has nothing at 10 s: the turn playing then.
    fireEvent.click(strip, { clientX: 100 + (320 * 10) / 60, clientY: 59 })
    expect(onSeek).toHaveBeenLastCalledWith(0)
    // In the pause between 30 s and 36 s nobody speaks: the moment itself.
    fireEvent.click(strip, { clientX: 100 + (320 * 33) / 60, clientY: 51 })
    expect(onSeek).toHaveBeenLastCalledWith(33)
  })

  // WCAG 2.5.8: with a mouse the target is at least 24 px tall; a finger gets
  // no 4 px target at all, the scrubber below is its control.
  it('is a 24 px target for a mouse and inert to touch', () => {
    renderStrip()
    expect(screen.getByTestId('speaker-strip')).toHaveClass(
      'pointer-fine:min-h-6',
      'pointer-coarse:pointer-events-none',
    )
  })

  it('keeps focus where it was when the strip is pressed', () => {
    renderStrip()
    const pressed = fireEvent.mouseDown(screen.getByTestId('speaker-strip'))
    expect(pressed).toBe(false)
  })

  it('marks the playing turn', () => {
    renderStrip({ currentTime: 38 })
    const playing = screen.getByTestId('speaker-strip').querySelectorAll<HTMLElement>('[data-playing="true"]')
    expect(playing).toHaveLength(1)
    // Ink, not green: green is one of the speaker marks.
    expect(playing[0]).toHaveClass('bg-foreground')
    expect(playing[0]!.style.left).toBe('60%')
    expect(playing[0]!.style.width).toBe(`${(4 / 60) * 100}%`)
  })

  it('marks nothing in a gap between turns', () => {
    renderStrip({ currentTime: 33 })
    expect(screen.getByTestId('speaker-strip').querySelector('[data-playing="true"]')).toBeNull()
  })

  describe('on a two-hour hearing, where turns merge', () => {
    // 720 alternating ten-second turns merge to one segment per lane at 320 px.
    const HEARING = Array.from({ length: 720 }, (_, i) => turn(i % 2, i * 10, i * 10 + 9.5))

    it('colours only the playing turn, not the merged lane', () => {
      renderStrip({ utterances: HEARING, duration: 7200, currentTime: 3605 })
      const strip = screen.getByTestId('speaker-strip')
      const playing = strip.querySelectorAll<HTMLElement>('[data-playing="true"]')
      expect(playing).toHaveLength(1)
      expect(parseFloat(playing[0]!.style.left)).toBeCloseTo(50, 5)
      expect(parseFloat(playing[0]!.style.width)).toBeLessThan(1)
      for (const segment of strip.querySelectorAll('[title]')) {
        expect(segment).not.toHaveClass('bg-foreground')
      }
    })

    it('seeks by where the click landed, not to the start of the hearing', () => {
      const { onSeek } = renderStrip({ utterances: HEARING, duration: 7200 })
      placeLanes()

      fireEvent.click(screen.getByTestId('speaker-strip'), { clientX: 250, clientY: 51 })

      // Speaker 1's lane, 150 of 320 px in: the turn at or before about 3375 s.
      expect(onSeek).toHaveBeenCalledWith(3360)
    })
  })

  it('falls back to the last turn end while the duration is unknown', () => {
    renderStrip({ duration: 0 })
    expect(screen.getByTestId('speaker-strip')).toBeInTheDocument()
  })

  it('draws nothing for a session without turns', () => {
    renderStrip({ utterances: [] })
    expect(screen.queryByTestId('speaker-strip')).not.toBeInTheDocument()
  })
})

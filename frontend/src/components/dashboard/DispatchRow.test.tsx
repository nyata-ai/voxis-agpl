import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import { DispatchRow } from './DispatchRow'
import type { DashboardStats } from '@/types/dashboard'

const baseStats: DashboardStats = {
  total_media: 0,
  processing_count: 0,
  encrypting_count: 0,
  transcribing_count: 0,
  completed_transcriptions: 0,
  completed_this_month: 0,
  completed_last_month: 0,
  seconds_this_month: 0,
  last_completed_at: null,
}

describe('DispatchRow', () => {
  beforeEach(() => {
    // Pin "now" to 2026-05-23 so month-range and lede text are deterministic.
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-05-23T12:00:00Z'))
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  /** Each figure is one sentence with the number set large inside it. */
  function sentence(text: string) {
    return screen.getByText((_, element) => element?.tagName === 'P' && element.textContent === text)
  }

  it('says each figure as a sentence, with no Volume/Output eyebrows', () => {
    render(<DispatchRow stats={{ ...baseStats, seconds_this_month: 16200, completed_this_month: 7 }} />)
    expect(sentence('4.5 hours transcribed')).toBeInTheDocument()
    expect(sentence('7 transcripts finished')).toBeInTheDocument()
    expect(screen.queryByText('Volume')).not.toBeInTheDocument()
    expect(screen.queryByText('Output')).not.toBeInTheDocument()
  })

  it('sets the number large and tabular inside its sentence', () => {
    render(<DispatchRow stats={{ ...baseStats, completed_this_month: 7 }} />)
    expect(screen.getByText('7')).toHaveClass('text-page', 'tabular-nums', 'text-foreground')
  })

  it('no longer carries an In-motion cell — the Desk band reports in-flight work', () => {
    render(
      <DispatchRow
        stats={{
          ...baseStats,
          processing_count: 3,
          transcribing_count: 2,
          encrypting_count: 1,
        }}
      />,
    )
    expect(screen.queryByText('In progress')).not.toBeInTheDocument()
    expect(screen.queryByText('2 transcribing · 1 encrypting')).not.toBeInTheDocument()
    expect(screen.queryByText(/all clear/)).not.toBeInTheDocument()
  })

  it('says zero plainly on a fresh month', () => {
    render(<DispatchRow stats={baseStats} />)
    expect(sentence('0 minutes transcribed')).toBeInTheDocument()
    expect(sentence('0 transcripts finished')).toBeInTheDocument()
    expect(screen.getByText('fresh month')).toBeInTheDocument()
    expect(screen.getByText('none finished yet')).toBeInTheDocument()
  })

  it('formats hours with one decimal when >= 1h', () => {
    render(<DispatchRow stats={{ ...baseStats, seconds_this_month: 98640 }} />)
    expect(sentence('27.4 hours transcribed')).toBeInTheDocument()
  })

  it('uses the singular for exactly one', () => {
    render(<DispatchRow stats={{ ...baseStats, seconds_this_month: 3600, completed_this_month: 1 }} />)
    expect(sentence('1 hour transcribed')).toBeInTheDocument()
    expect(sentence('1 transcript finished')).toBeInTheDocument()
  })

  it('switches to minutes when under an hour', () => {
    render(<DispatchRow stats={{ ...baseStats, seconds_this_month: 1800 }} />)
    expect(sentence('30 minutes transcribed')).toBeInTheDocument()
  })

  it('compares with last month in words: more', () => {
    render(
      <DispatchRow
        stats={{
          ...baseStats,
          completed_this_month: 18,
          completed_last_month: 15,
        }}
      />,
    )
    expect(sentence('18 transcripts finished')).toBeInTheDocument()
    expect(screen.getByText('3 more than April')).toBeInTheDocument()
  })

  it('compares with last month in words: fewer', () => {
    render(<DispatchRow stats={{ ...baseStats, completed_this_month: 7, completed_last_month: 9 }} />)
    expect(screen.getByText('2 fewer than April')).toBeInTheDocument()
  })

  it('shows "first this month" when last month was zero', () => {
    render(
      <DispatchRow stats={{ ...baseStats, completed_this_month: 4, completed_last_month: 0 }} />,
    )
    expect(screen.getByText('first this month')).toBeInTheDocument()
  })

  it('wraps previous-month name to December when current month is January', () => {
    vi.setSystemTime(new Date('2026-01-12T09:00:00Z'))
    render(
      <DispatchRow
        stats={{
          ...baseStats,
          completed_this_month: 7,
          completed_last_month: 4,
        }}
      />,
    )
    expect(screen.getByText('3 more than December')).toBeInTheDocument()
  })
})

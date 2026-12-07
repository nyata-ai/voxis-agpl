import { describe, it, expect, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { LanguageSelector } from './LanguageSelector'

describe('LanguageSelector', () => {
  it('lists regional languages first, then the rest A to Z', () => {
    render(<LanguageSelector languages={['auto']} onChange={vi.fn()} />)
    const names = screen.getAllByRole('option').map((o) => o.textContent)
    expect(names.slice(0, 6)).toEqual([
      'Indonesian',
      'English',
      'Malay',
      'Chinese',
      'Javanese',
      'Sundanese',
    ])
    const rest = names.slice(6) as string[]
    expect(rest).toEqual([...rest].sort((a, b) => a.localeCompare(b, 'en')))
  })

  it('filters by what is typed and says so when nothing matches', async () => {
    const user = userEvent.setup()
    render(<LanguageSelector languages={['auto']} onChange={vi.fn()} />)
    await user.type(screen.getByRole('combobox'), 'ger')
    expect(screen.getAllByRole('option').map((o) => o.textContent)).toEqual(['German'])
    await user.clear(screen.getByRole('combobox'))
    await user.type(screen.getByRole('combobox'), 'zzz')
    expect(screen.queryByRole('option')).not.toBeInTheDocument()
    expect(screen.getByText('No language matches your search.')).toBeInTheDocument()
  })

  it('marks a pick with aria-selected, a stone fill and a chip, never the green primary', () => {
    render(<LanguageSelector languages={['id', 'en']} onChange={vi.fn()} />)
    const option = screen.getByRole('option', { name: 'Indonesian' })
    expect(option).toHaveAttribute('aria-selected', 'true')
    expect(option).toHaveClass('bg-accent', 'font-semibold')
    expect(option.className).not.toMatch(/bg-primary/)
    expect(screen.getByRole('button', { name: 'Remove Indonesian' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /auto-detect/i })).toHaveAttribute('aria-pressed', 'false')
  })

  it('removes a language from its chip, and falls back to auto-detect with none left', async () => {
    const user = userEvent.setup()
    const onChange = vi.fn()
    render(<LanguageSelector languages={['id']} onChange={onChange} />)
    await user.click(screen.getByRole('button', { name: 'Remove Indonesian' }))
    expect(onChange).toHaveBeenCalledWith(['auto'])
  })

  it('picks with the keyboard: arrows move, Enter toggles', async () => {
    const user = userEvent.setup()
    const onChange = vi.fn()
    render(<LanguageSelector languages={['auto']} onChange={onChange} />)
    await user.click(screen.getByRole('combobox'))
    await user.keyboard('{ArrowDown}{Enter}')
    expect(onChange).toHaveBeenCalledWith(['en'])
  })

  it('leaves Enter and the arrows to the IME while it is composing', async () => {
    const user = userEvent.setup()
    const onChange = vi.fn()
    render(<LanguageSelector languages={['auto']} onChange={onChange} />)
    const search = screen.getByRole('combobox')
    await user.click(search)
    fireEvent.keyDown(search, { key: 'ArrowDown', isComposing: true })
    fireEvent.keyDown(search, { key: 'Enter', isComposing: true })
    expect(onChange).not.toHaveBeenCalled()
    await user.keyboard('{ArrowDown}{Enter}')
    expect(onChange).toHaveBeenCalledWith(['en'])
  })

  it('stops at five languages', async () => {
    const user = userEvent.setup()
    const onChange = vi.fn()
    render(<LanguageSelector languages={['id', 'en', 'ms', 'zh', 'jv']} onChange={onChange} />)
    const option = screen.getByRole('option', { name: 'Sundanese' })
    expect(option).toHaveAttribute('aria-disabled', 'true')
    await user.click(option)
    expect(onChange).not.toHaveBeenCalled()
  })
})

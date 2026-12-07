import { afterEach, describe, expect, it } from 'vitest'
import { hasOpenLayer, playerShortcutFor, stepRung, type ShortcutKey } from './player-shortcuts'

function press(key: string, overrides: Partial<ShortcutKey> = {}): ShortcutKey {
  return {
    key,
    ctrlKey: false,
    metaKey: false,
    altKey: false,
    repeat: false,
    target: document.body,
    ...overrides,
  }
}

function element(html: string): Element {
  const host = document.createElement('div')
  host.innerHTML = html
  document.body.appendChild(host)
  return host.firstElementChild!.querySelector('[data-target]') ?? host.firstElementChild!
}

describe('playerShortcutFor', () => {
  afterEach(() => {
    document.body.innerHTML = ''
  })

  it('maps Space and K to play/pause, J and L to the skips, < and > to speed, ? to help', () => {
    expect(playerShortcutFor(press(' '))).toBe('toggle')
    expect(playerShortcutFor(press('k'))).toBe('toggle')
    expect(playerShortcutFor(press('K'))).toBe('toggle')
    expect(playerShortcutFor(press('j'))).toBe('back')
    expect(playerShortcutFor(press('l'))).toBe('forward')
    expect(playerShortcutFor(press('<'))).toBe('slower')
    expect(playerShortcutFor(press('>'))).toBe('faster')
    expect(playerShortcutFor(press('?'))).toBe('help')
    expect(playerShortcutFor(press('x'))).toBeNull()
  })

  it('leaves browser and system shortcuts alone', () => {
    expect(playerShortcutFor(press('k', { ctrlKey: true }))).toBeNull()
    expect(playerShortcutFor(press('l', { metaKey: true }))).toBeNull()
    expect(playerShortcutFor(press('j', { altKey: true }))).toBeNull()
  })

  it('ignores every key while typing', () => {
    for (const html of [
      '<input />',
      '<textarea></textarea>',
      '<select><option>a</option></select>',
      '<div contenteditable="true"><span data-target>x</span></div>',
    ]) {
      const target = element(html)
      expect(playerShortcutFor(press('k', { target }))).toBeNull()
      expect(playerShortcutFor(press(' ', { target }))).toBeNull()
    }
  })

  it('leaves Space to a focused control, but still takes the letters there', () => {
    for (const html of [
      '<button>Play</button>',
      '<a href="/x">Link</a>',
      '<span role="slider" tabindex="0"></span>',
      '<button role="switch"></button>',
      '<button role="tab"></button>',
      '<button><span data-target>inner</span></button>',
    ]) {
      const target = element(html)
      expect(playerShortcutFor(press(' ', { target }))).toBeNull()
      expect(playerShortcutFor(press('k', { target }))).toBe('toggle')
    }
  })

  it('repeats the skips and speed steps on a held key, but not play/pause or help', () => {
    expect(playerShortcutFor(press('l', { repeat: true }))).toBe('forward')
    expect(playerShortcutFor(press('>', { repeat: true }))).toBe('faster')
    expect(playerShortcutFor(press('k', { repeat: true }))).toBeNull()
    expect(playerShortcutFor(press('?', { repeat: true }))).toBeNull()
  })
})

describe('hasOpenLayer', () => {
  afterEach(() => {
    document.body.innerHTML = ''
  })

  it('sees an open dialog, menu or list', () => {
    expect(hasOpenLayer()).toBe(false)
    for (const role of ['dialog', 'alertdialog', 'menu', 'listbox']) {
      document.body.innerHTML = `<div role="${role}"></div>`
      expect(hasOpenLayer()).toBe(true)
    }
  })
})

describe('stepRung', () => {
  const rungs = [0.75, 1, 1.25, 1.5, 2]

  it('steps one rung and stops at either end', () => {
    expect(stepRung(rungs, 1, 1)).toBe(1.25)
    expect(stepRung(rungs, 1, -1)).toBe(0.75)
    expect(stepRung(rungs, 2, 1)).toBe(2)
    expect(stepRung(rungs, 0.75, -1)).toBe(0.75)
  })

  it('keeps an unknown rate as it is', () => {
    expect(stepRung(rungs, 1.1, 1)).toBe(1.1)
  })
})

import { useEffect, useRef } from 'react'

/** What a player shortcut does. */
export type PlayerShortcut = 'toggle' | 'back' | 'forward' | 'slower' | 'faster' | 'help'

/** The part of a `KeyboardEvent` the mapping reads, so it can be tested without
 *  a DOM event. */
export interface ShortcutKey {
  key: string
  ctrlKey: boolean
  metaKey: boolean
  altKey: boolean
  repeat: boolean
  target: EventTarget | null
}

/** Where typing happens: every key belongs to the field. */
const TEXT_ENTRY = 'input, textarea, select, [contenteditable=""], [contenteditable="true"]'

/** Controls that Space presses. Space on one of these is the control's own, so
 *  the player leaves it alone; the letter shortcuts still work there. */
const SPACE_OWNERS =
  'button, a[href], summary, [role="button"], [role="link"], [role="slider"], [role="switch"], ' +
  '[role="checkbox"], [role="radio"], [role="tab"], [role="option"], [role="menuitem"], [role="combobox"]'

/** Open layers that own the keyboard while they are up: dialogs, menus, and
 *  the speed list. */
const OPEN_LAYERS = '[role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"]'

/** Keys that hold their action while held down. Play/pause and the help
 *  dialog would flicker on a held key. */
const REPEATABLE: ReadonlySet<PlayerShortcut> = new Set(['back', 'forward', 'slower', 'faster'])

/** The key's action, before any check of where focus is. `<` and `>` are read
 *  as characters, so they work on any keyboard layout (Shift+, and Shift+. on a
 *  US one). */
function actionFor(key: string): PlayerShortcut | null {
  switch (key) {
    case ' ':
    case 'k':
    case 'K':
      return 'toggle'
    case 'j':
    case 'J':
      return 'back'
    case 'l':
    case 'L':
      return 'forward'
    case '<':
      return 'slower'
    case '>':
      return 'faster'
    case '?':
      return 'help'
    default:
      return null
  }
}

function asElement(target: EventTarget | null): Element | null {
  return target instanceof Element ? target : null
}

/**
 * The shortcut a key press asks for, or null when the player must leave it
 * alone: a modifier is held (browser and system shortcuts), focus is in a
 * text field, or Space would press the focused control.
 */
export function playerShortcutFor(event: ShortcutKey): PlayerShortcut | null {
  if (event.ctrlKey || event.metaKey || event.altKey) return null
  const action = actionFor(event.key)
  if (!action) return null
  if (event.repeat && !REPEATABLE.has(action)) return null
  const target = asElement(event.target)
  if (target?.closest(TEXT_ENTRY)) return null
  if (event.key === ' ' && target?.closest(SPACE_OWNERS)) return null
  return action
}

/** The next speed rung up (`direction` 1) or down (-1) from `current`,
 *  staying on the end rung at either end. `rungs` is sorted and, as
 *  `speedRungs` guarantees, holds `current`. */
export function stepRung(rungs: readonly number[], current: number, direction: 1 | -1): number {
  const index = rungs.indexOf(current)
  if (index === -1) return current
  return rungs[Math.min(rungs.length - 1, Math.max(0, index + direction))] ?? current
}

/** Whether a dialog, menu or open list is up, which then owns the keyboard. */
export function hasOpenLayer(root: ParentNode = document): boolean {
  return root.querySelector(OPEN_LAYERS) !== null
}

/**
 * Listens for the player's shortcuts on the whole page while `enabled`. The
 * handler is read through a ref, so the listener subscribes once rather than
 * on every tick of the playback clock.
 */
export function usePlayerShortcuts(
  enabled: boolean,
  onShortcut: (action: PlayerShortcut) => void,
): void {
  const handlerRef = useRef(onShortcut)
  useEffect(() => {
    handlerRef.current = onShortcut
  }, [onShortcut])

  useEffect(() => {
    if (!enabled) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented) return
      const action = playerShortcutFor(event)
      if (!action || hasOpenLayer()) return
      // Space would otherwise also scroll the page.
      event.preventDefault()
      handlerRef.current(action)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [enabled])
}

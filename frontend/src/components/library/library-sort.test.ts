import { describe, expect, it } from 'vitest'
import type { LibraryItem } from '@/components/dashboard/library'
import { readSortParam, sortLibrary } from './library-sort'

function row(key: string, overrides: Partial<LibraryItem> = {}): LibraryItem {
  return {
    key,
    title: key,
    to: `/media/${key}`,
    timestamp: 0,
    status: 'completed',
    kind: 'media',
    variant: 'audio',
    privilege: false,
    languages: [],
    retranscribable: false,
    signature: key,
    ...overrides,
  }
}

const keys = (items: LibraryItem[]) => items.map((item) => item.key)

describe('sortLibrary', () => {
  it('compares names in the reader language, numbers by value, untitled last', () => {
    const items = [row('Part 10'), row('untitled', { title: '  ' }), row('part 2'), row('Ärzte')]
    expect(keys(sortLibrary(items, 'name', 'de'))).toEqual(['Ärzte', 'part 2', 'Part 10', 'untitled'])
  })

  it('puts rows without a known length last, newest first among equals', () => {
    const items = [
      row('short', { durationSeconds: 60, timestamp: 3 }),
      row('unknown', { timestamp: 9 }),
      row('long-old', { durationSeconds: 600, timestamp: 1 }),
      row('long-new', { durationSeconds: 600, timestamp: 2 }),
    ]
    expect(keys(sortLibrary(items, 'longest', 'en'))).toEqual(['long-new', 'long-old', 'short', 'unknown'])
  })

  it('leaves the input untouched', () => {
    const items = [row('a', { timestamp: 1 }), row('b', { timestamp: 2 })]
    sortLibrary(items, 'newest', 'en')
    expect(keys(items)).toEqual(['a', 'b'])
  })
})

describe('readSortParam', () => {
  it('accepts the four orders and reads anything else as newest', () => {
    expect(readSortParam('oldest')).toBe('oldest')
    expect(readSortParam('name')).toBe('name')
    expect(readSortParam('<script>')).toBe('newest')
    expect(readSortParam(null)).toBe('newest')
  })
})

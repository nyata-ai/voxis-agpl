import { describe, expect, it } from 'vitest'
import type { ActivityItem } from '@/types/activity'
import type { TFunction } from 'i18next'
import { activityIntake, activityNamedSteps, activityStageKey, activitySteps, elapsedLabel } from './activity-labels'

function item(overrides: Partial<ActivityItem>): ActivityItem {
  return {
    kind: 'transcription',
    ref_id: 'tr-1',
    link: '/transcriptions/tr-1',
    stage: 'transcribing',
    status: 'in_progress',
    started_at: '2026-11-02T00:00:00Z',
    ...overrides,
  }
}

describe('activity labels', () => {
  it('maps stages to common namespace activity keys', () => {
    expect(activityStageKey('stitching')).toBe('activity.stage.stitching')
    expect(activityStageKey('summarizing')).toBe('activity.stage.summarizing')
  })
})

describe('activitySteps', () => {
  it('draws Saving → Ready for a recording', () => {
    expect(activitySteps(item({ kind: 'recording', stage: 'stitching' }))).toEqual(['current', 'pending'])
    expect(activitySteps(item({ kind: 'recording', stage: 'ready', status: 'completed' }))).toEqual(['done', 'done'])
    expect(activitySteps(item({ kind: 'recording', status: 'failed' }))).toEqual(['failed', 'pending'])
  })

  it('leaves the briefing step out until briefings are running', () => {
    expect(activitySteps(item({}))).toEqual(['current', 'pending'])
    expect(
      activitySteps(item({ stage: 'summarizing', detail: { terminal: 2, total: 4 } })),
    ).toEqual(['done', 'current', 'pending'])
  })

  it('fills every step when the job is ready and marks a failure in place', () => {
    expect(activitySteps(item({ stage: 'ready', status: 'completed' }))).toEqual(['done', 'done'])
    expect(activitySteps(item({ status: 'failed' }))).toEqual(['failed', 'pending'])
  })
})

describe('activityIntake', () => {
  it('tells record and upload apart', () => {
    expect(activityIntake(item({ kind: 'recording', link: undefined }))).toBe('record')
    expect(activityIntake(item({}))).toBe('upload')
  })
})

describe('activityNamedSteps', () => {
  // Echoes the key (and the briefing counts) so the test reads the mapping.
  const t = ((key: string, options?: { terminal?: number; total?: number }) =>
    options?.total ? `${key} ${options.terminal}/${options.total}` : key) as unknown as TFunction

  it('names each step in the same order as activitySteps', () => {
    expect(activityNamedSteps(item({ kind: 'recording', stage: 'stitching' }), t)).toEqual([
      { label: 'activity.stage.stitching', state: 'current' },
      { label: 'activity.stage.ready', state: 'pending' },
    ])
    expect(
      activityNamedSteps(item({ stage: 'summarizing', detail: { terminal: 2, total: 4 } }), t),
    ).toEqual([
      { label: 'activity.stage.transcribing', state: 'done' },
      { label: 'activity.stage.summarizing 2/4', state: 'current' },
      { label: 'activity.stage.ready', state: 'pending' },
    ])
  })
})

describe('elapsedLabel', () => {
  const start = '2026-11-02T00:00:00Z'
  const at = (seconds: number) => Date.parse(start) + seconds * 1000

  it('rolls up from seconds to minutes, hours and days, never mixed', () => {
    expect(elapsedLabel(start, at(42), 'en')).toBe('42 seconds ago')
    expect(elapsedLabel(start, at(5 * 60 + 30), 'en')).toBe('5 minutes ago')
    expect(elapsedLabel(start, at(3 * 3600 + 59 * 60), 'en')).toBe('3 hours ago')
    expect(elapsedLabel(start, at(2 * 86_400 + 5 * 3600), 'en')).toBe('2 days ago')
  })

  // The same wait in each UI language, in its own words and units.
  it.each([
    ['id', '5 menit yang lalu'],
    ['de', 'vor 5 Minuten'],
    ['zh-CN', '5分钟前'],
  ])('speaks %s natively', (locale, expected) => {
    expect(elapsedLabel(start, at(5 * 60), locale)).toBe(expected)
  })

  it('never reads a clock that runs ahead of the server as negative', () => {
    expect(elapsedLabel(start, at(-30), 'en')).toBe('0 seconds ago')
  })

  it('returns nothing for a timestamp it cannot read', () => {
    expect(elapsedLabel('not a date', at(0), 'en')).toBe('')
  })
})

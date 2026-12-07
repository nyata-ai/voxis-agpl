import { describe, expect, it } from 'vitest'
import type { SummaryDetail } from '@/types/summary'
import {
  citationSource,
  speakerAt,
  speakerNamesChangedSince,
  suggestedNamesIn,
  type BriefingSpeakers,
} from './briefing-speakers'

const utterances = [
  { id: 0, speaker: 0, start: 0, end: 10, text: 'One.', words: [] },
  { id: 1, speaker: 2, start: 10.2, end: 20, text: 'Two.', words: [] },
  { id: 2, speaker: 1, start: 25, end: 30, text: 'Three.', words: [] },
]

const speakers: BriefingSpeakers = {
  utterances,
  speakerMap: { '0': 'Ana Vidal', '1': '  ' },
  suggestedSpeakerMap: {
    '1': { name: 'Tomas Bergh', evidence: '', confidence: 'medium' },
    '2': { name: 'Daniel Fisk', evidence: '', confidence: 'high' },
  },
}

function summary(overrides: Partial<SummaryDetail>): SummaryDetail {
  return {
    id: 's-1',
    organization_id: 'org-1',
    transcription_id: 'tx-1',
    summary_type: 'general',
    status: 'completed',
    word_count: 1,
    prompt_tokens: 1,
    completion_tokens: 1,
    high_stakes: false,
    review_status: 'skipped',
    created_at: '2026-08-01T10:00:00Z',
    ...overrides,
  }
}

const label = (speaker: number) => `Speaker ${speaker + 1}`

describe('speakerAt', () => {
  it('finds the turn a time falls in, and the last turn before a gap', () => {
    expect(speakerAt(utterances, 5)).toBe(0)
    expect(speakerAt(utterances, 10.1)).toBe(2) // a rounded start of the next turn
    expect(speakerAt(utterances, 22)).toBe(2) // a pause belongs to the turn before
    expect(speakerAt(utterances, 27)).toBe(1)
    expect(speakerAt(utterances, 99)).toBe(1)
    expect(speakerAt([], 5)).toBeUndefined()
  })
})

describe('citationSource', () => {
  it('treats a blank confirmed name as no name', () => {
    const source = citationSource({ id: 'c', speaker: 'Tomas Bergh', start_seconds: 25 }, speakers, label)
    expect(source).toEqual({ speaker: 'Speaker 2', suggested: 'Tomas Bergh', time: 25 })
  })

  it('matches a suggestion regardless of case and spacing', () => {
    const source = citationSource({ id: 'c', speaker: ' daniel fisk ', start_seconds: 12 }, speakers, label)
    expect(source.suggested).toBe('Daniel Fisk')
  })

  it('falls back to the citation name without a usable time', () => {
    expect(citationSource({ id: 'c', speaker: 'Sari', start_seconds: -1 }, speakers, label)).toEqual({
      speaker: 'Sari',
      time: undefined,
    })
  })
})

describe('suggestedNamesIn', () => {
  it('counts each unconfirmed suggestion the briefing uses, once', () => {
    const found = suggestedNamesIn(
      summary({ content: 'Daniel Fisk agreed. Later daniel fisk checked.', citations: [] }),
      speakers,
    )
    expect(found).toEqual(['Daniel Fisk'])
  })

  it('finds names in structured action owners', () => {
    const actions = summary({
      summary_type: 'action_items',
      structured_content: {
        schema_version: 'structured_summary_v1',
        matrix_language: 'en',
        items: [
          {
            id: 'a1',
            kind: 'action_item',
            text: 'Update the plans.',
            owner: 'Tomas Bergh',
            deadline: null,
            speaker: null,
            citation_ids: ['c1'],
          },
        ],
      },
    })
    expect(suggestedNamesIn(actions, speakers)).toEqual(['Tomas Bergh'])
  })

  it('ignores a suggestion for a speaker who already has a name', () => {
    const named = { ...speakers, speakerMap: { '2': 'Daniel F.' } }
    expect(suggestedNamesIn(summary({ content: 'Daniel Fisk agreed.' }), named)).toEqual([])
  })

  it('finds nothing without suggestions', () => {
    expect(suggestedNamesIn(summary({ content: 'Daniel Fisk' }), undefined)).toEqual([])
  })
})

describe('speakerNamesChangedSince', () => {
  const structured = {
    schema_version: 'structured_summary_v1',
    matrix_language: 'en',
    paragraphs: [{ id: 'p1', text: 'Text.', speaker: null, citation_ids: ['c1'] }],
  }

  it('is true when a cited briefing comes back without its sources', () => {
    const stale = summary({
      structured_content: structured,
      generation_metadata: { source_version: 'summary_source_v1' },
    })
    expect(speakerNamesChangedSince(stale)).toBe(true)
  })

  it('is false while the sources are still there', () => {
    const fresh = summary({
      structured_content: structured,
      generation_metadata: { source_version: 'summary_source_v1' },
      citations: [{ id: 'c1', start_seconds: 1 }],
    })
    expect(speakerNamesChangedSince(fresh)).toBe(false)
  })

  // A briefing from before sources were recorded never had citations to lose.
  it('is false for a legacy briefing with no source version', () => {
    expect(speakerNamesChangedSince(summary({ structured_content: structured }))).toBe(false)
  })
})

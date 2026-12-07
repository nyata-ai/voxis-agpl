import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { BriefingPane } from './BriefingPane'
import { toLenses } from './lenses'
import type { SessionBriefingControls, SessionLens } from './session-view'
import type { SummaryDetail, SummaryType } from '@/types/summary'
import type { SummaryProfile } from '@/types/settings'
import type { BriefingSpeakers } from '@/components/summary/briefing-speakers'

interface SummaryQueryResult {
  data: SummaryDetail | undefined
  isLoading: boolean
  isError?: boolean
}

const useSummaryDetailMock = vi.fn(
  (_id: string): SummaryQueryResult => ({ data: undefined, isLoading: false })
)

vi.mock('@/hooks/useSummary', () => ({
  useSummaryDetail: (id: string) => useSummaryDetailMock(id),
}))

function summary(overrides: Partial<SummaryDetail> & { id: string }): SummaryDetail {
  return {
    organization_id: 'org-1',
    transcription_id: 'tx-1',
    summary_type: 'general',
    status: 'completed',
    word_count: 10,
    prompt_tokens: 100,
    completion_tokens: 50,
    high_stakes: false,
    review_status: 'skipped',
    created_at: '2026-08-01T10:00:00Z',
    ...overrides,
  }
}

function controls(overrides: Partial<SessionBriefingControls> = {}): SessionBriefingControls {
  return {
    generateType: vi.fn(),
    generateTypeError: null,
    generateAll: vi.fn(),
    isGeneratingAll: false,
    error: null,
    regenerate: vi.fn(),
    regenerateError: null,
    ...overrides,
  }
}

interface PaneProps {
  lenses: SessionLens[]
  briefing?: SessionBriefingControls
  activeLens?: SummaryType
  onActiveLensChange?: (type: SummaryType) => void
  defaultSummaryProfile?: SummaryProfile
  summaryProfilesEnabled?: boolean
  onCitationSeek?: (startSeconds: number) => void
  speakers?: BriefingSpeakers
  onOpenSpeakers?: () => void
  hideHeading?: boolean
}

/** The tab is controlled by the reader shell, so every render supplies it. */
function renderPane(props: PaneProps) {
  const briefing = props.briefing ?? controls()
  const onActiveLensChange = props.onActiveLensChange ?? vi.fn()
  const element = (next: PaneProps) => (
    <BriefingPane
      lenses={next.lenses}
      briefing={briefing}
      activeLens={next.activeLens ?? 'general'}
      onActiveLensChange={onActiveLensChange}
      defaultSummaryProfile={next.defaultSummaryProfile}
      summaryProfilesEnabled={next.summaryProfilesEnabled}
      onCitationSeek={next.onCitationSeek}
      speakers={next.speakers}
      onOpenSpeakers={next.onOpenSpeakers}
      hideHeading={next.hideHeading}
    />
  )
  const view = render(element(props))
  /** The shell owns `activeLens`, so switching tabs is a re-render from above. */
  const rerenderPane = (next: Partial<PaneProps> = {}) =>
    view.rerender(element({ ...props, ...next }))
  return { ...view, briefing, onActiveLensChange, rerenderPane }
}

const allGenerated = toLenses([
  summary({ id: 's-general', summary_type: 'general' }),
  summary({ id: 's-key', summary_type: 'key_points' }),
  summary({ id: 's-actions', summary_type: 'action_items' }),
  summary({ id: 's-qa', summary_type: 'q_and_a' }),
])

/** One lens's segment, by its localized short label. */
function tab(name: string) {
  return screen.getByRole('tab', { name: new RegExp(name) })
}

describe('BriefingPane', () => {
  beforeEach(() => {
    useSummaryDetailMock.mockReset()
    useSummaryDetailMock.mockReturnValue({ data: undefined, isLoading: false, isError: false })
  })

  it('anchors the band so a ?lens deep link has something to scroll to', () => {
    const { container } = renderPane({ lenses: allGenerated })
    const band = container.querySelector('[data-testid="briefing-band"]')
    expect(band).toHaveAttribute('id', 'briefing')
    expect(band).toHaveAttribute('aria-labelledby', 'briefing-pane-title')
  })

  it('heads the pane "Summaries"', () => {
    renderPane({ lenses: allGenerated })
    expect(screen.getByRole('heading', { level: 2, name: 'Summaries' })).toBeInTheDocument()
  })

  // Regenerate, Show sources and Copy belong to the briefing being read, so
  // they sit under it as its footer rather than beside the tabs.
  it('draws the tools of the open briefing as a footer under its text', () => {
    renderPane({ lenses: allGenerated, activeLens: 'general' })
    const tools = screen.getByTestId('briefing-tools')
    const panel = screen.getByRole('tabpanel')
    expect(panel.compareDocumentPosition(tools) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(tools).toHaveClass('border-t')
    expect(within(tools).getByRole('button', { name: 'Regenerate' })).toBeInTheDocument()
  })

  it('renders one tab per lens in SUMMARY_TYPE_ORDER', () => {
    renderPane({ lenses: allGenerated })

    const tabs = screen.getAllByRole('tab')
    // The short names: four segments share a 340 px rail.
    expect(tabs.map((element) => element.textContent)).toEqual([
      'Summary',
      'Key points',
      'To-dos',
      'Q&A',
    ])
  })

  describe('tab accessibility', () => {
    // A segmented control: the open briefing white on a stone track, the
    // others quiet text on the track itself.
    it('draws the briefing types as a segmented control', () => {
      renderPane({ lenses: allGenerated, activeLens: 'key_points' })
      expect(screen.getByRole('tablist')).toHaveClass('bg-muted', 'rounded-lg')
      expect(tab('Key points')).toHaveClass(
        'data-[state=active]:bg-card',
        'data-[state=active]:text-foreground',
        'text-ink-faint',
      )
    })

    it('names the tab list and marks only the active tab selected', () => {
      renderPane({ lenses: allGenerated, activeLens: 'key_points' })

      expect(screen.getByRole('tablist')).toHaveAttribute('aria-label', 'Summary type')
      expect(tab('Key points')).toHaveAttribute('aria-selected', 'true')
      expect(tab('Summary')).toHaveAttribute('aria-selected', 'false')
    })

    // One panel at a time is the whole point of tabs over the old accordion.
    it('renders exactly one panel, owned by the selected tab', () => {
      renderPane({ lenses: allGenerated, activeLens: 'action_items' })

      const panels = screen.getAllByRole('tabpanel')
      expect(panels).toHaveLength(1)

      const controlled = tab('To-dos').getAttribute('aria-controls')
      expect(controlled).toBeTruthy()
      expect(panels[0]).toHaveAttribute('id', controlled)
    })

    it('keeps the old #briefing-section-<type> anchor on the open panel', () => {
      const { container } = renderPane({ lenses: allGenerated, activeLens: 'q_and_a' })
      expect(container.querySelector('#briefing-section-q_and_a')).toBeInTheDocument()
      expect(container.querySelector('#briefing-section-general')).not.toBeInTheDocument()
    })

    it('moves between tabs with the arrow keys', async () => {
      const user = userEvent.setup()
      const onActiveLensChange = vi.fn()
      renderPane({ lenses: allGenerated, activeLens: 'general', onActiveLensChange })

      await user.click(tab('Summary'))
      await user.keyboard('{ArrowRight}')
      expect(onActiveLensChange).toHaveBeenLastCalledWith('key_points')

      // Focus followed the arrow, so the next one steps on from there.
      await user.keyboard('{ArrowRight}')
      expect(onActiveLensChange).toHaveBeenLastCalledWith('action_items')

      // Left from the first tab wraps to the last.
      await user.click(tab('Summary'))
      await user.keyboard('{ArrowLeft}')
      expect(onActiveLensChange).toHaveBeenLastCalledWith('q_and_a')
    })

    it('reports the tab the reader clicked instead of switching on its own', async () => {
      const user = userEvent.setup()
      const onActiveLensChange = vi.fn()
      renderPane({ lenses: allGenerated, activeLens: 'general', onActiveLensChange })

      await user.click(tab('To-dos'))

      expect(onActiveLensChange).toHaveBeenCalledWith('action_items')
      // Controlled: the pane shows what it was given until the owner says otherwise.
      expect(tab('Summary')).toHaveAttribute('aria-selected', 'true')
    })

    it('falls back to the first lens when activeLens names none of them', () => {
      renderPane({
        lenses: toLenses([summary({ id: 's-general', summary_type: 'general' })]).slice(1),
        activeLens: 'general',
      })
      expect(tab('Key points')).toHaveAttribute('aria-selected', 'true')
    })

    // A silent fallback would leave the shell (and the export panel's
    // "Briefing · {lens}" row) naming a type the band is not showing.
    it('reports the fallback so the owner agrees with the band', () => {
      const onActiveLensChange = vi.fn()
      renderPane({
        lenses: toLenses([summary({ id: 's-general', summary_type: 'general' })]).slice(1),
        activeLens: 'general',
        onActiveLensChange,
      })
      expect(onActiveLensChange).toHaveBeenCalledWith('key_points')
    })

    it('reports nothing when activeLens names a lens it was given', () => {
      const onActiveLensChange = vi.fn()
      renderPane({ lenses: allGenerated, activeLens: 'action_items', onActiveLensChange })
      expect(onActiveLensChange).not.toHaveBeenCalled()
    })
  })

  // The dot is the whole point of the tab row: it has to distinguish "never
  // asked for" from "running" from "done" without opening anything, and say so
  // to a reader who cannot see a ring or a colour.
  describe('status dots', () => {
    it('spells out every non-ready state for a screen reader', () => {
      const lenses = toLenses([
        summary({ id: 's-general', summary_type: 'general', status: 'completed' }),
        summary({ id: 's-key', summary_type: 'key_points', status: 'pending' }),
        summary({ id: 's-actions', summary_type: 'action_items', status: 'failed' }),
      ])
      renderPane({ lenses })

      expect(tab('Key points')).toHaveTextContent('Generating…')
      expect(tab('To-dos')).toHaveTextContent('Failed')
      expect(tab('Q&A')).toHaveTextContent('Not generated')
    })

    // A dot on every tab is a dot that means nothing.
    it('says nothing on a ready tab', () => {
      renderPane({ lenses: allGenerated })
      expect(tab('Summary')).toHaveTextContent('Summary')
      expect(tab('Summary')).not.toHaveTextContent('Ready')
    })

    it('reads as running the moment a generate is in flight, before its row exists', () => {
      renderPane({ lenses: toLenses([]), briefing: controls({ generatingType: 'q_and_a' }) })
      expect(tab('Q&A')).toHaveTextContent('Generating…')
      expect(tab('Summary')).toHaveTextContent('Not generated')
    })
  })

  it('shows the empty line for a session with no briefings', () => {
    renderPane({ lenses: toLenses([]) })

    expect(screen.getByText('No summaries for this session yet.')).toBeInTheDocument()
    expect(useSummaryDetailMock).not.toHaveBeenCalled()
  })

  // Briefings that appear without being asked for need an explanation, and
  // "no briefings yet" is the wrong one the moment four are on their way.
  it('accounts for generation this visit started on its own', () => {
    renderPane({ lenses: toLenses([]), briefing: controls({ autoStarted: true }) })

    expect(
      screen.getByText('Started automatically when you opened this session.')
    ).toBeInTheDocument()
    expect(screen.queryByText('No summaries for this session yet.')).not.toBeInTheDocument()
  })

  // The line explains an empty band. Once the briefings land it is explaining
  // nothing, and a permanent banner over four finished briefings is clutter.
  it('withdraws the auto-start line once a briefing lands', () => {
    renderPane({ lenses: allGenerated, briefing: controls({ autoStarted: true }) })

    expect(
      screen.queryByText('Started automatically when you opened this session.')
    ).not.toBeInTheDocument()
    expect(screen.queryByText('No summaries for this session yet.')).not.toBeInTheDocument()
  })

  describe('per-type generation', () => {
    it('offers Generate, naming the type, on a lens that was never generated', async () => {
      const user = userEvent.setup()
      const { briefing } = renderPane({ lenses: toLenses([]), activeLens: 'action_items' })

      const button = screen.getByRole('button', { name: 'Generate To-dos' })
      await user.click(button)
      expect(briefing.generateType).toHaveBeenCalledWith('action_items')
    })

    it('passes the selected profile to a per-type generate', async () => {
      const user = userEvent.setup()
      const { briefing } = renderPane({
        lenses: toLenses([]),
        defaultSummaryProfile: 'legal',
        summaryProfilesEnabled: true,
      })

      await user.click(screen.getByRole('button', { name: 'Generate Summary' }))
      expect(briefing.generateType).toHaveBeenCalledWith('general', 'legal')
    })

    it('offers no Generate on a lens that already has a briefing', () => {
      const lenses = toLenses([summary({ id: 's-general', summary_type: 'general' })])
      renderPane({ lenses, activeLens: 'general' })

      expect(screen.queryByRole('button', { name: /Generate Summary/ })).not.toBeInTheDocument()
    })

    it('disables Generate while one type is in flight', () => {
      renderPane({ lenses: toLenses([]), briefing: controls({ generatingType: 'general' }) })

      expect(screen.getByRole('button', { name: 'Generating…' })).toHaveAttribute(
        'aria-busy',
        'true'
      )
      expect(screen.getByRole('button', { name: 'Generating…' })).toBeDisabled()
    })

    // A tab band shows one panel, so a failure parked inside the panel would
    // vanish the moment the reader looked at another tab.
    it('keeps a per-type failure visible whichever tab is open', () => {
      renderPane({
        lenses: toLenses([]),
        activeLens: 'general',
        briefing: controls({
          generateTypeErrorType: 'q_and_a',
          generateTypeError: new Error('boom'),
        }),
      })

      const alerts = screen.getAllByRole('alert')
      expect(alerts).toHaveLength(1)
      expect(alerts[0]).toHaveTextContent("Couldn't generate this summary. Please try again.")
    })
  })

  describe('generate all', () => {
    it('generates every missing type from the band header', async () => {
      const user = userEvent.setup()
      const { briefing } = renderPane({ lenses: toLenses([]) })

      await user.click(screen.getByRole('button', { name: 'Generate all' }))
      expect(briefing.generateAll).toHaveBeenCalledWith()
    })

    it('passes the selected profile to generate all', async () => {
      const user = userEvent.setup()
      const { briefing } = renderPane({
        lenses: toLenses([]),
        defaultSummaryProfile: 'investigation',
        summaryProfilesEnabled: true,
      })

      await user.click(screen.getByRole('button', { name: 'Generate all' }))
      expect(briefing.generateAll).toHaveBeenCalledWith('investigation')
    })

    // Nothing missing, nothing broken: the button would spend four billable
    // jobs re-enqueueing rows that already exist.
    it('is disabled once every lens is generated', () => {
      renderPane({ lenses: allGenerated })
      expect(screen.getByRole('button', { name: 'Generate all' })).toBeDisabled()
    })

    // The server's generate-all skips every existing row whose status is not
    // `pending` — a failed one included — so leaving the button live here would
    // be a click that silently does nothing. The failed lens keeps its own
    // Regenerate as the recovery path.
    it('is disabled when every type exists and one of them failed', () => {
      const lenses = toLenses([
        summary({ id: 's-general', summary_type: 'general', status: 'completed' }),
        summary({ id: 's-key', summary_type: 'key_points', status: 'completed' }),
        summary({ id: 's-actions', summary_type: 'action_items', status: 'completed' }),
        summary({ id: 's-qa', summary_type: 'q_and_a', status: 'failed' }),
      ])
      renderPane({ lenses })

      expect(screen.getByRole('button', { name: 'Generate all' })).toBeDisabled()
      expect(tab('Q&A')).toHaveTextContent('Failed')
    })

    // …but a type with no row at all still has something for it to do, even
    // when a different lens has failed.
    it('stays available while one type has never been generated', () => {
      const lenses = toLenses([
        summary({ id: 's-general', summary_type: 'general', status: 'completed' }),
        summary({ id: 's-qa', summary_type: 'q_and_a', status: 'failed' }),
      ])
      renderPane({ lenses })

      expect(screen.getByRole('button', { name: 'Generate all' })).not.toBeDisabled()
    })

    it('shows a generate-all failure above the tabs', () => {
      const lenses = toLenses([
        summary({ id: 's-general', summary_type: 'general', content: 'Body.' }),
      ])
      renderPane({ lenses, briefing: controls({ error: new Error('boom') }) })

      expect(screen.getByRole('alert')).toHaveTextContent(
        "Couldn't generate summaries. Please try again."
      )
    })
  })

  describe('panel content', () => {
    it('renders an embedded summary without fetching it', () => {
      const lenses = toLenses([
        summary({ id: 's-general', summary_type: 'general', content: 'Embedded body text.' }),
      ])
      renderPane({ lenses })

      expect(screen.getByText('Embedded body text.')).toBeInTheDocument()
      expect(useSummaryDetailMock).not.toHaveBeenCalled()
    })

    // Only the open lens is mounted, so three briefings the reader is not
    // looking at cost three requests they did not ask for.
    it('fetches only the open lens', () => {
      useSummaryDetailMock.mockReturnValue({
        data: summary({ id: 's-key', content: 'Fetched body text.' }),
        isLoading: false,
      })
      renderPane({ lenses: allGenerated, activeLens: 'key_points' })

      // Counted by id, not by call: the pane renders twice (the tab row's tools
      // slot arrives after the first pass), and a re-render is not a request.
      const ids = new Set(useSummaryDetailMock.mock.calls.map((call) => call[0]))
      expect(ids).toEqual(new Set(['s-key']))
      expect(screen.getByText('Fetched body text.')).toBeInTheDocument()
    })

    it('passes citation seeks through to an embedded structured summary', async () => {
      const user = userEvent.setup()
      const onCitationSeek = vi.fn()
      const lenses = toLenses([
        summary({
          id: 's-general',
          summary_type: 'general',
          content: 'Canonical text.',
          structured_content: {
            schema_version: 'structured_summary_v1',
            matrix_language: 'en',
            paragraphs: [
              { id: 'g1', text: 'Structured text.', speaker: null, citation_ids: ['u1'] },
            ],
          },
          citations: [{ id: 'u1', start_seconds: 45 }],
        }),
      ])
      renderPane({ lenses, onCitationSeek })

      // Chips are hidden until the reader asks for them.
      expect(screen.queryByRole('button', { name: 'Citation: 00:45' })).not.toBeInTheDocument()
      await user.click(screen.getByRole('button', { name: 'Show sources' }))

      await user.click(screen.getByRole('button', { name: 'Citation: 00:45' }))

      expect(onCitationSeek).toHaveBeenCalledWith(45)
    })

    it('surfaces a fetch failure instead of an empty briefing', () => {
      useSummaryDetailMock.mockReturnValue({ data: undefined, isLoading: false, isError: true })

      renderPane({ lenses: toLenses([summary({ id: 's-general', summary_type: 'general' })]) })

      expect(screen.getByRole('alert')).toHaveTextContent(
        "Couldn't load this summary. Please try again."
      )
      expect(screen.queryByText('No summary content')).not.toBeInTheDocument()
    })

    it('explains an open lens that has nothing in it yet', () => {
      renderPane({ lenses: toLenses([]) })

      expect(screen.getByText("This summary hasn't been generated yet.")).toBeInTheDocument()
    })
  })

  describe('provenance note', () => {
    it('dates a finished briefing and names its profile', () => {
      const lenses = toLenses([
        summary({
          id: 's-general',
          summary_type: 'general',
          content: 'Body.',
          summary_profile: 'legal',
          completed_at: '2026-09-03T09:00:00Z',
        }),
      ])
      renderPane({ lenses, summaryProfilesEnabled: true })

      expect(
        screen.getByText('Generated Sep 3, 2026 · Legal style · Speaker names suggested by AI')
      ).toBeInTheDocument()
    })

    // A deployment with profiles switched off has no profile to name, and
    // naming one would advertise a control the reader does not have.
    it('drops the profile clause when profiles are disabled', () => {
      const lenses = toLenses([
        summary({
          id: 's-general',
          summary_type: 'general',
          content: 'Body.',
          summary_profile: 'legal',
          completed_at: '2026-09-03T09:00:00Z',
        }),
      ])
      renderPane({ lenses, summaryProfilesEnabled: false })

      expect(
        screen.getByText('Generated Sep 3, 2026 · Speaker names suggested by AI')
      ).toBeInTheDocument()
    })

    it('says nothing about a briefing that has not finished', () => {
      const lenses = toLenses([
        summary({ id: 's-general', summary_type: 'general', status: 'pending' }),
      ])
      useSummaryDetailMock.mockReturnValue({
        data: summary({ id: 's-general', status: 'pending' }),
        isLoading: false,
      })
      renderPane({ lenses })

      expect(screen.queryByText(/Generated/)).not.toBeInTheDocument()
    })
  })

  describe('regeneration', () => {
    it('regenerates the open lens by summary id', async () => {
      const user = userEvent.setup()
      const lenses = toLenses([
        summary({ id: 's-key', summary_type: 'key_points', content: '- A point' }),
      ])
      const { briefing } = renderPane({ lenses, activeLens: 'key_points' })

      await user.click(screen.getByRole('button', { name: /Regenerate/ }))
      expect(briefing.regenerate).toHaveBeenCalledWith('s-key')
    })

    it('offers every profile once, above the tabs, and applies it', async () => {
      const user = userEvent.setup()
      const { briefing } = renderPane({
        lenses: allGenerated,
        activeLens: 'key_points',
        defaultSummaryProfile: 'legal',
        summaryProfilesEnabled: true,
      })

      const profileSelect = screen.getByRole('combobox', { name: 'Summary style' })
      expect(profileSelect).toHaveTextContent('Legal')
      await user.click(profileSelect)
      for (const label of [
        'General',
        'Legal',
        'Investment analysis',
        'Journalism',
        'Negotiation',
        'Decision committee',
        'Investigation',
      ]) {
        expect(screen.getByRole('option', { name: label })).toBeInTheDocument()
      }

      await user.click(screen.getByRole('option', { name: 'Investment analysis' }))
      expect(screen.getByRole('combobox', { name: 'Summary style' })).toHaveTextContent(
        'Investment analysis'
      )

      // One panel, one Regenerate — the open lens's.
      const regenerate = screen.getByRole('button', { name: /Regenerate/ })
      await user.click(regenerate)

      expect(briefing.regenerate).toHaveBeenCalledOnce()
      expect(briefing.regenerate).toHaveBeenCalledWith('s-key', 'investment_analysis')
    })

    it('keeps the profile control hidden when professional profiles are disabled', () => {
      renderPane({ lenses: allGenerated, summaryProfilesEnabled: false })

      expect(screen.queryByRole('combobox', { name: 'Summary style' })).not.toBeInTheDocument()
    })

    it('does not offer Regenerate for a lens that was never generated', () => {
      renderPane({ lenses: toLenses([]) })
      expect(screen.queryByRole('button', { name: /Regenerate/ })).not.toBeInTheDocument()
    })

    it('renders the settled regenerate error under the tabs, naming its type', () => {
      const lenses = toLenses([
        summary({ id: 's-general', summary_type: 'general', content: 'Body.' }),
      ])
      renderPane({
        lenses,
        briefing: controls({ regenerateErrorId: 's-general', regenerateError: new Error('boom') }),
      })

      expect(screen.getByRole('alert')).toHaveTextContent(
        "Couldn't regenerate Summary. Please try again."
      )
    })

    // Only the selected lens's body is mounted, so a notice parked inside it
    // was destroyed by the reader simply looking at another tab — taking the
    // only record that the request failed with it.
    it('keeps a regenerate failure on the page after the reader switches tabs', () => {
      const briefing = controls({
        regenerateErrorId: 's-key',
        regenerateError: new Error('boom'),
      })
      const { rerenderPane } = renderPane({
        lenses: allGenerated,
        activeLens: 'key_points',
        briefing,
      })

      expect(screen.getByRole('alert')).toHaveTextContent(
        "Couldn't regenerate Key points. Please try again."
      )

      rerenderPane({ activeLens: 'general' })

      // Still exactly one alert, still naming the lens that actually failed.
      expect(screen.getAllByRole('alert')).toHaveLength(1)
      expect(screen.getByRole('alert')).toHaveTextContent(
        "Couldn't regenerate Key points. Please try again."
      )
    })

    it('does not show the regenerate error in a lens that did not fail', () => {
      const lenses = toLenses([
        summary({ id: 's-general', summary_type: 'general', content: 'Body.' }),
        summary({ id: 's-key', summary_type: 'key_points', content: '- A point' }),
      ])
      renderPane({
        lenses,
        briefing: controls({ regenerateErrorId: 's-missing', regenerateError: new Error('boom') }),
      })

      expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    })

    it('re-enables Regenerate once the attempt has settled with an error', () => {
      const lenses = toLenses([
        summary({ id: 's-general', summary_type: 'general', content: 'Body.' }),
      ])
      renderPane({
        lenses,
        briefing: controls({ regenerateErrorId: 's-general', regenerateError: new Error('boom') }),
      })

      expect(screen.getByRole('button', { name: /Regenerate/ })).not.toBeDisabled()
    })

    it('disables Regenerate while another lens is in flight', () => {
      const lenses = toLenses([
        summary({ id: 's-general', summary_type: 'general', content: 'Body.' }),
      ])
      renderPane({ lenses, briefing: controls({ regeneratingId: 's-other' }) })

      expect(screen.getByRole('button', { name: /Regenerate/ })).toBeDisabled()
    })
  })

  describe('speaker names', () => {
    const speakers: BriefingSpeakers = {
      utterances: [
        { id: 0, speaker: 0, start: 0, end: 60, text: 'Opening.', words: [] },
        { id: 1, speaker: 3, start: 80, end: 95, text: 'Daniel ran the numbers.', words: [] },
      ],
      speakerMap: { '0': 'Ana Vidal' },
      suggestedSpeakerMap: {
        '3': { name: 'Daniel Fisk', evidence: 'Daniel ran', confidence: 'high' },
      },
    }
    const structured = {
      schema_version: 'structured_summary_v1',
      matrix_language: 'en',
      paragraphs: [{ id: 'g1', text: 'The costs were checked.', speaker: null, citation_ids: ['c2'] }],
    }
    const usesSuggestion = toLenses([
      summary({
        id: 's-general',
        summary_type: 'general',
        content: 'The costs were checked.',
        structured_content: structured,
        citations: [{ id: 'c2', speaker: 'Daniel Fisk', start_seconds: 84.7 }],
      }),
    ])

    it('says when a briefing uses a name nobody has confirmed, and links to Speakers', () => {
      renderPane({ lenses: usesSuggestion, speakers })

      const notice = screen.getByTestId('briefing-name-notice')
      expect(notice).toHaveTextContent(
        '1 speaker name in this summary is a suggestion, not a confirmed name.',
      )
      expect(within(notice).getByRole('link', { name: 'Confirm names in Speakers' })).toHaveAttribute(
        'href',
        '#speakers',
      )
    })

    it("opens Speakers through the reader's own switch when it gives one", async () => {
      const user = userEvent.setup()
      const onOpenSpeakers = vi.fn()
      renderPane({ lenses: usesSuggestion, speakers, onOpenSpeakers })

      await user.click(screen.getByRole('button', { name: 'Confirm names in Speakers' }))
      expect(onOpenSpeakers).toHaveBeenCalledOnce()
    })

    it('says nothing once the name is confirmed', () => {
      renderPane({
        lenses: usesSuggestion,
        speakers: { ...speakers, speakerMap: { ...speakers.speakerMap, '3': 'Daniel Fisk' } },
      })
      expect(screen.queryByTestId('briefing-name-notice')).not.toBeInTheDocument()
    })

    // The server withholds citations once the transcript no longer rebuilds to
    // the source the briefing was written from — and speaker names are the only
    // thing a reader can change in a finished transcript.
    it('asks for a regenerate when the names changed after the briefing was made', () => {
      const lenses = toLenses([
        summary({
          id: 's-general',
          summary_type: 'general',
          content: 'The costs were checked.',
          structured_content: structured,
          generation_metadata: { source_version: 'summary_source_v1' },
        }),
      ])
      renderPane({ lenses, speakers })

      expect(screen.getByTestId('briefing-name-notice')).toHaveTextContent(
        'Speaker names have changed since this summary was generated. Regenerate it to use the current names.',
      )
      expect(screen.queryByRole('button', { name: 'Show sources' })).not.toBeInTheDocument()
    })
  })

  describe('controls', () => {
    it('keeps the heading for screen readers when the reader names the pane itself', () => {
      renderPane({ lenses: allGenerated, hideHeading: true })

      const heading = screen.getByRole('heading', { level: 2, name: 'Summaries' })
      expect(heading).toHaveClass('sr-only')
      expect(screen.getByRole('region', { name: 'Summaries' })).toBeInTheDocument()
    })

    it('sizes the briefing-type control to its segments, not the column', () => {
      renderPane({ lenses: allGenerated })
      const list = screen.getByRole('tablist', { name: 'Summary type' })
      expect(list).toHaveClass('w-auto')
      expect(list).not.toHaveClass('w-full')
    })

    it('labels the briefing style visibly and says when it applies', () => {
      renderPane({ lenses: allGenerated, summaryProfilesEnabled: true })

      const select = screen.getByRole('combobox', { name: 'Summary style' })
      expect(screen.getByText('Summary style')).toBeVisible()
      expect(select).toHaveAccessibleDescription('Applies to the next summary you generate.')
    })

    it('explains the mark on a briefing that is not generated yet', () => {
      renderPane({ lenses: toLenses([summary({ id: 's-general', summary_type: 'general' })]) })

      expect(tab('Q&A')).toHaveAttribute('title', 'Not generated')
      expect(tab('Summary')).not.toHaveAttribute('title')
    })

    it('draws no decorative icon on the generate buttons', () => {
      const { container } = renderPane({ lenses: toLenses([]) })

      expect(screen.getByRole('button', { name: 'Generate all' })).toBeInTheDocument()
      expect(container.querySelector('svg.lucide-sparkles')).toBeNull()
    })
  })
})

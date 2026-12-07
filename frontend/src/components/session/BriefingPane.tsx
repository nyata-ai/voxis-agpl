import { useEffect, useId, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Loader2, RefreshCw } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { SummaryViewer } from '@/components/summary/SummaryViewer'
import { getSummaryTypeMeta } from '@/components/summary/SummaryTypeMeta'
import {
  speakerNamesChangedSince,
  suggestedNamesIn,
  type BriefingSpeakers,
} from '@/components/summary/briefing-speakers'
import { useSummaryDetail } from '@/hooks/useSummary'
import { useFormatters } from '@/i18n/useFormatters'
import { cn } from '@/lib/utils'
import type { SummaryDetail, SummaryType } from '@/types/summary'
import { DEFAULT_SUMMARY_PROFILE, SUMMARY_PROFILES, type SummaryProfile } from '@/types/settings'
import { summaryErrorMessage } from './summary-errors'
import type { SessionBriefingControls, SessionLens } from './session-view'

// Resolves a `summary` namespace key to its localized string.
type TranslateFn = (key: string, options?: Record<string, unknown>) => string

export interface BriefingPaneProps {
  /** Always the full lens set — `toLenses` guarantees four, in order. */
  lenses: SessionLens[]
  briefing: SessionBriefingControls
  /** Controlled tab. The reader shell resolves the opening lens (`?lens=`, then
   *  the first ready one, then the preference) so one owner answers both the
   *  deep link and the export panel's "Briefing · {lens}" row. */
  activeLens: SummaryType
  /** Told both when the reader picks a tab and when `activeLens` named no lens
   *  in this set and the pane had to fall back — see `lensFor`. */
  onActiveLensChange: (type: SummaryType) => void
  /** Saved Settings profile used until the user chooses a local override. */
  defaultSummaryProfile?: SummaryProfile
  /** Mirrors the server rollout flag; disabled deployments keep legacy behavior. */
  summaryProfilesEnabled?: boolean
  /** Available for readers with playable audio so citation chips can seek. */
  onCitationSeek?: (startSeconds: number) => void
  /** The transcript's speakers. With them a citation names its speaker the way
   *  the transcript does, and a briefing that uses an unconfirmed suggested
   *  name says so. */
  speakers?: BriefingSpeakers
  /** Opens the reader's Speakers tab. Without it the notice links to
   *  `#speakers`, which the reader also answers. */
  onOpenSpeakers?: () => void
  /** Hides the visible "Briefings" heading where the reader already names the
   *  pane (its Briefings tab). The heading stays for screen readers, so the
   *  region keeps its name. */
  hideHeading?: boolean
}

/** DOM id of one lens's body, so old `#briefing-section-<type>` anchors still
 *  land on the briefing they named (when it is the one on screen). */
function sectionId(type: SummaryType): string {
  return `briefing-section-${type}`
}

// The status→copy mapping lives in `summaryErrorMessage`, shared with both
// reader adapters so a 503 or a 429 cannot read one way in a toast and another
// way in the pane. All this adds is "no error, no line".
function briefingErrorMessage(error: unknown, t: TranslateFn, fallbackKey: string): string | null {
  if (!error) return null
  return summaryErrorMessage(error, t, fallbackKey)
}

/** The hoisted regenerate failure names its type: the generic fallback becomes
 *  "Couldn't regenerate the {type} briefing", while a specific message (a 503,
 *  a 429) keeps its own words behind the type label. */
function regenerateErrorText(error: unknown, t: TranslateFn, typeLabel: string): string | null {
  const message = briefingErrorMessage(error, t, 'briefing.regenerateError')
  if (!message) return null
  if (message === t('briefing.regenerateError')) {
    return t('briefing.regenerateTypeError', { type: typeLabel })
  }
  return `${typeLabel} · ${message}`
}

/** What one tab's dot says. Four states, and they are not the four summary
 *  statuses: "never asked for" is the one a status column cannot carry, and it
 *  is the state that decides whether the panel offers Generate. */
type LensState = 'not_generated' | 'processing' | 'ready' | 'failed'

function lensState(lens: SessionLens, isGenerating: boolean): LensState {
  if (lens.status === 'completed') return 'ready'
  if (lens.status === 'failed') return 'failed'
  // A request in flight counts as work even before its row exists: the POST
  // returns before the list refetch lands, and a tab that still read "Not
  // generated" would invite a second click on the same billable job.
  if (isGenerating || lens.summaryId) return 'processing'
  return 'not_generated'
}

const LENS_STATUS_KEY: Record<LensState, string> = {
  not_generated: 'briefing.status.notGenerated',
  processing: 'briefing.status.processing',
  ready: 'briefing.status.ready',
  failed: 'briefing.status.failed',
}

/** A 6 px mark after the segment's label. Ready says nothing — a dot on every
 *  segment is a dot that means nothing — and every other state carries its
 *  words for a screen reader, which cannot see a ring or a colour. */
function LensStatusDot({ state, t }: { state: LensState; t: TranslateFn }) {
  if (state === 'ready') return null
  return (
    <>
      {state === 'processing' ? (
        <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" aria-hidden="true" />
      ) : (
        <span
          aria-hidden="true"
          className={cn(
            'h-1.5 w-1.5 shrink-0 rounded-full border',
            state === 'failed' ? 'border-destructive bg-destructive' : 'border-current'
          )}
        />
      )}
      <span className="sr-only">{t(LENS_STATUS_KEY[state])}</span>
    </>
  )
}

/** One shared profile picker for the whole band: the choice applies to the next
 *  Generate, Generate all and Regenerate alike, so it belongs above all four
 *  tabs rather than repeated inside each one. */
function ProfileSelect({
  value,
  onChange,
  disabled,
  t,
}: {
  value: SummaryProfile
  onChange: (profile: SummaryProfile) => void
  disabled: boolean
  t: TranslateFn
}) {
  const id = useId()
  const hintId = `${id}-hint`
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id} className="text-body">
        {t('profile.styleLabel')}
      </Label>
      <Select
        value={value}
        onValueChange={(profile) => onChange(profile as SummaryProfile)}
        disabled={disabled}
      >
        <SelectTrigger id={id} aria-describedby={hintId} className="h-11 w-full sm:max-w-xs lg:h-9">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {SUMMARY_PROFILES.map((profile) => (
            <SelectItem key={profile} value={profile}>
              {t(`profile.${profile}`)}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <p id={hintId} className="text-caption text-ink-faint">
        {t('profile.styleHint')}
      </p>
    </div>
  )
}

/** Regenerate is the recovery path after a failure or a speaker rename — a
 *  summary bakes in the labels present when its job ran. */
function RegenerateButton({
  summaryId,
  status,
  briefing,
  summaryProfile,
  summaryProfilesEnabled,
  t,
}: {
  summaryId: string
  status?: string
  briefing: SessionBriefingControls
  summaryProfile: SummaryProfile
  summaryProfilesEnabled: boolean
  t: TranslateFn
}) {
  if (status !== 'completed' && status !== 'failed') return null
  const isRegenerating = briefing.regeneratingId === summaryId
  // Regeneration is a single slot: while any lens is in flight every button
  // is inactive, so a second click cannot re-target `regeneratingId` mid-flight.
  // `regeneratingId` is purely in-flight state — it clears on settle either way,
  // so buttons re-enable once the request finishes. The lens that failed is
  // identified separately by `regenerateErrorId`.
  const anyInFlight = Boolean(briefing.regeneratingId)
  return (
    <Button
      variant="ghost"
      size="sm"
      className="min-h-11 px-2 text-ink-faint hover:text-foreground lg:min-h-8"
      onClick={() =>
        summaryProfilesEnabled
          ? briefing.regenerate(summaryId, summaryProfile)
          : briefing.regenerate(summaryId)
      }
      disabled={anyInFlight}
      aria-busy={isRegenerating}
    >
      <RefreshCw
        className={`mr-1 h-4 w-4 ${isRegenerating ? 'animate-spin' : ''}`}
        aria-hidden="true"
      />
      {isRegenerating ? t('briefing.regenerating') : t('briefing.regenerate')}
    </Button>
  )
}

/** The one control a never-generated lens has, inside its own empty card: a
 *  reader looking at an empty panel is exactly the one who needs to see that
 *  the briefing can be asked for. */
function GenerateButton({
  summaryType,
  briefing,
  summaryProfile,
  summaryProfilesEnabled,
  t,
}: {
  summaryType: SummaryType
  briefing: SessionBriefingControls
  summaryProfile: SummaryProfile
  summaryProfilesEnabled: boolean
  t: TranslateFn
}) {
  const isGenerating = briefing.generatingType === summaryType
  const busy = Boolean(briefing.generatingType) || briefing.isGeneratingAll
  return (
    <Button
      variant="outline"
      size="sm"
      className="min-h-11 shrink-0 sm:min-h-9"
      onClick={() =>
        summaryProfilesEnabled
          ? briefing.generateType(summaryType, summaryProfile)
          : briefing.generateType(summaryType)
      }
      disabled={busy}
      aria-busy={isGenerating}
    >
      {isGenerating && <Loader2 className="mr-1 h-4 w-4 animate-spin" aria-hidden="true" />}
      {isGenerating
        ? t('briefing.generatingOne')
        : t('briefing.generateOne', { type: t(getSummaryTypeMeta(summaryType).labelKey) })}
    </Button>
  )
}

/** The provenance line under a finished briefing: when it was made, under which
 *  profile, and the one caveat a reader cannot check by looking — the speaker
 *  names in the prose are the model's reading of the transcript. */
function BriefingNote({
  summary,
  summaryProfilesEnabled,
}: {
  summary: SummaryDetail
  summaryProfilesEnabled: boolean
}) {
  const { t } = useTranslation('summary')
  const formatters = useFormatters()
  const date = formatters.date(summary.completed_at ?? summary.created_at)
  if (!date) return null

  const profile = summaryProfilesEnabled ? summary.summary_profile : undefined
  return (
    <p className="text-caption text-ink-faint">
      {profile
        ? t('briefing.note', { date, profile: t(`profile.${profile}`) })
        : t('briefing.noteWithoutProfile', { date })}
    </p>
  )
}

/** A link in the product's one link style, with the focus ring every control
 *  carries. */
const SPEAKERS_LINK_CLASS =
  'inline-flex min-h-11 items-center rounded-sm text-body text-primary underline-offset-4 ring-offset-background hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 sm:min-h-0'

/** The way to the Speakers tab: the reader's own switch when it gave one, else
 *  the `#speakers` link the reader answers on its own. */
function SpeakersLink({
  onOpenSpeakers,
  children,
}: {
  onOpenSpeakers?: () => void
  children: ReactNode
}) {
  if (onOpenSpeakers) {
    return (
      <button type="button" className={SPEAKERS_LINK_CLASS} onClick={onOpenSpeakers}>
        {children}
      </button>
    )
  }
  return (
    <a href="#speakers" className={SPEAKERS_LINK_CLASS}>
      {children}
    </a>
  )
}

/** Quiet notes above a finished briefing, ink on stone: they are facts to act
 *  on, not failures. One says the briefing uses names nobody has confirmed;
 *  the other that the names changed after it was written. */
function SpeakerNameNotices({
  summary,
  speakers,
  onOpenSpeakers,
}: {
  summary: SummaryDetail
  speakers?: BriefingSpeakers
  onOpenSpeakers?: () => void
}) {
  const { t } = useTranslation('summary')
  if (summary.status !== 'completed') return null
  const suggested = suggestedNamesIn(summary, speakers).length
  const changed = speakerNamesChangedSince(summary)
  if (suggested === 0 && !changed) return null
  return (
    <div
      data-testid="briefing-name-notice"
      className="space-y-1 rounded-lg bg-muted px-4 py-3 text-body text-foreground"
    >
      {suggested > 0 && (
        <>
          <p>{t('briefing.suggestedNames', { count: suggested })}</p>
          <SpeakersLink onOpenSpeakers={onOpenSpeakers}>
            {t('briefing.confirmInSpeakers')}
          </SpeakersLink>
        </>
      )}
      {changed && <p>{t('briefing.namesChanged')}</p>}
    </div>
  )
}

/** The rendered body of one lens, once its content is known (or known to be
 *  still loading). Shared by the embedded and fetched paths. */
function LensBody({
  lens,
  summary,
  isLoading,
  loadFailed,
  briefing,
  summaryProfile,
  summaryProfilesEnabled,
  onCitationSeek,
  toolbarContainer,
  speakers,
  onOpenSpeakers,
}: {
  lens: SessionLens
  summary?: SummaryDetail
  isLoading?: boolean
  loadFailed?: boolean
  briefing: SessionBriefingControls
  summaryProfile: SummaryProfile
  summaryProfilesEnabled: boolean
  onCitationSeek?: (startSeconds: number) => void
  toolbarContainer?: HTMLElement | null
  speakers?: BriefingSpeakers
  onOpenSpeakers?: () => void
}) {
  const { t } = useTranslation('summary')
  const summaryId = lens.summaryId
  const status = summary?.status ?? lens.status

  // A failed fetch must not fall through to SummaryViewer's empty branch: an
  // unreachable briefing and an empty one look identical, and only one of them
  // is worth retrying.
  if (loadFailed && !summary) {
    return (
      <div className="space-y-3 rounded-lg border border-dashed p-6 text-center">
        <p role="alert" className="text-sm text-destructive">
          {t('briefing.loadError')}
        </p>
      </div>
    )
  }

  return (
    <div className="space-y-3">
      {summary && !isLoading && (
        <SpeakerNameNotices summary={summary} speakers={speakers} onOpenSpeakers={onOpenSpeakers} />
      )}
      <SummaryViewer
        headless
        summary={summary}
        isLoading={isLoading}
        onCitationSeek={onCitationSeek}
        toolbarContainer={toolbarContainer}
        speakers={speakers}
        actions={
          summaryId ? (
            <RegenerateButton
              summaryId={summaryId}
              status={status}
              briefing={briefing}
              summaryProfile={summaryProfile}
              summaryProfilesEnabled={summaryProfilesEnabled}
              t={t}
            />
          ) : null
        }
      />
      {summary && status === 'completed' && (
        <BriefingNote summary={summary} summaryProfilesEnabled={summaryProfilesEnabled} />
      )}
    </div>
  )
}

/** Content-less lens: fetch it by id. Kept a separate component so the embedded
 *  and never-generated paths issue no query at all. */
function FetchedLens({
  lens,
  summaryId,
  briefing,
  summaryProfile,
  summaryProfilesEnabled,
  onCitationSeek,
  toolbarContainer,
  speakers,
  onOpenSpeakers,
}: LensPanelProps & { summaryId: string }) {
  const { data, isLoading, isError } = useSummaryDetail(summaryId)
  return (
    <LensBody
      lens={lens}
      summary={data}
      isLoading={isLoading}
      loadFailed={isError}
      briefing={briefing}
      summaryProfile={summaryProfile}
      summaryProfilesEnabled={summaryProfilesEnabled}
      onCitationSeek={onCitationSeek}
      toolbarContainer={toolbarContainer}
      speakers={speakers}
      onOpenSpeakers={onOpenSpeakers}
    />
  )
}

interface LensPanelProps {
  lens: SessionLens
  briefing: SessionBriefingControls
  summaryProfile: SummaryProfile
  summaryProfilesEnabled: boolean
  onCitationSeek?: (startSeconds: number) => void
  /** The footer slot under the briefing where its tools (Regenerate, Show
   *  sources, Copy) are drawn. */
  toolbarContainer?: HTMLElement | null
  speakers?: BriefingSpeakers
  onOpenSpeakers?: () => void
}

/** A lens with no summary row yet: say why there is nothing to read, and offer
 *  the one control that changes that. */
function EmptyLensBody({
  lens,
  briefing,
  summaryProfile,
  summaryProfilesEnabled,
}: LensPanelProps) {
  const { t } = useTranslation('summary')
  return (
    <div className="flex flex-col items-center gap-4 rounded-lg border border-dashed p-6 text-center">
      <p className="text-sm text-ink-faint">
        {t('briefing.notGenerated')}
      </p>
      <GenerateButton
        summaryType={lens.type}
        briefing={briefing}
        summaryProfile={summaryProfile}
        summaryProfilesEnabled={summaryProfilesEnabled}
        t={t}
      />
    </div>
  )
}

function LensPanel({
  lens,
  briefing,
  summaryProfile,
  summaryProfilesEnabled,
  onCitationSeek,
  toolbarContainer,
  speakers,
  onOpenSpeakers,
}: LensPanelProps) {
  if (!lens.summaryId) {
    return (
      <EmptyLensBody
        lens={lens}
        briefing={briefing}
        summaryProfile={summaryProfile}
        summaryProfilesEnabled={summaryProfilesEnabled}
      />
    )
  }
  if (lens.summary) {
    return (
      <LensBody
        lens={lens}
        summary={lens.summary}
        briefing={briefing}
        summaryProfile={summaryProfile}
        summaryProfilesEnabled={summaryProfilesEnabled}
        onCitationSeek={onCitationSeek}
        toolbarContainer={toolbarContainer}
        speakers={speakers}
        onOpenSpeakers={onOpenSpeakers}
      />
    )
  }
  return (
    <FetchedLens
      lens={lens}
      summaryId={lens.summaryId}
      briefing={briefing}
      summaryProfile={summaryProfile}
      summaryProfilesEnabled={summaryProfilesEnabled}
      onCitationSeek={onCitationSeek}
      toolbarContainer={toolbarContainer}
      speakers={speakers}
      onOpenSpeakers={onOpenSpeakers}
    />
  )
}

/** The lens the band shows. `activeLens` decides; the first lens is the fallback
 *  for a value that names nothing in this set, because a tab band with no
 *  selected tab shows nothing at all. A fallback is reported back to the owner
 *  (see the effect in `BriefingPane`) so the shell — and the export panel's
 *  "Briefing · {lens}" row — never names a type the band is not showing. */
function lensFor(lenses: SessionLens[], activeLens: SummaryType): SessionLens | undefined {
  return lenses.find((lens) => lens.type === activeLens) ?? lenses[0]
}

/** The pane's head: the title with Generate all opposite it, and the shared
 *  profile picker under them. Its own component only so the pane below stays
 *  readable — it owns no state, and the picker's value still lives with the
 *  pane that spends it. */
function BandHeader({
  briefing,
  summaryProfile,
  onProfileChange,
  summaryProfilesEnabled,
  busy,
  hasGeneratable,
  hideHeading,
}: {
  hideHeading: boolean
  briefing: SessionBriefingControls
  summaryProfile: SummaryProfile
  onProfileChange: (profile: SummaryProfile) => void
  summaryProfilesEnabled: boolean
  busy: boolean
  hasGeneratable: boolean
}) {
  const { t } = useTranslation('summary')
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2
          id="briefing-pane-title"
          className={cn('text-section font-normal', hideHeading && 'sr-only')}
        >
          {t('briefing.title')}
        </h2>
        <Button
          variant="outline"
          size="sm"
          className="min-h-11 lg:min-h-9"
          onClick={() =>
            summaryProfilesEnabled ? briefing.generateAll(summaryProfile) : briefing.generateAll()
          }
          disabled={busy || !hasGeneratable}
          aria-busy={briefing.isGeneratingAll}
        >
          {briefing.isGeneratingAll && (
            <Loader2 className="mr-1 h-4 w-4 animate-spin" aria-hidden="true" />
          )}
          {briefing.isGeneratingAll ? t('briefing.generatingAll') : t('briefing.generateAll')}
        </Button>
      </div>
      {summaryProfilesEnabled && (
        <ProfileSelect value={summaryProfile} onChange={onProfileChange} disabled={busy} t={t} />
      )}
    </div>
  )
}

/**
 * The Session Reader's briefings: the rail beside the transcript from `lg`,
 * the Briefings tab below it. The four briefing types are one segmented
 * control over one session's summaries, with the selected type's briefing
 * beneath and its tools in a footer under the text.
 * Each type is generated on request — nothing here fires on its own unless the
 * reader turned `auto_briefings` on.
 */
export function BriefingPane({
  lenses,
  briefing,
  activeLens,
  onActiveLensChange,
  defaultSummaryProfile = DEFAULT_SUMMARY_PROFILE,
  summaryProfilesEnabled = false,
  onCitationSeek,
  speakers,
  onOpenSpeakers,
  hideHeading = false,
}: BriefingPaneProps) {
  const { t } = useTranslation('summary')
  const [selectedSummaryProfile, setSelectedSummaryProfile] = useState<SummaryProfile>()
  // The footer's tools slot, held in state so the open lens re-renders into
  // it once it exists.
  const [toolsSlot, setToolsSlot] = useState<HTMLDivElement | null>(null)

  const summaryProfile = selectedSummaryProfile ?? defaultSummaryProfile
  const active = lensFor(lenses, activeLens)

  // Showing a fallback silently would leave the shell naming one type while the
  // band shows another. Tell the owner instead, so one value drives the tab, the
  // export row and any `?lens=` the shell writes back.
  const fallbackType = active && active.type !== activeLens ? active.type : undefined
  useEffect(() => {
    if (fallbackType) onActiveLensChange(fallbackType)
  }, [fallbackType, onActiveLensChange])

  const hasAnyBriefing = lenses.some((lens) => lens.summaryId)
  // Only a type with no row at all. The server's generate-all skips every
  // existing row whose status is not `pending` — a failed one included — so
  // offering it for a failed lens would be a button that does nothing.
  // Recovery for those is the panel's own Regenerate.
  const hasGeneratable = lenses.some((lens) => !lens.summaryId)
  const busy =
    briefing.isGeneratingAll || Boolean(briefing.generatingType) || Boolean(briefing.regeneratingId)
  // Generate-all covers every lens, so its failure belongs above all four
  // rather than inside one of them.
  const generateError = briefingErrorMessage(briefing.error, t, 'briefing.error')
  // A per-type failure names its type through `generateTypeErrorType`, but a
  // tab band can only show one panel: parked inside the panel it would vanish
  // the moment the reader looked at another tab. It sits under the tabs so the
  // request that failed is answered wherever the reader is standing.
  const generateTypeError = briefing.generateTypeErrorType
    ? briefingErrorMessage(briefing.generateTypeError, t, 'briefing.generateTypeError')
    : null
  // A failed regenerate names its lens by summary id, and is hoisted for the
  // same reason: only the selected lens's body is mounted, so a notice parked
  // inside it is destroyed the moment the reader looks at another tab — taking
  // the only record that the request failed with it. Hoisted, it also has to
  // name its type, because "this briefing" means nothing once the reader is
  // standing somewhere else. Independent of `regeneratingId`, which clears the
  // moment the mutation settles so the buttons re-enable.
  const regenerateErrorLens = briefing.regenerateErrorId
    ? lenses.find((lens) => lens.summaryId === briefing.regenerateErrorId)
    : undefined
  const regenerateError = regenerateErrorLens
    ? regenerateErrorText(
        briefing.regenerateError,
        t,
        t(getSummaryTypeMeta(regenerateErrorLens.type).labelKey),
      )
    : null

  return (
    <section
      id="briefing"
      data-testid="briefing-band"
      aria-labelledby="briefing-pane-title"
      className="scroll-mt-[calc(var(--app-header-h)_+_0.5rem)] space-y-5"
    >
      <BandHeader
        briefing={briefing}
        summaryProfile={summaryProfile}
        onProfileChange={setSelectedSummaryProfile}
        summaryProfilesEnabled={summaryProfilesEnabled}
        busy={busy}
        hasGeneratable={hasGeneratable}
        hideHeading={hideHeading}
      />

      {/* Why the band is empty, in the terms that apply: work the user did not
          ask for should say so, and "no briefings yet" is misleading the moment
          four are on their way. Both lines answer a band with nothing in it, so
          both step aside once a briefing lands. */}
      {!hasAnyBriefing && (
        <p className="text-sm text-muted-foreground">
          {briefing.autoStarted ? t('briefing.autoStarted') : t('briefing.empty')}
        </p>
      )}

      {generateError && (
        <p role="alert" className="text-sm text-destructive">
          {generateError}
        </p>
      )}

      {active && (
        <Tabs
          value={active.type}
          onValueChange={(value) => onActiveLensChange(value as SummaryType)}
          className="space-y-5"
        >
          {/* A segmented control: a stone track, the open briefing white. */}
          <TabsList
            aria-label={t('briefing.tabsLabel')}
            // Sized to its four segments, not to the column: in the full-width
            // Briefings tab a stretched track reads as a progress bar.
            className="h-auto w-auto max-w-full gap-1 rounded-lg bg-muted p-1 text-inherit"
          >
            {lenses.map((lens) => (
              <LensTab
                key={lens.type}
                lens={lens}
                isGenerating={briefing.generatingType === lens.type}
                t={t}
              />
            ))}
          </TabsList>

          {generateTypeError && (
            <p role="alert" className="text-sm text-destructive">
              {generateTypeError}
            </p>
          )}

          {regenerateError && regenerateErrorLens && (
            <p role="alert" className="text-sm text-destructive">
              {regenerateError}
            </p>
          )}

          {lenses.map((lens) => (
            <TabsContent
              key={lens.type}
              value={lens.type}
              className="mt-0 max-w-[70ch] text-foreground"
            >
              <div id={sectionId(lens.type)}>
                <LensPanel
                  lens={lens}
                  briefing={briefing}
                  summaryProfile={summaryProfile}
                  summaryProfilesEnabled={summaryProfilesEnabled}
                  onCitationSeek={onCitationSeek}
                  toolbarContainer={toolsSlot}
                  speakers={speakers}
                  onOpenSpeakers={onOpenSpeakers}
                />
              </div>
            </TabsContent>
          ))}

          {/* The open briefing's tools, as its footer: Regenerate, Show
              sources and Copy, under the provenance note. */}
          <div
            ref={setToolsSlot}
            data-testid="briefing-tools"
            className="flex flex-wrap items-center gap-1 border-t border-border pt-2 empty:hidden"
          />
        </Tabs>
      )}
    </section>
  )
}

function LensTab({
  lens,
  isGenerating,
  t,
}: {
  lens: SessionLens
  isGenerating: boolean
  t: TranslateFn
}) {
  const meta = getSummaryTypeMeta(lens.type)
  const state = lensState(lens, isGenerating)
  return (
    <TabsTrigger
      value={lens.type}
      // The mark's words on hover too: a ring after a label explains nothing.
      title={state === 'ready' ? undefined : t(LENS_STATUS_KEY[state])}
      // The short label, and allowed to wrap: four segments share a 340 px
      // rail, and a long translation must not push the track wider.
      className={cn(
        'min-h-11 flex-auto gap-1.5 whitespace-normal rounded-md px-2 py-1.5 text-center text-caption text-ink-faint lg:min-h-8',
        'hover:text-foreground',
        'data-[state=active]:border-border data-[state=active]:bg-card data-[state=active]:text-foreground'
      )}
    >
      {t(meta.shortLabelKey)}
      <LensStatusDot state={state} t={t} />
    </TabsTrigger>
  )
}

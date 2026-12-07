import { useId, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import { Mic, Upload as UploadIcon, type LucideIcon } from 'lucide-react'
import { useCaptureStore } from '@/stores/capture'
import { cn } from '@/lib/utils'
import { routes, type CaptureTab } from '@/config/routes'

interface Channel {
  tab: CaptureTab
  icon: LucideIcon
  titleKey: string
  descriptionKey: string
}

const CHANNELS: readonly Channel[] = [
  {
    tab: 'record',
    icon: Mic,
    titleKey: 'dashboard.actions.recordTitle',
    descriptionKey: 'dashboard.actions.recordDescription',
  },
  {
    tab: 'upload',
    icon: UploadIcon,
    titleKey: 'dashboard.actions.uploadTitle',
    descriptionKey: 'dashboard.actions.uploadDescription',
  },
]

interface ActionTriadProps {
  /**
   * `full`: roomier cells, for a first visit where these are the page's main
   * act. `compact`: the same strip, tighter, for returning users whose Home
   * leads with their own work.
   */
  variant?: 'full' | 'compact'
}

// Home's "Start a transcript" strip: two equal white cells in one bordered
// strip, the 1px gap showing the border colour. Record goes straight to the
// recorder, which runs its own browser check; Upload opens the shared capture
// dialog on its tab, the same dialog the sidebar's New transcript opens.
export function ActionTriad({ variant = 'full' }: ActionTriadProps) {
  const { t } = useTranslation('auth')
  const openCapture = useCaptureStore((s) => s.openCapture)

  return (
    <section aria-labelledby="action-triad-heading">
      <h2 id="action-triad-heading" className="mb-3 text-body font-semibold text-muted-foreground">
        {t('dashboard.startTranscript')}
      </h2>

      {/* Two columns from `md`: beside the sidebar, two cells still leave each
          description room to read. */}
      <div className="grid grid-cols-1 gap-px overflow-hidden rounded-xl border border-border bg-border md:grid-cols-2">
        {CHANNELS.map((channel) => (
          <ActionCell
            key={channel.tab}
            icon={channel.icon}
            roomy={variant === 'full'}
            title={t(channel.titleKey)}
            description={t(channel.descriptionKey)}
            to={channel.tab === 'record' ? routes.record.path : undefined}
            onClick={() => openCapture(channel.tab)}
          />
        ))}
      </div>
    </section>
  )
}

interface ActionCellProps {
  icon: LucideIcon
  roomy: boolean
  title: string
  description: string
  /** A page to go to instead of running `onClick`. */
  to?: string
  onClick: () => void
}

function ActionCell({ icon: Icon, roomy, title, description, to, onClick }: ActionCellProps) {
  // Stable ids so screen readers get the title as the cell's name and the
  // line under it as its description, instead of an aria-label that would
  // hide the visible description text.
  const baseId = useId()
  const titleId = `${baseId}-title`
  const descId = `${baseId}-desc`

  const className = cn(
    'group flex min-h-18 items-start gap-3 bg-card text-left transition-colors duration-200 ease-out hover:bg-muted',
    'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring',
    roomy ? 'p-5 lg:min-h-36 lg:flex-col' : 'p-4'
  )
  const content: ReactNode = (
    <>
      <Icon
        className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground transition-colors group-hover:text-foreground"
        strokeWidth={1.75}
        aria-hidden="true"
      />
      <span className="min-w-0 space-y-0.5">
        <span id={titleId} className="block text-title text-foreground">
          {title}
        </span>
        <span id={descId} className="block text-body text-muted-foreground">
          {description}
        </span>
      </span>
    </>
  )

  if (to) {
    return (
      <Link to={to} aria-labelledby={titleId} aria-describedby={descId} className={className}>
        {content}
      </Link>
    )
  }
  return (
    <button
      type="button"
      onClick={onClick}
      aria-labelledby={titleId}
      aria-describedby={descId}
      className={className}
    >
      {content}
    </button>
  )
}

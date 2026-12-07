import { Mic, Upload } from 'lucide-react'
import { cn } from '@/lib/utils'
import type { Intake } from './activity-labels'

const ICON: Record<Intake, typeof Mic> = { record: Mic, upload: Upload }

/**
 * Which way the work came in, as a small neutral stroke icon (Counsel: no
 * intake colours). Decorative: the row's own text says what the work is.
 */
export function IntakeIcon({ intake, className }: { intake: Intake; className?: string }) {
  const Icon = ICON[intake]
  return (
    <span
      aria-hidden="true"
      data-intake={intake}
      className={cn('inline-flex h-6 w-6 shrink-0 items-center justify-center text-muted-foreground', className)}
    >
      <Icon className="h-4 w-4" strokeWidth={1.75} />
    </span>
  )
}

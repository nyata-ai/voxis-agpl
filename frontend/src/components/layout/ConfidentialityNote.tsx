import { Fragment } from 'react'
import { useTranslation } from 'react-i18next'
import { Lock } from 'lucide-react'
import { cn } from '@/lib/utils'

/**
 * The app-wide note at the foot of the sidebar on where data goes in this
 * edition. Copy lives in oss.json `security.*`.
 *
 * An installation stores data wherever its owner runs it, so the note never
 * claims a storage location or region, whatever the build settings. Every
 * claim here has to survive being held to: a stray residency or retention
 * claim is a compliance problem for the operator, not a typo.
 *
 * The sidebar is also the phone drawer, so the line is never folded or
 * shortened: every claim keeps its full wording on every screen size.
 */
interface ConfidentialityNoteProps {
  className?: string
}

export function ConfidentialityNote({ className }: ConfidentialityNoteProps) {
  const { t } = useTranslation('oss')
  const claims = [t('security.audio'), t('security.transcript'), t('security.boundary')]

  return (
    <div
      role="note"
      aria-label={t('security.label')}
      className={cn('flex items-start gap-1.5 text-caption text-ink-faint', className)}
    >
      <Lock className="mt-0.5 h-3 w-3 shrink-0" aria-hidden="true" />
      <p className="min-w-0">
        {claims.map((claim, index) => (
          <Fragment key={claim}>
            {index > 0 && <span aria-hidden="true"> · </span>}
            <span>{claim}</span>
          </Fragment>
        ))}
      </p>
    </div>
  )
}

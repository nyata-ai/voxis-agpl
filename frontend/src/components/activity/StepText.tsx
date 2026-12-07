import { Fragment } from 'react'
import { useTranslation } from 'react-i18next'
import { cn } from '@/lib/utils'
import type { NamedStep } from './activity-labels'

interface StepTextProps {
  steps: NamedStep[]
  className?: string
}

/**
 * A job's progress as words: every step it has, joined by short hairlines.
 * Done steps are plain ink, the current step is ink at 600 behind the same
 * pulsing dot a running status chip carries (running work is ink, never
 * green), steps not reached are faint. The current step also carries visually
 * hidden text:
 * the colour alone says nothing to a screen reader, and a row link flattens
 * its content into one name, so the words have to say it. Below `sm` only the
 * current step shows.
 */
export function StepText({ steps, className }: StepTextProps) {
  const { t } = useTranslation('common')
  return (
    <span data-testid="step-text" className={cn('inline-flex items-center gap-2 text-caption', className)}>
      {steps.map((step, index) => {
        const current = step.state === 'current'
        return (
          <Fragment key={index}>
            {index > 0 && (
              <span
                aria-hidden="true"
                className="h-px w-3 shrink-0 bg-input max-sm:hidden"
              />
            )}
            <span
              data-step={step.state}
              className={cn(
                'whitespace-nowrap',
                !current && 'max-sm:hidden',
                step.state === 'done' && 'text-foreground',
                current && 'inline-flex items-center gap-1.5 font-semibold text-foreground',
                step.state === 'pending' && 'text-ink-faint',
                step.state === 'failed' && 'font-semibold text-destructive',
              )}
            >
              {current && (
                <span
                  aria-hidden="true"
                  className="h-1.5 w-1.5 shrink-0 rounded-full bg-current motion-safe:animate-[status-pulse_1.8s_ease-in-out_infinite]"
                />
              )}
              {step.label}
              {current && <span className="sr-only"> {t('activity.currentStep')}</span>}
            </span>
          </Fragment>
        )
      })}
    </span>
  )
}

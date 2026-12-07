import { Headphones, Mic } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group'
import { Label } from '@/components/ui/label'
import { supportsMeetingAudioCapture } from '@/hooks/useMediaRecorder'
import { cn } from '@/lib/utils'
import type { RecordingCaptureSource } from '@/types/recording'

/** A source option on white; the chosen one takes an ink border and the
 *  accent fill (Counsel: selection is never green). */
const SOURCE_OPTION =
  'flex min-h-12 cursor-pointer items-center gap-2 rounded-md border bg-card px-3 py-2 text-sm ' +
  'has-[[data-state=checked]]:border-foreground has-[[data-state=checked]]:bg-accent'

interface CaptureSourceSelectorProps {
  value: RecordingCaptureSource
  onChange: (value: RecordingCaptureSource) => void
  disabled?: boolean
}

export function CaptureSourceSelector({
  value,
  onChange,
  disabled = false,
}: CaptureSourceSelectorProps) {
  const { t } = useTranslation('recording')
  const hasDisplayCapture = supportsMeetingAudioCapture()
  const mixedDisabled = disabled || !hasDisplayCapture

  return (
    <div className="w-full max-w-md space-y-2 text-left">
      <Label>{t('captureSource.label')}</Label>
      <RadioGroup
        value={value}
        onValueChange={(next) => onChange(next as RecordingCaptureSource)}
        className="grid grid-cols-2 gap-2"
        aria-label={t('captureSource.label')}
        disabled={disabled}
      >
        <Label
          htmlFor="capture-source-microphone"
          className={SOURCE_OPTION}
        >
          <RadioGroupItem id="capture-source-microphone" value="microphone" />
          <Mic className="h-4 w-4 text-muted-foreground" />
          <span>{t('captureSource.microphone')}</span>
        </Label>
        <Label
          htmlFor="capture-source-mixed"
          className={cn(SOURCE_OPTION, 'has-[:disabled]:cursor-not-allowed has-[:disabled]:opacity-60')}
        >
          <RadioGroupItem
            id="capture-source-mixed"
            value="mixed_audio"
            disabled={mixedDisabled}
          />
          <Headphones className="h-4 w-4 text-muted-foreground" />
          <span>{t('captureSource.mixed')}</span>
        </Label>
      </RadioGroup>
      {value === 'mixed_audio' && hasDisplayCapture && (
        <p className="text-xs text-muted-foreground">{t('captureSource.mixedHelp')}</p>
      )}
      {!hasDisplayCapture && (
        <p className="text-xs text-muted-foreground">{t('captureSource.mixedUnsupported')}</p>
      )}
    </div>
  )
}

import { useCallback } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import { Mic, Upload as UploadIcon, type LucideIcon } from 'lucide-react'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Button } from '@/components/ui/button'
import { UploadDropzone } from '@/components/media/UploadDropzone'
import { dismissCapture, useCaptureStore } from '@/stores/capture'
import { routes, type CaptureTab } from '@/config/routes'

// The single entry point for starting a transcription. Every trigger (the
// sidebar's New transcript, Home's ActionTriad, the `?capture=` deep link)
// opens this dialog on one of two channels. Recording is a handoff rather than
// a tab body: it needs the full-page RecordingLayout lockout, so the tab only
// explains that and links out. Copy lives in oss.json `capture.*`.
export function CaptureModal() {
  const { t } = useTranslation('oss')
  const open = useCaptureStore((s) => s.open)
  const tab = useCaptureStore((s) => s.tab)
  const setTab = useCaptureStore((s) => s.setTab)
  // Settle-aware dismiss (see dismissCapture) — reads the upload queue through
  // `getState` rather than a subscription: it only ever runs on dismiss, and
  // subscribing would re-render the whole dialog on every progress tick of
  // every upload.
  const handleOpenChange = useCallback((next: boolean) => {
    if (!next) dismissCapture()
  }, [])

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{t('capture.title')}</DialogTitle>
          <DialogDescription>{t('capture.description')}</DialogDescription>
        </DialogHeader>

        <Tabs value={tab} onValueChange={(v) => setTab(v as CaptureTab)}>
          <TabsList className="h-auto w-full items-stretch justify-start gap-5 rounded-none border-b border-border bg-transparent p-0 text-inherit sm:gap-6">
            {/* The app's one channel order (CAPTURE_TABS): Record, then Upload
                a file. The dialog still opens on Upload unless the opener
                names another tab. */}
            <CaptureTabTrigger value="record" icon={Mic} label={t('capture.record')} />
            <CaptureTabTrigger value="upload" icon={UploadIcon} label={t('capture.upload')} />
          </TabsList>

          <TabsContent value="upload" className="mt-4">
            <UploadDropzone />
          </TabsContent>

          <TabsContent value="record" className="mt-4 space-y-4 py-2">
            <p className="text-sm text-muted-foreground">{t('capture.recordBody')}</p>
            <Button asChild className="w-full sm:w-auto">
              <Link to={routes.record.path} onClick={dismissCapture}>
                <Mic className="mr-2 h-4 w-4" aria-hidden="true" />
                {t('capture.openRecorder')}
              </Link>
            </Button>
          </TabsContent>
        </Tabs>
      </DialogContent>
    </Dialog>
  )
}

interface CaptureTabTriggerProps {
  value: CaptureTab
  icon: LucideIcon
  label: string
}

/** An underline tab like the reader's: the open one in ink on a 2 px ink
 * rule, the rest quiet, each with a small neutral stroke icon (Counsel: no
 * intake colours). 44 px tall; below `sm` a long label wraps rather than
 * clipping. */
function CaptureTabTrigger({ value, icon: Icon, label }: CaptureTabTriggerProps) {
  return (
    <TabsTrigger
      value={value}
      className="-mb-px min-h-11 min-w-0 justify-start gap-2 whitespace-normal rounded-none border-0 border-b-2 border-transparent bg-transparent px-0 py-2 text-left text-body text-ink-faint hover:text-foreground data-[state=active]:border-foreground data-[state=active]:bg-transparent data-[state=active]:text-foreground sm:whitespace-nowrap"
    >
      <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
      <span className="min-w-0 leading-tight [overflow-wrap:anywhere]">{label}</span>
    </TabsTrigger>
  )
}

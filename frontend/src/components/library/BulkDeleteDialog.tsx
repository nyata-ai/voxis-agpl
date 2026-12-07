import { useTranslation } from 'react-i18next'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import type { BulkDeleteProgress } from './useBulkDelete'

interface BulkDeleteDialogProps {
  open: boolean
  count: number
  progress: BulkDeleteProgress | null
  onConfirm: () => void
  onCancel: () => void
}

/**
 * One confirmation for the whole selection, naming how many sessions go.
 * While the deletes run it stays open, shows how far it has got, and cannot
 * be dismissed: closing it would hide work that is still happening.
 */
export function BulkDeleteDialog({ open, count, progress, onConfirm, onCancel }: BulkDeleteDialogProps) {
  const { t } = useTranslation(['media', 'common'])
  const running = progress !== null

  return (
    <AlertDialog
      open={open}
      onOpenChange={(next) => {
        if (!next && !running) onCancel()
      }}
    >
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{t('library.bulkDelete.title', { count })}</AlertDialogTitle>
          <AlertDialogDescription>{t('library.bulkDelete.description')}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={running}>{t('common:actions.cancel')}</AlertDialogCancel>
          <AlertDialogAction
            onClick={(event) => {
              // Keep the dialog up until every delete has answered.
              event.preventDefault()
              onConfirm()
            }}
            disabled={running}
            className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
          >
            {running
              ? t('library.bulkDelete.progress', {
                  current: Math.min(progress.done + 1, progress.total),
                  total: progress.total,
                })
              : t('library.bulkDelete.confirm', { count })}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}

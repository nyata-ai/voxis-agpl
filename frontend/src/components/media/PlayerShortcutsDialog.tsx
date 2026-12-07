import { Fragment } from 'react'
import { useTranslation } from 'react-i18next'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'

/** One line of the list: the keys that do it, and what it does. A key is
 *  either a literal character or a `keys.*` name that a keyboard labels in
 *  its own language ("Leertaste", "Pos1"). */
interface ShortcutRow {
  id: string
  keys: string[]
  action: string
}

function Key({ name }: { name: string }) {
  const { t } = useTranslation('transcription')
  const label = name.startsWith('keys.') ? t(`shortcuts.${name}`) : name
  return (
    <kbd className="inline-flex min-w-6 items-center justify-center rounded-sm border border-border bg-muted px-1.5 text-caption font-semibold text-foreground">
      {label}
    </kbd>
  )
}

function ShortcutList({ rows }: { rows: ShortcutRow[] }) {
  return (
    <dl className="divide-y divide-border">
      {rows.map((row) => (
        <div key={row.id} className="flex items-baseline justify-between gap-4 py-2">
          <dt className="text-body text-foreground">{row.action}</dt>
          <dd className="flex shrink-0 flex-wrap items-center justify-end gap-1">
            {row.keys.map((key, index) => (
              <Fragment key={key}>
                {index > 0 && <span className="text-caption text-ink-faint">/</span>}
                <Key name={key} />
              </Fragment>
            ))}
          </dd>
        </div>
      ))}
    </dl>
  )
}

/**
 * The reader's keyboard shortcuts, opened by "?" or the player's keyboard
 * button: the player's keys, then the transcript's. Read-only — nothing here
 * changes a setting.
 */
export function PlayerShortcutsDialog({
  open,
  onOpenChange,
  skipSeconds,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  skipSeconds: number
}) {
  const { t } = useTranslation('transcription')
  const player: ShortcutRow[] = [
    { id: 'toggle', keys: ['keys.space', 'K'], action: t('shortcuts.playPause') },
    { id: 'back', keys: ['J'], action: t('shortcuts.back', { seconds: skipSeconds }) },
    { id: 'forward', keys: ['L'], action: t('shortcuts.forward', { seconds: skipSeconds }) },
    { id: 'slower', keys: ['<'], action: t('shortcuts.slower') },
    { id: 'faster', keys: ['>'], action: t('shortcuts.faster') },
    { id: 'help', keys: ['?'], action: t('shortcuts.help') },
  ]
  const transcript: ShortcutRow[] = [
    { id: 'turns', keys: ['↑', '↓'], action: t('shortcuts.turns') },
    { id: 'pages', keys: ['keys.pageUp', 'keys.pageDown'], action: t('shortcuts.turnsPage') },
    { id: 'ends', keys: ['keys.home', 'keys.end'], action: t('shortcuts.turnsEnds') },
    { id: 'seek', keys: ['keys.enter', 'keys.space'], action: t('shortcuts.seekTurn') },
  ]

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>{t('shortcuts.title')}</DialogTitle>
          <DialogDescription>{t('shortcuts.description')}</DialogDescription>
        </DialogHeader>
        <section aria-labelledby="player-shortcuts-player">
          <h3 id="player-shortcuts-player" className="text-body font-semibold text-muted-foreground">
            {t('shortcuts.playerGroup')}
          </h3>
          <ShortcutList rows={player} />
        </section>
        <section aria-labelledby="player-shortcuts-transcript">
          <h3 id="player-shortcuts-transcript" className="text-body font-semibold text-muted-foreground">
            {t('shortcuts.transcriptGroup')}
          </h3>
          <ShortcutList rows={transcript} />
        </section>
      </DialogContent>
    </Dialog>
  )
}

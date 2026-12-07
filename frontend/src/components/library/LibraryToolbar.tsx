import { useTranslation } from 'react-i18next'
import { Search } from 'lucide-react'
import { Input } from '@/components/ui/input'
import { cn } from '@/lib/utils'
import type { LibraryFilter } from '@/hooks/useLibrarySessions'

interface LibraryToolbarProps {
  search: string
  onSearchChange: (value: string) => void
  filter: LibraryFilter
  onFilterChange: (value: LibraryFilter) => void
  // `null` for any count signals "unknown" (source query errored); renders as
  // em-dash to stay honest with the user.
  counts: {
    all: number | null
    inMotion: number | null
  }
}

export function LibraryToolbar({
  search,
  onSearchChange,
  filter,
  onFilterChange,
  counts,
}: LibraryToolbarProps) {
  const { t } = useTranslation('transcription')
  return (
    <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
      <div
        className="flex flex-wrap items-center gap-1.5"
        role="group"
        aria-label={t('toolbar.filterLabel')}
      >
        <FilterChip
          label={t('toolbar.all')}
          count={counts.all}
          active={filter === 'all'}
          onClick={() => onFilterChange('all')}
        />
        <FilterChip
          label={t('toolbar.inMotion')}
          count={counts.inMotion}
          active={filter === 'inMotion'}
          onClick={() => onFilterChange('inMotion')}
        />
      </div>

      <div className="relative md:w-80">
        <Search
          className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground"
          aria-hidden="true"
        />
        <Input
          placeholder={t('toolbar.searchPlaceholder')}
          value={search}
          onChange={(e) => onSearchChange(e.target.value)}
          className="h-11 border-border/70 bg-card pl-9 text-sm placeholder:text-muted-foreground sm:h-9"
          aria-label={t('toolbar.searchLabel')}
        />
      </div>
    </div>
  )
}

interface FilterChipProps {
  label: string
  count: number | null
  active: boolean
  onClick: () => void
}

function FilterChip({ label, count, active, onClick }: FilterChipProps) {
  // Selection is ink on the stone accent with a border, never green: green is
  // kept for the one primary action in view.
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={cn(
        // 44px tall on phones (touch-target rule), 32px from sm.
        'inline-flex h-11 items-center gap-1.5 rounded-full border px-3.5 text-body transition-colors sm:h-8',
        'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2',
        active
          ? 'border-input bg-accent text-foreground'
          : 'border-border bg-card text-muted-foreground hover:border-input hover:text-foreground'
      )}
    >
      <span>{label}</span>
      <span className="text-caption font-normal tabular-nums text-muted-foreground">
        {count === null ? '—' : count}
      </span>
    </button>
  )
}

import { useId, useState, type KeyboardEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { Check, X } from 'lucide-react'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { LANGUAGES, MAX_LANGUAGES, type LanguageOption } from '@/lib/languages'
import { cn } from '@/lib/utils'

interface LanguageSelectorProps {
  languages: string[]
  onChange: (languages: string[]) => void
  /** Take focus on mount: for a selector that just replaced the button that
   *  opened it, which would otherwise drop focus to the dialog. */
  focusOnMount?: boolean
}

/** Offered first: the languages this product's users most often record in. */
const REGIONAL_FIRST = ['id', 'en', 'ms', 'zh', 'jv', 'su']

interface Entry extends LanguageOption {
  name: string
  regional: boolean
}

/** Regional languages in their set order, then the rest A to Z by the name the
 *  reader sees in their own interface language. */
function orderedEntries(names: Map<string, string>, locale: string): Entry[] {
  const all = LANGUAGES.map((l) => ({
    ...l,
    name: names.get(l.value) ?? l.label,
    regional: REGIONAL_FIRST.includes(l.value),
  }))
  const regional = REGIONAL_FIRST.flatMap((code) => all.filter((e) => e.value === code))
  const rest = all.filter((e) => !e.regional).sort((a, b) => a.name.localeCompare(b.name, locale))
  return [...regional, ...rest]
}

function matches(entry: Entry, query: string): boolean {
  const q = query.trim().toLowerCase()
  if (q === '') return true
  return (
    entry.name.toLowerCase().includes(q) ||
    entry.label.toLowerCase().includes(q) ||
    entry.value === q
  )
}

const STONE_SELECTED = 'bg-accent font-semibold text-foreground'

export function LanguageSelector({
  languages,
  onChange,
  focusOnMount = false,
}: LanguageSelectorProps) {
  const { t, i18n } = useTranslation(['transcription', 'common', 'settings'])
  const baseId = useId()
  const listId = `${baseId}-list`
  const [query, setQuery] = useState('')
  const [activeIndex, setActiveIndex] = useState(0)
  const [focused, setFocused] = useState(false)

  const isAutoDetect = languages.length === 1 && languages[0] === 'auto'
  const selected = isAutoDetect ? [] : languages
  const atMax = selected.length >= MAX_LANGUAGES

  const names = new Map(LANGUAGES.map((l) => [l.value, t(`common:${l.labelKey}`)]))
  const entries = orderedEntries(names, i18n.language)
  const visible = entries.filter((e) => matches(e, query))
  const active = visible[Math.min(activeIndex, visible.length - 1)]

  function toggle(code: string) {
    if (isAutoDetect) return onChange([code])
    if (selected.includes(code)) {
      const next = selected.filter((l) => l !== code)
      return onChange(next.length === 0 ? ['auto'] : next)
    }
    if (atMax) return
    onChange([...selected, code])
  }

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    // Enter and the arrows belong to the IME while it is composing (Chinese input).
    if (event.nativeEvent.isComposing || visible.length === 0) return
    const last = visible.length - 1
    if (event.key === 'ArrowDown') setActiveIndex(Math.min(activeIndex + 1, last))
    else if (event.key === 'ArrowUp') setActiveIndex(Math.max(activeIndex - 1, 0))
    else if (event.key === 'Home' && event.ctrlKey) setActiveIndex(0)
    else if (event.key === 'End' && event.ctrlKey) setActiveIndex(last)
    else if (event.key === 'Enter' && active) toggle(active.value)
    else return
    event.preventDefault()
  }

  return (
    <div className="space-y-3">
      <Label htmlFor={`${baseId}-search`}>{t('languageSelector.label')}</Label>
      <p className="text-xs text-muted-foreground">
        {t('languageSelector.hint', { max: MAX_LANGUAGES })}
      </p>
      <button
        type="button"
        aria-pressed={isAutoDetect}
        autoFocus={focusOnMount}
        onClick={() => onChange(['auto'])}
        className={cn(
          'flex min-h-10 w-full items-center justify-center gap-2 rounded-md border bg-card px-4 text-sm transition-colors',
          'hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2',
          isAutoDetect ? `border-foreground ${STONE_SELECTED}` : 'border-input font-semibold'
        )}
      >
        {isAutoDetect && <Check className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />}
        {t('languageSelector.autoDetect')}
      </button>

      <SelectedChips codes={selected} names={names} onRemove={toggle} />

      <Input
        id={`${baseId}-search`}
        role="combobox"
        aria-expanded="true"
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={active ? `${baseId}-${active.value}` : undefined}
        autoComplete="off"
        value={query}
        placeholder={t('settings:languagePicker.search')}
        onChange={(e) => {
          setQuery(e.target.value)
          setActiveIndex(0)
        }}
        onKeyDown={onKeyDown}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
      />
      <LanguageOptions
        id={listId}
        baseId={baseId}
        entries={visible}
        selected={selected}
        atMax={atMax}
        activeValue={focused ? active?.value : undefined}
        onToggle={toggle}
        emptyLabel={t('settings:languagePicker.noResults')}
        label={t('languageSelector.chooseLanguages', { max: MAX_LANGUAGES })}
      />
      {!isAutoDetect && (
        <p className="text-xs text-muted-foreground">
          {t('languageSelector.selectedCount', { selected: selected.length, max: MAX_LANGUAGES })}
        </p>
      )}
    </div>
  )
}

function SelectedChips({
  codes,
  names,
  onRemove,
}: {
  codes: string[]
  names: Map<string, string>
  onRemove: (code: string) => void
}) {
  const { t } = useTranslation('settings')
  if (codes.length === 0) return null
  return (
    <ul className="flex flex-wrap gap-1.5" aria-label={t('languagePicker.selected')}>
      {codes.map((code) => {
        const name = names.get(code) ?? code.toUpperCase()
        return (
          <li key={code}>
            <button
              type="button"
              aria-label={t('languagePicker.remove', { language: name })}
              onClick={() => onRemove(code)}
              className={cn(
                'inline-flex min-h-8 items-center gap-1.5 rounded-full border border-foreground px-3 text-xs transition-colors hover:bg-accent/60',
                'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2',
                STONE_SELECTED
              )}
            >
              <Check className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
              {name}
              <X className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
            </button>
          </li>
        )
      })}
    </ul>
  )
}

interface LanguageOptionsProps {
  id: string
  baseId: string
  entries: Entry[]
  selected: string[]
  atMax: boolean
  activeValue: string | undefined
  onToggle: (code: string) => void
  emptyLabel: string
  label: string
}

function LanguageOptions(props: LanguageOptionsProps) {
  const { id, baseId, entries, selected, atMax, activeValue, onToggle, emptyLabel, label } = props
  if (entries.length === 0) {
    return (
      <p className="rounded-md border border-input px-3 py-3 text-sm text-muted-foreground">
        {emptyLabel}
      </p>
    )
  }
  const firstOther = entries.findIndex((e) => !e.regional)
  return (
    <ul
      id={id}
      role="listbox"
      aria-multiselectable="true"
      aria-label={label}
      className="max-h-56 overflow-y-auto rounded-md border border-input bg-card"
    >
      {entries.map((entry, index) => {
        const isSelected = selected.includes(entry.value)
        const disabled = !isSelected && atMax
        // Keys are handled by the combobox input (aria-activedescendant), as the
        // ARIA pattern asks; options themselves never take focus.
        /* eslint-disable jsx-a11y/click-events-have-key-events */
        return (
          <li
            key={entry.value}
            id={`${baseId}-${entry.value}`}
            role="option"
            aria-selected={isSelected}
            aria-disabled={disabled || undefined}
            // Keep focus in the search field while clicking an option.
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => onToggle(entry.value)}
            className={cn(
              'flex min-h-10 cursor-pointer items-center justify-between gap-2 px-3 text-sm',
              index === firstOther && index > 0 && 'border-t border-input',
              isSelected ? STONE_SELECTED : 'hover:bg-accent/60',
              entry.value === activeValue && 'ring-2 ring-inset ring-ring',
              disabled && 'cursor-not-allowed opacity-45 hover:bg-transparent'
            )}
          >
            {entry.name}
            {isSelected && <Check className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />}
          </li>
        )
      })}
    </ul>
  )
}

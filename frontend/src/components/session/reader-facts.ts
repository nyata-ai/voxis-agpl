import { languageKey, languageName } from '@/components/transcription/turn-meta'
import type { SessionView } from './session-view'

type TranslateFn = (key: string, options?: Record<string, unknown>) => string

/** Languages named at most; a transcript tagging more is rare and a longer
 *  list would not fit the reader's one metadata line. */
const MAX_LANGUAGES = 5

/**
 * The href for a stored source URL, or null when it is not one we would follow.
 * The API only accepts https on submission, but this value is rendered straight
 * into an `href`, so a `javascript:`/`data:` string that reached the row by any
 * other route must degrade to plain text rather than become a clickable link.
 */
export function safeSourceHref(raw: string): string | null {
  try {
    const parsed = new URL(raw)
    return parsed.protocol === 'https:' ? parsed.href : null
  } catch {
    return null
  }
}

/**
 * The session's languages as primary codes, in order: the ones the request
 * named, or, when it asked for automatic detection, the ones the provider
 * tagged on the turns, in the order they were first heard.
 */
export function sessionLanguageKeys(session: Pick<SessionView, 'languages' | 'utterances'>): string[] {
  const explicit = session.languages.length > 0 && !session.languages.includes('auto')
  const source = explicit
    ? session.languages
    : session.utterances.map((utterance) => utterance.language ?? '')
  const keys: string[] = []
  for (const tag of source) {
    const key = languageKey(tag)
    if (key && !keys.includes(key)) keys.push(key)
    if (keys.length >= MAX_LANGUAGES) break
  }
  return keys
}

/** "English · Indonesian": the names in the reader's language, joined the way
 *  the metadata line joins its other facts. Empty for no keys. */
export function languageList(keys: string[], t: TranslateFn, locale: string): string {
  return keys.map((key) => languageName(key, t, locale)).join(' · ')
}

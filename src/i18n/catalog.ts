import type { Locale } from './locales.ts'
import type { MessageValues } from './format.ts'
import type { HistoryMessageKey } from './historyMessages.ts'
import type { MessageKey as StartupMessageKey } from './messages.en.ts'

export type MessageKey = StartupMessageKey | HistoryMessageKey
export type Messages = Record<StartupMessageKey, string>
export type Translate = (key: MessageKey, values?: MessageValues) => string

export type CatalogLoaders = {
  en: () => Promise<Messages>
  es: () => Promise<Messages>
}

/** Formats one message, with the small syntax the formatter reads. The formatter itself loads with the catalogs. */
type FormatMessage = (source: string, values?: MessageValues, locale?: Locale | string) => string

type AnyMessages = Partial<Record<MessageKey, string>>

const catalogs: Partial<Record<Locale, AnyMessages>> = {}
// Kept apart from the catalogs, which are replaced whole and may arrive after a dialog has added its own text.
const addedMessages: Record<Locale, AnyMessages> = { en: {}, es: {} }

// Set before the app mounts: loading a catalog brings the formatter with it. Where it is not set — a message read in a
// test that installed its catalog by hand — a message without values still reads, and one with them reads as written.
let format: FormatMessage | null = null

/** Asks the browser for the formatter chunk. A test can stand in for the asking, the way a missing file does. */
let askForFormatter: () => Promise<FormatMessage> = () => import('./format.ts').then((module) => module.formatMessage)

/** Puts another ask in the place of the browser's own, for a test. */
export function formatterAskIs(ask: () => Promise<FormatMessage>): void {
  askForFormatter = ask
}

/** Hands the formatter to the catalog, the way the lazy runtime does when a catalog loads; null forgets it, for a test. */
export function rememberFormatter(given: FormatMessage | null): void {
  format = given
}

/** The formatter, fetched beside the catalog; a refusal is a refused start, in either language. */
const ensureFormatter = () => {
  if (format !== null) return Promise.resolve()
  return askForFormatter().then((found) => {
    format = found
  })
}

export function installCatalog(locale: Locale, messages: Messages): void {
  catalogs[locale] = messages
}

/** Adds the text of a part that loads after startup, in every language. */
export function addMessages(messages: Record<Locale, AnyMessages>): void {
  Object.assign(addedMessages.en, messages.en)
  Object.assign(addedMessages.es, messages.es)
}

export function resetCatalogs(): void {
  delete catalogs.en
  delete catalogs.es
}

export function translate(locale: Locale, key: MessageKey, values?: MessageValues): string {
  const source = catalogs[locale]?.[key] ?? addedMessages[locale][key] ?? catalogs.en?.[key]
  if (source === undefined) return key
  // A message with nothing to fill in is the answer as it stands; the formatter only speaks for the rest.
  if (!source.includes('{') || format === null) return source
  try {
    return format(source, values, locale)
  } catch {
    return source
  }
}

/** A translator bound to one locale, for pure helpers and tests. */
export function translatorFor(locale: Locale): Translate {
  return (key, values) => translate(locale, key, values)
}

const defaultLoaders: CatalogLoaders = {
  en: () => import('./messages.en.ts').then((module) => module.enMessages),
  es: () => import('./messages.es.ts').then((module) => module.esMessages),
}

/**
 * Loads the active catalog before the app mounts. The formatter comes with it and is required: without it a message
 * with a value in it reads as its own source, and nothing that already read it draws again when it arrives. So both
 * files are in hand before the app mounts, and one that does not arrive keeps the static shell's card, in either
 * language. On a Spanish boot, English is asked for beside the required files as the fallback; it is installed
 * whenever it lands, and neither its refusal nor its silence holds Spanish back.
 */
export async function loadCatalog(locale: Locale, loaders: CatalogLoaders = defaultLoaders): Promise<void> {
  const formatter = ensureFormatter()
  if (locale === 'en') {
    if (!catalogs.en) installCatalog('en', await loaders.en())
  } else {
    if (!catalogs.en) void loaders.en().then((messages) => installCatalog('en', messages), () => undefined)
    installCatalog('es', await loaders.es())
  }
  await formatter
}

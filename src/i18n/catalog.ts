import type { Locale } from './locales.ts'
import type { MessageValues } from './format.ts'
import type { MessageKey } from './messages.en.ts'

export type Messages = Record<MessageKey, string>
export type Translate = (key: MessageKey, values?: MessageValues) => string

export type CatalogLoaders = {
  en: () => Promise<Messages>
  es: () => Promise<Messages>
}

/** Formats one message, with the small syntax the formatter reads. The formatter itself loads with the catalogs. */
type FormatMessage = (source: string, values?: MessageValues, locale?: Locale | string) => string

const catalogs: Partial<Record<Locale, Messages>> = {}

// Set before the app mounts: loading a catalog brings the formatter with it. Where it is not set — a message read in a
// test that installed its catalog by hand — a message without values still reads, and one with them reads as written.
let format: FormatMessage | null = null

/** Hands the formatter to the catalog, the way the lazy runtime does when a catalog loads. */
export function rememberFormatter(given: FormatMessage): void {
  format = given
}

/** The formatter, fetched beside the first catalog so it is never a startup byte. */
const ensureFormatter = () =>
  format ? Promise.resolve() : import('./format.ts').then((module) => { format = module.formatMessage })

export function installCatalog(locale: Locale, messages: Messages): void {
  catalogs[locale] = messages
}

export function resetCatalogs(): void {
  delete catalogs.en
  delete catalogs.es
}

export function translate(locale: Locale, key: MessageKey, values?: MessageValues): string {
  const source = catalogs[locale]?.[key] ?? catalogs.en?.[key]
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
 * Loads the active catalog before the app mounts. A Spanish boot also asks for English in parallel as the fallback;
 * it is welcome whenever it lands, and neither its refusal nor its silence holds Spanish back. The formatter is
 * wanted before the first paint, but a file that refuses to arrive is not worth holding the start back: without it, a
 * message with a value in it reads as it was written until the formatter comes.
 */
export async function loadCatalog(locale: Locale, loaders: CatalogLoaders = defaultLoaders): Promise<void> {
  if (locale === 'en') {
    if (!catalogs.en) installCatalog('en', await loaders.en())
    await ensureFormatter()
    return
  }
  // English is an optional fallback on a Spanish boot: asked for beside the required catalog, installed whenever it
  // lands, and never waited for — neither its refusal nor its silence holds Spanish back.
  if (!catalogs.en) void loaders.en().then((messages) => installCatalog('en', messages), () => undefined)
  const formatter = ensureFormatter().catch(() => undefined)
  installCatalog('es', await loaders.es())
  await formatter
}

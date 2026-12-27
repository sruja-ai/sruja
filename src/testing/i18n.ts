import { afterEach, beforeEach } from 'vitest'
import { installCatalog, rememberFormatter } from '../i18n/catalog.ts'
import { formatMessage } from '../i18n/format.ts'
import { enMessages } from '../i18n/messages.en.ts'

// Existing wording tests stay English: install the English catalog and reset the locale around every test.
// Both stores are imported lazily so a test's `vi.mock('zustand')` is in place before the stores are made.
installCatalog('en', enMessages)
// The formatter loads with the catalogs in the app; tests that install catalogs by hand register it here.
rememberFormatter(formatMessage)

const resetLocale = async () => {
  installCatalog('en', enMessages)
  const { useLocale } = await import('../i18n/localeStore.ts')
  useLocale.setState({ locale: 'en' })
}

beforeEach(resetLocale)
afterEach(resetLocale)

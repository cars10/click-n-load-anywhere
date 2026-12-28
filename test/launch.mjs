// Starts Chromium with dist/chrome loaded. Needs a Chrome or Chromium that still allows
// --load-extension (Chromium, Chrome for Testing); set CHROME=/path/to/binary.
import { cpSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { chromium } from 'playwright-core'

const GUARD = '  if (sender.tab) return\n'

export async function launch(options = {}) {
  // The toolbar popup is out of Playwright's reach, so popup.html is opened in a tab, which the
  // background ignores. Only this copy answers it.
  const ext = mkdtempSync(join(tmpdir(), 'cnla-ext-'))
  cpSync(resolve(import.meta.dirname, '../dist/chrome'), ext, { recursive: true })
  const background = readFileSync(join(ext, 'background.js'), 'utf8')
  if (!background.includes(GUARD)) throw new Error('sender.tab check not found in background.js')
  writeFileSync(join(ext, 'background.js'), background.replace(GUARD, ''))

  const context = await chromium.launchPersistentContext(mkdtempSync(join(tmpdir(), 'cnla-profile-')), {
    executablePath: process.env.CHROME || 'chromium',
    headless: true,
    ignoreHTTPSErrors: true,
    args: ['--headless=new', `--disable-extensions-except=${ext}`, `--load-extension=${ext}`],
    ...options,
  })
  const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'))
  const openPopup = async () => {
    const popup = await context.newPage()
    await popup.goto(new URL('popup.html', worker.url()).href)
    return popup
  }
  return { context, worker, openPopup }
}

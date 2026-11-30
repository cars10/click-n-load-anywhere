// End-to-end test in Chrome: loads the extension, sets the server through the popup, then runs
// every way test/server.mjs's link site sends Click'n'Load. Needs a Chrome or Chromium that
// still allows --load-extension (Chromium, Chrome for Testing); set CHROME=/path/to/binary.
import { execSync } from 'node:child_process'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { chromium } from 'playwright-core'
import { CNL, SITE, start } from './server.mjs'

const chrome =
  process.env.CHROME ||
  execSync('for b in chromium chromium-browser google-chrome; do command -v $b && break; done', { shell: '/bin/sh' })
    .toString()
    .trim()
const ext = resolve(import.meta.dirname, '../src')
const fixtures = await start()
const context = await chromium.launchPersistentContext(mkdtempSync(join(tmpdir(), 'cnla-profile-')), {
  executablePath: chrome,
  headless: true,
  ignoreHTTPSErrors: true,
  args: ['--headless=new', `--disable-extensions-except=${ext}`, `--load-extension=${ext}`],
})

let failed = 0
const check = (name, ok, detail = '') => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${detail ? `  (${detail})` : ''}`)
  if (!ok) failed++
}

try {
  const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'))
  const id = new URL(worker.url()).host

  // Configure through the popup, as a user would.
  const popup = await context.newPage()
  await popup.goto(`chrome-extension://${id}/popup.html`)
  await popup.fill('#server', CNL.replace('http://', ''))
  await popup.click('#save')
  await popup.waitForFunction(() => /Connected|:/.test(document.getElementById('message').textContent))
  check('popup saves and connects', (await popup.textContent('#message')).startsWith('Connected'), await popup.textContent('#message'))
  check('popup shows on', (await popup.textContent('#pill')) === 'On')
  await popup.close()

  for (const mode of ['xhr', 'fetch', 'submit', 'form', 'form-blank']) {
    const before = fixtures.received.length
    const page = await context.newPage()
    await page.goto(`${SITE}/helper.html?mode=${mode}`)
    await page.waitForFunction(() => document.title !== 'pending', null, { timeout: 10_000 })
    const title = await page.title()
    const tabs = context.pages().length
    if (mode.startsWith('form')) {
      check(`${mode}: JDownloader check passes`, title === 'ready', title)
      await page.click('#go')
    }
    const deadline = Date.now() + 10_000
    while (fixtures.received.length === before && Date.now() < deadline) await new Promise((r) => setTimeout(r, 100))
    const got = fixtures.received[before]
    check(`${mode}: server received links`, got?.path === '/flash/addcrypted2' && got.fields.package === 'Test Package' && got.fields.jk.includes('3132'), JSON.stringify(got?.path))
    if (mode === 'xhr' || mode === 'fetch') {
      await page.waitForFunction(() => document.title.includes(':'), null, { timeout: 5000 }).catch(() => {})
      check(`${mode}: page sees the server's answer`, (await page.title()) === `${mode}:200:success`, await page.title())
    }
    const notice = await page
      .waitForFunction(() => document.querySelector('cnla-notice')?.shadowRoot.querySelector('.title')?.textContent, null, { timeout: 5000 })
      .then((h) => h.jsonValue())
      .catch(() => '')
    check(`${mode}: notice shown`, notice.startsWith('Links sent to 127.0.0.1:9777'), notice)
    check(`${mode}: no extra tab opened`, context.pages().length === tabs, `${tabs} → ${context.pages().length}`)
    await page.close()
  }

  // Turned off, nothing is intercepted and the page sees no JDownloader.
  const popup2 = await context.newPage()
  await popup2.goto(`chrome-extension://${id}/popup.html`)
  await popup2.click('.switch')
  await popup2.waitForFunction(() => document.getElementById('pill').textContent === 'Off')
  const page = await context.newPage()
  await page.goto(`${SITE}/helper.html?mode=xhr`)
  await page.waitForFunction(() => document.title !== 'pending')
  check('off: page left alone', (await page.title()) === 'jdcheck-error', await page.title())
} finally {
  await context.close()
  fixtures.close()
}

console.log(failed ? `\n${failed} failed` : '\nall passed')
process.exit(failed ? 1 : 0)

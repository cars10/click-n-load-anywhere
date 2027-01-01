// End-to-end test in Chromium: loads the extension, sets the server through the popup, then runs
// every way test/server.mjs's link site sends Click'n'Load.
import { readFileSync } from 'node:fs'
import { launch } from './launch.mjs'
import { CNL, SITE, start } from './server.mjs'

const fixtures = await start()
const { context, worker, openPopup } = await launch()

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
let failed = 0
const check = (name, ok, detail = '') => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${detail ? `  (${detail})` : ''}`)
  if (!ok) failed++
}

// Firefox's default CSP has upgrade-insecure-requests: http://<LAN address> would be fetched as https.
// Chromium and 127.0.0.1 don't show that, so check that the manifest overrides it.
const csp = JSON.parse(readFileSync('dist/firefox/manifest.json', 'utf8')).content_security_policy?.extension_pages
check('firefox: http servers are not upgraded to https', Boolean(csp) && !csp.includes('upgrade-insecure-requests'), csp)

try {
  // Configure through the popup, as a user would.
  const popup = await openPopup()
  await popup.fill('#server', CNL.replace('http://', ''))
  await popup.click('#save')
  await popup.waitForFunction(() => /Connected|:/.test(document.getElementById('message').textContent))
  check('popup saves and connects', (await popup.textContent('#message')).startsWith('Connected'), await popup.textContent('#message'))
  check('popup shows on', (await popup.textContent('#pill')) === 'On')
  check('popup hides the empty history', await popup.isHidden('#history'))
  await popup.close()
  const deadline = Date.now() + 5000
  while (!(await worker.evaluate(() => chrome.declarativeNetRequest.getDynamicRules())).length && Date.now() < deadline) await sleep(50)

  for (const mode of ['xhr', 'fetch', 'submit', 'form', 'form-blank', 'form-self']) {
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
    while (fixtures.received.length === before && Date.now() < deadline) await sleep(100)
    const got = fixtures.received[before]
    check(`${mode}: server received links`, got?.path === '/flash/addcrypted2' && got.fields.package === 'Test Package' && got.fields.jk.includes('3132'), JSON.stringify(got?.path))
    if (mode === 'xhr' || mode === 'fetch') {
      await page.waitForFunction(() => document.title.includes(':'), null, { timeout: 5000 }).catch(() => {})
      check(`${mode}: page sees the server's answer`, (await page.title()) === `${mode}:200:success`, await page.title())
    }
    const card = page.locator('cnla-notice .card')
    const notice = await card.innerText({ timeout: 5000 }).catch(() => '')
    check(`${mode}: notice shown`, /Links sent\s+Test Package\s+to 127\.0\.0\.1:9777/.test(notice), JSON.stringify(notice))
    check(`${mode}: notice styled despite the CSP`, (await card.evaluate((el) => getComputedStyle(el).position).catch(() => '')) === 'fixed')
    if (mode === 'form-self') await page.waitForURL(`${SITE}/**`, { timeout: 5000 }).catch(() => {})
    check(`${mode}: page still there`, page.url().startsWith(SITE), page.url())
    check(`${mode}: no extra tab opened`, context.pages().length === tabs, `${tabs} → ${context.pages().length}`)
    await page.close()
  }

  // Failures say why, and the close button works.
  {
    const page = await context.newPage()
    await page.goto(`${SITE}/helper.html?mode=form`)
    fixtures.fail = true
    await page.click('#go')
    const notice = await page.locator('cnla-notice .card').innerText({ timeout: 5000 }).catch(() => '')
    check('failure: notice says why', /Links not sent\s+no space/.test(notice), JSON.stringify(notice))
    await page.click('cnla-notice button')
    check('failure: notice closes', (await page.locator('cnla-notice').count()) === 0)
    fixtures.fail = false
    await page.close()
  }

  // History: seven requests so far, the newest five are kept, and entries can be removed.
  {
    const popup = await openPopup()
    const rows = popup.locator('#entries li')
    await rows.first().waitFor()
    check('history: keeps 5', (await rows.count()) === 5, String(await rows.count()))
    check('history: newest first, with the reason', (await rows.first().innerText()).includes('no space'), JSON.stringify(await rows.first().innerText()))
    await rows.first().locator('button').click()
    await popup.waitForFunction(() => document.querySelectorAll('#entries li').length === 4)
    check('history: removes the right entry', !(await popup.innerText('#entries')).includes('no space'))
    // Two at once must not bring one of them back.
    await popup.evaluate(() => document.querySelectorAll('#entries button').forEach((b) => b.click()))
    await popup.waitForSelector('#history', { state: 'hidden', timeout: 5000 }).catch(() => {})
    const { history } = await popup.evaluate(() => chrome.storage.local.get('history'))
    check('history: removing all at once empties it', history.length === 0, String(history.length))
    await popup.close()
  }

  // Turned off, nothing is intercepted and the page sees no JDownloader.
  const popup2 = await openPopup()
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

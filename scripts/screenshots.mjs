// Writes assets/store/: the pictures for the store listings and the README, taken from the real
// extension. Stores want 1280x800 screenshots, Chrome also a 440x280 promo tile.
import { mkdirSync, readFileSync } from 'node:fs'
import { launch } from '../test/launch.mjs'

const OUT = 'assets/store'
const SITE = 'https://links.example/open-movies'
const SERVER = 'http://192.168.1.10:9666'
const MINUTE = 60_000
const HISTORY = [
  { ago: 0, ok: true, package: 'Big Buck Bunny (2008) 2160p' },
  { ago: 12, ok: true, package: 'Sintel (2010) 1080p' },
  { ago: 95, ok: false, package: 'Tears of Steel (2012) 2160p', error: "Can't reach 192.168.1.10:9666" },
  { ago: 180, ok: true, package: 'Elephants Dream (2006)' },
  { ago: 1500, ok: true, package: 'Cosmos Laundromat (2015) 1080p' },
]
const FONT = "font-family: 'DejaVu Sans', system-ui, sans-serif"

mkdirSync(OUT, { recursive: true })
const { context, worker, openPopup } = await launch({ viewport: { width: 1280, height: 800 } })

try {
  await worker.evaluate(
    ([server, history]) => chrome.storage.local.set({ server, history }),
    [SERVER, HISTORY.map(({ ago, ...entry }, i) => ({ id: String(i), at: Date.now() - ago * MINUTE, site: 'links.example', error: '', ...entry }))],
  )

  // Popup, as it is, on a plain backdrop.
  const popups = {}
  for (const scheme of ['light', 'dark']) {
    const popup = await openPopup()
    await popup.emulateMedia({ colorScheme: scheme })
    await popup.setViewportSize({ width: 380, height: 700 })
    await popup.locator('#entries li').first().waitFor()
    await popup.waitForFunction(() => document.getElementById('pill').textContent === 'On')
    await popup.evaluate(() => document.activeElement.blur())
    // CSS zoom rather than a device scale factor: the notice's page needs 1:1.
    await popup.evaluate(() => (document.documentElement.style.zoom = 1.1))
    await popup.setViewportSize({ width: 418, height: 900 })
    await popup.waitForTimeout(400) // the switch's transition
    popups[scheme] = (await popup.locator('main').screenshot()).toString('base64')
    await popup.close()
  }

  const page = await context.newPage()
  const compose = async (name, dark, title, text) => {
    await page.setViewportSize({ width: 1280, height: 800 })
    await page.setContent(`<body style="margin:0;height:800px;display:flex;align-items:center;justify-content:center;gap:80px;${FONT};
      background:${dark ? 'linear-gradient(135deg,#17172a,#2a1a42)' : 'linear-gradient(135deg,#e9e9ff,#f3e8ff)'};color:${dark ? '#f0f0f8' : '#1b1b2b'}">
      <div style="width:460px"><div style="font-size:42px;font-weight:700;line-height:1.2">${title}</div>
      <p style="font-size:20px;line-height:1.55;opacity:.8">${text}</p></div>
      <img style="border-radius:16px;box-shadow:0 24px 60px rgba(20,10,60,.3)" src="data:image/png;base64,${popups[dark ? 'dark' : 'light']}"></body>`)
    await page.screenshot({ path: `${OUT}/${name}.png` })
  }
  await compose('2-popup-light', false, 'Your download manager, anywhere', 'Enter its address once. Click’n’Load buttons then reach it on your NAS, server or another PC.')
  await compose('3-popup-dark', true, 'See what was sent', 'The last five are listed, with the reason when one failed. Remove any of them with a click.')

  // Notice, on a made-up link site.
  const site = `<!doctype html><meta charset="utf-8"><title>Open Movies</title><body style="margin:0;background:#f4f5f8;color:#1b1b2b;${FONT}">
    <div style="background:#25304a;color:#fff;padding:20px 48px;font-size:20px;font-weight:700">Open Movies</div>
    <main style="max-width:860px;margin:56px auto;background:#fff;border:1px solid #dfe2ea;border-radius:12px;padding:36px 40px">
      <h1 style="margin:0 0 6px;font-size:28px">Big Buck Bunny (2008) 2160p</h1>
      <p style="color:#666c7d;margin:0 0 24px">3 files · 1.8 GB</p>
      ${[1, 2, 3].map((n) => `<div style="padding:13px 0;border-top:1px solid #e8eaf0">big-buck-bunny.part${n}.rar<span style="float:right;color:#666c7d">600 MB</span></div>`).join('')}
      <button style="margin-top:26px;padding:13px 24px;border:0;border-radius:8px;background:#e07b1f;color:#fff;font-size:16px;font-weight:600">Click'n'Load</button>
    </main></body>`
  await context.route(SITE, (route) => route.fulfill({ contentType: 'text/html', body: site }))
  await page.goto(SITE)
  const show = async (reply) => {
    await worker.evaluate(
      async ([url, reply]) => {
        const tab = (await chrome.tabs.query({})).find((t) => t.url === url)
        await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: showNotice, args: [reply] })
      },
      [SITE, { server: new URL(SERVER).host, status: 200, error: '', ...reply }],
    )
    // Hovering pauses its timer.
    await page.locator('cnla-notice .title').hover()
    await page.waitForTimeout(700)
  }
  const sent = { ok: true, package: HISTORY[0].package }
  await show(sent)
  await page.screenshot({ path: `${OUT}/1-notice.png` })
  await page.emulateMedia({ colorScheme: 'dark' })
  await show({ ok: false, status: 0, package: '', error: "Can't reach 192.168.1.10:9666" })
  await page.screenshot({ path: `${OUT}/4-notice-failed.png` })

  const icon = readFileSync('assets/icon.svg').toString('base64')
  await page.goto('about:blank')
  await page.setViewportSize({ width: 440, height: 280 })
  await page.setContent(`<body style="margin:0;height:280px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:18px;${FONT};background:linear-gradient(135deg,#17172a,#3a2160);color:#fff">
    <img width="104" height="104" src="data:image/svg+xml;base64,${icon}"><div style="font-size:26px;font-weight:700">Click'n'Load Anywhere</div></body>`)
  await page.screenshot({ path: `${OUT}/promo-440x280.png` })
} finally {
  await context.close()
}

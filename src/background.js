// Catches Click'n'Load to 127.0.0.1:9666 at the network layer, so nothing in the page (fetch,
// XHR, forms) is patched, which sites may check for. Works the same in Chrome and Firefox:
// - declarativeNetRequest answers the requests the way JDownloader would (jdcheck.js says it
//   runs, /flash/add* says "success") from files in cnl/, so no request leaves the browser;
// - a non-blocking webRequest listener reads the /flash/add* form data and this posts it to
//   the server, where the page's CSP and mixed-content rules (https page, http LAN server)
//   don't apply.
// Chrome's MV3 can't block in webRequest, hence the split.

const ACCESS = { origins: ['<all_urls>'] }
const CNL = '^http://(?:127\\.0\\.0\\.1|localhost):9666/'
const RULE_IDS = [1, 2, 3, 4, 5]
const TIMEOUT = 20_000
const HISTORY_SIZE = 5

const SUBRESOURCES = ['sub_frame', 'script', 'xmlhttprequest', 'ping', 'object', 'other']

async function getSettings() {
  const { server = '', enabled = true } = await chrome.storage.local.get(['server', 'enabled'])
  return { server, enabled }
}

/** Whether forwarding is on and able to work. Firefox makes host access optional. */
async function getState() {
  const { server, enabled } = await getSettings()
  const access = await chrome.permissions.contains(ACCESS)
  return { server, enabled, access, active: Boolean(server && enabled && access) }
}

// Rules persist across restarts and updates, so they only change with the settings. Calls are
// chained: two overlapping updates would race on the same rule ids.
let applying = Promise.resolve()
function apply() {
  applying = applying.then(applyNow, applyNow)
}

async function applyNow() {
  const state = await getState()
  await chrome.declarativeNetRequest.updateDynamicRules({
    removeRuleIds: RULE_IDS,
    addRules: state.active ? rules(state.server) : [],
  })
}

function rules(server) {
  const redirect = (id, priority, path, resourceTypes, redirect) => ({
    id,
    priority,
    action: { type: 'redirect', redirect },
    condition: { regexFilter: CNL + path, resourceTypes },
  })
  return [
    // Files in the extension, not data: URLs: Firefox rejects data: redirects (and with them the
    // whole rule update).
    redirect(1, 2, 'jdcheck\\.js', SUBRESOURCES, { extensionPath: '/cnl/jdcheck.js' }),
    redirect(2, 2, 'crossdomain\\.xml', SUBRESOURCES, { extensionPath: '/cnl/crossdomain.xml' }),
    // The links themselves are posted by the webRequest listener below.
    redirect(3, 2, 'flash/add', SUBRESOURCES, { extensionPath: '/cnl/success.txt' }),
    // A form posted into a tab: browsers refuse top-level data: pages, so an extension page
    // takes the navigation instead and steps back, or closes a tab opened for it.
    redirect(4, 2, 'flash/add', ['main_frame'], { extensionPath: '/sent.html' }),
    // "/", "/flash": the server answers these like JDownloader.
    redirect(5, 1, '(.*)$', [...SUBRESOURCES, 'main_frame'], { regexSubstitution: `${server}/\\1` }),
  ]
}

// Registered at the top level so the service worker (Chrome) or event page (Firefox) wakes for it.
chrome.webRequest.onBeforeRequest.addListener(
  (details) => {
    if (new URL(details.url).port === '9666') relay(details)
  },
  // Firefox match patterns can't hold a port (they then never match), so the port is checked above.
  { urls: ['http://127.0.0.1/flash/add*', 'http://localhost/flash/add*'] },
  ['requestBody'],
)

/** Posts one Click'n'Load request to the server and reports the result on the page. */
async function relay(details) {
  // Asked first: a tab opened for the form closes any moment, and with it goes its opener.
  const notify = tabToNotify(details)
  const { active, server } = await getState()
  if (!active) return
  const serverHost = new URL(server).host
  const { pathname, search } = new URL(details.url)
  const post = details.method !== 'GET'
  const body = post ? encodeBody(details.requestBody) : ''
  const pkg = new URLSearchParams(post ? body : search).get('package')?.trim() || ''
  let reply
  try {
    const res = await fetch(server + pathname + search, {
      method: post ? 'POST' : 'GET',
      headers: post ? { 'content-type': 'application/x-www-form-urlencoded' } : undefined,
      body: post ? body : undefined,
      credentials: 'omit',
      signal: AbortSignal.timeout(TIMEOUT),
    })
    const text = await res.text()
    // Servers answer "success" or "failed <reason>".
    const ok = res.ok && !/^\s*failed/i.test(text)
    const error = ok ? '' : text.trim().replace(/^failed\s*/i, '') || `${res.status} ${res.statusText}`
    reply = { ok, status: res.status, error }
  } catch (err) {
    reply = { ok: false, status: 0, error: err?.name === 'TimeoutError' ? `${serverHost} did not answer` : `Can't reach ${serverHost}` }
  }
  const noticeTab = await notify
  const site = noticeTab?.url ? safeHost(noticeTab.url) : ''
  const entry = { id: crypto.randomUUID(), at: Date.now(), ok: reply.ok, site, package: pkg, error: reply.error }
  await updateHistory((history) => [entry, ...history].slice(0, HISTORY_SIZE))
  if (noticeTab) {
    chrome.scripting
      .executeScript({ target: { tabId: noticeTab.id }, func: showNotice, args: [{ ...reply, server: serverHost, package: pkg }] })
      .catch(() => {})
  }
}

// Chained like apply(): two requests at once, or one while the popup removes an entry, would
// overwrite each other's change.
let updatingHistory = Promise.resolve()
function updateHistory(change) {
  const run = async () => {
    const { history = [] } = await chrome.storage.local.get('history')
    await chrome.storage.local.set({ history: change(history) })
  }
  updatingHistory = updatingHistory.then(run, run)
  return updatingHistory
}

/**
 * The tab whose page sent the links. A form posted into a tab goes through sent.html, which goes
 * back to the site or closes the tab: wait for that, then it's this tab or the one that opened it.
 */
async function tabToNotify({ tabId, type }) {
  if (tabId < 0) return null
  const getTab = (id) => chrome.tabs.get(id).catch(() => null)
  let tab = await getTab(tabId)
  if (type !== 'main_frame') return tab
  const opener = tab?.openerTabId
  for (let i = 0; i < 50 && tab; i++) {
    await new Promise((resolve) => setTimeout(resolve, 100))
    tab = await getTab(tabId)
    if (tab?.status === 'complete' && /^https?:/.test(tab.url)) return tab
  }
  return opener != null ? getTab(opener) : null
}

/** Browsers give url-encoded and multipart bodies as formData, anything else as raw bytes. */
function encodeBody(requestBody) {
  if (requestBody?.formData) {
    return new URLSearchParams(Object.entries(requestBody.formData).flatMap(([k, vs]) => vs.map((v) => [k, v]))).toString()
  }
  const decoder = new TextDecoder()
  return (requestBody?.raw ?? []).map((part) => (part.bytes ? decoder.decode(part.bytes) : '')).join('')
}

function safeHost(url) {
  try {
    return new URL(url).host
  } catch {
    return ''
  }
}

/** Runs in the page (isolated world): a short notice, since the page itself shows nothing. */
function showNotice(reply) {
  if (!document.body) return
  document.querySelector('cnla-notice')?.remove()
  const host = document.createElement('cnla-notice')
  const root = host.attachShadow({ mode: 'open' })
  // A file of the extension, which the page's CSP doesn't apply to; Firefox drops inline styles.
  const css = document.createElement('link')
  css.rel = 'stylesheet'
  css.href = chrome.runtime.getURL('notice.css')
  css.addEventListener('load', () => (host.style.display = ''))
  host.style.display = 'none'
  root.innerHTML = `
    <div class="card">
      <span class="icon">
        <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true">
          <path class="good" d="M4 10.5 8.2 14.5 16 6" /><path class="bad" d="M10 4.5v6.5M10 15v.01" />
        </svg>
      </span>
      <div class="text">
        <div class="title"></div>
        <div class="detail"></div>
        <div class="server"></div>
      </div>
      <button type="button" aria-label="Close">
        <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true"><path d="m3 3 8 8M11 3l-8 8" /></svg>
      </button>
      <div class="bar"></div>
    </div>`
  root.prepend(css)
  const $ = (selector) => root.querySelector(selector)
  $('.card').classList.add(reply.ok ? 'ok' : 'err')
  $('.text').setAttribute('role', reply.ok ? 'status' : 'alert')
  $('.title').textContent = reply.ok ? 'Links sent' : 'Links not sent'
  $('.detail').textContent = reply.ok ? reply.package : reply.error
  $('.server').textContent = reply.ok ? `to ${reply.server}` : reply.error.includes(reply.server) ? '' : reply.server
  $('button').addEventListener('click', () => host.remove())
  $('.bar').addEventListener('animationend', () => host.remove())
  document.documentElement.append(host)
}

/** Checks that a Click'n'Load server answers at `server`. */
async function test(server) {
  try {
    const res = await fetch(`${server}/jdcheck.js`, { credentials: 'omit', signal: AbortSignal.timeout(8000) })
    const text = await res.text()
    if (!res.ok || !/jdownloader\s*=\s*true/.test(text)) {
      return { ok: false, error: `Answered, but not as Click'n'Load (${res.status})` }
    }
    return { ok: true, version: text.match(/version\s*=\s*['"]([^'"]+)/)?.[1] || '' }
  } catch (err) {
    return { ok: false, error: err?.name === 'TimeoutError' ? 'No answer' : 'Not reachable' }
  }
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  // Only the popup sends messages: there are no content scripts.
  if (sender.tab) return
  if (msg?.type === 'state') {
    getState().then(sendResponse)
    return true
  }
  if (msg?.type === 'test' && typeof msg.server === 'string') {
    test(msg.server).then(sendResponse)
    return true
  }
  if (msg?.type === 'forget') updateHistory((history) => history.filter((entry) => entry.id !== msg.id))
})

chrome.storage.onChanged.addListener((changes) => {
  if (changes.server || changes.enabled) apply()
})
chrome.permissions.onAdded.addListener(apply)
chrome.permissions.onRemoved.addListener(apply)

chrome.runtime.onInstalled.addListener(apply)

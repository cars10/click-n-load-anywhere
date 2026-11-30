// Background: keeps the page scripts and network rules in line with the settings, and posts
// the Click'n'Load requests that page.js hands over to the configured server.
// A service worker in Chrome, an event page in Firefox; both wake for the events below.

const ACCESS = { origins: ['<all_urls>'] }
const SCRIPT_IDS = ['cnla-page', 'cnla-bridge']
const RULE_IDS = [1, 2]
const CNL_URL = '^https?://(?:127\\.0\\.0\\.1|localhost|\\[::1\\]):9666/'
const TIMEOUT = 20_000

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

// Re-registering while a previous run is still unregistering would fail on duplicate ids.
let applying = Promise.resolve()
function apply() {
  applying = applying.then(applyNow, applyNow)
  return applying
}

async function applyNow() {
  const state = await getState()
  await chrome.declarativeNetRequest.updateDynamicRules({
    removeRuleIds: RULE_IDS,
    addRules: state.active ? rules(state.server) : [],
  })
  const registered = await chrome.scripting.getRegisteredContentScripts()
  const ours = registered.map((s) => s.id).filter((id) => SCRIPT_IDS.includes(id))
  if (ours.length) await chrome.scripting.unregisterContentScripts({ ids: ours })
  if (state.active) {
    const common = { matches: ['<all_urls>'], allFrames: true, runAt: 'document_start' }
    await chrome.scripting.registerContentScripts([
      { id: 'cnla-page', js: ['page.js'], world: 'MAIN', ...common },
      { id: 'cnla-bridge', js: ['bridge.js'], ...common },
    ])
  }
  return state
}

/** Network rules for what page.js can't catch: navigations, frames, synchronous XHR. */
function rules(server) {
  return [
    {
      id: 1,
      priority: 1,
      action: { type: 'redirect', redirect: { regexSubstitution: `${server}/\\1` } },
      condition: {
        regexFilter: `${CNL_URL}(.*)$`,
        resourceTypes: ['main_frame', 'sub_frame', 'xmlhttprequest', 'other'],
      },
    },
    {
      // page.js answers the JDownloader check; the real script tag would only produce a CSP
      // violation report to the site, or a request to whatever listens on this device.
      id: 2,
      priority: 2,
      action: { type: 'block' },
      condition: { regexFilter: `${CNL_URL}jdcheck\\.js`, resourceTypes: ['script'] },
    },
  ]
}

/** Posts one Click'n'Load request from a page to the server. */
async function relay({ method, path, body }, sender) {
  const { server } = await getSettings()
  const serverHost = server ? new URL(server).host : ''
  const site = sender.tab?.url ? safeHost(sender.tab.url) : ''
  const pkg = packageName(body)
  // Only the protocol's own endpoints: a page must not use this to reach other server paths.
  if (!server || typeof path !== 'string' || !/^\/flash(?:[/?]|$)/.test(path)) {
    return { ok: false, status: 0, error: server ? 'Not a Click\'n\'Load request' : 'No server set' }
  }
  const post = method !== 'GET'
  let reply
  try {
    const res = await fetch(server + path, {
      method: post ? 'POST' : 'GET',
      headers: post ? { 'content-type': 'application/x-www-form-urlencoded' } : undefined,
      body: post ? String(body ?? '') : undefined,
      credentials: 'omit',
      signal: AbortSignal.timeout(TIMEOUT),
    })
    const text = await res.text()
    // JDownloader, pyLoad and holsdir answer "success" or "failed <reason>".
    const ok = res.ok && !/^\s*failed/i.test(text)
    const error = ok ? '' : text.trim().replace(/^failed\s*/i, '') || `${res.status} ${res.statusText}`
    reply = { ok, status: res.status, text, error }
  } catch (err) {
    const timeout = err?.name === 'TimeoutError'
    reply = { ok: false, status: 0, text: '', error: timeout ? `${serverHost} did not answer` : `Can't reach ${serverHost}` }
  }
  await chrome.storage.local.set({
    last: { at: Date.now(), ok: reply.ok, site, package: pkg, error: reply.error },
  })
  if (sender.tab?.id != null) {
    const notice = { type: 'notice', ok: reply.ok, status: reply.status, error: reply.error, server: serverHost, package: pkg }
    chrome.tabs.sendMessage(sender.tab.id, notice, { frameId: 0 }).catch(() => {})
  }
  return { ...reply, server: serverHost }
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

function packageName(body) {
  try {
    return new URLSearchParams(String(body ?? '')).get('package')?.trim() || ''
  } catch {
    return ''
  }
}

function safeHost(url) {
  try {
    return new URL(url).host
  } catch {
    return ''
  }
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  // Requests from pages arrive through the content script, so they always carry a tab.
  if (msg?.type === 'relay' && sender.tab) {
    relay(msg, sender).then(sendResponse)
    return true
  }
  // The rest is the popup's. Pages can't send runtime messages, only our content scripts can.
  if (msg?.type === 'apply') {
    apply().then(sendResponse)
    return true
  }
  if (msg?.type === 'state') {
    getState().then(sendResponse)
    return true
  }
  if (msg?.type === 'test' && typeof msg.server === 'string') {
    test(msg.server).then(sendResponse)
    return true
  }
})

chrome.runtime.onInstalled.addListener(() => apply())
chrome.runtime.onStartup.addListener(() => apply())
chrome.permissions.onAdded.addListener(() => apply())
chrome.permissions.onRemoved.addListener(() => apply())

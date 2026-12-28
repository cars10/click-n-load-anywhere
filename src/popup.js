const ACCESS = { origins: ['<all_urls>'] }
const $ = (id) => document.getElementById(id)
const form = $('form')
const input = $('server')
const enabled = $('enabled')
const message = $('message')

function say(text, kind = '') {
  message.textContent = text
  message.className = `message ${kind}`
}

/** "192.168.1.10:9666" → "http://192.168.1.10:9666"; keeps a path for reverse proxies. */
function normalize(value) {
  let v = value.trim()
  if (!v) return ''
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(v)) v = `http://${v}`
  const url = new URL(v)
  if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new Error('Use an http or https address')
  if (url.search || url.hash) throw new Error('Leave out ? and # parts')
  return `${url.origin}${url.pathname.replace(/\/+$/, '')}`
}

function render(state) {
  const pill = $('pill')
  if (state.active) {
    pill.textContent = 'On'
    pill.className = 'pill on'
  } else if (state.server && state.enabled && !state.access) {
    pill.textContent = 'No access'
    pill.className = 'pill warn'
  } else {
    pill.textContent = 'Off'
    pill.className = 'pill'
  }
  $('access').hidden = state.access
}

async function refresh() {
  render(await chrome.runtime.sendMessage({ type: 'state' }))
}

async function test(server) {
  say('Checking…')
  const result = await chrome.runtime.sendMessage({ type: 'test', server })
  if (result.ok) say(`Connected${result.version ? ` · ${result.version}` : ''}`, 'ok')
  else say(`${new URL(server).host}: ${result.error}`, 'err')
  return result.ok
}

async function save() {
  let server
  try {
    server = normalize(input.value)
    input.removeAttribute('aria-invalid')
  } catch (err) {
    input.setAttribute('aria-invalid', 'true')
    say(err.message.startsWith('Use') || err.message.startsWith('Leave') ? err.message : 'Not a valid address', 'err')
    return
  }
  // Firefox grants host access only on request, and only while handling the click: this has
  // to be the first thing awaited. Chrome grants it at install and resolves right away.
  const granted = server && enabled.checked ? await chrome.permissions.request(ACCESS) : true
  input.value = server
  await chrome.storage.local.set({ server, enabled: enabled.checked })
  await refresh()
  if (!server) return say('No server set, forwarding is off.')
  if (!granted) return say("Without site access, Click'n'Load can't be caught.", 'err')
  if (!enabled.checked) return say('Saved. Forwarding is paused.')
  await test(server)
}

function ago(ms) {
  const s = Math.round((Date.now() - ms) / 1000)
  if (s < 60) return 'just now'
  if (s < 3600) return `${Math.round(s / 60)} min ago`
  if (s < 86400) return `${Math.round(s / 3600)} h ago`
  return new Date(ms).toLocaleDateString()
}

function renderHistory(history = []) {
  $('history').hidden = !history.length
  $('entries').replaceChildren(
    ...history.map((entry) => {
      const row = $('entry').content.cloneNode(true)
      const name = entry.package || 'Links'
      const find = (selector) => row.querySelector(selector)
      find('li').classList.toggle('err', !entry.ok)
      find('.status').textContent = entry.ok ? 'Sent' : 'Failed'
      find('.name').textContent = find('.name').title = name
      const details = [entry.ok ? '' : entry.error || 'Unknown error', entry.site, ago(entry.at)]
      find('.details').textContent = find('.details').title = details.filter(Boolean).join(' · ')
      find('button').setAttribute('aria-label', `Remove ${name} from history`)
      find('button').addEventListener('click', () => forget(entry.id))
      return row
    }),
  )
}

/** The background removes it, since it may be adding an entry right now; onChanged redraws. */
function forget(id) {
  chrome.runtime.sendMessage({ type: 'forget', id })
}

chrome.storage.onChanged.addListener((changes) => {
  if (!changes.history) return
  // Redrawing drops the focus: keep it in place for the keyboard.
  const buttons = () => [...$('entries').querySelectorAll('button')]
  const focused = buttons().indexOf(document.activeElement)
  renderHistory(changes.history.newValue)
  if (focused >= 0) (buttons()[focused] ?? buttons().at(-1) ?? input).focus()
})

form.addEventListener('submit', (e) => {
  e.preventDefault()
  save()
})
enabled.addEventListener('change', () => save())
input.addEventListener('input', () => input.removeAttribute('aria-invalid'))

$('test').addEventListener('click', async () => {
  try {
    const server = normalize(input.value)
    if (!server) return say('Enter an address first.', 'err')
    await test(server)
  } catch {
    say('Not a valid address', 'err')
  }
})

$('grant').addEventListener('click', async () => {
  if (await chrome.permissions.request(ACCESS)) await refresh()
})

chrome.storage.local.get(['server', 'enabled', 'history']).then(({ server = '', enabled: on = true, history }) => {
  input.value = server
  enabled.checked = on
  renderHistory(history)
  if (!server) input.focus()
})
refresh()

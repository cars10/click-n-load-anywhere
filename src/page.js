// Runs in the page's own JavaScript world (MAIN) from document_start, and only while forwarding
// is on. Link sites talk Click'n'Load to 127.0.0.1:9666, where nothing listens on this device.
// This script answers their JDownloader checks itself and hands every Click'n'Load request to
// the extension (via bridge.js), which posts it to the configured server from the background.
// Posting from the background rather than redirecting the page's own request keeps the page's
// CSP and mixed-content rules (an https page posting to an http LAN address) out of the way.
;(() => {
  const CNL = /^https?:\/\/(?:127\.0\.0\.1|localhost|\[::1\]):9666(?=\/|$)/i
  const JDCHECK = "jdownloader=true;\nvar version='click-n-load-anywhere';\n"
  const TIMEOUT = 30_000

  // Sites test `jdownloader` after loading jdcheck.js, and many reset it to false first, so
  // writes are swallowed. Configurable, so a page that declares `let jdownloader` still runs.
  Object.defineProperty(window, 'jdownloader', { get: () => true, set() {}, configurable: true })

  // The jdcheck.js script tag itself fails (the extension blocks it, and nothing listens on
  // this device). Its error would make the page warn "is JDownloader running?", so report it
  // as loaded. Capturing on window runs before the element's own onerror.
  addEventListener(
    'error',
    (e) => {
      const el = e.target
      if (el instanceof HTMLScriptElement && cnlPath(el.src)?.startsWith('/jdcheck.js')) {
        e.stopImmediatePropagation()
        el.dispatchEvent(new Event('load'))
      }
    },
    true,
  )

  /** Path and query of a Click'n'Load URL, or null for any other URL. */
  function cnlPath(url) {
    try {
      const u = new URL(url, location.href)
      return CNL.test(u.href) ? u.pathname + u.search : null
    } catch {
      return null
    }
  }

  /** Requests a real JDownloader answers without involving the server. */
  function localAnswer(path) {
    const p = path.split('?')[0]
    if (p === '/jdcheck.js') return { ok: true, status: 200, text: JDCHECK, type: 'text/javascript' }
    if (p === '/' || p === '/flash' || p === '/flash/') return { ok: true, status: 200, text: 'JDownloader' }
    return null
  }

  function encode(body) {
    if (body == null) return ''
    if (typeof body === 'string') return body
    if (body instanceof URLSearchParams) return body.toString()
    if (body instanceof FormData) {
      return new URLSearchParams([...body].filter(([, v]) => typeof v === 'string')).toString()
    }
    return String(body)
  }

  const pending = new Map()
  let seq = 0

  addEventListener('message', (e) => {
    const d = e.data
    if (!d || d.cnla !== 'reply' || !pending.has(d.id)) return
    pending.get(d.id)(d)
    pending.delete(d.id)
  })

  /** Resolves to { ok, status, text } once the server answered, or ok: false, status: 0. */
  function relay(method, path, body) {
    const local = localAnswer(path)
    if (local) return Promise.resolve(local)
    return new Promise((resolve) => {
      const id = `${++seq}:${Math.random().toString(36).slice(2)}`
      pending.set(id, resolve)
      setTimeout(() => {
        if (pending.delete(id)) resolve({ ok: false, status: 0, text: '' })
      }, TIMEOUT)
      postMessage({ cnla: 'relay', id, method: String(method).toUpperCase(), path, body }, '*')
    })
  }

  // fetch()
  const nativeFetch = window.fetch
  window.fetch = function (input, init) {
    // Read the URL without constructing a Request: that would consume the body of a Request input.
    const path = cnlPath(input instanceof Request ? input.url : input)
    if (path == null) return nativeFetch.apply(this, arguments)
    let req
    try {
      req = new Request(input, init)
    } catch {
      return nativeFetch.apply(this, arguments)
    }
    return req
      .text()
      .then((body) => relay(req.method, path, body))
      .then((r) => {
        if (!r.status) throw new TypeError('Failed to fetch')
        return new Response(r.text, { status: r.status, headers: { 'content-type': r.type || 'text/plain' } })
      })
  }

  // XMLHttpRequest (jQuery's $.post and most older sites). Synchronous requests can't wait for
  // the extension; they fall through to the network rule, which redirects them.
  const XHR = XMLHttpRequest.prototype
  const { open: nativeOpen, send: nativeSend } = XHR
  const intercepted = new WeakMap()

  XHR.open = function (method, url, async) {
    const path = cnlPath(url)
    if (path != null && async !== false) intercepted.set(this, { method: String(method).toUpperCase(), path })
    else intercepted.delete(this)
    return nativeOpen.apply(this, arguments)
  }

  XHR.send = function (body) {
    const req = intercepted.get(this)
    if (!req) return nativeSend.apply(this, arguments)
    const xhr = this
    const hasBody = req.method !== 'GET' && req.method !== 'HEAD'
    xhr.dispatchEvent(new ProgressEvent('loadstart'))
    relay(req.method, req.path, hasBody ? encode(body) : '').then((r) => finishXhr(xhr, r))
  }

  function finishXhr(xhr, r) {
    const text = r.status ? r.text : ''
    let response = text
    if (xhr.responseType === 'json') {
      try {
        response = JSON.parse(text)
      } catch {
        response = null
      }
    }
    const props = { readyState: 4, status: r.status, statusText: r.status ? 'OK' : '', responseText: text, response }
    for (const [key, value] of Object.entries(props)) {
      Object.defineProperty(xhr, key, { value, configurable: true })
    }
    xhr.dispatchEvent(new Event('readystatechange'))
    for (const type of r.status ? ['load', 'loadend'] : ['error', 'loadend']) {
      xhr.dispatchEvent(new ProgressEvent(type))
    }
  }

  // Forms posting to 127.0.0.1:9666, often into a new tab or a hidden iframe.
  function relayForm(form, submitter) {
    const has = (attr) => submitter?.hasAttribute?.(attr)
    const path = cnlPath(has('formaction') ? submitter.formAction : form.action)
    if (path == null) return false
    const method = (has('formmethod') ? submitter.formMethod : form.method || 'get').toUpperCase()
    let data
    try {
      data = encode(new FormData(form, submitter || undefined))
    } catch {
      data = encode(new FormData(form))
    }
    if (method === 'POST') {
      relay('POST', path, data)
    } else {
      const url = new URL(path, 'http://x')
      url.search = data
      relay('GET', url.pathname + url.search, '')
    }
    return true
  }

  // Bubble phase on window runs last, so a page that handles its own submit (and posts with
  // XHR instead) has already called preventDefault and is left alone.
  addEventListener('submit', (e) => {
    if (!e.defaultPrevented && e.target instanceof HTMLFormElement && relayForm(e.target, e.submitter)) {
      e.preventDefault()
    }
  })

  // form.submit() fires no submit event.
  const nativeSubmit = HTMLFormElement.prototype.submit
  HTMLFormElement.prototype.submit = function () {
    if (!relayForm(this, null)) nativeSubmit.call(this)
  }
})()

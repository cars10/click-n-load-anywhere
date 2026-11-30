// Content script (isolated world) next to page.js: page scripts can't reach the extension, so
// page.js posts its Click'n'Load requests here, and this forwards them to the background and
// the answer back. In the top frame it also shows the background's notice about the result,
// since a form post (often from a hidden iframe) leaves the page itself no feedback.
;(() => {
  addEventListener('message', async (e) => {
    const d = e.data
    if (!d || d.cnla !== 'relay' || typeof d.id !== 'string') return
    let reply
    try {
      reply = await chrome.runtime.sendMessage({ type: 'relay', method: d.method, path: d.path, body: d.body })
    } catch {
      reply = null
    }
    reply ??= { ok: false, status: 0, error: 'Extension not reachable, reload the page' }
    postMessage({ cnla: 'reply', id: d.id, ok: reply.ok, status: reply.status, text: reply.text ?? '' }, '*')
    if (!reply.status && reply.error && window === top) notify(reply)
  })

  if (window === top) {
    chrome.runtime.onMessage.addListener((msg) => {
      if (msg?.type === 'notice') notify(msg)
    })
  }

  let host, timer

  function notify(reply) {
    if (!document.body) return
    if (!host) {
      host = document.createElement('cnla-notice')
      host.attachShadow({ mode: 'open' }).innerHTML = `
        <style>
          :host { all: initial; }
          .box {
            position: fixed; z-index: 2147483647; left: 50%; bottom: 24px;
            transform: translate(-50%, 12px); opacity: 0; transition: opacity .2s, transform .2s;
            display: flex; align-items: center; gap: 12px; max-width: min(92vw, 420px);
            padding: 12px 16px; border-radius: 14px; background: #16161d; color: #f4f4f8;
            font: 500 14px/1.35 system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
            box-shadow: 0 12px 32px rgba(0,0,0,.28), 0 0 0 1px rgba(255,255,255,.06);
          }
          .box.show { opacity: 1; transform: translate(-50%, 0); }
          .dot { flex: none; width: 22px; height: 22px; border-radius: 50%; display: grid; place-items: center;
                 font-size: 13px; font-weight: 700; color: #fff; background: #22a06b; }
          .err .dot { background: #e5484d; }
          .sub { display: block; color: #a8a8b8; font-weight: 400; font-size: 12.5px; margin-top: 2px;
                 overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-width: 340px; }
        </style>
        <div class="box" role="status"><span class="dot"></span><span><span class="title"></span><span class="sub"></span></span></div>`
    }
    if (!host.isConnected) document.documentElement.append(host)
    const root = host.shadowRoot
    const box = root.querySelector('.box')
    box.classList.toggle('err', !reply.ok)
    root.querySelector('.dot').textContent = reply.ok ? '✓' : '!'
    root.querySelector('.title').textContent = reply.ok
      ? `Links sent to ${reply.server || 'your server'}`
      : "Click'n'Load failed"
    root.querySelector('.sub').textContent = reply.ok ? reply.package || '' : reply.error || `Server answered ${reply.status}`
    requestAnimationFrame(() => box.classList.add('show'))
    clearTimeout(timer)
    timer = setTimeout(() => box.classList.remove('show'), reply.ok ? 3500 : 6000)
  }
})()

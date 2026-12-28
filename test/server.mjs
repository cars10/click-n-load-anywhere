// Test fixtures, for manual testing and for test/run.mjs:
// - a link site at https://localhost:8443 that behaves like filecrypt: strict CSP, checks
//   for JDownloader via 127.0.0.1:9666/jdcheck.js, then sends links one of several ways;
// - a Click'n'Load server at http://127.0.0.1:9777 that records what it receives.
// Nothing listens on 9666, as on a phone. Run: node test/server.mjs
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync } from 'node:fs'
import http from 'node:http'
import https from 'node:https'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

export const SITE = 'https://localhost:8443'
export const CNL = 'http://127.0.0.1:9777'

const MODES = ['form', 'form-blank', 'form-self', 'submit', 'xhr', 'fetch']

function cert() {
  const dir = mkdtempSync(join(tmpdir(), 'cnla-'))
  execFileSync('openssl', [
    'req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1', '-subj', '/CN=localhost',
    '-keyout', join(dir, 'key.pem'), '-out', join(dir, 'cert.pem'),
  ], { stdio: 'ignore' })
  return { key: readFileSync(join(dir, 'key.pem')), cert: readFileSync(join(dir, 'cert.pem')) }
}

// What filecrypt-like sites post; the server doesn't decrypt in this test.
const FIELDS = { source: 'https://localhost:8443/', jk: "function f(){ return '31323334353637383930393837363534';}", crypted: 'dGVzdA==', package: 'Test Package', passwords: 'secret' }

function page(mode) {
  const inputs = Object.entries(FIELDS).map(([k, v]) => `<input type="hidden" name="${k}" value="${v.replace(/"/g, '&quot;')}">`).join('')
  const target = { 'form-blank': ' target="_blank"', 'form-self': '' }[mode] ?? ' target="hidden"'
  return `<!doctype html><meta charset="utf-8"><title>pending</title>
<h1 id="status">checking</h1>
<iframe name="hidden" style="display:none"></iframe>
<form id="cnl" method="post" action="http://127.0.0.1:9666/flash/addcrypted2"${target}>${inputs}<button id="go">Click'n'Load</button></form>
<script>
  var jdownloader = false
  var mode = ${JSON.stringify(mode)}
  function done(text) { document.getElementById('status').textContent = text; document.title = text }
  function body() { return new URLSearchParams(new FormData(document.getElementById('cnl'))).toString() }
  function send() {
    if (!jdownloader) return done('no-jdownloader')
    if (mode.startsWith('form')) return done('ready')
    if (mode === 'submit') { document.getElementById('cnl').submit(); return done('submitted') }
    if (mode === 'xhr') {
      var x = new XMLHttpRequest()
      x.open('POST', 'http://127.0.0.1:9666/flash/addcrypted2')
      x.setRequestHeader('Content-Type', 'application/x-www-form-urlencoded')
      x.onload = function () { done('xhr:' + x.status + ':' + x.responseText.trim()) }
      x.onerror = function () { done('xhr-error') }
      return x.send(body())
    }
    if (mode === 'fetch') {
      return fetch('http://127.0.0.1:9666/flash/addcrypted2', { method: 'POST', body: new URLSearchParams(body()) })
        .then(function (r) { return r.text().then(function (t) { done('fetch:' + r.status + ':' + t.trim()) }) })
        .catch(function () { done('fetch-error') })
    }
  }
  var s = document.createElement('script')
  s.src = 'http://127.0.0.1:9666/jdcheck.js'
  s.onload = send
  s.onerror = function () { done('jdcheck-error') }
  document.head.appendChild(s)
</script>`
}

const CSP = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline' http://127.0.0.1:9666",
  "connect-src 'self' http://127.0.0.1:9666",
  "form-action 'self' http://127.0.0.1:9666",
  "frame-src 'self' http://127.0.0.1:9666",
].join('; ')

export function start() {
  const fixtures = { received: [], fail: false, close: () => { site.close(); cnl.close() } }
  const site = https.createServer(cert(), (req, res) => {
    const url = new URL(req.url, SITE)
    const mode = url.searchParams.get('mode') || 'xhr'
    if (url.pathname !== '/helper.html' || !MODES.includes(mode)) {
      res.writeHead(200, { 'content-type': 'text/html' })
      return res.end(MODES.map((m) => `<p><a href="/helper.html?mode=${m}">${m}</a>`).join(''))
    }
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'content-security-policy': CSP })
    res.end(page(mode))
  })

  const cnl = http.createServer((req, res) => {
    let body = ''
    req.on('data', (c) => (body += c))
    req.on('end', () => {
      const cors = { 'access-control-allow-origin': '*' }
      if (req.url === '/jdcheck.js') {
        res.writeHead(200, { 'content-type': 'text/javascript', ...cors })
        return res.end("jdownloader=true;\nvar version='mock';\n")
      }
      if (req.method === 'POST' && req.url.startsWith('/flash/')) {
        fixtures.received.push({ path: req.url, fields: Object.fromEntries(new URLSearchParams(body)) })
        console.log('received', req.url, body.slice(0, 80))
        res.writeHead(200, { 'content-type': 'text/plain', ...cors })
        return res.end(fixtures.fail ? 'failed no space\r\n' : 'success\r\n')
      }
      res.writeHead(404, cors)
      res.end('failed unknown path\r\n')
    })
  })

  return new Promise((resolve) => {
    site.listen(8443, () => cnl.listen(9777, '127.0.0.1', () => resolve(fixtures)))
  })
}

if (import.meta.url === `file://${process.argv[1]}`) {
  await start()
  console.log(`1. Load the extension from src/:
   Chrome:  chrome://extensions → Developer mode → Load unpacked → src/
   Firefox: about:debugging#/runtime/this-firefox → Load Temporary Add-on → src/manifest.json
2. In its popup, enter ${CNL}
3. Open ${SITE}/ (accept the self-signed certificate) and pick a way to send links

Received links show up here. Ctrl+C stops.`)
}

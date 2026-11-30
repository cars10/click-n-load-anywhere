# Click'n'Load Anywhere

A browser extension for Chrome, Firefox and Firefox for Android that sends Click'n'Load links to
a download server on another machine, such as [holsdir](https://github.com/cars10/holsdir),
pyLoad, or JDownloader running on your NAS.

![Popup](assets/store/screenshot-popup.png)

Link sites send Click'n'Load to `127.0.0.1:9666`, where JDownloader listens on the same
computer. When your downloader runs somewhere else, or you're on a phone, nothing answers
there. Plain redirect extensions fail on sites like filecrypt, because those first load
`127.0.0.1:9666/jdcheck.js` to check that JDownloader is running, and stop when it isn't
("Ist JDownloader installiert?").

This extension:

- **passes the JDownloader check.** It answers `jdcheck.js` itself and keeps `jdownloader`
  set to `true`, even when the page resets it.
- **catches every way a site sends links**: forms (including into a new tab or a hidden
  iframe), `form.submit()`, `XMLHttpRequest` (jQuery) and `fetch`. Navigations and frames
  it doesn't catch in the page are redirected by a network rule.
- **posts the links from the extension's background**, not from the page. The page's content
  security policy and mixed-content blocking (an https site posting to an http LAN address)
  don't apply there.
- **shows a short notice** on the page when the links have arrived, or why they didn't.

## Setup

1. Install the extension.
2. Click its icon (on Android: menu → Extensions → Click'n'Load Anywhere).
3. Enter your server's Click'n'Load address, e.g. `http://192.168.1.10:9666`, and press Save.
   Firefox then asks for access to all sites, which the extension needs to catch the buttons.
4. Click a Click'n'Load button on any link site.

The server has to be reachable from the browser. When you're away from home, use a VPN such as
Tailscale or WireGuard. The address may also be an https URL behind a reverse proxy, with a
path (`https://dl.example.com/cnl`).

Click'n'Load has no authentication: any web page can send links to it, which is also true for
JDownloader itself. Use a server that only stages incoming links for you to confirm (holsdir
does), and don't expose port 9666 to the internet.

## Development

Everything runs in Docker (node plus Chromium); you only need `docker` and `make`.

```sh
make install   # npm ci in the container (make lint/test/build/dev do this too)
make lint      # web-ext lint (Firefox's checks)
make test      # end-to-end test in Chromium against test/server.mjs
make dev       # the test link site and a Click'n'Load server, for trying it by hand
make build     # dist/click_n_load_anywhere-<version>.zip, for both stores
make shell     # a shell in the container
```

`make dev` uses the host network, so open `https://localhost:8443/` in your own browser and
enter `127.0.0.1:9777` in the popup. For Chrome, load `src/` unpacked in `chrome://extensions`
with developer mode on. Running the extension in Firefox (`npx web-ext run --source-dir src`, or
`--target firefox-android` with adb) needs a browser on the host, so it isn't in the Makefile.

The extension has no build step: `src/` is the extension.

| File | Runs | Does |
| --- | --- | --- |
| `background.js` | service worker (Chrome), event page (Firefox) | registers the page scripts and network rules while forwarding is on; posts the links to the server |
| `page.js` | page's own JS world, every frame | fakes JDownloader; catches forms, XHR and `fetch` to 9666 |
| `bridge.js` | content script, every frame | passes requests between `page.js` and the background; shows the notice |
| `popup.*` | popup | settings |

## Releasing

Bump `version` in `src/manifest.json` (and `package.json`), then `make lint test build`, and upload the zip from `dist/` to both stores.

## License

MIT

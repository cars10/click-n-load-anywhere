# Click'n'Load Anywhere

A browser extension for Chrome, Firefox and Firefox for Android that sends Click'n'Load links to
a download manager on another machine, such as [holsdir](https://holsdir.dev)
([GitHub](https://github.com/cars10/holsdir)), JDownloader or pyLoad on your NAS.

![Notice on a page after the links were sent](assets/store/1-notice.png)

| Light | Dark |
| --- | --- |
| ![Popup with the server address and the last five requests](assets/store/2-popup-light.png) | ![The same popup in dark mode](assets/store/3-popup-dark.png) |

Link sites send Click'n'Load to `127.0.0.1:9666`, where a download manager listens on the same
computer. When yours runs somewhere else, or you're on a phone, nothing answers there. This
extension answers instead and forwards the links to your server:

- It passes the sites' check for a running JDownloader (`jdcheck.js`).
- It works at the network layer and patches nothing in the page.
- It posts the links from its background, so the page's content security policy and
  mixed-content blocking (https site, http server in your network) don't get in the way.
- A notice on the page says that the links arrived, or why they didn't. The popup lists the last
  five.

## Setup

1. Install the extension.
2. Click its icon (on Android: menu → Extensions → Click'n'Load Anywhere).
3. Enter your server's Click'n'Load address, e.g. `http://192.168.1.10:9666`, and press Save.
   Firefox then asks for access to all sites, which the extension needs to catch the buttons.
4. Click a Click'n'Load button on any link site.

The server has to be reachable from the browser. An https address behind a reverse proxy, with a
path (`https://dl.example.com/cnl`), works too.

Click'n'Load has no login: anyone who can reach the port can add links. Keep it inside your
network and don't expose it to the internet.

## Development

Everything runs in Docker (node plus Chromium); you only need `docker` and `make`.

```sh
make dev           # a test link site and a Click'n'Load server, to try the extension against
make build         # dist/click-n-load-anywhere-{chrome,firefox}-<version>.zip
make test          # end-to-end test in Chromium
make lint          # web-ext lint (Firefox's checks)
make screenshots   # retake assets/store/*.png
```

`make dev` prints how to load the extension and what to open. `src/` loads as it is in both
browsers, so there's nothing to build while working on it: reload the extension after a change.

CI lints, tests and builds every change; the zips are attached to each run. Publishing is done by
hand, see [PUBLISHING.md](PUBLISHING.md).

## License

MIT. See also the [privacy policy](PRIVACY.md).

# Publishing

## TODO before the first release

- [ ] Commit and push, and check that CI is green.
- [ ] Make sure the GitHub repository is public: both listings link to `PRIVACY.md`.
- [ ] Install both builds by hand and send links from a real site, also in Firefox for Android.
- [ ] Remove any older Click'n'Load extension first: with two installed, links are sent twice.
- [ ] Decide on Firefox's data declaration. `src/manifest.json` says `"required": ["none"]`, as
      nothing goes to the developer. Links do leave the browser though, to the server the user
      entered. If Mozilla's reviewer objects, change it to `["websiteContent"]`.
- [ ] Check that the Firefox add-on id `click-n-load-anywhere@cars10` is the one you want. It can't
      be changed after the first upload.

## Every release

1. Raise `version` in `src/manifest.json`. Stores refuse a version they have seen.
2. If the look changed: `make screenshots`.
3. Push. Download the `chrome` and `firefox` artifacts from the CI run and unpack each once: the
   zip inside is what you upload. Or run `make lint test build` and take them from `dist/`.

## Chrome Web Store

- [ ] Register at https://chrome.google.com/webstore/devconsole (one-time fee), verify the contact
      email, and turn on 2-step verification for the Google account.
- [ ] "New item", upload `click-n-load-anywhere-chrome-<version>.zip`.
- [ ] Store listing: texts below, category "Tools", language English.
  - Icon: `src/icons/128.png`
  - Screenshots: `assets/store/1-notice.png` to `4-notice-failed.png` (1280x800)
  - Small promo tile: `assets/store/promo-440x280.png`
- [ ] Privacy tab:
  - Single purpose and permission reasons: below.
  - Remote code: no.
  - Data usage: declare what the form asks for with the links in mind (they go only to the user's
    own server), and confirm the three statements.
  - Privacy policy: https://github.com/cars10/click-n-load-anywhere/blob/main/PRIVACY.md
- [ ] Submit. Access to all sites usually means a slower, manual review.

## Firefox (addons.mozilla.org)

- [ ] Sign in at https://addons.mozilla.org/developers/ and turn on two-factor authentication.
- [ ] "Submit a New Add-on" → "On this site" (listed).
- [ ] Upload `click-n-load-anywhere-firefox-<version>.zip` and tick Firefox and Firefox for Android.
- [ ] Source code question: no. Nothing is minified or bundled.
- [ ] Listing: texts below, category "Download Management", license MIT, the privacy policy's text,
      the same screenshots, icon `src/icons/128.png`.
- [ ] Notes for the reviewer: below.

## After both are live

- [ ] Add the two store links to the "Setup" section of the README.

## Texts

**Name**: Click'n'Load Anywhere

**Summary**: Sends Click'n'Load links to your download manager on another machine, such as
JDownloader or pyLoad.

**Description**:

> Click'n'Load buttons only work when your download manager runs on the same computer. This
> extension sends the links to the one on your NAS, server or another PC instead, also from your
> phone (Firefox for Android).
>
> Enter the address of your download manager once, for example http://192.168.1.10:9666, and use
> Click'n'Load buttons as usual. A short notice tells you that the links arrived, or why they
> didn't. The popup lists the last five.
>
> Works with any download manager that accepts Click'n'Load over the network. No account, no
> tracking, open source.

**Single purpose**: Forwards Click'n'Load requests, which web pages send to 127.0.0.1:9666, to the
download manager address the user has set.

**Permission reasons**:

| Permission | Reason |
| --- | --- |
| `declarativeNetRequest` | Answers or redirects requests to 127.0.0.1:9666, where no download manager runs on this device. |
| `webRequest` | Reads the form data of Click'n'Load requests to 127.0.0.1:9666/flash/add*, to forward them. Doesn't block. |
| `scripting` | Shows the notice with the result on the page that sent the links. |
| `storage` | Keeps the server address, the on/off switch and the last five requests, on the device. |
| Access to all sites | Click'n'Load buttons are on many different sites, and the user's server can have any address. |

**Reviewer notes**: To test without a download manager, run `make dev` from the repository (needs
Docker). It starts a Click'n'Load server on http://127.0.0.1:9777 (enter that in the popup) and a
test site on https://localhost:8443/ with a self-signed certificate.

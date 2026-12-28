// dist/<browser>/ and dist/click-n-load-anywhere-<browser>-<version>.zip for both stores. src/
// itself loads in both browsers; the stores each get a manifest without the other's keys.
import { execFileSync } from 'node:child_process'
import { cpSync, readFileSync, rmSync, writeFileSync } from 'node:fs'

const manifest = JSON.parse(readFileSync('src/manifest.json', 'utf8'))
const { service_worker, scripts } = manifest.background
const { browser_specific_settings, ...common } = manifest
const manifests = {
  chrome: { ...common, background: { service_worker } },
  firefox: { ...manifest, background: { scripts } },
}

rmSync('dist', { recursive: true, force: true })
for (const [browser, content] of Object.entries(manifests)) {
  cpSync('src', `dist/${browser}`, { recursive: true })
  writeFileSync(`dist/${browser}/manifest.json`, JSON.stringify(content, null, 2) + '\n')
  const zip = `click-n-load-anywhere-${browser}-${manifest.version}.zip`
  execFileSync('npx', ['web-ext', 'build', '--source-dir', `dist/${browser}`, '--artifacts-dir', 'dist', '--filename', zip], { stdio: 'inherit' })
}

// Builds Windows installers (x64 + arm64) with NSIS' makensis. Works on Linux, macOS and Windows hosts.
import { execFileSync } from 'node:child_process'
import { existsSync, readdirSync, readFileSync, mkdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { homedir, platform } from 'node:os'
const version = JSON.parse(readFileSync('package.json', 'utf8')).version
const cache = join(homedir(), '.cache', 'electron-builder'), winCache = join(process.env.LOCALAPPDATA || '', 'electron-builder', 'Cache')
function findNsis() {
  for (const base of [cache, winCache]) {
    const root = join(base, 'nsis-3.0.4.1'); if (!existsSync(root)) continue
    const sub = readdirSync(root).find(n => n.startsWith('nsis-3.0.4.1-') && !n.endsWith('.state') && !n.endsWith('.7z'))
    if (sub) return join(root, sub)
  }
  throw new Error('NSIS not found. Run `npx electron-builder --win nsis` once so it downloads NSIS, or install NSIS and set NSISDIR.')
}
const nsis = process.env.NSISDIR || findNsis()
const makensis = process.env.MAKENSIS || (platform() === 'win32' ? join(nsis, 'Bin', 'makensis.exe') : join(nsis, 'linux', 'makensis'))
mkdirSync('release', { recursive: true })
const only = (process.env.ARCHS || 'x64,arm64').split(',')
for (const [arch, dir] of [['x64', 'release/win-unpacked'], ['arm64', 'release/win-arm64-unpacked']]) {
  if (!only.includes(arch)) continue
  if (!existsSync(dir)) { console.log('skip', arch, '(no', dir + ')'); continue }
  const out = resolve(`release/NextC-Setup-${version}-${arch}.exe`)
  execFileSync(makensis, ['-V2', `-DVERSION=${version}`, `-DARCH=${arch}`, `-DSRC_DIR=${resolve(dir)}`, `-DOUT_FILE=${out}`, `-DICON=${resolve('build/icon.ico')}`, 'build/installer.nsi'], { stdio: 'inherit', env: { ...process.env, NSISDIR: nsis, NSISCONFDIR: nsis } })
  console.log('built', out)
}

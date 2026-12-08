// Assembles a Windows x64 build from the official Electron binary + this app. Works from any OS (no native modules, no code signing).
import { execSync } from 'node:child_process'
import { cpSync, mkdirSync, rmSync, readFileSync, writeFileSync, renameSync, existsSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { createRequire } from 'node:module'
const require = createRequire(import.meta.url)
const pkg = JSON.parse(readFileSync('package.json', 'utf8'))
const electronVersion = JSON.parse(readFileSync('node_modules/electron/package.json', 'utf8')).version
const platform = process.env.PKG_PLATFORM || 'win32', arch = 'x64'
const out = `release/NextC-${platform}-${arch}`, stage = 'release/.stage'

execSync('npm run build', { stdio: 'inherit' })
rmSync('release', { recursive: true, force: true }); mkdirSync(stage, { recursive: true })
cpSync('dist', join(stage, 'dist'), { recursive: true })
for (const f of walk(join(stage, 'dist'))) if (f.endsWith('.map')) rmSync(f)
writeFileSync(join(stage, 'package.json'), JSON.stringify({ name: 'nextc', productName: 'NextC', version: pkg.version, main: 'dist/main/index.js', description: pkg.description }, null, 2))

const { downloadArtifact } = require('@electron/get')
const zip = await downloadArtifact({ version: electronVersion, platform, arch, artifactName: 'electron' })
mkdirSync(out, { recursive: true })
execSync(`unzip -q -o "${zip}" -d "${out}"`)
const asar = require('@electron/asar')
await asar.createPackage(stage, join(out, 'resources', 'app.asar'))
rmSync(join(out, 'resources', 'default_app.asar'), { force: true })
if (platform === 'win32') renameSync(join(out, 'electron.exe'), join(out, 'NextC.exe'))
else if (existsSync(join(out, 'electron'))) renameSync(join(out, 'electron'), join(out, 'NextC'))
cpSync('README.md', join(out, 'README.md'))
rmSync(stage, { recursive: true, force: true })
console.log('Packaged', out, `(Electron ${electronVersion})`)
function walk(d) { return readdirSync(d).flatMap(n => { const p = join(d, n); return statSync(p).isDirectory() ? walk(p) : [p] }) }

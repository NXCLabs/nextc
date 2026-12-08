import { build } from 'esbuild'
import { readdirSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
let failed = 0
for (const f of readdirSync('tests').filter(f => f.endsWith('.test.ts'))) {
  const out = `/tmp/nextc-tests/${f.replace('.ts', '.cjs')}`
  await build({ entryPoints: [`tests/${f}`], bundle: true, platform: 'node', target: 'node22', outfile: out, format: 'cjs', logLevel: 'error', external: ['electron'] })
  console.log(`\n▶ ${f}`)
  const r = spawnSync('node', [out], { stdio: 'inherit' })
  if (r.status !== 0) failed++
}
process.exit(failed ? 1 : 0)

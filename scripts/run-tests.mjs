
import { build } from 'esbuild'
import { readdirSync, mkdtempSync, rmSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const outputDir = mkdtempSync(join(tmpdir(), 'nextc-tests-'))
let failed = 0

try {
  for (const f of readdirSync('tests').filter(f => f.endsWith('.test.ts'))) {
    const out = join(outputDir, f.replace('.ts', '.cjs'))

    await build({
      entryPoints: [`tests/${f}`],
      bundle: true,
      platform: 'node',
      target: 'node22',
      outfile: out,
      format: 'cjs',
      logLevel: 'error',
      external: ['electron']
    })

    console.log(`\n▶ ${f}`)

    const result = spawnSync('node', [out], { stdio: 'inherit' })

    if (result.error || result.status !== 0) {
      failed++
    }
  }
} finally {
  rmSync(outputDir, { recursive: true, force: true })
}

process.exitCode = failed ? 1 : 0

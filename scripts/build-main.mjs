import { build } from 'esbuild'
const common = { bundle: true, platform: 'node', target: 'node22', sourcemap: true, logLevel: 'info', external: ['electron'], alias: { '@shared': './src/shared' } }
await build({ ...common, entryPoints: ['src/main/index.ts'], outfile: 'dist/main/index.js', format: 'cjs' })
await build({ ...common, entryPoints: ['src/preload/index.ts'], outfile: 'dist/preload/index.js', format: 'cjs' })

import { copyFileSync, mkdirSync } from 'node:fs'
mkdirSync('dist', { recursive: true })
copyFileSync('build/icon.png', 'dist/icon.png')

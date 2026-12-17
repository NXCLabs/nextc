import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { getWorkspaceEditorFiles } from '../src/main/project/editorFiles'

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nextc-editor-files-'))

try {
  fs.mkdirSync(path.join(root, 'src'), { recursive: true })
  fs.mkdirSync(path.join(root, 'node_modules', 'sample', 'types'), { recursive: true })
  fs.mkdirSync(path.join(root, 'node_modules', '@types', 'sample'), { recursive: true })
  fs.writeFileSync(path.join(root, 'src', 'main.ts'), 'export const value = 42')
  fs.writeFileSync(path.join(root, 'src', 'client.jsx'), 'export const view = <main />')
  fs.writeFileSync(path.join(root, 'src', '.env.ts'), 'export const hidden = true')
  fs.writeFileSync(path.join(root, 'src', 'large.ts'), 'x'.repeat(600_001))
  fs.writeFileSync(path.join(root, 'node_modules', 'sample', 'index.ts'), 'export {}')
  fs.writeFileSync(
    path.join(root, 'node_modules', 'sample', 'package.json'),
    JSON.stringify({ name: 'sample', types: 'types/index.d.ts' })
  )
  fs.writeFileSync(
    path.join(root, 'node_modules', 'sample', 'types', 'index.d.ts'),
    'export declare const sample: string'
  )
  fs.writeFileSync(path.join(root, 'node_modules', 'sample', 'types', 'index.d.mts'), 'export declare const alternate: string')
  fs.writeFileSync(path.join(root, 'node_modules', '@types', 'sample', 'index.d.ts'), 'export interface Sample { value: string }')
  fs.writeFileSync(path.join(root, 'node_modules', 'sample', 'types', 'large.d.ts'), 'x'.repeat(600_001))

  const key = `sk-${'a'.repeat(32)}`
  fs.writeFileSync(path.join(root, 'src', 'credential.ts'), `export const key = '${key}'`)
  const result = getWorkspaceEditorFiles(root)

  assert.deepEqual(result.files.map(file => file.path), [
    'src/client.jsx',
    'src/credential.ts',
    'src/main.ts'
  ])
  assert.deepEqual(result.declarations.map(file => file.path).sort(), [
    'node_modules/@types/sample/index.d.ts',
    'node_modules/sample/types/index.d.mts',
    'node_modules/sample/types/index.d.ts'
  ])
  assert.deepEqual(result.packageJsons.map(file => file.path), [
    'node_modules/sample/package.json'
  ])
  assert.equal(result.declarationsLimited, true)
  assert.equal(result.files.some(file => file.text.includes(key)), false)
  assert.equal(result.limited, true)
  console.log('  ✓ workspace editor index respects ignores, protections, redaction and source/declaration limits')
} finally {
  fs.rmSync(root, { recursive: true, force: true })
}

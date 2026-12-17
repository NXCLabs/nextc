import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { readWorkspaceTypeScriptConfig } from '../src/main/project/tsconfig'

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nextc-tsconfig-'))
let outsideConfig = ''

try {
  fs.mkdirSync(path.join(root, 'configs'), { recursive: true })
  fs.writeFileSync(path.join(root, 'base.json'), `{
    "compilerOptions": {
      "target": "ES2019",
      "baseUrl": ".",
      "paths": { "@base/*": ["shared/*"] },
      "strict": true,
    }
  }`)
  fs.writeFileSync(path.join(root, 'tsconfig.json'), `{
    // comment with commas, and "quotes"
    "extends": "./base.json",
    "compilerOptions": {
      "target": "ES2020",
      "paths": { "@/*": ["src/*"], },
      "description": "keep // inside strings",
    },
  }`)

  const config = readWorkspaceTypeScriptConfig(root)
  assert.equal(config.error, '')
  assert.equal(config.configFile, 'tsconfig.json')
  assert.equal(config.baseUrl, '.')
  assert.deepEqual(config.paths, { '@/*': ['src/*'] })
  assert.equal(config.compilerOptions.strict, true)
  assert.equal(config.compilerOptions.target, 'ES2020')
  assert.equal(config.compilerOptions.description, 'keep // inside strings')
  assert.deepEqual(config.projects.map(project => project.configFile), ['tsconfig.json'])

  fs.writeFileSync(path.join(root, 'configs', 'paths.json'), `{
    "compilerOptions": { "paths": { "@config/*": ["src/*"] } }
  }`)
  fs.writeFileSync(path.join(root, 'tsconfig.json'), '{ "extends": "./configs/paths.json" }')
  const inheritedPaths = readWorkspaceTypeScriptConfig(root)
  assert.equal(inheritedPaths.baseUrl, '')
  assert.equal(inheritedPaths.pathsBaseUrl, 'configs')
  assert.deepEqual(inheritedPaths.paths, { '@config/*': ['src/*'] })

  fs.mkdirSync(path.join(root, 'packages', 'app'), { recursive: true })
  fs.mkdirSync(path.join(root, 'packages', 'shared'), { recursive: true })
  fs.writeFileSync(path.join(root, 'packages', 'app', 'tsconfig.json'), JSON.stringify({
    compilerOptions: {
      moduleResolution: 'Bundler',
      baseUrl: '.',
      types: ['workspace-globals'],
      typeRoots: ['../../types'],
      rootDirs: ['src', 'generated'],
      customConditions: ['development']
    },
    references: [{ path: '../shared' }]
  }))
  fs.writeFileSync(path.join(root, 'packages', 'shared', 'tsconfig.json'), JSON.stringify({
    compilerOptions: { strictNullChecks: true, baseUrl: '.' }
  }))
  fs.writeFileSync(path.join(root, 'tsconfig.json'), JSON.stringify({
    references: [{ path: './packages/app' }]
  }))
  const projectReferences = readWorkspaceTypeScriptConfig(root)
  assert.equal(projectReferences.error, '')
  assert.deepEqual(projectReferences.projects.map(project => project.configFile), [
    'tsconfig.json',
    'packages/app/tsconfig.json',
    'packages/shared/tsconfig.json'
  ])
  assert.equal(projectReferences.projects[1].compilerOptions.moduleResolution, 'Bundler')
  assert.equal(projectReferences.projects[1].baseUrl, 'packages/app')
  assert.deepEqual(projectReferences.projects[1].compilerOptions.types, ['workspace-globals'])
  assert.deepEqual(projectReferences.projects[1].compilerOptions.typeRoots, ['types'])
  assert.deepEqual(projectReferences.projects[1].compilerOptions.rootDirs, [
    'packages/app/src',
    'packages/app/generated'
  ])
  assert.deepEqual(projectReferences.projects[1].compilerOptions.customConditions, ['development'])
  assert.equal(projectReferences.projects[2].baseUrl, 'packages/shared')

  fs.mkdirSync(path.join(root, 'node_modules', '@scope', 'base'), { recursive: true })
  fs.writeFileSync(
    path.join(root, 'node_modules', '@scope', 'base', 'tsconfig.json'),
    '{ "compilerOptions": { "strictNullChecks": true } }'
  )
  fs.writeFileSync(path.join(root, 'tsconfig.json'), '{ "extends": "@scope/base/tsconfig.json" }')
  const packageConfig = readWorkspaceTypeScriptConfig(root)
  assert.equal(packageConfig.error, '')
  assert.equal(packageConfig.compilerOptions.strictNullChecks, true)
  assert.equal(packageConfig.projects.length, 1)

  fs.writeFileSync(path.join(root, 'packages', 'app', 'tsconfig.json'), JSON.stringify({
    references: [{ path: '../shared' }]
  }))
  fs.writeFileSync(path.join(root, 'packages', 'shared', 'tsconfig.json'), JSON.stringify({
    references: [{ path: '../app' }]
  }))
  fs.writeFileSync(path.join(root, 'tsconfig.json'), JSON.stringify({
    references: [{ path: './packages/app' }]
  }))
  const circular = readWorkspaceTypeScriptConfig(root)
  assert.match(circular.error, /Circular project reference/)
  assert.deepEqual(circular.projects, [])

  outsideConfig = path.join(path.dirname(root), `${path.basename(root)}-outside.json`)
  fs.writeFileSync(outsideConfig, '{ "compilerOptions": { "strict": true } }')
  fs.writeFileSync(path.join(root, 'tsconfig.json'), JSON.stringify({
    extends: `../${path.basename(outsideConfig)}`
  }))
  const outside = readWorkspaceTypeScriptConfig(root)
  assert.match(outside.error, /outside the workspace/)
  assert.deepEqual(outside.compilerOptions, {})

  fs.writeFileSync(path.join(root, 'tsconfig.json'), JSON.stringify({
    references: [{ path: `../${path.basename(outsideConfig)}` }]
  }))
  const outsideReference = readWorkspaceTypeScriptConfig(root)
  assert.match(outsideReference.error, /outside the workspace/)

  fs.writeFileSync(path.join(root, 'tsconfig.json'), '{ "compilerOptions": { "paths": [] } }')
  const invalid = readWorkspaceTypeScriptConfig(root)
  assert.match(invalid.error, /compilerOptions\.paths must be a JSON object/)
  assert.deepEqual(invalid.paths, {})

  fs.writeFileSync(path.join(root, 'tsconfig.json'), '{ "compilerOptions": {} /* unfinished')
  const malformed = readWorkspaceTypeScriptConfig(root)
  assert.match(malformed.error, /unterminated block comment/)
  console.log('  ✓ tsconfig JSONC options, safe extends, path aliases and error reporting')
} finally {
  fs.rmSync(root, { recursive: true, force: true })
  if (outsideConfig) fs.rmSync(outsideConfig, { force: true })
}

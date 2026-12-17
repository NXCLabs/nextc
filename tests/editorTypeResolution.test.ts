import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import * as ts from 'typescript'
import { getWorkspaceEditorFiles } from '../src/main/project/editorFiles'

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nextc-editor-types-'))
const rootPackageJsonPath = path.join(root, 'package.json')
const packageJsonPath = path.join(root, 'node_modules', 'typed-package', 'package.json')
const declarationPath = path.join(root, 'node_modules', 'typed-package', 'types', 'index.d.ts')
const modernPackageJsonPath = path.join(root, 'node_modules', 'modern-package', 'package.json')
const modernDeclarationPath = path.join(root, 'node_modules', 'modern-package', 'types', 'index.d.ts')
const tsPath = path.join(root, 'src', 'app.ts')
const internalPath = path.join(root, 'src', 'internal.ts')
const jsPath = path.join(root, 'src', 'app.js')

const tsSource = [
  "import { makeSample } from 'typed-package'",
  "import { makeModern } from 'modern-package'",
  "import { internalValue } from '#internal'",
  'const sample = makeSample()',
  'sample.value.toUpperCase()',
  'sample.notInPackage()',
  'const modern = makeModern()',
  'modern.modernValue.toFixed()',
  'internalValue.toFixed()'
].join('\n')
const jsSource = tsSource
const declarationText = [
  'export interface Sample { value: string }',
  'export declare function makeSample(): Sample'
].join('\n')
const modernDeclarationText = [
  'export interface ModernSample { modernValue: number }',
  'export declare function makeModern(): ModernSample'
].join('\n')

function normalized(filePath: string): string {
  const resolved = path.resolve(filePath)
  return ts.sys.useCaseSensitiveFileNames ? resolved : resolved.toLowerCase()
}

try {
  fs.mkdirSync(path.dirname(declarationPath), { recursive: true })
  fs.mkdirSync(path.dirname(modernDeclarationPath), { recursive: true })
  fs.mkdirSync(path.dirname(tsPath), { recursive: true })
  fs.writeFileSync(rootPackageJsonPath, JSON.stringify({
    type: 'module',
    imports: { '#internal': './src/internal.js' }
  }))
  fs.writeFileSync(packageJsonPath, JSON.stringify({
    name: 'typed-package',
    types: 'types/index.d.ts'
  }))
  fs.writeFileSync(declarationPath, declarationText)
  fs.writeFileSync(modernPackageJsonPath, JSON.stringify({
    name: 'modern-package',
    exports: {
      '.': {
        types: './types/index.d.ts',
        import: './index.js',
        default: './index.js'
      }
    }
  }))
  fs.writeFileSync(modernDeclarationPath, modernDeclarationText)
  fs.writeFileSync(tsPath, tsSource)
  fs.writeFileSync(internalPath, 'export const internalValue = 42')
  fs.writeFileSync(jsPath, jsSource)

  const indexed = getWorkspaceEditorFiles(root)
  const virtualFiles = new Map<string, string>()
  for (const file of [...indexed.files, ...indexed.declarations, ...indexed.packageJsons]) {
    virtualFiles.set(normalized(path.join(root, file.path)), file.text)
  }
  assert.equal(virtualFiles.has(normalized(declarationPath)), true)
  assert.equal(virtualFiles.has(normalized(packageJsonPath)), true)
  assert.equal(virtualFiles.has(normalized(modernDeclarationPath)), true)
  assert.equal(virtualFiles.has(normalized(modernPackageJsonPath)), true)

  fs.rmSync(rootPackageJsonPath)
  fs.rmSync(packageJsonPath)
  fs.rmSync(declarationPath)
  fs.rmSync(modernPackageJsonPath)
  fs.rmSync(modernDeclarationPath)
  fs.rmSync(tsPath)
  fs.rmSync(internalPath)
  fs.rmSync(jsPath)

  const fileExists = (fileName: string) =>
    virtualFiles.has(normalized(fileName)) || ts.sys.fileExists(fileName)
  const readFile = (fileName: string) =>
    virtualFiles.get(normalized(fileName)) ?? ts.sys.readFile(fileName)
  const resolutionHost: ts.ModuleResolutionHost = {
    fileExists,
    readFile,
    directoryExists: ts.sys.directoryExists,
    getDirectories: ts.sys.getDirectories,
    realpath: ts.sys.realpath
  }
  for (const moduleResolution of [ts.ModuleResolutionKind.NodeNext, ts.ModuleResolutionKind.Bundler]) {
    const compilerOptions: ts.CompilerOptions = {
      allowJs: true,
      checkJs: true,
      module: moduleResolution === ts.ModuleResolutionKind.NodeNext
        ? ts.ModuleKind.NodeNext
        : ts.ModuleKind.ESNext,
      moduleResolution,
      noEmit: true,
      skipLibCheck: true,
      strict: true,
      target: ts.ScriptTarget.ESNext
    }
    const host: ts.LanguageServiceHost = {
      getCompilationSettings: () => compilerOptions,
      getCurrentDirectory: () => root,
      getDefaultLibFileName: ts.getDefaultLibFilePath,
      getScriptFileNames: () => [...virtualFiles.keys()],
      getScriptSnapshot: fileName => {
        const text = readFile(fileName)
        return text === undefined ? undefined : ts.ScriptSnapshot.fromString(text)
      },
      getScriptVersion: () => '1',
      fileExists,
      readFile,
      directoryExists: ts.sys.directoryExists,
      getDirectories: ts.sys.getDirectories,
      readDirectory: ts.sys.readDirectory,
      resolveModuleNames: (moduleNames, containingFile) =>
        moduleNames.map(moduleName =>
          ts.resolveModuleName(moduleName, containingFile, compilerOptions, resolutionHost).resolvedModule
        )
    }
    const service = ts.createLanguageService(host)

    for (const [filePath, source] of [[tsPath, tsSource], [jsPath, jsSource]] as const) {
      const diagnostics = service.getSemanticDiagnostics(filePath)
      assert.equal(diagnostics.some(diagnostic => diagnostic.code === 2307), false)
      assert.equal(diagnostics.some(diagnostic => diagnostic.code === 2339), true)

      const completionPosition = source.indexOf('sample.value') + 'sample.'.length
      const completions = service.getCompletionsAtPosition(filePath, completionPosition, {})
      assert.equal(completions?.entries.some(entry => entry.name === 'value'), true)

      const modernCompletionPosition = source.indexOf('modern.modernValue') + 'modern.'.length
      const modernCompletions = service.getCompletionsAtPosition(filePath, modernCompletionPosition, {})
      assert.equal(modernCompletions?.entries.some(entry => entry.name === 'modernValue'), true)

      const definitionPosition = source.indexOf('value.toUpperCase') + 1
      const definitions = service.getDefinitionAtPosition(filePath, definitionPosition)
      assert.equal(definitions?.some(definition =>
        normalized(definition.fileName) === normalized(declarationPath)
      ), true)

      const modernDefinitionPosition = source.indexOf('modernValue.toFixed') + 1
      const modernDefinitions = service.getDefinitionAtPosition(filePath, modernDefinitionPosition)
      assert.equal(modernDefinitions?.some(definition =>
        normalized(definition.fileName) === normalized(modernDeclarationPath)
      ), true)

      const internalDefinitionPosition = source.indexOf('internalValue.toFixed') + 1
      const internalDefinitions = service.getDefinitionAtPosition(filePath, internalDefinitionPosition)
      assert.equal(internalDefinitions?.some(definition =>
        normalized(definition.fileName) === normalized(internalPath)
      ), true)
    }

    service.dispose()
  }

  console.log('  ✓ indexed package declarations and exports resolve for TS/JS under NodeNext and Bundler')
} finally {
  fs.rmSync(root, { recursive: true, force: true })
}

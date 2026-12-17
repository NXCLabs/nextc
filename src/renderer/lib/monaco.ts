import { loader } from '@monaco-editor/react'
import * as monaco from 'monaco-editor'
import { typescript as monacoTypescript } from 'monaco-editor'
import EditorWorker from 'monaco-editor/editor/editor.worker.js?worker'
import JsonWorker from 'monaco-editor/language/json/json.worker.js?worker'
import CssWorker from 'monaco-editor/language/css/css.worker.js?worker'
import HtmlWorker from 'monaco-editor/language/html/html.worker.js?worker'
import TypeScriptWorker from 'monaco-editor/language/typescript/ts.worker.js?worker'
import type { WorkspaceTypeScriptConfig } from '@shared/types'

window.MonacoEnvironment = {
  getWorker(_workerId, label) {
    if (label === 'json') return new JsonWorker()
    if (label === 'css' || label === 'scss' || label === 'less') return new CssWorker()
    if (label === 'html' || label === 'handlebars' || label === 'razor') return new HtmlWorker()
    if (label === 'typescript' || label === 'javascript') return new TypeScriptWorker()
    return new EditorWorker()
  }
}

loader.config({ monaco })

const DARK_THEMES = new Set(['ember', 'graphite', 'obsidian'])

function colorHex(value: string, fallback: string): string {
  const hex = value.trim().match(/^#([0-9a-f]{6})$/i)
  if (hex) return `#${hex[1]}`

  const rgb = value.match(/rgba?\(\s*(\d+)[,\s]+(\d+)[,\s]+(\d+)/i)
  if (!rgb) return fallback
  return `#${rgb.slice(1, 4)
    .map(channel => Math.max(0, Math.min(255, Number(channel))).toString(16).padStart(2, '0'))
    .join('')}`
}

export function monacoThemeName(themeId: string | undefined): string {
  return `nextc-${themeId || 'forest'}`
}

export function configureMonacoTheme(themeId: string | undefined): string {
  const id = themeId || 'forest'
  const rootStyle = getComputedStyle(document.documentElement)
  const color = (name: string, fallback: string) =>
    colorHex(rootStyle.getPropertyValue(name), fallback)
  const background = color('--main', '#f8f9f5')
  const panel = color('--panel', background)
  const raised = color('--raised', background)
  const border = color('--border', '#d5dfd1')
  const borderStrong = color('--border-strong', border)
  const foreground = color('--text', '#263b2c')
  const muted = color('--muted', '#718071')
  const dim = color('--dim', muted)
  const accent = color('--accent', '#668568')
  const base = DARK_THEMES.has(id) ? 'vs-dark' : 'vs'
  const themeName = monacoThemeName(id)

  monaco.editor.defineTheme(themeName, {
    base,
    inherit: true,
    rules: [],
    colors: {
      'editor.background': background,
      'editor.foreground': foreground,
      'editorLineNumber.foreground': dim,
      'editorLineNumber.activeForeground': accent,
      'editorCursor.foreground': accent,
      'editor.selectionBackground': `${accent}45`,
      'editor.inactiveSelectionBackground': `${accent}28`,
      'editor.lineHighlightBackground': `${raised}80`,
      'editorIndentGuide.background1': border,
      'editorIndentGuide.activeBackground1': borderStrong,
      'editorBracketMatch.background': `${accent}30`,
      'editorBracketMatch.border': accent,
      'editorGutter.background': background,
      'editorWidget.background': panel,
      'editorWidget.border': border,
      'editorSuggestWidget.background': panel,
      'editorSuggestWidget.border': border,
      'editorSuggestWidget.foreground': foreground,
      'editorSuggestWidget.selectedBackground': raised,
      'input.background': raised,
      'input.foreground': foreground,
      'input.border': borderStrong,
      'scrollbarSlider.background': `${muted}45`,
      'scrollbarSlider.hoverBackground': `${muted}70`,
      'scrollbarSlider.activeBackground': `${accent}80`
    }
  })

  return themeName
}

const compilerOptions = {
  allowJs: true,
  allowNonTsExtensions: true,
  esModuleInterop: true,
  jsx: monacoTypescript.JsxEmit.ReactJSX,
  module: monacoTypescript.ModuleKind.ESNext,
  moduleResolution: monacoTypescript.ModuleResolutionKind.NodeJs,
  noEmit: true,
  resolveJsonModule: true,
  skipLibCheck: true,
  target: monacoTypescript.ScriptTarget.ESNext
}
type MonacoCompilerOptions = Parameters<typeof monacoTypescript.typescriptDefaults.setCompilerOptions>[0]
type ScriptTargetValue = (typeof monacoTypescript.ScriptTarget)[keyof typeof monacoTypescript.ScriptTarget]
type ModuleKindValue = (typeof monacoTypescript.ModuleKind)[keyof typeof monacoTypescript.ModuleKind]
type JsxEmitValue = (typeof monacoTypescript.JsxEmit)[keyof typeof monacoTypescript.JsxEmit]
type CompilerModuleKind = NonNullable<MonacoCompilerOptions['module']>
type CompilerModuleResolution = NonNullable<MonacoCompilerOptions['moduleResolution']>

const SCRIPT_TARGETS: Record<string, ScriptTargetValue> = {
  es3: monacoTypescript.ScriptTarget.ES3,
  es5: monacoTypescript.ScriptTarget.ES5,
  es6: monacoTypescript.ScriptTarget.ES2015,
  es2015: monacoTypescript.ScriptTarget.ES2015,
  es2016: monacoTypescript.ScriptTarget.ES2016,
  es2017: monacoTypescript.ScriptTarget.ES2017,
  es2018: monacoTypescript.ScriptTarget.ES2018,
  es2019: monacoTypescript.ScriptTarget.ES2019,
  es2020: monacoTypescript.ScriptTarget.ES2020,
  es2021: monacoTypescript.ScriptTarget.ESNext,
  es2022: monacoTypescript.ScriptTarget.ESNext,
  es2023: monacoTypescript.ScriptTarget.ESNext,
  esnext: monacoTypescript.ScriptTarget.ESNext,
  latest: monacoTypescript.ScriptTarget.Latest
}
const MODULES: Record<string, ModuleKindValue> = {
  commonjs: monacoTypescript.ModuleKind.CommonJS,
  amd: monacoTypescript.ModuleKind.AMD,
  umd: monacoTypescript.ModuleKind.UMD,
  system: monacoTypescript.ModuleKind.System,
  es6: monacoTypescript.ModuleKind.ES2015,
  es2015: monacoTypescript.ModuleKind.ES2015,
  esnext: monacoTypescript.ModuleKind.ESNext
}
// Monaco 0.58's public enums omit values supported by its bundled TypeScript worker.
const MODERN_MODULES: Record<string, CompilerModuleKind> = {
  es2020: 6 as CompilerModuleKind,
  es2022: 7 as CompilerModuleKind,
  node16: 100 as CompilerModuleKind,
  node18: 101 as CompilerModuleKind,
  node20: 102 as CompilerModuleKind,
  nodenext: 199 as CompilerModuleKind,
  preserve: 200 as CompilerModuleKind
}
const MODULE_RESOLUTIONS: Record<string, CompilerModuleResolution> = {
  node: monacoTypescript.ModuleResolutionKind.NodeJs,
  node10: monacoTypescript.ModuleResolutionKind.NodeJs,
  node16: 3 as CompilerModuleResolution,
  nodenext: 99 as CompilerModuleResolution,
  bundler: 100 as CompilerModuleResolution,
  classic: monacoTypescript.ModuleResolutionKind.Classic
}
const JSX_MODES: Record<string, JsxEmitValue> = {
  none: monacoTypescript.JsxEmit.None,
  preserve: monacoTypescript.JsxEmit.Preserve,
  react: monacoTypescript.JsxEmit.React,
  reactnative: monacoTypescript.JsxEmit.ReactNative,
  reactjsx: monacoTypescript.JsxEmit.ReactJSX,
  reactjsxdev: monacoTypescript.JsxEmit.ReactJSXDev
}

const optionValue = <T extends number>(value: unknown, options: Record<string, T>) =>
  typeof value === 'string'
    ? options[value.toLowerCase().replace(/[-_ ]/g, '')]
    : undefined

function workspaceBaseUrl(workspaceId: string, baseUrl: string): string {
  const segments = baseUrl
    .replace(/\\/g, '/')
    .split('/')
    .filter(segment => segment && segment !== '.')
    .map(encodeURIComponent)
  const root = `file:///nextc/${encodeURIComponent(workspaceId)}/`
  return segments.length ? root + segments.join('/') : root
}

export function configureWorkspaceTypeScriptOptions(
  workspaceId: string,
  config: WorkspaceTypeScriptConfig,
  activeFilePath = ''
) {
  const project = config.projects
    .filter(candidate =>
      candidate.directory === ''
      || activeFilePath === candidate.directory
      || activeFilePath.startsWith(`${candidate.directory}/`)
    )
    .sort((a, b) => b.directory.length - a.directory.length)[0]
  const activeConfig = project ? { ...config, ...project } : config
  const options: MonacoCompilerOptions = { ...compilerOptions }
  if (!activeConfig.error) {
    const source = activeConfig.compilerOptions
    const target = optionValue(source.target, SCRIPT_TARGETS)
    const moduleName = typeof source.module === 'string'
      ? source.module.toLowerCase().replace(/[-_ ]/g, '')
      : ''
    const module = MODERN_MODULES[moduleName]
      ?? optionValue(source.module, MODULES)
    const jsx = optionValue(source.jsx, JSX_MODES)
    if (target !== undefined) options.target = target
    if (module !== undefined) options.module = module
    if (jsx !== undefined) options.jsx = jsx
    const moduleResolution = typeof source.moduleResolution === 'string'
      ? MODULE_RESOLUTIONS[source.moduleResolution.toLowerCase().replace(/[-_ ]/g, '')]
      : undefined
    const inferredModuleResolution =
      moduleName === 'nodenext'
        ? MODULE_RESOLUTIONS.nodenext
        : moduleName === 'node16' || moduleName === 'node18' || moduleName === 'node20'
          ? MODULE_RESOLUTIONS.node16
          : moduleName === 'preserve'
            ? MODULE_RESOLUTIONS.bundler
            : undefined
    if (moduleResolution !== undefined) options.moduleResolution = moduleResolution
    else if (inferredModuleResolution !== undefined) {
      options.moduleResolution = inferredModuleResolution
    }

    for (const key of [
      'allowJs',
      'checkJs',
      'strict',
      'strictNullChecks',
      'noImplicitAny',
      'noImplicitReturns',
      'noImplicitThis',
      'noUnusedLocals',
      'noUnusedParameters',
      'skipLibCheck',
      'resolveJsonModule',
      'esModuleInterop',
      'allowSyntheticDefaultImports',
      'forceConsistentCasingInFileNames',
      'experimentalDecorators',
      'useDefineForClassFields',
      'allowImportingTsExtensions',
      'allowArbitraryExtensions',
      'resolvePackageJsonExports',
      'resolvePackageJsonImports',
      'verbatimModuleSyntax',
      'preserveSymlinks'
    ] as const) {
      const value = source[key]
      if (typeof value === 'boolean') options[key] = value
    }

    if (Array.isArray(source.lib) && source.lib.every(lib => typeof lib === 'string')) {
      options.lib = source.lib
    }
    if (Array.isArray(source.types) && source.types.every(type => typeof type === 'string')) {
      options.types = source.types
    }
    if (
      Array.isArray(source.customConditions)
      && source.customConditions.every(condition => typeof condition === 'string')
    ) {
      options.customConditions = source.customConditions
    }
    if (Array.isArray(source.typeRoots) && source.typeRoots.every(root => typeof root === 'string')) {
      options.typeRoots = source.typeRoots.map(root => workspaceBaseUrl(workspaceId, root))
    }
    if (Array.isArray(source.rootDirs) && source.rootDirs.every(root => typeof root === 'string')) {
      options.rootDirs = source.rootDirs.map(root => workspaceBaseUrl(workspaceId, root))
    }
    if (Object.keys(activeConfig.paths).length > 0) {
      if (activeConfig.baseUrl) options.baseUrl = workspaceBaseUrl(workspaceId, activeConfig.baseUrl)
      else options.pathsBasePath = workspaceBaseUrl(workspaceId, activeConfig.pathsBaseUrl)
      options.paths = activeConfig.paths
    } else if (activeConfig.baseUrl) {
      options.baseUrl = workspaceBaseUrl(workspaceId, activeConfig.baseUrl)
    }
  }

  monacoTypescript.typescriptDefaults.setCompilerOptions(options)
  monacoTypescript.javascriptDefaults.setCompilerOptions({
    ...options,
    checkJs: options.checkJs ?? false
  })
}

const diagnosticsOptions = {
  noSemanticValidation: false,
  noSyntaxValidation: false,
  noSuggestionDiagnostics: false,
  onlyVisible: false
}

monacoTypescript.typescriptDefaults.setCompilerOptions(compilerOptions)
monacoTypescript.typescriptDefaults.setDiagnosticsOptions(diagnosticsOptions)
monacoTypescript.javascriptDefaults.setCompilerOptions({
  ...compilerOptions,
  checkJs: false
})
monacoTypescript.javascriptDefaults.setDiagnosticsOptions(diagnosticsOptions)
monacoTypescript.typescriptDefaults.setEagerModelSync(true)
monacoTypescript.javascriptDefaults.setEagerModelSync(true)

export { monaco }

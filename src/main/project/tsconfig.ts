import fs from 'node:fs'
import path from 'node:path'
import type { WorkspaceTypeScriptConfig } from '../../shared/types'
import { resolveInWorkspace, toRel } from '../security/guard'

const CONFIG_FILES = ['tsconfig.json', 'jsconfig.json', 'tsconfig.app.json']
const MAX_CONFIG_DEPTH = 8
const MAX_CONFIG_FILES = 16
const MAX_PROJECT_REFERENCES = 15

function stripJsonComments(source: string): string {
  let output = ''
  let inString = false
  let escaped = false

  for (let i = 0; i < source.length; i++) {
    const current = source[i]
    const next = source[i + 1]

    if (inString) {
      output += current
      if (escaped) escaped = false
      else if (current === '\\') escaped = true
      else if (current === '"') inString = false
      continue
    }

    if (current === '"') {
      inString = true
      output += current
      continue
    }
    if (current === '/' && next === '/') {
      while (i + 1 < source.length && source[i + 1] !== '\n' && source[i + 1] !== '\r') i++
      continue
    }
    if (current === '/' && next === '*') {
      i += 2
      while (i < source.length && !(source[i] === '*' && source[i + 1] === '/')) {
        if (source[i] === '\n' || source[i] === '\r') output += source[i]
        i++
      }
      if (i >= source.length) throw new Error('unterminated block comment')
      i++
      continue
    }
    if (current === ',') {
      let nextValue = i + 1
      while (/\s/.test(source[nextValue] || '')) nextValue++
      if (source[nextValue] === '}' || source[nextValue] === ']') continue
    }

    output += current
  }

  return output.replace(/^\uFEFF/, '')
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function emptyConfig(configFile: string | null, error = ''): WorkspaceTypeScriptConfig {
  return {
    configFile,
    baseUrl: '',
    pathsBaseUrl: '',
    paths: {},
    compilerOptions: {},
    projects: [],
    error
  }
}

interface ParsedConfig {
  compilerOptions: Record<string, unknown>
  baseUrl: string
  hasBaseUrl: boolean
  paths: Record<string, string[]>
  hasPaths: boolean
  pathsBaseUrl: string
  extends: string[]
  references: string[]
}

interface LoadedConfig extends Omit<ParsedConfig, 'extends' | 'references'> {}

function isWithinRoot(root: string, candidate: string): boolean {
  const relative = path.relative(root, candidate)
  return relative === '' || (!relative.startsWith('..') && !path.isAbsolute(relative))
}

function findConfigFile(root: string, candidate: string): string | null {
  const candidates = [candidate]
  if (!path.extname(candidate)) candidates.push(`${candidate}.json`)
  candidates.push(path.join(candidate, 'tsconfig.json'))

  for (const file of candidates) {
    if (!fs.existsSync(file)) continue
    const relative = toRel(root, path.resolve(file))
    const safePath = resolveInWorkspace(root, relative)
    if (fs.statSync(safePath).isFile()) return toRel(root, safePath)
  }
  return null
}

function resolveExtends(root: string, fromFile: string, specifier: string): string {
  const normalized = specifier.replace(/\\/g, '/')
  if (
    normalized.startsWith('./')
    || normalized.startsWith('../')
    || path.posix.isAbsolute(normalized)
    || /^[A-Za-z]:\//.test(normalized)
  ) {
    const fromDirectory = path.dirname(resolveInWorkspace(root, fromFile))
    const resolved = findConfigFile(root, path.resolve(fromDirectory, normalized))
    if (resolved) return resolved
    throw new Error(`Could not resolve extends "${specifier}" from ${fromFile}`)
  }

  const segments = normalized.split('/').filter(Boolean)
  const packageLength = normalized.startsWith('@') ? 2 : 1
  if (segments.length < packageLength || segments.includes('..')) {
    throw new Error(`Invalid package extends path "${specifier}"`)
  }

  const packageName = segments.slice(0, packageLength).join('/')
  const subpath = segments.slice(packageLength)
  let directory = path.dirname(resolveInWorkspace(root, fromFile))
  const rootPath = path.resolve(root)
  while (isWithinRoot(rootPath, directory)) {
    const candidate = path.join(
      directory,
      'node_modules',
      packageName,
      ...(subpath.length ? subpath : ['tsconfig.json'])
    )
    const resolved = findConfigFile(root, candidate)
    if (resolved) return resolved
    if (directory === rootPath) break
    directory = path.dirname(directory)
  }

  throw new Error(`Could not resolve package extends "${specifier}" inside the workspace`)
}

function readConfigFile(root: string, configFile: string): ParsedConfig {
  const abs = resolveInWorkspace(root, configFile)
  const text = fs.readFileSync(abs, 'utf8')
  if (Buffer.byteLength(text, 'utf8') > 100_000) {
    throw new Error(`${configFile} exceeds the 100 KB configuration limit`)
  }

  const parsed: unknown = JSON.parse(stripJsonComments(text))
  if (!isRecord(parsed)) throw new Error(`${configFile}: the top level must be a JSON object`)
  const rawCompilerOptions = parsed.compilerOptions
  if (rawCompilerOptions !== undefined && !isRecord(rawCompilerOptions)) {
    throw new Error(`${configFile}: compilerOptions must be a JSON object`)
  }

  const compilerOptions = { ...(rawCompilerOptions || {}) }
  const rawPaths = compilerOptions.paths
  if (rawPaths !== undefined && !isRecord(rawPaths)) {
    throw new Error(`${configFile}: compilerOptions.paths must be a JSON object`)
  }

  const paths: Record<string, string[]> = {}
  for (const [alias, targets] of Object.entries(rawPaths || {})) {
    if (!Array.isArray(targets) || !targets.every(target => typeof target === 'string')) {
      throw new Error(`${configFile}: compilerOptions.paths["${alias}"] must be an array of strings`)
    }
    paths[alias] = targets
  }

  const rawBaseUrl = compilerOptions.baseUrl
  if (rawBaseUrl !== undefined && typeof rawBaseUrl !== 'string') {
    throw new Error(`${configFile}: compilerOptions.baseUrl must be a string`)
  }
  const configDirectory = path.posix.dirname(configFile) === '.'
    ? ''
    : path.posix.dirname(configFile)
  let baseUrl = ''
  if (rawBaseUrl !== undefined) {
    baseUrl = path.posix.normalize(
      path.posix.join(configDirectory || '.', rawBaseUrl.replace(/\\/g, '/'))
    )
    if (
      path.posix.isAbsolute(baseUrl)
      || /^[A-Za-z]:\//.test(baseUrl)
      || baseUrl === '..'
      || baseUrl.startsWith('../')
    ) {
      throw new Error(`${configFile}: compilerOptions.baseUrl must resolve inside the workspace`)
    }
  }

  for (const key of ['types', 'typeRoots', 'rootDirs', 'customConditions'] as const) {
    const value = compilerOptions[key]
    if (value !== undefined && (!Array.isArray(value) || !value.every(item => typeof item === 'string'))) {
      throw new Error(`${configFile}: compilerOptions.${key} must be an array of strings`)
    }
  }
  for (const key of ['typeRoots', 'rootDirs'] as const) {
    const value = compilerOptions[key]
    if (!Array.isArray(value)) continue
    compilerOptions[key] = value.map(directory => {
      const normalized = path.posix.normalize(
        path.posix.join(configDirectory || '.', directory.replace(/\\/g, '/'))
      )
      if (
        path.posix.isAbsolute(normalized)
        || /^[A-Za-z]:\//.test(normalized)
        || normalized === '..'
        || normalized.startsWith('../')
      ) {
        throw new Error(`${configFile}: compilerOptions.${key} must resolve inside the workspace`)
      }
      return normalized
    })
  }

  const rawExtends = parsed.extends
  const extendsList = typeof rawExtends === 'string'
    ? [rawExtends]
    : Array.isArray(rawExtends) && rawExtends.every(item => typeof item === 'string')
      ? rawExtends
      : rawExtends === undefined
        ? []
        : null
  if (!extendsList) throw new Error(`${configFile}: extends must be a string or an array of strings`)

  const rawReferences = parsed.references
  if (rawReferences !== undefined && !Array.isArray(rawReferences)) {
    throw new Error(`${configFile}: references must be an array`)
  }
  const references = (rawReferences || []).map((reference, index) => {
    if (!isRecord(reference) || typeof reference.path !== 'string' || !reference.path.trim()) {
      throw new Error(`${configFile}: references[${index}].path must be a non-empty string`)
    }
    return reference.path
  })

  return {
    compilerOptions,
    baseUrl,
    hasBaseUrl: rawBaseUrl !== undefined,
    paths,
    hasPaths: rawPaths !== undefined,
    pathsBaseUrl: configDirectory,
    extends: extendsList,
    references
  }
}

function loadConfigChain(
  root: string,
  configFile: string,
  ancestors: Set<string>,
  context: { loaded: number },
  depth: number
): LoadedConfig {
  if (depth > MAX_CONFIG_DEPTH || ++context.loaded > MAX_CONFIG_FILES) {
    throw new Error('The tsconfig extends chain exceeds its safety limit')
  }
  if (ancestors.has(configFile)) throw new Error(`Circular tsconfig extends chain at ${configFile}`)

  const nextAncestors = new Set(ancestors)
  nextAncestors.add(configFile)
  const own = readConfigFile(root, configFile)
  const result: LoadedConfig = {
    compilerOptions: {},
    baseUrl: '',
    hasBaseUrl: false,
    paths: {},
    hasPaths: false,
    pathsBaseUrl: ''
  }

  for (const specifier of own.extends) {
    const parentFile = resolveExtends(root, configFile, specifier)
    const parent = loadConfigChain(root, parentFile, nextAncestors, context, depth + 1)
    Object.assign(result.compilerOptions, parent.compilerOptions)
    if (parent.hasBaseUrl) {
      result.baseUrl = parent.baseUrl
      result.hasBaseUrl = true
    }
    if (parent.hasPaths) {
      result.paths = parent.paths
      result.hasPaths = true
      result.pathsBaseUrl = parent.pathsBaseUrl
    }
  }

  Object.assign(result.compilerOptions, own.compilerOptions)
  if (own.hasBaseUrl) {
    result.baseUrl = own.baseUrl
    result.hasBaseUrl = true
  }
  if (own.hasPaths) {
    result.paths = own.paths
    result.hasPaths = true
    result.pathsBaseUrl = own.pathsBaseUrl
  }
  return result
}

function workspaceConfigProject(configFile: string, loaded: LoadedConfig) {
  const compilerOptions = { ...loaded.compilerOptions }
  if (loaded.hasBaseUrl) compilerOptions.baseUrl = loaded.baseUrl
  if (loaded.hasPaths) compilerOptions.paths = loaded.paths
  const directory = path.posix.dirname(configFile)
  return {
    configFile,
    directory: directory === '.' ? '' : directory,
    baseUrl: loaded.hasBaseUrl ? loaded.baseUrl : '',
    pathsBaseUrl: loaded.pathsBaseUrl,
    paths: loaded.hasPaths ? loaded.paths : {},
    compilerOptions
  }
}

function resolveReference(root: string, fromFile: string, specifier: string): string {
  const fromDirectory = path.dirname(resolveInWorkspace(root, fromFile))
  const candidate = path.resolve(fromDirectory, specifier.replace(/\\/g, '/'))
  const configFile = findConfigFile(root, candidate)
  if (!configFile) {
    throw new Error(`Could not resolve project reference "${specifier}" from ${fromFile}`)
  }
  return configFile
}

function loadReferencedProjects(
  root: string,
  rootConfigFile: string,
  rootProject: ReturnType<typeof workspaceConfigProject>,
  context: { loaded: number }
): ReturnType<typeof workspaceConfigProject>[] {
  const projectFiles = [rootConfigFile]
  const projects = new Map([[rootConfigFile, rootProject]])
  const loadedConfigs = new Set([rootConfigFile])
  const ancestors = new Set<string>()

  function visit(configFile: string, depth: number) {
    if (depth > MAX_CONFIG_DEPTH) {
      throw new Error('The project reference chain exceeds its depth limit')
    }
    if (ancestors.has(configFile)) {
      throw new Error(`Circular project reference at ${configFile}`)
    }

    ancestors.add(configFile)
    const config = readConfigFile(root, configFile)
    for (const specifier of config.references) {
      const referencedFile = resolveReference(root, configFile, specifier)
      if (ancestors.has(referencedFile)) {
        throw new Error(`Circular project reference at ${referencedFile}`)
      }
      if (loadedConfigs.has(referencedFile)) continue
      if (projectFiles.length >= MAX_PROJECT_REFERENCES + 1) {
        throw new Error('The project reference graph exceeds its 16-project limit')
      }

      const loaded = loadConfigChain(root, referencedFile, new Set(), context, depth + 1)
      projectFiles.push(referencedFile)
      loadedConfigs.add(referencedFile)
      projects.set(referencedFile, workspaceConfigProject(referencedFile, loaded))
      visit(referencedFile, depth + 1)
    }
    ancestors.delete(configFile)
  }

  visit(rootConfigFile, 1)
  return projectFiles.map(configFile => projects.get(configFile)!)
}

export function readWorkspaceTypeScriptConfig(root: string): WorkspaceTypeScriptConfig {
  const configFile = CONFIG_FILES.find(file => fs.existsSync(path.join(root, file)))
  if (!configFile) return emptyConfig(null)

  try {
    const context = { loaded: 0 }
    const loaded = loadConfigChain(root, configFile, new Set(), context, 1)
    const project = workspaceConfigProject(configFile, loaded)
    const projects = loadReferencedProjects(root, configFile, project, context)
    return {
      configFile,
      baseUrl: project.baseUrl,
      pathsBaseUrl: project.pathsBaseUrl,
      paths: project.paths,
      compilerOptions: project.compilerOptions,
      projects,
      error: ''
    }
  } catch (error) {
    return emptyConfig(
      configFile,
      `Could not load ${configFile}: ${error instanceof Error ? error.message : String(error)}`
    )
  }
}

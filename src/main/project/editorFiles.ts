import fs from 'node:fs'
import path from 'node:path'
import { GuardError, protectionOf, resolveInWorkspace } from '../security/guard'
import { redact } from '../security/redact'
import { isBinaryBuffer, walkFiles } from './files'

const SOURCE_EXTENSIONS = new Set(['.ts', '.tsx', '.mts', '.cts', '.js', '.jsx', '.mjs', '.cjs'])
const DECLARATION_EXTENSIONS = new Set(['.d.ts', '.d.mts', '.d.cts'])
const MAX_WALKED_FILES = 20_000
const MAX_SOURCE_FILES = 500
const MAX_SOURCE_FILE_BYTES = 600_000
const MAX_TOTAL_SOURCE_BYTES = 8_000_000
const MAX_WALKED_DEPENDENCY_ENTRIES = 20_000
const MAX_DEPENDENCY_DECLARATIONS = 400
const MAX_DEPENDENCY_FILE_BYTES = 600_000
const MAX_TOTAL_DEPENDENCY_BYTES = 4_000_000
const MAX_DEPENDENCY_DEPTH = 64
const MAX_PACKAGE_MANIFEST_BYTES = 100_000
const MAX_TOTAL_PACKAGE_MANIFEST_BYTES = 1_000_000
const MAX_PACKAGE_MANIFESTS = 100

export interface WorkspaceEditorFile {
  path: string
  text: string
}

function packageRootOfDeclaration(filePath: string): string | null {
  const segments = filePath.split('/')
  const nodeModulesIndex = segments.lastIndexOf('node_modules')
  if (nodeModulesIndex < 0) return null

  let packageEnd = nodeModulesIndex + 1
  if (segments[packageEnd]?.startsWith('@')) packageEnd++
  packageEnd++
  return packageEnd < segments.length ? segments.slice(0, packageEnd).join('/') : null
}

function getPackageJsons(
  root: string,
  workspacePaths: string[],
  declarations: WorkspaceEditorFile[],
  secretKeys: string[]
) {
  const paths = new Set(workspacePaths.filter(filePath =>
    path.posix.basename(filePath) === 'package.json'
  ))
  for (const declaration of declarations) {
    const packageRoot = packageRootOfDeclaration(declaration.path)
    if (packageRoot) paths.add(`${packageRoot}/package.json`)
  }

  const packageJsons: WorkspaceEditorFile[] = []
  let totalBytes = 0
  let limited = false
  for (const rel of [...paths].sort((a, b) => {
    const aDependency = a.startsWith('node_modules/') ? 1 : 0
    const bDependency = b.startsWith('node_modules/') ? 1 : 0
    return aDependency - bDependency || a.localeCompare(b)
  })) {
    if (protectionOf(rel) !== null) continue
    if (packageJsons.length >= MAX_PACKAGE_MANIFESTS) {
      limited = true
      break
    }

    let absolute: string
    try {
      absolute = resolveInWorkspace(root, rel)
    } catch (error) {
      if (error instanceof GuardError) {
        limited = true
        continue
      }
      throw error
    }
    if (!fs.existsSync(absolute)) continue

    const stats = fs.statSync(absolute)
    if (
      !stats.isFile()
      || stats.size > MAX_PACKAGE_MANIFEST_BYTES
      || totalBytes + stats.size > MAX_TOTAL_PACKAGE_MANIFEST_BYTES
    ) {
      limited = true
      continue
    }

    const buffer = fs.readFileSync(absolute)
    totalBytes += buffer.length
    if (isBinaryBuffer(buffer)) {
      limited = true
      continue
    }

    const text = redact(buffer.toString('utf8'), secretKeys)
    const textSize = Buffer.byteLength(text, 'utf8')
    if (totalBytes - buffer.length + textSize > MAX_TOTAL_PACKAGE_MANIFEST_BYTES) {
      limited = true
      continue
    }
    packageJsons.push({ path: rel, text })
    totalBytes = totalBytes - buffer.length + textSize
  }

  return { packageJsons, limited }
}

function getWorkspaceTypeDeclarations(root: string, secretKeys: string[]) {
  const nodeModules = path.join(root, 'node_modules')
  if (!fs.existsSync(nodeModules)) {
    return { declarations: [] as WorkspaceEditorFile[], limited: false }
  }

  const declarations: WorkspaceEditorFile[] = []
  const pending: { rel: string; ancestors: Set<string> }[] = [
    { rel: 'node_modules', ancestors: new Set() }
  ]
  let walkedEntries = 0
  let readBytes = 0
  let textBytes = 0
  let limited = false
  let stopped = false

  while (pending.length && !stopped) {
    const current = pending.pop()!
    let directory: string
    try {
      directory = resolveInWorkspace(root, current.rel)
    } catch (error) {
      if (error instanceof GuardError) {
        limited = true
        continue
      }
      throw error
    }

    const realDirectory = fs.realpathSync(directory)
    if (current.ancestors.has(realDirectory)) {
      limited = true
      continue
    }
    if (current.rel.split('/').length > MAX_DEPENDENCY_DEPTH) {
      limited = true
      continue
    }

    const ancestors = new Set(current.ancestors)
    ancestors.add(realDirectory)
    const entries = fs.readdirSync(directory, { withFileTypes: true })
      .sort((a, b) => b.name.localeCompare(a.name))

    for (const entry of entries) {
      if (walkedEntries >= MAX_WALKED_DEPENDENCY_ENTRIES) {
        limited = true
        stopped = true
        break
      }
      walkedEntries++

      const rel = `${current.rel}/${entry.name}`
      if (protectionOf(rel) !== null) continue
      if (current.rel === 'node_modules' && entry.name === '.pnpm') continue

      let absolute = path.join(directory, entry.name)
      let isDirectory = entry.isDirectory()
      let isFile = entry.isFile()
      if (entry.isSymbolicLink()) {
        try {
          absolute = resolveInWorkspace(root, rel)
        } catch (error) {
          if (error instanceof GuardError) {
            limited = true
            continue
          }
          throw error
        }

        let target: fs.Stats
        try {
          target = fs.statSync(absolute)
        } catch (error) {
          if (error instanceof Error && 'code' in error && error.code === 'ENOENT') {
            limited = true
            continue
          }
          throw error
        }
        isDirectory = target.isDirectory()
        isFile = target.isFile()
      }

      if (isDirectory) {
        pending.push({ rel, ancestors })
        continue
      }
      if (!isFile || ![...DECLARATION_EXTENSIONS].some(extension => rel.toLowerCase().endsWith(extension))) {
        continue
      }
      if (declarations.length >= MAX_DEPENDENCY_DECLARATIONS) {
        limited = true
        stopped = true
        break
      }

      const stats = fs.statSync(absolute)
      if (stats.size > MAX_DEPENDENCY_FILE_BYTES || readBytes + stats.size > MAX_TOTAL_DEPENDENCY_BYTES) {
        limited = true
        continue
      }

      const buffer = fs.readFileSync(absolute)
      readBytes += buffer.length
      if (isBinaryBuffer(buffer)) continue

      const text = redact(buffer.toString('utf8'), secretKeys)
      const size = Buffer.byteLength(text, 'utf8')
      if (textBytes + size > MAX_TOTAL_DEPENDENCY_BYTES) {
        limited = true
        continue
      }

      declarations.push({ path: rel, text })
      textBytes += size
    }
  }

  return { declarations, limited }
}

export function getWorkspaceEditorFiles(root: string, secretKeys: string[] = []) {
  const paths = walkFiles(root, { limit: MAX_WALKED_FILES })
  const files: WorkspaceEditorFile[] = []
  let totalBytes = 0
  let limited = paths.length === MAX_WALKED_FILES

  for (const rel of paths) {
    if (!SOURCE_EXTENSIONS.has(path.posix.extname(rel).toLowerCase())) continue
    if (protectionOf(rel) !== null) continue
    if (files.length >= MAX_SOURCE_FILES) {
      limited = true
      break
    }

    const abs = resolveInWorkspace(root, rel)
    const stats = fs.statSync(abs)
    if (!stats.isFile()) continue
    if (stats.size > MAX_SOURCE_FILE_BYTES) {
      limited = true
      continue
    }
    if (totalBytes + stats.size > MAX_TOTAL_SOURCE_BYTES) {
      limited = true
      break
    }

    const buffer = fs.readFileSync(abs)
    if (isBinaryBuffer(buffer)) continue

    const text = redact(buffer.toString('utf8'), secretKeys)
    const textBytes = Buffer.byteLength(text, 'utf8')
    if (totalBytes + textBytes > MAX_TOTAL_SOURCE_BYTES) {
      limited = true
      break
    }

    files.push({ path: rel, text })
    totalBytes += textBytes
  }

  const dependencyTypes = getWorkspaceTypeDeclarations(root, secretKeys)
  const packageMetadata = getPackageJsons(
    root,
    paths,
    dependencyTypes.declarations,
    secretKeys
  )
  return {
    files,
    limited,
    declarations: dependencyTypes.declarations,
    packageJsons: packageMetadata.packageJsons,
    declarationsLimited: dependencyTypes.limited || packageMetadata.limited
  }
}

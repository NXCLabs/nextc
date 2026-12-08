import hljs from 'highlight.js/lib/core'
import javascript from 'highlight.js/lib/languages/javascript'
import typescript from 'highlight.js/lib/languages/typescript'
import json from 'highlight.js/lib/languages/json'
import css from 'highlight.js/lib/languages/css'
import xml from 'highlight.js/lib/languages/xml'
import python from 'highlight.js/lib/languages/python'
import bash from 'highlight.js/lib/languages/bash'
import markdown from 'highlight.js/lib/languages/markdown'
import yaml from 'highlight.js/lib/languages/yaml'
import rust from 'highlight.js/lib/languages/rust'
import go from 'highlight.js/lib/languages/go'
import java from 'highlight.js/lib/languages/java'
import c from 'highlight.js/lib/languages/c'
import cpp from 'highlight.js/lib/languages/cpp'
import csharp from 'highlight.js/lib/languages/csharp'
import sql from 'highlight.js/lib/languages/sql'
import diff from 'highlight.js/lib/languages/diff'
import powershell from 'highlight.js/lib/languages/powershell'
import ini from 'highlight.js/lib/languages/ini'
import dockerfile from 'highlight.js/lib/languages/dockerfile'
import php from 'highlight.js/lib/languages/php'
import ruby from 'highlight.js/lib/languages/ruby'
import kotlin from 'highlight.js/lib/languages/kotlin'
import swift from 'highlight.js/lib/languages/swift'

const L: Record<string, any> = { javascript, typescript, json, css, xml, python, bash, markdown, yaml, rust, go, java, c, cpp, csharp, sql, diff, powershell, ini, dockerfile, php, ruby, kotlin, swift }
for (const [k, v] of Object.entries(L)) hljs.registerLanguage(k, v)
const ALIAS: Record<string, string> = { js: 'javascript', jsx: 'javascript', mjs: 'javascript', cjs: 'javascript', ts: 'typescript', tsx: 'typescript', mts: 'typescript', cts: 'typescript', html: 'xml', vue: 'xml', svelte: 'xml', htm: 'xml', svg: 'xml', py: 'python', sh: 'bash', zsh: 'bash', shell: 'bash', md: 'markdown', yml: 'yaml', rs: 'rust', cs: 'csharp', 'c++': 'cpp', h: 'c', hpp: 'cpp', ps1: 'powershell', toml: 'ini', rb: 'ruby', kt: 'kotlin', scss: 'css', less: 'css', jsonc: 'json', patch: 'diff', env: 'ini', cmd: 'bash', bat: 'bash', txt: '' }

export function langFor(nameOrExt: string): string | null {
  const k = nameOrExt.toLowerCase().replace(/^.*\./, '')
  const a = k in ALIAS ? ALIAS[k] : k
  return a && hljs.getLanguage(a) ? a : null
}
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
export function highlight(code: string, lang: string | null): string {
  if (!lang) return esc(code)
  try { return hljs.highlight(code, { language: lang, ignoreIllegals: true }).value } catch { return esc(code) }
}

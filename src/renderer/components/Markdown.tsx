import React, { memo, useState } from 'react'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { Check, Copy, FileText } from 'lucide-react'
import { highlight, langFor } from '../lib/highlight'
import { useStore } from '../store'

export function CopyBtn({ text, label }: { text: string; label?: string }) {
  const [ok, setOk] = useState(false)
  return <button className="copy-btn" title="Copy" onClick={() => { void navigator.clipboard.writeText(text); setOk(true); setTimeout(() => setOk(false), 1200) }}>{ok ? <Check size={13} /> : <Copy size={13} />}{label && <span>{ok ? 'Copied' : label}</span>}</button>
}

export const CodeBlock = memo(function CodeBlock({ code, lang }: { code: string; lang?: string }) {
  const l = lang ? langFor(lang) : null
  return (
    <div className="codeblock">
      <div className="codeblock-bar"><span>{lang || 'text'}</span><CopyBtn text={code} label="Copy" /></div>
      <pre><code className="hljs" dangerouslySetInnerHTML={{ __html: highlight(code.replace(/\n$/, ''), l) }} /></pre>
    </div>
  )
})

const PATH_RE = /^(?:[\w@.-]+\/)*[\w@.-]+\.[A-Za-z0-9]{1,8}(?::\d+(?::\d+)?)?$/
function FileRef({ text }: { text: string }) {
  const open = useStore(s => s.openFile)
  const m = /^(.*?)(?::(\d+)(?::\d+)?)?$/.exec(text)!
  return <button className="fileref" title={`Open ${m[1]} in Explorer`} onClick={() => open(m[1].replace(/^\.\//, ''), m[2] ? Number(m[2]) : undefined)}><FileText size={12} />{text}</button>
}

export const Markdown = memo(function Markdown({ text }: { text: string }) {
  return (
    <div className="md">
      <ReactMarkdown remarkPlugins={[remarkGfm]} components={{
        code({ className, children }) {
          const code = String(children)
          const m = /language-([\w+-]+)/.exec(className || '')
          if (!m && !code.includes('\n')) return PATH_RE.test(code) && !/^(\d|https?)/.test(code) ? <FileRef text={code} /> : <code className="inline-code">{children}</code>
          return <CodeBlock code={code} lang={m?.[1]} />
        },
        pre({ children }) { return <>{children}</> },
        a({ href, children }) { return <a href={href} target="_blank" rel="noreferrer noopener">{children}</a> },
        table({ children }) { return <div className="md-table"><table>{children}</table></div> }
      }}>{text}</ReactMarkdown>
    </div>
  )
})

import React from 'react'
import { Loader2 } from 'lucide-react'

type BtnProps = React.ButtonHTMLAttributes<HTMLButtonElement> & { variant?: 'default' | 'primary' | 'ghost' | 'danger' | 'quiet'; size?: 'sm' | 'md'; icon?: React.ReactNode }
export function Btn({ variant = 'default', size = 'md', icon, children, className = '', ...rest }: BtnProps) {
  return <button className={`btn btn-${variant} btn-${size} ${className}`} {...rest}>{icon}{children}</button>
}
export function IconBtn({ children, active, className = '', ...rest }: React.ButtonHTMLAttributes<HTMLButtonElement> & { active?: boolean }) {
  return <button className={`icon-btn ${active ? 'active' : ''} ${className}`} {...rest}>{children}</button>
}
export const Spinner = ({ size = 14 }: { size?: number }) => <Loader2 size={size} className="spin" strokeWidth={1.5} />
export function Empty({ icon, title, children, action }: { icon?: React.ReactNode; title: string; children?: React.ReactNode; action?: React.ReactNode }) {
  return <div className="empty">{icon && <div className="empty-icon">{icon}</div>}<div className="empty-title">{title}</div>{children && <div className="empty-text">{children}</div>}{action && <div className="empty-action">{action}</div>}</div>
}
export function Toggle({ checked, onChange, disabled }: { checked: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  return <button role="switch" aria-checked={checked} disabled={disabled} className={`toggle ${checked ? 'on' : ''}`} onClick={() => onChange(!checked)}><span /></button>
}
export function Row({ label, hint, children }: { label: string; hint?: React.ReactNode; children: React.ReactNode }) {
  return <div className="setting-row"><div className="setting-text"><div className="setting-label">{label}</div>{hint && <div className="setting-hint">{hint}</div>}</div><div className="setting-control">{children}</div></div>
}
export const Kbd = ({ children }: { children: React.ReactNode }) => <kbd className="kbd">{children}</kbd>
export function Badge({ tone = 'neutral', children }: { tone?: 'neutral' | 'green' | 'amber' | 'red' | 'accent'; children: React.ReactNode }) { return <span className={`badge badge-${tone}`}>{children}</span> }
export function Tabs<T extends string>({ value, onChange, items }: { value: T; onChange: (v: T) => void; items: { id: T; label: React.ReactNode; count?: number }[] }) {
  return <div className="tabs" role="tablist">{items.map(i => <button key={i.id} role="tab" aria-selected={value === i.id} className={`tab ${value === i.id ? 'active' : ''}`} onClick={() => onChange(i.id)}>{i.label}{!!i.count && <span className="tab-count">{i.count}</span>}</button>)}</div>
}
export function ViewHeader({ title, sub, children }: { title: string; sub?: React.ReactNode; children?: React.ReactNode }) {
  return <div className="view-header"><div><h1>{title}</h1>{sub && <div className="view-sub">{sub}</div>}</div><div className="view-actions">{children}</div></div>
}
/** The NextC logo tinted with the active theme accent. */
export function LogoMark({ size = 22, className = '' }: { size?: number; className?: string }) {
  const mask = 'url("./logo.svg")'
  return (
    <span
      className={`logo ${className}`}
      role="img"
      aria-label="NextC"
      style={{ width: size, height: size, maskImage: mask, WebkitMaskImage: mask }}
    />
  )
}

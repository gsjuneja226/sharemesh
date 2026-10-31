import React, { useState } from 'react'
import { Check, Copy } from 'lucide-react'

/**
 * Clean minimal spinner with brand indigo color
 */
export function Spinner({ size = 'md' }) {
  const sizeMap = {
    sm: 'w-4 h-4 border-2',
    md: 'w-5 h-5 border-2',
    lg: 'w-8 h-8 border-[2.5px]',
  }
  return (
    <div className="flex items-center justify-center">
      <div className={`${sizeMap[size] || sizeMap.md} border-slate-200 border-t-indigo-600 rounded-full animate-spin`} />
    </div>
  )
}

/**
 * Clean Minimal Card
 */
export function Card({ children, className = '' }) {
  return (
    <div className={`bg-white border border-slate-200/80 rounded-xl p-5 shadow-sm ${className}`}>
      {children}
    </div>
  )
}

/**
 * Clean Minimal Button
 */
export function Button({
  children,
  onClick,
  disabled,
  variant = 'default',
  size = 'md',
  className = '',
  type = 'button',
}) {
  const base =
    'inline-flex items-center justify-center gap-2 rounded-lg font-medium transition-colors focus:outline-none focus:ring-2 focus:ring-indigo-500/20 disabled:opacity-40 disabled:cursor-not-allowed select-none'

  const sizes = {
    sm: 'px-3 py-1.5 text-xs',
    md: 'px-3.5 py-2 text-sm',
    lg: 'px-5 py-2.5 text-base',
  }

  const variants = {
    default:
      'bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 shadow-sm active:bg-slate-100',
    primary:
      'bg-indigo-600 hover:bg-indigo-700 text-white shadow-sm active:bg-indigo-800 font-medium',
    secondary:
      'bg-slate-100 hover:bg-slate-200 text-slate-700 border border-transparent active:bg-slate-300',
    danger:
      'bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 active:bg-rose-200',
    ghost:
      'text-slate-600 hover:text-slate-900 hover:bg-slate-100 border border-transparent',
  }

  return (
    <button
      type={type}
      onClick={onClick}
      disabled={disabled}
      className={`${base} ${sizes[size]} ${variants[variant] || variants.default} ${className}`}
    >
      {children}
    </button>
  )
}

/**
 * Clean Skeleton Row
 */
export function SkeletonRow({ cols = 5 }) {
  return (
    <tr className="border-b border-slate-100 last:border-0">
      {Array.from({ length: cols }).map((_, i) => (
        <td key={i} className="px-5 py-4">
          <div
            className="h-3.5 bg-slate-100 rounded-md animate-pulse"
            style={{ width: `${50 + ((i * 17) % 35)}%` }}
          />
        </td>
      ))}
    </tr>
  )
}

/**
 * Minimal Empty State
 */
export function EmptyState({ icon, title, description, action }) {
  return (
    <div className="flex flex-col items-center justify-center py-14 px-4 text-center">
      {icon && (
        <div className="w-12 h-12 rounded-xl bg-slate-100 text-slate-500 flex items-center justify-center mb-3">
          {icon}
        </div>
      )}
      <h3 className="text-slate-900 text-sm font-semibold mb-1">{title}</h3>
      {description && <p className="text-slate-500 text-xs mb-5 max-w-sm leading-relaxed">{description}</p>}
      {action}
    </div>
  )
}

/**
 * Clean Minimal Metadata Badge
 */
export function Badge({ children, color = 'gray' }) {
  const colors = {
    gray: 'bg-slate-100 text-slate-700 border-slate-200',
    blue: 'bg-blue-50 text-blue-700 border-blue-200',
    indigo: 'bg-indigo-50 text-indigo-700 border-indigo-200',
    emerald: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    amber: 'bg-amber-50 text-amber-800 border-amber-200',
    rose: 'bg-rose-50 text-rose-700 border-rose-200',
    purple: 'bg-purple-50 text-purple-700 border-purple-200',
  }
  return (
    <span
      className={`text-[11px] font-medium px-2 py-0.5 rounded-md border ${colors[color] || colors.gray}`}
    >
      {children}
    </span>
  )
}

/**
 * Interactive Click-to-Copy Button
 */
export function CopyButton({ text }) {
  const [copied, setCopied] = useState(false)
  const copy = () => {
    navigator.clipboard.writeText(text)
    setCopied(true)
    setTimeout(() => setCopied(false), 2000)
  }
  return (
    <button
      onClick={copy}
      className={`inline-flex items-center gap-1.5 text-xs font-mono transition-colors px-2 py-1 rounded-md border ${
        copied
          ? 'text-emerald-700 border-emerald-200 bg-emerald-50'
          : 'text-slate-500 border-slate-200 bg-white hover:text-slate-900 hover:bg-slate-50'
      }`}
    >
      {copied ? <Check size={13} className="text-emerald-600" /> : <Copy size={13} />}
      <span>{copied ? 'Copied' : 'Copy'}</span>
    </button>
  )
}

/**
 * Clean Minimal Code Block
 */
export function CodeBlock({ code, language = '' }) {
  return (
    <div className="bg-slate-900 rounded-xl border border-slate-800 overflow-hidden shadow-sm">
      {/* Titlebar */}
      <div className="flex items-center justify-between px-4 py-2 border-b border-slate-800 bg-slate-950/60">
        <div className="flex items-center gap-2">
          <span className="w-2 h-2 rounded-full bg-slate-600" />
          <span className="text-[11px] text-slate-400 font-mono">
            {language || 'bash'}
          </span>
        </div>
        <CopyButton text={code} />
      </div>
      {/* Code Area */}
      <pre className="p-4 text-xs font-mono text-slate-200 overflow-x-auto whitespace-pre leading-relaxed">
        {code}
      </pre>
    </div>
  )
}

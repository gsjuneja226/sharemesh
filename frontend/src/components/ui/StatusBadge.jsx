import React from 'react'

const STATUS_CONFIG = {
  queued: {
    bg: 'bg-slate-100 text-slate-700 border-slate-200',
    dot: 'bg-slate-400',
    label: 'Queued',
    pulse: false,
  },
  dispatched: {
    bg: 'bg-blue-50 text-blue-700 border-blue-200',
    dot: 'bg-blue-500',
    label: 'Dispatched',
    pulse: true,
  },
  running: {
    bg: 'bg-amber-50 text-amber-800 border-amber-200',
    dot: 'bg-amber-500',
    label: 'Running',
    pulse: true,
  },
  done: {
    bg: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    dot: 'bg-emerald-500',
    label: 'Completed',
    pulse: false,
  },
  failed: {
    bg: 'bg-rose-50 text-rose-700 border-rose-200',
    dot: 'bg-rose-500',
    label: 'Failed',
    pulse: false,
  },
  expired: {
    bg: 'bg-slate-100 text-slate-500 border-slate-200',
    dot: 'bg-slate-400',
    label: 'Expired',
    pulse: false,
  },
  partial: {
    bg: 'bg-purple-50 text-purple-700 border-purple-200',
    dot: 'bg-purple-500',
    label: 'Partial',
    pulse: false,
  },
}

export default function StatusBadge({ status, size = 'sm' }) {
  const cfg = STATUS_CONFIG[status] || STATUS_CONFIG.queued
  const sizeClasses = size === 'lg'
    ? 'text-xs px-3 py-1 gap-2 font-medium'
    : 'text-[11px] px-2.5 py-0.5 gap-1.5 font-medium'

  return (
    <span
      className={`inline-flex items-center rounded-full border transition-all ${cfg.bg} ${sizeClasses}`}
    >
      <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${cfg.dot} ${cfg.pulse ? 'pulse-dot' : ''}`} />
      <span>{cfg.label}</span>
    </span>
  )
}

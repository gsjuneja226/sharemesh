import React from 'react'
import { Area, AreaChart, ResponsiveContainer } from 'recharts'

/**
 * CPU Utilization Sparkline (Clean Light Theme)
 */
export function CpuSparkline({ data, currentValue }) {
  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-baseline gap-1">
        <span className="text-xl font-semibold text-slate-900 font-mono">
          {currentValue != null ? Math.round(currentValue) : '--'}%
        </span>
        <span className="text-xs text-slate-400 ml-auto font-medium">CPU</span>
      </div>
      <ResponsiveContainer width="100%" height={50}>
        <AreaChart data={data} margin={{ top: 0, right: 0, left: 0, bottom: 0 }}>
          <defs>
            <linearGradient id="cpuGradLight" x1="0" y1="0" x2="0" y2="1">
              <stop offset="5%" stopColor="#6366F1" stopOpacity={0.2} />
              <stop offset="95%" stopColor="#6366F1" stopOpacity={0.0} />
            </linearGradient>
          </defs>
          <Area
            type="monotone"
            dataKey="cpu"
            stroke="#6366F1"
            strokeWidth={1.5}
            fill="url(#cpuGradLight)"
            dot={false}
            isAnimationActive={false}
          />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  )
}

/**
 * RAM Utilization Sparkline (Clean Light Theme)
 */
export function RamSparkline({ data, currentValue }) {
  const formatRam = (v) => {
    if (v == null) return '--'
    if (v >= 1024) return `${(v / 1024).toFixed(1)} GB`
    return `${Math.round(v)} MB`
  }

  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-baseline gap-1">
        <span className="text-xl font-semibold text-slate-900 font-mono">
          {formatRam(currentValue)}
        </span>
        <span className="text-xs text-slate-400 ml-auto font-medium">RAM</span>
      </div>
      <ResponsiveContainer width="100%" height={50}>
        <AreaChart data={data} margin={{ top: 0, right: 0, left: 0, bottom: 0 }}>
          <defs>
            <linearGradient id="ramGradLight" x1="0" y1="0" x2="0" y2="1">
              <stop offset="5%" stopColor="#3B82F6" stopOpacity={0.2} />
              <stop offset="95%" stopColor="#3B82F6" stopOpacity={0.0} />
            </linearGradient>
          </defs>
          <Area
            type="monotone"
            dataKey="ram"
            stroke="#3B82F6"
            strokeWidth={1.5}
            fill="url(#ramGradLight)"
            dot={false}
            isAnimationActive={false}
          />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  )
}

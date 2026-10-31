import React from 'react'
import { Laptop, Cpu } from 'lucide-react'

/**
 * Individual Node Status Card (Clean Light Theme)
 */
function NodeCard({ node }) {
  const isAvailable = node.current_job_id === null
  const cpuPct = Math.min(100, Math.max(0, 100 - (node.free_cpu_pct || 100)))
  const ramPct =
    Math.round(
      ((node.total_ram_mb - node.free_ram_mb) / (node.total_ram_mb || 1)) * 100
    ) || 0

  return (
    <div className="bg-white border border-slate-200/80 rounded-xl p-4 shadow-sm hover:border-slate-300 transition-colors">
      {/* Node Header */}
      <div className="flex items-center justify-between mb-2">
        <div className="flex items-center gap-2 truncate">
          <div className="w-7 h-7 rounded-md bg-slate-100 text-slate-600 flex items-center justify-center shrink-0">
            <Laptop size={14} />
          </div>
          <h3 className="text-xs font-semibold text-slate-900 truncate">
            {node.hostname || node.node_id?.slice(0, 8) || 'Unknown Worker'}
          </h3>
        </div>

        {node.has_gpu && (
          <span className="text-[10px] font-medium px-2 py-0.5 rounded-full bg-purple-50 text-purple-700 border border-purple-200 shrink-0">
            GPU
          </span>
        )}
      </div>

      {/* Online Status Indicator */}
      <div className="flex items-center gap-1.5 mb-4 text-xs font-medium">
        <span
          className={`w-1.5 h-1.5 rounded-full ${
            isAvailable ? 'bg-emerald-500' : 'bg-amber-500'
          }`}
        />
        <span className={isAvailable ? 'text-emerald-700' : 'text-amber-700'}>
          {isAvailable ? 'Available for jobs' : 'Running workload'}
        </span>
      </div>

      {/* Resource Utilization Meters */}
      <div className="space-y-3">
        {/* CPU Usage Bar */}
        <div>
          <div className="flex justify-between text-[11px] text-slate-500 mb-1">
            <span>CPU</span>
            <span className="font-mono font-medium text-slate-800">
              {Math.round(cpuPct)}%
            </span>
          </div>
          <div className="w-full h-1.5 bg-slate-100 rounded-full overflow-hidden">
            <div
              className="h-full bg-indigo-600 rounded-full transition-all"
              style={{ width: `${cpuPct}%` }}
            />
          </div>
        </div>

        {/* RAM Usage Bar */}
        <div>
          <div className="flex justify-between text-[11px] text-slate-500 mb-1">
            <span>RAM</span>
            <span className="font-mono font-medium text-slate-800">
              {ramPct}%
            </span>
          </div>
          <div className="w-full h-1.5 bg-slate-100 rounded-full overflow-hidden">
            <div
              className="h-full bg-blue-500 rounded-full transition-all"
              style={{ width: `${ramPct}%` }}
            />
          </div>
        </div>
      </div>

      {/* GPU Device Model details if any */}
      {node.has_gpu && node.gpu_model && (
        <p
          className="text-[11px] text-slate-500 truncate mt-3 pt-2.5 border-t border-slate-100"
          title={node.gpu_model}
        >
          {node.gpu_model}
        </p>
      )}
    </div>
  )
}

/**
 * Grid layout for multiple compute nodes.
 */
export function NodeGrid({ nodes, loading }) {
  if (loading) {
    return (
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
        {Array.from({ length: 4 }).map((_, i) => (
          <div
            key={i}
            className="h-44 bg-slate-100 rounded-xl animate-pulse"
          />
        ))}
      </div>
    )
  }

  if (!nodes || nodes.length === 0) {
    return (
      <div className="bg-white border border-slate-200/80 rounded-xl flex items-center justify-center py-10 px-4 text-center">
        <div>
          <p className="text-slate-800 text-sm font-medium">No active nodes connected</p>
          <p className="text-slate-500 text-xs mt-1">
            Start a worker daemon on your laptop to contribute compute power.
          </p>
        </div>
      </div>
    )
  }

  return (
    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
      {nodes.map((node) => (
        <NodeCard key={node.node_id} node={node} />
      ))}
    </div>
  )
}

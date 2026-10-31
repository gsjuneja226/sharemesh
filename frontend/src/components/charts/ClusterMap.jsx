import React, { useMemo, useState } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import { Link } from 'react-router-dom'
import {
  Cpu,
  Laptop,
  Server,
  Activity,
  Layers,
  X,
  Radio,
  LayoutGrid,
  Plus,
  Terminal,
  ShieldCheck,
} from 'lucide-react'

export default function ClusterMap({ nodes = [], jobs = [] }) {
  const [selectedNode, setSelectedNode] = useState(null)
  const [viewMode, setViewMode] = useState('mesh') // 'mesh' | 'grid'
  const [filter, setFilter] = useState('all') // 'all' | 'active' | 'idle'

  // Map ONLY REAL connected nodes from the cluster (NO DUMMY FALLBACKS)
  const realNodes = useMemo(() => {
    if (!nodes || !Array.isArray(nodes)) return []

    const centerX = 350
    const centerY = 180
    const radiusX = 220
    const radiusY = 110

    return nodes.map((node, idx) => {
      // Calculate coordinates on orbit
      let angle = (idx / Math.max(nodes.length, 1)) * Math.PI * 2 - Math.PI / 2
      if (nodes.length === 1) {
        angle = -Math.PI / 2 // Single node placed directly above coordinator
      }

      const cx = centerX + Math.cos(angle) * radiusX
      const cy = centerY + Math.sin(angle) * radiusY

      const totalRam = node.total_ram_mb || 0
      const freeRam = node.free_ram_mb ?? totalRam
      const usedRam = Math.max(0, totalRam - freeRam)
      const ramUsage = totalRam > 0 ? Math.round((usedRam / totalRam) * 100) : 0
      const cpuUsage = Math.round(Math.max(0, 100 - (node.free_cpu_pct ?? 100)))
      const isBusy = Boolean(node.current_job_id)

      return {
        ...node,
        id: node.node_id || node.id || `node-${idx}`,
        name: node.hostname || `Worker Node #${idx + 1}`,
        cx,
        cy,
        cpuUsage,
        ramUsage,
        totalRamGb: totalRam > 0 ? (totalRam / 1024).toFixed(1) : 0,
        usedRamMb: usedRam,
        isBusy,
      }
    })
  }, [nodes])

  // Filtered nodes based on active/idle tab
  const filteredNodes = useMemo(() => {
    if (filter === 'active') return realNodes.filter((n) => n.isBusy)
    if (filter === 'idle') return realNodes.filter((n) => !n.isBusy)
    return realNodes
  }, [realNodes, filter])

  const totalBusy = realNodes.filter((n) => n.isBusy).length
  const totalIdle = realNodes.length - totalBusy

  return (
    <div className="bg-white border border-slate-200/80 rounded-xl overflow-hidden shadow-sm">
      {/* Topology Header & Controls */}
      <div className="px-5 py-4 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white">
        <div>
          <div className="flex items-center gap-2">
            <h3 className="text-sm font-semibold text-slate-900">
              Campus Grid Topology
            </h3>
            {realNodes.length > 0 ? (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium bg-emerald-50 text-emerald-700 border border-emerald-200">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                {realNodes.length} {realNodes.length === 1 ? 'Laptop' : 'Laptops'} Live
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium bg-slate-100 text-slate-600 border border-slate-200">
                <span className="w-1.5 h-1.5 rounded-full bg-slate-400" />
                Waiting for Worker Laptops
              </span>
            )}
          </div>
          <p className="text-xs text-slate-500 mt-0.5">
            Real-time peer-to-peer compute mesh with central scheduler dispatch
          </p>
        </div>

        {/* View mode & Filters */}
        <div className="flex items-center gap-2 self-start sm:self-center">
          {realNodes.length > 0 && (
            <div className="flex items-center rounded-lg border border-slate-200 p-0.5 bg-slate-50 text-xs">
              <button
                onClick={() => setFilter('all')}
                className={`px-2.5 py-1 rounded-md font-medium transition-colors ${filter === 'all'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                  }`}
              >
                All ({realNodes.length})
              </button>
              <button
                onClick={() => setFilter('active')}
                className={`px-2.5 py-1 rounded-md font-medium transition-colors ${filter === 'active'
                    ? 'bg-white text-amber-700 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                  }`}
              >
                Busy ({totalBusy})
              </button>
              <button
                onClick={() => setFilter('idle')}
                className={`px-2.5 py-1 rounded-md font-medium transition-colors ${filter === 'idle'
                    ? 'bg-white text-emerald-700 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                  }`}
              >
                Idle ({totalIdle})
              </button>
            </div>
          )}

          {realNodes.length > 0 && (
            <div className="flex items-center rounded-lg border border-slate-200 p-0.5 bg-slate-50 text-slate-600">
              <button
                onClick={() => setViewMode('mesh')}
                className={`p-1.5 rounded-md transition-colors ${viewMode === 'mesh'
                    ? 'bg-white text-indigo-600 shadow-sm'
                    : 'hover:text-slate-900'
                  }`}
                title="Topology Mesh"
              >
                <Radio size={14} />
              </button>
              <button
                onClick={() => setViewMode('grid')}
                className={`p-1.5 rounded-md transition-colors ${viewMode === 'grid'
                    ? 'bg-white text-indigo-600 shadow-sm'
                    : 'hover:text-slate-900'
                  }`}
                title="Grid Cards"
              >
                <LayoutGrid size={14} />
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Main View Area */}
      {viewMode === 'mesh' ? (
        <div className="relative w-full h-[380px] bg-slate-50/60 overflow-hidden select-none">
          {/* Subtle dot pattern */}
          <div
            className="absolute inset-0 opacity-40 pointer-events-none"
            style={{
              backgroundImage: 'radial-gradient(#CBD5E1 1px, transparent 1px)',
              backgroundSize: '24px 24px',
            }}
          />

          {/* SVG Topology Visualizer */}
          <svg
            className="w-full h-full"
            viewBox="0 0 700 360"
            preserveAspectRatio="xMidYMid meet"
          >
            <defs>
              <radialGradient id="hubHalo" cx="50%" cy="50%" r="50%">
                <stop offset="0%" stopColor="#EEF2FF" stopOpacity="0.8" />
                <stop offset="100%" stopColor="#F8FAFC" stopOpacity="0" />
              </radialGradient>
            </defs>

            {/* Orbit guideline */}
            <ellipse
              cx="350"
              cy="180"
              rx="220"
              ry="110"
              fill="url(#hubHalo)"
              stroke="#E2E8F0"
              strokeWidth="1"
              strokeDasharray="4 4"
            />

            {/* Connection Arcs from Central Coordinator to REAL Worker Nodes */}
            {filteredNodes.map((node) => {
              const isSelected = selectedNode?.id === node.id
              return (
                <g key={`link-${node.id}`}>
                  <path
                    d={`M 350 180 Q ${350 + (node.cx - 350) * 0.5} ${180 + (node.cy - 180) * 0.2
                      } ${node.cx} ${node.cy}`}
                    fill="none"
                    stroke={
                      isSelected
                        ? '#4F46E5'
                        : node.isBusy
                          ? '#F59E0B'
                          : '#CBD5E1'
                    }
                    strokeWidth={isSelected ? 2 : node.isBusy ? 1.5 : 1}
                    strokeDasharray={node.isBusy ? '4 3' : 'none'}
                  />

                  {/* Animated data packet when node is executing a job */}
                  {node.isBusy && (
                    <circle r="3.5" fill="#F59E0B">
                      <animateMotion
                        path={`M 350 180 Q ${350 + (node.cx - 350) * 0.5} ${180 + (node.cy - 180) * 0.2
                          } ${node.cx} ${node.cy}`}
                        dur="2.4s"
                        repeatCount="indefinite"
                      />
                    </circle>
                  )}
                </g>
              )
            })}

            {/* Central Cluster Coordinator Hub */}
            <g transform="translate(350, 180)">
              <circle
                r="32"
                fill="#FFFFFF"
                stroke="#4F46E5"
                strokeWidth="2"
                filter="drop-shadow(0 2px 6px rgba(79,70,229,0.12))"
              />
              <circle r="26" fill="#EEF2FF" />
              <g transform="translate(-9, -9)">
                <Server size={18} className="text-indigo-600" />
              </g>
              <text
                y="46"
                textAnchor="middle"
                className="fill-slate-800 text-[11px] font-semibold"
              >
                Campus Coordinator
              </text>
              <text
                y="59"
                textAnchor="middle"
                className="fill-slate-400 text-[9px] font-mono"
              >
                Port 8000 &bull; Ready
              </text>
            </g>

            {/* REAL Node Endpoints on Orbit */}
            {filteredNodes.map((node) => {
              const isSelected = selectedNode?.id === node.id
              return (
                <g
                  key={node.id}
                  transform={`translate(${node.cx}, ${node.cy})`}
                  className="cursor-pointer transition-transform duration-200"
                  onClick={() => setSelectedNode(node)}
                >
                  {/* Selection halo */}
                  {isSelected && (
                    <circle
                      r="26"
                      fill="none"
                      stroke="#4F46E5"
                      strokeWidth="2"
                      strokeDasharray="3 3"
                    />
                  )}

                  {/* Node Avatar Circle */}
                  <circle
                    r="19"
                    fill="#FFFFFF"
                    stroke={
                      node.isBusy
                        ? '#F59E0B'
                        : isSelected
                          ? '#4F46E5'
                          : '#E2E8F0'
                    }
                    strokeWidth={node.isBusy || isSelected ? 2 : 1.5}
                    filter="drop-shadow(0 2px 4px rgba(0,0,0,0.06))"
                  />

                  {/* Device Icon */}
                  <g transform="translate(-7, -7)">
                    {node.has_gpu ? (
                      <Cpu
                        size={14}
                        className={node.isBusy ? 'text-amber-600' : 'text-slate-600'}
                      />
                    ) : (
                      <Laptop
                        size={14}
                        className={node.isBusy ? 'text-amber-600' : 'text-slate-600'}
                      />
                    )}
                  </g>

                  {/* Live Status indicator dot */}
                  <circle
                    cx="12"
                    cy="-12"
                    r="4"
                    fill={node.isBusy ? '#F59E0B' : '#10B981'}
                    stroke="#FFFFFF"
                    strokeWidth="1.5"
                  />

                  {/* Real Node Hostname Label Pill */}
                  <g transform="translate(0, 27)">
                    <rect
                      x="-60"
                      y="0"
                      width="120"
                      height="20"
                      rx="4"
                      fill="#FFFFFF"
                      stroke="#E2E8F0"
                      strokeWidth="1"
                    />
                    <text
                      x="0"
                      y="13"
                      textAnchor="middle"
                      className="fill-slate-800 text-[10px] font-medium font-mono"
                    >
                      {node.name.length > 17
                        ? `${node.name.slice(0, 16)}…`
                        : node.name}
                    </text>
                  </g>
                </g>
              )
            })}
          </svg>

          {/* When NO actual laptop is connected yet: Clean genuine notice */}
          {realNodes.length === 0 && (
            <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
              <div className="mt-36 bg-white/95 border border-slate-200/90 rounded-xl p-4 shadow-sm max-w-sm text-center pointer-events-auto">
                <p className="text-xs font-semibold text-slate-800">
                  No worker laptops currently connected
                </p>
                <p className="text-[11px] text-slate-500 mt-1 leading-relaxed">
                  Start the agent daemon on your computer to connect it to the grid.
                </p>
                <div className="mt-3 flex items-center justify-center gap-2">
                  <Link
                    to="/contribute"
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-600 text-white text-xs font-medium hover:bg-indigo-700 transition-colors shadow-sm"
                  >
                    <Terminal size={13} />
                    <span>View Connect Guide</span>
                  </Link>
                </div>
              </div>
            </div>
          )}

          {/* Real Node Detail Drawer when clicked */}
          <AnimatePresence>
            {selectedNode && (
              <motion.div
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: 10 }}
                transition={{ duration: 0.15 }}
                className="absolute bottom-4 right-4 bg-white border border-slate-200 rounded-xl p-4 shadow-lg w-80 z-20"
              >
                <div className="flex items-start justify-between pb-3 border-b border-slate-100">
                  <div className="flex items-center gap-2">
                    <div className="w-8 h-8 rounded-lg bg-indigo-50 text-indigo-600 flex items-center justify-center">
                      <Laptop size={16} />
                    </div>
                    <div>
                      <h4 className="text-xs font-semibold text-slate-900 font-mono">
                        {selectedNode.name}
                      </h4>
                      <p className="text-[10px] text-slate-400 font-mono">
                        ID: {selectedNode.node_id?.slice(0, 12)}…
                      </p>
                    </div>
                  </div>
                  <button
                    onClick={() => setSelectedNode(null)}
                    className="text-slate-400 hover:text-slate-600 p-1 rounded-md"
                  >
                    <X size={14} />
                  </button>
                </div>

                <div className="py-3 space-y-2.5 text-xs">
                  {/* Status & Workload */}
                  <div className="flex items-center justify-between">
                    <span className="text-slate-500">Status</span>
                    <span
                      className={`inline-flex items-center gap-1 font-medium text-[11px] px-2 py-0.5 rounded-full ${selectedNode.isBusy
                          ? 'bg-amber-50 text-amber-800 border border-amber-200'
                          : 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                        }`}
                    >
                      <span
                        className={`w-1.5 h-1.5 rounded-full ${selectedNode.isBusy ? 'bg-amber-500' : 'bg-emerald-500'
                          }`}
                      />
                      {selectedNode.isBusy ? 'Computing Workload' : 'Available'}
                    </span>
                  </div>

                  {/* CPU Meter */}
                  <div>
                    <div className="flex justify-between text-slate-500 text-[11px] mb-1">
                      <span>CPU Utilization ({selectedNode.total_cpu || 1} Cores)</span>
                      <span className="font-mono font-medium text-slate-800">
                        {selectedNode.cpuUsage}%
                      </span>
                    </div>
                    <div className="w-full h-1.5 bg-slate-100 rounded-full overflow-hidden">
                      <div
                        className="h-full bg-indigo-600 rounded-full transition-all"
                        style={{ width: `${selectedNode.cpuUsage}%` }}
                      />
                    </div>
                  </div>

                  {/* RAM Meter */}
                  <div>
                    <div className="flex justify-between text-slate-500 text-[11px] mb-1">
                      <span>Memory ({selectedNode.totalRamGb} GB total)</span>
                      <span className="font-mono font-medium text-slate-800">
                        {selectedNode.ramUsage}% ({selectedNode.usedRamMb} MB)
                      </span>
                    </div>
                    <div className="w-full h-1.5 bg-slate-100 rounded-full overflow-hidden">
                      <div
                        className="h-full bg-blue-500 rounded-full transition-all"
                        style={{ width: `${selectedNode.ramUsage}%` }}
                      />
                    </div>
                  </div>

                  {/* GPU info if any */}
                  {selectedNode.has_gpu && (
                    <div className="pt-2 border-t border-slate-100 flex items-center justify-between text-[11px]">
                      <span className="text-slate-500">GPU Device</span>
                      <span
                        className="font-medium text-indigo-700 truncate max-w-[170px]"
                        title={selectedNode.gpu_model}
                      >
                        {selectedNode.gpu_model || 'Hardware Accelerated'}
                      </span>
                    </div>
                  )}
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      ) : (
        /* Alternative View: Grid cards */
        <div className="p-5 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3 bg-slate-50/50">
          {filteredNodes.map((node) => (
            <div
              key={node.id}
              onClick={() => setSelectedNode(node)}
              className="bg-white border border-slate-200/80 rounded-lg p-3.5 hover:border-indigo-300 hover:shadow-sm transition-all cursor-pointer"
            >
              <div className="flex items-center justify-between mb-2">
                <div className="flex items-center gap-2">
                  <div className="w-7 h-7 rounded-md bg-slate-100 text-slate-600 flex items-center justify-center">
                    <Laptop size={14} />
                  </div>
                  <div>
                    <h4 className="text-xs font-semibold text-slate-900 truncate max-w-[140px] font-mono">
                      {node.name}
                    </h4>
                    <p className="text-[10px] text-slate-400 font-mono">
                      {node.total_cpu || 1} Cores &bull; {node.totalRamGb} GB
                    </p>
                  </div>
                </div>

                <span
                  className={`w-2 h-2 rounded-full ${node.isBusy ? 'bg-amber-500' : 'bg-emerald-500'
                    }`}
                  title={node.isBusy ? 'Computing Workload' : 'Available'}
                />
              </div>

              <div className="grid grid-cols-2 gap-2 text-[11px] pt-2 border-t border-slate-100 font-mono text-slate-600">
                <div>
                  <span className="text-[10px] text-slate-400 block font-sans">
                    CPU Load
                  </span>
                  <span>{node.cpuUsage}%</span>
                </div>
                <div>
                  <span className="text-[10px] text-slate-400 block font-sans">
                    RAM Usage
                  </span>
                  <span>{node.ramUsage}%</span>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Footer Meta Summary */}
      <div className="px-5 py-3 border-t border-slate-100 bg-white flex items-center justify-between text-xs text-slate-500">
        <div className="flex items-center gap-4">
          <span className="flex items-center gap-1.5">
            <span className="w-2 h-2 rounded-full bg-emerald-500" />
            <span>Idle ({totalIdle})</span>
          </span>
          <span className="flex items-center gap-1.5">
            <span className="w-2 h-2 rounded-full bg-amber-500" />
            <span>Computing ({totalBusy})</span>
          </span>
        </div>
        <span className="text-[11px] text-slate-400">
          {realNodes.length > 0
            ? 'Live telemetry synced directly from worker laptops'
            : 'Start worker daemon to connect your computer'}
        </span>
      </div>
    </div>
  )
}

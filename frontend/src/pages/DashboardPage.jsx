import React, { useState, useMemo } from 'react'
import { Link } from 'react-router-dom'
import {
  Cpu,
  Server,
  Zap,
  CheckCircle2,
  ArrowUpRight,
  Plus,
  Activity,
  RefreshCw,
} from 'lucide-react'
import { AreaChart, Area, ResponsiveContainer } from 'recharts'
import { useJobs } from '../hooks/useJobs'
import { useAvailableNodes } from '../hooks/useNodes'
import { JobTable } from '../components/jobs/JobTable'
import ClusterMap from '../components/charts/ClusterMap'
import { useQueryClient } from '@tanstack/react-query'

function MetricDeckCard({ title, value, subtext, icon: Icon, trend, color, chartData, chartColor }) {
  return (
    <div className="bg-white border border-slate-200/80 rounded-xl p-5 shadow-sm hover:border-slate-300 transition-colors">
      <div className="flex items-center justify-between mb-2">
        <span className="text-xs font-medium text-slate-500">
          {title}
        </span>
        <div className={`w-8 h-8 rounded-lg ${color} flex items-center justify-center`}>
          <Icon size={16} />
        </div>
      </div>

      <div className="flex items-baseline justify-between">
        <div>
          <div className="text-2xl font-bold text-slate-900 tracking-tight">
            {value}
          </div>
          <div className="flex items-center gap-1.5 mt-1 text-xs">
            {trend && (
              <span className="text-emerald-700 font-medium">
                {trend}
              </span>
            )}
            <span className="text-slate-400">{subtext}</span>
          </div>
        </div>

        {chartData && (
          <div className="w-20 h-9">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={chartData} margin={{ top: 0, right: 0, left: 0, bottom: 0 }}>
                <Area
                  type="monotone"
                  dataKey="value"
                  stroke={chartColor || '#6366F1'}
                  strokeWidth={1.5}
                  fill={chartColor || '#6366F1'}
                  fillOpacity={0.12}
                  dot={false}
                  isAnimationActive={false}
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        )}
      </div>
    </div>
  )
}

export default function DashboardPage() {
  const queryClient = useQueryClient()
  const { data: jobs = [], isLoading: jobsLoading } = useJobs()
  const { data: nodes = [], isLoading: nodesLoading } = useAvailableNodes()
  const [isRefreshing, setIsRefreshing] = useState(false)

  const handleRefresh = async () => {
    setIsRefreshing(true)
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['jobs'] }),
      queryClient.invalidateQueries({ queryKey: ['nodes'] }),
    ])
    setTimeout(() => setIsRefreshing(false), 500)
  }

  // Calculate REAL cluster metrics (no mock fallbacks)
  const activeJobs = useMemo(
    () => jobs.filter((j) => j.status === 'running' || j.status === 'dispatched'),
    [jobs]
  )
  const completedJobs = useMemo(
    () => jobs.filter((j) => j.status === 'done'),
    [jobs]
  )
  const onlineNodes = useMemo(() => {
    if (!Array.isArray(nodes)) return []
    return nodes
  }, [nodes])

  // Total actual RAM pooled from real connected nodes
  const totalRamFormatted = useMemo(() => {
    const totalMb = onlineNodes.reduce((acc, n) => acc + (n.total_ram_mb || 0), 0)
    if (totalMb === 0) return '0 GB'
    if (totalMb >= 1024) return `${(totalMb / 1024).toFixed(1)} GB`
    return `${totalMb} MB`
  }, [onlineNodes])

  // Total actual CPU cores pooled
  const totalCpuCores = useMemo(() => {
    return onlineNodes.reduce((acc, n) => acc + (n.total_cpu || 1), 0)
  }, [onlineNodes])

  const recentJobs = useMemo(() => jobs.slice(0, 6), [jobs])

  return (
    <div className="space-y-8">
      {/* Page Title & Controls */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-2 border-b border-slate-200/60">
        <div>
          <h1 className="text-xl font-bold text-slate-900 tracking-tight">
            Cluster Overview
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Real-time status of distributed workloads and active worker laptops
          </p>
        </div>

        <div className="flex items-center gap-2 self-start sm:self-center">
          <button
            onClick={handleRefresh}
            disabled={isRefreshing}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-slate-600 hover:text-slate-900 hover:bg-slate-50 text-xs font-medium transition-colors shadow-sm"
          >
            <RefreshCw size={13} className={isRefreshing ? 'animate-spin text-indigo-600' : ''} />
            <span>Refresh</span>
          </button>

          <Link
            to="/submit"
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-medium transition-colors shadow-sm"
          >
            <Plus size={14} />
            <span>Submit Job</span>
          </Link>
        </div>
      </div>

      {/* Metric Cards Row (All real counts) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <MetricDeckCard
          title="Active Workloads"
          value={activeJobs.length}
          subtext="in flight"
          trend={activeJobs.length > 0 ? `${activeJobs.length} Running` : null}
          icon={Activity}
          color="bg-amber-50 text-amber-700"
        />

        <MetricDeckCard
          title="Connected Laptops"
          value={onlineNodes.length}
          subtext={onlineNodes.length === 1 ? 'worker online' : 'workers online'}
          trend={onlineNodes.length > 0 ? 'Live Telemetry' : 'None linked'}
          icon={Server}
          color="bg-indigo-50 text-indigo-700"
        />

        <MetricDeckCard
          title="Completed Jobs"
          value={completedJobs.length}
          subtext="total executions"
          icon={CheckCircle2}
          color="bg-emerald-50 text-emerald-700"
        />

        <MetricDeckCard
          title="Aggregated Compute"
          value={totalRamFormatted}
          subtext={onlineNodes.length > 0 ? `${totalCpuCores} CPU Cores Pooled` : 'Awaiting worker nodes'}
          icon={Cpu}
          color="bg-blue-50 text-blue-700"
        />
      </div>

      {/* Topology Section (Strictly Real Data) */}
      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold text-slate-900">
            Network Topology & Compute Mesh
          </h2>
          <span className="text-xs text-slate-400">
            Auto-polling every 10s
          </span>
        </div>
        <ClusterMap nodes={onlineNodes} jobs={activeJobs} />
      </div>

      {/* Recent Jobs Section */}
      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">
              Recent Workloads
            </h2>
            <p className="text-xs text-slate-500">
              Latest distributed computations across worker laptops
            </p>
          </div>
          <Link
            to="/jobs"
            className="text-xs font-medium text-indigo-600 hover:text-indigo-800 transition-colors flex items-center gap-1"
          >
            <span>View All</span>
            <ArrowUpRight size={13} />
          </Link>
        </div>

        <div className="bg-white border border-slate-200/80 rounded-xl overflow-hidden shadow-sm">
          <JobTable
            jobs={recentJobs}
            loading={jobsLoading}
            onRetry={() => queryClient.invalidateQueries({ queryKey: ['jobs'] })}
            onDelete={() => queryClient.invalidateQueries({ queryKey: ['jobs'] })}
          />
        </div>
      </div>
    </div>
  )
}

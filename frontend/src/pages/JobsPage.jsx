import React, { useState, useMemo } from 'react'
import { Link } from 'react-router-dom'
import { Plus, Search, Layers, Zap, CheckCircle2, AlertCircle } from 'lucide-react'
import { useJobs, useSubmitJob } from '../hooks/useJobs'
import { JobTable } from '../components/jobs/JobTable'

export default function JobsPage() {
  const { data: jobs, isLoading: jobsLoading } = useJobs()
  const { mutate: submit } = useSubmitJob()

  const [filter, setFilter] = useState('all')
  const [search, setSearch] = useState('')

  const handleRetry = (job) => {
    submit({
      image: job.image,
      cpu: job.cpu,
      memory: job.memory,
      gpu: job.gpu,
      timeout_seconds: job.timeout_seconds,
      ...(job.split_by ? { split_by: job.split_by } : {}),
    })
  }

  const counts = useMemo(() => {
    if (!jobs) return { all: 0, active: 0, completed: 0, failed: 0 }
    return {
      all: jobs.length,
      active: jobs.filter((j) =>
        ['running', 'dispatched', 'pending'].includes(j.status)
      ).length,
      completed: jobs.filter((j) => j.status === 'done').length,
      failed: jobs.filter((j) => ['failed', 'expired'].includes(j.status)).length,
    }
  }, [jobs])

  const filteredJobs = useMemo(() => {
    if (!jobs) return []
    return jobs.filter((job) => {
      // Status filter
      if (
        filter === 'active' &&
        !['running', 'dispatched', 'pending'].includes(job.status)
      )
        return false
      if (filter === 'completed' && job.status !== 'done') return false
      if (filter === 'failed' && !['failed', 'expired'].includes(job.status))
        return false

      // Search filter
      if (search.trim()) {
        const query = search.toLowerCase()
        const matchesId = job.id?.toLowerCase().includes(query)
        const matchesImage = job.image?.toLowerCase().includes(query)
        if (!matchesId && !matchesImage) return false
      }

      return true
    })
  }, [jobs, filter, search])

  const tabs = [
    { key: 'all', label: 'All Jobs', count: counts.all, icon: Layers },
    { key: 'active', label: 'Active', count: counts.active, icon: Zap },
    { key: 'completed', label: 'Completed', count: counts.completed, icon: CheckCircle2 },
    { key: 'failed', label: 'Failed', count: counts.failed, icon: AlertCircle },
  ]

  return (
    <div className="space-y-6 pb-12">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-2 border-b border-slate-200/80">
        <div>
          <h1 className="text-xl font-bold text-slate-900 tracking-tight">
            Workload History
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Audit logs and execution records for all campus grid tasks
          </p>
        </div>

        <Link
          to="/submit"
          className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-medium transition-colors shadow-sm self-start sm:self-center"
        >
          <Plus size={14} />
          <span>New Workload</span>
        </Link>
      </div>

      {/* Filter Tabs and Search Bar */}
      <div className="flex flex-col md:flex-row items-stretch md:items-center justify-between gap-3">
        {/* Tabs */}
        <div className="flex items-center gap-1 p-1 rounded-lg bg-slate-100 border border-slate-200 text-xs overflow-x-auto">
          {tabs.map((tab) => {
            const Icon = tab.icon
            const isSelected = filter === tab.key
            return (
              <button
                key={tab.key}
                onClick={() => setFilter(tab.key)}
                className={`flex items-center gap-2 px-3 py-1.5 rounded-md font-medium transition-colors whitespace-nowrap ${isSelected
                    ? 'bg-white text-slate-900 shadow-sm font-semibold'
                    : 'text-slate-600 hover:text-slate-900'
                  }`}
              >
                <Icon size={14} className={isSelected ? 'text-indigo-600' : 'text-slate-400'} />
                <span>{tab.label}</span>
                <span
                  className={`text-[10px] px-1.5 py-0.2 rounded-full font-mono ${isSelected
                      ? 'bg-indigo-50 text-indigo-700'
                      : 'bg-slate-200/70 text-slate-600'
                    }`}
                >
                  {tab.count}
                </span>
              </button>
            )
          })}
        </div>

        {/* Search */}
        <div className="relative w-full md:w-72">
          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            placeholder="Search by job ID or image..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full clean-input rounded-lg pl-9 pr-3.5 py-1.5 text-xs placeholder:text-slate-400"
          />
        </div>
      </div>

      {/* Table Card */}
      <div className="bg-white border border-slate-200/80 rounded-xl overflow-hidden shadow-sm">
        <JobTable
          jobs={filteredJobs}
          loading={jobsLoading}
          onRetry={handleRetry}
        />
      </div>
    </div>
  )
}

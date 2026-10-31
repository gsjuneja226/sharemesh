import React, { useState } from 'react'
import { Link } from 'react-router-dom'
import {
  Download,
  Eye,
  RotateCw,
  Clock,
  Trash2,
  Box,
  Cpu,
  Layers,
} from 'lucide-react'
import StatusBadge from '../ui/StatusBadge'
import { Button, SkeletonRow, EmptyState } from '../ui/index'
import { downloadResults, deleteJob } from '../../api/jobs'
import { useToast } from '../../context/ToastContext'

const ensureUtc = (s) => (s && typeof s === 'string' && !s.endsWith('Z') && !s.includes('+') ? `${s}Z` : s)

function timeAgo(dateStr) {
  if (!dateStr) return 'Just now'
  try {
    const d = new Date(ensureUtc(dateStr))
    if (isNaN(d.getTime())) return 'Just now'
    const diff = Math.max(0, (Date.now() - d.getTime()) / 1000)
    if (diff < 60) return `${Math.round(diff)}s ago`
    if (diff < 3600) return `${Math.round(diff / 60)}m ago`
    if (diff < 86400) return `${Math.round(diff / 3600)}h ago`
    return `${Math.round(diff / 86400)}d ago`
  } catch {
    return 'Just now'
  }
}

function ChunkBar({ chunks, total }) {
  if (!chunks || !total) return null
  const done = chunks.filter((c) => c.status === 'done').length
  const pct = Math.round((done / total) * 100)
  return (
    <div className="flex items-center gap-2 mt-1.5">
      <div className="w-16 h-1.5 bg-slate-150 bg-slate-200 rounded-full overflow-hidden">
        <div
          className="h-full bg-indigo-600 rounded-full transition-all duration-300"
          style={{ width: `${pct}%` }}
        />
      </div>
      <span className="text-[11px] text-slate-500 font-mono">
        {done}/{total}
      </span>
    </div>
  )
}

function DeleteConfirmModal({ jobId, onConfirm, onCancel }) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 backdrop-blur-sm p-4">
      <div className="bg-white border border-slate-200 rounded-xl p-6 w-full max-w-sm mx-auto shadow-xl">
        <div className="w-10 h-10 rounded-full bg-rose-50 text-rose-600 flex items-center justify-center mb-4">
          <Trash2 size={18} />
        </div>
        <h3 className="text-base font-semibold text-slate-900 mb-1">
          Delete Job?
        </h3>
        <p className="text-xs text-slate-500 mb-6 leading-relaxed">
          Job <span className="font-mono font-medium text-slate-800">#{jobId?.slice(0, 8)}</span> will be permanently removed from the cluster history.
        </p>
        <div className="flex justify-end gap-2">
          <Button variant="default" size="sm" onClick={onCancel}>
            Cancel
          </Button>
          <Button variant="danger" size="sm" onClick={onConfirm}>
            Delete Job
          </Button>
        </div>
      </div>
    </div>
  )
}

export function JobRow({ job, onRetry, onDelete }) {
  const { addToast } = useToast()
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [deleting, setDeleting] = useState(false)

  const handleDownload = async () => {
    try {
      addToast('Downloading job artifacts...', 'info')
      await downloadResults(job.id)
      addToast('Download complete', 'success')
    } catch {
      addToast('Download failed or results expired', 'error')
    }
  }

  const handleDelete = async () => {
    setDeleting(true)
    try {
      await deleteJob(job.id)
      addToast('Job record deleted', 'info')
      onDelete?.(job.id)
    } catch {
      addToast('Failed to delete job', 'error')
    } finally {
      setDeleting(false)
      setConfirmDelete(false)
    }
  }

  const shortId = job.id?.slice(0, 8) || 'N/A'
  const isDone = job.status === 'done'
  const isFailed = job.status === 'failed' || job.status === 'expired'

  return (
    <>
      <tr className="border-b border-slate-100 hover:bg-slate-50/70 transition-colors group">
        {/* Job ID & Container / Script info */}
        <td className="px-5 py-3.5">
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded-lg bg-slate-100 text-slate-600 flex items-center justify-center shrink-0">
              <Box size={16} />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <Link
                  to={`/jobs/${job.id}`}
                  className="font-mono text-xs font-semibold text-slate-900 hover:text-indigo-600 transition-colors"
                >
                  #{shortId}
                </Link>
                {job.split_by && (
                  <span className="text-[10px] font-mono px-1.5 py-0.2 rounded bg-indigo-50 text-indigo-700 border border-indigo-200">
                    {job.split_by} shards
                  </span>
                )}
              </div>
              <p
                className="text-[11px] text-slate-500 font-mono truncate max-w-[200px] mt-0.5"
                title={job.image}
              >
                {job.image || 'python:3.11-custom'}
              </p>
            </div>
          </div>
        </td>

        {/* Status */}
        <td className="px-5 py-3.5">
          <div className="flex flex-col items-start">
            <StatusBadge status={job.status} />
            {job.chunks && job.chunks.length > 0 && (
              <ChunkBar chunks={job.chunks} total={job.chunks.length} />
            )}
          </div>
        </td>

        {/* Compute Resource Allocations */}
        <td className="px-5 py-3.5 hidden sm:table-cell">
          <div className="flex items-center gap-1.5 text-xs text-slate-600 font-mono">
            <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-700">
              {job.cpu || 1} CPU
            </span>
            <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-700">
              {job.memory || '2g'} RAM
            </span>
            {job.gpu && (
              <span className="px-2 py-0.5 rounded bg-purple-50 text-purple-700 border border-purple-200 text-[10px] font-medium">
                GPU
              </span>
            )}
          </div>
        </td>

        {/* Dispatched Time */}
        <td className="px-5 py-3.5 text-xs text-slate-500 hidden md:table-cell">
          <div className="flex items-center gap-1.5">
            <Clock size={13} className="text-slate-400" />
            <span>{timeAgo(job.created_at)}</span>
          </div>
        </td>

        {/* Quick Actions */}
        <td className="px-5 py-3.5 text-right">
          <div className="flex items-center justify-end gap-1">
            <Link
              to={`/jobs/${job.id}`}
              className="p-1.5 rounded-md text-slate-400 hover:text-indigo-600 hover:bg-indigo-50 transition-colors"
              title="View Details"
            >
              <Eye size={15} />
            </Link>

            {isDone && (
              <button
                onClick={handleDownload}
                className="p-1.5 rounded-md text-slate-400 hover:text-emerald-700 hover:bg-emerald-50 transition-colors"
                title="Download Results"
              >
                <Download size={15} />
              </button>
            )}

            {isFailed && onRetry && (
              <button
                onClick={() => onRetry(job)}
                className="p-1.5 rounded-md text-slate-400 hover:text-amber-700 hover:bg-amber-50 transition-colors"
                title="Retry Job"
              >
                <RotateCw size={15} />
              </button>
            )}

            <button
              onClick={() => setConfirmDelete(true)}
              disabled={deleting}
              className="p-1.5 rounded-md text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition-colors"
              title="Delete Record"
            >
              <Trash2 size={15} />
            </button>
          </div>
        </td>
      </tr>

      {confirmDelete && (
        <DeleteConfirmModal
          jobId={job.id}
          onConfirm={handleDelete}
          onCancel={() => setConfirmDelete(false)}
        />
      )}
    </>
  )
}

export function JobTable({ jobs, loading, onRetry, onDelete }) {
  if (loading) {
    return (
      <div className="w-full overflow-x-auto">
        <table className="w-full text-left">
          <tbody>
            {Array.from({ length: 4 }).map((_, i) => (
              <SkeletonRow key={i} cols={5} />
            ))}
          </tbody>
        </table>
      </div>
    )
  }

  if (!jobs || jobs.length === 0) {
    return (
      <EmptyState
        icon={<Box size={24} />}
        title="No Workloads Found"
        description="Dispatch a computational job to view execution history and live telemetry."
        action={
          <Link
            to="/submit"
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-indigo-600 text-white text-xs font-medium hover:bg-indigo-700 transition-colors shadow-sm"
          >
            Submit First Job
          </Link>
        }
      />
    )
  }

  return (
    <div className="w-full overflow-x-auto">
      <table className="w-full text-left text-xs">
        <thead className="bg-slate-50 border-b border-slate-200/80 text-slate-500 font-medium">
          <tr>
            <th className="px-5 py-3 font-medium">Workload ID / Runtime</th>
            <th className="px-5 py-3 font-medium">Status</th>
            <th className="px-5 py-3 font-medium hidden sm:table-cell">Resources</th>
            <th className="px-5 py-3 font-medium hidden md:table-cell">Created</th>
            <th className="px-5 py-3 text-right font-medium">Actions</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100 bg-white">
          {jobs.map((job) => (
            <JobRow
              key={job.id}
              job={job}
              onRetry={onRetry}
              onDelete={onDelete}
            />
          ))}
        </tbody>
      </table>
    </div>
  )
}

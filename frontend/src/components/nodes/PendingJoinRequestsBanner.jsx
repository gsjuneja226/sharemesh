import React, { useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { getPendingJoinRequests, approveJoinRequest, rejectJoinRequest } from '../../api/nodes'
import { Laptop, Cpu, ShieldCheck, Check, X, Loader2 } from 'lucide-react'
import { useToast } from '../../context/ToastContext'

export default function PendingJoinRequestsBanner() {
  const queryClient = useQueryClient()
  const { addToast } = useToast()
  const [processingId, setProcessingId] = useState(null)

  // Poll for join requests every 2.5 seconds
  const { data: requests = [] } = useQuery({
    queryKey: ['join-requests'],
    queryFn: getPendingJoinRequests,
    refetchInterval: 2500,
    refetchIntervalInBackground: true,
  })

  const approveMutation = useMutation({
    mutationFn: (requestId) => approveJoinRequest(requestId),
    onSuccess: (_, requestId) => {
      addToast('Worker laptop approved and integrated into the grid!', 'success')
      queryClient.invalidateQueries({ queryKey: ['join-requests'] })
      queryClient.invalidateQueries({ queryKey: ['nodes'] })
      setProcessingId(null)
    },
    onError: (err) => {
      addToast(`Approval failed: ${err.message}`, 'error')
      setProcessingId(null)
    },
  })

  const rejectMutation = useMutation({
    mutationFn: (requestId) => rejectJoinRequest(requestId),
    onSuccess: () => {
      addToast('Connection request declined.', 'info')
      queryClient.invalidateQueries({ queryKey: ['join-requests'] })
      setProcessingId(null)
    },
  })

  if (!requests || requests.length === 0) return null

  return (
    <div className="mb-6 space-y-3">
      {requests.map((req) => (
        <div
          key={req.request_id}
          className="relative overflow-hidden rounded-xl border border-amber-300 bg-gradient-to-r from-amber-50 via-amber-50/80 to-white p-4 shadow-sm transition-all"
        >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            {/* Left: Device Info */}
            <div className="flex items-start sm:items-center gap-3.5">
              <div className="relative flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-amber-500 text-white shadow-sm">
                <Laptop size={20} />
                <span className="absolute -top-1 -right-1 flex h-3 w-3">
                  <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-amber-400 opacity-75"></span>
                  <span className="relative inline-flex rounded-full h-3 w-3 bg-amber-600"></span>
                </span>
              </div>

              <div>
                <div className="flex items-center gap-2">
                  <h4 className="text-sm font-bold text-slate-900">
                    New Worker Device Requesting Access
                  </h4>
                  <span className="rounded-md bg-amber-100 px-2 py-0.5 text-[10px] font-semibold text-amber-800 uppercase tracking-wide">
                    Waiting Approval
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 mt-1 text-xs text-slate-600">
                  <span className="font-mono font-medium text-slate-900">
                    {req.hostname || 'Anonymous Laptop'}
                  </span>
                  <span>•</span>
                  <span>{req.total_cpu || 1} CPU Cores</span>
                  <span>•</span>
                  <span>{Math.round((req.total_ram_mb || 0) / 1024)} GB RAM</span>
                  {req.has_gpu && (
                    <>
                      <span>•</span>
                      <span className="text-indigo-600 font-medium">
                        GPU: {req.gpu_model || 'NVIDIA'}
                      </span>
                    </>
                  )}
                </div>
              </div>
            </div>

            {/* Right: Approve / Decline Buttons */}
            <div className="flex items-center gap-2 self-end sm:self-center shrink-0">
              <button
                type="button"
                disabled={processingId === req.request_id}
                onClick={() => {
                  setProcessingId(req.request_id)
                  rejectMutation.mutate(req.request_id)
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-medium transition-colors shadow-sm disabled:opacity-50"
              >
                <X size={14} className="text-slate-400" />
                <span>Decline</span>
              </button>

              <button
                type="button"
                disabled={processingId === req.request_id}
                onClick={() => {
                  setProcessingId(req.request_id)
                  approveMutation.mutate(req.request_id)
                }}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold transition-colors shadow-sm disabled:opacity-50"
              >
                {processingId === req.request_id ? (
                  <Loader2 size={14} className="animate-spin" />
                ) : (
                  <Check size={14} />
                )}
                <span>Approve Node</span>
              </button>
            </div>
          </div>
        </div>
      ))}
    </div>
  )
}

import React from 'react'
import JobSubmitForm from '../components/jobs/JobSubmitForm'
import { ShieldCheck } from 'lucide-react'

export default function SubmitJobPage() {
  return (
    <div className="space-y-6 max-w-5xl mx-auto pb-12">
      {/* Page Header */}
      <div className="pb-4 border-b border-slate-200/80 flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900 tracking-tight">
            Submit Workload
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Deploy a Python script or container to run across distributed campus worker laptops
          </p>
        </div>

        <div className="flex items-center gap-2 self-start md:self-center">
          <div className="px-3 py-1 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-800 flex items-center gap-1.5 text-xs font-medium">
            <ShieldCheck size={14} className="text-emerald-600" />
            <span>Sandboxed Execution</span>
          </div>
        </div>
      </div>

      {/* Main Submission Form */}
      <JobSubmitForm />
    </div>
  )
}

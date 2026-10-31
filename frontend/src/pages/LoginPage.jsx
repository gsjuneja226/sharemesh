import React, { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Cpu, Laptop, ArrowRight, ShieldCheck } from 'lucide-react'
import { useAuth } from '../context/AuthContext'
import { mockLogin } from '../api/auth'
import { Spinner } from '../components/ui/index'

export default function LoginPage() {
  const [loading, setLoading] = useState(null)
  const [error, setError] = useState('')
  const { login } = useAuth()
  const navigate = useNavigate()

  const handleLogin = async (role) => {
    setLoading(role)
    setError('')
    try {
      const email = role === 'submitter' ? 'student@campus.edu' : 'node@campus.edu'
      const { access_token: token, user } = await mockLogin(email, role)
      login(token, user)
      navigate('/dashboard')
    } catch (err) {
      setError(err.message || 'Login failed')
    } finally {
      setLoading(null)
    }
  }

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col items-center justify-center p-6 select-none font-sans">
      <div className="w-full max-w-md space-y-6">
        {/* Brand Header */}
        <div className="text-center space-y-3">
          <img
            src="/logo.png"
            alt="ShareMesh"
            className="w-16 h-16 rounded-2xl mx-auto shadow-md object-cover border border-slate-200/90 p-0.5 bg-white transition-transform hover:scale-105 duration-200"
          />
          <div>
            <h1 className="text-2xl font-bold text-slate-900 tracking-tight">
              ShareMesh
            </h1>
            <p className="text-xs text-slate-500 max-w-sm mx-auto mt-1">
              Distributed supercomputing grid harnessing spare compute power across your organisation
            </p>
          </div>
        </div>

        {/* Main Card */}
        <div className="bg-white border border-slate-200/90 rounded-2xl p-6 shadow-sm space-y-4">
          <div className="text-xs font-semibold text-slate-700 uppercase tracking-wider mb-2">
            Select Access Role
          </div>

          {error && (
            <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-xs">
              {error}
            </div>
          )}

          {/* Role 1: Researcher / Submitter */}
          <button
            onClick={() => handleLogin('submitter')}
            disabled={loading !== null}
            className="w-full text-left p-4 rounded-xl border border-slate-200 hover:border-indigo-400 hover:bg-slate-50 transition-all group relative flex items-center justify-between"
          >
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-lg bg-indigo-50 text-indigo-600 flex items-center justify-center group-hover:scale-105 transition-transform">
                <Cpu size={18} />
              </div>
              <div>
                <h3 className="text-sm font-semibold text-slate-900 group-hover:text-indigo-600 transition-colors">
                  Job Submitter
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Submit Python scripts and ML containers to the grid
                </p>
              </div>
            </div>

            {loading === 'submitter' ? (
              <Spinner size="sm" />
            ) : (
              <ArrowRight size={16} className="text-slate-400 group-hover:text-indigo-600 transition-colors" />
            )}
          </button>

          {/* Role 2: Worker Node */}
          <button
            onClick={() => handleLogin('node')}
            disabled={loading !== null}
            className="w-full text-left p-4 rounded-xl border border-slate-200 hover:border-indigo-400 hover:bg-slate-50 transition-all group relative flex items-center justify-between"
          >
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-lg bg-emerald-50 text-emerald-600 flex items-center justify-center group-hover:scale-105 transition-transform">
                <Laptop size={18} />
              </div>
              <div>
                <h3 className="text-sm font-semibold text-slate-900 group-hover:text-emerald-700 transition-colors">
                  Worker Node
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Contribute laptop CPU & RAM to campus research
                </p>
              </div>
            </div>

            {loading === 'node' ? (
              <Spinner size="sm" />
            ) : (
              <ArrowRight size={16} className="text-slate-400 group-hover:text-emerald-700 transition-colors" />
            )}
          </button>
        </div>

        {/* Security Footer */}
        <div className="flex items-center justify-center gap-2 text-xs text-slate-400">
          <ShieldCheck size={14} className="text-emerald-600" />
          <span>Zero-trust isolated Docker sandboxes</span>
        </div>
      </div>
    </div>
  )
}


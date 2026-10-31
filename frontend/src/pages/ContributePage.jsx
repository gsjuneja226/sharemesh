import React, { useState } from 'react'
import {
  CodeBlock,
  Badge,
  Button,
  CopyButton,
} from '../components/ui/index'
import { useAuth } from '../context/AuthContext'
import {
  Laptop,
  Terminal,
  ShieldCheck,
  Zap,
  Lock,
  Cpu,
} from 'lucide-react'

export default function ContributePage() {
  const { token } = useAuth()
  const [platform, setPlatform] = useState('windows')

  const installCommand =
    platform === 'windows'
      ? `# ── Quick Launch (Recommended) ──
# 1. Double-click: start-worker.bat
# 2. Paste your token into the desktop GUI and click 'Start Sharing Compute'!

# ── Or via Terminal ──
cd agent
pip install -r requirements.txt
python gui_agent.py`
      : `# 1. Clone ShareMesh Repository
git clone https://github.com/sharemesh-org/sharemesh.git && cd sharemesh/agent

# 2. Install dependencies
pip3 install -r requirements.txt

# 3. Launch GUI (or daemon)
python3 gui_agent.py`

  return (
    <div className="space-y-6 max-w-4xl mx-auto pb-12">
      {/* Header */}
      <div className="pb-4 border-b border-slate-200/80">
        <h1 className="text-xl font-bold text-slate-900 tracking-tight">
          Contribute Compute Power
        </h1>
        <p className="text-xs text-slate-500 mt-0.5">
          Run a background worker daemon to share idle CPU/RAM cycles with campus researchers
        </p>
      </div>

      {/* Safety & Sandbox Callout */}
      <div className="bg-indigo-50/60 border border-indigo-200/80 rounded-xl p-4 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-lg bg-indigo-600 text-white flex items-center justify-center shrink-0">
            <ShieldCheck size={18} />
          </div>
          <div>
            <h3 className="text-xs font-semibold text-indigo-950">
              Zero-Trust Docker Sandbox
            </h3>
            <p className="text-xs text-indigo-800/80">
              Jobs run inside unprivileged Linux containers with strictly restricted filesystem access.
            </p>
          </div>
        </div>
        <span className="text-[11px] font-medium px-2.5 py-1 rounded-md bg-white border border-indigo-200 text-indigo-700 whitespace-nowrap">
          Continuous Compute Ready
        </span>
      </div>



      {/* Installation Snippet */}
      <div className="bg-white rounded-xl border border-slate-200 shadow-sm p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-100">
          <div className="flex items-center gap-2">
            <Terminal size={16} className="text-indigo-600" />
            <h2 className="text-sm font-semibold text-slate-900">
              Run Worker Daemon
            </h2>
          </div>

          {/* OS Switcher */}
          <div className="flex items-center rounded-lg border border-slate-200 p-0.5 bg-slate-50 text-xs">
            {['windows', 'macos', 'linux'].map((os) => (
              <button
                key={os}
                onClick={() => setPlatform(os)}
                className={`px-3 py-1 rounded-md font-medium uppercase transition-colors ${platform === os
                    ? 'bg-white text-indigo-600 shadow-sm font-semibold'
                    : 'text-slate-600 hover:text-slate-900'
                  }`}
              >
                {os}
              </button>
            ))}
          </div>
        </div>

        <CodeBlock code={installCommand} language="bash" />
      </div>

      {/* Security Guarantees Deck */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-white rounded-xl p-4 border border-slate-200 shadow-sm">
          <div className="w-8 h-8 rounded-lg bg-emerald-50 text-emerald-700 flex items-center justify-center mb-2">
            <Lock size={15} />
          </div>
          <h4 className="text-xs font-semibold text-slate-900">Non-Root Isolation</h4>
          <p className="text-[11px] text-slate-500 mt-1 leading-relaxed">
            Every task is containerized without host root privileges or local network access.
          </p>
        </div>

        <div className="bg-white rounded-xl p-4 border border-slate-200 shadow-sm">
          <div className="w-8 h-8 rounded-lg bg-indigo-50 text-indigo-700 flex items-center justify-center mb-2">
            <Cpu size={15} />
          </div>
          <h4 className="text-xs font-semibold text-slate-900">Priority Backoff</h4>
          <p className="text-[11px] text-slate-500 mt-1 leading-relaxed">
            If you open a browser or compile code, the daemon immediately backs off CPU.
          </p>
        </div>

        <div className="bg-white rounded-xl p-4 border border-slate-200 shadow-sm">
          <div className="w-8 h-8 rounded-lg bg-blue-50 text-blue-700 flex items-center justify-center mb-2">
            <Zap size={15} />
          </div>
          <h4 className="text-xs font-semibold text-slate-900">Instant Unlink</h4>
          <p className="text-[11px] text-slate-500 mt-1 leading-relaxed">
            Stop the daemon anytime with Ctrl+C. No traces or persistent files remain.
          </p>
        </div>
      </div>
    </div>
  )
}

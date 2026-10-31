import React, { useState, useRef } from 'react'
import {
  FileCode,
  Box,
  Cpu,
  Settings,
  ChevronRight,
  ShieldCheck,
  CheckCircle2,
  UploadCloud,
  Code2,
  Sparkles,
  X,
  Layers,
  Zap,
  Check,
} from 'lucide-react'
import { Button, CodeBlock, Badge, Spinner } from '../ui/index'
import { useSubmitJob } from '../../hooks/useJobs'

const SAMPLE_SCRIPT = `# ShareMesh Distributed Compute Workload
import os
import time

print("[ShareMesh] Workload launched inside secure worker sandbox...")
time.sleep(1)

# Read distributed sharding parameters
chunk_idx = os.environ.get("CHUNK_INDEX", "0")
chunk_total = os.environ.get("CHUNK_TOTAL", "1")
print(f"[ShareMesh] Computing shard {chunk_idx} of {chunk_total}")

# Simulated mathematical computation
data = [x ** 2 for x in range(25000)]
total = sum(data)
print(f"[ShareMesh] Processed {len(data)} calculations. Total: {total}")

# Automatic artifact collection from /job/output
os.makedirs("/job/output", exist_ok=True)
with open("/job/output/results.txt", "w") as f:
    f.write(f"Shard {chunk_idx} successfully completed.\\nAggregate Sum: {total}\\n")

print("[ShareMesh] Execution complete. Results persisted to /job/output/results.txt")
`

const SPLIT_VARS_TEMPLATE = `# Distributed Sharding Environment Variables
import os
start = int(os.environ.get("CHUNK_START", 0))
end   = int(os.environ.get("CHUNK_END", 100000))
idx   = int(os.environ.get("CHUNK_INDEX", 0))
total = int(os.environ.get("CHUNK_TOTAL", 1))`

export default function JobSubmitForm() {
  const { mutate: submit, isPending } = useSubmitJob()
  const fileInputRef = useRef(null)

  // Mode Selection: 'script' vs 'docker'
  const [mode, setMode] = useState('script')

  // Script Mode State
  const [scriptName, setScriptName] = useState('script.py')
  const [scriptContent, setScriptContent] = useState('')
  const baseImage = 'python:3.11-slim'

  // Docker Mode State
  const [image, setImage] = useState('')

  // Resources
  const [cpu, setCpu] = useState(1)
  const [memory, setMemory] = useState('2g')
  const [gpu, setGpu] = useState(false)
  const [timeout, setTimeoutVal] = useState(3600)
  const [numChunks, setNumChunks] = useState(4)
  const [strategy, setStrategy] = useState('distributed')
  const [advOpen, setAdvOpen] = useState(false)
  const [splitEnabled, setSplitEnabled] = useState(false)
  const [preset, setPreset] = useState(0)

  const presets = [
    { name: 'Light', cpu: 1, mem: '2g', desc: 'Standard scripts, 4GB laptops' },
    { name: 'Standard', cpu: 2, mem: '4g', desc: 'Data analytics, 8GB laptops' },
    { name: 'Heavy', cpu: 4, mem: '8g', desc: 'Deep learning & large models' },
  ]

  const handleFileChange = (file) => {
    if (!file) return
    setScriptName(file.name)
    const reader = new FileReader()
    reader.onload = (e) => {
      setScriptContent(e.target.result || '')
    }
    reader.readAsText(file)
  }

  const handleDrop = (e) => {
    e.preventDefault()
    const file = e.dataTransfer?.files?.[0]
    if (file) handleFileChange(file)
  }

  const handlePresetSelect = (p, idx) => {
    setCpu(p.cpu)
    setMemory(p.mem)
    setPreset(idx)
  }

  const loadSampleScript = () => {
    setScriptName('sample_job.py')
    setScriptContent(SAMPLE_SCRIPT)
  }

  const clearScript = () => {
    setScriptContent('')
    setScriptName('script.py')
    if (fileInputRef.current) fileInputRef.current.value = ''
  }

  const handleSubmit = (e) => {
    e.preventDefault()
    const targetImage = mode === 'script' ? (baseImage || 'python:3.11-slim') : image.trim()

    if (mode === 'script' && !scriptContent.trim()) {
      alert('Please upload or write a Python script first!')
      return
    }
    if (mode === 'docker' && !targetImage) {
      alert('Please enter a Docker container image name!')
      return
    }

    const payload = {
      image: targetImage,
      cpu,
      memory,
      gpu,
      timeout_seconds: timeout,
    }

    if (mode === 'script') {
      payload.script_content = scriptContent
      payload.script_name = scriptName || 'script.py'
    }

    if (splitEnabled) {
      payload.split_by = { strategy, num_chunks: numChunks }
    }

    submit(payload)
  }

  const isSubmitDisabled = isPending || (mode === 'script' ? !scriptContent.trim() : !image.trim())

  return (
    <form onSubmit={handleSubmit} className="grid grid-cols-1 lg:grid-cols-[1fr_360px] gap-8">
      <div className="space-y-6">
        {/* Mode Switcher Tabs */}
        <div className="p-1 rounded-xl bg-slate-100 border border-slate-200 flex gap-1">
          <button
            type="button"
            onClick={() => setMode('script')}
            className={`flex-1 flex items-center justify-center gap-2 py-2.5 rounded-lg text-xs font-semibold transition-all ${mode === 'script'
              ? 'bg-white text-slate-900 shadow-sm'
              : 'text-slate-600 hover:text-slate-900'
              }`}
          >
            <FileCode size={16} className={mode === 'script' ? 'text-indigo-600' : 'text-slate-400'} />
            <span>Upload Python Script</span>
          </button>
          <button
            type="button"
            onClick={() => setMode('docker')}
            className={`flex-1 flex items-center justify-center gap-2 py-2.5 rounded-lg text-xs font-semibold transition-all ${mode === 'docker'
              ? 'bg-white text-slate-900 shadow-sm'
              : 'text-slate-600 hover:text-slate-900'
              }`}
          >
            <Box size={16} className={mode === 'docker' ? 'text-indigo-600' : 'text-slate-400'} />
            <span>Custom Container Image</span>
          </button>
        </div>

        {/* MODE A: Script Upload */}
        {mode === 'script' && (
          <div className="space-y-5">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-xs font-semibold text-slate-900 uppercase tracking-wider">
                  Script Upload
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Code will execute securely inside an isolated sandbox on worker laptops.
                </p>
              </div>
              <button
                type="button"
                onClick={loadSampleScript}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 rounded-lg text-xs font-medium transition-colors"
              >
                <Sparkles size={13} />
                <span>Load Sample Script</span>
              </button>
            </div>

            {/* Drag & Drop Upload Zone */}
            <div
              onDragOver={(e) => e.preventDefault()}
              onDrop={handleDrop}
              onClick={() => fileInputRef.current?.click()}
              className="border-2 border-dashed border-slate-200 hover:border-indigo-400 bg-white hover:bg-slate-50/50 rounded-xl p-8 text-center cursor-pointer transition-colors group"
            >
              <input
                type="file"
                ref={fileInputRef}
                onChange={(e) => handleFileChange(e.target.files?.[0])}
                accept=".py,.sh,.txt,.csv"
                className="hidden"
              />
              <div className="w-10 h-10 mx-auto rounded-lg bg-indigo-50 text-indigo-600 flex items-center justify-center mb-2">
                <UploadCloud size={20} />
              </div>
              <p className="text-sm font-medium text-slate-800">
                Click to browse or drop your <span className="font-mono text-indigo-600 font-semibold">.py</span> script here
              </p>
              <p className="text-xs text-slate-400 mt-1">
                Supports standalone Python files and automated tasks
              </p>
            </div>

            {/* Script Editor / Code Preview */}
            {scriptContent && (
              <div className="bg-white rounded-xl p-4 border border-slate-200 space-y-3 shadow-sm">
                <div className="flex items-center justify-between pb-3 border-b border-slate-100">
                  <div className="flex items-center gap-2">
                    <Code2 size={16} className="text-indigo-600" />
                    <input
                      type="text"
                      value={scriptName}
                      onChange={(e) => setScriptName(e.target.value)}
                      className="font-mono text-xs font-semibold text-slate-800 bg-slate-50 px-2.5 py-1 rounded-md border border-slate-200 focus:outline-none focus:ring-1 focus:ring-indigo-500"
                    />
                    <span className="text-[11px] text-slate-400 font-mono">
                      ({scriptContent.split('\n').length} lines)
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={clearScript}
                    className="p-1 text-slate-400 hover:text-rose-600 rounded-md hover:bg-rose-50 transition-colors"
                    title="Clear Script"
                  >
                    <X size={15} />
                  </button>
                </div>

                <textarea
                  value={scriptContent}
                  onChange={(e) => setScriptContent(e.target.value)}
                  rows={9}
                  className="w-full bg-slate-900 text-slate-200 rounded-lg p-3.5 font-mono text-xs leading-relaxed focus:outline-none focus:ring-2 focus:ring-indigo-500/20 border border-slate-800 resize-y"
                  placeholder="# Write or paste Python code here..."
                />

                <div className="flex items-center gap-2 text-xs text-slate-500">
                  <ShieldCheck size={14} className="text-emerald-600 shrink-0" />
                  <span>
                    Output artifacts saved in <code className="font-semibold text-slate-800 font-mono">/job/output/</code> are collected upon completion.
                  </span>
                </div>
              </div>
            )}

          </div>
        )}

        {/* MODE B: Docker Image */}
        {mode === 'docker' && (
          <div className="space-y-3 bg-white p-5 rounded-xl border border-slate-200 shadow-sm">
            <label className="block text-xs font-semibold uppercase tracking-wider text-slate-700">
              Container Image (Docker Hub / Registry)
            </label>
            <div className="relative">
              <Box size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                placeholder="e.g. python:3.11-slim or sharemesh/sharemesh-pytorch-job:latest"
                value={image}
                onChange={(e) => setImage(e.target.value)}
                className="w-full clean-input rounded-lg pl-10 pr-3.5 py-2.5 text-xs font-mono"
              />
            </div>
            <p className="text-xs text-slate-500">
              Worker daemons will pull and run this container image inside a lightweight Docker bridge.
            </p>
          </div>
        )}

        {/* Resource Profile Selection */}
        <div className="space-y-3 pt-2">
          <label className="block text-xs font-semibold uppercase tracking-wider text-slate-600">
            Hardware Allocation
          </label>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            {presets.map((p, i) => (
              <button
                key={p.name}
                type="button"
                onClick={() => handlePresetSelect(p, i)}
                className={`p-3.5 rounded-xl border text-left transition-all ${preset === i
                  ? 'border-indigo-600 bg-indigo-50/50 shadow-sm'
                  : 'border-slate-200 bg-white hover:border-slate-300'
                  }`}
              >
                <div className="flex items-center justify-between mb-1">
                  <span className={`text-xs font-semibold ${preset === i ? 'text-indigo-900' : 'text-slate-800'}`}>
                    {p.name}
                  </span>
                  {preset === i && <Check size={14} className="text-indigo-600" />}
                </div>
                <p className="text-xs font-mono font-medium text-indigo-700 mb-1">
                  {p.cpu} CPU &bull; {p.mem} RAM
                </p>
                <p className="text-[11px] text-slate-500">{p.desc}</p>
              </button>
            ))}
          </div>
        </div>

        {/* Distributed Sharding Toggle */}
        <div className="bg-white rounded-xl p-5 border border-slate-200 shadow-sm space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
                <Layers size={16} className="text-indigo-600" />
                <span>Distributed Parallel Sharding</span>
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Partition job into parallel shards executed across multiple student laptops.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setSplitEnabled(!splitEnabled)}
              className={`w-11 h-6 relative rounded-full transition-colors ${splitEnabled ? 'bg-indigo-600' : 'bg-slate-200'
                }`}
            >
              <span
                className={`absolute top-0.5 left-0.5 w-5 h-5 rounded-full bg-white shadow-sm transition-transform ${splitEnabled ? 'translate-x-5' : 'translate-x-0'
                  }`}
              />
            </button>
          </div>

          {splitEnabled && (
            <div className="space-y-4 pt-4 border-t border-slate-100">
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-2">
                  Parallel Shard Count ({numChunks} Worker Nodes)
                </label>
                <div className="grid grid-cols-4 gap-2">
                  {[2, 4, 8, 16].map((n) => (
                    <button
                      key={n}
                      type="button"
                      onClick={() => setNumChunks(n)}
                      className={`py-2 rounded-lg font-mono text-xs font-medium transition-colors border ${numChunks === n
                        ? 'bg-indigo-50 text-indigo-700 border-indigo-300 font-semibold'
                        : 'bg-white text-slate-600 border-slate-200 hover:border-slate-300'
                        }`}
                    >
                      {n} Shards
                    </button>
                  ))}
                </div>
              </div>

              {/* Shard Visualizer Preview */}
              <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200">
                <div className="flex items-center justify-between text-xs text-slate-500 mb-2 font-medium">
                  <span>Estimated Speedup</span>
                  <span className="text-emerald-700 font-semibold font-mono">~{(numChunks * 0.9).toFixed(1)}x Faster</span>
                </div>
                <div className="grid grid-cols-8 gap-1.5">
                  {Array.from({ length: numChunks }).map((_, i) => (
                    <div
                      key={i}
                      className="h-6 rounded bg-indigo-100 border border-indigo-200 flex items-center justify-center text-[10px] font-mono text-indigo-700 font-medium"
                    >
                      #{i + 1}
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Advanced Options Dropdown */}
        <div className="bg-white rounded-xl border border-slate-200 overflow-hidden shadow-sm">
          <button
            type="button"
            onClick={() => setAdvOpen(!advOpen)}
            className="w-full flex items-center justify-between p-4 hover:bg-slate-50 transition-colors"
          >
            <div className="flex items-center gap-2">
              <Settings size={15} className="text-slate-400" />
              <span className="text-xs font-semibold text-slate-700 uppercase tracking-wider">
                Advanced Execution Settings
              </span>
            </div>
            <span className="text-xs text-indigo-600 font-medium">
              {advOpen ? 'Hide' : 'Expand'}
            </span>
          </button>

          {advOpen && (
            <div className="p-4 border-t border-slate-100 grid grid-cols-1 sm:grid-cols-2 gap-4 bg-slate-50/50">
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1.5">
                  Timeout TTL (Seconds)
                </label>
                <input
                  type="number"
                  value={timeout}
                  onChange={(e) => setTimeoutVal(Number(e.target.value))}
                  className="w-full clean-input rounded-lg px-3 py-2 text-xs font-mono"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1.5">
                  GPU Acceleration
                </label>
                <button
                  type="button"
                  onClick={() => setGpu(!gpu)}
                  className={`w-full py-2 px-3 rounded-lg text-xs border transition-colors flex items-center justify-between ${gpu
                    ? 'bg-purple-50 text-purple-700 border-purple-300 font-medium'
                    : 'bg-white text-slate-600 border-slate-200'
                    }`}
                >
                  <span>Request Dedicated GPU</span>
                  {gpu && <Check size={14} className="text-purple-600" />}
                </button>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Right Column: Execution Summary & Submit CTA */}
      <div className="space-y-5 lg:sticky lg:top-24 self-start">
        <div className="bg-white rounded-xl p-5 border border-slate-200 shadow-sm space-y-5">
          <div className="flex items-center gap-2 pb-3 border-b border-slate-100">
            <Zap size={16} className="text-indigo-600" />
            <h3 className="text-xs font-semibold text-slate-900 uppercase tracking-wider">
              Dispatch Summary
            </h3>
          </div>

          <div className="space-y-3 text-xs">
            {[
              mode === 'script' ? 'Zero-trust script containerization' : 'Docker image resolution',
              'Worker load balancer node assignment',
              splitEnabled ? `Distributed execution across ${numChunks} nodes` : 'Single node container execution',
              'Automatic result download from /job/output',
            ].map((step, idx) => (
              <div key={idx} className="flex items-start gap-2.5">
                <span className="w-4 h-4 rounded-full bg-indigo-50 border border-indigo-200 text-indigo-700 flex items-center justify-center text-[10px] font-mono font-semibold shrink-0 mt-0.5">
                  {idx + 1}
                </span>
                <p className="text-slate-600 leading-relaxed">{step}</p>
              </div>
            ))}
          </div>

          <div className="pt-3 border-t border-slate-100 space-y-2 text-xs">
            <div className="flex justify-between">
              <span className="text-slate-500">Runtime</span>
              <span className="font-semibold text-slate-800">
                {mode === 'script' ? 'Python Script' : 'Custom Image'}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">Allocation</span>
              <span className="font-medium text-slate-800 font-mono">
                {cpu} CPU &bull; {memory} RAM
              </span>
            </div>
            {splitEnabled && (
              <div className="flex justify-between">
                <span className="text-slate-500">Parallel</span>
                <span className="font-medium text-emerald-700 font-mono">
                  {numChunks} Shards
                </span>
              </div>
            )}
          </div>

          <Button
            type="submit"
            variant="primary"
            disabled={isSubmitDisabled}
            className="w-full py-2.5 text-xs font-semibold shadow-sm"
          >
            {isPending ? (
              <span className="flex items-center gap-2">
                <Spinner size="sm" />
                <span>Submitting to Cluster...</span>
              </span>
            ) : (
              <span className="flex items-center gap-2">
                <span>Dispatch Workload</span>
                <ChevronRight size={15} />
              </span>
            )}
          </Button>
        </div>

        {/* Shard Template Preview */}
        {splitEnabled && (
          <div className="space-y-2">
            <span className="text-[11px] text-slate-500 uppercase tracking-wider font-medium">
              Distributed Environment Variables
            </span>
            <CodeBlock code={SPLIT_VARS_TEMPLATE} language="python" />
          </div>
        )}
      </div>
    </form>
  )
}

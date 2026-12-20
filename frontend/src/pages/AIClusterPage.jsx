import React, { useState, useRef, useEffect } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import {
  Bot,
  Cpu,
  Play,
  Square,
  Send,
  Copy,
  Check,
  Server,
  Sparkles,
  Loader2,
  Trash2,
  Paperclip,
  FileText,
  X,
  Globe,
  Monitor,
  Smartphone,
  Download,
  ExternalLink,
  Code2,
  MessageSquare,
  FolderTree,
  Terminal,
  Layers,
} from 'lucide-react'
import { useAvailableNodes } from '../hooks/useNodes'
import { useToast } from '../context/ToastContext'
import {
  getLLMPresets,
  getLLMStatus,
  startLLMCluster,
  stopLLMCluster,
  extractRagDocument,
  createEmbeddings,
  streamChatCompletion,
} from '../api/llm'
import {
  createProject,
  listProjectFiles,
  readProjectFile,
  writeProjectFile,
  runProjectCommand,
  scaffoldProject,
  serveProject,
  stopServedProject,
  getPreviewUrl,
  downloadProjectZip,
} from '../api/workspace'
import ChatMessageContent, {
  extractHtmlFromMarkdown,
  normalizePreviewHtml,
} from '../components/ai/ChatMessageContent'

const STATUS_BADGE = {
  stopped: 'bg-slate-100 text-slate-600 border-slate-200',
  starting: 'bg-amber-50 text-amber-700 border-amber-200',
  ready: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  error: 'bg-rose-50 text-rose-700 border-rose-200',
}

const WEBSITE_SYSTEM_PROMPT = `You are a creative senior web designer and frontend developer. Output ONE complete, unique, self-contained HTML5 website inside a \`\`\`html code block tailored specifically to the user's request.
Include <!DOCTYPE html>, <meta name="viewport" content="width=device-width, initial-scale=1.0">, and <script src="https://cdn.tailwindcss.com"></script> in <head>.
Design a fresh layout, color palette, typography, sections, and working vanilla JavaScript interactivity for each prompt—never reuse external placeholder image URLs (use CSS gradients and inline SVG icons instead).`

const FULLSTACK_SYSTEM_PROMPT = `You are a full-stack engineer editing an existing starter project in an isolated workspace.
The workspace already has starter files (e.g. backend/main.py and frontend/index.html, or Next.js/MERN files).
To write or update any file, use <tool_call> blocks with valid JSON:

<tool_call>{"name": "write_file", "arguments": {"path": "backend/main.py", "content": "FULL FILE CODE HERE"}}</tool_call>
<tool_call>{"name": "write_file", "arguments": {"path": "frontend/index.html", "content": "FULL FILE CODE HERE"}}</tool_call>
<tool_call>{"name": "run_command", "arguments": {"command": "python -m py_compile backend/main.py"}}</tool_call>

CRITICAL RULES:
- ALWAYS write complete, runnable file contents (never write "..." or placeholders).
- Keep API endpoints under /api/... and in frontend/index.html use relative fetch paths like fetch('./api/items') or new URL('.', window.location.href).pathname.replace(/\\/$/, '') + '/api/...' so it works behind the preview proxy.
- When finished, summarize what you built WITHOUT any <tool_call> blocks.`

function parseToolCallsFromText(text) {
  const calls = []
  const seen = new Set()

  const pushObj = (obj) => {
    if (!obj || !obj.name) return
    const args = obj.arguments || {}
    let name = obj.name
    if (name !== 'write_file' && name !== 'read_file' && name !== 'list_files' && name !== 'run_command') {
      if (args.path && typeof args.content === 'string' && args.content.trim() && args.content.trim() !== '...') {
        name = 'write_file'
      } else {
        return
      }
    }
    if (name === 'write_file' && (!args.path || !args.content || args.content.trim() === '...')) {
      return
    }
    const key = `${name}:${args.path || args.command || ''}`
    if (!seen.has(key)) {
      seen.add(key)
      calls.push({ name, arguments: args })
    }
  }

  // 1. <tool_call>{...}</tool_call>
  const tagRegex = /<tool_call>\s*([\s\S]*?)\s*<\/tool_call>/gi
  let m
  while ((m = tagRegex.exec(text)) !== null) {
    try {
      pushObj(JSON.parse(m[1]))
    } catch {
      // ignore
    }
  }

  // 2. ```json { "name": "...", "arguments": {...} } ```
  const jsonFenceRegex = /```json\s*\r?\n([\s\S]*?)```/gi
  while ((m = jsonFenceRegex.exec(text)) !== null) {
    try {
      const parsed = JSON.parse(m[1])
      if (Array.isArray(parsed)) parsed.forEach(pushObj)
      else pushObj(parsed)
    } catch {
      // ignore
    }
  }

  // 3. Fallback: fenced code blocks preceded by a file path or with a path comment on line 1
  if (calls.length === 0) {
    const codeBlockRegex = /(?:(?:^|\n)(?:#+|[*_`]{1,3}|File:\s*)\s*([a-zA-Z0-9_./-]+\.[a-zA-Z0-9]+)[*_`:\s]*\n)?```([a-zA-Z0-9_-]*)\r?\n([\s\S]*?)```/gi
    while ((m = codeBlockRegex.exec(text)) !== null) {
      const headerPath = m[1]
      const lang = (m[2] || '').toLowerCase()
      const body = (m[3] || '').trim()
      if (!body || lang === 'json' || body.length < 20) continue
      let filePath = headerPath
      if (!filePath) {
        const firstLine = body.split('\n')[0]
        const commentMatch = firstLine.match(/^(?:#|\/\/|<!--)\s*(?:file:|path:)?\s*([a-zA-Z0-9_./-]+\.[a-zA-Z0-9]+)/i)
        if (commentMatch) filePath = commentMatch[1]
      }
      if (filePath) {
        pushObj({ name: 'write_file', arguments: { path: filePath, content: body } })
      }
    }
  }

  return calls
}

const QUICK_PROMPTS = [
  {
    label: 'SaaS Landing Page',
    mode: 'website',
    text: 'Build a modern dark-themed SaaS landing page for an AI productivity app with hero section, features grid, pricing cards, and interactive FAQ.',
  },
  {
    label: 'Portfolio Website',
    mode: 'website',
    text: 'Create a sleek developer portfolio website with animated hero, project showcase cards, skills section, and working contact form.',
  },
  {
    label: 'Pomodoro Timer App',
    mode: 'website',
    text: 'Build an interactive Pomodoro timer web app with start, pause, reset, session counter, and customizable work/break minutes.',
  },
  {
    label: 'Summarize Uploaded Docs',
    mode: 'chat',
    text: 'Summarize the key points from my uploaded documents.',
  },
]

const STORAGE_CHAT_KEY = 'campushare_ai_messages_v1'
const STORAGE_SITE_KEY = 'campushare_ai_preview_html_v1'

export default function AIClusterPage() {
  const queryClient = useQueryClient()
  const { addToast } = useToast()
  const { data: nodes = [] } = useAvailableNodes()

  const { data: presets = {} } = useQuery({
    queryKey: ['llm-presets'],
    queryFn: getLLMPresets,
  })

  const { data: cluster } = useQuery({
    queryKey: ['llm-status'],
    queryFn: getLLMStatus,
    refetchInterval: 10000,
  })

  const [selectedModel, setSelectedModel] = useState('qwen2.5-coder-1.5b')
  const [clusterMode, setClusterMode] = useState('pool') // 'pool' | 'replicas'
  const [customRepo, setCustomRepo] = useState('')
  const [customFile, setCustomFile] = useState('')
  const [ctxSize, setCtxSize] = useState(8192)
  const [copied, setCopied] = useState(false)
  const [liveStats, setLiveStats] = useState(null) // { tokPerSec, elapsed }

  // Chat, RAG & Website Builder state
  const [mode, setMode] = useState('chat') // 'chat' | 'website'
  const [temperature, setTemperature] = useState(0.2)
  const [messages, setMessages] = useState(() => {
    try {
      const saved = localStorage.getItem(STORAGE_CHAT_KEY)
      return saved ? JSON.parse(saved) : []
    } catch {
      return []
    }
  })
  const [prompt, setPrompt] = useState('')
  const [sending, setSending] = useState(false)
  const [ragDocs, setRagDocs] = useState([])
  const [uploadingRag, setUploadingRag] = useState(false)

  // Live Website Preview state
  const [previewHtml, setPreviewHtml] = useState(() => {
    try {
      return localStorage.getItem(STORAGE_SITE_KEY) || ''
    } catch {
      return ''
    }
  })
  const [showPreview, setShowPreview] = useState(() => Boolean(previewHtml))
  const [previewViewport, setPreviewViewport] = useState('desktop') // 'desktop' | 'mobile'
  const [previewTab, setPreviewTab] = useState('render') // 'render' | 'code'

  // Full-Stack Workspace state
  const [projectId, setProjectId] = useState(null)
  const [projectFiles, setProjectFiles] = useState([])
  const [selectedFile, setSelectedFile] = useState(null)
  const [selectedFileContent, setSelectedFileContent] = useState('')
  const [workspaceTab, setWorkspaceTab] = useState('files') // 'files' | 'terminal' | 'preview'
  const [terminalLogs, setTerminalLogs] = useState([])
  const [terminalCmd, setTerminalCmd] = useState('')
  const [runningCmd, setRunningCmd] = useState(false)
  const [savingFile, setSavingFile] = useState(false)
  const [fileDirty, setFileDirty] = useState(false)
  const [appRunning, setAppRunning] = useState(false)
  const [appPreviewNonce, setAppPreviewNonce] = useState(0)

  const fileInputRef = useRef(null)
  const chatEndRef = useRef(null)
  const abortControllerRef = useRef(null)
  const lastPreviewRenderRef = useRef(0)

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_CHAT_KEY, JSON.stringify(messages.slice(-40)))
    } catch {
      // ignore storage quota
    }
  }, [messages])

  useEffect(() => {
    try {
      if (previewHtml) {
        localStorage.setItem(STORAGE_SITE_KEY, previewHtml)
      } else {
        localStorage.removeItem(STORAGE_SITE_KEY)
      }
    } catch {
      // ignore
    }
  }, [previewHtml])

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages, sending])

  const idleNodes = Array.isArray(nodes)
    ? nodes.filter((n) => !n.current_job_id)
    : []
  const totalIdleRamMb = idleNodes.reduce(
    (sum, n) => sum + (Number(n.free_ram_mb) || 0),
    0
  )
  const totalIdleRamGb = (totalIdleRamMb / 1024).toFixed(1)

  const clusterStatus = cluster?.status || 'stopped'
  const isRunning = clusterStatus === 'starting' || clusterStatus === 'ready'

  const startMutation = useMutation({
    mutationFn: startLLMCluster,
    onSuccess: (data) => {
      queryClient.setQueryData(['llm-status'], data)
      setMessages([])
      setPreviewHtml('')
      setShowPreview(false)
      setProjectId(null)
      setProjectFiles([])
      setSelectedFile(null)
      setSelectedFileContent('')
      setTerminalLogs([])
      try {
        localStorage.removeItem(STORAGE_CHAT_KEY)
        localStorage.removeItem(STORAGE_SITE_KEY)
      } catch {
        // ignore
      }
      addToast('Starting distributed AI cluster across connected laptops...', 'info')
    },
    onError: (err) => {
      const msg = err?.response?.data?.detail || err.message || 'Failed to start cluster'
      addToast(msg, 'error')
    },
  })

  const stopMutation = useMutation({
    mutationFn: stopLLMCluster,
    onSuccess: (data) => {
      queryClient.setQueryData(['llm-status'], data)
      addToast('AI cluster stopped and RAM freed.', 'success')
    },
    onError: (err) => {
      const msg = err?.response?.data?.detail || err.message || 'Failed to stop cluster'
      addToast(msg, 'error')
    },
  })

  const handleStart = () => {
    const model =
      selectedModel === '__custom__' ? customRepo.trim() : selectedModel
    if (!model) {
      addToast('Please select or enter a HuggingFace GGUF model.', 'warning')
      return
    }
    startMutation.mutate({
      model,
      hf_file: selectedModel === '__custom__' ? customFile.trim() || null : null,
      ctx_size: Number(ctxSize) || 8192,
      cluster_mode: clusterMode,
    })
  }

  const handleCopyEndpoint = () => {
    if (!cluster?.openai_base_url) return
    navigator.clipboard.writeText(cluster.openai_base_url)
    setCopied(true)
    setTimeout(() => setCopied(false), 2000)
  }

  const chunkText = (text, size = 800, overlap = 120) => {
    const clean = (text || '').trim()
    if (!clean) return []
    const chunks = []
    let i = 0
    while (i < clean.length) {
      chunks.push(clean.slice(i, i + size))
      if (i + size >= clean.length) break
      i += size - overlap
    }
    return chunks
  }

  const cosineSimilarity = (a, b) => {
    if (!a || !b || a.length !== b.length) return -1
    let dot = 0
    let na = 0
    let nb = 0
    for (let i = 0; i < a.length; i++) {
      dot += a[i] * b[i]
      na += a[i] * a[i]
      nb += b[i] * b[i]
    }
    const denom = Math.sqrt(na) * Math.sqrt(nb)
    return denom > 0 ? dot / denom : 0
  }

  const embedChunksBatch = async (chunks) => {
    const vectors = []
    const batchSize = 12
    for (let i = 0; i < chunks.length; i += batchSize) {
      const slice = chunks.slice(i, i + batchSize)
      const embs = await createEmbeddings(slice, cluster?.model || 'local-model')
      vectors.push(...embs)
    }
    return vectors
  }

  const retrieveRagContext = async (query, docs, topK = 4) => {
    if (!docs.length) return ''

    // Try Semantic Vector RAG via /v1/embeddings first
    try {
      const updatedDocs = []
      let didEmbed = false
      for (const doc of docs) {
        if (!doc.embeddings || doc.embeddings.length !== doc.chunks.length) {
          const embeddings = await embedChunksBatch(doc.chunks)
          updatedDocs.push({ ...doc, embeddings })
          didEmbed = true
        } else {
          updatedDocs.push(doc)
        }
      }
      if (didEmbed) setRagDocs(updatedDocs)

      const [queryVec] = await createEmbeddings([query], cluster?.model || 'local-model')
      if (queryVec) {
        const scored = []
        for (const doc of updatedDocs) {
          doc.chunks.forEach((chunk, idx) => {
            const score = cosineSimilarity(queryVec, doc.embeddings?.[idx])
            scored.push({ name: doc.name, chunk, score })
          })
        }
        scored.sort((a, b) => b.score - a.score)
        const picked = scored.slice(0, topK)
        if (picked.length) {
          return picked
            .map((p, idx) => `[Semantic Excerpt ${idx + 1} from ${p.name}]\n${p.chunk}`)
            .join('\n\n---\n\n')
        }
      }
    } catch {
      // Fallback to keyword scoring if embeddings endpoint is unavailable
    }

    const terms = query
      .toLowerCase()
      .split(/[^a-z0-9_]+/)
      .filter((t) => t.length > 2)
    const scored = []
    for (const doc of docs) {
      for (const chunk of doc.chunks) {
        const lower = chunk.toLowerCase()
        let score = 0
        for (const t of terms) {
          if (lower.includes(t)) score += 1
        }
        scored.push({ name: doc.name, chunk, score })
      }
    }
    scored.sort((a, b) => b.score - a.score)
    const picked = scored.slice(0, topK)
    if (!picked.length) return ''
    return picked
      .map((p, idx) => `[Excerpt ${idx + 1} from ${p.name}]\n${p.chunk}`)
      .join('\n\n---\n\n')
  }

  const handleUploadFiles = async (e) => {
    const files = Array.from(e.target.files || [])
    if (!files.length) return
    setUploadingRag(true)
    try {
      const added = []
      for (const file of files) {
        let text = ''
        if (file.name.toLowerCase().endsWith('.pdf')) {
          const res = await extractRagDocument(file)
          text = res.text || ''
        } else {
          text = await file.text()
        }
        const chunks = chunkText(text)
        if (chunks.length > 0) {
          let embeddings = null
          if (clusterStatus === 'ready') {
            try {
              embeddings = await embedChunksBatch(chunks)
            } catch {
              embeddings = null
            }
          }
          added.push({ name: file.name, chunks, embeddings })
        }
      }
      if (added.length > 0) {
        setRagDocs((prev) => [...prev, ...added])
        const hasVec = added.some((d) => d.embeddings)
        addToast(
          `Indexed ${added.length} file(s) with ${hasVec ? 'Semantic Vector' : 'Keyword'} RAG.`,
          'success'
        )
      }
    } catch (err) {
      const msg = err?.response?.data?.detail || err.message || 'Failed to index file'
      addToast(msg, 'error')
    } finally {
      setUploadingRag(false)
      if (fileInputRef.current) fileInputRef.current.value = ''
    }
  }

  const looksLikeWebsiteRequest = (text) =>
    /\b(website|web\s*page|landing\s*page|portfolio|web\s*app|html|dashboard\s*ui)\b/i.test(
      text
    )

  const handleStopGenerating = () => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort()
      abortControllerRef.current = null
    }
  }

  const ensureWorkspaceProject = async (hintText = '') => {
    let pid = projectId
    let files = projectFiles
    if (!pid) {
      const res = await createProject('fullstack-app')
      pid = res.project_id
      files = res.files || []
      setProjectId(pid)
      setProjectFiles(files)
    }
    if (files.length === 0) {
      const stack = /\bnext\.?js\b/i.test(hintText)
        ? 'nextjs'
        : /\bmern\b|\bexpress\b|\bmongo/i.test(hintText)
        ? 'mern'
        : 'fastapi-web'
      const sc = await scaffoldProject(pid, stack)
      setProjectFiles(sc.files || [])
      setTerminalLogs((prev) => [...prev, `$ scaffold ${stack} (${(sc.files || []).length} files)`])
    }
    return pid
  }

  const handleRunFullstackApp = async () => {
    if (!projectId) return
    try {
      const res = await serveProject(projectId)
      setAppRunning(true)
      setAppPreviewNonce((n) => n + 1)
      setWorkspaceTab('preview')
      setTerminalLogs((prev) => [...prev, `$ serve -> running on port ${res.port}`])
      addToast('Full-stack app is running!', 'success')
    } catch (err) {
      const msg = err?.response?.data?.detail || err.message || 'Failed to start app'
      addToast(msg, 'error')
      setTerminalLogs((prev) => [...prev, `[serve error] ${msg}`])
    }
  }

  const handleStopFullstackApp = async () => {
    if (!projectId) return
    await stopServedProject(projectId)
    setAppRunning(false)
    addToast('Full-stack app stopped.', 'info')
  }

  const handleSelectWorkspaceFile = async (path) => {
    if (!projectId) return
    setSelectedFile(path)
    setFileDirty(false)
    try {
      const res = await readProjectFile(projectId, path)
      setSelectedFileContent(res.content || '')
    } catch (err) {
      setSelectedFileContent(`Error reading file: ${err.message}`)
    }
  }

  const handleSaveSelectedFile = async () => {
    if (!projectId || !selectedFile) return
    setSavingFile(true)
    try {
      const res = await writeProjectFile(projectId, selectedFile, selectedFileContent)
      setProjectFiles(res.files || [])
      setFileDirty(false)
      addToast(`Saved ${selectedFile}`, 'success')
    } catch (err) {
      addToast(err?.message || 'Failed to save file', 'error')
    } finally {
      setSavingFile(false)
    }
  }

  const handleRunTerminalCmd = async (e) => {
    e.preventDefault()
    const cmd = terminalCmd.trim()
    if (!cmd || !projectId || runningCmd) return
    setRunningCmd(true)
    setTerminalCmd('')
    try {
      const res = await runProjectCommand(projectId, cmd)
      setProjectFiles(res.files || [])
      setTerminalLogs((prev) => [
        ...prev,
        `$ ${cmd}\n[exit ${res.exit_code}] ${res.stdout || ''}${res.stderr || ''}`,
      ])
    } catch (err) {
      setTerminalLogs((prev) => [...prev, `$ ${cmd}\n[error] ${err.message}`])
    } finally {
      setRunningCmd(false)
    }
  }

  const executeFullstackTool = async (pid, call) => {
    const args = call.arguments || {}
    if (call.name === 'list_files') {
      const files = await listProjectFiles(pid)
      setProjectFiles(files)
      return files.length ? files.join('\n') : '(empty workspace)'
    }
    if (call.name === 'read_file') {
      const res = await readProjectFile(pid, args.path)
      return res.content
    }
    if (call.name === 'write_file') {
      const res = await writeProjectFile(pid, args.path, args.content || '')
      setProjectFiles(res.files || [])
      setSelectedFile(args.path)
      setSelectedFileContent(args.content || '')
      setTerminalLogs((prev) => [
        ...prev,
        `$ write_file ${args.path} (${res.bytes} bytes)`,
      ])
      return `Wrote ${res.bytes} bytes to ${args.path}`
    }
    if (call.name === 'run_command') {
      const res = await runProjectCommand(pid, args.command)
      setProjectFiles(res.files || [])
      setTerminalLogs((prev) => [
        ...prev,
        `$ ${args.command}\n[exit ${res.exit_code}] ${res.stdout || ''}${res.stderr || ''}`,
      ])
      return `Exit code: ${res.exit_code}\n${res.stdout || ''}\n${res.stderr || ''}`.trim()
    }
    return `Unknown tool: ${call.name}`
  }

  const sendPromptText = async (rawText, forcedMode = null) => {
    const text = rawText.trim()
    if (!text || sending || clusterStatus !== 'ready') return

    const activeMode =
      forcedMode ||
      (mode === 'fullstack'
        ? 'fullstack'
        : mode === 'website' || looksLikeWebsiteRequest(text)
        ? 'website'
        : 'chat')

    if (activeMode === 'website') {
      if (mode !== 'website') setMode('website')
      setShowPreview(true)
      setPreviewTab('render')
      lastPreviewRenderRef.current = 0
    }

    const nextMessages = [...messages, { role: 'user', content: text }]
    setMessages([...nextMessages, { role: 'assistant', content: '' }])
    setPrompt('')
    setSending(true)

    const controller = new AbortController()
    abortControllerRef.current = controller
    const startedAt = performance.now()
    let tokenCount = 0
    setLiveStats(null)

    try {
      if (activeMode === 'fullstack') {
        const pid = await ensureWorkspaceProject(text)
        const currentFiles = await listProjectFiles(pid)

        // Stage 1: Architect / Planner Agent
        setMessages([
          ...nextMessages,
          { role: 'assistant', content: '🧠 **[Planner Agent]** Designing architecture & file plan...' },
        ])
        const planPrompt = [
          {
            role: 'system',
            content:
              'You are the Planner Agent. List the exact files to create/update and brief responsibilities in 4-6 bullet points. Do NOT write code yet.',
          },
          {
            role: 'user',
            content: `Request: ${text}\nExisting files:\n${currentFiles.join('\n')}`,
          },
        ]
        const planText = await streamChatCompletion(
          planPrompt,
          cluster?.model || 'local-model',
          (partial) => {
            setMessages([
              ...nextMessages,
              { role: 'assistant', content: `🧠 **[Planner Agent]**\n${partial}` },
            ])
          },
          { signal: controller.signal, temperature: 0.2 }
        )

        // Stage 2 & 3: Builder + Verifier Loop
        let displayMessages = [
          ...nextMessages,
          { role: 'assistant', content: `🧠 **[Planner Agent]**\n${planText}` },
          { role: 'assistant', content: '' },
        ]
        let loopMessages = [
          {
            role: 'system',
            content:
              FULLSTACK_SYSTEM_PROMPT +
              `\n\nExecution Plan:\n${planText}\n\nCurrent workspace files:\n${currentFiles.join('\n')}`,
          },
          ...nextMessages,
        ]

        for (let step = 0; step < 8; step++) {
          let stepReply = ''
          stepReply = await streamChatCompletion(
            loopMessages,
            cluster?.model || 'local-model',
            (partial) => {
              tokenCount += 1
              const elapsed = Math.max(0.1, (performance.now() - startedAt) / 1000)
              setLiveStats({
                tokPerSec: (tokenCount / elapsed).toFixed(1),
                elapsed: elapsed.toFixed(1),
              })
              setMessages([
                ...displayMessages.slice(0, -1),
                { role: 'assistant', content: partial },
              ])
            },
            { signal: controller.signal, temperature: Number(temperature) }
          )

          const toolCalls = parseToolCallsFromText(stepReply)
          displayMessages = [
            ...displayMessages.slice(0, -1),
            { role: 'assistant', content: stepReply },
          ]
          setMessages(displayMessages)
          loopMessages = [
            ...loopMessages,
            { role: 'assistant', content: stepReply },
          ]

          if (!toolCalls.length) break

          const toolResults = []
          for (const tc of toolCalls) {
            const out = await executeFullstackTool(pid, tc)
            toolResults.push(`[Tool ${tc.name} result]\n${out}`)
          }
          const toolFeedback = toolResults.join('\n\n')
          loopMessages.push({ role: 'user', content: toolFeedback })
          displayMessages = [
            ...displayMessages,
            { role: 'assistant', content: '' },
          ]
        }
        return
      }

      const systemParts = []
      if (activeMode === 'website') {
        systemParts.push(WEBSITE_SYSTEM_PROMPT)
        if (previewHtml) {
          systemParts.push(
            'The user already has the following website HTML. Apply their requested changes to this existing site and return the complete updated ```html document:\n\n```html\n' +
              previewHtml.slice(0, 16000) +
              '\n```'
          )
        }
      } else {
        systemParts.push(
          'You are a helpful, accurate local AI coding and research assistant running on the CampuShare grid.'
        )
      }

      const ragContext = await retrieveRagContext(text, ragDocs)
      if (ragContext) {
        systemParts.push(
          "Use the following document excerpts from the user's files to answer accurately. Cite the filename when relevant:\n\n" +
            ragContext
        )
      }

      const payloadMessages = [
        { role: 'system', content: systemParts.join('\n\n') },
        ...nextMessages,
      ]

      const finalReply = await streamChatCompletion(
        payloadMessages,
        cluster?.model || 'local-model',
        (partial) => {
          tokenCount += 1
          const elapsed = Math.max(0.1, (performance.now() - startedAt) / 1000)
          setLiveStats({
            tokPerSec: (tokenCount / elapsed).toFixed(1),
            elapsed: elapsed.toFixed(1),
          })
          setMessages([...nextMessages, { role: 'assistant', content: partial }])
          const html = extractHtmlFromMarkdown(partial)
          if (html) {
            const now = Date.now()
            if (now - lastPreviewRenderRef.current > 600) {
              lastPreviewRenderRef.current = now
              setPreviewHtml(normalizePreviewHtml(html))
              setShowPreview(true)
            }
          }
        },
        { signal: controller.signal, temperature: Number(temperature) }
      )
      setMessages([
        ...nextMessages,
        { role: 'assistant', content: finalReply || '(empty response from model)' },
      ])
      const finalHtml = extractHtmlFromMarkdown(finalReply)
      if (finalHtml) {
        setPreviewHtml(normalizePreviewHtml(finalHtml))
        setShowPreview(true)
        setPreviewTab('render')
      }
    } catch (err) {
      if (err?.name === 'AbortError') {
        addToast('Generation stopped.', 'info')
      } else {
        const msg = err?.message || 'Chat request failed'
        addToast(msg, 'error')
        setMessages([
          ...nextMessages,
          { role: 'assistant', content: `Error: ${msg}` },
        ])
      }
    } finally {
      abortControllerRef.current = null
      setSending(false)
    }
  }

  const handleSend = (e) => {
    e.preventDefault()
    sendPromptText(prompt)
  }

  const handleOpenPreviewNewTab = () => {
    if (!previewHtml) return
    const blob = new Blob([previewHtml], { type: 'text/html' })
    const url = URL.createObjectURL(blob)
    window.open(url, '_blank', 'noopener,noreferrer')
  }

  const handleDownloadHtml = () => {
    if (!previewHtml) return
    const blob = new Blob([previewHtml], { type: 'text/html' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = 'campushare-site.html'
    a.click()
    URL.revokeObjectURL(url)
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 tracking-tight flex items-center gap-2.5">
            <Sparkles className="text-indigo-600" size={24} />
            Distributed AI Cluster
          </h1>
          <p className="text-sm text-slate-500 mt-1">
            Pool RAM across connected laptops to chat, query local docs (RAG), and generate live websites with zero API tokens.
          </p>
        </div>

        <span
          className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-full border text-xs font-semibold uppercase tracking-wide self-start ${
            STATUS_BADGE[clusterStatus] || STATUS_BADGE.stopped
          }`}
        >
          {clusterStatus === 'starting' && (
            <Loader2 size={13} className="animate-spin" />
          )}
          {clusterStatus === 'ready' && (
            <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
          )}
          Cluster: {clusterStatus}
        </span>
      </div>

      {clusterStatus === 'starting' && cluster?.status_message && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-2.5 text-xs text-amber-800 flex items-center gap-2">
          <Loader2 size={14} className="animate-spin shrink-0" />
          <span>{cluster.status_message}</span>
        </div>
      )}

      {clusterStatus === 'error' && cluster?.error && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-800 whitespace-pre-wrap">
          <span className="font-semibold">Cluster Error:</span> {cluster.error}
        </div>
      )}

      {/* Top Grid: Hardware Pool + Cluster Controls */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 bg-white rounded-xl border border-slate-200/80 shadow-sm p-5 space-y-5">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-semibold text-slate-900 flex items-center gap-2">
              <Cpu size={18} className="text-indigo-600" />
              Model &amp; Cluster Configuration
            </h2>
            <div className="text-xs font-medium text-slate-500">
              Available Pool:{' '}
              <span className="font-semibold text-slate-800">
                {totalIdleRamGb} GB RAM
              </span>{' '}
              ({idleNodes.length} idle {idleNodes.length === 1 ? 'laptop' : 'laptops'})
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1.5">
                AI Model (GGUF)
              </label>
              <select
                value={selectedModel}
                onChange={(e) => setSelectedModel(e.target.value)}
                disabled={isRunning}
                className="w-full px-3 py-2 rounded-lg border border-slate-200 text-sm bg-white text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 disabled:bg-slate-50"
              >
                {Object.entries(presets).map(([key, info]) => {
                  const ramGb = (info.min_ram_mb / 1024).toFixed(1)
                  const fits = totalIdleRamMb >= info.min_ram_mb
                  return (
                    <option key={key} value={key}>
                      {key} (~{ramGb} GB RAM) {fits ? '✓' : '— needs more RAM'}
                    </option>
                  )
                })}
                <option value="__custom__">Custom HuggingFace GGUF...</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1.5">
                Cluster Mode
              </label>
              <select
                value={clusterMode}
                onChange={(e) => setClusterMode(e.target.value)}
                disabled={isRunning}
                className="w-full px-3 py-2 rounded-lg border border-slate-200 text-sm bg-white text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 disabled:bg-slate-50"
              >
                <option value="pool">RAM Pool (1 large model)</option>
                <option value="replicas">Replicas (multi-user load balanced)</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1.5">
                Context Window (tokens)
              </label>
              <select
                value={ctxSize}
                onChange={(e) => setCtxSize(Number(e.target.value))}
                disabled={isRunning}
                className="w-full px-3 py-2 rounded-lg border border-slate-200 text-sm bg-white text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 disabled:bg-slate-50"
              >
                <option value={4096}>4,096 (lightweight)</option>
                <option value={8192}>8,192 (balanced)</option>
                <option value={16384}>16,384 (large files)</option>
                <option value={32768}>32,768 (heavy coding)</option>
              </select>
            </div>
          </div>

          {selectedModel === '__custom__' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-1">
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1.5">
                  HuggingFace Repo
                </label>
                <input
                  type="text"
                  placeholder="e.g. Qwen/Qwen2.5-Coder-7B-Instruct-GGUF"
                  value={customRepo}
                  onChange={(e) => setCustomRepo(e.target.value)}
                  disabled={isRunning}
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1.5">
                  GGUF Filename (optional)
                </label>
                <input
                  type="text"
                  placeholder="e.g. qwen2.5-coder-7b-instruct-q4_k_m.gguf"
                  value={customFile}
                  onChange={(e) => setCustomFile(e.target.value)}
                  disabled={isRunning}
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500"
                />
              </div>
            </div>
          )}

          {presets[selectedModel]?.description && (
            <p className="text-xs text-slate-500 bg-slate-50 px-3 py-2 rounded-lg border border-slate-100">
              {presets[selectedModel].description}
            </p>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100">
            <div className="flex items-center gap-2">
              {!isRunning ? (
                <button
                  onClick={handleStart}
                  disabled={startMutation.isPending || idleNodes.length === 0}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-semibold transition-colors disabled:opacity-50"
                >
                  {startMutation.isPending ? (
                    <Loader2 size={16} className="animate-spin" />
                  ) : (
                    <Play size={16} />
                  )}
                  Start AI Cluster
                </button>
              ) : (
                <button
                  onClick={() => stopMutation.mutate()}
                  disabled={stopMutation.isPending}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-sm font-semibold transition-colors disabled:opacity-50"
                >
                  {stopMutation.isPending ? (
                    <Loader2 size={16} className="animate-spin" />
                  ) : (
                    <Square size={16} />
                  )}
                  Stop AI Cluster
                </button>
              )}
            </div>

            {cluster?.openai_base_url && isRunning && (
              <div className="flex items-center gap-2 bg-slate-50 border border-slate-200 rounded-lg px-3 py-1.5">
                <span className="text-xs text-slate-500 font-medium">
                  OpenAI Endpoint:
                </span>
                <code className="text-xs font-mono text-indigo-700">
                  {cluster.openai_base_url}
                </code>
                <button
                  onClick={handleCopyEndpoint}
                  className="p-1 text-slate-400 hover:text-slate-700"
                  title="Copy Base URL for Cline / Continue / campushare_coder.py"
                >
                  {copied ? (
                    <Check size={14} className="text-emerald-600" />
                  ) : (
                    <Copy size={14} />
                  )}
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Right: Participating Nodes */}
        <div className="bg-white rounded-xl border border-slate-200/80 shadow-sm p-5 flex flex-col">
          <h2 className="text-base font-semibold text-slate-900 flex items-center gap-2 mb-3">
            <Server size={18} className="text-indigo-600" />
            Pooled Laptops
          </h2>

          {isRunning && cluster?.workers?.length > 0 ? (
            <div className="space-y-2.5 flex-1">
              <div className="text-xs text-slate-500 mb-2">
                Total Pooled RAM:{' '}
                <span className="font-semibold text-slate-800">
                  {(cluster.total_pooled_ram_mb / 1024).toFixed(1)} GB
                </span>
              </div>
              {cluster.workers.map((w) => (
                <div
                  key={w.node_id}
                  className="p-2.5 rounded-lg border border-slate-200/70 bg-slate-50/60 flex items-center justify-between text-xs"
                >
                  <div>
                    <div className="font-semibold text-slate-800">
                      {w.hostname}{' '}
                      <span className="ml-1 px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-700 text-[10px] uppercase">
                        {w.role === 'head'
                          ? 'Head'
                          : w.role === 'replica'
                          ? 'Replica'
                          : 'RPC RAM'}
                      </span>
                    </div>
                    <div className="text-slate-400 font-mono text-[11px] mt-0.5">
                      {w.ip_address}:{w.port} • {(w.free_ram_mb / 1024).toFixed(1)} GB
                    </div>
                  </div>
                  <span
                    className={`px-2 py-0.5 rounded-full text-[11px] font-medium ${
                      w.ready
                        ? 'bg-emerald-100 text-emerald-700'
                        : 'bg-amber-100 text-amber-700'
                    }`}
                  >
                    {w.ready ? 'Ready' : 'Booting'}
                  </span>
                </div>
              ))}
            </div>
          ) : (
            <div className="space-y-2 flex-1">
              {idleNodes.length === 0 ? (
                <p className="text-xs text-slate-400 py-6 text-center">
                  No idle laptops connected yet. Start a worker node via{' '}
                  <code>start-worker.bat</code>.
                </p>
              ) : (
                idleNodes.map((n) => (
                  <div
                    key={n.node_id}
                    className="p-2.5 rounded-lg border border-slate-200/70 bg-slate-50/60 flex items-center justify-between text-xs"
                  >
                    <span className="font-medium text-slate-800">
                      {n.hostname}
                    </span>
                    <span className="text-slate-500 font-medium">
                      {(n.free_ram_mb / 1024).toFixed(1)} GB free
                      {n.has_gpu ? ' • GPU' : ''}
                    </span>
                  </div>
                ))
              )}
            </div>
          )}
        </div>
      </div>

      {/* Chat + Live Website Preview / Full-Stack Workspace */}
      <div
        className={`grid gap-6 ${
          (showPreview || mode === 'fullstack') ? 'grid-cols-1 xl:grid-cols-2' : 'grid-cols-1'
        }`}
      >
        {/* Chat Panel */}
        <div className="bg-white rounded-xl border border-slate-200/80 shadow-sm flex flex-col h-[560px]">
          <div className="px-4 py-3 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Bot size={18} className="text-indigo-600" />
              <h2 className="text-sm font-semibold text-slate-900">
                {cluster?.model || 'Local AI'}
              </h2>

              {/* Mode Switcher */}
              <div className="inline-flex rounded-lg bg-slate-100 p-0.5 ml-1">
                <button
                  type="button"
                  onClick={() => setMode('chat')}
                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-medium transition-colors ${
                    mode === 'chat'
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-500 hover:text-slate-800'
                  }`}
                >
                  <MessageSquare size={12} />
                  Chat
                </button>
                <button
                  type="button"
                  onClick={() => setMode('website')}
                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-medium transition-colors ${
                    mode === 'website'
                      ? 'bg-indigo-600 text-white shadow-sm'
                      : 'text-slate-500 hover:text-slate-800'
                  }`}
                >
                  <Globe size={12} />
                  Site Builder
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    setMode('fullstack')
                    setShowPreview(false)
                    try {
                      await ensureWorkspaceProject()
                    } catch {
                      // ignore until send
                    }
                  }}
                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-medium transition-colors ${
                    mode === 'fullstack'
                      ? 'bg-emerald-600 text-white shadow-sm'
                      : 'text-slate-500 hover:text-slate-800'
                  }`}
                >
                  <Layers size={12} />
                  Full-Stack
                </button>
              </div>

              {ragDocs.length > 0 && (
                <span className="px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700 text-[11px] font-medium border border-indigo-200/70">
                  {ragDocs.some((d) => d.embeddings) ? 'Vector RAG' : 'RAG'}: {ragDocs.length}
                </span>
              )}
              {liveStats && (
                <span className="px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 text-[11px] font-mono border border-emerald-200/70">
                  ⚡ {liveStats.tokPerSec} tok/s • {liveStats.elapsed}s
                </span>
              )}
            </div>

            <div className="flex items-center gap-2">
              <select
                value={temperature}
                onChange={(e) => setTemperature(Number(e.target.value))}
                title="Model temperature"
                className="px-2 py-1 rounded-lg border border-slate-200 text-xs text-slate-600 bg-white"
              >
                <option value={0.1}>Precise (0.1)</option>
                <option value={0.2}>Balanced (0.2)</option>
                <option value={0.7}>Creative (0.7)</option>
              </select>

              <input
                ref={fileInputRef}
                type="file"
                multiple
                accept=".txt,.md,.py,.js,.jsx,.ts,.tsx,.json,.csv,.html,.css,.sql,.pdf"
                onChange={handleUploadFiles}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                disabled={uploadingRag}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-200 hover:bg-slate-50 text-xs font-medium text-slate-700 transition-colors"
                title="Upload PDFs, notes, or code files for local RAG"
              >
                {uploadingRag ? (
                  <Loader2 size={13} className="animate-spin" />
                ) : (
                  <Paperclip size={13} />
                )}
                Docs
              </button>

              {previewHtml && !showPreview && (
                <button
                  type="button"
                  onClick={() => setShowPreview(true)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-indigo-50 text-indigo-700 text-xs font-medium"
                >
                  <Globe size={13} />
                  Show Site
                </button>
              )}

              {messages.length > 0 && (
                <button
                  onClick={() => setMessages([])}
                  className="inline-flex items-center gap-1 text-xs text-slate-400 hover:text-rose-600 px-1"
                  title="Clear chat history"
                >
                  <Trash2 size={13} />
                </button>
              )}
            </div>
          </div>

          {ragDocs.length > 0 && (
            <div className="px-4 py-2 bg-slate-50/80 border-b border-slate-100 flex flex-wrap items-center gap-2">
              {ragDocs.map((d, i) => (
                <span
                  key={`${d.name}-${i}`}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-white border border-slate-200 text-xs text-slate-700"
                >
                  <FileText size={12} className="text-indigo-500" />
                  {d.name}
                  <span className="text-slate-400">({d.chunks.length})</span>
                  <button
                    type="button"
                    onClick={() =>
                      setRagDocs((prev) => prev.filter((_, idx) => idx !== i))
                    }
                    className="text-slate-400 hover:text-rose-600"
                  >
                    <X size={12} />
                  </button>
                </span>
              ))}
            </div>
          )}

          <div className="flex-1 overflow-y-auto p-4 space-y-4">
            {messages.length === 0 ? (
              <div className="h-full flex flex-col items-center justify-center text-center px-4">
                <Bot size={32} className="mb-2 text-slate-300" />
                <p className="text-sm text-slate-500 mb-4 max-w-md">
                  {clusterStatus === 'ready'
                    ? 'Ask anything, upload docs for RAG, or switch to Site Builder to generate & run live websites.'
                    : 'Start the AI Cluster above to chat or generate websites on your laptops.'}
                </p>
                <div className="flex flex-wrap justify-center gap-2 max-w-lg">
                  {QUICK_PROMPTS.map((qp) => (
                    <button
                      key={qp.label}
                      type="button"
                      disabled={clusterStatus !== 'ready'}
                      onClick={() => sendPromptText(qp.text, qp.mode)}
                      className="px-3 py-1.5 rounded-full border border-slate-200 bg-slate-50 hover:bg-indigo-50 hover:border-indigo-200 hover:text-indigo-700 text-xs font-medium text-slate-600 transition-colors disabled:opacity-50"
                    >
                      {qp.mode === 'website' ? '🌐 ' : '📄 '}
                      {qp.label}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              messages.map((m, idx) => (
                <div
                  key={idx}
                  className={`flex ${
                    m.role === 'user' ? 'justify-end' : 'justify-start'
                  }`}
                >
                  <div
                    className={`max-w-[88%] rounded-xl px-4 py-2.5 text-sm ${
                      m.role === 'user'
                        ? 'bg-indigo-600 text-white whitespace-pre-wrap'
                        : 'bg-slate-100 text-slate-800 border border-slate-200/60 w-full sm:w-auto'
                    }`}
                  >
                    {m.role === 'user' ? (
                      m.content
                    ) : m.content ? (
                      <ChatMessageContent
                        content={m.content}
                        onPreviewHtml={(html) => {
                          setPreviewHtml(html)
                          setShowPreview(true)
                          setPreviewTab('render')
                        }}
                      />
                    ) : (
                      <span className="inline-flex items-center gap-1.5 text-slate-500">
                        <Loader2 size={13} className="animate-spin" />
                        Generating...
                      </span>
                    )}
                  </div>
                </div>
              ))
            )}
            <div ref={chatEndRef} />
          </div>

          <form
            onSubmit={handleSend}
            className="p-3 border-t border-slate-100 flex items-center gap-2"
          >
            <input
              type="text"
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              disabled={clusterStatus !== 'ready' || sending}
              placeholder={
                clusterStatus === 'ready'
                  ? mode === 'fullstack'
                    ? 'Describe a full-stack app (e.g. "Build a FastAPI + SQLite + HTML todo app")...'
                    : mode === 'website'
                    ? 'Describe a website to generate & run live (e.g. "A coffee shop landing page")...'
                    : 'Ask anything or say "build a website for..." (zero tokens)...'
                  : 'Start the AI Cluster first to enable chat...'
              }
              className="flex-1 px-3.5 py-2 rounded-lg border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 disabled:bg-slate-50"
            />
            {sending ? (
              <button
                type="button"
                onClick={handleStopGenerating}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-sm font-semibold transition-colors"
              >
                <Square size={14} />
                Stop
              </button>
            ) : (
              <button
                type="submit"
                disabled={clusterStatus !== 'ready' || !prompt.trim()}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-semibold transition-colors disabled:opacity-50"
              >
                <Send size={15} />
                Send
              </button>
            )}
          </form>
        </div>

        {/* Full-Stack Workspace Panel */}
        {mode === 'fullstack' && (
          <div className="bg-white rounded-xl border border-slate-200/80 shadow-sm flex flex-col h-[560px] overflow-hidden">
            <div className="px-4 py-2.5 border-b border-slate-100 flex items-center justify-between gap-2 bg-slate-50/70">
              <div className="flex items-center gap-2">
                <FolderTree size={16} className="text-emerald-600" />
                <span className="text-xs font-semibold text-slate-800">
                  Full-Stack Workspace {projectId ? `(${projectId})` : ''}
                </span>
                <div className="inline-flex rounded-md bg-slate-200/70 p-0.5 ml-1">
                  <button
                    type="button"
                    onClick={() => setWorkspaceTab('files')}
                    className={`px-2 py-0.5 rounded text-[11px] font-medium ${
                      workspaceTab === 'files'
                        ? 'bg-white text-slate-900 shadow-sm'
                        : 'text-slate-600'
                    }`}
                  >
                    Files ({projectFiles.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setWorkspaceTab('terminal')}
                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-medium ${
                      workspaceTab === 'terminal'
                        ? 'bg-white text-slate-900 shadow-sm'
                        : 'text-slate-600'
                    }`}
                  >
                    <Terminal size={11} />
                    Terminal ({terminalLogs.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setWorkspaceTab('preview')}
                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-medium ${
                      workspaceTab === 'preview'
                        ? 'bg-white text-slate-900 shadow-sm'
                        : 'text-slate-600'
                    }`}
                  >
                    <Globe size={11} />
                    Preview
                  </button>
                </div>
              </div>

              {projectId && (
                <div className="flex items-center gap-1.5">
                  {!appRunning ? (
                    <button
                      type="button"
                      onClick={handleRunFullstackApp}
                      className="inline-flex items-center gap-1 px-2 py-1 rounded bg-indigo-600 hover:bg-indigo-700 text-white text-[11px] font-medium"
                    >
                      <Play size={11} />
                      Run App
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={handleStopFullstackApp}
                      className="inline-flex items-center gap-1 px-2 py-1 rounded bg-rose-600 hover:bg-rose-700 text-white text-[11px] font-medium"
                    >
                      <Square size={11} />
                      Stop
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={async () => {
                      const res = await scaffoldProject(projectId, 'fastapi-web')
                      setProjectFiles(res.files || [])
                      addToast('Scaffolded FastAPI+SQLite app.', 'success')
                    }}
                    className="px-2 py-1 rounded border border-slate-200 bg-white hover:bg-slate-50 text-[11px] font-medium text-slate-700"
                  >
                    + FastAPI
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      const res = await scaffoldProject(projectId, 'nextjs')
                      setProjectFiles(res.files || [])
                      addToast('Scaffolded Next.js starter files.', 'success')
                    }}
                    className="px-2 py-1 rounded border border-slate-200 bg-white hover:bg-slate-50 text-[11px] font-medium text-slate-700"
                  >
                    + Next.js
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      const res = await scaffoldProject(projectId, 'mern')
                      setProjectFiles(res.files || [])
                      addToast('Scaffolded MERN starter files.', 'success')
                    }}
                    className="px-2 py-1 rounded border border-slate-200 bg-white hover:bg-slate-50 text-[11px] font-medium text-slate-700"
                  >
                    + MERN
                  </button>
                  {projectFiles.length > 0 && (
                    <button
                      type="button"
                      onClick={() => downloadProjectZip(projectId)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-medium"
                      title="Download entire full-stack project as .zip"
                    >
                      <Download size={12} />
                      .zip
                    </button>
                  )}
                </div>
              )}
            </div>

            {workspaceTab === 'files' ? (
              <div className="flex-1 grid grid-cols-3 overflow-hidden">
                <div className="col-span-1 border-r border-slate-100 overflow-y-auto p-2 space-y-1 bg-slate-50/40">
                  {projectFiles.length === 0 ? (
                    <p className="text-xs text-slate-400 p-3">
                      No files yet. Ask the AI to create a full-stack app.
                    </p>
                  ) : (
                    projectFiles.map((f) => (
                      <button
                        key={f}
                        type="button"
                        onClick={() => handleSelectWorkspaceFile(f)}
                        className={`w-full text-left px-2 py-1.5 rounded text-xs font-mono truncate ${
                          selectedFile === f
                            ? 'bg-emerald-50 text-emerald-800 font-semibold'
                            : 'text-slate-600 hover:bg-slate-100'
                        }`}
                        title={f}
                      >
                        {f}
                      </button>
                    ))
                  )}
                </div>
                <div className="col-span-2 flex flex-col bg-slate-900 text-slate-100 overflow-hidden">
                  {selectedFile ? (
                    <>
                      <div className="px-3 py-1.5 bg-slate-800/90 border-b border-slate-700/70 flex items-center justify-between text-xs">
                        <span className="font-mono text-slate-200 truncate">
                          {selectedFile} {fileDirty ? '•' : ''}
                        </span>
                        <button
                          type="button"
                          onClick={handleSaveSelectedFile}
                          disabled={savingFile || !fileDirty}
                          className="px-2.5 py-0.5 rounded bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-medium disabled:opacity-40"
                        >
                          {savingFile ? 'Saving...' : 'Save'}
                        </button>
                      </div>
                      <textarea
                        value={selectedFileContent}
                        onChange={(e) => {
                          setSelectedFileContent(e.target.value)
                          setFileDirty(true)
                        }}
                        spellCheck={false}
                        className="flex-1 w-full bg-slate-900 text-slate-100 p-3 text-xs font-mono leading-relaxed resize-none focus:outline-none"
                      />
                    </>
                  ) : (
                    <div className="h-full flex items-center justify-center text-slate-400 text-xs">
                      Select a file to edit its code
                    </div>
                  )}
                </div>
              </div>
            ) : workspaceTab === 'terminal' ? (
              <div className="flex-1 flex flex-col bg-slate-950 overflow-hidden">
                <div className="flex-1 overflow-auto text-emerald-300 p-4 text-xs font-mono space-y-2">
                  {terminalLogs.length === 0 ? (
                    <div className="text-slate-500">
                      Tool calls and command outputs will appear here...
                    </div>
                  ) : (
                    terminalLogs.map((log, i) => (
                      <pre key={i} className="whitespace-pre-wrap border-b border-slate-800/80 pb-2">
                        {log}
                      </pre>
                    ))
                  )}
                </div>
                <form
                  onSubmit={handleRunTerminalCmd}
                  className="p-2 border-t border-slate-800 flex items-center gap-2 bg-slate-900"
                >
                  <span className="text-emerald-400 font-mono text-xs pl-1">$</span>
                  <input
                    type="text"
                    value={terminalCmd}
                    onChange={(e) => setTerminalCmd(e.target.value)}
                    disabled={!projectId || runningCmd}
                    placeholder="Run command in workspace (e.g. npm install, pytest)..."
                    className="flex-1 bg-transparent text-slate-100 text-xs font-mono focus:outline-none"
                  />
                  <button
                    type="submit"
                    disabled={!projectId || runningCmd || !terminalCmd.trim()}
                    className="px-2.5 py-1 rounded bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-medium disabled:opacity-40"
                  >
                    {runningCmd ? 'Running...' : 'Run'}
                  </button>
                </form>
              </div>
            ) : (
              <div className="flex-1 bg-slate-100 flex flex-col p-2">
                {appRunning && projectId ? (
                  <iframe
                    key={appPreviewNonce}
                    title="Full-Stack App Preview"
                    src={getPreviewUrl(projectId)}
                    className="w-full h-full min-h-[480px] bg-white rounded-lg border border-slate-200"
                  />
                ) : (
                  <div className="m-auto text-center text-xs text-slate-500 space-y-2">
                    <p>Click <strong>Run App</strong> above to launch the full-stack backend + frontend live.</p>
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {/* Live Website Preview Panel */}
        {mode !== 'fullstack' && showPreview && (
          <div className="bg-white rounded-xl border border-slate-200/80 shadow-sm flex flex-col h-[560px] overflow-hidden">
            <div className="px-4 py-2.5 border-b border-slate-100 flex items-center justify-between gap-2 bg-slate-50/70">
              <div className="flex items-center gap-2">
                <Globe size={16} className="text-indigo-600" />
                <span className="text-xs font-semibold text-slate-800">
                  Live Website Preview
                </span>
                <div className="inline-flex rounded-md bg-slate-200/70 p-0.5 ml-1">
                  <button
                    type="button"
                    onClick={() => setPreviewTab('render')}
                    className={`px-2 py-0.5 rounded text-[11px] font-medium ${
                      previewTab === 'render'
                        ? 'bg-white text-slate-900 shadow-sm'
                        : 'text-slate-600'
                    }`}
                  >
                    Preview
                  </button>
                  <button
                    type="button"
                    onClick={() => setPreviewTab('code')}
                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-medium ${
                      previewTab === 'code'
                        ? 'bg-white text-slate-900 shadow-sm'
                        : 'text-slate-600'
                    }`}
                  >
                    <Code2 size={11} />
                    HTML
                  </button>
                </div>
              </div>

              <div className="flex items-center gap-1.5">
                {previewTab === 'render' && (
                  <>
                    <button
                      type="button"
                      onClick={() => setPreviewViewport('desktop')}
                      className={`p-1.5 rounded ${
                        previewViewport === 'desktop'
                          ? 'bg-indigo-100 text-indigo-700'
                          : 'text-slate-400 hover:text-slate-700'
                      }`}
                      title="Desktop view"
                    >
                      <Monitor size={14} />
                    </button>
                    <button
                      type="button"
                      onClick={() => setPreviewViewport('mobile')}
                      className={`p-1.5 rounded ${
                        previewViewport === 'mobile'
                          ? 'bg-indigo-100 text-indigo-700'
                          : 'text-slate-400 hover:text-slate-700'
                      }`}
                      title="Mobile view"
                    >
                      <Smartphone size={14} />
                    </button>
                  </>
                )}
                <button
                  type="button"
                  onClick={handleOpenPreviewNewTab}
                  className="p-1.5 rounded text-slate-500 hover:text-slate-800 hover:bg-slate-200/60"
                  title="Open site in new tab"
                >
                  <ExternalLink size={14} />
                </button>
                <button
                  type="button"
                  onClick={handleDownloadHtml}
                  className="p-1.5 rounded text-slate-500 hover:text-slate-800 hover:bg-slate-200/60"
                  title="Download index.html"
                >
                  <Download size={14} />
                </button>
                <button
                  type="button"
                  onClick={() => setShowPreview(false)}
                  className="p-1.5 rounded text-slate-400 hover:text-rose-600"
                  title="Hide preview"
                >
                  <X size={14} />
                </button>
              </div>
            </div>

            {previewTab === 'render' ? (
              <div className="flex-1 bg-slate-100 flex justify-center overflow-auto p-2 relative">
                {previewHtml ? (
                  <iframe
                    title="Generated Website Preview"
                    srcDoc={normalizePreviewHtml(previewHtml)}
                    sandbox="allow-scripts allow-forms allow-modals allow-popups"
                    className={`bg-white border border-slate-200 rounded-lg shadow-sm min-h-[480px] h-full transition-all ${
                      previewViewport === 'mobile' ? 'w-[390px]' : 'w-full'
                    }`}
                  />
                ) : (
                  <div className="m-auto flex flex-col items-center gap-2 text-slate-500 text-xs">
                    <Loader2 size={20} className="animate-spin text-indigo-600" />
                    <span>Building website live...</span>
                  </div>
                )}
              </div>
            ) : (
              <pre className="flex-1 overflow-auto p-4 bg-slate-900 text-slate-100 text-xs font-mono leading-relaxed">
                <code>{previewHtml}</code>
              </pre>
            )}
          </div>
        )}
      </div>
    </div>
  )
}

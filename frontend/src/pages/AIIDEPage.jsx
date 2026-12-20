import React, { useState, useRef, useEffect, useMemo } from 'react'
import { useQuery } from '@tanstack/react-query'
import {
  Folder,
  FolderOpen,
  FileCode2,
  FilePlus,
  RefreshCw,
  Save,
  Play,
  Square,
  Download,
  Code2,
  Eye,
  Terminal as TerminalIcon,
  Send,
  Sparkles,
  Loader2,
  X,
  ChevronRight,
  ChevronDown,
  ChevronUp,
  Plus,
  Trash2,
  Search,
  GitCompare,
  Files,
  Check,
  RotateCcw,
  AlertTriangle,
} from 'lucide-react'
import { useToast } from '../context/ToastContext'
import { getLLMStatus, streamChatCompletion } from '../api/llm'
import {
  listProjects,
  createProject,
  listProjectFiles,
  readProjectFile,
  writeProjectFile,
  editProjectFile,
  deleteProjectFile,
  searchProjectFiles,
  runProjectCommand,
  scaffoldProject,
  serveProject,
  stopServedProject,
  getPreviewUrl,
  downloadProjectZip,
} from '../api/workspace'
import ChatMessageContent from '../components/ai/ChatMessageContent'

const IDE_SYSTEM_PROMPT = `You are an Antigravity-grade full-stack AI software engineer inside a 3-pane browser IDE.
You have tools to read, search, edit, create, delete files, and run terminal commands. Output <tool_call> blocks with valid JSON:

<tool_call>{"name": "list_files", "arguments": {}}</tool_call>
<tool_call>{"name": "search_files", "arguments": {"q": "App"}}</tool_call>
<tool_call>{"name": "read_file", "arguments": {"path": "src/App.jsx"}}</tool_call>
<tool_call>{"name": "edit_file", "arguments": {"path": "src/App.jsx", "target": "exact old text", "replacement": "exact new text"}}</tool_call>
<tool_call>{"name": "write_file", "arguments": {"path": "src/NewFile.jsx", "content": "FULL FILE CODE"}}</tool_call>
<tool_call>{"name": "delete_file", "arguments": {"path": "src/Old.jsx"}}</tool_call>
<tool_call>{"name": "run_command", "arguments": {"command": "python -m py_compile backend/main.py"}}</tool_call>

Rules:
- Read or search relevant files before editing them. Prefer edit_file for targeted changes and write_file for new files.
- Always write complete, runnable code (never "..." or placeholders).
- Run syntax checks / tests via run_command after making changes, and fix any errors you see.
- When finished, summarize what you built and verified without any <tool_call> blocks.`

function parseToolCallsFromText(text) {
  const calls = []
  const seen = new Set()
  const validTools = new Set([
    'write_file',
    'edit_file',
    'read_file',
    'delete_file',
    'list_files',
    'search_files',
    'run_command',
  ])

  const pushObj = (obj) => {
    if (!obj || !obj.name) return
    const args = obj.arguments || {}
    let name = obj.name
    if (!validTools.has(name)) {
      if (args.path && typeof args.content === 'string' && args.content.trim() && args.content.trim() !== '...') {
        name = 'write_file'
      } else if (args.path && typeof args.target === 'string' && typeof args.replacement === 'string') {
        name = 'edit_file'
      } else {
        return
      }
    }
    if (name === 'write_file' && (!args.path || !args.content || args.content.trim() === '...')) return
    if (name === 'edit_file' && (!args.path || !args.target || typeof args.replacement !== 'string')) return
    const key = `${name}:${args.path || args.command || args.q || ''}:${args.target || ''}`
    if (!seen.has(key)) {
      seen.add(key)
      calls.push({ name, arguments: args })
    }
  }

  const tagRegex = /<tool_call>\s*([\s\S]*?)\s*<\/tool_call>/gi
  let m
  while ((m = tagRegex.exec(text)) !== null) {
    try {
      pushObj(JSON.parse(m[1]))
    } catch {
      // ignore
    }
  }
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
        const cm = firstLine.match(/^(?:#|\/\/|<!--)\s*(?:file:|path:)?\s*([a-zA-Z0-9_./-]+\.[a-zA-Z0-9]+)/i)
        if (cm) filePath = cm[1]
      }
      if (filePath) {
        pushObj({ name: 'write_file', arguments: { path: filePath, content: body } })
      }
    }
  }
  return calls
}

function computeLineDiff(oldStr = '', newStr = '') {
  const oldLines = oldStr ? oldStr.split('\n') : []
  const newLines = newStr ? newStr.split('\n') : []
  const oldSet = new Set(oldLines)
  const newSet = new Set(newLines)
  const added = newLines.filter((l) => !oldSet.has(l)).length || (oldStr === '' ? newLines.length : 0)
  const removed = oldLines.filter((l) => !newSet.has(l)).length
  return { added, removed, oldLines, newLines }
}

function buildFileTree(paths) {
  const root = { name: '', children: {}, files: [] }
  for (const p of paths) {
    const parts = p.split('/')
    let cur = root
    for (let i = 0; i < parts.length - 1; i++) {
      const dir = parts[i]
      if (!cur.children[dir]) {
        cur.children[dir] = { name: dir, path: parts.slice(0, i + 1).join('/'), children: {}, files: [] }
      }
      cur = cur.children[dir]
    }
    cur.files.push({ name: parts[parts.length - 1], path: p })
  }
  return root
}

function FileTreeNode({ node, expandedDirs, toggleDir, activePath, pendingMap, onSelectFile, onDeleteFile, depth = 0 }) {
  const dirs = Object.values(node.children).sort((a, b) => a.name.localeCompare(b.name))
  const files = [...node.files].sort((a, b) => a.name.localeCompare(b.name))

  return (
    <div>
      {dirs.map((d) => {
        const isOpen = expandedDirs[d.path] !== false
        return (
          <div key={d.path}>
            <button
              type="button"
              onClick={() => toggleDir(d.path)}
              style={{ paddingLeft: `${depth * 12 + 8}px` }}
              className="w-full flex items-center gap-1.5 py-1 pr-2 text-xs text-slate-300 hover:bg-slate-800/70 rounded transition-colors text-left"
            >
              {isOpen ? <ChevronDown size={13} className="text-slate-500 shrink-0" /> : <ChevronRight size={13} className="text-slate-500 shrink-0" />}
              {isOpen ? <FolderOpen size={14} className="text-amber-400 shrink-0" /> : <Folder size={14} className="text-amber-400 shrink-0" />}
              <span className="truncate font-medium">{d.name}</span>
            </button>
            {isOpen && (
              <FileTreeNode
                node={d}
                expandedDirs={expandedDirs}
                toggleDir={toggleDir}
                activePath={activePath}
                pendingMap={pendingMap}
                onSelectFile={onSelectFile}
                onDeleteFile={onDeleteFile}
                depth={depth + 1}
              />
            )}
          </div>
        )
      })}
      {files.map((f) => {
        const isActive = f.path === activePath
        const hasPending = Boolean(pendingMap[f.path])
        return (
          <div
            key={f.path}
            style={{ paddingLeft: `${depth * 12 + 22}px` }}
            className={`group flex items-center justify-between py-1 pr-1.5 text-xs rounded transition-colors ${
              isActive
                ? 'bg-indigo-600/25 text-indigo-200 font-medium'
                : 'text-slate-400 hover:bg-slate-800/60 hover:text-slate-200'
            }`}
          >
            <button
              type="button"
              onClick={() => onSelectFile(f.path)}
              className="flex-1 flex items-center gap-2 min-w-0 text-left"
              title={f.path}
            >
              <FileCode2 size={13} className={isActive ? 'text-indigo-400 shrink-0' : 'text-sky-400/80 shrink-0'} />
              <span className="truncate">{f.name}</span>
              {hasPending && <span className="text-[10px] text-amber-400 font-bold ml-auto">M</span>}
            </button>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation()
                onDeleteFile(f.path)
              }}
              className="opacity-0 group-hover:opacity-100 p-0.5 text-slate-500 hover:text-rose-400"
              title={`Delete ${f.path}`}
            >
              <Trash2 size={11} />
            </button>
          </div>
        )
      })}
    </div>
  )
}

export default function AIIDEPage() {
  const { addToast } = useToast()
  const { data: cluster } = useQuery({
    queryKey: ['llm-status'],
    queryFn: getLLMStatus,
    refetchInterval: 10000,
  })

  const [projects, setProjects] = useState([])
  const [projectId, setProjectId] = useState(null)
  const [projectFiles, setProjectFiles] = useState([])
  const [expandedDirs, setExpandedDirs] = useState({})
  const [sidebarPane, setSidebarPane] = useState('explorer') // 'explorer' | 'search' | 'changes'
  const [newProjectName, setNewProjectName] = useState('')
  const [showNewProj, setShowNewProj] = useState(false)
  const [newFileName, setNewFileName] = useState('')
  const [showNewFile, setShowNewFile] = useState(false)

  // Search state
  const [searchQuery, setSearchQuery] = useState('')
  const [searchResults, setSearchResults] = useState([])
  const [searching, setSearching] = useState(false)

  // Tabs, Editor & Diff state
  const [openTabs, setOpenTabs] = useState([]) // [{ path, content, dirty }]
  const [activeTabPath, setActiveTabPath] = useState(null)
  const [viewMode, setViewMode] = useState('editor') // 'editor' | 'preview' | 'diff'
  const [saving, setSaving] = useState(false)
  const [cursorPos, setCursorPos] = useState({ ln: 1, col: 1 })

  // Antigravity Pending Changes Review state: { [path]: { path, oldContent, newContent, existed, added, removed } }
  const [pendingChanges, setPendingChanges] = useState({})
  const [changesExpanded, setChangesExpanded] = useState(true)

  // Bottom Drawer state (Terminal / Problems / Output)
  const [showDrawer, setShowDrawer] = useState(true)
  const [drawerTab, setDrawerTab] = useState('terminal') // 'terminal' | 'problems' | 'output'
  const [terminalLogs, setTerminalLogs] = useState([
    'CampuShare AI IDE Terminal ready. Run npm install, python, or pytest below.',
  ])
  const [problemsList, setProblemsList] = useState([])
  const [outputLogs, setOutputLogs] = useState([])
  const [terminalCmd, setTerminalCmd] = useState('')
  const [runningCmd, setRunningCmd] = useState(false)
  const [appRunning, setAppRunning] = useState(false)
  const [previewNonce, setPreviewNonce] = useState(0)

  // AI Chat state
  const [messages, setMessages] = useState([])
  const [prompt, setPrompt] = useState('')
  const [sending, setSending] = useState(false)
  const [liveStats, setLiveStats] = useState(null)

  const abortRef = useRef(null)
  const chatEndRef = useRef(null)
  const lineNumRef = useRef(null)

  const clusterReady = cluster?.status === 'ready'
  const pendingList = useMemo(() => Object.values(pendingChanges), [pendingChanges])

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages, sending])

  useEffect(() => {
    ;(async () => {
      try {
        const list = await listProjects()
        setProjects(list || [])
        if (list && list.length > 0) {
          await openProject(list[0].project_id)
        } else {
          const created = await createProject('my-app')
          await scaffoldProject(created.project_id, 'react-vite')
          const refreshed = await listProjects()
          setProjects(refreshed || [])
          await openProject(created.project_id)
        }
      } catch {
        // ignore initial load error if unauthenticated
      }
    })()
  }, [])

  const openProject = async (pid) => {
    setProjectId(pid)
    setOpenTabs([])
    setActiveTabPath(null)
    setPendingChanges({})
    setProblemsList([])
    setAppRunning(false)
    const files = await listProjectFiles(pid)
    setProjectFiles(files || [])
    const preferred =
      files.find((f) => f.endsWith('App.jsx') || f.endsWith('main.py') || f.endsWith('page.tsx')) || files[0]
    if (preferred) await openFileInTab(preferred, pid)
  }

  const openFileInTab = async (path, pidOverride = null) => {
    const pid = pidOverride || projectId
    if (!pid) return
    const existing = openTabs.find((t) => t.path === path)
    if (existing) {
      setActiveTabPath(path)
      if (viewMode === 'preview') setViewMode('editor')
      return
    }
    try {
      const res = await readProjectFile(pid, path)
      setOpenTabs((prev) => [...prev, { path, content: res.content || '', dirty: false }])
      setActiveTabPath(path)
      if (viewMode === 'preview') setViewMode('editor')
    } catch (err) {
      addToast(err?.message || `Could not open ${path}`, 'error')
    }
  }

  const closeTab = (path, e) => {
    e.stopPropagation()
    setOpenTabs((prev) => {
      const next = prev.filter((t) => t.path !== path)
      if (activeTabPath === path) {
        setActiveTabPath(next.length ? next[next.length - 1].path : null)
      }
      return next
    })
  }

  const activeTab = useMemo(
    () => openTabs.find((t) => t.path === activeTabPath) || null,
    [openTabs, activeTabPath]
  )

  const updateActiveContent = (newText) => {
    setOpenTabs((prev) =>
      prev.map((t) => (t.path === activeTabPath ? { ...t, content: newText, dirty: true } : t))
    )
  }

  const saveActiveFile = async () => {
    if (!projectId || !activeTab) return
    setSaving(true)
    try {
      const res = await writeProjectFile(projectId, activeTab.path, activeTab.content)
      setProjectFiles(res.files || [])
      setOpenTabs((prev) =>
        prev.map((t) => (t.path === activeTab.path ? { ...t, dirty: false } : t))
      )
      addToast(`Saved ${activeTab.path}`, 'success')
    } catch (err) {
      addToast(err?.message || 'Save failed', 'error')
    } finally {
      setSaving(false)
    }
  }

  const handleDeleteWorkspaceFile = async (path) => {
    if (!projectId) return
    try {
      const res = await deleteProjectFile(projectId, path)
      setProjectFiles(res.files || [])
      setOpenTabs((prev) => prev.filter((t) => t.path !== path))
      if (activeTabPath === path) setActiveTabPath(null)
      addToast(`Deleted ${path}`, 'info')
    } catch (err) {
      addToast(err?.message || 'Delete failed', 'error')
    }
  }

  const handleSearch = async (e) => {
    e.preventDefault()
    if (!projectId || !searchQuery.trim()) return
    setSearching(true)
    try {
      const matches = await searchProjectFiles(projectId, searchQuery.trim())
      setSearchResults(matches || [])
    } catch (err) {
      addToast(err?.message || 'Search failed', 'error')
    } finally {
      setSearching(false)
    }
  }

  const updateCursorFromTarget = (el) => {
    const text = el.value.slice(0, el.selectionStart)
    const lines = text.split('\n')
    setCursorPos({ ln: lines.length, col: lines[lines.length - 1].length + 1 })
  }

  const handleEditorKeyDown = (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
      e.preventDefault()
      saveActiveFile()
    } else if (e.key === 'Tab') {
      e.preventDefault()
      const el = e.target
      const start = el.selectionStart
      const end = el.selectionEnd
      const val = activeTab.content
      updateActiveContent(val.slice(0, start) + '  ' + val.slice(end))
      requestAnimationFrame(() => {
        el.selectionStart = el.selectionEnd = start + 2
      })
    }
  }

  const handleCreateProject = async (e) => {
    e.preventDefault()
    const name = newProjectName.trim()
    if (!name) return
    const created = await createProject(name)
    await scaffoldProject(created.project_id, 'react-vite')
    const list = await listProjects()
    setProjects(list || [])
    setNewProjectName('')
    setShowNewProj(false)
    await openProject(created.project_id)
  }

  const handleCreateFile = async (e) => {
    e.preventDefault()
    const path = newFileName.trim()
    if (!path || !projectId) return
    const res = await writeProjectFile(projectId, path, '')
    setProjectFiles(res.files || [])
    setNewFileName('')
    setShowNewFile(false)
    await openFileInTab(path)
  }

  const handleScaffold = async (stack) => {
    if (!projectId) return
    const res = await scaffoldProject(projectId, stack)
    setProjectFiles(res.files || [])
    setTerminalLogs((prev) => [...prev, `$ scaffold ${stack} (${(res.files || []).length} files)`])
    addToast(`Scaffolded ${stack}`, 'success')
  }

  const handleRunApp = async () => {
    if (!projectId) return
    try {
      const res = await serveProject(projectId)
      setAppRunning(true)
      setPreviewNonce((n) => n + 1)
      setViewMode('preview')
      setOutputLogs((prev) => [...prev, `Server started on port ${res.port}`])
      addToast('App running in Preview!', 'success')
    } catch (err) {
      const msg = err?.response?.data?.detail || err.message || 'Failed to start app'
      setProblemsList((prev) => [...prev, msg])
      setDrawerTab('problems')
      addToast(msg, 'error')
    }
  }

  const handleStopApp = async () => {
    if (!projectId) return
    await stopServedProject(projectId)
    setAppRunning(false)
    addToast('App stopped.', 'info')
  }

  const handleRunTerminal = async (e) => {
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
        `$ ${cmd}\n[exit ${res.exit_code}] ${res.stdout || ''}${res.stderr || ''}`.trim(),
      ])
      if (res.exit_code !== 0 && res.stderr) {
        setProblemsList((prev) => [...prev, `${cmd}: ${res.stderr.slice(0, 300)}`])
      }
    } catch (err) {
      setTerminalLogs((prev) => [...prev, `$ ${cmd}\n[error] ${err.message}`])
    } finally {
      setRunningCmd(false)
    }
  }

  const recordPendingChange = (path, oldContent, newContent, existed) => {
    const { added, removed } = computeLineDiff(oldContent, newContent)
    setPendingChanges((prev) => {
      const prior = prev[path]
      const baseOld = prior ? prior.oldContent : oldContent
      const baseExisted = prior ? prior.existed : existed
      const diff = computeLineDiff(baseOld, newContent)
      return {
        ...prev,
        [path]: {
          path,
          oldContent: baseOld,
          newContent,
          existed: baseExisted,
          added: diff.added || added,
          removed: diff.removed || removed,
        },
      }
    })
  }

  const acceptChange = (path) => {
    setPendingChanges((prev) => {
      const next = { ...prev }
      delete next[path]
      return next
    })
    if (viewMode === 'diff' && activeTabPath === path) setViewMode('editor')
  }

  const rejectChange = async (path) => {
    const ch = pendingChanges[path]
    if (!ch || !projectId) return
    try {
      if (ch.existed) {
        const res = await writeProjectFile(projectId, path, ch.oldContent)
        setProjectFiles(res.files || [])
        setOpenTabs((prev) =>
          prev.map((t) => (t.path === path ? { ...t, content: ch.oldContent, dirty: false } : t))
        )
      } else {
        const res = await deleteProjectFile(projectId, path)
        setProjectFiles(res.files || [])
        setOpenTabs((prev) => prev.filter((t) => t.path !== path))
        if (activeTabPath === path) setActiveTabPath(null)
      }
      acceptChange(path)
      addToast(`Reverted ${path}`, 'info')
    } catch (err) {
      addToast(err?.message || `Failed to revert ${path}`, 'error')
    }
  }

  const acceptAllChanges = () => {
    setPendingChanges({})
    if (viewMode === 'diff') setViewMode('editor')
    addToast('Accepted all AI changes.', 'success')
  }

  const rejectAllChanges = async () => {
    for (const p of Object.keys(pendingChanges)) {
      await rejectChange(p)
    }
  }

  const executeToolCall = async (call) => {
    const args = call.arguments || {}
    if (call.name === 'list_files') {
      const files = await listProjectFiles(projectId)
      setProjectFiles(files)
      return files.join('\n') || '(empty)'
    }
    if (call.name === 'search_files') {
      const matches = await searchProjectFiles(projectId, args.q || '')
      return matches.length
        ? matches.map((m) => `${m.path}:${m.line}: ${m.text}`).join('\n')
        : 'No matches found.'
    }
    if (call.name === 'read_file') {
      const res = await readProjectFile(projectId, args.path)
      return res.content
    }
    if (call.name === 'delete_file') {
      const res = await deleteProjectFile(projectId, args.path)
      setProjectFiles(res.files || [])
      setOpenTabs((prev) => prev.filter((t) => t.path !== args.path))
      setOutputLogs((prev) => [...prev, `Deleted ${args.path}`])
      return `Deleted ${args.path}`
    }
    if (call.name === 'edit_file') {
      let oldContent = ''
      try {
        const cur = await readProjectFile(projectId, args.path)
        oldContent = cur.content || ''
      } catch {
        return `File not found: ${args.path}`
      }
      const res = await editProjectFile(projectId, args.path, args.target, args.replacement)
      setProjectFiles(res.files || [])
      recordPendingChange(args.path, oldContent, res.content, true)
      setOpenTabs((prev) => {
        const exists = prev.some((t) => t.path === args.path)
        if (exists) {
          return prev.map((t) =>
            t.path === args.path ? { ...t, content: res.content, dirty: false } : t
          )
        }
        return [...prev, { path: args.path, content: res.content, dirty: false }]
      })
      setActiveTabPath(args.path)
      setOutputLogs((prev) => [...prev, `Edited ${args.path}`])
      return `Edited ${args.path} successfully.`
    }
    if (call.name === 'write_file') {
      let oldContent = ''
      let existed = false
      try {
        const cur = await readProjectFile(projectId, args.path)
        oldContent = cur.content || ''
        existed = true
      } catch {
        existed = false
      }
      const newContent = args.content || ''
      const res = await writeProjectFile(projectId, args.path, newContent)
      setProjectFiles(res.files || [])
      recordPendingChange(args.path, oldContent, newContent, existed)
      setOpenTabs((prev) => {
        const exists = prev.some((t) => t.path === args.path)
        if (exists) {
          return prev.map((t) =>
            t.path === args.path ? { ...t, content: newContent, dirty: false } : t
          )
        }
        return [...prev, { path: args.path, content: newContent, dirty: false }]
      })
      setActiveTabPath(args.path)
      setOutputLogs((prev) => [...prev, `Wrote ${args.path} (${res.bytes} bytes)`])
      return `Wrote ${res.bytes} bytes to ${args.path}`
    }
    if (call.name === 'run_command') {
      const res = await runProjectCommand(projectId, args.command)
      setProjectFiles(res.files || [])
      setTerminalLogs((prev) => [
        ...prev,
        `$ ${args.command}\n[exit ${res.exit_code}] ${res.stdout || ''}${res.stderr || ''}`.trim(),
      ])
      if (res.exit_code !== 0 && res.stderr) {
        setProblemsList((prev) => [...prev, `${args.command}: ${res.stderr.slice(0, 300)}`])
      }
      return `Exit code: ${res.exit_code}\n${res.stdout || ''}\n${res.stderr || ''}`.trim()
    }
    return `Unknown tool: ${call.name}`
  }

  const handleSendPrompt = async (e) => {
    e.preventDefault()
    const text = prompt.trim()
    if (!text || sending || !clusterReady || !projectId) return

    const nextMessages = [...messages, { role: 'user', content: text }]
    setMessages([...nextMessages, { role: 'assistant', content: '🧠 **[Planner Agent]** Analyzing workspace...' }])
    setPrompt('')
    setSending(true)
    setProblemsList([])

    const controller = new AbortController()
    abortRef.current = controller
    const startedAt = performance.now()
    let tokenCount = 0

    try {
      const files = await listProjectFiles(projectId)
      const planText = await streamChatCompletion(
        [
          {
            role: 'system',
            content: 'You are the Planner Agent. List exact files to read/edit/create in 3-5 concise bullets. No code yet.',
          },
          { role: 'user', content: `Task: ${text}\nWorkspace files:\n${files.join('\n')}` },
        ],
        cluster?.model || 'local-model',
        (partial) => {
          setMessages([
            ...nextMessages,
            { role: 'assistant', content: `🧠 **[Planner Agent]**\n${partial}` },
          ])
        },
        { signal: controller.signal, temperature: 0.2 }
      )

      let displayMessages = [
        ...nextMessages,
        { role: 'assistant', content: `🧠 **[Planner Agent]**\n${planText}` },
        { role: 'assistant', content: '' },
      ]
      let loopMessages = [
        {
          role: 'system',
          content: `${IDE_SYSTEM_PROMPT}\n\nPlan:\n${planText}\n\nWorkspace files:\n${files.join('\n')}`,
        },
        ...nextMessages,
      ]

      for (let step = 0; step < 10; step++) {
        const reply = await streamChatCompletion(
          loopMessages,
          cluster?.model || 'local-model',
          (partial) => {
            tokenCount += 1
            const elapsed = Math.max(0.1, (performance.now() - startedAt) / 1000)
            setLiveStats({ tokPerSec: (tokenCount / elapsed).toFixed(1) })
            setMessages([...displayMessages.slice(0, -1), { role: 'assistant', content: partial }])
          },
          { signal: controller.signal, temperature: 0.2 }
        )

        const toolCalls = parseToolCallsFromText(reply)
        displayMessages = [...displayMessages.slice(0, -1), { role: 'assistant', content: reply }]
        setMessages(displayMessages)
        loopMessages = [...loopMessages, { role: 'assistant', content: reply }]

        if (!toolCalls.length) break

        const results = []
        for (const tc of toolCalls) {
          const out = await executeToolCall(tc)
          results.push(`[${tc.name} output]\n${out}`)
        }
        loopMessages.push({ role: 'user', content: results.join('\n\n') })
        displayMessages = [...displayMessages, { role: 'assistant', content: '' }]
      }
    } catch (err) {
      if (err?.name !== 'AbortError') {
        const msg = err?.message || 'AI request failed'
        addToast(msg, 'error')
        setMessages([...nextMessages, { role: 'assistant', content: `Error: ${msg}` }])
      }
    } finally {
      abortRef.current = null
      setSending(false)
    }
  }

  const fileTree = useMemo(() => buildFileTree(projectFiles), [projectFiles])
  const lineCount = activeTab ? Math.max(1, activeTab.content.split('\n').length) : 1
  const activePending = activeTab ? pendingChanges[activeTab.path] : null

  return (
    <div className="-m-4 md:-m-6 h-[calc(100vh-3.5rem)] md:h-screen flex flex-col bg-[#0d1117] text-slate-200 overflow-hidden">
      {/* Top IDE Toolbar */}
      <div className="h-11 px-3 bg-[#161b22] border-b border-slate-800 flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <div className="flex items-center gap-1.5 font-bold text-xs text-white shrink-0">
            <Sparkles size={15} className="text-indigo-400" />
            <span>CampuShare IDE</span>
          </div>

          <select
            value={projectId || ''}
            onChange={(e) => openProject(e.target.value)}
            className="px-2 py-1 rounded bg-[#0d1117] border border-slate-700 text-xs text-slate-200 focus:outline-none"
          >
            {projects.map((p) => (
              <option key={p.project_id} value={p.project_id}>
                {p.project_id}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={() => setShowNewProj((v) => !v)}
            className="p-1 rounded hover:bg-slate-800 text-slate-400 hover:text-white"
            title="New Project"
          >
            <Plus size={14} />
          </button>

          {showNewProj && (
            <form onSubmit={handleCreateProject} className="flex items-center gap-1">
              <input
                value={newProjectName}
                onChange={(e) => setNewProjectName(e.target.value)}
                placeholder="project-name"
                className="px-2 py-0.5 rounded bg-[#0d1117] border border-slate-700 text-xs text-white w-28"
              />
              <button type="submit" className="px-2 py-0.5 rounded bg-indigo-600 text-xs text-white">
                Create
              </button>
            </form>
          )}

          <div className="hidden xl:flex items-center gap-1 ml-2">
            {['react-vite', 'fastapi-web', 'nextjs', 'mern'].map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => handleScaffold(st)}
                className="px-2 py-0.5 rounded bg-slate-800/80 hover:bg-slate-700 text-[11px] text-slate-300 border border-slate-700/60"
              >
                + {st}
              </button>
            ))}
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <div className="inline-flex rounded-md bg-[#0d1117] p-0.5 border border-slate-800">
            <button
              type="button"
              onClick={() => setViewMode('editor')}
              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-xs font-medium ${
                viewMode === 'editor' ? 'bg-slate-800 text-white' : 'text-slate-400 hover:text-white'
              }`}
            >
              <Code2 size={12} />
              Editor
            </button>
            {activePending && (
              <button
                type="button"
                onClick={() => setViewMode('diff')}
                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-xs font-medium ${
                  viewMode === 'diff' ? 'bg-amber-600 text-white' : 'text-amber-400 hover:text-amber-300'
                }`}
              >
                <GitCompare size={12} />
                Diff
              </button>
            )}
            <button
              type="button"
              onClick={() => setViewMode('preview')}
              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-xs font-medium ${
                viewMode === 'preview' ? 'bg-indigo-600 text-white' : 'text-slate-400 hover:text-white'
              }`}
            >
              <Eye size={12} />
              Preview
            </button>
          </div>

          {!appRunning ? (
            <button
              type="button"
              onClick={handleRunApp}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-medium"
            >
              <Play size={12} />
              Run
            </button>
          ) : (
            <button
              type="button"
              onClick={handleStopApp}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-rose-600 hover:bg-rose-500 text-white text-xs font-medium"
            >
              <Square size={12} />
              Stop
            </button>
          )}

          {projectId && (
            <button
              type="button"
              onClick={() => downloadProjectZip(projectId)}
              className="p-1.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-300"
              title="Download Project .zip"
            >
              <Download size={13} />
            </button>
          )}

          <span
            className={`px-2 py-0.5 rounded-full text-[11px] font-medium border ${
              clusterReady
                ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/30'
                : 'bg-slate-800 text-slate-400 border-slate-700'
            }`}
          >
            {clusterReady ? `AI: ${cluster?.model}` : 'AI Offline'}
          </span>
        </div>
      </div>

      {/* 3-Pane IDE Body + Activity Bar */}
      <div className="flex-1 flex overflow-hidden">
        {/* Far-Left Activity Bar */}
        <div className="w-11 bg-[#0d1117] border-r border-slate-800 flex flex-col items-center py-2 gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setSidebarPane('explorer')}
            className={`p-2 rounded-lg transition-colors ${
              sidebarPane === 'explorer' ? 'text-white bg-slate-800' : 'text-slate-500 hover:text-slate-200'
            }`}
            title="Explorer"
          >
            <Files size={18} />
          </button>
          <button
            type="button"
            onClick={() => setSidebarPane('search')}
            className={`p-2 rounded-lg transition-colors ${
              sidebarPane === 'search' ? 'text-white bg-slate-800' : 'text-slate-500 hover:text-slate-200'
            }`}
            title="Search Workspace"
          >
            <Search size={18} />
          </button>
          <button
            type="button"
            onClick={() => setSidebarPane('changes')}
            className={`relative p-2 rounded-lg transition-colors ${
              sidebarPane === 'changes' ? 'text-white bg-slate-800' : 'text-slate-500 hover:text-slate-200'
            }`}
            title="Pending AI Changes"
          >
            <GitCompare size={18} />
            {pendingList.length > 0 && (
              <span className="absolute -top-0.5 -right-0.5 px-1 min-w-[16px] h-4 rounded-full bg-indigo-600 text-[10px] font-bold text-white flex items-center justify-center">
                {pendingList.length}
              </span>
            )}
          </button>
        </div>

        {/* Left Sidebar (Explorer / Search / Changes) */}
        <aside className="w-56 bg-[#161b22] border-r border-slate-800 flex flex-col shrink-0">
          {sidebarPane === 'explorer' && (
            <>
              <div className="px-3 py-2 border-b border-slate-800 flex items-center justify-between text-[11px] font-semibold tracking-wider text-slate-400">
                <span>EXPLORER</span>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => setShowNewFile((v) => !v)}
                    className="p-1 rounded hover:bg-slate-800 text-slate-400 hover:text-white"
                    title="New File"
                  >
                    <FilePlus size={13} />
                  </button>
                  <button
                    type="button"
                    onClick={() => projectId && listProjectFiles(projectId).then(setProjectFiles)}
                    className="p-1 rounded hover:bg-slate-800 text-slate-400 hover:text-white"
                    title="Refresh"
                  >
                    <RefreshCw size={13} />
                  </button>
                </div>
              </div>

              {showNewFile && (
                <form onSubmit={handleCreateFile} className="p-2 border-b border-slate-800 flex gap-1">
                  <input
                    value={newFileName}
                    onChange={(e) => setNewFileName(e.target.value)}
                    placeholder="src/Page.jsx"
                    className="flex-1 min-w-0 px-2 py-1 rounded bg-[#0d1117] border border-slate-700 text-xs text-white"
                  />
                  <button type="submit" className="px-2 py-1 rounded bg-indigo-600 text-xs text-white">
                    Add
                  </button>
                </form>
              )}

              <div className="flex-1 overflow-y-auto p-1.5">
                {projectFiles.length === 0 ? (
                  <p className="text-xs text-slate-500 p-2">Empty workspace.</p>
                ) : (
                  <FileTreeNode
                    node={fileTree}
                    expandedDirs={expandedDirs}
                    toggleDir={(p) =>
                      setExpandedDirs((prev) => ({ ...prev, [p]: prev[p] === false }))
                    }
                    activePath={activeTabPath}
                    pendingMap={pendingChanges}
                    onSelectFile={(p) => openFileInTab(p)}
                    onDeleteFile={handleDeleteWorkspaceFile}
                  />
                )}
              </div>
            </>
          )}

          {sidebarPane === 'search' && (
            <>
              <div className="px-3 py-2 border-b border-slate-800 text-[11px] font-semibold tracking-wider text-slate-400">
                SEARCH
              </div>
              <form onSubmit={handleSearch} className="p-2 border-b border-slate-800 flex gap-1">
                <input
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search text..."
                  className="flex-1 min-w-0 px-2 py-1 rounded bg-[#0d1117] border border-slate-700 text-xs text-white"
                />
                <button type="submit" className="px-2 py-1 rounded bg-indigo-600 text-xs text-white">
                  {searching ? '...' : 'Go'}
                </button>
              </form>
              <div className="flex-1 overflow-y-auto p-1.5 space-y-1">
                {searchResults.map((m, idx) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => openFileInTab(m.path)}
                    className="w-full text-left p-1.5 rounded hover:bg-slate-800/70 text-xs"
                  >
                    <div className="text-indigo-300 font-mono truncate">
                      {m.path}:{m.line}
                    </div>
                    <div className="text-slate-400 truncate text-[11px]">{m.text}</div>
                  </button>
                ))}
              </div>
            </>
          )}

          {sidebarPane === 'changes' && (
            <>
              <div className="px-3 py-2 border-b border-slate-800 text-[11px] font-semibold tracking-wider text-slate-400">
                CHANGES ({pendingList.length})
              </div>
              <div className="flex-1 overflow-y-auto p-2 space-y-1.5">
                {pendingList.length === 0 ? (
                  <p className="text-xs text-slate-500 p-2">No pending AI changes.</p>
                ) : (
                  pendingList.map((ch) => (
                    <div
                      key={ch.path}
                      className="p-2 rounded bg-[#0d1117] border border-slate-800 text-xs space-y-1.5"
                    >
                      <button
                        type="button"
                        onClick={() => {
                          openFileInTab(ch.path)
                          setViewMode('diff')
                        }}
                        className="w-full text-left font-mono text-slate-200 truncate hover:text-indigo-300"
                      >
                        {ch.path}
                      </button>
                      <div className="flex items-center justify-between text-[11px]">
                        <span>
                          <span className="text-emerald-400">+{ch.added}</span>{' '}
                          <span className="text-rose-400">-{ch.removed}</span>
                        </span>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => rejectChange(ch.path)}
                            className="text-slate-400 hover:text-rose-400"
                            title="Reject"
                          >
                            <RotateCcw size={12} />
                          </button>
                          <button
                            type="button"
                            onClick={() => acceptChange(ch.path)}
                            className="text-slate-400 hover:text-emerald-400"
                            title="Accept"
                          >
                            <Check size={12} />
                          </button>
                        </div>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </>
          )}
        </aside>

        {/* Center: Editor / Diff / Preview + Bottom Drawer */}
        <main className="flex-1 flex flex-col min-w-0 bg-[#0d1117]">
          {viewMode === 'preview' ? (
            <div className="flex-1 bg-white">
              {appRunning && projectId ? (
                <iframe
                  key={previewNonce}
                  title="IDE Live Preview"
                  src={getPreviewUrl(projectId)}
                  className="w-full h-full border-0"
                />
              ) : (
                <div className="h-full bg-[#0d1117] flex flex-col items-center justify-center text-slate-400 text-sm gap-3">
                  <Eye size={32} className="text-slate-600" />
                  <p>Click <strong>Run</strong> in the top bar to launch and preview your app.</p>
                </div>
              )}
            </div>
          ) : (
            <>
              {/* Open File Tabs */}
              <div className="h-9 bg-[#161b22] border-b border-slate-800 flex items-center justify-between px-1 shrink-0">
                <div className="flex items-center overflow-x-auto">
                  {openTabs.map((t) => {
                    const isActive = t.path === activeTabPath
                    const fname = t.path.split('/').pop()
                    return (
                      <div
                        key={t.path}
                        onClick={() => setActiveTabPath(t.path)}
                        className={`group flex items-center gap-2 px-3 py-1.5 text-xs border-r border-slate-800 cursor-pointer select-none ${
                          isActive
                            ? 'bg-[#0d1117] text-white border-t-2 border-t-indigo-500'
                            : 'text-slate-400 hover:bg-slate-800/50'
                        }`}
                      >
                        <FileCode2 size={12} className="text-sky-400" />
                        <span>{fname}</span>
                        {t.dirty && <span className="w-1.5 h-1.5 rounded-full bg-amber-400" />}
                        <button
                          type="button"
                          onClick={(e) => closeTab(t.path, e)}
                          className="opacity-60 hover:opacity-100 hover:text-rose-400"
                        >
                          <X size={12} />
                        </button>
                      </div>
                    )
                  })}
                </div>

                {activeTab && viewMode === 'editor' && (
                  <button
                    type="button"
                    onClick={saveActiveFile}
                    disabled={saving || !activeTab.dirty}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-indigo-600 hover:bg-indigo-500 text-white text-[11px] font-medium disabled:opacity-40 mr-1"
                  >
                    <Save size={11} />
                    {saving ? 'Saving' : 'Save'}
                  </button>
                )}
              </div>

              {/* Editor or Diff View */}
              {viewMode === 'diff' && activePending ? (
                <div className="flex-1 overflow-auto p-3 font-mono text-xs bg-[#0d1117] space-y-0.5">
                  <div className="mb-2 pb-2 border-b border-slate-800 flex items-center justify-between text-slate-400">
                    <span>Diff: {activePending.path}</span>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() => rejectChange(activePending.path)}
                        className="px-2 py-0.5 rounded bg-rose-600/20 text-rose-300 hover:bg-rose-600/30"
                      >
                        Reject
                      </button>
                      <button
                        type="button"
                        onClick={() => acceptChange(activePending.path)}
                        className="px-2 py-0.5 rounded bg-emerald-600/20 text-emerald-300 hover:bg-emerald-600/30"
                      >
                        Accept
                      </button>
                    </div>
                  </div>
                  {activePending.oldContent &&
                    activePending.oldContent.split('\n').map((line, i) => (
                      <div key={`old-${i}`} className="bg-rose-500/10 text-rose-300 px-2 whitespace-pre-wrap">
                        - {line}
                      </div>
                    ))}
                  {activePending.newContent.split('\n').map((line, i) => (
                    <div key={`new-${i}`} className="bg-emerald-500/10 text-emerald-300 px-2 whitespace-pre-wrap">
                      + {line}
                    </div>
                  ))}
                </div>
              ) : (
                <div className="flex-1 flex overflow-hidden relative">
                  {activeTab ? (
                    <>
                      <div
                        ref={lineNumRef}
                        className="w-12 py-3 pr-2 text-right font-mono text-xs leading-6 text-slate-600 bg-[#0d1117] border-r border-slate-800/60 select-none overflow-hidden"
                      >
                        {Array.from({ length: lineCount }, (_, i) => (
                          <div key={i}>{i + 1}</div>
                        ))}
                      </div>
                      <textarea
                        value={activeTab.content}
                        onChange={(e) => {
                          updateActiveContent(e.target.value)
                          updateCursorFromTarget(e.target)
                        }}
                        onClick={(e) => updateCursorFromTarget(e.target)}
                        onKeyUp={(e) => updateCursorFromTarget(e.target)}
                        onKeyDown={handleEditorKeyDown}
                        onScroll={(e) => {
                          if (lineNumRef.current) lineNumRef.current.scrollTop = e.target.scrollTop
                        }}
                        spellCheck={false}
                        className="flex-1 bg-[#0d1117] text-slate-100 p-3 font-mono text-xs leading-6 resize-none focus:outline-none overflow-auto"
                      />
                    </>
                  ) : (
                    <div className="flex-1 flex items-center justify-center text-slate-500 text-xs">
                      Select a file from Explorer or ask the AI to create one.
                    </div>
                  )}
                </div>
              )}
            </>
          )}

          {/* Bottom Drawer (TERMINAL / PROBLEMS / OUTPUT) */}
          {showDrawer ? (
            <div className="h-44 border-t border-slate-800 bg-[#0b0f14] flex flex-col shrink-0">
              <div className="px-3 py-1 bg-[#161b22] border-b border-slate-800 flex items-center justify-between text-[11px]">
                <div className="flex items-center gap-4">
                  <button
                    type="button"
                    onClick={() => setDrawerTab('terminal')}
                    className={`flex items-center gap-1.5 font-semibold pb-0.5 ${
                      drawerTab === 'terminal' ? 'text-white border-b border-indigo-400' : 'text-slate-500 hover:text-slate-300'
                    }`}
                  >
                    <TerminalIcon size={12} className="text-emerald-400" />
                    TERMINAL
                  </button>
                  <button
                    type="button"
                    onClick={() => setDrawerTab('output')}
                    className={`font-semibold pb-0.5 ${
                      drawerTab === 'output' ? 'text-white border-b border-indigo-400' : 'text-slate-500 hover:text-slate-300'
                    }`}
                  >
                    OUTPUT
                  </button>
                  <button
                    type="button"
                    onClick={() => setDrawerTab('problems')}
                    className={`flex items-center gap-1 font-semibold pb-0.5 ${
                      drawerTab === 'problems' ? 'text-white border-b border-indigo-400' : 'text-slate-500 hover:text-slate-300'
                    }`}
                  >
                    <AlertTriangle size={11} className={problemsList.length ? 'text-amber-400' : 'text-slate-500'} />
                    PROBLEMS ({problemsList.length})
                  </button>
                </div>
                <button type="button" onClick={() => setShowDrawer(false)} className="text-slate-400 hover:text-white">
                  <X size={13} />
                </button>
              </div>

              {drawerTab === 'terminal' && (
                <>
                  <div className="flex-1 overflow-y-auto p-2.5 font-mono text-xs text-emerald-300 space-y-1.5">
                    {terminalLogs.map((l, i) => (
                      <pre key={i} className="whitespace-pre-wrap leading-relaxed">
                        {l}
                      </pre>
                    ))}
                  </div>
                  <form
                    onSubmit={handleRunTerminal}
                    className="px-2.5 py-1.5 border-t border-slate-800/80 flex items-center gap-2 bg-[#0d1117]"
                  >
                    <span className="text-emerald-400 font-mono text-xs">$</span>
                    <input
                      value={terminalCmd}
                      onChange={(e) => setTerminalCmd(e.target.value)}
                      disabled={!projectId || runningCmd}
                      placeholder="Type command (e.g. npm install, python -m py_compile backend/main.py)..."
                      className="flex-1 bg-transparent text-xs font-mono text-slate-100 focus:outline-none"
                    />
                  </form>
                </>
              )}

              {drawerTab === 'output' && (
                <div className="flex-1 overflow-y-auto p-2.5 font-mono text-xs text-slate-300 space-y-1">
                  {outputLogs.length === 0 ? 'No output yet.' : outputLogs.map((o, i) => <div key={i}>{o}</div>)}
                </div>
              )}

              {drawerTab === 'problems' && (
                <div className="flex-1 overflow-y-auto p-2.5 font-mono text-xs text-amber-300 space-y-1">
                  {problemsList.length === 0 ? (
                    <span className="text-slate-500">No problems detected.</span>
                  ) : (
                    problemsList.map((p, i) => <div key={i}>{p}</div>)
                  )}
                </div>
              )}
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setShowDrawer(true)}
              className="h-6 px-3 bg-[#161b22] border-t border-slate-800 text-[11px] text-slate-400 hover:text-white flex items-center gap-1.5 shrink-0"
            >
              <TerminalIcon size={11} />
              Terminal
            </button>
          )}

          {/* Bottom Editor Status Bar */}
          <div className="h-6 px-3 bg-[#161b22] border-t border-slate-800 flex items-center justify-between text-[11px] text-slate-500 shrink-0">
            <span>{activeTab ? activeTab.path : 'No file open'}</span>
            <span>
              Ln {cursorPos.ln}, Col {cursorPos.col} • Spaces: 2 • UTF-8
            </span>
          </div>
        </main>

        {/* Right Pane: Antigravity AI Assistant + Pending Changes Review Bar */}
        <aside className="w-80 xl:w-96 bg-[#161b22] border-l border-slate-800 flex flex-col shrink-0">
          <div className="px-3.5 py-2.5 border-b border-slate-800 flex items-center justify-between">
            <span className="text-xs font-semibold text-white flex items-center gap-1.5">
              <Sparkles size={14} className="text-indigo-400" />
              Antigravity Agent
            </span>
            <div className="flex items-center gap-2">
              {liveStats && (
                <span className="text-[10px] font-mono text-emerald-400">
                  ⚡ {liveStats.tokPerSec} tok/s
                </span>
              )}
              {messages.length > 0 && (
                <button
                  type="button"
                  onClick={() => setMessages([])}
                  className="text-slate-500 hover:text-rose-400"
                  title="Clear chat"
                >
                  <Trash2 size={13} />
                </button>
              )}
            </div>
          </div>

          <div className="flex-1 overflow-y-auto p-3 space-y-3">
            {messages.length === 0 ? (
              <div className="text-xs text-slate-400 text-center py-10 px-3 space-y-2">
                <p>
                  {clusterReady
                    ? 'Ask the AI Agent to read, edit, create, or debug any file in your workspace.'
                    : 'Start your AI Cluster in the AI Cluster tab first.'}
                </p>
              </div>
            ) : (
              messages.map((m, i) => (
                <div
                  key={i}
                  className={`rounded-lg p-2.5 text-xs ${
                    m.role === 'user'
                      ? 'bg-indigo-600 text-white ml-6 whitespace-pre-wrap'
                      : 'bg-[#0d1117] text-slate-200 border border-slate-800 mr-2'
                  }`}
                >
                  {m.role === 'user' ? (
                    m.content
                  ) : m.content ? (
                    <ChatMessageContent content={m.content} />
                  ) : (
                    <span className="inline-flex items-center gap-1.5 text-slate-400">
                      <Loader2 size={12} className="animate-spin" />
                      Thinking...
                    </span>
                  )}
                </div>
              ))
            )}
            <div ref={chatEndRef} />
          </div>

          {/* Antigravity Pending Changes Review Bar */}
          {pendingList.length > 0 && (
            <div className="border-t border-slate-800 bg-[#0d1117] text-xs">
              {changesExpanded && (
                <div className="max-h-36 overflow-y-auto divide-y divide-slate-800/60">
                  {pendingList.map((ch) => (
                    <div
                      key={ch.path}
                      className="px-3 py-1.5 flex items-center justify-between gap-2 hover:bg-slate-800/40"
                    >
                      <button
                        type="button"
                        onClick={() => {
                          openFileInTab(ch.path)
                          setViewMode('diff')
                        }}
                        className="flex items-center gap-2 min-w-0 text-left"
                      >
                        <span className="w-2 h-2 rounded-full bg-amber-400 shrink-0" />
                        <span className="text-emerald-400 font-mono text-[11px]">+{ch.added}</span>
                        <span className="text-rose-400 font-mono text-[11px]">-{ch.removed}</span>
                        <span className="text-slate-200 truncate font-medium">{ch.path.split('/').pop()}</span>
                      </button>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => rejectChange(ch.path)}
                          className="text-slate-400 hover:text-rose-400"
                          title="Reject file change"
                        >
                          <RotateCcw size={12} />
                        </button>
                        <button
                          type="button"
                          onClick={() => acceptChange(ch.path)}
                          className="text-slate-400 hover:text-emerald-400"
                          title="Accept file change"
                        >
                          <Check size={12} />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              <div className="px-3 py-2 bg-[#161b22] border-t border-slate-800 flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => setChangesExpanded((v) => !v)}
                  className="flex items-center gap-1.5 text-slate-300 hover:text-white font-medium"
                >
                  <span>{pendingList.length} {pendingList.length === 1 ? 'File' : 'Files'} With Changes</span>
                  {changesExpanded ? <ChevronDown size={13} /> : <ChevronUp size={13} />}
                </button>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={rejectAllChanges}
                    className="px-2 py-1 rounded text-slate-300 hover:text-white hover:bg-slate-800 text-[11px] font-medium"
                  >
                    Reject all
                  </button>
                  <button
                    type="button"
                    onClick={acceptAllChanges}
                    className="px-2.5 py-1 rounded bg-sky-600 hover:bg-sky-500 text-white text-[11px] font-semibold"
                  >
                    Accept all
                  </button>
                </div>
              </div>
            </div>
          )}

          <form onSubmit={handleSendPrompt} className="p-2.5 border-t border-slate-800 flex gap-2">
            <input
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              disabled={!clusterReady || sending}
              placeholder={clusterReady ? 'Ask anything, edit files, build apps...' : 'Start AI Cluster first...'}
              className="flex-1 min-w-0 px-3 py-2 rounded-lg bg-[#0d1117] border border-slate-700 text-xs text-white focus:outline-none focus:border-indigo-500 disabled:opacity-50"
            />
            {sending ? (
              <button
                type="button"
                onClick={() => abortRef.current?.abort()}
                className="px-3 py-2 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-xs font-medium"
              >
                Stop
              </button>
            ) : (
              <button
                type="submit"
                disabled={!clusterReady || !prompt.trim()}
                className="px-3 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white disabled:opacity-40"
              >
                <Send size={14} />
              </button>
            )}
          </form>
        </aside>
      </div>
    </div>
  )
}

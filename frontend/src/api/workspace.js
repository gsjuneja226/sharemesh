/**
 * Full-Stack Project Workspace API
 * ================================
 * Manages multi-file project workspaces for Codex / Claude Code-style
 * full-stack app generation in the browser.
 */

import api, { getToken } from './axios'

export const listProjects = () =>
  api.get('/workspace/projects').then((r) => r.data.projects)

export const createProject = (name) =>
  api.post('/workspace/projects', { name }).then((r) => r.data)

export const listProjectFiles = (projectId) =>
  api.get(`/workspace/${projectId}/files`).then((r) => r.data.files)

export const readProjectFile = (projectId, path) =>
  api
    .get(`/workspace/${projectId}/file`, { params: { path } })
    .then((r) => r.data)

export const writeProjectFile = (projectId, path, content) =>
  api.post(`/workspace/${projectId}/file`, { path, content }).then((r) => r.data)

export const editProjectFile = (projectId, path, target, replacement) =>
  api
    .post(`/workspace/${projectId}/edit`, { path, target, replacement })
    .then((r) => r.data)

export const deleteProjectFile = (projectId, path) =>
  api
    .delete(`/workspace/${projectId}/file`, { params: { path } })
    .then((r) => r.data)

export const searchProjectFiles = (projectId, q) =>
  api
    .get(`/workspace/${projectId}/search`, { params: { q } })
    .then((r) => r.data.matches)

export const runProjectCommand = (projectId, command) =>
  api
    .post(`/workspace/${projectId}/run`, { command }, { timeout: 120000 })
    .then((r) => r.data)

export const scaffoldProject = (projectId, stack) =>
  api.post(`/workspace/${projectId}/scaffold`, { stack }).then((r) => r.data)

export const serveProject = (projectId) =>
  api.post(`/workspace/${projectId}/serve`).then((r) => r.data)

export const stopServedProject = (projectId) =>
  api.post(`/workspace/${projectId}/stop`).then((r) => r.data)

export const getPreviewUrl = (projectId) => {
  const baseUrl = api.defaults.baseURL || 'http://localhost:8000'
  return `${baseUrl}/workspace/${projectId}/preview/`
}

export const downloadProjectZip = async (projectId) => {
  const baseUrl = api.defaults.baseURL || 'http://localhost:8000'
  const token = getToken()
  const resp = await fetch(`${baseUrl}/workspace/${projectId}/download`, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  })
  if (!resp.ok) throw new Error('Download failed')
  const blob = await resp.blob()
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = `${projectId}.zip`
  a.click()
  URL.revokeObjectURL(url)
}

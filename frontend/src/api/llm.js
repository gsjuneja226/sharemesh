/**
 * Distributed LLM Cluster API Service
 * ===================================
 * Controls the RAM-pooled llama.cpp cluster and sends chat requests
 * through the backend OpenAI-compatible /llm/v1 proxy.
 */

import api, { getToken } from './axios'

export const getLLMPresets = () =>
  api.get('/llm/presets').then((r) => r.data.presets)

export const getLLMStatus = () =>
  api.get('/llm/status').then((r) => r.data)

export const startLLMCluster = (payload) =>
  api.post('/llm/start', payload).then((r) => r.data)

export const stopLLMCluster = () =>
  api.post('/llm/stop').then((r) => r.data)

export const extractRagDocument = (file) => {
  const form = new FormData()
  form.append('file', file)
  return api
    .post('/llm/rag/extract', form, {
      headers: { 'Content-Type': 'multipart/form-data' },
    })
    .then((r) => r.data)
}

export const createEmbeddings = (inputs, model = 'local-model') =>
  api
    .post(
      '/llm/v1/embeddings',
      {
        model,
        input: Array.isArray(inputs) ? inputs : [inputs],
      },
      { timeout: 120000 }
    )
    .then((r) => {
      const items = r.data?.data || []
      return items
        .sort((a, b) => (a.index ?? 0) - (b.index ?? 0))
        .map((d) => d.embedding)
    })

export const streamChatCompletion = async (
  messages,
  model = 'local-model',
  onToken,
  { signal, temperature = 0.2 } = {}
) => {
  const baseUrl = api.defaults.baseURL || 'http://localhost:8000'
  const token = getToken()
  const resp = await fetch(`${baseUrl}/llm/v1/chat/completions`, {
    method: 'POST',
    signal,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify({
      model,
      messages,
      temperature,
      max_tokens: 4096,
      stream: true,
    }),
  })

  if (!resp.ok) {
    let detail = `HTTP ${resp.status}`
    try {
      const errJson = await resp.json()
      detail = errJson.detail || detail
    } catch {
      // ignore
    }
    throw new Error(detail)
  }

  const reader = resp.body.getReader()
  const decoder = new TextDecoder('utf-8')
  let buffer = ''
  let fullText = ''

  while (true) {
    const { done, value } = await reader.read()
    if (done) break

    buffer += decoder.decode(value, { stream: true })
    const lines = buffer.split('\n')
    buffer = lines.pop() || ''

    for (const rawLine of lines) {
      const line = rawLine.trim()
      if (!line.startsWith('data:')) continue
      const dataStr = line.slice(5).trim()
      if (dataStr === '[DONE]') return fullText
      try {
        const parsed = JSON.parse(dataStr)
        const delta = parsed?.choices?.[0]?.delta?.content
        if (delta) {
          fullText += delta
          if (onToken) onToken(fullText)
        }
      } catch {
        // ignore partial JSON frames
      }
    }
  }

  return fullText
}

import React, { useState } from 'react'
import { Copy, Check, Globe } from 'lucide-react'

/**
 * Extracts a complete or in-progress HTML document from a markdown response.
 */
export function extractHtmlFromMarkdown(text) {
  if (!text) return null
  const complete = text.match(/```(?:html)?\s*\r?\n([\s\S]*?)```/i)
  if (complete && complete[1].trim()) {
    const inner = complete[1].trim()
    if (/<!doctype|<html|<body|<div|<section|<main|<header/i.test(inner)) {
      return inner
    }
  }
  const streaming = text.match(/```html\s*\r?\n([\s\S]*)$/i)
  if (streaming && streaming[1].trim().length > 40) {
    return streaming[1].replace(/```\s*$/, '').trim()
  }
  if (/<!doctype html>/i.test(text) || /<html[\s>]/i.test(text)) {
    const start = text.search(/<!doctype html>|<html[\s>]/i)
    if (start !== -1) {
      return text.slice(start).replace(/```\s*[\s\S]*$/, '').trim()
    }
  }
  return null
}

/**
 * Ensures generated HTML has a valid document wrapper and Tailwind CDN so
 * previews render cleanly even if a small local model omits boilerplate.
 */
export function normalizePreviewHtml(rawHtml) {
  if (!rawHtml) return ''
  let html = rawHtml.trim()
  const tailwindTag = '<script src="https://cdn.tailwindcss.com"></script>'

  // Replace broken placeholder image URLs with clean inline SVG data URIs
  html = html.replace(
    /src=["']https?:\/\/(?:example\.com|via\.placeholder\.com|placehold\.co|unsplash\.com\/photos)[^"']*["']/gi,
    'src="data:image/svg+xml,%3Csvg xmlns=\'http://www.w3.org/2000/svg\' width=\'600\' height=\'360\'%3E%3Cdefs%3E%3ClinearGradient id=\'g\' x1=\'0\' y1=\'0\' x2=\'1\' y2=\'1\'%3E%3Cstop offset=\'0%25\' stop-color=\'%234f46e5\'/%3E%3Cstop offset=\'100%25\' stop-color=\'%230f172a\'/%3E%3C/linearGradient%3E%3C/defs%3E%3Crect width=\'600\' height=\'360\' fill=\'url(%23g)\'/%3E%3C/svg%3E"'
  )

  if (!/<html[\s>]/i.test(html)) {
    html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  ${tailwindTag}
</head>
<body class="bg-slate-50 text-slate-900 antialiased">
${html}
</body>
</html>`
    return html
  }

  if (!/cdn\.tailwindcss\.com/i.test(html)) {
    if (/<\/head>/i.test(html)) {
      html = html.replace(/<\/head>/i, `  ${tailwindTag}\n</head>`)
    } else if (/<body[\s>]/i.test(html)) {
      html = html.replace(/<body/i, `<head>${tailwindTag}</head>\n<body`)
    }
  }
  return html
}

function CodeBlock({ lang, code, onPreviewHtml }) {
  const [copied, setCopied] = useState(false)
  const isHtml = (lang || '').toLowerCase() === 'html'

  const handleCopy = () => {
    navigator.clipboard.writeText(code)
    setCopied(true)
    setTimeout(() => setCopied(false), 1800)
  }

  return (
    <div className="my-2.5 rounded-lg overflow-hidden border border-slate-700/60 bg-slate-900 text-slate-100">
      <div className="px-3 py-1.5 bg-slate-800/90 flex items-center justify-between text-[11px] text-slate-300">
        <span className="font-mono uppercase">{lang || 'code'}</span>
        <div className="flex items-center gap-2">
          {isHtml && onPreviewHtml && (
            <button
              type="button"
              onClick={() => onPreviewHtml(code)}
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-indigo-600 hover:bg-indigo-500 text-white font-medium"
            >
              <Globe size={11} />
              Preview Site
            </button>
          )}
          <button
            type="button"
            onClick={handleCopy}
            className="inline-flex items-center gap-1 hover:text-white"
          >
            {copied ? <Check size={12} className="text-emerald-400" /> : <Copy size={12} />}
            {copied ? 'Copied' : 'Copy'}
          </button>
        </div>
      </div>
      <pre className="p-3 text-xs font-mono overflow-x-auto leading-relaxed">
        <code>{code}</code>
      </pre>
    </div>
  )
}

function renderInline(text) {
  const parts = text.split(/(`[^`]+`|\*\*[^*]+\*\*)/g)
  return parts.map((part, i) => {
    if (part.startsWith('`') && part.endsWith('`')) {
      return (
        <code
          key={i}
          className="px-1.5 py-0.5 rounded bg-slate-200/70 text-slate-900 font-mono text-[12px]"
        >
          {part.slice(1, -1)}
        </code>
      )
    }
    if (part.startsWith('**') && part.endsWith('**')) {
      return (
        <strong key={i} className="font-semibold">
          {part.slice(2, -2)}
        </strong>
      )
    }
    return <React.Fragment key={i}>{part}</React.Fragment>
  })
}

export default function ChatMessageContent({ content, onPreviewHtml }) {
  if (!content) return null

  const segments = []
  const fenceRegex = /```([a-zA-Z0-9_-]*)\n([\s\S]*?)(?:```|$)/g
  let lastIdx = 0
  let match

  while ((match = fenceRegex.exec(content)) !== null) {
    if (match.index > lastIdx) {
      segments.push({ type: 'text', value: content.slice(lastIdx, match.index) })
    }
    segments.push({ type: 'code', lang: match[1], value: match[2] })
    lastIdx = fenceRegex.lastIndex
  }
  if (lastIdx < content.length) {
    segments.push({ type: 'text', value: content.slice(lastIdx) })
  }

  return (
    <div className="space-y-1.5 text-sm leading-relaxed">
      {segments.map((seg, idx) => {
        if (seg.type === 'code') {
          return (
            <CodeBlock
              key={idx}
              lang={seg.lang}
              code={seg.value}
              onPreviewHtml={onPreviewHtml}
            />
          )
        }
        return (
          <div key={idx} className="whitespace-pre-wrap">
            {seg.value.split('\n').map((line, lIdx) => {
              if (line.startsWith('### ')) {
                return (
                  <div key={lIdx} className="font-bold text-slate-900 mt-2 mb-1">
                    {renderInline(line.slice(4))}
                  </div>
                )
              }
              if (line.startsWith('## ')) {
                return (
                  <div key={lIdx} className="font-bold text-base text-slate-900 mt-2 mb-1">
                    {renderInline(line.slice(3))}
                  </div>
                )
              }
              return (
                <div key={lIdx}>
                  {line ? renderInline(line) : <br />}
                </div>
              )
            })}
          </div>
        )
      })}
    </div>
  )
}

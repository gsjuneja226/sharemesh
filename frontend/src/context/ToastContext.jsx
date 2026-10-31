import React, { createContext, useContext, useState, useCallback } from 'react'

const ToastContext = createContext(null)

let _id = 0

export function ToastProvider({ children }) {
  const [toasts, setToasts] = useState([])

  const addToast = useCallback((message, type = 'info') => {
    const id = ++_id
    setToasts((prev) => {
      const newToasts = [...prev, { id, message, type }]
      if (newToasts.length > 3) newToasts.shift()
      return newToasts
    })

    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id))
    }, 4000)
  }, [])

  const removeToast = useCallback((id) => {
    setToasts((prev) => prev.filter((t) => t.id !== id))
  }, [])

  // Light minimal colors
  const colors = {
    success: 'bg-white border-emerald-200 text-emerald-800 shadow-sm',
    error: 'bg-white border-rose-200 text-rose-800 shadow-sm',
    info: 'bg-white border-slate-200 text-slate-800 shadow-sm',
    warning: 'bg-white border-amber-200 text-amber-800 shadow-sm',
  }

  const dotColors = {
    success: 'bg-emerald-500',
    error: 'bg-rose-500',
    info: 'bg-indigo-600',
    warning: 'bg-amber-500',
  }

  return (
    <ToastContext.Provider value={{ addToast }}>
      {children}

      {/* Fixed toast notifications */}
      <div className="fixed bottom-4 right-4 z-50 flex flex-col gap-2 max-w-sm pointer-events-none">
        {toasts.map((t) => (
          <div
            key={t.id}
            className={`flex items-center gap-2.5 px-3.5 py-2.5 rounded-lg border text-xs font-medium cursor-pointer pointer-events-auto transition-all animate-slide-in ${
              colors[t.type] || colors.info
            }`}
            onClick={() => removeToast(t.id)}
          >
            <span
              className={`w-2 h-2 rounded-full shrink-0 ${
                dotColors[t.type] || dotColors.info
              }`}
            />
            <span className="flex-1">{t.message}</span>
            <span className="text-slate-400 text-xs hover:text-slate-600 ml-1">✕</span>
          </div>
        ))}
      </div>

      <style>{`
        @keyframes slide-in {
          0% { transform: translateY(10px); opacity: 0; }
          100% { transform: translateY(0); opacity: 1; }
        }
        .animate-slide-in {
          animation: slide-in 0.2s cubic-bezier(0.16, 1, 0.3, 1) forwards;
        }
      `}</style>
    </ToastContext.Provider>
  )
}

export const useToast = () => useContext(ToastContext)

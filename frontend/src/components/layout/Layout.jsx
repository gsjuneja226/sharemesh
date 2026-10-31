import React from 'react'
import { Outlet, useLocation, Link } from 'react-router-dom'
import { ChevronRight, ShieldCheck, Activity } from 'lucide-react'
import Sidebar from './Sidebar'
import PendingJoinRequestsBanner from '../nodes/PendingJoinRequestsBanner'
import { useAuth } from '../../context/AuthContext'

export default function Layout() {
  const location = useLocation()
  const { user } = useAuth()
  const pathnames = location.pathname.split('/').filter(Boolean)

  const formatBreadcrumb = (segment) => {
    if (segment === 'jobs') return 'Jobs'
    if (segment === 'submit') return 'Submit Workload'
    if (segment === 'contribute') return 'Worker Node'
    if (segment === 'dashboard') return 'Dashboard'
    if (segment.length > 8) return `#${segment.slice(0, 8)}`
    return segment.charAt(0).toUpperCase() + segment.slice(1)
  }

  return (
    <div className="flex min-h-screen bg-slate-50 text-slate-900 font-sans antialiased">
      {/* Navigation Sidebar */}
      <Sidebar />

      {/* Main Content Area */}
      <div className="flex-1 min-w-0 flex flex-col pt-14 md:pt-0">
        {/* Top Header */}
        <header className="h-16 border-b border-slate-200/80 bg-white/80 backdrop-blur-md sticky top-0 z-30 hidden md:flex items-center justify-between px-8 shadow-xs">
          {/* Enhanced Breadcrumbs */}
          <nav className="flex items-center space-x-2 text-xs">
            <Link
              to="/dashboard"
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-slate-100/90 hover:bg-slate-200/80 text-slate-700 hover:text-slate-900 transition-all font-semibold border border-slate-200/60 shadow-2xs"
            >
              <span className="w-1.5 h-1.5 rounded-full bg-indigo-600 inline-block animate-pulse"></span>
              <span>ShareMesh</span>
            </Link>
            {pathnames.length > 0 && (
              <ChevronRight size={13} className="text-slate-400 shrink-0" />
            )}
            {pathnames.map((segment, index) => {
              const to = `/${pathnames.slice(0, index + 1).join('/')}`
              const isLast = index === pathnames.length - 1
              return (
                <div key={to} className="flex items-center space-x-2">
                  {index > 0 && <ChevronRight size={13} className="text-slate-400 shrink-0" />}
                  <Link
                    to={to}
                    className={`transition-colors py-0.5 px-1.5 rounded ${
                      isLast
                        ? 'text-slate-900 font-bold bg-slate-100/50'
                        : 'text-slate-500 hover:text-slate-800 font-medium'
                    }`}
                  >
                    {formatBreadcrumb(segment)}
                  </Link>
                </div>
              )
            })}
          </nav>

          {/* Right Header Status Indicators & Profile */}
          <div className="flex items-center gap-3">
            {/* Live Grid Health Indicator */}
            <div className="flex items-center gap-2 px-3 py-1.5 rounded-full bg-emerald-50 border border-emerald-200/80 text-xs font-semibold text-emerald-700 shadow-2xs">
              <span className="relative flex h-2 w-2">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
                <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-500"></span>
              </span>
              <span className="tracking-tight">Grid Online</span>
            </div>

            {/* Security Isolation Badge */}
            <div className="hidden lg:flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-slate-100/90 border border-slate-200/80 text-xs text-slate-600 font-medium shadow-2xs">
              <ShieldCheck size={14} className="text-emerald-600" />
              <span>Isolated Sandbox</span>
            </div>

            {/* User Profile Chip */}
            {user && (
              <div className="flex items-center gap-2 pl-3 border-l border-slate-200/80">
                <div className="w-8 h-8 rounded-full bg-gradient-to-tr from-indigo-600 to-indigo-500 text-white flex items-center justify-center text-xs font-bold shadow-xs ring-2 ring-white">
                  {user.email ? user.email.charAt(0).toUpperCase() : 'U'}
                </div>
                <div className="hidden xl:flex flex-col text-left">
                  <span className="text-xs font-semibold text-slate-800 leading-tight">
                    {user.email ? user.email.split('@')[0] : 'User'}
                  </span>
                  <span className="text-[10px] text-indigo-600 font-medium capitalize">
                    {user.role || 'Member'}
                  </span>
                </div>
              </div>
            )}
          </div>
        </header>

        {/* Page Content Body */}
        <main className="flex-1 p-6 lg:p-8 max-w-7xl w-full mx-auto">
          {/* Real-Time Worker Approval Banner */}
          <PendingJoinRequestsBanner />
          <Outlet />
        </main>
      </div>
    </div>
  )
}


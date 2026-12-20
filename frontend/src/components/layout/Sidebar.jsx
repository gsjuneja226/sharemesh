import React, { useState } from 'react'
import { NavLink, useLocation } from 'react-router-dom'
import {
  LayoutDashboard,
  PlusCircle,
  Clock,
  Cpu,
  LogOut,
  ChevronLeft,
  ChevronRight,
  Server,
  Zap,
  Sparkles,
  Code2,
} from 'lucide-react'
import { useAuth } from '../../context/AuthContext'
import { useAvailableNodes } from '../../hooks/useNodes'

export default function Sidebar() {
  const { logout, user } = useAuth()
  const { data: nodes } = useAvailableNodes()
  const [collapsed, setCollapsed] = useState(false)
  const location = useLocation()

  const onlineNodesCount = Array.isArray(nodes) ? nodes.length : 0

  const links = [
    { to: '/dashboard', icon: LayoutDashboard, label: 'Overview' },
    { to: '/submit', icon: PlusCircle, label: 'Submit Job' },
    { to: '/jobs', icon: Clock, label: 'Job History' },
    { to: '/contribute', icon: Cpu, label: 'Contribute Node' },
    { to: '/ai', icon: Sparkles, label: 'AI Cluster' },
    { to: '/ide', icon: Code2, label: 'AI IDE' },
  ]

  return (
    <>
      {/* Mobile Top Header */}
      <div className="md:hidden h-14 w-full bg-white border-b border-slate-200 fixed top-0 z-40 flex items-center justify-between px-4">
        <div className="flex items-center gap-2.5">
          <img
            src="/logo.png"
            alt="ShareMesh"
            className="w-8 h-8 rounded-lg object-cover shadow-sm border border-slate-200/80 bg-white"
          />
          <span className="font-bold text-slate-900 text-sm tracking-tight">
            ShareMesh
          </span>
        </div>
        <div className="flex items-center gap-2">
          <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 text-xs font-medium">
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
            Grid Active
          </span>
        </div>
      </div>

      {/* Desktop Clean Sidebar */}
      <aside
        className={`
          fixed md:sticky top-0 left-0 z-40 h-screen transition-all duration-200 ease-in-out
          bg-white border-r border-slate-200/80
          ${collapsed ? 'w-16' : 'w-60'}
          hidden md:flex flex-col justify-between select-none
        `}
      >
        {/* Top Header */}
        <div>
          <div className="h-16 px-4 flex items-center justify-between border-b border-slate-100">
            <div className="flex items-center gap-2.5 overflow-hidden">
              <img
                src="/logo.png"
                alt="ShareMesh"
                className="w-8 h-8 rounded-lg object-cover shadow-sm border border-slate-200/80 bg-white shrink-0"
              />
              {!collapsed && (
                <div className="flex flex-col">
                  <span className="font-bold text-slate-900 text-sm tracking-tight">
                    ShareMesh
                  </span>
                  <span className="text-[11px] text-slate-400 font-medium">
                    Organisation Grid
                  </span>
                </div>
              )}
            </div>

            <button
              onClick={() => setCollapsed(!collapsed)}
              className="w-7 h-7 rounded-md hover:bg-slate-100 text-slate-400 hover:text-slate-600 flex items-center justify-center transition-colors"
              title={collapsed ? 'Expand Sidebar' : 'Collapse Sidebar'}
            >
              {collapsed ? <ChevronRight size={14} /> : <ChevronLeft size={14} />}
            </button>
          </div>

          {/* Navigation Items */}
          <nav className="p-3 space-y-1">
            {links.map((link) => {
              const Icon = link.icon
              const isActive = location.pathname === link.to
              return (
                <NavLink
                  key={link.to}
                  to={link.to}
                  className={`flex items-center gap-3 px-3 py-2 rounded-lg text-sm font-medium transition-colors ${isActive
                      ? 'bg-indigo-50 text-indigo-700 font-semibold'
                      : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
                    }`}
                  title={collapsed ? link.label : undefined}
                >
                  <Icon
                    size={18}
                    className={`shrink-0 ${isActive ? 'text-indigo-600' : 'text-slate-400 group-hover:text-slate-600'
                      }`}
                  />
                  {!collapsed && <span>{link.label}</span>}
                </NavLink>
              )
            })}
          </nav>
        </div>

        {/* Bottom Section: Node health badge & User profile */}
        <div className="p-3 border-t border-slate-100 space-y-3">
          {!collapsed && (
            <div className="px-3 py-2.5 rounded-lg bg-slate-50 border border-slate-200/60">
              <div className="flex items-center justify-between text-xs">
                <span className="text-slate-500 font-medium flex items-center gap-1.5">
                  <Server size={13} className="text-slate-400" />
                  Cluster Status
                </span>
                <span className="inline-flex items-center gap-1 text-emerald-700 font-medium text-[11px]">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                  Online
                </span>
              </div>
              <div className="mt-1.5 flex items-center justify-between text-[11px] text-slate-600 font-medium">
                <span>Active Nodes</span>
                <span className="font-semibold text-slate-800">{onlineNodesCount} Laptops</span>
              </div>
            </div>
          )}

          {/* User & Logout */}
          <div className="flex items-center justify-between px-1">
            <div className="flex items-center gap-2.5 overflow-hidden">
              <div className="w-7 h-7 rounded-full bg-indigo-100 text-indigo-700 font-semibold text-xs flex items-center justify-center shrink-0">
                {user?.username ? user.username[0].toUpperCase() : 'U'}
              </div>
              {!collapsed && (
                <div className="flex flex-col truncate">
                  <span className="text-xs font-medium text-slate-800 truncate">
                    {user?.username || 'Researcher'}
                  </span>
                  <span className="text-[10px] text-slate-400">Campus Account</span>
                </div>
              )}
            </div>

            <button
              onClick={logout}
              className="p-1.5 rounded-md hover:bg-slate-100 text-slate-400 hover:text-rose-600 transition-colors"
              title="Sign Out"
            >
              <LogOut size={15} />
            </button>
          </div>
        </div>
      </aside>
    </>
  )
}


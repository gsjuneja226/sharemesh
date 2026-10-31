/**
 * Global Authentication Context
 * ===========================
 * Manages user sessions, JWT tokens, and identity state across the application.
 * Automatically initializes a default campus identity on startup so the dashboard
 * loads immediately without prompting for role selection.
 */

import React, { createContext, useContext, useState, useEffect, useCallback } from 'react'
import { setToken, clearToken } from '../api/axios'
import { mockLogin } from '../api/auth'

const AuthContext = createContext(null)

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null)
  const [token, setTokenState] = useState(null)
  const [loading, setLoading] = useState(true)

  /**
   * Initializes a session and persists token in storage and Axios client.
   */
  const login = useCallback((newToken, newUser) => {
    setTokenState(newToken)
    setUser(newUser)
    setToken(newToken)

    try {
      const payload = JSON.parse(atob(newToken.split('.')[1]))
      const sessionData = JSON.stringify({
        token: newToken,
        user: newUser,
        exp: payload.exp,
      })
      sessionStorage.setItem('cg_session', sessionData)
      localStorage.setItem('cg_session', sessionData)
    } catch (e) {
      const sessionData = JSON.stringify({ token: newToken, user: newUser })
      sessionStorage.setItem('cg_session', sessionData)
      localStorage.setItem('cg_session', sessionData)
    }
  }, [])

  /**
   * Clears session and automatically re-authenticates to maintain seamless access.
   */
  const logout = useCallback(async () => {
    clearToken()
    sessionStorage.removeItem('cg_session')
    localStorage.removeItem('cg_session')
    setLoading(true)
    try {
      const { access_token: t, user: u } = await mockLogin('student@campus.edu', 'submitter')
      login(t, u)
    } catch (e) {
      setTokenState(null)
      setUser(null)
    } finally {
      setLoading(false)
    }
  }, [login])

  useEffect(() => {
    let isMounted = true

    const initAuth = async () => {
      // 1. Try to restore valid existing session from storage
      try {
        const saved =
          sessionStorage.getItem('cg_session') || localStorage.getItem('cg_session')
        if (saved) {
          const { token: t, user: u, exp } = JSON.parse(saved)
          if (!exp || Date.now() < exp * 1000) {
            if (isMounted) {
              setTokenState(t)
              setUser(u)
              setToken(t)
              setLoading(false)
            }
            return
          }
        }
      } catch (e) {
        // Storage parse failure fallback
      }

      // 2. Automatically log in to load the dashboard directly
      try {
        const { access_token: t, user: u } = await mockLogin('student@campus.edu', 'submitter')
        if (isMounted) {
          login(t, u)
        }
      } catch (err) {
        console.error('[Auth] Auto-authentication failed:', err)
      } finally {
        if (isMounted) setLoading(false)
      }
    }

    initAuth()

    return () => {
      isMounted = false
    }
  }, [login])

  return (
    <AuthContext.Provider value={{ user, token, login, logout, loading }}>
      {children}
    </AuthContext.Provider>
  )
}

export const useAuth = () => useContext(AuthContext)

import { useState, useEffect } from 'react'
import { onAuthStateChanged, signOut } from 'firebase/auth'
import { auth } from '../services/firebase'
import { useScheduleStore, useSolverStore, useCoordSolverStore } from '../store/scheduleStore'

function resetAccountSessionState() {
  try {
    useScheduleStore.getState().clearSchedule()
    useSolverStore.getState().reset()
    useCoordSolverStore.getState().reset()
    window.dispatchEvent(new Event('assigna:authReset'))
    localStorage.removeItem('assigna.manualPlans.v1')
    localStorage.removeItem('assigna.manualPlans.tombstones.v1')
    localStorage.removeItem('assigna.manualSavepoints.v1')
    localStorage.removeItem('scheduleViewHistory')
    sessionStorage.removeItem('assigna.failureSeen')
    sessionStorage.removeItem('assigna.coordFailureSeen')
    sessionStorage.removeItem('assigna.generatedTerm')
    for (let i = sessionStorage.length - 1; i >= 0; i--) {
      const k = sessionStorage.key(i)
      if (k && k.startsWith('assigna_gen_term')) sessionStorage.removeItem(k)
    }
  } catch {}
}

function resetThemeToDefault() {
  try {
    document.documentElement.removeAttribute('data-theme')
    document.documentElement.removeAttribute('data-mode')
    localStorage.removeItem('agy-theme')
    localStorage.removeItem('agy-mode')
    localStorage.removeItem('facultyPanelColor')
    localStorage.removeItem('facultyPhotoDataUrl')
    window.dispatchEvent(new Event('facultyColorChanged'))
    window.dispatchEvent(new Event('facultyPhotoChanged'))
  } catch {}
}

export function useAuth() {
  const [user,               setUser]               = useState(null)
  const [role,               setRole]               = useState(null)
  const [isSuperAdmin,       setIsSuperAdmin]       = useState(false)
  const [isAdmin,            setIsAdmin]            = useState(false)
  const [isFaculty,          setIsFaculty]          = useState(false)
  const [isCoordinator,      setIsCoordinator]      = useState(false)
  const [coordinatorProgram, setCoordinatorProgram] = useState(null)
  const [department,         setDepartment]         = useState('CCS')
  const [loading,            setLoading]            = useState(true)

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (u) => {
      if (u) {
        try {
          const lastUid = localStorage.getItem('agy-last-uid')
          if (lastUid && lastUid !== u.uid) {
            resetThemeToDefault()
            resetAccountSessionState()
          }
          localStorage.setItem('agy-last-uid', u.uid)
        } catch {}
        const token = await u.getIdTokenResult()
        const c = token.claims || {}
        const r = c.role || null
        const superFlag = Boolean(c.isSuperAdmin) || r === 'super_admin'
        const adminFlag = Boolean(c.isAdmin) || r === 'admin'
        // Explicit `isFaculty` claim controls dual-role Deans; legacy faculty accounts default to true
        const facultyFlag = 'isFaculty' in c ? Boolean(c.isFaculty) : (r === 'faculty' || r === 'admin')
        setUser(u)
        setRole(r)
        setIsSuperAdmin(superFlag)
        setIsAdmin(adminFlag)
        setIsFaculty(facultyFlag)
        setIsCoordinator(Boolean(c.isCoordinator))
        setCoordinatorProgram(c.coordinatorProgram || null)
        setDepartment((c.department || 'CCS').toUpperCase())
      } else {
        resetAccountSessionState()
        setUser(null)
        setRole(null)
        setIsSuperAdmin(false)
        setIsAdmin(false)
        setIsFaculty(false)
        setIsCoordinator(false)
        setCoordinatorProgram(null)
        setDepartment('CCS')
      }
      setLoading(false)
    })
    return unsub
  }, [])

  const logout = () => {
    try { sessionStorage.removeItem('assigna_portal_role') } catch {}
    resetThemeToDefault()
    resetAccountSessionState()
    return signOut(auth)
  }

  return { user, role, isSuperAdmin, isAdmin, isFaculty, isCoordinator, coordinatorProgram, department, loading, logout }
}

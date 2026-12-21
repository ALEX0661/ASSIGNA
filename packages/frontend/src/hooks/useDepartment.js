import { useEffect, useState, useCallback } from 'react'
import { useAuth } from './useAuth'
import { getMyDepartment } from '../services/api'
import { DEFAULT_MINOR_PREFIXES } from '../utils/departments'

const DEFAULT_DEPT = {
  code: 'CCS',
  name: 'College of Computer Studies',
  subtitle: 'Academic Scheduling Portal',
  programs: ['BSCS', 'BSIT', 'BSEMC-GD', 'BSEMC-DAT'],
  minorPrefixes: [...DEFAULT_MINOR_PREFIXES],
  logoDataUrl: null,
  accentColor: null,
}

let _cachedUid = null
let _cachedDept = null

export function clearDepartmentCache() {
  _cachedUid = null
  _cachedDept = null
}

if (typeof window !== 'undefined') {
  window.addEventListener('assigna:authReset', clearDepartmentCache)
}

export function getCachedDepartment() {
  return _cachedDept || DEFAULT_DEPT
}

export function emitDepartmentUpdated(nextDept) {
  if (nextDept) _cachedDept = nextDept
  window.dispatchEvent(new CustomEvent('departmentUpdated', { detail: nextDept || null }))
}

export function useDepartment() {
  const { user, department: claimDept } = useAuth()
  const [dept, setDept] = useState(() => {
    if (_cachedDept && user?.uid && _cachedUid === user.uid) return _cachedDept
    return { ...DEFAULT_DEPT, code: claimDept || 'CCS', name: claimDept === 'CCS' || !claimDept ? DEFAULT_DEPT.name : claimDept, programs: claimDept && claimDept !== 'CCS' ? [] : DEFAULT_DEPT.programs }
  })
  const [loading, setLoading] = useState(false)

  const refresh = useCallback(async () => {
    if (!user) return
    setLoading(true)
    try {
      const data = await getMyDepartment()
      if (data && data.code) {
        _cachedUid = user.uid
        _cachedDept = data
        setDept(data)
      }
    } catch {
      // Keep default/cached profile on transient error
    } finally {
      setLoading(false)
    }
  }, [user])

  useEffect(() => {
    if (!user) {
      _cachedUid = null
      _cachedDept = null
      return
    }
    if (_cachedUid === user.uid && _cachedDept) {
      setDept(_cachedDept)
      return
    }
    refresh()
  }, [user, refresh])

  useEffect(() => {
    const handler = (e) => {
      if (e?.detail?.code) setDept(e.detail)
      else refresh()
    }
    window.addEventListener('departmentUpdated', handler)
    return () => window.removeEventListener('departmentUpdated', handler)
  }, [refresh])

  return { department: dept, loading, refresh }
}

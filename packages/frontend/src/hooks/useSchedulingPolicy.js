import { useEffect, useState, useCallback, useMemo } from 'react'
import { useAuth } from './useAuth'
import { getSchedulingPolicy } from '../services/api'
import {
  clearActiveSchedulingPolicy,
  getActiveSchedulingPolicy,
  getLunchWindow,
  getWorkloadRules,
  setActiveSchedulingPolicy,
} from '../utils/workloadRules'

let _cachedUid = null
let _cachedPolicy = null

function clearCache() {
  _cachedUid = null
  _cachedPolicy = null
  clearActiveSchedulingPolicy()
}

if (typeof window !== 'undefined') {
  window.addEventListener('assigna:authReset', clearCache)
}

export function emitSchedulingPolicyUpdated(nextPolicy) {
  if (nextPolicy && typeof nextPolicy === 'object') {
    _cachedPolicy = nextPolicy
    setActiveSchedulingPolicy(nextPolicy)
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('schedulingPolicyUpdated', { detail: nextPolicy || null }))
  }
}

export function useSchedulingPolicy() {
  const { user, isSuperAdmin } = useAuth()
  const [policy, setPolicy] = useState(() => {
    if (_cachedPolicy && user?.uid && _cachedUid === user.uid) return _cachedPolicy
    return getActiveSchedulingPolicy()
  })
  const [loading, setLoading] = useState(false)

  const refresh = useCallback(async () => {
    if (!user || isSuperAdmin) return
    setLoading(true)
    try {
      const res = await getSchedulingPolicy()
      const pol = res?.policy || (res?.categories ? res : null)
      if (pol) {
        _cachedUid = user.uid
        _cachedPolicy = pol
        setActiveSchedulingPolicy(pol)
        setPolicy(pol)
      }
    } catch {
      // Keep active/default rules on transient network errors
    } finally {
      setLoading(false)
    }
  }, [user, isSuperAdmin])

  useEffect(() => {
    if (!user || isSuperAdmin) {
      setPolicy(null)
      return
    }
    if (_cachedUid === user.uid && _cachedPolicy) {
      setPolicy(_cachedPolicy)
      return
    }
    refresh()
  }, [user, isSuperAdmin, refresh])

  useEffect(() => {
    const handler = (e) => {
      if (e?.detail && typeof e.detail === 'object') {
        _cachedPolicy = e.detail
        setActiveSchedulingPolicy(e.detail)
        setPolicy(e.detail)
      } else {
        refresh()
      }
    }
    window.addEventListener('schedulingPolicyUpdated', handler)
    return () => window.removeEventListener('schedulingPolicyUpdated', handler)
  }, [refresh])

  const workload = useMemo(() => getWorkloadRules(policy), [policy])
  const lunch = useMemo(() => getLunchWindow(policy), [policy])

  return { policy, workload, lunch, loading, refresh }
}

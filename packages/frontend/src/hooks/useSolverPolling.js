import { useEffect, useRef } from 'react'
import { getSolveStatus, getResult } from '../services/api'
import { useScheduleStore, useSolverStore } from '../store/scheduleStore'

/**
 * Polls the solver while a job is running, independent of which page is
 * mounted. Call this once from a component that lives for the lifetime of
 * the app (e.g. your root layout / App.jsx) — NOT from SchedulerPage itself,
 * or polling will stop the moment the user navigates away.
 *
 * Accepts an optional `toast` function (message, type, duration) so the
 * caller can surface completion/failure notifications from wherever the
 * user currently is.
 */
export function useSolverPolling(toast) {
  const processId = useSolverStore(s => s.processId)
  const status = useSolverStore(s => s.status)
  const pollRef = useRef(null)
  const inFlightRef = useRef(false)
  const toastRef = useRef(toast)

  useEffect(() => {
    toastRef.current = toast
  }, [toast])

  useEffect(() => {
    if (status !== 'running' || !processId) return

    const notify = (...args) => toastRef.current?.(...args)

    const pollOnce = async () => {
      if (inFlightRef.current) return
      inFlightRef.current = true
      try {
        const s = await getSolveStatus(processId)
        const solver = useSolverStore.getState()

        // 'stopping' means a cancel was requested but the solver hasn't
        // actually unwound yet (it only checks between phases, which can
        // take a while) — keep polling and leave progress/status alone so
        // the UI doesn't flash back to 0% while it waits.
        if (s.status === 'stopping') return

        solver.setProgress(s.progress)
        if (s.phaseName || s.detail || typeof s.phase === 'number') {
          solver.setPhaseInfo({
            phase: s.phase,
            totalPhases: s.totalPhases,
            phaseName: s.phaseName,
            phaseKey: s.phaseKey ?? null,
            detail: s.detail ?? null,
          })
        }

        if (s.status === 'awaiting_approval' && s.approval) {
          solver.setPendingApproval(s.approval)
        } else if (solver.pendingApproval) {
          solver.setPendingApproval(null)
        }

        if (s.status === 'complete') {
          clearInterval(pollRef.current)
          solver.setPendingApproval(null)
          solver.setLoadPlanReport(s.load_plan_report || null)
          solver.setStatus('complete')
          try {
            const res = await getResult()
            useScheduleStore.getState().setEvents(res.schedule || [])
            notify('Schedule generated successfully!', 'success')
          } catch (err) {
            console.error('Failed to fetch result:', err)
            solver.setStatus('failed')
            notify('Schedule generation completed but failed to load results', 'error', 5000)
          }
        } else if (s.status === 'cancelled') {
          clearInterval(pollRef.current)
          solver.setStatus('idle')
          notify('Schedule generation was cancelled.', 'info', 3000)
        } else if (s.status === 'failed') {
          clearInterval(pollRef.current)
          let errMsg = 'Solver failed — check eligibility and room settings.'
          if (s.diagnostic) {
            if (typeof s.diagnostic === 'string') errMsg = s.diagnostic
            else if (s.diagnostic.reasons || s.diagnostic.suggestions) {
              const reasons = (s.diagnostic.reasons || []).join(' ')
              const suggestions = (s.diagnostic.suggestions || []).join(' ')
              errMsg = `${reasons}\n\nSuggested Fix: ${suggestions}`
            }
          }
          solver.setError(errMsg)
          solver.setStatus('failed')
          notify('Solver failed to find a valid schedule.', 'error', 5000)
        }
      } catch {
        clearInterval(pollRef.current)
        useSolverStore.getState().setStatus('failed')
        notify('Lost connection while checking solver status.', 'error', 5000)
      } finally {
        inFlightRef.current = false
      }
    }

    pollOnce()
    pollRef.current = setInterval(pollOnce, 650)

    return () => {
      clearInterval(pollRef.current)
      inFlightRef.current = false
    }
  }, [status, processId])
}
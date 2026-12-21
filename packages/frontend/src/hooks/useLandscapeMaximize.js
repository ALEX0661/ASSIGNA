import { useCallback, useEffect, useRef, useState } from 'react'

/**
 * Coordinates fullscreen Maximize mode for the timetable grid and forces
 * landscape orientation on portrait mobile/tablet screens (using native
 * Fullscreen + Screen Orientation Lock with an automatic 90deg CSS fallback).
 */
export function useLandscapeMaximize(isMaximized) {
  const [viewport, setViewport] = useState(() => ({
    width: typeof window !== 'undefined' ? window.innerWidth : 1280,
    height: typeof window !== 'undefined' ? window.innerHeight : 800,
  }))
  const enteredFullscreenRef = useRef(false)

  useEffect(() => {
    if (typeof window === 'undefined') return
    const update = () => {
      setViewport({ width: window.innerWidth, height: window.innerHeight })
    }
    update()
    window.addEventListener('resize', update)
    window.addEventListener('orientationchange', update)
    return () => {
      window.removeEventListener('resize', update)
      window.removeEventListener('orientationchange', update)
    }
  }, [])

  const isPortrait = viewport.height > viewport.width
  const isCompactViewport = Math.min(viewport.width, viewport.height) < 900
  const forceRotatedLandscape = Boolean(isMaximized && isPortrait && isCompactViewport)
  const isCompactLandscape = Boolean(isCompactViewport || isPortrait)

  const releaseSystemLandscape = useCallback(async () => {
    try {
      window.screen?.orientation?.unlock?.()
    } catch {
      // Orientation unlock unsupported
    }
    try {
      if (enteredFullscreenRef.current && document.fullscreenElement) {
        await document.exitFullscreen?.()
      }
    } catch {
      // Fullscreen exit failed or already exited
    } finally {
      enteredFullscreenRef.current = false
    }
  }, [])

  const enterLandscapeMaximize = useCallback(async (onEnter) => {
    onEnter?.()
    if (typeof window === 'undefined') return
    if (Math.min(window.innerWidth, window.innerHeight) >= 900) return

    try {
      if (document.fullscreenEnabled && !document.fullscreenElement) {
        await document.documentElement.requestFullscreen?.()
        enteredFullscreenRef.current = true
      }
    } catch {
      // Fullscreen blocked or unsupported; rotated CSS overlay handles portrait devices
    }

    try {
      await window.screen?.orientation?.lock?.('landscape')
    } catch {
      // Orientation lock unsupported (e.g. iOS Safari or desktop); rotated CSS covers portrait view
    }
  }, [])

  const exitLandscapeMaximize = useCallback(async (onExit) => {
    onExit?.()
    await releaseSystemLandscape()
  }, [releaseSystemLandscape])

  useEffect(() => {
    if (!isMaximized) {
      releaseSystemLandscape()
    }
    return () => {
      if (isMaximized) {
        releaseSystemLandscape()
      }
    }
  }, [isMaximized, releaseSystemLandscape])

  const overlayStyle = forceRotatedLandscape
    ? {
        position: 'fixed',
        top: '50%',
        left: '50%',
        width: '100dvh',
        height: '100dvw',
        transform: 'translate(-50%, -50%) rotate(90deg)',
        transformOrigin: 'center center',
        zIndex: 300,
        background: 'var(--surface)',
        display: 'flex',
        flexDirection: 'column',
        fontFamily: 'Inter, sans-serif',
        overflow: 'hidden',
      }
    : {
        position: 'fixed',
        inset: 0,
        zIndex: 300,
        background: 'var(--surface)',
        display: 'flex',
        flexDirection: 'column',
        fontFamily: 'Inter, sans-serif',
      }

  return {
    overlayStyle,
    forceRotatedLandscape,
    isCompactLandscape,
    enterLandscapeMaximize,
    exitLandscapeMaximize,
  }
}

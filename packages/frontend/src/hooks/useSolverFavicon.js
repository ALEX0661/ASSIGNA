import { useEffect, useRef, useState } from 'react'
import { useSolverStore, useCoordSolverStore } from '../store/scheduleStore'

/**
 * Browser-tab favicon status badge (admin + coordinator solvers).
 *
 *   solver running  -> same-size dot blinking dark grey <-> light grey (2 shades)
 *   finished        -> green dot  (red if it failed)
 *   cancelled/idle  -> normal favicon
 *
 * A finished badge stays while the browser tab is in the background and
 * clears a few seconds after the user is looking at the tab again. If the
 * tab was already visible when the solve finished, it shows for a few
 * seconds and clears on its own.
 *
 * Call this ONCE from App.jsx (always mounted, above all routes). It only
 * reads the zustand stores, so it works no matter which page is open and
 * for both the admin and coordinator sections.
 */

const COLORS = { done: '#22c55e', failed: '#ef4444' }

// "Running" animation: a fixed-size dot that blinks between exactly two greys.
// Tweak these to taste.
const RUN_DARK = '#6b7280'
const RUN_LIGHT = '#d1d5db'
const BLINK_MS = 700               // time spent on each shade (full cycle = 2 x this)

// A steady beat that does NOT depend on the main thread.
// A normal setInterval shares the main thread with solver polling and React
// re-renders (and is throttled in background tabs), so the blink stuttered in
// step with the polls. A Web Worker's timer isn't affected by either. If
// workers are unavailable (e.g. blocked by CSP) it falls back to setInterval.
function startTicker(onTick, ms) {
  try {
    const url = URL.createObjectURL(
      new Blob([`setInterval(() => postMessage(0), ${ms})`], { type: 'text/javascript' })
    )
    const worker = new Worker(url)
    worker.onmessage = onTick
    return () => {
      worker.terminate()
      URL.revokeObjectURL(url)
    }
  } catch {
    const id = setInterval(onTick, ms)
    return () => clearInterval(id)
  }
}
const SHOW_MS = 4000
const OUR_ID = 'solver-favicon'
const ICON_SELECTOR = `link[rel~='icon']:not(#${OUR_ID})`

// ── favicon swapping ─────────────────────────────────────────────────────────
// We detach the page's own <link rel="icon"> tags while a badge is showing and
// put them back afterwards. Browsers are far more reliable about picking up a
// fresh <link> than about a mutated one, and this also covers pages that have
// several icon links.
const detached = []

function applyIcon(href) {
  let link = document.getElementById(OUR_ID)
  if (!link) {
    document.querySelectorAll(ICON_SELECTOR).forEach(l => {
      detached.push(l)
      l.remove()
    })
    link = document.createElement('link')
    link.id = OUR_ID
    link.rel = 'icon'
    link.type = 'image/png'
    document.head.appendChild(link)
  }
  link.href = href
}

function restoreIcon() {
  const link = document.getElementById(OUR_ID)
  if (!link) return
  link.remove()
  detached.splice(0).forEach(l => document.head.appendChild(l))
}

// ── drawing ──────────────────────────────────────────────────────────────────
function drawFavicon(baseImg, color) {
  const size = 64
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = size
  const ctx = canvas.getContext('2d')

  ctx.imageSmoothingQuality = 'high'
  if (baseImg) ctx.drawImage(baseImg, 0, 0, size, size)

  // Badge tucked into the bottom-left corner, small enough to leave the logo readable
  const cx = 17
  const cy = size - 17
  const gapR = 17          // size of the clear notch around the dot
  const dotR = 12.5

  // 1) Cut a clean transparent notch out of the icon. The tab colour shows
  //    through it, so it looks right on light AND dark browser themes
  //    (a white ring looks heavy on dark tabs).
  ctx.globalCompositeOperation = 'destination-out'
  ctx.beginPath()
  ctx.arc(cx, cy, gapR, 0, Math.PI * 2)
  ctx.fill()

  // 2) Draw the dot inside the notch
  ctx.globalCompositeOperation = 'source-over'
  ctx.beginPath()
  ctx.arc(cx, cy, dotR, 0, Math.PI * 2)
  ctx.fillStyle = color
  ctx.fill()

  return canvas.toDataURL('image/png')
}

// ── hook ─────────────────────────────────────────────────────────────────────
export function useSolverFavicon() {
  const adminStatus = useSolverStore(s => s.status)
  const coordStatus = useCoordSolverStore(s => s.status)
  const running = adminStatus === 'running' || coordStatus === 'running'

  const [outcome, setOutcome] = useState(null) // 'done' | 'failed' | null
  const [tabVisible, setTabVisible] = useState(() => !document.hidden)
  const [base, setBase] = useState({ img: null, ready: false })
  const armed = useRef(false) // true once we've seen a run start in this session

  // Load the page's current favicon once so the badge can be drawn on top of it
  useEffect(() => {
    const existing = document.querySelector(ICON_SELECTOR)
    const src = existing?.href || '/favicon.ico'
    let cancelled = false
    const img = new Image()
    img.onload = () => { if (!cancelled) setBase({ img, ready: true }) }
    img.onerror = () => { if (!cancelled) setBase({ img: null, ready: true }) }
    img.src = src
    return () => {
      cancelled = true
      restoreIcon()
    }
  }, [])

  // Track whether the user is looking at this browser tab
  useEffect(() => {
    const onVis = () => setTabVisible(!document.hidden)
    document.addEventListener('visibilitychange', onVis)
    return () => document.removeEventListener('visibilitychange', onVis)
  }, [])

  // Work out how a run ended. Only runs that started while the app was open
  // count, so a stale 'complete' left in the store after a refresh never
  // shows a green dot.
  useEffect(() => {
    if (running) {
      armed.current = true
      setOutcome(null)
      return
    }
    if (!armed.current) return
    if (adminStatus === 'failed' || coordStatus === 'failed') setOutcome('failed')
    else if (adminStatus === 'complete' || coordStatus === 'complete') setOutcome('done')
    else {
      // cancelled -> back to idle: no badge
      armed.current = false
      setOutcome(null)
    }
  }, [running, adminStatus, coordStatus])

  // Clear the finished badge a few seconds after the tab is in view
  useEffect(() => {
    if (!outcome || !tabVisible) return
    const t = setTimeout(() => setOutcome(null), SHOW_MS)
    return () => clearTimeout(t)
  }, [outcome, tabVisible])

  const kind = running ? 'running' : outcome

  // Paint the favicon
  useEffect(() => {
    if (!base.ready) return

    if (!kind) {
      restoreIcon()
      return
    }

    if (kind !== 'running') {
      applyIcon(drawFavicon(base.img, COLORS[kind]))
      return
    }

    // Exactly two shades, swapped on a fixed beat. Both frames are drawn once
    // up front; the beat comes from startTicker, so it ignores solver polling.
    const frames = [drawFavicon(base.img, RUN_DARK), drawFavicon(base.img, RUN_LIGHT)]
    let i = 0
    applyIcon(frames[0])
    return startTicker(() => {
      i = 1 - i
      applyIcon(frames[i])
    }, BLINK_MS)
  }, [kind, base])
}
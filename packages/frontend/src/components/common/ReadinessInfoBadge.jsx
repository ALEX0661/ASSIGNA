import { useCallback, useEffect, useId, useRef, useState } from 'react'

const READINESS_BADGE_CSS = `
.rib-wrap {
  position: relative;
  display: inline-flex;
  align-items: center;
  vertical-align: middle;
  flex-shrink: 0;
}

.rib-trigger-dot {
  position: relative;
  width: 22px;
  height: 22px;
  border-radius: 999px;
  padding: 0;
  border: 1.5px solid var(--border);
  background: var(--bg);
  color: var(--muted);
  font-family: 'Inter', sans-serif;
  font-size: 11.5px;
  font-weight: 800;
  line-height: 1;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  flex-shrink: 0;
  transition: background 0.15s ease, border-color 0.15s ease, color 0.15s ease;
}

.rib-trigger-dot:hover,
.rib-trigger-dot[aria-expanded="true"],
.rib-trigger-dot:is(:interest-source, .interest-source) {
  background: var(--meadow-soft);
  border-color: var(--meadow-border);
  color: var(--meadow-text);
}

.rib-trigger-dot:focus-visible,
.rib-trigger-chip:focus-visible {
  outline: 2px solid var(--meadow);
  outline-offset: 2px;
}

@media (pointer: coarse) {
  .rib-trigger-dot::after {
    content: "";
    position: absolute;
    inset: -9px;
  }
}

.rib-trigger-chip {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 5px 11px;
  border-radius: 999px;
  border: 1px solid var(--border);
  background: var(--bg);
  color: var(--muted);
  font-family: 'Inter', sans-serif;
  font-size: 11.5px;
  font-weight: 700;
  line-height: 1.2;
  cursor: pointer;
  white-space: nowrap;
  max-inline-size: 100%;
  transition: background 0.15s ease, border-color 0.15s ease, color 0.15s ease;
}

.rib-trigger-chip:hover,
.rib-trigger-chip[aria-expanded="true"],
.rib-trigger-chip:is(:interest-source, .interest-source) {
  background: var(--meadow-soft);
  border-color: var(--meadow-border);
  color: var(--meadow-text);
}

@media (pointer: coarse) {
  .rib-trigger-chip {
    min-block-size: 36px;
    padding: 6px 12px;
  }
}

.rib-trigger-chip-icon {
  width: 15px;
  height: 15px;
  border-radius: 999px;
  border: 1.5px solid currentColor;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  font-size: 9.5px;
  font-weight: 800;
  line-height: 1;
  flex-shrink: 0;
}

[popover].rib-popover {
  inline-size: min(340px, calc(100dvw - 24px));
  max-block-size: min(65dvh, 420px);
  overflow-y: auto;
  overscroll-behavior: contain;
  -webkit-overflow-scrolling: touch;
  padding: 13px 15px;
  border-radius: 12px;
  border: 1.5px solid var(--border);
  background: var(--surface);
  color: var(--ink);
  box-shadow: 0 18px 42px rgba(10, 30, 18, 0.22);
  font-family: 'Inter', sans-serif;
  font-size: 12px;
  line-height: 1.55;
  font-weight: 500;
  text-align: left;
  white-space: normal;
  overflow-wrap: break-word;
}

@supports (position-area: block-end) {
  [popover].rib-popover {
    inset: auto;
    margin: 0;
    position-area: block-end span-inline-end;
    position-try-fallbacks: flip-block, flip-inline, flip-block flip-inline;
  }
}

@supports not (position-area: block-end) {
  [popover].rib-popover.rib-positioned {
    position: fixed;
    inset: var(--rib-top, auto) auto auto var(--rib-left, 12px);
    margin: 0;
  }
}

.rib-legacy-fallback {
  display: none;
  position: fixed;
  z-index: 10050;
  inset: var(--rib-top, 16px) auto auto var(--rib-left, 12px);
}
.rib-legacy-fallback.rib-open {
  display: block;
}

.rib-pop-head {
  font-size: 12.5px;
  font-weight: 800;
  color: var(--ink);
  margin-block-end: 6px;
}

.rib-pop-body {
  color: var(--muted);
  margin: 0;
}

.rib-pop-list {
  display: flex;
  flex-direction: column;
  gap: 6px;
  margin-block-start: 6px;
}

.rib-pop-item {
  padding: 7px 9px;
  border-radius: 8px;
  background: var(--bg);
  border: 1px solid var(--border);
  font-size: 11.5px;
  line-height: 1.45;
  color: var(--muted);
}

.rib-pop-item-label {
  font-weight: 700;
  color: var(--ink);
}

.rib-pop-note {
  margin-block-start: 8px;
  padding: 7px 9px;
  border-radius: 8px;
  background: var(--meadow-soft);
  border: 1px solid var(--meadow-border);
  color: var(--meadow-text);
  font-size: 11px;
  font-weight: 600;
  line-height: 1.4;
}
`

let hintBridgeInstalled = false

function ensureReadinessBadgeSupport() {
  if (typeof document === 'undefined') return
  let styleEl = document.getElementById('readiness-info-badge-style')
  if (!styleEl) {
    styleEl = document.createElement('style')
    styleEl.id = 'readiness-info-badge-style'
    document.head.appendChild(styleEl)
  }
  if (styleEl.textContent !== READINESS_BADGE_CSS) {
    styleEl.textContent = READINESS_BADGE_CSS
  }

  // Fallback for browsers with native `popover` (`auto`) but without `popover="hint"`:
  // upgrade toggletips to `popover="auto"` in `beforetoggle` so light dismiss works.
  if (!hintBridgeInstalled && Object.hasOwn(HTMLElement.prototype, 'popover')) {
    hintBridgeInstalled = true
    const probe = document.createElement('div')
    probe.popover = 'hint'
    if (probe.popover !== 'hint') {
      document.addEventListener(
        'beforetoggle',
        e => {
          const target = e.target
          if (e.newState !== 'open' || !target?.id) return
          if (target.getAttribute('popover') !== 'hint') return
          const invoker = document.querySelector(`[popovertarget="${CSS.escape(target.id)}"]`)
          if (invoker) target.popover = 'auto'
        },
        true
      )
    }
  }
}

/**
 * Accessible hover / focus / tap info badge (`i` or pill chip) following
 * modern-web-guidance `interest-triggered-tooltips` and `content-first-noise-reduction`.
 */
export default function ReadinessInfoBadge({
  title,
  items = null,
  note = null,
  label = 'More details',
  chipText = null,
  children,
}) {
  ensureReadinessBadgeSupport()

  const popId = useId()
  const triggerRef = useRef(null)
  const popRef = useRef(null)
  const hoverTimerRef = useRef(null)
  const pinnedRef = useRef(false)
  const [open, setOpen] = useState(false)

  const hasNativePopover =
    typeof HTMLElement !== 'undefined' && Object.hasOwn(HTMLElement.prototype, 'popover')
  const hasNativeInterest =
    typeof HTMLButtonElement !== 'undefined' && 'interestForElement' in HTMLButtonElement.prototype
  const hasNativeAnchor =
    typeof CSS !== 'undefined' && typeof CSS.supports === 'function' && CSS.supports('position-area', 'block-end')

  const updateFallbackCoords = useCallback(() => {
    if (hasNativeAnchor) return
    const btn = triggerRef.current
    const pop = popRef.current
    if (!btn || !pop) return
    const br = btn.getBoundingClientRect()
    const pw = Math.min(340, window.innerWidth - 24)
    const ph = Math.min(pop.offsetHeight || 220, window.innerHeight * 0.65)
    let left = br.left
    if (left + pw > window.innerWidth - 12) left = window.innerWidth - pw - 12
    if (left < 12) left = 12
    let top = br.bottom + 8
    if (top + ph > window.innerHeight - 12 && br.top - ph - 8 >= 12) {
      top = br.top - ph - 8
    } else if (top + ph > window.innerHeight - 12) {
      top = Math.max(12, window.innerHeight - ph - 12)
    }
    pop.style.setProperty('--rib-left', `${Math.round(left)}px`)
    pop.style.setProperty('--rib-top', `${Math.round(top)}px`)
    pop.classList.add('rib-positioned')
  }, [hasNativeAnchor])

  const showInfo = useCallback(
    ({ pinned = false } = {}) => {
      clearTimeout(hoverTimerRef.current)
      pinnedRef.current = pinnedRef.current || pinned
      const pop = popRef.current
      if (!pop) return
      if (hasNativePopover) {
        if (!pop.matches(':popover-open')) {
          try {
            pop.showPopover({ source: triggerRef.current })
          } catch {
            try {
              pop.showPopover()
            } catch { /* popover already open or detached */ }
          }
        }
        requestAnimationFrame(updateFallbackCoords)
      } else {
        setOpen(true)
        requestAnimationFrame(updateFallbackCoords)
      }
    },
    [hasNativePopover, updateFallbackCoords]
  )

  const hideInfo = useCallback(
    ({ force = false } = {}) => {
      clearTimeout(hoverTimerRef.current)
      if (pinnedRef.current && !force) return
      pinnedRef.current = false
      const pop = popRef.current
      if (!pop) return
      if (hasNativePopover) {
        if (pop.matches(':popover-open')) {
          try {
            pop.hidePopover()
          } catch { /* already closed */ }
        }
      } else {
        setOpen(false)
      }
    },
    [hasNativePopover]
  )

  useEffect(() => {
    const pop = popRef.current
    if (!pop || !hasNativePopover) return undefined
    const onToggle = e => {
      const isOpen = e.newState === 'open'
      setOpen(isOpen)
      if (isOpen) {
        requestAnimationFrame(updateFallbackCoords)
      } else {
        pinnedRef.current = false
      }
    }
    pop.addEventListener('toggle', onToggle)
    return () => pop.removeEventListener('toggle', onToggle)
  }, [hasNativePopover, updateFallbackCoords])

  useEffect(() => {
    if (hasNativePopover || !open) return undefined
    const onDown = e => {
      if (
        triggerRef.current?.contains(e.target) ||
        popRef.current?.contains(e.target)
      ) {
        return
      }
      hideInfo({ force: true })
    }
    const onKey = e => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        hideInfo({ force: true })
      }
    }
    document.addEventListener('pointerdown', onDown)
    document.addEventListener('keydown', onKey, true)
    return () => {
      document.removeEventListener('pointerdown', onDown)
      document.removeEventListener('keydown', onKey, true)
    }
  }, [hasNativePopover, open, hideInfo])

  useEffect(() => () => clearTimeout(hoverTimerRef.current), [])

  function scheduleHoverClose() {
    if (hasNativeInterest || pinnedRef.current) return
    clearTimeout(hoverTimerRef.current)
    hoverTimerRef.current = setTimeout(() => hideInfo(), 150)
  }

  function handleTriggerClick(e) {
    e.stopPropagation()
    if (hasNativeInterest) return
    if (open && pinnedRef.current) {
      hideInfo({ force: true })
    } else {
      showInfo({ pinned: true })
    }
  }

  return (
    <span className="rib-wrap" onClick={e => e.stopPropagation()}>
      <button
        ref={triggerRef}
        type="button"
        className={chipText ? 'rib-trigger-chip' : 'rib-trigger-dot'}
        aria-label={chipText ? undefined : label}
        aria-expanded={open}
        {...(hasNativePopover ? { interestfor: popId, popoverTarget: popId, popoverTargetAction: 'show' } : {})}
        onMouseEnter={() => { if (!hasNativeInterest) showInfo({ pinned: false }) }}
        onMouseLeave={scheduleHoverClose}
        onFocus={() => { if (!hasNativeInterest) showInfo({ pinned: false }) }}
        onBlur={e => {
          if (hasNativeInterest || pinnedRef.current) return
          if (!popRef.current?.contains(e.relatedTarget)) scheduleHoverClose()
        }}
        onClick={handleTriggerClick}
      >
        {chipText ? (
          <>
            <span className="rib-trigger-chip-icon" aria-hidden="true">i</span>
            <span>{chipText}</span>
          </>
        ) : (
          <span aria-hidden="true">i</span>
        )}
      </button>

      <div
        ref={popRef}
        id={popId}
        role="tooltip"
        className={`rib-popover${!hasNativePopover ? ` rib-legacy-fallback${open ? ' rib-open' : ''}` : ''}`}
        {...(hasNativePopover ? { popover: 'hint' } : {})}
        onClick={e => e.stopPropagation()}
        onMouseEnter={() => clearTimeout(hoverTimerRef.current)}
        onMouseLeave={scheduleHoverClose}
      >
        {title && <div className="rib-pop-head">{title}</div>}
        {children && <p className="rib-pop-body">{children}</p>}
        {Array.isArray(items) && items.length > 0 && (
          <div className="rib-pop-list">
            {items.map((item, idx) => (
              <div key={item.key || idx} className="rib-pop-item">
                {item.label && <span className="rib-pop-item-label">{item.label}: </span>}
                <span>{item.text}</span>
              </div>
            ))}
          </div>
        )}
        {note && <div className="rib-pop-note">{note}</div>}
      </div>
    </span>
  )
}

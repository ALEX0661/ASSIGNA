import React, { Fragment, useCallback, useEffect, useId, useRef, useState } from 'react'
import { DEPT_ACCENT_PALETTE, getDeptAccent } from './superAdminUtils'

/**
 * Native `<dialog>` modal following modern-web-guidance:
 * - Opened via `showModal()` for top-layer focus & inert background
 * - No redundant `role="dialog"` / `aria-modal`
 * - `aria-labelledby` pointing to an `<h1>`
 * - Light dismiss via `closedby="any"` with geometry pointerdown/up fallback
 */
export function SaDialog({ open, title, subtitle, onClose, wide = false, closeDisabled = false, children }) {
  const ref = useRef(null)
  const titleId = useId()
  const pressedOutsideRef = useRef(false)
  const supportsClosedBy = typeof HTMLDialogElement !== 'undefined' && 'closedBy' in HTMLDialogElement.prototype

  useEffect(() => {
    const dlg = ref.current
    if (!dlg) return
    if (open) {
      if (!dlg.open) dlg.showModal()
    } else if (dlg.open) {
      dlg.close()
    }
  }, [open])

  function handleCancel(e) {
    if (closeDisabled) {
      e.preventDefault()
    }
  }

  function handleDialogClose() {
    const dlg = ref.current
    if (dlg) dlg.returnValue = ''
    onClose?.()
  }

  function isPointerOutside(e, dlg) {
    const r = dlg.getBoundingClientRect()
    return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom
  }

  function handlePointerDown(e) {
    if (supportsClosedBy || closeDisabled || !ref.current) return
    pressedOutsideRef.current = isPointerOutside(e, ref.current)
  }

  function handlePointerUp(e) {
    if (supportsClosedBy || closeDisabled || !ref.current) return
    if (pressedOutsideRef.current && isPointerOutside(e, ref.current)) {
      ref.current.close()
    }
    pressedOutsideRef.current = false
  }

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      closedby={closeDisabled ? 'none' : 'any'}
      className={`sa-dialog${wide ? ' sa-dialog-wide' : ''}`}
      onCancel={handleCancel}
      onClose={handleDialogClose}
      onPointerDown={handlePointerDown}
      onPointerUp={handlePointerUp}
    >
      {open && (
        <>
          <div className="sa-dialog-head">
            <div style={{ minWidth: 0 }}>
              <h1 id={titleId} className="sa-dialog-title">
                {title}
              </h1>
              {subtitle && (
                <p style={{ margin: '3px 0 0', fontSize: 12, color: 'var(--muted)' }}>
                  {subtitle}
                </p>
              )}
            </div>
            <button
              type="button"
              onClick={() => !closeDisabled && ref.current?.close()}
              disabled={closeDisabled}
              aria-label="Close dialog"
              className="sa-compact-chip"
              style={{
                width: 32, height: 32, borderRadius: 8,
                border: '1px solid var(--border)',
                background: 'var(--bg)', color: 'var(--ink)',
                fontSize: 17, cursor: closeDisabled ? 'not-allowed' : 'pointer',
                display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
                flexShrink: 0,
              }}
            >
              ×
            </button>
          </div>
          <div className="sa-dialog-body">{children}</div>
        </>
      )}
    </dialog>
  )
}

function StatusIcon({ tone }) {
  if (tone === 'ok') {
    return (
      <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <polyline points="20 6 9 17 4 12" />
      </svg>
    )
  }
  if (tone === 'warn') {
    return (
      <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0Z" />
        <line x1="12" y1="9" x2="12" y2="13" />
        <line x1="12" y1="17" x2="12.01" y2="17" />
      </svg>
    )
  }
  if (tone === 'err') {
    return (
      <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <circle cx="12" cy="12" r="10" />
        <line x1="15" y1="9" x2="9" y2="15" />
        <line x1="9" y1="9" x2="15" y2="15" />
      </svg>
    )
  }
  if (tone === 'info') {
    return (
      <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <circle cx="12" cy="12" r="10" />
        <line x1="12" y1="16" x2="12" y2="12" />
        <line x1="12" y1="8" x2="12.01" y2="8" />
      </svg>
    )
  }
  return <span style={{ width: 6, height: 6, borderRadius: '50%', background: 'currentColor', flexShrink: 0 }} aria-hidden="true" />
}

export function StatusPill({ tone = 'neutral', label, pulse = false }) {
  const palette = {
    ok: {
      bg: 'var(--status-ok-bg)',
      color: 'var(--status-ok-text)',
      border: 'var(--status-ok-border)',
      dot: '#16A34A',
    },
    warn: {
      bg: 'var(--status-warn-bg)',
      color: 'var(--status-warn-text)',
      border: 'var(--status-warn-border)',
      dot: '#D97706',
    },
    err: {
      bg: 'var(--status-err-bg)',
      color: 'var(--status-err-text)',
      border: 'var(--status-err-border)',
      dot: '#DC2626',
    },
    info: {
      bg: 'var(--sa-blue-soft)',
      color: 'var(--sa-blue-text)',
      border: 'var(--sa-blue-border)',
      dot: '#2563EB',
    },
    neutral: {
      bg: 'var(--bg)',
      color: 'var(--muted)',
      border: 'var(--border)',
      dot: 'var(--muted2)',
    },
  }[tone] || {
    bg: 'var(--bg)',
    color: 'var(--muted)',
    border: 'var(--border)',
    dot: 'var(--muted2)',
  }

  return (
    <span style={{
      display: 'inline-flex',
      alignItems: 'center',
      gap: 5,
      padding: '3px 9px',
      borderRadius: 99,
      background: palette.bg,
      color: palette.color,
      border: `1px solid ${palette.border}`,
      fontSize: 11,
      fontWeight: 700,
      whiteSpace: 'nowrap',
    }}>
      {pulse ? (
        <span className="sa-pulse-dot" style={{ background: palette.dot }} aria-hidden="true" />
      ) : (
        <StatusIcon tone={tone} />
      )}
      {label}
    </span>
  )
}

export function DeptChip({ department, label }) {
  const accent = getDeptAccent(department)
  const text = label || (typeof department === 'object' ? (department?.displayCode || department?.code) : department) || 'CCS'
  return (
    <span style={{
      display: 'inline-flex',
      alignItems: 'center',
      gap: 5,
      padding: '2.5px 8px',
      borderRadius: 7,
      fontSize: 11,
      fontWeight: 800,
      letterSpacing: '0.04em',
      background: `color-mix(in oklab, ${accent} 14%, var(--surface))`,
      border: `1px solid color-mix(in oklab, ${accent} 34%, var(--surface))`,
      color: 'var(--ink)',
      whiteSpace: 'nowrap',
    }}>
      <span style={{ width: 7, height: 7, borderRadius: '50%', background: accent, flexShrink: 0 }} aria-hidden="true" />
      {text}
    </span>
  )
}

export function RoleBadges({ account }) {
  if (!account) return null
  const pills = []

  if (account.isSuperAdmin) {
    pills.push({
      key: 'super',
      label: 'Super Admin',
      bg: 'var(--sa-violet-soft)',
      color: 'var(--sa-violet-text)',
      border: 'var(--sa-violet-border)',
    })
  }
  if (account.isAdmin) {
    pills.push({
      key: 'dean',
      label: 'Dean',
      bg: 'var(--sa-amber-soft)',
      color: 'var(--sa-amber-text)',
      border: 'var(--sa-amber-border)',
    })
  }
  if (account.isCoordinator) {
    pills.push({
      key: 'chair',
      label: account.coordinatorProgram ? `Chair · ${account.coordinatorProgram}` : 'Program Chair',
      bg: 'var(--sa-blue-soft)',
      color: 'var(--sa-blue-text)',
      border: 'var(--sa-blue-border)',
    })
  } else if (account.isFaculty) {
    pills.push({
      key: 'faculty',
      label: 'Faculty',
      bg: 'var(--bg)',
      color: 'var(--ink2)',
      border: 'var(--border)',
    })
  }

  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5, justifyContent: 'flex-start' }}>
      {pills.map(p => (
        <span
          key={p.key}
          style={{
            fontSize: 11,
            fontWeight: 700,
            padding: '2.5px 8px',
            borderRadius: 6,
            background: p.bg,
            color: p.color,
            border: `1px solid ${p.border}`,
            whiteSpace: 'nowrap',
          }}
        >
          {p.label}
        </span>
      ))}
    </div>
  )
}

export function ToastBanner({ toast, onDismiss }) {
  if (!toast?.text) return null
  const isErr = toast.tone === 'err'
  return (
    <div
      role="status"
      aria-live="polite"
      style={{
        marginBottom: 16,
        padding: '10px 14px',
        borderRadius: 11,
        background: isErr ? 'var(--status-err-bg)' : 'var(--status-ok-bg)',
        border: `1px solid ${isErr ? 'var(--status-err-border)' : 'var(--status-ok-border)'}`,
        color: isErr ? 'var(--status-err-text)' : 'var(--status-ok-text)',
        fontSize: 12.5,
        fontWeight: 600,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: 10,
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
        <StatusIcon tone={isErr ? 'err' : 'ok'} />
        <span>{toast.text}</span>
      </div>
      <button
        type="button"
        onClick={onDismiss}
        aria-label="Dismiss message"
        className="sa-compact-chip"
        style={{
          background: 'transparent',
          border: 'none',
          color: 'inherit',
          fontSize: 16,
          lineHeight: 1,
          cursor: 'pointer',
          padding: '2px 4px',
        }}
      >
        ×
      </button>
    </div>
  )
}

export function AccentColorPicker({ value, onChange }) {
  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 7, alignItems: 'center' }}>
      {DEPT_ACCENT_PALETTE.map(item => {
        const active = (value || '').toUpperCase() === item.color.toUpperCase()
        return (
          <button
            key={item.color}
            type="button"
            className="sa-compact-chip"
            aria-label={item.label}
            aria-pressed={active}
            title={item.label}
            onClick={() => onChange?.(item.color)}
            style={{
              width: 26,
              height: 26,
              borderRadius: '50%',
              border: active ? '2.5px solid var(--ink)' : '2px solid var(--surface)',
              boxShadow: active
                ? `0 0 0 2px ${item.color}`
                : '0 0 0 1px var(--border)',
              background: item.color,
              cursor: 'pointer',
              padding: 0,
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: '#FFFFFF',
            }}
          >
            {active && (
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" aria-hidden="true">
                <polyline points="20 6 9 17 4 12" />
              </svg>
            )}
          </button>
        )
      })}
    </div>
  )
}

/**
 * Viewport-aware overflow action menu built on Popover API, CSS Anchor
 * Positioning, Invoker Commands (with popovertarget/legacy fallback), and
 * focusgroup="menu nomemory" (with roving arrow-key/ARIA fallback).
 */
export function SaActionMenu({
  triggerLabel,
  headerTitle,
  headerSubtitle,
  groups = [],
  disabled = false,
  busy = false,
}) {
  const triggerId = useId()
  const menuId = useId()
  const triggerRef = useRef(null)
  const popoverRef = useRef(null)
  const menuRef = useRef(null)
  const openedByPointerRef = useRef(false)
  const focusTargetRef = useRef(null)
  const [open, setOpen] = useState(false)
  const isMenuOpen = !disabled && open

  const hasNativePopover =
    typeof HTMLElement !== 'undefined' && Object.hasOwn(HTMLElement.prototype, 'popover')
  const hasCommandInvoker =
    typeof HTMLButtonElement !== 'undefined' && 'commandForElement' in HTMLButtonElement.prototype
  const hasNativeFocusgroup =
    typeof HTMLElement !== 'undefined' && 'focusGroup' in HTMLElement.prototype
  const hasNativeAnchor =
    typeof CSS !== 'undefined' && typeof CSS.supports === 'function' && CSS.supports('position-area', 'block-end')

  const visibleGroups = groups.filter(g => Array.isArray(g) && g.length > 0)

  const getEnabledItems = useCallback(() => {
    const container = menuRef.current
    if (!container) return []
    return [...container.querySelectorAll('button')].filter(
      el => !el.disabled && el.getAttribute('aria-disabled') !== 'true'
    )
  }, [])

  const focusEdgeItem = useCallback((edge = 'first') => {
    const items = getEnabledItems()
    if (items.length === 0) return
    const target = edge === 'last' ? items[items.length - 1] : items[0]
    target.focus({ preventScroll: true })
  }, [getEnabledItems])

  const updateFallbackCoords = useCallback(() => {
    if (hasNativeAnchor && hasNativePopover) return
    const btn = triggerRef.current
    const pop = popoverRef.current
    if (!btn || !pop) return
    const br = btn.getBoundingClientRect()
    const pw = Math.min(Math.max(pop.offsetWidth || 212, 212), window.innerWidth - 24)
    const ph = pop.offsetHeight || 200
    let left = br.right - pw
    if (left < 12) left = 12
    if (left + pw > window.innerWidth - 12) left = Math.max(12, window.innerWidth - pw - 12)
    let top = br.bottom + 6
    if (top + ph > window.innerHeight - 12 && br.top - ph - 6 >= 12) {
      top = br.top - ph - 6
    } else if (top + ph > window.innerHeight - 12) {
      top = Math.max(12, window.innerHeight - ph - 12)
    }
    pop.style.setProperty('--sa-menu-left', `${Math.round(left)}px`)
    pop.style.setProperty('--sa-menu-top', `${Math.round(top)}px`)
    pop.classList.add('sa-menu-positioned')
  }, [hasNativeAnchor, hasNativePopover])

  const closeMenu = useCallback(({ restoreFocus = false } = {}) => {
    const pop = popoverRef.current
    if (hasNativePopover) {
      if (pop && pop.matches(':popover-open')) {
        try {
          pop.hidePopover()
        } catch { /* already closed */ }
      }
    } else {
      setOpen(false)
    }
    if (restoreFocus) {
      triggerRef.current?.focus({ preventScroll: true })
    }
  }, [hasNativePopover])

  useEffect(() => {
    const pop = popoverRef.current
    if (!pop || !hasNativePopover) return undefined
    const onToggle = e => {
      const isOpen = e.newState === 'open'
      setOpen(isOpen)
      if (isOpen) {
        if (!hasNativeAnchor) {
          requestAnimationFrame(updateFallbackCoords)
        }
        const edge = focusTargetRef.current
        focusTargetRef.current = null
        if (!openedByPointerRef.current) {
          requestAnimationFrame(() => focusEdgeItem(edge || 'first'))
        }
        openedByPointerRef.current = false
      } else {
        focusTargetRef.current = null
        openedByPointerRef.current = false
      }
    }
    pop.addEventListener('toggle', onToggle)
    return () => pop.removeEventListener('toggle', onToggle)
  }, [hasNativePopover, hasNativeAnchor, updateFallbackCoords, focusEdgeItem])

  useEffect(() => {
    if (hasNativePopover || !open) return undefined
    requestAnimationFrame(() => {
      updateFallbackCoords()
      const edge = focusTargetRef.current
      focusTargetRef.current = null
      if (!openedByPointerRef.current) {
        focusEdgeItem(edge || 'first')
      }
      openedByPointerRef.current = false
    })
    const onPointerDownOutside = e => {
      if (
        triggerRef.current?.contains(e.target) ||
        popoverRef.current?.contains(e.target)
      ) {
        return
      }
      closeMenu({ restoreFocus: false })
    }
    document.addEventListener('pointerdown', onPointerDownOutside)
    return () => document.removeEventListener('pointerdown', onPointerDownOutside)
  }, [hasNativePopover, open, updateFallbackCoords, focusEdgeItem, closeMenu])

  useEffect(() => {
    if (!isMenuOpen) return undefined
    const onFocusIn = e => {
      if (
        triggerRef.current?.contains(e.target) ||
        popoverRef.current?.contains(e.target)
      ) {
        return
      }
      closeMenu({ restoreFocus: false })
    }
    document.addEventListener('focusin', onFocusIn)
    return () => document.removeEventListener('focusin', onFocusIn)
  }, [isMenuOpen, closeMenu])

  useEffect(() => {
    if (!isMenuOpen || (hasNativeAnchor && hasNativePopover)) return undefined
    const onResize = () => updateFallbackCoords()
    const onScroll = e => {
      if (popoverRef.current?.contains(e.target)) return
      closeMenu({ restoreFocus: false })
    }
    window.addEventListener('resize', onResize)
    window.addEventListener('scroll', onScroll, true)
    return () => {
      window.removeEventListener('resize', onResize)
      window.removeEventListener('scroll', onScroll, true)
    }
  }, [isMenuOpen, hasNativeAnchor, hasNativePopover, updateFallbackCoords, closeMenu])

  useEffect(() => {
    if (!disabled || !hasNativePopover) return
    const pop = popoverRef.current
    if (pop && pop.matches(':popover-open')) {
      try {
        pop.hidePopover()
      } catch { /* already closed */ }
    }
  }, [disabled, hasNativePopover])

  function handleTriggerPointerDown() {
    openedByPointerRef.current = true
    focusTargetRef.current = null
  }

  function handleTriggerKeyDown(e) {
    if (disabled) return
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      const edge = e.key === 'ArrowUp' ? 'last' : 'first'
      if (isMenuOpen) {
        focusEdgeItem(edge)
      } else {
        openedByPointerRef.current = false
        focusTargetRef.current = edge
        if (hasNativePopover) {
          triggerRef.current?.click()
        } else {
          setOpen(true)
        }
      }
    } else if (e.key === 'Enter' || e.key === ' ') {
      if (!isMenuOpen) {
        openedByPointerRef.current = false
        focusTargetRef.current = 'first'
      }
    }
  }

  function handleTriggerLegacyClick() {
    if (hasNativePopover || disabled) return
    setOpen(prev => !prev)
  }

  function handleMenuKeyDown(e) {
    if (e.key === 'Tab') {
      closeMenu({ restoreFocus: false })
      return
    }
    if (e.key === 'Escape' && !hasNativePopover) {
      e.preventDefault()
      e.stopPropagation()
      closeMenu({ restoreFocus: true })
      return
    }
    if (e.key === 'Home' || e.key === 'End') {
      e.preventDefault()
      focusEdgeItem(e.key === 'End' ? 'last' : 'first')
      return
    }
    if (!hasNativeFocusgroup && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
      const items = getEnabledItems()
      if (items.length === 0) return
      e.preventDefault()
      e.stopPropagation()
      const current = items.indexOf(document.activeElement)
      const delta = e.key === 'ArrowUp' ? -1 : 1
      const next = current < 0
        ? (delta > 0 ? 0 : items.length - 1)
        : (current + delta + items.length) % items.length
      items[next].focus({ preventScroll: true })
    }
  }

  const triggerProps = {
    ref: triggerRef,
    id: triggerId,
    type: 'button',
    className: 'sa-row-act-more sa-compact-chip',
    'aria-haspopup': 'menu',
    'aria-expanded': isMenuOpen,
    'aria-label': triggerLabel,
    title: 'More actions',
    disabled,
    onPointerDown: handleTriggerPointerDown,
    onKeyDown: handleTriggerKeyDown,
    ...(hasCommandInvoker
      ? { commandfor: menuId, command: 'toggle-popover' }
      : hasNativePopover
        ? { popoverTarget: menuId }
        : { onClick: handleTriggerLegacyClick }),
  }

  return (
    <>
      <button {...triggerProps}>
        {busy ? (
          <svg
            width="13"
            height="13"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.4"
            strokeLinecap="round"
            className="sv-spin"
            aria-hidden="true"
          >
            <path d="M21 12a9 9 0 1 1-6.219-8.56" />
          </svg>
        ) : (
          <svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
            <circle cx="5" cy="12" r="1.9" />
            <circle cx="12" cy="12" r="1.9" />
            <circle cx="19" cy="12" r="1.9" />
          </svg>
        )}
      </button>
      <div
        ref={popoverRef}
        id={menuId}
        popover={hasNativePopover ? 'auto' : undefined}
        className={
          hasNativePopover
            ? 'sa-action-popover'
            : `sa-action-popover sa-menu-legacy${isMenuOpen ? ' sa-menu-legacy-open' : ''}`
        }
      >
        {(headerTitle || headerSubtitle) && (
          <div className="sa-menu-head" aria-hidden="true">
            {headerTitle && <div className="sa-menu-head-title">{headerTitle}</div>}
            {headerSubtitle && <div className="sa-menu-head-sub">{headerSubtitle}</div>}
          </div>
        )}
        <div
          ref={menuRef}
          focusgroup="menu nomemory"
          aria-labelledby={triggerId}
          className="sa-menu-list"
          onKeyDown={handleMenuKeyDown}
          {...(!hasNativeFocusgroup ? { role: 'menu' } : {})}
        >
          {visibleGroups.map((group, gIdx) => (
            <Fragment key={`g-${gIdx}`}>
              {gIdx > 0 && <hr className="sa-menu-sep" aria-hidden="true" />}
              {group.map(item => {
                const toneClass =
                  item.tone === 'danger'
                    ? ' sa-menu-item-danger'
                    : item.tone === 'ok'
                      ? ' sa-menu-item-ok'
                      : item.tone === 'warn'
                        ? ' sa-menu-item-warn'
                        : ''
                return (
                  <button
                    key={item.id || item.label}
                    type="button"
                    className={`sa-menu-item${toneClass}`}
                    disabled={Boolean(item.disabled)}
                    title={item.title}
                    {...(!hasNativeFocusgroup ? { role: 'menuitem' } : {})}
                    onPointerMove={e => {
                      if (!item.disabled && document.activeElement !== e.currentTarget) {
                        e.currentTarget.focus({ preventScroll: true })
                      }
                    }}
                    onClick={() => {
                      if (item.disabled) return
                      closeMenu({ restoreFocus: !item.opensDialog })
                      item.onSelect?.()
                    }}
                  >
                    {item.icon && (
                      <span className="sa-menu-item-icon" aria-hidden="true">
                        {item.icon}
                      </span>
                    )}
                    <span>{item.label}</span>
                    {item.hint && <span className="sa-menu-item-hint">{item.hint}</span>}
                  </button>
                )
              })}
            </Fragment>
          ))}
        </div>
      </div>
    </>
  )
}

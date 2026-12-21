import { useEffect, useLayoutEffect, useRef, useState } from 'react'

/**
 * Small "i" button that opens a help popover on click (not hover, so it works
 * on touch screens and the text can be read at leisure).
 *
 *   <InfoTip title="Fixed start times">Plain explanation…</InfoTip>
 *   <InfoTip title="…" example="Mon + Tue at 8:30 AM">…</InfoTip>
 *
 * The popover flips to stay inside the window.
 */
export default function InfoTip({ title, children, example, label = 'More info', width = 300, size = 18 }) {
  const [open, setOpen] = useState(false)
  const [shift, setShift] = useState({ x: 0, above: false })
  const wrap = useRef(null)
  const pop = useRef(null)

  useEffect(() => {
    if (!open) return undefined
    const onDown = e => { if (wrap.current && !wrap.current.contains(e.target)) setOpen(false) }
    const onKey = e => { if (e.key === 'Escape') { e.stopPropagation(); setOpen(false) } }
    document.addEventListener('pointerdown', onDown)
    document.addEventListener('keydown', onKey, true)
    return () => {
      document.removeEventListener('pointerdown', onDown)
      document.removeEventListener('keydown', onKey, true)
    }
  }, [open])

  // Keep the popover on screen: slide it sideways, or open upwards near the bottom.
  useLayoutEffect(() => {
    if (!open || !pop.current) return
    const r = pop.current.getBoundingClientRect()
    const margin = 12
    let x = 0
    if (r.right > window.innerWidth - margin) x = window.innerWidth - margin - r.right
    if (r.left + x < margin) x = margin - r.left
    const above = r.bottom > window.innerHeight - margin && r.top - r.height - 30 > margin
    setShift({ x, above })
  }, [open])

  return (
    <span ref={wrap} style={{ position: 'relative', display: 'inline-flex', verticalAlign: 'middle', flexShrink: 0 }}>
      <button
        type="button"
        aria-label={label}
        aria-expanded={open}
        onClick={e => { e.stopPropagation(); setOpen(o => !o) }}
        style={{
          width: size, height: size, borderRadius: 999, padding: 0, cursor: 'pointer',
          fontSize: size * 0.6, fontWeight: 800, fontFamily: 'inherit', lineHeight: 1,
          display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
          border: `1px solid ${open ? 'var(--meadow)' : 'var(--border)'}`,
          background: open ? 'var(--meadow-soft)' : 'var(--surface)',
          color: open ? 'var(--meadow-text)' : 'var(--muted)',
        }}
      >
        i
      </button>
      {open && (
        <div
          ref={pop}
          role="dialog"
          aria-label={title || label}
          onClick={e => e.stopPropagation()}
          style={{
            position: 'absolute', zIndex: 10050, left: 0, width, maxWidth: 'calc(100vw - 24px)',
            ...(shift.above ? { bottom: '100%', marginBottom: 8 } : { top: '100%', marginTop: 8 }),
            transform: `translateX(${shift.x}px)`,
            padding: '14px 16px', borderRadius: 12, textAlign: 'left',
            background: 'var(--surface)', color: 'var(--ink)', border: '1px solid var(--border)',
            boxShadow: '0 16px 40px rgba(0,0,0,.28)',
            fontSize: 12.5, lineHeight: 1.6, fontWeight: 500, whiteSpace: 'normal',
            display: 'flex', flexDirection: 'column', gap: 8,
          }}
        >
          {title && <div style={{ fontSize: 13.5, fontWeight: 800 }}>{title}</div>}
          <div style={{ color: 'var(--ink)' }}>{children}</div>
          {example && (
            <div style={{ padding: '8px 10px', borderRadius: 8, background: 'var(--bg)', border: '1px solid var(--border)', color: 'var(--muted)', fontWeight: 600 }}>
              <span style={{ fontWeight: 800, color: 'var(--ink)' }}>Example: </span>{example}
            </div>
          )}
        </div>
      )}
    </span>
  )
}

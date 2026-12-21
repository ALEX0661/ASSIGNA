import { useEffect, useId, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'

const WELCOME_WIZARD_CSS = `
dialog.ww-dialog {
  border: 1px solid var(--border);
  border-radius: 18px;
  padding: 0;
  background: var(--surface);
  color: var(--ink);
  inline-size: min(560px, calc(100dvw - 20px));
  max-block-size: calc(100dvh - 20px - env(safe-area-inset-top, 0px) - env(safe-area-inset-bottom, 0px));
  box-shadow: var(--shadow-lg, 0 24px 64px rgba(0, 0, 0, 0.28));
  overflow: hidden;
  font-family: 'Inter', sans-serif;
}

dialog.ww-dialog[open] {
  display: flex;
  flex-direction: column;
  margin: auto;
}

dialog.ww-dialog:modal {
  overscroll-behavior: contain;
}

dialog.ww-dialog::backdrop {
  overflow: hidden;
  overscroll-behavior: contain;
  background: var(--backdrop, rgba(15, 23, 42, 0.52));
  backdrop-filter: blur(4px);
}

.ww-header {
  flex-shrink: 0;
  padding: clamp(13px, 3vw, 22px) clamp(14px, 3.8vw, 26px) clamp(11px, 2.5vw, 18px);
  background: linear-gradient(135deg, var(--meadow-mid, #15803D) 0%, var(--meadow-deep, #0F5C2C) 100%);
  color: #fff;
}

.ww-header-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  margin-block-end: 8px;
}

.ww-badge {
  font-size: 10.5px;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.7px;
  padding: 3px 10px;
  border-radius: 99px;
  background: rgba(255, 255, 255, 0.18);
  color: #fff;
  max-inline-size: 100%;
  overflow-wrap: break-word;
}

.ww-close-btn {
  flex-shrink: 0;
  width: 32px;
  height: 32px;
  padding: 0;
  border-radius: 9px;
  border: 1px solid rgba(255, 255, 255, 0.32);
  background: rgba(255, 255, 255, 0.15);
  color: #fff;
  cursor: pointer;
  font-size: 16px;
  font-weight: 700;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  transition: background 0.15s ease;
}
.ww-close-btn:hover {
  background: rgba(255, 255, 255, 0.26);
}

.ww-title {
  margin: 0;
  font-size: clamp(16.5px, 4.3vw, 19px);
  font-weight: 800;
  font-family: 'Sora', sans-serif;
  line-height: 1.24;
  color: #fff;
  text-wrap: balance;
}

.ww-subtitle {
  margin: 5px 0 0;
  font-size: clamp(11.5px, 2.9vw, 12.5px);
  color: rgba(255, 255, 255, 0.9);
  line-height: 1.45;
  text-wrap: pretty;
}

.ww-progress {
  display: flex;
  gap: 6px;
  margin-block-start: clamp(10px, 2.5vw, 15px);
}

.ww-step-bar {
  flex: 1 1 0;
  height: 5px;
  border-radius: 99px;
  border: none;
  padding: 0;
  cursor: pointer;
  transition: background 0.2s ease;
}

.ww-body {
  flex: 1 1 auto;
  min-block-size: 0;
  overflow-y: auto;
  overscroll-behavior: contain;
  -webkit-overflow-scrolling: touch;
  padding: clamp(12px, 3vw, 20px) clamp(14px, 3.8vw, 26px);
  display: flex;
  flex-direction: column;
  gap: clamp(8px, 2vw, 11px);
}

.ww-point-card {
  display: flex;
  align-items: flex-start;
  gap: 11px;
  padding: clamp(9px, 2.4vw, 11px) clamp(11px, 2.8vw, 14px);
  border-radius: 11px;
  background: var(--bg);
  border: 1px solid var(--border);
}

.ww-point-num {
  width: 24px;
  height: 24px;
  border-radius: 7px;
  background: var(--meadow-soft);
  color: var(--meadow-text);
  border: 1px solid var(--meadow-border);
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 11.5px;
  font-weight: 800;
  flex-shrink: 0;
  margin-block-start: 1px;
}

.ww-point-content {
  flex: 1 1 auto;
  min-inline-size: 0;
}

.ww-point-label {
  font-size: clamp(12.5px, 3.2vw, 13px);
  font-weight: 700;
  color: var(--ink);
  line-height: 1.35;
}

.ww-point-desc {
  font-size: clamp(11.5px, 2.9vw, 12px);
  color: var(--muted);
  margin-block-start: 2px;
  line-height: 1.45;
  overflow-wrap: break-word;
}

.ww-cta-row {
  margin-block-start: 2px;
  display: flex;
  justify-content: flex-end;
}

.ww-cta-btn {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 7px 14px;
  border-radius: 8px;
  border: 1px solid var(--meadow-border);
  background: var(--meadow-soft);
  color: var(--meadow-text);
  font-size: 12px;
  font-weight: 700;
  font-family: 'Inter', sans-serif;
  cursor: pointer;
}

.ww-footer {
  flex-shrink: 0;
  padding: clamp(10px, 2.4vw, 14px) clamp(14px, 3.8vw, 26px);
  border-block-start: 1px solid var(--border);
  background: var(--bg);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  flex-wrap: wrap;
}

.ww-footer-actions {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-inline-start: auto;
}

.ww-skip-btn {
  background: none;
  border: none;
  padding: 6px 8px;
  font-size: 12px;
  font-weight: 600;
  color: var(--muted);
  font-family: 'Inter', sans-serif;
  cursor: pointer;
}

.ww-back-btn {
  padding: 8px 14px;
  border-radius: 9px;
  border: 1.5px solid var(--border);
  background: var(--surface);
  color: var(--ink);
  font-size: 12.5px;
  font-weight: 600;
  font-family: 'Inter', sans-serif;
  cursor: pointer;
}

.ww-next-btn {
  padding: 8px 18px;
  border-radius: 9px;
  border: none;
  background: var(--meadow);
  color: #fff;
  font-size: 12.5px;
  font-weight: 700;
  font-family: 'Inter', sans-serif;
  cursor: pointer;
  box-shadow: 0 3px 10px var(--meadow-shadow);
}

@media (max-width: 480px) {
  dialog.ww-dialog {
    border-radius: 15px;
    inline-size: calc(100dvw - 16px);
    max-block-size: calc(100dvh - 16px - env(safe-area-inset-top, 0px) - env(safe-area-inset-bottom, 0px));
  }
}

@media (pointer: coarse) {
  .ww-close-btn {
    min-inline-size: 40px;
    min-block-size: 40px;
  }
  .ww-footer button,
  .ww-cta-btn {
    min-block-size: 44px;
  }
}
`

function ensureWelcomeWizardStyles() {
  if (typeof document === 'undefined') return
  let styleEl = document.getElementById('welcome-wizard-style')
  if (!styleEl) {
    styleEl = document.createElement('style')
    styleEl.id = 'welcome-wizard-style'
    document.head.appendChild(styleEl)
  }
  if (styleEl.textContent !== WELCOME_WIZARD_CSS) {
    styleEl.textContent = WELCOME_WIZARD_CSS
  }
}

export default function WelcomeWizardModal({ open, onClose, steps = [] }) {
  ensureWelcomeWizardStyles()

  const navigate = useNavigate()
  const dialogRef = useRef(null)
  const pressedOutsideRef = useRef(false)
  const titleId = useId()

  const supportsClosedBy = typeof HTMLDialogElement !== 'undefined' && 'closedBy' in HTMLDialogElement.prototype

  useEffect(() => {
    const dlg = dialogRef.current
    if (!dlg) return
    if (open) {
      if (!dlg.open) dlg.showModal()
    } else if (dlg.open) {
      dlg.close()
    }
  }, [open])

  function handleDialogClose() {
    const dlg = dialogRef.current
    if (dlg) dlg.returnValue = ''
    if (open) onClose?.()
  }

  function requestClose() {
    const dlg = dialogRef.current
    if (dlg?.open) dlg.close()
    else onClose?.()
  }

  function isPointerOutside(e, dlg) {
    const r = dlg.getBoundingClientRect()
    return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom
  }

  function handlePointerDown(e) {
    if (supportsClosedBy || !dialogRef.current) return
    pressedOutsideRef.current = isPointerOutside(e, dialogRef.current)
  }

  function handlePointerUp(e) {
    if (supportsClosedBy || !dialogRef.current) return
    if (pressedOutsideRef.current && isPointerOutside(e, dialogRef.current)) {
      dialogRef.current.close()
    }
    pressedOutsideRef.current = false
  }

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      closedby="any"
      className="ww-dialog"
      onClose={handleDialogClose}
      onPointerDown={handlePointerDown}
      onPointerUp={handlePointerUp}
    >
      {open && steps.length > 0 && (
        <WelcomeWizardContent
          steps={steps}
          titleId={titleId}
          onRequestClose={requestClose}
          onNavigate={to => {
            requestClose()
            navigate(to)
          }}
        />
      )}
    </dialog>
  )
}

function WelcomeWizardContent({ steps, titleId, onRequestClose, onNavigate }) {
  const bodyRef = useRef(null)
  const [step, setStep] = useState(0)

  useEffect(() => {
    if (bodyRef.current) bodyRef.current.scrollTop = 0
  }, [step])

  const cur = steps[Math.min(step, Math.max(0, steps.length - 1))]
  const isLast = step >= steps.length - 1

  return (
    <>
      <div className="ww-header">
        <div className="ww-header-top">
          <span className="ww-badge">{cur.badge}</span>
          <button
            type="button"
            className="ww-close-btn"
            onClick={onRequestClose}
            title="Close guide"
            aria-label="Close guide"
          >
            ×
          </button>
        </div>
        <h1 id={titleId} className="ww-title">{cur.title}</h1>
        <p className="ww-subtitle">{cur.subtitle}</p>
        <div className="ww-progress">
          {steps.map((_, idx) => (
            <button
              key={idx}
              type="button"
              className="ww-step-bar"
              onClick={() => setStep(idx)}
              style={{ background: idx <= step ? '#fff' : 'rgba(255,255,255,0.28)' }}
              aria-label={`Step ${idx + 1} of ${steps.length}`}
            />
          ))}
        </div>
      </div>

      <div ref={bodyRef} className="ww-body">
        {(cur.points || []).map((pt, i) => (
          <div key={i} className="ww-point-card">
            <div className="ww-point-num">{i + 1}</div>
            <div className="ww-point-content">
              <div className="ww-point-label">{pt.label}</div>
              <div className="ww-point-desc">{pt.desc}</div>
            </div>
          </div>
        ))}

        {cur.cta && (
          <div className="ww-cta-row">
            <button
              type="button"
              className="ww-cta-btn"
              onClick={() => onNavigate(cur.cta.to)}
            >
              {cur.cta.label} →
            </button>
          </div>
        )}
      </div>

      <div className="ww-footer">
        <button type="button" className="ww-skip-btn" onClick={onRequestClose}>
          Skip guide
        </button>

        <div className="ww-footer-actions">
          {step > 0 && (
            <button type="button" className="ww-back-btn" onClick={() => setStep(s => s - 1)}>
              Back
            </button>
          )}
          <button
            type="button"
            className="ww-next-btn"
            autoFocus
            onClick={() => {
              if (isLast) onRequestClose()
              else setStep(s => s + 1)
            }}
          >
            {isLast ? "Got it, let's start!" : 'Next Step →'}
          </button>
        </div>
      </div>
    </>
  )
}

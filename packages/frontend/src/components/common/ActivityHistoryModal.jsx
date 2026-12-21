import { useEffect } from 'react'
import ActivityLogPanel from './ActivityLogPanel'
import ReadinessInfoBadge from './ReadinessInfoBadge'

export default function ActivityHistoryModal({
  isOpen,
  onClose,
  title = 'Change History',
  subtitle = 'Audit trail of recent updates and who made them.',
  category = '',
  targetUid = '',
  entityType = '',
  entityId = '',
  filterFn = null,
  emptyMessage = '',
  role = 'dean',
  limit = 80,
}) {
  useEffect(() => {
    if (!isOpen) return
    const onKeyDown = (e) => {
      if (e.key === 'Escape') onClose?.()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [isOpen, onClose])

  if (!isOpen) return null

  return (
    <div
      onClick={onClose}
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 1300,
        background: 'rgba(15, 23, 42, 0.52)',
        backdropFilter: 'blur(4px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 16,
      }}
    >
      <div
        onClick={e => e.stopPropagation()}
        style={{
          width: '100%',
          maxWidth: 740,
          maxHeight: '86dvh',
          background: 'var(--surface)',
          borderRadius: 18,
          border: '1px solid var(--border)',
          boxShadow: '0 24px 64px rgba(15, 23, 42, 0.28)',
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
          fontFamily: "'Inter', sans-serif",
        }}
      >
        {/* Header */}
        <div
          style={{
            padding: '16px 20px',
            borderBottom: '1px solid var(--border)',
            background: 'var(--meadow-soft)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 12,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 11, minWidth: 0 }}>
            <div
              style={{
                width: 34,
                height: 34,
                borderRadius: 10,
                background: 'var(--surface)',
                border: '1px solid var(--meadow-border)',
                color: 'var(--meadow-text)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: 0,
              }}
            >
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                <circle cx="12" cy="12" r="10" />
                <polyline points="12 6 12 12 16 14" />
              </svg>
            </div>
            <div style={{ minWidth: 0, display: 'flex', alignItems: 'center', gap: 8 }}>
              <div style={{ fontSize: 15, fontWeight: 800, color: 'var(--ink)', fontFamily: "'Sora', sans-serif" }}>
                {title}
              </div>
              {subtitle && (
                <ReadinessInfoBadge label={`About ${title}`} title={title}>
                  {subtitle}
                </ReadinessInfoBadge>
              )}
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close history modal"
            style={{
              width: 32,
              height: 32,
              padding: 0,
              lineHeight: 0,
              borderRadius: 8,
              border: '1px solid var(--border)',
              background: 'var(--surface)',
              color: 'var(--ink)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: 'pointer',
              flexShrink: 0,
            }}
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" style={{ display: 'block', flexShrink: 0 }}>
              <line x1="18" y1="6" x2="6" y2="18" />
              <line x1="6" y1="6" x2="18" y2="18" />
            </svg>
          </button>
        </div>

        {/* Body */}
        <div style={{ flex: 1, overflowY: 'auto', padding: '16px 20px' }}>
          <ActivityLogPanel
            mode="embedded"
            role={role}
            defaultCategory={category}
            targetUid={targetUid}
            entityType={entityType}
            entityId={entityId}
            filterFn={filterFn}
            emptyMessage={emptyMessage}
            limit={limit}
          />
        </div>
      </div>
    </div>
  )
}

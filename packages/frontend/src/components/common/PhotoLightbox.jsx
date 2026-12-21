import { useEffect } from 'react'

export default function PhotoLightbox({ src, name, onClose }) {
  useEffect(() => {
    if (!src) return
    const onKey = (e) => { if (e.key === 'Escape') onClose?.() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [src, onClose])

  if (!src) return null

  return (
    <div
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={name ? `${name} profile photo` : 'Profile photo preview'}
      style={{
        position: 'fixed', inset: 0, zIndex: 2000,
        background: 'rgba(10, 18, 14, 0.82)', backdropFilter: 'blur(6px)',
        display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center',
        padding: 24, gap: 14, cursor: 'zoom-out',
      }}
    >
      <div
        onClick={e => e.stopPropagation()}
        style={{
          position: 'relative', display: 'flex', flexDirection: 'column', alignItems: 'center',
          gap: 12, cursor: 'default',
        }}
      >
        <button
          type="button"
          onClick={onClose}
          aria-label="Close preview"
          style={{
            position: 'absolute', top: -14, right: -14,
            width: 34, height: 34, borderRadius: '50%',
            border: '1.5px solid rgba(255,255,255,0.28)',
            background: 'rgba(15, 23, 20, 0.9)', color: '#fff',
            fontSize: 18, fontWeight: 700, cursor: 'pointer',
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            boxShadow: '0 4px 16px rgba(0,0,0,0.4)',
          }}
        >
          ×
        </button>
        <img
          src={src}
          alt={name || 'Profile photo'}
          className="no-theme-filter"
          style={{
            width: 'min(360px, 82vw)', height: 'min(360px, 82vw)',
            borderRadius: 20, objectFit: 'cover',
            border: '3px solid rgba(255,255,255,0.22)',
            boxShadow: '0 24px 64px rgba(0,0,0,0.55)',
            background: '#111',
          }}
        />
        {name && (
          <div style={{
            color: '#fff', fontSize: 14, fontWeight: 700,
            fontFamily: "'Sora', sans-serif", letterSpacing: '0.03em',
            textShadow: '0 2px 8px rgba(0,0,0,0.5)',
          }}>
            {name}
          </div>
        )}
      </div>
    </div>
  )
}

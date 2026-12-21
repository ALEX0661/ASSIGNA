import { useEffect } from 'react'

const LEGAL_CONTENT = {
  terms: {
    badge: 'Institutional Policy',
    title: 'Terms & Conditions',
    updated: 'Effective Academic Year 2025–2026',
    sections: [
      {
        heading: '1. Authorized Use',
        body: 'GC ASSIGNA is an official academic scheduling platform intended exclusively for authorized Gordon College Deans, Program Chairs, and Faculty members. Access credentials are non-transferable and must be kept confidential.',
      },
      {
        heading: '2. Scheduling & Data Integrity',
        body: 'Users are responsible for verifying course curricula, room allocations, faculty specializations, and finalized timetables prior to official publication. Automated solver outputs serve as decision-support drafts subject to administrative approval.',
      },
      {
        heading: '3. Account Security & Conduct',
        body: 'Users must not attempt to bypass role-based access controls, share accounts, or perform automated scraping or stress testing against the system. Suspicious activity may result in temporary rate limiting or account suspension.',
      },
      {
        heading: '4. Availability & Revisions',
        body: 'Gordon College reserves the right to update scheduling policies, system features, and these Terms as academic or technical requirements evolve.',
      },
    ],
  },
  privacy: {
    badge: 'RA 10173 · Data Privacy Act',
    title: 'Data Privacy Policy',
    updated: 'Compliant with the Philippine Data Privacy Act of 2012',
    sections: [
      {
        heading: '1. Information We Collect',
        body: 'ASSIGNA processes only institutional academic records necessary for class scheduling: faculty full name, institutional email address, academic rank, department, employment status, educational attainment, course specializations, teaching load/deloading, and preferred teaching hours.',
      },
      {
        heading: '2. Purpose of Processing',
        body: 'Collected data is used solely to generate conflict-free class timetables, balance faculty teaching loads fairly, produce official college load sheets, and support academic resource planning.',
      },
      {
        heading: '3. Storage, Security & Access Controls',
        body: 'Authentication is managed via Firebase Authentication with role-based custom claims (Dean, Program Chair, Faculty). Schedule and faculty records are stored in Google Cloud Firestore with encrypted transport (HTTPS) and role-restricted API endpoints.',
      },
      {
        heading: '4. Your Rights as a Data Subject',
        body: 'In accordance with RA 10173, faculty members may review and update their profile, specializations, and schedule preferences directly in the Faculty Portal, or contact the College Dean / Data Protection Officer for corrections or data inquiries.',
      },
    ],
  },
}

export default function LegalModal({ type, onClose }) {
  useEffect(() => {
    if (!type) return
    const onKey = (e) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [type, onClose])

  if (!type || !LEGAL_CONTENT[type]) return null
  const doc = LEGAL_CONTENT[type]

  return (
    <div
      onClick={onClose}
      style={{
        position: 'fixed', inset: 0, zIndex: 10050,
        background: 'var(--backdrop, rgba(15, 23, 42, 0.55))', backdropFilter: 'blur(4px)',
        display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 12,
        fontFamily: "'Inter', sans-serif",
      }}
    >
      <div
        onClick={e => e.stopPropagation()}
        style={{
          width: 560, maxWidth: '100%', maxHeight: '92dvh',
          background: 'var(--surface, #FFFFFF)', borderRadius: 18,
          border: '1px solid var(--border, #D7E3DC)', boxShadow: '0 24px 60px rgba(15,23,42,0.28)',
          display: 'flex', flexDirection: 'column', overflow: 'hidden',
        }}
      >
        <div style={{
          padding: '20px 24px 16px',
          background: 'linear-gradient(135deg, var(--meadow-mid, #166534) 0%, var(--meadow-deep, #0F5C2C) 100%)',
          color: '#fff', display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12,
        }}>
          <div>
            <span style={{
              fontSize: 10, fontWeight: 700, textTransform: 'uppercase', letterSpacing: 0.8,
              padding: '2px 9px', borderRadius: 99, background: 'rgba(255,255,255,0.18)', color: '#fff',
            }}>
              {doc.badge}
            </span>
            <h2 style={{ margin: '8px 0 2px', fontSize: 19, fontWeight: 800, fontFamily: "'Sora', sans-serif" }}>
              {doc.title}
            </h2>
            <p style={{ margin: 0, fontSize: 11.5, color: 'rgba(255,255,255,0.84)' }}>{doc.updated}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            style={{
              width: 30, height: 30, padding: 0, borderRadius: 8,
              border: '1px solid rgba(255,255,255,0.3)', background: 'rgba(255,255,255,0.15)',
              color: '#fff', cursor: 'pointer', fontSize: 16, fontWeight: 700,
              display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0,
            }}
          >
            ×
          </button>
        </div>

        <div style={{ padding: '18px 24px', overflowY: 'auto', flex: 1, display: 'flex', flexDirection: 'column', gap: 14 }}>
          {doc.sections.map(sec => (
            <div key={sec.heading} style={{ padding: '12px 14px', borderRadius: 12, background: 'var(--bg, #F4F7F5)', border: '1px solid var(--border, #D7E3DC)' }}>
              <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--ink, #0F241B)', marginBottom: 4 }}>{sec.heading}</div>
              <div style={{ fontSize: 12.5, color: 'var(--ink2, #213A2F)', lineHeight: 1.55 }}>{sec.body}</div>
            </div>
          ))}
        </div>

        <div style={{
          padding: '12px 24px', borderTop: '1px solid var(--border, #D7E3DC)',
          background: 'var(--bg, #F4F7F5)', display: 'flex', justifyContent: 'flex-end',
        }}>
          <button
            type="button"
            onClick={onClose}
            style={{
              padding: '8px 18px', borderRadius: 9, border: 'none',
              background: 'var(--meadow, #15803D)', color: '#fff',
              fontSize: 12.5, fontWeight: 700, cursor: 'pointer',
            }}
          >
            I Understand
          </button>
        </div>
      </div>
    </div>
  )
}

import { useState } from 'react'

// ─── Proficiency levels ───────────────────────────────────────────────────────
export const LEVELS = [
  { rating: 1, label: 'Beginner',   short: 'BEG',  color: '#EF4444', bg: 'rgba(239, 68, 68, 0.05)', border: 'rgba(220, 38, 38, 0.25)', dot: '#EF4444', hoverBg: 'rgba(239, 68, 68, 0.1)' },
  { rating: 2, label: 'Developing', short: 'DEV',  color: '#F59E0B', bg: 'rgba(245, 158, 11, 0.05)', border: 'rgba(245, 158, 11, 0.25)', dot: '#F59E0B', hoverBg: 'rgba(245, 158, 11, 0.1)' },
  { rating: 3, label: 'Competent',  short: 'COMP', color: '#A78BFA', bg: 'rgba(124, 58, 237, 0.1)', border: 'color-mix(in srgb, #6D28D9 30%, transparent)', dot: '#7C3AED', hoverBg: 'color-mix(in srgb, #6D28D9 15%, transparent)' },
  { rating: 4, label: 'Proficient', short: 'PROF', color: '#60A5FA', bg: 'rgba(37, 99, 235, 0.1)', border: '#BFDBFE', dot: '#3B82F6', hoverBg: 'rgba(59, 130, 246, 0.1)' },
  { rating: 5, label: 'Expert',     short: 'EXP',  color: 'var(--meadow-text-hover)', bg: 'var(--meadow-soft)', border: 'var(--meadow-border)', dot: '#10B981', hoverBg: 'var(--meadow-soft)' },
]
export const getLvl = r => LEVELS.find(l => l.rating === (r || 3)) || LEVELS[2]

export const SEMESTERS = ['All', '1st Semester', '2nd Semester', 'Midyear']

// ─── General-ed / non-specialization course codes ─────────────────────────────
// These are excluded from the Browse Catalog (and the blank import template)
// since faculty aren't rated on them as a "specialization". Matched as a
// prefix immediately followed by a digit, so e.g. "GEC101", "NSTP2", "PE1",
// and "MAT101" all match, but a code that merely contains one of these
// letters somewhere else (e.g. "COMPE101") does not.
// Adjust this list to match your school's actual course-code scheme.
export const EXCLUDED_COURSE_PREFIXES = ['GEC', 'NSTP', 'PE', 'MAT']
export function isExcludedCourse(code) {
  const c = (code || '').toUpperCase().replace(/\s+/g, '')
  return EXCLUDED_COURSE_PREFIXES.some(p => new RegExp(`^${p}\\d`).test(c))
}

// ─── Tour steps & Modal CSS ───────────────────────────────────────────────────
export const SPEC_TOUR_STEPS = [
  {
    target: '#tour-spec-nav',
    title: 'Assigned vs. Browse',
    content: 'Assigned lists what this faculty member is already qualified to teach. Browse Catalog is where you search all courses and stage new ones to add.',
    disableBeacon: true,
    disableScrolling: true,
  },
  {
    target: '#tour-spec-current-toolbar',
    title: 'Filter & Sort',
    content: 'Filter the assigned list by code or title, or sort by proficiency to see their strongest (or weakest) areas first.',
    disableScrolling: true,
  },
  {
    target: '#tour-spec-breakdown',
    title: 'Proficiency Breakdown',
    content: 'A quick count of how their assigned courses split across proficiency levels — useful for spotting whether they\'re mostly rated as experts or still developing.',
    disableScrolling: true,
  },
  {
    target: '#tour-spec-footer',
    title: 'Save Your Changes',
    content: 'Nothing is applied to the faculty member\'s record until you save here — staged courses from Browse Catalog are only committed at this point too.',
    disableScrolling: true,
  },
]

export const SPEC_MODAL_STYLES = `
  @import url('https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&display=swap');
  .spec-scroll::-webkit-scrollbar { width: 5px }
  .spec-scroll::-webkit-scrollbar-track { background: transparent }
  .spec-scroll::-webkit-scrollbar-thumb { background: var(--border); border-radius: 99px }
  @keyframes spin { to { transform: rotate(360deg) } }
  @keyframes fadeUp { from { opacity:0; transform:translateY(6px) } to { opacity:1; transform:translateY(0) } }
  @keyframes pulseGlow {
    0%, 100% { box-shadow: 0 4px 14px rgba(0,0,0,0.28), 0 0 0 0 rgba(245,158,11,0.55); }
    50%      { box-shadow: 0 4px 14px rgba(0,0,0,0.28), 0 0 0 6px rgba(245,158,11,0); }
  }
  .spec-save-glow { animation: pulseGlow 1.6s ease-in-out infinite; }
  @keyframes dotPulse { 0%, 100% { opacity: 1; } 50% { opacity: 0.35; } }

  /* ── Responsive: tablet ─────────────────────────────────────────── */
  @media (max-width: 860px) {
    .spec-sidebar { width: 168px !important; }
  }

  /* ── Responsive: mobile ─────────────────────────────────────────── */
  @media (max-width: 680px) {
    .spec-overlay { padding: 0 !important; }
    .spec-modal { width: 100% !important; height: 100% !important; max-height: 100dvh !important; border-radius: 0 !important; }

    .spec-header { padding: 12px 14px !important; flex-wrap: wrap !important; row-gap: 10px !important; }
    .spec-header-actions { order: 2 !important; }
    .spec-header-badges { order: 3 !important; flex: 1 1 100% !important; }
    .spec-header-subtitle { display: none !important; }

    .spec-body { flex-direction: column !important; }
    .spec-sidebar { width: 100% !important; flex-direction: row !important; align-items: stretch !important;
      overflow-x: visible !important; border-right: none !important; border-bottom: 1px solid var(--border) !important;
      padding: 8px 10px !important; gap: 6px !important; }
    .spec-sidebar-label, .spec-sidebar-breakdown { display: none !important; }
    .spec-sidebar-nav { display: flex !important; gap: 6px !important; flex: 1 !important; }
    .spec-navbtn { flex: 1 1 0 !important; width: auto !important; justify-content: center !important;
      text-align: center !important; white-space: normal !important; line-height: 1.15 !important;
      padding: 9px 4px !important; min-height: 40px !important; }
    .spec-navbtn > span:nth-child(2) { flex: 0 1 auto !important; }

    .spec-search-wrap { width: 100% !important; flex: 1 1 100% !important; }
    .spec-toolbar-row select { flex: 1 1 auto !important; min-width: 0 !important; padding: 9px 8px !important; font-size: 13px !important; }
    .spec-toolbar-row { width: 100% !important; }
    .spec-toolbar-divider { display: none !important; }
    .spec-toolbar-sort { width: 100% !important; justify-content: space-between !important; }

    .spec-assigned-row { flex-wrap: wrap !important; }
    .spec-row-main { flex: 1 1 100% !important; }
    .spec-row-actions { flex: 1 1 100% !important; justify-content: space-between !important; margin-top: 10px !important; padding-left: 15px !important; flex-wrap: wrap !important; row-gap: 10px !important; }
    .spec-remove-btn { width: auto !important; padding: 0 14px !important; gap: 6px !important; }
    .spec-remove-label { display: inline !important; font-size: 11.5px !important; font-weight: 700 !important; }
    .spec-row-actions-label { display: inline !important; }

    /* Let the course title take its own full line and wrap normally
       instead of being squeezed by the level/edited badges and cut
       off with an ellipsis — badges flow to the line below it. */
    .spec-info-header { flex-wrap: wrap !important; row-gap: 4px !important; }
    .spec-info-title { flex: 1 1 100% !important; white-space: normal !important; overflow: visible !important; text-overflow: clip !important; line-height: 1.3 !important; }

    .spec-browse-row { flex-wrap: wrap !important; }
    .spec-browse-info { flex: 1 1 100% !important; }
    .spec-browse-actions { flex: 1 1 100% !important; justify-content: flex-start !important; margin-top: 10px !important; }

    .spec-pip { width: 34px !important; height: 34px !important; font-size: 12px !important; }

    .spec-footer { flex-direction: column !important; align-items: stretch !important; gap: 10px !important; padding: 12px 16px !important; }
    .spec-footer-info { text-align: left !important; }
    .spec-footer-actions { width: 100% !important; }
    .spec-footer-actions button { flex: 1 1 0 !important; padding: 12px 14px !important; }
  }
`

// ─── Tiny building blocks ─────────────────────────────────────────────────────

export function LevelBadge({ rating }) {
  const l = getLvl(rating)
  return (
    <span style={{
      display: 'inline-flex', alignItems: 'center', gap: 5,
      padding: '2px 9px', borderRadius: 99,
      background: l.bg, border: `1px solid ${l.border}`,
      fontSize: 10.5, fontWeight: 700, color: l.color, whiteSpace: 'nowrap',
    }}>
      <span style={{ width: 5, height: 5, borderRadius: '50%', background: l.dot, flexShrink: 0 }} />
      {l.label}
    </span>
  )
}

/** Five compact numbered rating pips. Used in both browse cards and assigned cards. */
export function RatingPips({ value, onChange, size = 'md' }) {
  const [hovered, setHovered] = useState(null)
  const isSmall = size === 'sm'
  return (
    <div style={{ display: 'flex', gap: isSmall ? 3 : 4, alignItems: 'center' }}>
      {LEVELS.map(l => {
        const active  = value === l.rating
        const preview = hovered === l.rating
        const show    = active || preview
        return (
          <button
            key={l.rating}
            type="button"
            title={l.label}
            className="spec-pip"
            onClick={() => onChange(l.rating)}
            onMouseEnter={() => setHovered(l.rating)}
            onMouseLeave={() => setHovered(null)}
            style={{
              width: isSmall ? 24 : 28, height: isSmall ? 24 : 28,
              borderRadius: 7, border: `1.5px solid ${show ? l.border : '#E9E6F5'}`,
              background: show ? l.bg : 'var(--surface)',
              color: show ? l.color : 'var(--muted)',
              fontSize: isSmall ? 10 : 11, fontWeight: 700,
              cursor: 'pointer', fontFamily: "'DM Sans', sans-serif",
              display: 'flex', alignItems: 'center', justifyContent: 'center',
              transition: 'all 0.1s', flexShrink: 0,
              boxShadow: active ? `0 0 0 2px ${l.border}` : 'none',
            }}>
            {l.rating}
          </button>
        )
      })}
    </div>
  )
}

export function SearchBox({ value, onChange, placeholder }) {
  return (
    <div style={{ position: 'relative' }}>
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#B0ABCC" strokeWidth="2"
        style={{ position: 'absolute', left: 11, top: '50%', transform: 'translateY(-50%)', pointerEvents: 'none' }}>
        <circle cx="11" cy="11" r="8" /><line x1="21" y1="21" x2="16.65" y2="16.65" />
      </svg>
      <input
        type="text" value={value} onChange={e => onChange(e.target.value)}
        placeholder={placeholder}
        style={{
          width: '100%', padding: '8px 34px 8px 32px',
          borderRadius: 9, border: '1.5px solid var(--border)',
          fontSize: 12.5, fontFamily: "'Inter', sans-serif",
          boxSizing: 'border-box', outline: 'none',
          background: 'var(--bg)', color: 'var(--ink)',
        }}
      />
      {value && (
        <button type="button" onClick={() => onChange('')}
          style={{ position: 'absolute', right: 9, top: '50%', transform: 'translateY(-50%)', background: 'none', border: 'none', cursor: 'pointer', padding: 2, display: 'flex', color: 'var(--muted2)' }}>
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" /></svg>
        </button>
      )}
    </div>
  )
}

export function NavBtn({ active, onClick, icon, label, badge }) {
  return (
    <button type="button" onClick={onClick} className="spec-navbtn"
      style={{
        width: '100%', display: 'flex', alignItems: 'center', gap: 9,
        padding: '8px 11px', borderRadius: 8, border: 'none',
        background: active ? 'var(--meadow-soft)' : 'transparent',
        color: active ? ('var(--meadow-text-hover)') : 'var(--muted)',
        cursor: 'pointer', fontFamily: "'Inter', sans-serif",
        fontSize: 13, fontWeight: active ? 600 : 400,
        textAlign: 'left', transition: 'all 0.12s',
      }}>
      <span style={{ width: 17, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={active ? 2.2 : 1.8}>{icon}</svg>
      </span>
      <span style={{ flex: 1 }}>{label}</span>
      {badge != null && badge > 0 && (
        <span style={{
          minWidth: 19, height: 19, borderRadius: 99,
          background: active ? 'var(--meadow)' : 'var(--hover)',
          color: active ? '#fff' : 'var(--muted)',
          fontSize: 10, fontWeight: 700,
          display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '0 5px',
        }}>{badge}</span>
      )}
    </button>
  )
}

export function SemesterTab({ label, active, count, onClick }) {
  return (
    <button type="button" onClick={onClick}
      style={{
        padding: '5px 10px', borderRadius: 7,
        border: active ? '1.5px solid var(--meadow-border)' : '1.5px solid transparent',
        background: active ? 'var(--meadow-soft)' : 'transparent',
        color: active ? ('var(--meadow-text-hover)') : 'var(--muted2)',
        fontSize: 11.5, fontWeight: active ? 700 : 500,
        cursor: 'pointer', fontFamily: "'Inter', sans-serif",
        display: 'flex', alignItems: 'center', gap: 5,
        transition: 'all 0.12s', whiteSpace: 'nowrap',
      }}>
      {label}
      {count != null && (
        <span style={{
          fontSize: 10, fontWeight: 700, minWidth: 17, height: 17,
          borderRadius: 99, display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
          background: active ? 'var(--meadow-border)' : 'var(--hover)',
          color: active ? ('var(--meadow-text-hover)') : 'var(--muted)', padding: '0 4px',
        }}>{count}</span>
      )}
    </button>
  )
}

// ─── Browse row (split out for clarity) ──────────────────────────────────────
export function BrowseCourseRow({ course, already, staged, onRate }) {
  const [hovered, setHovered] = useState(false)
  const code  = course.courseCode || course.title
  const lvl   = staged ? getLvl(staged.rating) : null

  return (
    <div
      className="spec-browse-row"
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      style={{
        display: 'flex', alignItems: 'center', gap: 12,
        padding: '10px 14px', borderRadius: 10,
        border: `1.5px solid ${staged ? lvl.border : already ? 'color-mix(in srgb, #6D28D9 15%, transparent)' : hovered ? 'var(--meadow-border)' : 'var(--border)'}`,
        background: staged ? lvl.bg : already ? 'color-mix(in srgb, #6D28D9 10%, var(--surface))' : hovered ? 'var(--hover)' : 'var(--surface)',
        transition: 'all 0.12s',
        animation: 'fadeUp 0.12s ease',
        opacity: already ? 0.7 : 1,
      }}>
      {/* Course info */}
      <div className="spec-browse-info" style={{ flex: 1, minWidth: 0 }}>
        <div className="spec-info-header" style={{ display: 'flex', alignItems: 'center', gap: 7, marginBottom: course.title ? 3 : 0 }}>
          {course.title ? (
            <span className="spec-info-title" style={{ fontSize: 12.5, fontWeight: 700, color: 'var(--ink)', letterSpacing: '0.2px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', flex: 1 }}>{course.title}</span>
          ) : (
            <span style={{ fontSize: 12.5, fontWeight: 700, color: 'var(--ink)', letterSpacing: '0.2px' }}>{code}</span>
          )}
          {already && (
            <span style={{ fontSize: 9.5, fontWeight: 700, color: 'var(--meadow-text-hover)', background: 'var(--meadow-soft)', padding: '1px 7px', borderRadius: 99, border: '1px solid var(--meadow-border)', flexShrink: 0 }}>Assigned</span>
          )}
          {staged && !already && (
            <span style={{ fontSize: 9.5, fontWeight: 700, color: lvl.color, background: lvl.bg, padding: '1px 7px', borderRadius: 99, border: `1px solid ${lvl.border}`, flexShrink: 0 }}>Staged · {lvl.label}</span>
          )}
        </div>
        {course.title && (
          <span style={{ fontFamily: 'monospace', fontSize: 10.5, fontWeight: 600, color: '#A78BFA', background: 'rgba(124, 58, 237, 0.1)', padding: '1px 7px', borderRadius: 5, border: '1px solid color-mix(in srgb, #6D28D9 30%, transparent)' }}>{code}</span>
        )}
      </div>

      {/* Rating pips — disabled if already assigned */}
      {already ? (
        <span className="spec-browse-actions" style={{ fontSize: 11.5, color: 'var(--muted)', fontStyle: 'italic' }}>already assigned</span>
      ) : (
        <div className="spec-browse-actions" style={{ display: 'flex', gap: 3, alignItems: 'center', flexShrink: 0 }}>
          <span style={{ fontSize: 10.5, color: 'var(--muted2)', marginRight: 4, fontWeight: 600 }}>Rate:</span>
          {LEVELS.map(l => {
            const active = staged?.rating === l.rating
            return (
              <button key={l.rating} type="button" title={l.label} className="spec-pip" onClick={() => onRate(l.rating)}
                style={{
                  width: 26, height: 26, borderRadius: 7,
                  border: `1.5px solid ${active ? l.border : '#E9E6F5'}`,
                  background: active ? l.bg : 'var(--surface)',
                  color: active ? l.color : '#BDB8D4',
                  fontSize: 11, fontWeight: 700, cursor: 'pointer',
                  fontFamily: "'DM Sans', sans-serif",
                  display: 'flex', alignItems: 'center', justifyContent: 'center',
                  transition: 'all 0.1s',
                  boxShadow: active ? `0 0 0 2px ${l.border}` : 'none',
                }}>
                {l.rating}
              </button>
            )
          })}
        </div>
      )}
    </div>
  )
}

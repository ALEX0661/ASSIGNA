import { useState, useEffect } from 'react'
import { ACADEMIC_RANKS, DEPARTMENTS, FormField, SectionSaveBtn } from './fdShared'
import { isOtherDept, HOME_DEPT } from '../../utils/departments'
import { getFacultyRole, setFacultyRole } from '../../services/api'
import { useDepartment } from '../../hooks/useDepartment'
import PhotoLightbox from '../common/PhotoLightbox'
import ReadinessInfoBadge from '../common/ReadinessInfoBadge'

// Add spin animation
if (!document.getElementById('role-spin-animation')) {
  const style = document.createElement('style')
  style.id = 'role-spin-animation'
  style.textContent = '@keyframes spin { 0%{transform:rotate(0deg)} 100%{transform:rotate(360deg)} }'
  document.head.appendChild(style)
}

// ─── Theme Tokens (Green — matches admin theme) ───────────────────────────────
export const T = {
  green: 'var(--meadow, var(--meadow))',
  greenDeep:    'var(--meadow-deep)',
  greenMid:     'var(--meadow-mid)',
  greenSoft:    'var(--meadow-soft)',
  greenBorder:  'var(--meadow-border)',
  textMain:     'var(--ink)',
  textMid:      'var(--ink2, #1C3D2A)',
  textMuted: 'var(--muted, #4B7060)',
  textLight: 'var(--muted2, #6B8C7A)',
  border:       'var(--border)',
  borderLight:  'var(--hover)',
  bg: 'var(--surface, #FFFFFF)',
  bgAlt: 'var(--bg, #F2F7F4)',
  danger:       '#EF4444',
  dangerSoft:   'rgba(239, 68, 68, 0.05)',
  // card header — soft green tint, not dark
  headerBg:     'var(--meadow-soft)',
  headerBorder: 'var(--meadow-border)',
  headerText:   'var(--ink)',
  headerMuted: 'var(--muted, #4B7060)',
  headerIcon: 'var(--meadow, var(--meadow))',
}

// Reusable card header — soft green tint, no icon
export function CardHeader({ title, right, sub, info }) {
  return (
    <div style={{
      padding:'14px 20px',
      background: T.headerBg,
      borderBottom:`1.5px solid ${T.headerBorder}`,
      display:'flex', alignItems:'center', gap:12,
    }}>
      <div style={{ flex:1, minWidth:0 }}>
        <div style={{ display:'flex', alignItems:'center', gap:6, flexWrap:'wrap' }}>
          <span style={{ fontSize:13.5, fontWeight:700, color:T.headerText, fontFamily:"'Sora',sans-serif" }}>{title}</span>
          {info}
        </div>
        {sub && <span style={{ fontSize:11, color:T.headerMuted, marginTop:1, display:'block' }}>{sub}</span>}
      </div>
      {right && <div style={{ flexShrink:0 }}>{right}</div>}
    </div>
  )
}

// ─── ProfileCard ──────────────────────────────────────────────────────────────
export function ProfileCard({ form, isNew, isOverloaded, avInitials, avFg, avBg, statusBg, statusCl, specCount, onOpenSpecModal, onUploadPhoto, onRemovePhoto, photoSaving }) {
  const [previewOpen, setPreviewOpen] = useState(false)
  const { department } = useDepartment()
  const homeDept = department?.code || HOME_DEPT
  return (
    <>
    <div style={{ background:T.bg, borderRadius:'16px', border:`1px solid ${T.border}`, overflow:'hidden', boxShadow:'0 4px 20px rgba(0,0,0,0.08)', fontFamily:"'Inter',sans-serif" }}>

      {/* Avatar header — gradient green, not full dark */}
      <div style={{ background:`linear-gradient(160deg,var(--meadow-mid) 0%,var(--meadow-deep) 100%)`, padding:'28px 24px 20px', display:'flex', flexDirection:'column', alignItems:'center', gap:12, position:'relative', overflow:'hidden' }}>
        <div style={{ position:'absolute', top:-30, right:-30, width:100, height:100, borderRadius:'50%', background:'rgba(255,255,255,0.05)', pointerEvents:'none' }}/>
        <div style={{ position:'absolute', bottom:-20, left:-14, width:72, height:72, borderRadius:'50%', background:'rgba(255,255,255,0.04)', pointerEvents:'none' }}/>

        {/* Avatar */}
        <div style={{ position: 'relative', zIndex: 1 }}>
          <div
            onClick={() => { if (form.photoDataUrl) setPreviewOpen(true) }}
            title={form.photoDataUrl ? 'Click to view full photo' : undefined}
            style={{ width:76, height:76, borderRadius:'50%', background:`linear-gradient(135deg,${avBg},${avBg}bb)`, color:avFg, display:'flex', alignItems:'center', justifyContent:'center', fontSize:24, fontWeight:700, border:`3px solid rgba(255,255,255,0.35)`, fontFamily:"'Sora',sans-serif", boxShadow:'0 4px 16px rgba(0,0,0,0.2)', overflow: 'hidden', cursor: form.photoDataUrl ? 'zoom-in' : 'default' }}
          >
            {form.photoDataUrl ? (
              <img src={form.photoDataUrl} alt={form.name || 'Faculty'} className="no-theme-filter" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
            ) : avInitials}
          </div>
          {!isNew && onUploadPhoto && (
            <label
              title="Upload profile photo"
              style={{
                position: 'absolute', right: -2, bottom: -2,
                width: 26, height: 26, borderRadius: '50%',
                background: '#fff', color: 'var(--meadow-deep)',
                border: '2px solid var(--meadow-deep)',
                display: 'flex', alignItems: 'center', justifyContent: 'center',
                cursor: photoSaving ? 'default' : 'pointer',
                boxShadow: '0 2px 8px rgba(0,0,0,0.22)', opacity: photoSaving ? 0.6 : 1,
              }}
            >
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.3">
                <path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"/>
                <circle cx="12" cy="13" r="4"/>
              </svg>
              <input
                type="file"
                accept="image/png,image/jpeg,image/webp"
                disabled={photoSaving}
                onChange={e => { const f = e.target.files?.[0]; e.target.value = ''; if (f) onUploadPhoto(f) }}
                style={{ display: 'none' }}
              />
            </label>
          )}
        </div>
        {!isNew && form.photoDataUrl && onRemovePhoto && (
          <button
            type="button"
            disabled={photoSaving}
            onClick={onRemovePhoto}
            style={{
              background: 'none', border: 'none', padding: 0, marginTop: -6,
              color: 'rgba(255,255,255,0.75)', fontSize: 10.5, fontWeight: 600,
              cursor: 'pointer', textDecoration: 'underline', position: 'relative', zIndex: 1,
            }}
          >
            Remove photo
          </button>
        )}

        {/* Name */}
        <div style={{ textAlign:'center', position:'relative', zIndex:1, maxWidth:'100%' }}>
          <div style={{ fontSize:15, fontWeight:700, color: '#fff', lineHeight:1.25, marginBottom:3, textTransform:'uppercase', fontFamily:"'Sora',sans-serif", letterSpacing:'0.5px', overflow:'hidden', textOverflow:'ellipsis', whiteSpace:'nowrap', maxWidth:220 }}>
            {form.name||(isNew?'New Faculty':'—')}
          </div>
          {form.AcademicRank && <div style={{ fontSize:12, color:'rgba(255,255,255,0.78)', fontWeight:500 }}>{form.AcademicRank}</div>}
          {form.Department   && <div style={{ fontSize:11, color:'rgba(255,255,255,0.55)', fontWeight:400, marginTop:2 }}>{form.Department}</div>}
          {isOtherDept(form, homeDept) && <div title="Never auto-assigned. Assign manually from the session modal." style={{ display:'inline-block', marginTop:6, padding:'2px 9px', borderRadius:99, fontSize:9.5, fontWeight:700, letterSpacing:'.4px', textTransform:'uppercase', background:'rgba(255,255,255,0.2)', color:'#fff' }}>Manual assign only</div>}
        </div>

        {/* Status badges */}
        <div style={{ display:'flex', gap:6, flexWrap:'wrap', justifyContent:'center', position:'relative', zIndex:1 }}>
          <span style={{ padding:'3px 10px', borderRadius:'99px', fontSize:10.5, fontWeight:600, background:'rgba(255,255,255,0.16)', color: '#fff', textTransform:'capitalize', border:'1px solid rgba(255,255,255,0.22)' }}>{form.status}</span>
          {!isNew && form.archived  && <span style={{ padding:'3px 10px', borderRadius:'99px', fontSize:10.5, fontWeight:600, background:'rgba(217, 119, 6, 0.1)', color:'var(--ink)' }}>Archived</span>}
          {!isNew && isOverloaded   && <span style={{ padding:'3px 10px', borderRadius:'99px', fontSize:10.5, fontWeight:600, background:'rgba(220, 38, 38, 0.1)', color:'#EF4444' }}>Overloaded</span>}
        </div>
      </div>

      {/* Manage Specializations button */}
      <div style={{ padding:'16px 20px' }}>
        <button type="button" onClick={onOpenSpecModal}
          style={{ display:'flex', alignItems:'center', justifyContent:'space-between', width:'100%', padding:'10px 14px', borderRadius:'10px', background:T.bgAlt, color:T.greenDeep, border:`1.5px solid ${T.border}`, fontSize:12.5, fontWeight:600, cursor:'pointer', fontFamily:"'Inter',sans-serif", transition:'all 0.2s' }}
          onMouseEnter={e => { e.currentTarget.style.background=T.greenSoft; e.currentTarget.style.borderColor=T.greenBorder }}
          onMouseLeave={e => { e.currentTarget.style.background=T.bgAlt; e.currentTarget.style.borderColor=T.border }}>
          <span style={{ display:'flex', alignItems:'center', gap:8 }}>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/></svg>
            Manage Specializations
          </span>
          <span style={{ display:'flex', alignItems:'center', gap:6 }}>
            {specCount > 0 && (
              <span style={{ padding:'2px 8px', borderRadius:'99px', background:T.greenSoft, color:T.greenDeep, fontSize:10.5, fontWeight:700, border:`1px solid ${T.greenBorder}` }}>{specCount}</span>
            )}
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><polyline points="9 18 15 12 9 6"/></svg>
          </span>
        </button>
      </div>
    </div>
    {previewOpen && (
      <PhotoLightbox
        src={form.photoDataUrl}
        name={form.name}
        onClose={() => setPreviewOpen(false)}
      />
    )}
    </>
  )
}

// ─── BasicInfoCard ────────────────────────────────────────────────────────────
export function BasicInfoCard({ form, setForm, isNew, infoChanged, infoSaving, infoSaved, infoError, onSaveInfo, password, setPassword, showPassword, setShowPassword, facultyId, onAccountStatusLoaded }) {
  // Role management state (only for existing faculty)
  // Roles are independent toggles now — a user can be Admin, Faculty, or both at once.
  // Valid combos: Admin, Faculty, Admin+Faculty, Faculty+Coordinator.
  // Invalid: Coordinator alone, Admin+Coordinator, Admin+Faculty+Coordinator.
  const [roleLoading, setRoleLoading] = useState(!isNew)
  const [roleSaving, setRoleSaving] = useState(false)
  const [accountActivated, setAccountActivated] = useState(null)
  const [currentIsAdmin, setCurrentIsAdmin] = useState(false)
  const [currentIsFaculty, setCurrentIsFaculty] = useState(true)
  const [isCoordinator, setIsCoordinator] = useState(false)
  const [coordinatorProgram, setCoordinatorProgram] = useState('')
  const [selectedIsAdmin, setSelectedIsAdmin] = useState(false)
  const [selectedIsFaculty, setSelectedIsFaculty] = useState(true)
  const [selectedCoordinator, setSelectedCoordinator] = useState(false)
  const [selectedProgram, setSelectedProgram] = useState('')
  const [roleError, setRoleError] = useState('')
  const [roleSuccess, setRoleSuccess] = useState('')

  const { department } = useDepartment()
  const homeDept = department?.code || HOME_DEPT
  const PROGRAMS = department?.programs?.length
    ? department.programs
    : (department?.code && department.code !== 'CCS' ? [] : ['BSCS', 'BSIT', 'BSEMC-GD', 'BSEMC-DAT'])
  // Deans/Assistant Deans usually also hold Admin access — surfaced as a one-click
  // suggestion in the Role & Permissions section, never applied automatically.
  const rankSuggestsAdmin = form.AcademicRank === 'Dean' || form.AcademicRank === 'Assistant Dean'

  // Derive isAdmin/isFaculty from whatever shape the API returns (explicit booleans,
  // an array of roles, or a legacy single 'admin'/'faculty' string).
  function parseRoleData(data) {
    if (typeof data.isAdmin === 'boolean' || typeof data.isFaculty === 'boolean') {
      return { isAdmin: !!data.isAdmin, isFaculty: !!data.isFaculty }
    }
    const roleVal = data.role
    if (Array.isArray(roleVal)) {
      return { isAdmin: roleVal.includes('admin'), isFaculty: roleVal.includes('faculty') }
    }
    if (typeof roleVal === 'string' && roleVal.includes(',')) {
      const parts = roleVal.split(',').map(s => s.trim())
      return { isAdmin: parts.includes('admin'), isFaculty: parts.includes('faculty') }
    }
    return { isAdmin: roleVal === 'admin', isFaculty: roleVal === 'faculty' || roleVal == null }
  }

  // Load role for existing faculty
  useEffect(() => {
    if (isNew || !facultyId) return
    setRoleLoading(true)
    setAccountActivated(null)
    setRoleError('')
    setRoleSuccess('')
    
    async function loadRole() {
      try {
        const data = await getFacultyRole(facultyId)
        const activated = data.accountActivated !== false
        setAccountActivated(activated)
        onAccountStatusLoaded?.(activated)
        const { isAdmin, isFaculty } = parseRoleData(data)
        setCurrentIsAdmin(isAdmin); setSelectedIsAdmin(isAdmin)
        setCurrentIsFaculty(isFaculty); setSelectedIsFaculty(isFaculty)
        setIsCoordinator(data.isCoordinator || false); setSelectedCoordinator(data.isCoordinator || false)
        setCoordinatorProgram(data.coordinatorProgram || ''); setSelectedProgram(data.coordinatorProgram || '')
      } catch (err) {
        const notActivated = err?.response?.status === 404 || err?.response?.status === 409
        const activated = notActivated ? false : null
        setAccountActivated(activated)
        onAccountStatusLoaded?.(activated)
        setCurrentIsAdmin(false); setSelectedIsAdmin(false)
        setCurrentIsFaculty(true); setSelectedIsFaculty(true)
        setIsCoordinator(false); setSelectedCoordinator(false)
        setCoordinatorProgram(''); setSelectedProgram('')
      } finally {
        setRoleLoading(false)
      }
    }
    loadRole()
  }, [facultyId, isNew])

  function toggleAdmin() {
    const next = !selectedIsAdmin
    setSelectedIsAdmin(next)
    // Dean cannot be combined with Program Chair, but CAN be combined with Faculty.
    if (next) {
      setSelectedCoordinator(false)
      setSelectedProgram('')
    }
  }

  function toggleFaculty() {
    const next = !selectedIsFaculty
    setSelectedIsFaculty(next)
    // Coordinator requires Faculty — turning Faculty off clears Coordinator.
    if (!next) { setSelectedCoordinator(false); setSelectedProgram('') }
  }

  const roleHasChanges = !isNew && (selectedIsAdmin !== currentIsAdmin ||
                                     selectedIsFaculty !== currentIsFaculty ||
                                     selectedCoordinator !== isCoordinator ||
                                     selectedProgram !== coordinatorProgram)

  async function handleSaveRole() {
    setRoleError('')
    setRoleSuccess('')

    if (!selectedIsAdmin && !selectedIsFaculty) {
      setRoleError('Select at least one role (Dean or Faculty).')
      return
    }
    if (selectedCoordinator && selectedIsAdmin) {
      setRoleError('Program Chair access cannot be combined with Dean.')
      return
    }
    if (selectedCoordinator && !selectedIsFaculty) {
      setRoleError('Program Chair access requires the Faculty role.')
      return
    }
    if (selectedCoordinator && !selectedProgram) {
      setRoleError('Please select a program for the Program Chair.')
      return
    }
    
    setRoleSaving(true)
    try {
      await setFacultyRole(facultyId, { isAdmin: selectedIsAdmin, isFaculty: selectedIsFaculty, isCoordinator: selectedCoordinator, coordinatorProgram: selectedProgram || null })
      setCurrentIsAdmin(selectedIsAdmin)
      setCurrentIsFaculty(selectedIsFaculty)
      setIsCoordinator(selectedCoordinator)
      setCoordinatorProgram(selectedProgram)
      setRoleSuccess(`Role updated${selectedCoordinator ? ` as ${selectedProgram} Program Chair` : ''}. User must log out and back in.`)
      setTimeout(() => setRoleSuccess(''), 4000)
    } catch (err) {
      setRoleError(err.response?.data?.detail || 'Failed to update role.')
    } finally {
      setRoleSaving(false)
    }
  }

  function formatRoleBadge() {
    const parts = []
    if (currentIsAdmin) parts.push('Dean')
    if (currentIsFaculty) parts.push('Faculty')
    let label = parts.join(' + ') || 'No Role'
    if (isCoordinator && coordinatorProgram) label += ` · ${coordinatorProgram} Program Chair`
    return label
  }

  return (
    <>
      <div style={{ flex:1, background:T.bg, borderRadius:'16px', border:`1px solid ${T.border}`, overflow:'hidden', boxShadow:'0 4px 20px rgba(0,0,0,0.08)', fontFamily: "'Inter', sans-serif" }}>
        <CardHeader
          title="Basic Information"
          right={!isNew && (infoChanged||infoSaving||infoSaved) ? <SectionSaveBtn saving={infoSaving} saved={infoSaved} onClick={onSaveInfo}/> : undefined}
        />
        <div style={{ padding:'20px 18px', display:'grid', gridTemplateColumns:'repeat(auto-fit, minmax(min(100%, 220px), 1fr))', gap:'18px 20px' }}>
          <FormField label="Last Name" required>
            <input value={form.lastName||''} onChange={e => { const v = e.target.value.toUpperCase(); setForm(f => { const ln = v, fn = f.firstName||''; return {...f, lastName:ln, name: ln && fn ? `${ln}, ${fn}` : ln || fn }})}} required style={{ padding:'10px 14px', borderRadius:'8px', border:`1px solid ${T.border}`, fontSize:13, fontFamily:"'Inter',sans-serif", width:'100%', boxSizing:'border-box', textTransform:'uppercase', outline:'none', background:T.bg, color:T.textMain }}/>
          </FormField>
          <FormField label="First Name" required>
            <input value={form.firstName||''} onChange={e => { const v = e.target.value.toUpperCase(); setForm(f => { const fn = v, ln = f.lastName||''; return {...f, firstName:fn, name: ln && fn ? `${ln}, ${fn}` : ln || fn }})}} required style={{ padding:'10px 14px', borderRadius:'8px', border:`1px solid ${T.border}`, fontSize:13, fontFamily:"'Inter',sans-serif", width:'100%', boxSizing:'border-box', textTransform:'uppercase', outline:'none', background:T.bg, color:T.textMain }}/>
          </FormField>
          <FormField label="Academic Rank">
            <select value={form.AcademicRank||''} onChange={e => setForm(f => ({...f, AcademicRank:e.target.value}))} style={{ padding:'10px 14px', borderRadius:'8px', border:`1px solid ${T.border}`, fontSize:13, fontFamily:"'Inter',sans-serif", background:T.bg, width:'100%', boxSizing:'border-box', outline:'none', color: T.textMain }}>
              <option value="">Select rank...</option>
              {ACADEMIC_RANKS.map(r => <option key={r} value={r}>{r}</option>)}
            </select>
          </FormField>
          <FormField label="Employment Status">
            <select value={form.status} onChange={e => setForm(f => ({...f, status:e.target.value}))} style={{ padding:'10px 14px', borderRadius:'8px', border:`1px solid ${T.border}`, fontSize:13, fontFamily:"'Inter',sans-serif", background:T.bg, width:'100%', boxSizing:'border-box', outline:'none', color: T.textMain }}>
              <option value="full-time">Full-time</option>
              <option value="part-time">Part-time</option>
            </select>
          </FormField>
          <FormField label="Department" hint={isOtherDept(form, homeDept)
            ? `Outside ${homeDept}: never auto-assigned. Assign manually from a session (minor subjects).`
            : `${homeDept} faculty are included in auto-assign. Other departments are manual-assign only. Blank counts as ${homeDept}.`}>
            <select value={form.Department||''} onChange={e => setForm(f => ({...f, Department:e.target.value}))} style={{ padding:'10px 14px', borderRadius:'8px', border:`1px solid ${T.border}`, fontSize:13, fontFamily:"'Inter',sans-serif", background:T.bg, width:'100%', boxSizing:'border-box', outline:'none', color: T.textMain }}>
              <option value="">Select department...</option>
              {DEPARTMENTS.map(d => <option key={d} value={d}>{d}</option>)}
            </select>
          </FormField>
          <FormField label="Educational Attainment" hint="e.g. Master's Degree, PhD">
            <input type="text" value={form.Educational_attainment||''} onChange={e => setForm(f => ({...f, Educational_attainment:e.target.value}))} placeholder="Enter degree..." style={{ padding:'10px 14px', borderRadius:'8px', border:`1px solid ${T.border}`, fontSize:13, fontFamily:"'Inter',sans-serif", width:'100%', boxSizing:'border-box', outline:'none', background:T.bg, color:T.textMain }}/>
          </FormField>
          <FormField label="Sex at Birth">
            <select value={form.SexAtBirth||''} onChange={e => setForm(f => ({...f, SexAtBirth:e.target.value}))} style={{ padding:'10px 14px', borderRadius:'8px', border:`1px solid ${T.border}`, fontSize:13, fontFamily:"'Inter',sans-serif", background:T.bg, width:'100%', boxSizing:'border-box', outline:'none', color: T.textMain }}>
              <option value="">Select...</option>
              <option value="Male">Male</option>
              <option value="Female">Female</option>
              <option value="Other">Other / Prefer not to say</option>
            </select>
          </FormField>
        </div>

        {/* ── Role & Permissions — edit mode only ── */}
        {!isNew && (
          <div style={{ margin:'0 20px', paddingTop:20, borderTop:`1px solid ${T.borderLight}`, marginBottom:20 }}>
            {/* Sub-header */}
            <div style={{ display:'flex', alignItems:'center', gap:8, marginBottom:14 }}>
              <div style={{ width:28, height:28, borderRadius:'7px', background:`linear-gradient(135deg,${T.green},${T.greenDeep})`, display:'flex', alignItems:'center', justifyContent:'center', flexShrink:0 }}>
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2.2"><path d="M12 2L2 7l10 5 10-5-10-5z"/><path d="M2 17l10 5 10-5"/><path d="M2 12l10 5 10-5"/></svg>
              </div>
              <span style={{ fontSize:13, fontWeight:700, color:T.textMain, flex:1 }}>Role & Permissions</span>
              {!roleLoading && accountActivated === false && (
                <span style={{ fontSize:10, fontWeight:700, padding:'3px 10px', borderRadius:'99px', background:'rgba(217, 119, 6, 0.12)', color:'#D97706', border:'1px solid rgba(245, 158, 11, 0.3)' }}>
                  Account Not Activated
                </span>
              )}
              {!roleLoading && accountActivated !== false && (currentIsAdmin || currentIsFaculty) && (
                <span style={{ fontSize:10, fontWeight:700, padding:'3px 10px', borderRadius:'99px', background: currentIsAdmin ? 'rgba(217, 119, 6, 0.1)' : T.greenSoft, color: currentIsAdmin ? '#F59E0B' : T.textMain, border:`1px solid ${currentIsAdmin?'rgba(245, 158, 11, 0.25)':T.greenBorder}` }}>
                  {formatRoleBadge()}
                </span>
              )}
            </div>

            {roleLoading ? (
              <div style={{ padding:'8px 0 4px', color:T.textMuted, fontSize:12 }}>Loading...</div>
            ) : (
              <div style={{ display:'flex', flexDirection:'column', gap:14 }}>
                {accountActivated === false && (
                  <div style={{ display:'flex', alignItems:'center', gap:10, flexWrap:'wrap', padding:'11px 14px', borderRadius:'10px', background:'rgba(217, 119, 6, 0.1)', border:'1px solid rgba(245, 158, 11, 0.3)' }}>
                    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#D97706" strokeWidth="2.2" style={{ flexShrink:0 }}>
                      <circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/>
                    </svg>
                    <div style={{ flex:'1 1 220px', fontSize:11.5, color:T.textMain, lineHeight:1.45 }}>
                      <strong>Account not activated yet.</strong> This faculty member doesn't have an active login account yet — set their email and password in <strong>Login Credentials</strong> below to activate it before assigning roles.
                    </div>
                    <button
                      type="button"
                      onClick={() => document.getElementById('tour-fac-credentials')?.scrollIntoView({ behavior: 'smooth', block: 'center' })}
                      style={{ flexShrink:0, padding:'6px 12px', borderRadius:'8px', border:'1px solid rgba(217, 119, 6, 0.45)', background:T.bg, color:'#D97706', fontSize:11.5, fontWeight:600, cursor:'pointer', fontFamily:"'Inter',sans-serif" }}
                    >
                      Activate Account ↓
                    </button>
                  </div>
                )}

                {/* Role toggle — Admin and Faculty are independent, not mutually exclusive */}
                <div style={accountActivated === false ? { opacity: 0.55, pointerEvents: 'none' } : undefined}>
                  <div style={{ fontSize:11, fontWeight:600, color:T.textMuted, letterSpacing:'.3px', marginBottom:7, textTransform:'uppercase' }}>System Role</div>
                  <div style={{ display:'flex', gap:8 }}>
                    {[
                      { key:'faculty', label:'Faculty', active:selectedIsFaculty, onClick:toggleFaculty, icon:<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg> },
                      { key:'admin',   label:'Dean',   active:selectedIsAdmin,   onClick:toggleAdmin,   icon:<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M12 2L2 7l10 5 10-5-10-5z"/><path d="M2 17l10 5 10-5"/><path d="M2 12l10 5 10-5"/></svg> },
                    ].map(opt => (
                        <button key={opt.key} type="button"
                          onClick={opt.onClick}
                          style={{ flex:1, padding:'9px 12px', borderRadius:'9px', fontSize:12.5, fontFamily:"'Inter',sans-serif", background: opt.active ? `linear-gradient(135deg,${T.green},${T.greenDeep})` : T.bgAlt, color: opt.active ? '#fff' : T.textMuted, border: opt.active ? 'none' : `1.5px solid ${T.border}`, cursor:'pointer', fontWeight:600, transition:'all 0.18s', display:'flex', alignItems:'center', justifyContent:'center', gap:7, boxShadow: opt.active ? `0 3px 10px rgba(0,0,0,0.28)` : 'none' }}
                        >
                          {opt.icon}{opt.label}
                        </button>
                      ))}
                  </div>
                  <div style={{ fontSize:10.5, color:T.textMuted, marginTop:6 }}>Dean and Faculty can be enabled together so the Dean can also sign in to the Faculty portal.</div>
                </div>

                {/* Rank-based suggestion — never auto-applied, just a one-click nudge */}
                {rankSuggestsAdmin && !selectedIsAdmin && (
                  <div style={{ display:'flex', alignItems:'center', gap:10, padding:'10px 14px', borderRadius:'9px', background:'var(--amber-soft, rgba(245, 158, 11, 0.1))', border:'1px solid var(--amber-border, rgba(245, 158, 11, 0.25))' }}>
                    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke='#F59E0B' strokeWidth="2" style={{ flexShrink:0 }}><path d="M9 18h6"/><path d="M10 22h4"/><path d="M12 2a7 7 0 0 0-4 12.7V17h8v-2.3A7 7 0 0 0 12 2z"/></svg>
                    <div style={{ flex:1, fontSize:11.5, color:'var(--ink)', lineHeight:1.4 }}><strong>{form.AcademicRank}</strong> usually comes with Dean access.</div>
                    <button type="button" onClick={() => setSelectedIsAdmin(true)}
                      style={{ flexShrink:0, padding:'6px 12px', borderRadius:'7px', border:'1px solid rgba(245, 158, 11, 0.5)', background: 'transparent', color:'var(--ink)', fontSize:11.5, fontWeight:600, cursor:'pointer', fontFamily:"'Inter',sans-serif" }}
                    >Apply</button>
                  </div>
                )}

                {/* Coordinator toggle — only for Faculty, never combined with Dean */}
                {selectedIsFaculty && !selectedIsAdmin && (
                  <div style={accountActivated === false ? { opacity: 0.55, pointerEvents: 'none' } : undefined}>
                    <div style={{ fontSize:11, fontWeight:600, color:T.textMuted, letterSpacing:'.3px', marginBottom:7, textTransform:'uppercase' }}>Program Chair Access</div>
                    <label style={{ display:'flex', alignItems:'center', gap:12, padding:'11px 14px', borderRadius:'9px', background: selectedCoordinator ? T.greenSoft : T.bgAlt, border: selectedCoordinator ? `1.5px solid ${T.greenBorder}` : `1.5px solid ${T.border}`, cursor:'pointer', transition:'all 0.18s' }}>
                      <input type="checkbox" checked={selectedCoordinator} onChange={e => setSelectedCoordinator(e.target.checked)} style={{ width:15, height:15, cursor:'pointer', accentColor:T.green }} />
                      <div style={{ flex:1 }}>
                        <div style={{ fontSize:12.5, fontWeight:600, color: selectedCoordinator ? T.greenDeep : T.textMain }}>Program Chair</div>
                        <div style={{ fontSize:10.5, color:T.textMuted, marginTop:1 }}>Can log in as Program Chair or Faculty</div>
                      </div>
                    </label>
                  </div>
                )}
                {selectedIsAdmin && (
                  <div>
                    <div style={{ fontSize:11, fontWeight:600, color:T.textMuted, letterSpacing:'.3px', marginBottom:7, textTransform:'uppercase' }}>Program Chair Access</div>
                    <div style={{ display:'flex', alignItems:'center', gap:12, padding:'11px 14px', borderRadius:'9px', background:T.bgAlt, border:`1.5px dashed ${T.border}` }}>
                      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke={T.textMuted} strokeWidth="2" style={{ flexShrink:0 }}><rect x="3" y="11" width="18" height="10" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>
                      <div style={{ flex:1 }}>
                        <div style={{ fontSize:12.5, fontWeight:600, color:T.textMuted }}>Not available with Dean</div>
                        <div style={{ fontSize:10.5, color:T.textMuted, marginTop:1 }}>Remove Dean to grant Program Chair access</div>
                      </div>
                    </div>
                  </div>
                )}

                {/* Program pills */}
                {selectedIsFaculty && !selectedIsAdmin && selectedCoordinator && (
                  <div>
                    <div style={{ fontSize:11, fontWeight:600, color:T.textMuted, letterSpacing:'.3px', marginBottom:7, textTransform:'uppercase' }}>Assigned Program</div>
                    <div style={{ display:'flex', gap:8, flexWrap:'wrap' }}>
                      {PROGRAMS.map(prog => {
                        const active = selectedProgram === prog
                        return (
                          <button key={prog} type="button" onClick={() => setSelectedProgram(prog)}
                            style={{ padding:'7px 16px', borderRadius:'99px', fontSize:12, fontFamily:"'Inter',sans-serif", background: active ? T.greenDeep : T.bgAlt, color: active ? '#fff' : T.textMuted, border: active ? 'none' : `1.5px solid ${T.border}`, cursor:'pointer', fontWeight:600, transition:'all 0.18s', boxShadow: active ? `0 2px 8px rgba(0,0,0,0.28)` : 'none' }}
                          >
                            {prog}
                          </button>
                        )
                      })}
                    </div>
                  </div>
                )}

                {/* Feedback */}
                {roleSuccess && (
                  <div style={{ padding:'9px 12px', borderRadius:'8px', background:'var(--meadow-soft)', border:'1px solid var(--meadow-border)', display:'flex', gap:8, alignItems:'flex-start' }}>
                    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="var(--meadow)" strokeWidth="2.5" style={{ flexShrink:0, marginTop:1 }}><polyline points="20 6 9 17 4 12"/></svg>
                    <span style={{ fontSize:11.5, color:'var(--meadow-mid)', fontWeight:500, lineHeight:1.4 }}>{roleSuccess}</span>
                  </div>
                )}
                {roleError && (
                  <div style={{ padding:'9px 12px', borderRadius:'8px', background:T.dangerSoft, border:'1px solid #FECACA', display:'flex', gap:8, alignItems:'center' }}>
                    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke={T.danger} strokeWidth="2"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/></svg>
                    <span style={{ fontSize:11.5, color:T.danger, fontWeight:500 }}>{roleError}</span>
                  </div>
                )}

                {/* Save */}
                {roleHasChanges && (
                  <button type="button" onClick={handleSaveRole} disabled={roleSaving}
                    style={{ display:'inline-flex', alignItems:'center', gap:7, padding:'9px 18px', borderRadius:'9px', border:'none', background: roleSaving ? T.borderLight : `linear-gradient(135deg,${T.green},${T.greenDeep})`, color: '#fff', fontSize:12.5, fontWeight:600, cursor: roleSaving ? 'default' : 'pointer', fontFamily:"'Inter',sans-serif", boxShadow: roleSaving ? 'none' : `0 3px 12px rgba(0,0,0,0.28)`, opacity: roleSaving ? 0.7 : 1, transition:'all 0.2s', width:'fit-content' }}
                  >
                    {roleSaving
                      ? <><svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" style={{ animation:'spin .8s linear infinite' }}><path d="M21 12a9 9 0 1 1-6.219-8.56"/></svg>Saving...</>
                      : <><svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><polyline points="20 6 9 17 4 12"/></svg>Save Role</>
                    }
                  </button>
                )}
              </div>
            )}
          </div>
        )}
        {infoError && !isNew && (
          <div style={{ margin:'0 20px 20px', padding:'10px 14px', borderRadius:'8px', background:T.dangerSoft, border:'1px solid #FECACA', display:'flex', gap:8, alignItems:'center' }}>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke={T.danger} strokeWidth="2"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/></svg>
            <span style={{ fontSize:12, color:T.danger, fontWeight:500 }}>{infoError}</span>
          </div>
        )}
      </div>

      {isNew && (
        <div style={{ background:T.bg, borderRadius:'16px', border:`1px solid ${T.border}`, overflow:'hidden', boxShadow:'0 4px 20px rgba(0,0,0,0.08)', fontFamily:"'Inter',sans-serif" }}>
          <CardHeader
            title="Login Credentials"
            sub="Password defaults to [LastName]GC2026 if left blank"
          />
          <div style={{ padding:'24px 20px', display:'flex', flexDirection:'column', gap:20 }}>
            <FormField label="Login Email" required hint="Used as the faculty member's login">
              <input type="email" value={form.email||''} onChange={e => setForm(f => ({...f, email:e.target.value}))} autoComplete="off" required style={{ padding:'10px 14px', borderRadius:'8px', border:`1px solid ${T.border}`, fontSize:13, fontFamily:"'Inter',sans-serif", width:'100%', boxSizing:'border-box', outline:'none', background:T.bg, color:T.textMain }}/>
            </FormField>
            <FormField label="Password" hint="Leave blank to use [LastName]GC2026">
              <div style={{ display:'flex', gap:8 }}>
                <input type={showPassword?'text':'password'} value={password} onChange={e => setPassword(e.target.value)} autoComplete="new-password" placeholder="Default: [LastName]GC2026" style={{ flex:1, padding:'10px 14px', borderRadius:'8px', border:`1px solid ${T.border}`, fontSize:13, fontFamily:"'Inter',sans-serif", outline:'none', background:T.bg, color:T.textMain }}/>
                <button type="button" onClick={() => setShowPassword(v => !v)} style={{ padding:'10px 16px', borderRadius:'8px', border:`1px solid ${T.border}`, background:T.bgAlt, color:T.textMuted, fontSize:12, fontWeight:600, cursor:'pointer', fontFamily:"'Inter',sans-serif", transition:'all 0.2s' }}>{showPassword?'Hide':'Show'}</button>
                <button type="button" onClick={() => { const ln=(form.name||'').trim().split(/\s+/).pop()||'faculty'; setPassword(ln+'GC2026'); setShowPassword(true) }} style={{ padding:'10px 16px', borderRadius:'8px', border:`1px solid ${T.greenBorder}`, background:T.greenSoft, color:T.greenDeep, fontSize:12, fontWeight:600, cursor:'pointer', fontFamily:"'Inter',sans-serif", whiteSpace:'nowrap', transition:'all 0.2s' }}>Generate</button>
              </div>
            </FormField>
          </div>
        </div>
      )}
    </>
  )
}

// ─── CredentialsCard ──────────────────────────────────────────────────────────
export function CredentialsCard({ form, credEmail, setCredEmail, credPassword, setCredPassword, credConfirm, setCredConfirm, showCredPwd, setShowCredPwd, credSaving, credError, credSuccess, onSave }) {
  const generate = () => { const ln=(form.name||'').trim().split(/\s+/).pop()||'faculty'; setCredPassword(ln+'GC2026'); setCredConfirm(ln+'GC2026'); setShowCredPwd(true) }
  return (
    <div style={{ background:T.bg, borderRadius:'16px', border:`1px solid ${T.border}`, overflow:'hidden', boxShadow:'0 4px 20px rgba(0,0,0,0.08)', fontFamily:"'Inter',sans-serif" }}>
      <CardHeader
        title="Login Credentials"
        sub={form.email ? undefined : 'No account activated yet'}
        right={
          form.email
            ? <span style={{ fontSize:11, fontWeight:700, padding:'3px 10px', borderRadius:'99px', background:'var(--meadow-soft)', color:'var(--ink)', border:'1px solid var(--meadow-border)' }}>Active</span>
            : <span style={{ fontSize:11, fontWeight:700, padding:'3px 10px', borderRadius:'99px', background:'rgba(239,68,68,0.12)', color:'#EF4444', border:'1px solid rgba(239,68,68,0.35)' }}>Not Activated</span>
        }
      />
      {!form.email && (
        <div style={{ margin:'20px 20px 0', padding:'12px 16px', borderRadius:'8px', background:'rgba(245, 158, 11, 0.05)', border:'1px solid #FEF3C7', display:'flex', gap:10, alignItems:'flex-start' }}>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke='#F59E0B' strokeWidth="2" style={{ flexShrink:0, marginTop:2 }}><path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>
          <span style={{ fontSize:12, color:'var(--ink)', lineHeight:1.5 }}>No login account yet. Set an email and password below to activate.</span>
        </div>
      )}
      <div style={{ padding:'20px 18px', display:'grid', gridTemplateColumns:'repeat(auto-fit, minmax(min(100%, 210px), 1fr))', gap:'18px 20px', alignItems:'start' }}>
        <FormField label="Login Email" hint={form.email?'Change the email used to sign in':'Required — will be used as login'}>
          <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
            <input type="text" value={credEmail} onChange={e => setCredEmail(e.target.value)} autoComplete="off" style={{ padding:'10px 14px', paddingRight: !credEmail.includes('@') && credEmail.length > 0 ? 150 : 14, borderRadius:'8px', border:`1px solid ${T.border}`, fontSize:13, fontFamily:"'Inter',sans-serif", width:'100%', boxSizing:'border-box', outline:'none', background:T.bg, color:T.textMain }}/>
            {!credEmail.includes('@') && credEmail.length > 0 && (
              <span style={{ position: 'absolute', right: 12, color: '#9CA3AF', fontSize: 12, pointerEvents: 'none' }}>
                @gordoncollege.edu.ph
              </span>
            )}
          </div>
        </FormField>
        <FormField label="New Password" hint={form.email?'Leave blank to keep current':'Auto-generated if blank'}>
          <div style={{ display:'flex', gap:8, flexWrap:'wrap' }}>
            <input
              type={showCredPwd?'text':'password'}
              name="assigna-faculty-new-pwd"
              value={credPassword}
              onChange={e => setCredPassword(e.target.value)}
              onFocus={e => e.currentTarget.removeAttribute('readonly')}
              readOnly={!credPassword}
              autoComplete="new-password"
              data-lpignore="true"
              placeholder={form.email?'Leave blank to keep current':'Auto-generated if blank'}
              style={{ flex:'1 1 140px', padding:'10px 14px', borderRadius:'8px', border:`1px solid ${T.border}`, fontSize:13, fontFamily:"'Inter',sans-serif", minWidth:0, outline:'none', background:T.bg, color:T.textMain }}
            />
            <button type="button" onClick={() => setShowCredPwd(v => !v)} style={{ padding:'10px 14px', borderRadius:'8px', border:`1px solid ${T.border}`, background:T.bgAlt, color:T.textMuted, fontSize:12, fontWeight:600, cursor:'pointer', fontFamily:"'Inter',sans-serif", flexShrink:0, transition:'all 0.2s' }}>{showCredPwd?'Hide':'Show'}</button>
            <button type="button" onClick={generate} style={{ padding:'10px 14px', borderRadius:'8px', border:`1px solid ${T.greenBorder}`, background:T.greenSoft, color:T.greenDeep, fontSize:12, fontWeight:600, cursor:'pointer', fontFamily:"'Inter',sans-serif", flexShrink:0, whiteSpace:'nowrap', transition:'all 0.2s' }}>Generate</button>
          </div>
        </FormField>
        <div style={{ display:'flex', flexDirection:'column', gap:10 }}>
          {credPassword && (
            <FormField label="Confirm Password">
              <input type={showCredPwd?'text':'password'} value={credConfirm} onChange={e => setCredConfirm(e.target.value)} autoComplete="new-password" placeholder="Re-enter password" style={{ padding:'10px 14px', borderRadius:'8px', border:`1px solid ${credConfirm&&credConfirm!==credPassword?'rgba(220, 38, 38, 0.25)':T.border}`, fontSize:13, fontFamily:"'Inter',sans-serif", width:'100%', boxSizing:'border-box', outline:'none', background:T.bg, color:T.textMain }}/>
              {credConfirm && credConfirm!==credPassword && <span style={{ fontSize:11, color:T.danger, marginTop:4, display:'block', fontWeight: 500 }}>Passwords do not match</span>}
            </FormField>
          )}
          <div style={{ paddingTop:credPassword?0:24 }}>
            <button type="button" onClick={onSave} disabled={credSaving} style={{ display:'inline-flex', alignItems:'center', justifyContent:'center', gap:8, padding:'12px 24px', borderRadius:'8px', border:'none', fontFamily:"'Inter',sans-serif", fontSize:13, fontWeight:600, cursor:credSaving?'default':'pointer', background:`linear-gradient(135deg,${T.green},${T.greenDeep})`, color: '#fff', boxShadow:`0 4px 14px rgba(0,0,0,0.25)`, opacity:credSaving?0.7:1, whiteSpace:'nowrap', width:'100%', transition:'all 0.2s' }}>
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>
              {credSaving?'Saving...':(form.email?'Update Credentials':'Activate Account')}
            </button>
            {credSuccess && <span style={{ fontSize:12, color:'var(--meadow-mid)', fontWeight:600, display:'flex', alignItems:'center', gap:6, marginTop:12 }}><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="var(--meadow-mid)" strokeWidth="2.5"><polyline points="20 6 9 17 4 12"/></svg>{credSuccess}</span>}
            {credError && <div style={{ padding:'10px 14px', borderRadius:'8px', background:T.dangerSoft, border:'1px solid #FECACA', display:'flex', gap:8, alignItems:'center', marginTop:12 }}><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke={T.danger} strokeWidth="2"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/></svg><span style={{ fontSize:12, color:T.danger, fontWeight:500 }}>{credError}</span></div>}
          </div>
        </div>
      </div>
    </div>
  )
}

// ─── RoleManagementCard ───────────────────────────────────────────────────────
export function RoleManagementCard({ facultyId, facultyEmail, onRoleUpdated }) {
  // Roles are independent toggles — a user can be Admin, Faculty, or both.
  // Valid combos: Admin, Faculty, Admin+Faculty, Faculty+Coordinator.
  // Invalid: Coordinator alone, Admin+Coordinator, Admin+Faculty+Coordinator.
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [currentIsAdmin, setCurrentIsAdmin] = useState(false)
  const [currentIsFaculty, setCurrentIsFaculty] = useState(true)
  const [isCoordinator, setIsCoordinator] = useState(false)
  const [coordinatorProgram, setCoordinatorProgram] = useState('')
  const [selectedIsAdmin, setSelectedIsAdmin] = useState(false)
  const [selectedIsFaculty, setSelectedIsFaculty] = useState(true)
  const [selectedCoordinator, setSelectedCoordinator] = useState(false)
  const [selectedProgram, setSelectedProgram] = useState('')
  const [error, setError] = useState('')
  const [success, setSuccess] = useState('')

  // Available programs
  const { department } = useDepartment()
  const homeDept = department?.code || HOME_DEPT
  const PROGRAMS = department?.programs?.length
    ? department.programs
    : (department?.code && department.code !== 'CCS' ? [] : ['BSCS', 'BSIT', 'BSEMC-GD', 'BSEMC-DAT'])

  // Derive isAdmin/isFaculty from whatever shape the API returns (explicit booleans,
  // an array of roles, or a legacy single 'admin'/'faculty' string).
  function parseRoleData(data) {
    if (typeof data.isAdmin === 'boolean' || typeof data.isFaculty === 'boolean') {
      return { isAdmin: !!data.isAdmin, isFaculty: !!data.isFaculty }
    }
    const roleVal = data.role
    if (Array.isArray(roleVal)) {
      return { isAdmin: roleVal.includes('admin'), isFaculty: roleVal.includes('faculty') }
    }
    if (typeof roleVal === 'string' && roleVal.includes(',')) {
      const parts = roleVal.split(',').map(s => s.trim())
      return { isAdmin: parts.includes('admin'), isFaculty: parts.includes('faculty') }
    }
    return { isAdmin: roleVal === 'admin', isFaculty: roleVal === 'faculty' || roleVal == null }
  }

  // Load current role on mount
  useEffect(() => {
    async function loadRole() {
      try {
        const data = await getFacultyRole(facultyId)
        const { isAdmin, isFaculty } = parseRoleData(data)
        setCurrentIsAdmin(isAdmin); setSelectedIsAdmin(isAdmin)
        setCurrentIsFaculty(isFaculty); setSelectedIsFaculty(isFaculty)
        setIsCoordinator(data.isCoordinator || false); setSelectedCoordinator(data.isCoordinator || false)
        setCoordinatorProgram(data.coordinatorProgram || ''); setSelectedProgram(data.coordinatorProgram || '')
      } catch (err) {
        // If no role set yet, default to faculty
        setCurrentIsAdmin(false); setSelectedIsAdmin(false)
        setCurrentIsFaculty(true); setSelectedIsFaculty(true)
        setIsCoordinator(false); setSelectedCoordinator(false)
        setCoordinatorProgram(''); setSelectedProgram('')
      } finally {
        setLoading(false)
      }
    }
    loadRole()
  }, [facultyId])

  function toggleAdmin() {
    const next = !selectedIsAdmin
    setSelectedIsAdmin(next)
    if (next) {
      setSelectedCoordinator(false)
      setSelectedProgram('')
    }
  }

  function toggleFaculty() {
    const next = !selectedIsFaculty
    setSelectedIsFaculty(next)
    if (!next) {
      setSelectedCoordinator(false)
      setSelectedProgram('')
    }
  }

  const hasChanges = selectedIsAdmin !== currentIsAdmin ||
                     selectedIsFaculty !== currentIsFaculty ||
                     selectedCoordinator !== isCoordinator ||
                     selectedProgram !== coordinatorProgram

  async function handleSave() {
    setError('')
    setSuccess('')

    if (!selectedIsAdmin && !selectedIsFaculty) {
      setError('Select at least one role (Dean or Faculty).')
      return
    }
    if (selectedCoordinator && selectedIsAdmin) {
      setError('Program Chair access cannot be combined with Dean.')
      return
    }
    if (selectedCoordinator && !selectedIsFaculty) {
      setError('Program Chair access requires the Faculty role.')
      return
    }
    if (selectedCoordinator && !selectedProgram) {
      setError('Please select a program for the Program Chair.')
      return
    }
    
    setSaving(true)
    try {
      await setFacultyRole(facultyId, { isAdmin: selectedIsAdmin, isFaculty: selectedIsFaculty, isCoordinator: selectedCoordinator, coordinatorProgram: selectedProgram || null })
      setCurrentIsAdmin(selectedIsAdmin)
      setCurrentIsFaculty(selectedIsFaculty)
      setIsCoordinator(selectedCoordinator)
      setCoordinatorProgram(selectedProgram)
      setSuccess(`Role updated successfully${selectedCoordinator ? ` as ${selectedProgram} Program Chair` : ''}. User must log out and back in for changes to take effect.`)
      if (onRoleUpdated) onRoleUpdated(selectedIsAdmin, selectedIsFaculty, selectedCoordinator, selectedProgram)
      setTimeout(() => setSuccess(''), 5000)
    } catch (err) {
      setError(err.response?.data?.detail || 'Failed to update role.')
    } finally {
      setSaving(false)
    }
  }

  function formatRoleBadge() {
    const parts = []
    if (currentIsAdmin) parts.push('Dean')
    if (currentIsFaculty) parts.push('Faculty')
    let label = parts.join(' + ') || 'No Role'
    if (isCoordinator && coordinatorProgram) label += ` · ${coordinatorProgram} Program Chair`
    return label
  }

  if (loading) {
    return (
      <div style={{ background:T.bg, borderRadius:'16px', border:`1px solid ${T.border}`, overflow:'hidden', boxShadow:'0 4px 20px rgba(0,0,0,0.08)', fontFamily:"'Inter',sans-serif" }}>
        <CardHeader title="Role & Permissions" />
        <div style={{ padding:'24px 20px', textAlign:'center', color:T.textMuted }}>Loading role information...</div>
      </div>
    )
  }

  const roleBadge = (currentIsAdmin || currentIsFaculty)
    ? <span style={{ fontSize:11, fontWeight:700, padding:'3px 10px', borderRadius:'99px', background: currentIsAdmin?'rgba(245,158,11,0.15)':'var(--meadow-soft)', color: currentIsAdmin?'#F59E0B':'var(--ink)', border:`1px solid ${currentIsAdmin?'rgba(245,158,11,0.4)':'var(--meadow-border)'}` }}>
        {formatRoleBadge()}
      </span>
    : undefined

  return (
    <div style={{ background:T.bg, borderRadius:'16px', border:`1px solid ${T.border}`, overflow:'hidden', boxShadow:'0 4px 20px rgba(0,0,0,0.08)', fontFamily:"'Inter',sans-serif" }}>
      <CardHeader
        title="Role & Permissions"
        sub="Controls which portal the user can access"
        right={roleBadge}
        info={(
          <ReadinessInfoBadge
            label="About roles and permissions"
            title="Role & Permissions"
            items={[
              { key: 'dean-fac', label: 'Dean + Faculty', text: 'Can be enabled together so a Dean can sign in to both the Dean and Faculty portals.' },
              { key: 'chair', label: 'Program Chair', text: 'Retains Faculty access and unlocks schedule drafting for one assigned degree program.' },
            ]}
          />
        )}
      />

      {!facultyEmail && (
        <div style={{ margin:'20px 20px 0', padding:'12px 16px', borderRadius:'8px', background:'rgba(245, 158, 11, 0.05)', border:'1px solid #FEF3C7', display:'flex', gap:10, alignItems:'flex-start' }}>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke='#F59E0B' strokeWidth="2" style={{ flexShrink:0, marginTop:2 }}><path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>
          <span style={{ fontSize:12, color:'var(--ink)', lineHeight:1.5 }}>No login account yet. Activate credentials first before setting a role.</span>
        </div>
      )}

      <div style={{ padding:'24px 20px', display:'flex', flexDirection:'column', gap:20 }}>
        <FormField label="System Role" hint="Dean and Faculty can be enabled together so the Dean can also sign in as Faculty.">
          <div style={{ display:'flex', gap:8 }}>
            <button
              type="button"
              onClick={toggleFaculty}
              disabled={!facultyEmail}
              style={{
                flex:1, padding:'10px 14px', borderRadius:'8px', fontSize:13, fontFamily:"'Inter',sans-serif",
                background: selectedIsFaculty ? T.greenSoft : T.bgAlt,
                color: selectedIsFaculty ? T.greenDeep : T.textMuted,
                border: selectedIsFaculty ? `1.5px solid ${T.greenBorder}` : `1px solid ${T.border}`,
                cursor: facultyEmail ? 'pointer' : 'not-allowed',
                fontWeight:600, transition: 'all 0.2s',
                opacity: facultyEmail ? 1 : 0.5
              }}
            >
              <div style={{ display:'flex', alignItems:'center', justifyContent:'center', gap:8 }}>
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>
                Faculty
              </div>
            </button>
            <button
              type="button"
              onClick={toggleAdmin}
              disabled={!facultyEmail}
              style={{
                flex:1, padding:'10px 14px', borderRadius:'8px', fontSize:13, fontFamily:"'Inter',sans-serif",
                background: selectedIsAdmin ? T.greenSoft : T.bgAlt,
                color: selectedIsAdmin ? T.greenDeep : T.textMuted,
                border: selectedIsAdmin ? `1.5px solid ${T.greenBorder}` : `1px solid ${T.border}`,
                cursor: facultyEmail ? 'pointer' : 'not-allowed',
                fontWeight:600, transition: 'all 0.2s',
                opacity: facultyEmail ? 1 : 0.5
              }}
            >
              <div style={{ display:'flex', alignItems:'center', justifyContent:'center', gap:8 }}>
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M12 2L2 7l10 5 10-5-10-5z"/><path d="M2 17l10 5 10-5"/><path d="M2 12l10 5 10-5"/></svg>
                Dean
              </div>
            </button>
          </div>
        </FormField>

        {selectedIsFaculty && !selectedIsAdmin && (
          <>
            <FormField label="Program Chair Access" hint="Grants access to program chair panel">
              <label style={{ display:'flex', alignItems:'center', gap:12, padding:'12px 16px', borderRadius:'8px', background:T.bgAlt, border:`1px solid ${T.border}`, cursor: facultyEmail ? 'pointer' : 'not-allowed', opacity: facultyEmail ? 1 : 0.5 }}>
                <input
                  type="checkbox"
                  checked={selectedCoordinator}
                  onChange={e => setSelectedCoordinator(e.target.checked)}
                  disabled={!facultyEmail}
                  style={{ width:18, height:18, cursor: facultyEmail ? 'pointer' : 'not-allowed' }}
                />
                <div style={{ flex:1 }}>
                  <div style={{ fontSize:13, fontWeight:600, color:T.textMain }}>Grant Program Chair Access</div>
                  <div style={{ fontSize:11, color:T.textMuted, marginTop:2 }}>Can log in as either Program Chair or Faculty</div>
                </div>
              </label>
            </FormField>

            {selectedCoordinator && (
              <FormField label="Program Chair Program" hint="Select which program this program chair manages" required>
                <select
                  value={selectedProgram}
                  onChange={e => setSelectedProgram(e.target.value)}
                  disabled={!facultyEmail}
                  style={{
                    padding:'10px 14px', borderRadius:'8px', border:`1px solid ${T.border}`,
                    fontSize:13, fontFamily:"'Inter',sans-serif", background:T.bg,
                    width:'100%', boxSizing:'border-box', outline:'none', color: T.textMain,
                    cursor: facultyEmail ? 'pointer' : 'not-allowed',
                    opacity: facultyEmail ? 1 : 0.5
                  }}
                >
                  <option value="">Select program...</option>
                  {PROGRAMS.map(prog => (
                    <option key={prog} value={prog}>{prog}</option>
                  ))}
                </select>
              </FormField>
            )}
          </>
        )}
        {selectedIsAdmin && (
          <FormField label="Program Chair Access" hint="Grants access to program chair panel">
            <div style={{ display:'flex', alignItems:'center', gap:12, padding:'12px 16px', borderRadius:'8px', background:T.bgAlt, border:`1.5px dashed ${T.border}` }}>
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke={T.textMuted} strokeWidth="2" style={{ flexShrink:0 }}><rect x="3" y="11" width="18" height="10" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>
              <div style={{ flex:1 }}>
                <div style={{ fontSize:13, fontWeight:600, color:T.textMuted }}>Not available with Dean</div>
                <div style={{ fontSize:11, color:T.textMuted, marginTop:2 }}>Remove Dean to grant Program Chair access</div>
              </div>
            </div>
          </FormField>
        )}

        {success && (
          <div style={{ padding:'10px 14px', borderRadius:'8px', background:'var(--meadow-soft)', border:'1px solid var(--meadow-border)', display:'flex', gap:8, alignItems:'flex-start' }}>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="var(--meadow)" strokeWidth="2" style={{ flexShrink:0, marginTop:2 }}><polyline points="20 6 9 17 4 12"/></svg>
            <span style={{ fontSize:12, color: 'var(--meadow-text)', fontWeight:500, lineHeight:1.5 }}>{success}</span>
          </div>
        )}

        {error && (
          <div style={{ padding:'10px 14px', borderRadius:'8px', background:T.dangerSoft, border:'1px solid #FECACA', display:'flex', gap:8, alignItems:'center' }}>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke={T.danger} strokeWidth="2"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/></svg>
            <span style={{ fontSize:12, color:T.danger, fontWeight:500 }}>{error}</span>
          </div>
        )}

        {hasChanges && facultyEmail && (
          <button
            type="button"
            onClick={handleSave}
            disabled={saving}
            style={{
              display:'inline-flex', alignItems:'center', justifyContent:'center', gap:8,
              padding:'10px 18px', borderRadius:'10px', border:'none',
              background: saving ? T.borderLight : `linear-gradient(135deg,${T.green},${T.greenDeep})`,
              color: '#fff', fontSize:13, fontWeight:600,
              cursor: saving ? 'default' : 'pointer',
              fontFamily:"'Inter',sans-serif",
              boxShadow: saving ? 'none' : `0 3px 12px rgba(0,0,0,0.28)`,
              opacity: saving ? 0.7 : 1,
              transition: 'all 0.2s'
            }}
          >
            {saving ? (
              <>
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" style={{ animation: 'spin 0.8s linear infinite' }}>
                  <path d="M21 12a9 9 0 1 1-6.219-8.56"/>
                </svg>
                Saving...
              </>
            ) : (
              <>
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><polyline points="20 6 9 17 4 12"/></svg>
                Save Role Changes
              </>
            )}
          </button>
        )}
      </div>
    </div>
  )
}

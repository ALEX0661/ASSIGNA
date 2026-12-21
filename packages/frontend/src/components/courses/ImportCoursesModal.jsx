import { useState, useRef, useEffect } from 'react'
import { uploadCourses, extractSheet, commitCourses } from '../../services/api'
import courseListTemplate from '../../assets/templates/Course_List_Template.xlsx';
import { useDepartment } from '../../hooks/useDepartment'

const DEFAULT_PROGRAMS = ['BSCS', 'BSIT', 'BSEMC-GD', 'BSEMC-DAT']
const SEMESTERS = ['1st Semester', '2nd Semester', 'Midyear']

// Sheets that must be present in the official Course List template.
const TEMPLATE_SHEETS     = ['First Semester', 'Second Semester', 'Midyear']
const TEMPLATE_SHEETS_SET = new Set(TEMPLATE_SHEETS)

const ORDINAL = n => {
  const s = ['th','st','nd','rd'], v = n % 100
  return n + (s[(v-20)%10] || s[v] || s[0])
}

/* ─── Styles ────────────────────────────────────────────────────────────── */
if (!document.getElementById('import-modal-style')) {
  const s = document.createElement('style')
  s.id = 'import-modal-style'
  s.textContent = `
    @keyframes imSpin   { to { transform: rotate(360deg) } }
    @keyframes imFadeIn { from { opacity:0; transform:translateY(6px) } to { opacity:1; transform:translateY(0) } }
    @keyframes imPop    { 0%{transform:scale(.92);opacity:0} 100%{transform:scale(1);opacity:1} }

    .im-primary {
      display:inline-flex; align-items:center; gap:7px;
      padding:9px 20px; border-radius:10px; border:none;
      font-family:'Poppins',sans-serif; font-size:12.5px; font-weight:600;
      cursor:pointer; transition:all .15s;
      background:linear-gradient(135deg,var(--meadow),var(--meadow-deep)); color:#fff;
      box-shadow:0 3px 12px rgba(0,0,0,.32);
    }
    .im-primary:hover:not(:disabled) { background:linear-gradient(135deg,var(--meadow-mid),var(--meadow-deep)); transform:translateY(-1px); box-shadow:0 5px 18px rgba(0,0,0,.4); }
    .im-primary:active:not(:disabled) { transform:translateY(0); }
    .im-primary:disabled { opacity:.45; cursor:default; transform:none; box-shadow:none; }

    .im-ghost {
      display:inline-flex; align-items:center; gap:6px;
      padding:8px 15px; border-radius:10px;
      border:1.5px solid var(--meadow-border); font-family:'Poppins',sans-serif;
      font-size:12px; font-weight:500; cursor:pointer;
      background:#fff; color:var(--muted); transition:all .13s;
    }
    .im-ghost:hover:not(:disabled) { background:var(--meadow-soft); border-color:var(--meadow-border); color:var(--meadow-deep); }
    .im-ghost:disabled { opacity:.45; cursor:default; }

    .im-download {
      display:inline-flex; align-items:center; gap:6px;
      padding:7px 14px; border-radius:9px;
      border:1.5px solid var(--meadow-border); font-family:'Poppins',sans-serif;
      font-size:11.5px; font-weight:600; cursor:pointer;
      background:var(--meadow-soft); color:var(--meadow); transition:all .13s;
    }
    .im-download:hover { background:var(--meadow-soft); border-color:var(--meadow-border); color:var(--meadow-deep); transform:translateY(-1px); box-shadow:0 3px 10px rgba(0,0,0,.15); }
    .im-download:active { transform:translateY(0); box-shadow:none; }

    .im-close {
      display: inline-flex; align-items: center; justify-content: center;
      width: 32px; height: 32px; border-radius: 8px;
      border: 1.5px solid var(--meadow-border); cursor: pointer;
      background: var(--meadow-soft); color: var(--meadow); transition: all 0.2s; flex-shrink: 0;
      padding: 0;
    }
    .im-close:hover { background:#FFE8E8; border-color:#FECACA; color:#DC2626; }

    .im-sheet-btn {
      text-align:left; display:flex; align-items:center; gap:10px;
      padding:12px 16px; border-radius:10px; border:1.5px solid var(--meadow-border);
      background:var(--bg); cursor:pointer; transition:all .13s;
      font-family:'Poppins',sans-serif; font-size:13px; font-weight:600; color:var(--ink);
    }
    .im-sheet-btn:hover:not(:disabled) { background:var(--meadow-soft); border-color:var(--meadow-border); }
    .im-sheet-btn.active { background:var(--meadow-soft); border-color:var(--meadow-mid); }
    .im-sheet-btn:disabled { opacity:.5; cursor:wait; }

    .im-row-save {
      padding: 3px 9px; border-radius: 7px; border: 1.5px solid var(--meadow-mid);
      background: var(--meadow-soft); color: var(--meadow-deep); font-family: 'Poppins',sans-serif;
      font-size: 11px; font-weight: 600; cursor: pointer; transition: all 0.12s;
    }
    .im-row-save:hover { background: var(--meadow-soft); }

    .im-row-cancel {
      padding: 3px 9px; border-radius: 7px; border: 1.5px solid var(--meadow-border);
      background: #fff; color: var(--muted); font-family: 'Poppins',sans-serif;
      font-size: 11px; font-weight: 600; cursor: pointer; transition: all 0.12s;
    }
    .im-row-cancel:hover { background: var(--meadow-soft); border-color: var(--meadow-border); color: var(--meadow); }

    .im-remove {
      width: 24px; height: 24px; border-radius: 7px;
      border: 1.5px solid #FECACA; background: #FFF5F5; color: #DC2626;
      display: inline-flex; align-items: center; justify-content: center;
      cursor: pointer; transition: all 0.12s; flex-shrink: 0; margin-left: auto;
      padding: 0;
    }
    .im-remove:hover { background: #FEE2E2; border-color: #FCA5A5; }

    .im-warn-box {
      background:#FFFBEB; border:1.5px solid #FCD34D; border-radius:10px;
      padding:11px 14px; font-size:12px; color:#92400E; line-height:1.6;
      display:flex; gap:9px; align-items:flex-start;
    }

    /* ── Block Config Stepper ── */
    .im-stepper {
      display: inline-flex; align-items: center;
      background: #F8F7FD; border: 1.5px solid var(--meadow-border);
      border-radius: 10px; overflow: hidden;
      transition: border-color 0.2s, box-shadow 0.2s;
    }
    .im-stepper:focus-within { border-color: var(--meadow); box-shadow: 0 0 0 3px rgba(0,0,0,0.1); }
    .im-stepper-btn {
      width: 32px; height: 32px; background: transparent;
      border: none; color: var(--meadow); font-size: 16px; font-weight: 500;
      cursor: pointer; transition: all 0.15s;
      display: flex; align-items: center; justify-content: center;
    }
    .im-stepper-btn:hover:not(:disabled) { background: var(--meadow-soft); }
    .im-stepper-btn:active:not(:disabled) { background: #E2DDF5; }
    .im-stepper-btn:disabled { opacity: 0.3; cursor: not-allowed; }
    .im-stepper-input {
      width: 36px; text-align: center; border: none; background: transparent;
      font-weight: 600; font-size: 14px; color: var(--ink);
      font-family: 'Poppins', sans-serif; outline: none; -moz-appearance: textfield;
    }
    .im-stepper-input::-webkit-outer-spin-button,
    .im-stepper-input::-webkit-inner-spin-button { -webkit-appearance: none; margin: 0; }

    /* ── Block Config Group Card ── */
    .im-group-card {
      border: 1.5px solid var(--meadow-border); border-radius: 14px; background: #ffffff;
      padding: 14px 16px; display: flex; align-items: center;
      justify-content: space-between; gap: 16px; transition: all 0.2s ease;
    }
    .im-group-card:hover {
      border-color: var(--meadow-border);
      box-shadow: 0 4px 20px rgba(0,0,0,0.06);
      transform: translateY(-1px);
    }
  `
  document.head.appendChild(s)
}

// ─── Template download ────────────────────────────────────────────────────────
function downloadTemplate() {
    const a = document.createElement('a');
    a.href = courseListTemplate;
    a.download = 'Course_List_Template.xlsx';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
}

const Spin = () => (
  <div style={{ width:16, height:16, border:'2px solid var(--meadow-border)', borderTopColor:'var(--meadow)', borderRadius:'50%', animation:'imSpin .8s linear infinite', flexShrink:0 }} />
)

const ErrBox = ({ msg }) => !msg ? null : (
  <div style={{ background:'rgba(220, 38, 38, 0.05)', border:'1px solid #FECACA', borderRadius:9, padding:'9px 13px', fontSize:12, color:'#EF4444', display:'flex', alignItems:'flex-start', gap:7 }}>
    <svg style={{ flexShrink:0, marginTop:1 }} width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>
    {msg}
  </div>
)

const HintBox = ({ children }) => (
  <div style={{ background:'var(--meadow-soft)', border:'1px solid var(--meadow-border)', borderRadius:10, padding:'11px 14px', fontSize:12, color:'var(--muted)', lineHeight:1.65 }}>
    {children}
  </div>
)

/* ─── Step indicator ────────────────────────────────────────────────────── */
function Steps({ current }) {
  const steps = ['Upload', 'Select Sheet', 'Configure Blocks', 'Review']
  return (
    <div style={{ display:'flex', alignItems:'center', marginBottom:36, padding:'0 16px' }}>
      {steps.map((label, i) => {
        const idx = i + 1, done = idx < current, active = idx === current
        return (
          <div key={label} style={{ display:'flex', alignItems:'center', flex: i < steps.length - 1 ? 1 : 'none' }}>
            <div style={{ position: 'relative', display:'flex', flexDirection:'column', alignItems:'center' }}>
              <div style={{
                width:30, height:30, borderRadius:'50%', display:'flex', alignItems:'center', justifyContent:'center',
                fontSize:12, fontWeight:700, flexShrink:0, transition:'all .2s',
                background: done ? 'var(--meadow-deep)' : active ? 'var(--meadow)' : 'var(--meadow-soft)',
                color: (done || active) ? '#fff' : 'var(--meadow)',
                boxShadow: active ? '0 3px 12px var(--meadow-border)' : 'none',
              }}>
                {done
                  ? <svg width="12" height="9" viewBox="0 0 12 9" fill="none"><polyline points="1,4.5 4.5,8 11,1" stroke="white" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"/></svg>
                  : idx}
              </div>
              <span style={{ position: 'absolute', top: 38, fontSize:10.5, fontWeight:active?700:500, color:active?'var(--meadow)':done?'var(--meadow-deep)':'var(--muted)', whiteSpace:'nowrap', letterSpacing:'.3px' }}>
                {label}
              </span>
            </div>
            {i < steps.length - 1 && (
              <div style={{ flex:1, height:2, margin:'0 12px', borderRadius:99, background: done ? 'var(--meadow)' : 'var(--meadow-border)', transition:'background .3s' }} />
            )}
          </div>
        )
      })}
    </div>
  )
}

/* ─── Step 1: Upload ────────────────────────────────────────────────────── */
function UploadStep({ onUploaded }) {
  const [dragging, setDragging] = useState(false)
  const [loading,  setLoading]  = useState(false)
  const [error,    setError]    = useState('')
  const inputRef = useRef()

  async function processFile(file) {
    if (!file) return
    if (!file.name.match(/\.(xlsx|xls)$/i)) { setError('Please upload an .xlsx or .xls file.'); return }
    setLoading(true); setError('')
    try {
      const res = await uploadCourses(file)
      if (!res.sheets || res.sheets.length === 0) { setError('No sheets found in the file.'); return }

      const badSheets = res.sheets.filter(s => !TEMPLATE_SHEETS_SET.has(s))
      if (badSheets.length > 0) {
        setError(
          `Wrong template — unexpected sheet(s): "${badSheets.join('", "')}". ` +
          `Please download and use the official Course List template ` +
          `(expected sheets: ${TEMPLATE_SHEETS.join(', ')}).`
        )
        setLoading(false)
        return
      }
      if (!res.sheets.some(s => TEMPLATE_SHEETS_SET.has(s))) {
        setError(`No valid template sheets found. Expected: ${TEMPLATE_SHEETS.join(', ')}.`)
        setLoading(false)
        return
      }

      onUploaded(res.sheets, res.fileData)
    } catch(err) {
      setError(err.response?.data?.detail || 'Could not parse the file. Check the format and try again.')
    } finally { setLoading(false) }
  }

  return (
    <div style={{ display:'flex', flexDirection:'column', gap:14 }}>
      <div
        onDragOver={e => { e.preventDefault(); setDragging(true) }}
        onDragLeave={() => setDragging(false)}
        onDrop={e => { e.preventDefault(); setDragging(false); processFile(e.dataTransfer.files[0]) }}
        onClick={() => !loading && inputRef.current?.click()}
        style={{
          border:`2px dashed ${dragging ? 'var(--meadow)' : 'var(--meadow-border)'}`, borderRadius:14,
          padding:'44px 24px', textAlign:'center',
          background: dragging ? 'var(--meadow-soft)' : 'var(--bg)',
          cursor: loading ? 'wait' : 'pointer', transition:'all .15s',
        }}
      >
        {loading ? (
          <div style={{ display:'flex', flexDirection:'column', alignItems:'center', gap:10 }}>
            <div style={{ width:40, height:40, borderRadius:'50%', border:'3px solid var(--meadow-border)', borderTopColor:'var(--meadow)', animation:'imSpin 0.8s linear infinite' }} />
            <p style={{ fontSize:13, color:'var(--muted)', fontWeight:500, margin:0 }}>Reading file…</p>
          </div>
        ) : (
          <>
            <div style={{ width:54, height:54, margin:'0 auto 14px', borderRadius:14, display:'flex', alignItems:'center', justifyContent:'center', transition:'all 0.15s', background:dragging?'linear-gradient(135deg,var(--meadow),var(--meadow-deep))':'linear-gradient(135deg,var(--meadow-soft),var(--meadow-border))', boxShadow:dragging?'0 6px 20px rgba(0,0,0,0.35)':'none' }}>
              <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke={dragging ? '#fff':'var(--meadow)'} strokeWidth="2">
                <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/>
                <polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/>
              </svg>
            </div>
            <p style={{ fontWeight:700, fontSize:14, color:'var(--ink)', marginBottom:4 }}>
              {dragging ? 'Drop it here!' : 'Drop your Course List Excel file'}
            </p>
            <p style={{ fontSize:12, color:'var(--muted)', margin:0 }}>
              or <span style={{ color: 'var(--meadow-text)', fontWeight:600 }}>click to browse</span> · .xlsx or .xls
            </p>
          </>
        )}
      </div>
      <input ref={inputRef} type="file" accept=".xlsx,.xls" style={{ display:'none' }} onChange={e => { processFile(e.target.files[0]); e.target.value = null }} />
      
      <ErrBox msg={error} />
      
      {error && error.includes('template') && (
        <div className="im-warn-box">
          <svg style={{ flexShrink:0, marginTop:1 }} width="14" height="14" viewBox="0 0 24 24" fill="none" stroke='#F59E0B' strokeWidth="2.5"><path d="M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>
          <span>
            <strong>Wrong template!</strong> For course import, please use the official <strong>Course List</strong> template.
          </span>
        </div>
      )}

      <div style={{ display:'flex', alignItems:'center', justifyContent:'space-between', gap:8 }}>
        <p style={{ fontSize:11.5, color:'var(--muted)', margin:0, lineHeight:1.5 }}>
          Official Course List template only · Semester read from sheet name
        </p>
        <button
          onClick={e => { e.stopPropagation(); downloadTemplate() }}
          className="im-download"
          title="Download the blank Course List template"
        >
          <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
            <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/>
            <polyline points="7 10 12 15 17 10"/>
            <line x1="12" y1="15" x2="12" y2="3"/>
          </svg>
          Download template
        </button>
      </div>
    </div>
  )
}

/* ─── Semester detection from sheet name ─────────────────────────────────── */
const SEM_DETECT_MAP = [
  { patterns: ['1st sem', '1st semester', 'first sem', 'sem 1', 'semester 1', 'first semester'], value: '1st Semester' },
  { patterns: ['2nd sem', '2nd semester', 'second sem', 'sem 2', 'semester 2', 'second semester'], value: '2nd Semester' },
  { patterns: ['midyear', 'mid year', 'mid-year', 'summer'], value: 'Midyear' },
]
const SEM_BADGE = {
  '1st Semester': { bg:'var(--meadow-soft)', color: 'var(--meadow-text)', border:'var(--meadow-border)', short:'1st Sem' },
  '2nd Semester': { bg:'var(--meadow-soft)', color: 'var(--meadow-text)', border:'var(--meadow-border)', short:'2nd Sem' },
  'Midyear':      { bg:'rgba(217, 119, 6, 0.1)', color:'#F59E0B', border:'rgba(245, 158, 11, 0.35)', short:'Midyear' },
}
function detectSemester(sheetName) {
  const lower = sheetName.toLowerCase().trim()
  for (const { patterns, value } of SEM_DETECT_MAP) {
    if (patterns.some(p => lower.includes(p))) return value
  }
  return null
}

/* ─── Step 2: Sheet Selection ───────────────────────────────────────────── */
function SheetSelectionStep({ sheets, fileData, lockedProgram, onParsed, onBack }) {
  const [loading, setLoading] = useState(false)
  const [active,  setActive]  = useState(null)
  const [error,   setError]   = useState('')

  const sheetSemesters = sheets.map(name => ({ name, semester: detectSemester(name) }))

  async function handleSelect(sheetName) {
    const sem = detectSemester(sheetName) || '1st Semester'
    setLoading(true); setActive(sheetName); setError('')
    try {
      const res = await extractSheet({ sheetName, fileData })
      if (!res.preview || res.preview.length === 0) {
        setError(`No valid courses found in sheet "${sheetName}". Check column headers.`)
        setLoading(false); setActive(null); return
      }
      const rows = res.preview.map(c => ({ ...c, semester: sem }))
      const scoped = lockedProgram ? rows.filter(c => c.program === lockedProgram) : rows
      if (lockedProgram && scoped.length === 0) {
        setError(`No ${lockedProgram} courses found in sheet "${sheetName}". This sheet may only contain other programs.`)
        setLoading(false); setActive(null); return
      }
      onParsed(scoped)
    } catch(err) {
      setError(err.response?.data?.detail || 'Error extracting data from this sheet.')
      setLoading(false); setActive(null)
    }
  }

  async function handleImportAll() {
    setLoading(true); setActive('__all__'); setError('')
    try {
      let allCourses = []
      for (const { name, semester } of sheetSemesters) {
        const sem = semester || '1st Semester'
        const res = await extractSheet({ sheetName: name, fileData })
        if (res.preview && res.preview.length > 0) {
          allCourses = allCourses.concat(res.preview.map(c => ({ ...c, semester: sem })))
        }
      }
      const scoped = lockedProgram ? allCourses.filter(c => c.program === lockedProgram) : allCourses
      if (scoped.length === 0) {
        setError(lockedProgram
          ? `No ${lockedProgram} courses found in any sheet. This file may only contain other programs.`
          : 'No valid courses found in any sheet. Check column headers.')
        setLoading(false); setActive(null); return
      }
      onParsed(scoped)
    } catch(err) {
      setError(err.response?.data?.detail || 'Error extracting data.')
      setLoading(false); setActive(null)
    }
  }

  return (
    <div style={{ display:'flex', flexDirection:'column', gap:14 }}>
      <p style={{ fontSize:13, color:'var(--muted)', margin:0 }}>
        Select the sheet(s) that contain course data. You can import all at once.
        {lockedProgram && <> Only <strong style={{ color:'var(--ink)' }}>{lockedProgram}</strong> courses will be pulled in — other programs in the sheet are skipped automatically.</>}
      </p>

      {sheets.length > 1 && (
        <button
          onClick={handleImportAll}
          disabled={loading}
          className={`im-sheet-btn${active === '__all__' ? ' active' : ''}`}
          style={{ background: active === '__all__' ? 'var(--meadow-soft)' : 'var(--surface)' }}
        >
          <div style={{ width:28, height:28, borderRadius:7, background:'var(--meadow-soft)', display:'flex', alignItems:'center', justifyContent:'center' }}>
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="var(--meadow)" strokeWidth="2.5">
              <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/>
              <polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/>
            </svg>
          </div>
          <span style={{ flex:1 }}>Import All Sheets</span>
          {loading && active === '__all__' && <Spin />}
        </button>
      )}

      <div style={{ display:'flex', flexDirection:'column', gap:8 }}>
        {sheetSemesters.map(({ name, semester }) => {
          const badge = semester ? SEM_BADGE[semester] : null
          const isSelected = active === name
          return (
            <button key={name} onClick={() => handleSelect(name)} disabled={loading} className={`im-sheet-btn${isSelected ? ' active' : ''}`}>
              <div style={{ width:28, height:28, borderRadius:7, background:'var(--bg)', border:'1px solid var(--meadow-border)', display:'flex', alignItems:'center', justifyContent:'center' }}>
                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="var(--meadow)" strokeWidth="2">
                  <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/>
                  <polyline points="14 2 14 8 20 8"/>
                  <line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/>
                </svg>
              </div>
              <span style={{ flex:1 }}>{name}</span>
              {badge ? (
                <span style={{ fontSize:10, fontWeight:600, padding:'2px 8px', borderRadius:99, background:badge.bg, color:badge.color, border:`1px solid ${badge.border}` }}>
                  {badge.short}
                </span>
              ) : (
                <span style={{ fontSize:10, fontWeight:600, padding:'2px 8px', borderRadius:99, background:'rgba(220, 38, 38, 0.05)', color:'#EF4444', border:'1px solid #FECACA' }}>
                  Unknown
                </span>
              )}
              {loading && isSelected && <Spin />}
            </button>
          )
        })}
      </div>

      <ErrBox msg={error} />
      
      <div style={{ display:'flex', gap:8 }}>
        <button className="im-ghost" onClick={onBack} disabled={loading}>
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><polyline points="15 18 9 12 15 6"/></svg>
          Back
        </button>
      </div>
    </div>
  )
}

/* ─── Block config helpers ──────────────────────────────────────────────── */
const ICM_PROG_META = {
  'BSCS':      { color: 'var(--meadow-text)', bg: 'var(--meadow-soft)' },
  'BSIT':      { color: 'var(--meadow-text)', bg: 'var(--meadow-soft)' },
  'BSEMC-GD':  { color: '#F59E0B', bg: 'rgba(217, 119, 6, 0.1)' },
  'BSEMC-DAT': { color: '#EF4444', bg: 'rgba(220, 38, 38, 0.05)' },
}
const ICM_PROG_META_DEFAULT = { color: 'var(--meadow-text)', bg: 'var(--meadow-soft)' }

function BlockStepper({ value, onChange }) {
  const num = value === '' ? '' : Number(value)
  return (
    <div className="im-stepper">
      <button type="button" className="im-stepper-btn" disabled={num <= 1 || num === ''} onClick={() => onChange(Math.max(1, num - 1))}>−</button>
      <input className="im-stepper-input" type="number" min={1} max={20} value={value} onChange={e => onChange(e.target.value === '' ? '' : Number(e.target.value))} placeholder="—" />
      <button type="button" className="im-stepper-btn" disabled={num >= 20} onClick={() => onChange(num === '' ? 1 : Math.min(20, num + 1))}>+</button>
    </div>
  )
}

/* ─── Step 3: Block config ──────────────────────────────────────────────── */
function BlockConfigStep({ courses, onBack, onSubmit }) {
  const semesters = [...new Set(courses.map(c => c.semester || '1st Semester'))]
  const [activeSem, setActiveSem] = useState(semesters[0])

  const allGroups = []
  const seen = new Set()
  courses.forEach(c => {
    const sem = c.semester || '1st Semester'
    const key = `${c.program}_${c.yearLevel}_${sem}`
    if (!seen.has(key)) {
      seen.add(key)
      const count = courses.filter(x => x.program === c.program && x.yearLevel === c.yearLevel && (x.semester || '1st Semester') === sem).length
      allGroups.push({ key, program: c.program, yearLevel: Number(c.yearLevel), semester: sem, count })
    }
  })
  allGroups.sort((a, b) => a.program.localeCompare(b.program) || a.yearLevel - b.yearLevel)

  const filteredGroups = allGroups.filter(g => g.semester === activeSem)
  const activePrograms = [...new Set(filteredGroups.map(g => g.program))]

  const [blocks, setBlocks] = useState(() => {
    const init = {}
    allGroups.forEach(g => { init[g.key] = '' })
    return init
  })
  const [error, setError] = useState('')

  function setVal(key, value) {
    setBlocks(prev => ({ ...prev, [key]: value === '' ? '' : Number(value) }))
    setError('')
  }

  function handleSubmit(e) {
    e.preventDefault()
    const missing = allGroups.filter(g => !blocks[g.key] || Number(blocks[g.key]) < 1)
    if (missing.length > 0) {
      setError(`Set at least 1 section for: ${missing.map(g => `${g.program} Y${g.yearLevel}`).join(', ')}`)
      return
    }
    onSubmit(blocks)
  }

  const semBadge = {
    '1st Semester': { bg:'var(--meadow-soft)', color: 'var(--meadow-text)', short:'1st Sem' },
    '2nd Semester': { bg:'var(--meadow-soft)', color: 'var(--meadow-text)', short:'2nd Sem' },
    'Midyear':      { bg:'rgba(217, 119, 6, 0.1)', color:'#F59E0B', short:'Midyear' },
  }

  return (
    <form onSubmit={handleSubmit} style={{ display:'flex', flexDirection:'column', gap:16 }}>
      <p style={{ fontSize:13, color:'var(--muted)', margin:0 }}>
        Set how many sections (blocks) exist for each program-year group.
      </p>

      {semesters.length > 1 && (
        <div style={{ display:'flex', gap:4, flexWrap:'wrap', background:'var(--meadow-soft)', padding:4, borderRadius:10, border:'1px solid var(--meadow-border)' }}>
          {semesters.map(sem => {
            const badge = semBadge[sem] || { bg:'var(--meadow-soft)', color:'var(--muted)', short: sem }
            const count = allGroups.filter(g => g.semester === sem).length
            return (
              <button key={sem} type="button" onClick={() => setActiveSem(sem)}
                style={{
                  display:'inline-flex', alignItems:'center', gap:5, padding:'6px 14px', borderRadius:8,
                  border:'none', fontFamily:'Poppins,sans-serif', fontSize:12, fontWeight:600, cursor:'pointer',
                  transition:'all 0.15s',
                  background: activeSem === sem ? 'linear-gradient(135deg,var(--meadow),var(--meadow-deep))' : 'transparent',
                  color: activeSem === sem ? '#fff' : 'var(--muted)',
                  boxShadow: activeSem === sem ? '0 2px 8px rgba(0,0,0,0.25)' : 'none',
                }}>
                {badge.short}
                <span style={{
                  fontSize:10, fontWeight:700, padding:'1px 6px', borderRadius:99,
                  background: activeSem === sem ? 'rgba(255,255,255,0.2)' : 'var(--meadow-border)',
                  color: activeSem === sem ? '#fff' : 'var(--muted)',
                }}>{count}</span>
              </button>
            )
          })}
        </div>
      )}

      <div style={{ display:'flex', flexDirection:'column', gap:20, background:'var(--bg)', borderRadius:12, padding:16, border:'1px solid var(--meadow-border)' }}>
        {activePrograms.map(prog => {
          const meta = ICM_PROG_META[prog] || ICM_PROG_META_DEFAULT
          const progGroups = filteredGroups.filter(g => g.program === prog)
          return (
            <div key={prog}>
              <div style={{ display:'flex', alignItems:'center', gap:12, marginBottom:12 }}>
                <span style={{ fontSize:12, fontWeight:600, padding:'4px 12px', borderRadius:8, background: meta.bg, color: meta.color, border: `1px solid ${meta.color}20` }}>
                  {prog}
                </span>
                <div style={{ flex:1, height:1, background:'var(--meadow-border)' }} />
                <span style={{ fontSize:12, color:'var(--muted)', fontWeight:500 }}>
                  {progGroups.reduce((s, g) => s + g.count, 0)} courses
                </span>
              </div>
              <div style={{ display:'grid', gridTemplateColumns:'repeat(auto-fit, minmax(min(100%, 240px), 1fr))', gap:10 }}>
                {progGroups.map(g => (
                  <div key={g.key} className="im-group-card">
                    <div style={{ display:'flex', gap:12, alignItems:'center' }}>
                      <div style={{ width:4, height:32, borderRadius:4, background: meta.color, flexShrink:0 }} />
                      <div>
                        <div style={{ fontSize:14, fontWeight:600, color:'var(--ink)', marginBottom:2 }}>
                          {ORDINAL(g.yearLevel)} Year
                        </div>
                        <div style={{ fontSize:12, color:'var(--muted)' }}>
                          {g.count} course{g.count !== 1 ? 's' : ''}
                        </div>
                      </div>
                    </div>
                    <BlockStepper value={blocks[g.key] ?? ''} onChange={v => setVal(g.key, v)} />
                  </div>
                ))}
              </div>
            </div>
          )
        })}
      </div>

      <ErrBox msg={error} />

      <div style={{ display:'flex', gap:8 }}>
        <button type="submit" className="im-primary">
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><line x1="5" y1="12" x2="19" y2="12"/><polyline points="12 5 19 12 12 19"/></svg>
          Continue to Review
        </button>
        <button type="button" className="im-ghost" onClick={onBack}>
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><polyline points="15 18 9 12 15 6"/></svg>
          Back
        </button>
      </div>
    </form>
  )
}

/* ─── Editable row ──────────────────────────────────────────────────────── */
function EditableRow({ course, invalid, lockedProgram, programs = DEFAULT_PROGRAMS, onEdit, onRemove }) {
  const [editing, setEditing] = useState(false)
  const [draft,   setDraft]   = useState({...course})
  const progOptions = draft.program && !programs.includes(draft.program)
    ? [...programs, draft.program]
    : programs

  function save() { onEdit({...draft,yearLevel:Number(draft.yearLevel),unitsLecture:Number(draft.unitsLecture),unitsLab:Number(draft.unitsLab),blocks:Number(draft.blocks)}); setEditing(false) }
  function cancel() { setDraft({...course}); setEditing(false) }

  const cellInp = (field, opts={}) => (
    <input value={draft[field]??''} onChange={e=>setDraft(d=>({...d,[field]:e.target.value}))}
      onClick={e=>e.stopPropagation()}
      style={{ width:'100%', minWidth:opts.wide?100:52, fontSize:12, padding:'3px 6px', borderRadius:6, border:'1.5px solid var(--meadow-border)', fontFamily:'Poppins,sans-serif', outline:'none' }}
      type={opts.number?'number':'text'} min={opts.min} />
  )

  if (editing) return (
    <tr style={{ background:'var(--meadow-soft)' }}>
      <td style={{ padding:'6px 8px' }}>{cellInp('courseCode')}</td>
      <td style={{ padding:'6px 8px' }}>{cellInp('title',{wide:true})}</td>
      <td style={{ padding:'6px 8px' }}>
        {lockedProgram ? (
          <span style={{ display:'inline-block', padding:'3px 8px', background:'var(--meadow-border)', color: 'var(--meadow-text)', borderRadius:6, fontSize:11.5, fontWeight:700 }} title="Locked to your program">
            {draft.program}
          </span>
        ) : (
          <select value={draft.program} onChange={e=>setDraft(d=>({...d,program:e.target.value}))} onClick={e=>e.stopPropagation()}
            style={{ fontSize:12, padding:'3px 6px', borderRadius:6, border:'1.5px solid var(--meadow-border)', fontFamily:'Poppins,sans-serif', outline:'none' }}>
            {progOptions.map(p => <option key={p} value={p}>{p}</option>)}
          </select>
        )}
      </td>
      <td style={{ padding:'6px 8px' }}>{cellInp('yearLevel',{number:true,min:1})}</td>
      <td style={{ padding:'6px 8px' }}>{cellInp('unitsLecture',{number:true,min:0})}</td>
      <td style={{ padding:'6px 8px' }}>{cellInp('unitsLab',{number:true,min:0})}</td>
      <td style={{ padding:'6px 8px' }}>{cellInp('blocks',{number:true,min:1})}</td>
      <td style={{ padding:'6px 10px' }}>
        <div style={{ display:'flex', gap:4, alignItems:'center' }}>
          <button className="im-row-save" onClick={e=>{e.stopPropagation();save()}}>✓ Save</button>
          <button className="im-row-cancel" onClick={e=>{e.stopPropagation();cancel()}}>✕</button>
        </div>
      </td>
    </tr>
  )

  return (
    <tr onClick={()=>setEditing(true)} style={{ background:invalid?'rgba(220, 38, 38, 0.05)':'transparent', cursor:'pointer' }}>
      <td style={{ padding:'8px 8px' }}>
        <span style={{ display:'inline-block', padding:'2px 8px', background:invalid?'rgba(220, 38, 38, 0.1)':'var(--meadow-soft)', color:invalid?'#EF4444':'var(--meadow)', borderRadius:99, fontSize:11, fontWeight:700 }}>
          {course.courseCode||'—'}
        </span>
      </td>
      <td style={{ padding:'8px 8px', fontWeight:500, color:'var(--ink)', fontSize:12.5 }}>{course.title||<span style={{color:'rgba(220, 38, 38, 0.25)'}}>—</span>}</td>
      <td style={{ padding:'8px 8px' }}>
        <span style={{ display:'inline-block', padding:'2px 8px', background:'var(--meadow-border)', color: 'var(--meadow-text)', borderRadius:99, fontSize:11, fontWeight:600 }}>{course.program||'—'}</span>
      </td>
      <td style={{ textAlign:'center', fontSize:12, color:'var(--muted)', padding:'8px 8px' }}>{course.yearLevel}</td>
      <td style={{ textAlign:'center', fontSize:12, color:'var(--muted)', padding:'8px 8px' }}>{course.unitsLecture}</td>
      <td style={{ textAlign:'center', fontSize:12, color:'var(--muted)', padding:'8px 8px' }}>{course.unitsLab}</td>
      <td style={{ textAlign:'center', padding:'8px 8px' }}>
        {Number(course.blocks)>=1
          ? <span style={{ fontSize:12, fontWeight:700, color: 'var(--meadow-text)' }}>{course.blocks}</span>
          : <span style={{ color:'#EF4444', fontWeight:700, fontSize:12 }}>!</span>}
      </td>
      <td style={{ padding:'8px 10px' }}>
        <button className="im-remove" onClick={e=>{e.stopPropagation();onRemove()}} title="Remove row">
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
            <line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>
          </svg>
        </button>
      </td>
    </tr>
  )
}

// Summarizes what an import actually did to the database: how many rows
// were brand-new, how many changed an existing course, and how many were
// skipped because the imported data was identical to what's already saved.
function ImportBreakdown({ results, itemLabel = 'record' }) {
  const created   = results?.created   ?? 0
  const updated   = results?.updated   ?? 0
  const unchanged = results?.unchanged ?? 0
  if (!created && !updated && !unchanged) return null

  const pill = (label, count, color) => count > 0 && (
    <span style={{
      display:'inline-flex', alignItems:'center', gap:5,
      padding:'4px 10px', borderRadius:99, fontSize:12, fontWeight:600,
      background: color.bg, color: color.fg, border:`1px solid ${color.border}`,
    }}>
      <strong>{count}</strong> {label}
    </span>
  )

  return (
    <div style={{ display:'flex', flexWrap:'wrap', gap:8, justifyContent:'center' }}>
      {pill(`new ${itemLabel}${created !== 1 ? 's' : ''}`, created, { bg:'var(--meadow-soft)', fg:'var(--meadow-text-hover)', border:'var(--meadow-border)' })}
      {pill('updated', updated, { bg:'rgba(217, 119, 6, 0.1)', fg:'#B45309', border:'#F0C040' })}
      {pill('unchanged (no changes needed)', unchanged, { bg:'var(--hover)', fg:'var(--muted)', border:'var(--border)' })}
    </div>
  )
}

/* ─── Step 4: Review ────────────────────────────────────────────────────── */
function ReviewStep({ courses, lockedProgram, programs, onBack, onCommit, onRemove, onEdit, onImported }) {
  const [saving,  setSaving]  = useState(false)
  const [results, setResults] = useState(null)

  const semesters = [...new Set(courses.map(c => c.semester || '1st Semester'))]
  const [activeSem, setActiveSem] = useState(semesters[0])
  const semBadge = { '1st Semester':{ short:'1st Sem' }, '2nd Semester':{ short:'2nd Sem' }, 'Midyear':{ short:'Midyear' } }

  const displayed = semesters.length > 1 ? courses.filter(c => (c.semester || '1st Semester') === activeSem) : courses

  async function handleSave() {
    setSaving(true)
    try { const res = await onCommit(courses); setResults(res) }
    finally { setSaving(false) }
  }

  const isValid = c => c.courseCode && c.title && c.program && Number(c.blocks) >= 1
  const invalidCount = courses.filter(c=>!isValid(c)).length

  if (results) {
    const allGood = results.failed.length === 0
    return (
      <div style={{ display:'flex', flexDirection:'column', gap:16, animation:'imPop .2s ease' }}>
        {allGood ? (
          <div style={{ textAlign:'center', padding:'36px 0', display:'flex', flexDirection:'column', alignItems:'center', gap:14 }}>
            <div style={{ width:60, height:60, borderRadius:'50%', background:'linear-gradient(135deg,var(--meadow),var(--meadow-deep))', display:'flex', alignItems:'center', justifyContent:'center', boxShadow:'0 6px 20px rgba(0,0,0,.35)' }}>
              <svg width="26" height="20" viewBox="0 0 26 20" fill="none"><polyline points="2,10 9,17 24,2" stroke="white" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"/></svg>
            </div>
            <div>
              <p style={{ fontWeight:700, fontSize:17, color:'var(--ink)', marginBottom:5 }}>
                {results.saved} course{results.saved!==1?'s':''} processed!
              </p>
              <p style={{ color:'var(--muted)', fontSize:13, margin:0 }}>You can now use these courses in the scheduler.</p>
            </div>
            <ImportBreakdown results={results} itemLabel="course" />
          </div>
        ) : (
          <>
            <div style={{ background:'rgba(217, 119, 6, 0.1)', border:'1px solid #F0C040', borderRadius:10, padding:'12px 16px' }}>
              <p style={{ fontWeight:700, fontSize:13, color:'var(--ink)', marginBottom:3 }}>{results.saved} saved · {results.failed.length} failed</p>
              <p style={{ fontSize:12, color:'var(--muted)', margin:0 }}>These courses couldn't be saved — they may already exist or have invalid data.</p>
            </div>
            <ImportBreakdown results={results} itemLabel="course" />
            <div className="mobile-table-scroll" role="region" tabIndex={0} aria-label="Failed courses summary" style={{ maxHeight:320, overflowY:'auto', border:'1px solid var(--meadow-border)', borderRadius:10 }}>
               <table style={{ width:'100%', borderCollapse:'collapse' }}>
                <thead style={{ position:'sticky', top:0, background:'var(--bg)', zIndex:1 }}>
                  <tr>
                    <th style={{ padding:'8px', fontSize:10.5, fontWeight:700, color:'var(--muted)', textTransform:'uppercase', letterSpacing:'.5px', textAlign:'left' }}>Code</th>
                    <th style={{ padding:'8px', fontSize:10.5, fontWeight:700, color:'var(--muted)', textTransform:'uppercase', letterSpacing:'.5px', textAlign:'left' }}>Title</th>
                    <th style={{ padding:'8px', fontSize:10.5, fontWeight:700, color:'var(--muted)', textTransform:'uppercase', letterSpacing:'.5px', textAlign:'left' }}>Program</th>
                    <th style={{ padding:'8px', fontSize:10.5, fontWeight:700, color:'var(--muted)', textTransform:'uppercase', letterSpacing:'.5px', textAlign:'left' }}>Reason</th>
                  </tr>
                </thead>
                <tbody>
                  {results.failed.map((f,i) => (
                    <tr key={i} style={{ borderTop:'1px solid var(--meadow-border)' }}>
                      <td style={{ padding:'8px' }}><span style={{ display:'inline-block', padding:'2px 8px', background:'var(--meadow-soft)', color: 'var(--meadow-text)', borderRadius:99, fontSize:11, fontWeight:700 }}>{f.course.courseCode}</span></td>
                      <td style={{ padding:'8px', fontWeight:500, fontSize:12 }}>{f.course.title}</td>
                      <td style={{ padding:'8px', fontSize:12 }}>{f.course.program}</td>
                      <td style={{ padding:'8px', color:'#EF4444', fontSize:12 }}>{f.reason}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}

        <div style={{ display: 'flex', justifyContent: 'center', marginTop: 12 }}>
          <button className="im-primary" onClick={onImported} style={{ padding: '10px 40px', fontSize: 13 }}>Done</button>
        </div>
      </div>
    )
  }

  return (
    <div style={{ display:'flex', flexDirection:'column', gap:14 }}>
      <div style={{ display:'flex', justifyContent:'space-between', alignItems:'center' }}>
        <div style={{ display:'flex', alignItems:'center', gap:8 }}>
          <span style={{ fontSize:13, color:'var(--muted)' }}>
            <strong style={{ color:'var(--ink)' }}>{courses.length}</strong> course{courses.length!==1?'s':''} ready
          </span>
          {invalidCount > 0 && (
            <span style={{ background:'rgba(239, 68, 68, 0.1)', color:'#EF4444', fontSize:11, fontWeight:700, padding:'2px 9px', borderRadius:99, border:'1px solid rgba(239, 68, 68, 0.25)' }}>
              ⚠ {invalidCount} invalid
            </span>
          )}
        </div>
        <span style={{ fontSize:11, color:'var(--muted)' }}>Click a row to edit</span>
      </div>

      {semesters.length > 1 && (
        <div style={{ display:'flex', gap:4, flexWrap:'wrap', background:'var(--meadow-soft)', padding:4, borderRadius:10, border:'1px solid var(--meadow-border)' }}>
          {semesters.map(sem => {
            const count = courses.filter(c => (c.semester || '1st Semester') === sem).length
            return (
              <button key={sem} type="button" onClick={() => setActiveSem(sem)}
                style={{
                  display:'inline-flex', alignItems:'center', gap:5, padding:'6px 14px', borderRadius:8,
                  border:'none', fontFamily:'Poppins,sans-serif', fontSize:12, fontWeight:600, cursor:'pointer',
                  transition:'all 0.15s',
                  background: activeSem === sem ? 'linear-gradient(135deg,var(--meadow),var(--meadow-deep))' : 'transparent',
                  color: activeSem === sem ? '#fff' : 'var(--muted)',
                  boxShadow: activeSem === sem ? '0 2px 8px rgba(0,0,0,0.25)' : 'none',
                }}>
                {(semBadge[sem] || { short: sem }).short}
                <span style={{
                  fontSize:10, fontWeight:700, padding:'1px 6px', borderRadius:99,
                  background: activeSem === sem ? 'rgba(255,255,255,0.2)' : 'var(--meadow-border)',
                  color: activeSem === sem ? '#fff' : 'var(--muted)',
                }}>{count}</span>
              </button>
            )
          })}
        </div>
      )}

      <div className="mobile-table-scroll" role="region" tabIndex={0} aria-label="Courses import preview" style={{ maxHeight:200, overflowY:'auto', border:'1px solid var(--meadow-border)', borderRadius:10 }}>
        <table style={{ width:'100%', borderCollapse:'collapse' }}>
          <thead style={{ position:'sticky', top:0, background:'var(--bg)', zIndex:1 }}>
            <tr>
              <th style={{ padding:'8px 8px', fontSize:10.5, fontWeight:700, color:'var(--muted)', textTransform:'uppercase', letterSpacing:'.5px', textAlign:'left' }}>Code</th>
              <th style={{ padding:'8px 8px', fontSize:10.5, fontWeight:700, color:'var(--muted)', textTransform:'uppercase', letterSpacing:'.5px', textAlign:'left' }}>Title</th>
              <th style={{ padding:'8px 8px', fontSize:10.5, fontWeight:700, color:'var(--muted)', textTransform:'uppercase', letterSpacing:'.5px', textAlign:'left' }}>Program</th>
              <th style={{ padding:'8px 8px', textAlign:'center', fontSize:10.5, fontWeight:700, color:'var(--muted)', textTransform:'uppercase', letterSpacing:'.5px' }}>Yr</th>
              <th style={{ padding:'8px 8px', textAlign:'center', fontSize:10.5, fontWeight:700, color:'var(--muted)', textTransform:'uppercase', letterSpacing:'.5px' }}>Lec</th>
              <th style={{ padding:'8px 8px', textAlign:'center', fontSize:10.5, fontWeight:700, color:'var(--muted)', textTransform:'uppercase', letterSpacing:'.5px' }}>Lab</th>
              <th style={{ padding:'8px 8px', textAlign:'center', fontSize:10.5, fontWeight:700, color:'var(--muted)', textTransform:'uppercase', letterSpacing:'.5px' }}>Blk</th>
              <th style={{ width:36 }}></th>
            </tr>
          </thead>
          <tbody>
            {displayed.map((c,i) => (
              <EditableRow key={`${c.courseCode}_${c.semester}_${i}`} course={c} invalid={!isValid(c)} lockedProgram={lockedProgram} programs={programs} onEdit={u=>onEdit(c,u)} onRemove={()=>onRemove(c)} />
            ))}
          </tbody>
        </table>
      </div>

      {invalidCount > 0 && (
        <HintBox>
          <span style={{ color:'#EF4444', fontWeight:600 }}>{invalidCount} row{invalidCount!==1?'s':''}</span> with missing data will be skipped on save. Fix them by clicking the row, or remove them.
        </HintBox>
      )}

      <div style={{ display:'flex', gap:8, alignItems:'center' }}>
        <button className="im-primary" onClick={handleSave} disabled={saving||courses.length===0}>
          {saving ? (
            <><svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" style={{animation:'imSpin .8s linear infinite'}}><path d="M21 12a9 9 0 1 1-6.219-8.56"/></svg>Saving…</>
          ) : (
            <><svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><polyline points="20 6 9 17 4 12"/></svg>Import {courses.length} course{courses.length!==1?'s':''}</>
          )}
        </button>
        <button className="im-ghost" onClick={onBack} disabled={saving}>
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><polyline points="15 18 9 12 15 6"/></svg>
          Back
        </button>
      </div>
    </div>
  )
}

/* ─── Main Modal ────────────────────────────────────────────────────────── */
export default function ImportCoursesModal({ onClose, onImported, lockedProgram }) {
  const [step,     setStep]     = useState(1)
  const [sheets,   setSheets]   = useState([])
  const [fileData, setFileData] = useState(null)
  const [parsed,   setParsed]   = useState([])
  const [courses,  setCourses]  = useState([])
  const [ready,    setReady]    = useState(false)

  // Delay backdrop-close activation to prevent accidental closes on mount
  useEffect(() => {
    const t = setTimeout(() => setReady(true), 200)
    return () => clearTimeout(t)
  }, [])

  function handleUploaded(s, b) { setSheets(s); setFileData(b); setStep(2) }
  function handleParsed(p) {
    // Coordinators are locked to their own program — the sheet may contain
    // courses for every program, so only the coordinator's rows go through.
    const rows = lockedProgram ? p.filter(c => c.program === lockedProgram) : p
    setParsed(rows)
    setStep(3)
  }
  function handleBlockConfig(blocksMap) {
    setCourses(parsed.map(c => { const sem=c.semester||'1st Semester'; const key=`${c.program}_${c.yearLevel}_${sem}`; return {...c,blocks:Number(blocksMap[key])||0} }))
    setStep(4)
  }
  function handleEdit(original, updated) {
    setCourses(prev => prev.map(c => c.courseCode===original.courseCode&&c.program===original.program&&c.yearLevel===original.yearLevel ? updated : c))
  }
  function handleRemove(course) {
    setCourses(prev => prev.filter(c => !(c.courseCode===course.courseCode&&c.program===course.program&&c.yearLevel===course.yearLevel)))
  }
  async function handleCommit(rows) {
    const valid   = rows.filter(c => c.courseCode&&c.title&&c.program&&Number(c.blocks)>=1)
    const invalid = rows.filter(c => !(c.courseCode&&c.title&&c.program&&Number(c.blocks)>=1))
    const failed  = invalid.map(c => ({course:c,reason:'Missing required field(s)'}))
    try {
      const res = await commitCourses(valid)
      return {
        saved: res.committed ?? valid.length,
        created: res.created, updated: res.updated, unchanged: res.unchanged,
        failed,
      }
    } catch(err) {
      const reason = err.response?.data?.detail || 'Server error'
      return { saved:0, failed:[...rows.map(c=>({course:c,reason}))] }
    }
  }

  const { department } = useDepartment()
  const deptPrograms = department?.programs?.length
    ? department.programs
    : (department?.code && department.code !== 'CCS' ? [] : DEFAULT_PROGRAMS)
  const stepTitles = ['','Import from Excel','Select Sheet','Configure Sections','Review & Import']

  return (
    <div
      style={{ position:'fixed', inset:0, background:'var(--backdrop)', display:'flex', alignItems:'center', justifyContent:'center', zIndex:1000, backdropFilter:'blur(4px)', animation:'imFadeIn 0.18s ease', padding: 12 }}
      onClick={e => { if (ready && e.target === e.currentTarget) onClose() }}
    >
      <div
        style={{
          background: 'var(--surface)', borderRadius:18, padding:'clamp(16px, 3vw, 26px) clamp(14px, 3vw, 28px)',
          width: step === 4 ? 760 : step === 3 ? 700 : 540, maxWidth:'100%', maxHeight:'92dvh',
          overflowY:'auto', fontFamily:"'Poppins',sans-serif",
          boxShadow:'0 24px 64px rgba(15,23,42,0.24),0 4px 16px rgba(0,0,0,0.12)',
          transition:'width 0.25s cubic-bezier(0.16, 1, 0.3, 1)',
        }}
        onClick={e => e.stopPropagation()}
      >
        {/* Header */}
        <div style={{ display:'flex', justifyContent:'space-between', alignItems:'flex-start', marginBottom:22 }}>
          <div>
            <div style={{ display:'flex', alignItems:'center', gap:10, marginBottom:4 }}>
              <div style={{ width:34, height:34, borderRadius:10, background:'linear-gradient(135deg,var(--meadow-soft),var(--meadow-border))', display:'flex', alignItems:'center', justifyContent:'center', flexShrink:0 }}>
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="var(--meadow)" strokeWidth="2">
                  <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/>
                  <polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/>
                </svg>
              </div>
              <h2 style={{ fontSize:16, fontWeight:700, color:'var(--ink)', margin:0 }}>{stepTitles[step]}</h2>
            </div>
            <p style={{ fontSize:11.5, color:'var(--muted)', margin:0, marginLeft:44 }}>
              Step {step} of 4 · Upload → Sheet → Sections → Review
              {lockedProgram && <span style={{ marginLeft:8, display:'inline-block', padding:'1px 8px', background:'var(--meadow-soft)', color: 'var(--meadow-text)', borderRadius:99, fontSize:10.5, fontWeight:700 }}>Scoped to {lockedProgram}</span>}
            </p>
          </div>
          <button className="im-close" onClick={onClose} aria-label="Close">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
              <line x1="18" y1="6" x2="6" y2="18" />
              <line x1="6" y1="6" x2="18" y2="18" />
            </svg>
          </button>
        </div>

        <Steps current={step} />

        {step===1 && <UploadStep onUploaded={handleUploaded} />}
        {step===2 && <SheetSelectionStep sheets={sheets} fileData={fileData} lockedProgram={lockedProgram} onParsed={handleParsed} onBack={()=>setStep(1)} />}
        {step===3 && <BlockConfigStep courses={parsed} onBack={()=>setStep(2)} onSubmit={handleBlockConfig} />}
        {step===4 && <ReviewStep courses={courses} lockedProgram={lockedProgram} programs={deptPrograms} onBack={()=>setStep(3)} onCommit={handleCommit} onRemove={handleRemove} onEdit={handleEdit} onImported={onImported} />}
      </div>
    </div>
  )
}
import { useState, useEffect } from 'react'
import { useDepartment, emitDepartmentUpdated } from '../../hooks/useDepartment'
import { updateMyDepartment } from '../../services/api'
import ProgramListEditor from '../common/ProgramListEditor'
import MinorPrefixesEditor from '../common/MinorPrefixesEditor'
import { DEFAULT_MINOR_PREFIXES } from '../../utils/departments'
import { compressLogoImage } from '../../utils/compressImage'
import cssLogoImg from '../../assets/CSSlogo.png'
import gcLogoImg from '../../assets/GClogo.png'

function toItems(dept) {
  const codes = Array.isArray(dept?.programs) ? dept.programs : []
  const names = dept?.programNames || {}
  return codes.map(code => ({ code, name: names[code] || code }))
}

export default function DepartmentSettingsCard() {
  const { department } = useDepartment()

  const [name, setName] = useState(department?.name || '')
  const [programItems, setProgramItems] = useState(() => toItems(department))
  const [minorPrefixes, setMinorPrefixes] = useState(() =>
    Array.isArray(department?.minorPrefixes) ? department.minorPrefixes : [...DEFAULT_MINOR_PREFIXES]
  )
  const [logoDataUrl, setLogoDataUrl] = useState(department?.logoDataUrl || null)
  const [saving, setSaving] = useState(false)
  const [saveMsg, setSaveMsg] = useState('')
  const [saveErr, setSaveErr] = useState('')

  useEffect(() => {
    setName(department?.name || '')
    setProgramItems(toItems(department))
    setMinorPrefixes(
      Array.isArray(department?.minorPrefixes) ? department.minorPrefixes : [...DEFAULT_MINOR_PREFIXES]
    )
    setLogoDataUrl(department?.logoDataUrl || null)
  }, [department])

  const defaultSeal = department?.code === 'CCS' ? cssLogoImg : gcLogoImg
  const effectiveSeal = logoDataUrl || defaultSeal

  async function handleLogoUpload(e) {
    const file = e.target.files?.[0]
    if (!file) return
    try {
      const compressed = await compressLogoImage(file, 160)
      setLogoDataUrl(compressed)
      setSaveErr('')
    } catch (err) {
      setSaveErr(err?.message || 'Could not process image.')
    }
  }

  async function handleSaveCover(e) {
    e.preventDefault()
    setSaving(true)
    setSaveErr('')
    setSaveMsg('')
    try {
      const programs = programItems.map(p => p.code)
      const programNames = {}
      programItems.forEach(p => { if (p.code) programNames[p.code] = p.name || p.code })
      const updated = await updateMyDepartment({
        name: name.trim(),
        subtitle: department?.subtitle || 'Academic Scheduling Portal',
        programs,
        programNames,
        minorPrefixes,
        logoDataUrl,
      })
      emitDepartmentUpdated(updated)
      setSaveMsg('Department profile saved.')
      setTimeout(() => setSaveMsg(''), 3000)
    } catch (err) {
      setSaveErr(err?.response?.data?.detail || 'Failed to save department profile.')
    } finally {
      setSaving(false)
    }
  }

  const inputStyle = {
    width: '100%', padding: '9px 11px', borderRadius: 9,
    border: '1.5px solid var(--border)', background: 'var(--bg)',
    color: 'var(--ink)', fontSize: 12.5, fontFamily: 'Inter, sans-serif',
    outline: 'none', boxSizing: 'border-box',
  }
  const labelStyle = {
    display: 'block', fontSize: 11, fontWeight: 700,
    color: 'var(--muted)', textTransform: 'uppercase', letterSpacing: '0.04em',
    marginBottom: 5,
  }

  return (
    <div id="tour-stg-dept" style={{
      background: 'var(--surface)', border: '1.5px solid var(--border)',
      borderRadius: 16, overflow: 'hidden', marginTop: 18,
    }}>
      <div style={{
        padding: '15px 20px', background: 'var(--meadow-soft)',
        borderBottom: '1.5px solid var(--meadow-border)',
        display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap',
      }}>
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <span style={{ fontSize: 14, fontWeight: 700, color: 'var(--ink)', fontFamily: "'Sora', sans-serif" }}>
              Department Profile &amp; Branding
            </span>
            <span style={{
              fontSize: 10.5, fontWeight: 800, padding: '2px 8px', borderRadius: 6,
              background: 'var(--meadow)', color: '#fff', letterSpacing: '0.05em',
            }}>
              {department?.displayCode || department?.code || 'CCS'}
            </span>
          </div>
          <p style={{ fontSize: 11.5, color: 'var(--muted)', margin: '3px 0 0' }}>
            Sets your college&apos;s display name, official seal for PDF/Excel exports, and degree programs.
          </p>
        </div>
      </div>

      <form onSubmit={handleSaveCover} style={{ padding: 20, display: 'flex', flexDirection: 'column', gap: 14 }}>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 240px), 1fr))', gap: 16, alignItems: 'end' }}>
          <div>
            <label style={labelStyle}>Department Full Name</label>
            <input style={inputStyle} value={name} onChange={e => setName(e.target.value)} required />
          </div>
          <div>
            <label style={labelStyle}>College Seal (PDF/Excel Exports)</label>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <img
                src={effectiveSeal}
                alt={`${department?.displayCode || department?.code || 'College'} seal`}
                className="no-theme-filter"
                style={{
                  width: 38, height: 38, borderRadius: '50%', objectFit: 'contain',
                  background: '#fff', padding: 2, border: '1px solid var(--border)', flexShrink: 0,
                }}
              />
              <label style={{
                padding: '7px 12px', borderRadius: 8, border: '1.5px solid var(--border)',
                background: 'var(--bg)', color: 'var(--ink)', fontSize: 11.5, fontWeight: 600,
                cursor: 'pointer', whiteSpace: 'nowrap',
              }}>
                Change Seal
                <input type="file" accept="image/png,image/jpeg,image/webp" onChange={handleLogoUpload} style={{ display: 'none' }} />
              </label>
              {logoDataUrl && (
                <button type="button" onClick={() => setLogoDataUrl(null)} style={{ fontSize: 11.5, color: 'var(--muted)', background: 'none', border: 'none', cursor: 'pointer', fontWeight: 600, whiteSpace: 'nowrap' }}>
                  Reset to Default
                </button>
              )}
            </div>
          </div>
        </div>

        <div>
          <label style={labelStyle}>Degree Programs ({programItems.length})</label>
          <ProgramListEditor items={programItems} onChange={setProgramItems} compact />
        </div>

        <div id="tour-stg-minor-prefixes" style={{ borderRadius: 10, padding: 2 }}>
          <label style={labelStyle}>Minor / External Course Prefixes ({minorPrefixes.length})</label>
          <MinorPrefixesEditor prefixes={minorPrefixes} onChange={setMinorPrefixes} compact />
        </div>

        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}>
          <div style={{ fontSize: 12, fontWeight: 600 }}>
            {saveErr && <span style={{ color: '#DC2626' }}>{saveErr}</span>}
            {saveMsg && <span style={{ color: 'var(--meadow-text)' }}>{saveMsg}</span>}
          </div>
          <button type="submit" disabled={saving} style={{
            padding: '8px 18px', borderRadius: 9, border: 'none',
            background: 'var(--meadow)', color: '#fff', fontSize: 12.5, fontWeight: 700,
            cursor: saving ? 'default' : 'pointer', opacity: saving ? 0.65 : 1,
          }}>
            {saving ? 'Saving…' : 'Save Department Profile'}
          </button>
        </div>
      </form>
    </div>
  )
}

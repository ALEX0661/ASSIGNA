import { ALL_DAYS, SectionSaveBtn } from './fdShared'
import { T, CardHeader } from './FacultyProfileCards'
import ReadinessInfoBadge from '../common/ReadinessInfoBadge'
import { useSchedulingPolicy } from '../../hooks/useSchedulingPolicy'
import { fmtWindowCompact, fmtWindowFull } from '../../utils/workloadRules'

// ─── UnitLoadCard (Synced Auto Caps) ──────────────────────────────────────────
export function UnitLoadCard({ displayUnits, effectiveCap, isOverloaded, loadPct, tierLabel, scheduleUnits, barBg, teachingUnits = displayUnits, deloadUnits = 0, excessUnits = 0, excessInsideUnits = 0, excessOutsideUnits = 0, maxTotal = effectiveCap, prepCount = null }) {
  const { workload } = useSchedulingPolicy()
  const insideAllow = workload.fullTimeInsideExcess
  const winLabel = fmtWindowCompact(workload.regularStart, workload.regularEnd)
  const winFull = fmtWindowFull(workload.regularStart, workload.regularEnd)
  const capRules = [
    { label: 'Part-Time Faculty',     cap: `Max ${workload.partTimeCap} units + ${workload.partTimeBuffer} buffer` },
    { label: 'Full-Time (5+ preps)',  cap: `Regular ${workload.fullTimeTier3Cap} units` },
    { label: 'Full-Time (3-4 preps)', cap: `Regular ${workload.fullTimeTier2Cap} units` },
    { label: 'Full-Time (0-2 preps)', cap: `Regular ${workload.fullTimeTier1Cap} units` },
  ]
  return (
    <div style={{ flex:1, background:T.bg, borderRadius:'16px', border:`1px solid ${T.border}`, overflow:'hidden', boxShadow:'0 4px 20px rgba(0,0,0,0.08)', fontFamily:"'Inter',sans-serif" }}>
      <CardHeader
        title={isOverloaded ? 'Unit Load — Over Max' : 'Unit Load'}
        sub={isOverloaded ? `${displayUnits} units — exceeds max of ${maxTotal}` : excessUnits > 0 ? `${displayUnits} / ${effectiveCap} units · ${excessUnits} excess` : `${displayUnits} / ${effectiveCap} units`}
        info={(
          <ReadinessInfoBadge
            label="About unit load caps"
            title="Unit load caps"
            items={[
              { key: 'regular', label: 'Regular cap', text: `Scales by distinct course preparations: ${workload.fullTimeTier1Cap}u (0–2), ${workload.fullTimeTier2Cap}u (3–4), or ${workload.fullTimeTier3Cap}u (5+) for Full-Time; ${workload.partTimeCap}u + ${workload.partTimeBuffer}u buffer for Part-Time.` },
              { key: 'deload', label: 'Deloading', text: 'Administrative, research, or designation units count toward the regular cap.' },
              { key: 'excess', label: 'Excess rule', text: `Full-Time faculty may hold up to ${insideAllow} excess units inside ${winLabel}; additional excess must be outside ${winLabel}.` },
            ]}
          />
        )}
        right={scheduleUnits !== null ? (
          <span style={{ fontSize:11, color:T.greenDeep, fontWeight:600, display:'flex', alignItems:'center', gap:5, background:T.bg, padding:'3px 10px', borderRadius:'99px', border:`1px solid ${T.greenBorder}` }}>
            <span style={{ width:6, height:6, borderRadius:'50%', background:T.green }}/>
            Live
          </span>
        ) : undefined}
      />

      {/* Body */}
      <div style={{ padding:'24px 20px', display:'flex', flexDirection:'column', gap:20 }}>
        {/* Number Display */}
        <div style={{ display:'flex', alignItems:'flex-end', justifyContent:'space-between' }}>
          <div style={{ display:'flex', alignItems:'baseline', gap:6 }}>
            <span style={{ fontSize:36, fontWeight:800, color:isOverloaded?T.danger:T.textMain, lineHeight:1, fontFamily:"'Sora',sans-serif" }}>{displayUnits}</span>
            <span style={{ fontSize:14, color:T.textMuted, fontWeight:500 }}>/ {effectiveCap} <span style={{ fontSize: 12 }}>units</span></span>
          </div>
          {isOverloaded
            ? <span style={{ fontSize:11, fontWeight:700, padding:'4px 10px', borderRadius:'6px', background:T.dangerSoft, color:T.danger }}>Over Max</span>
            : excessUnits > 0
              ? <span style={{ fontSize:11, fontWeight:700, padding:'4px 10px', borderRadius:'6px', background:'rgba(245, 158, 11, 0.12)', color:'#B45309' }}>Excess +{excessUnits}</span>
              : <span style={{ fontSize:11, fontWeight:700, padding:'4px 10px', borderRadius:'6px', background:T.greenSoft, color:T.greenDeep }}>{Math.round(loadPct)}%</span>
          }
        </div>
        
        {/* Progress Bar */}
        <div>
          <div style={{ height:6, borderRadius:99, background:T.borderLight, overflow:'hidden', marginBottom: 8 }}>
            <div style={{ height:'100%', borderRadius:99, transition:'width 0.5s ease', width:`${Math.min(loadPct, 100)}%`, background: isOverloaded ? T.danger : T.green }}/>
          </div>
          <div style={{ fontSize:12, color:T.textMuted, fontWeight:500 }}>{tierLabel}</div>
        </div>

        {/* Breakdown: teaching + deloading, and where excess must go */}
        {(deloadUnits > 0 || excessUnits > 0 || prepCount !== null) && (
          <div style={{ display:'flex', flexDirection:'column', gap:6, fontSize:12, color:T.textMid }}>
            {(deloadUnits > 0 || excessUnits > 0) && <div style={{ display:'flex', justifyContent:'space-between' }}><span>Teaching</span><strong>{teachingUnits}</strong></div>}
            {prepCount !== null && <div style={{ display:'flex', justifyContent:'space-between' }}><span>Preparations</span><strong>{prepCount}</strong></div>}
            {deloadUnits > 0 && <div style={{ display:'flex', justifyContent:'space-between' }}><span>Deloading</span><strong>{deloadUnits}</strong></div>}
            {excessUnits > 0 && (excessInsideUnits + excessOutsideUnits) > 0 ? (
              <>
                <div style={{ display:'flex', justifyContent:'space-between', color:'#B45309' }}>
                  <span>Excess</span><strong>{excessUnits}</strong>
                </div>
                <div style={{ display:'flex', justifyContent:'space-between', color:'#B45309', paddingLeft:12, fontSize:11.5 }}>
                  <span>Outside {winFull}</span><strong>{excessOutsideUnits}</strong>
                </div>
                <div style={{ display:'flex', justifyContent:'space-between', paddingLeft:12, fontSize:11.5, color: excessInsideUnits > insideAllow ? T.danger : '#B45309' }}>
                  <span>Inside {winFull} (max {insideAllow})</span>
                  <strong>
                    {excessInsideUnits}
                    {excessInsideUnits > insideAllow && ` · ${Math.round((excessInsideUnits - insideAllow) * 100) / 100} over`}
                  </strong>
                </div>
              </>
            ) : excessUnits > 0 && (
              <div style={{ display:'flex', justifyContent:'space-between', color:'#B45309' }}>
                <span>Excess</span><strong>{excessUnits}</strong>
              </div>
            )}
          </div>
        )}

        {/* Auto Cap Rules */}
        <div style={{ marginTop: 4, paddingTop: 20, borderTop: `1px solid ${T.borderLight}` }}>
          <div style={{ fontSize:11, fontWeight:700, color:T.textLight, textTransform:'uppercase', letterSpacing:'0.05em', marginBottom:12 }}>
            Auto Cap Limits
          </div>
          <div style={{ display:'flex', flexDirection:'column', gap:10 }}>
            {capRules.map(r => (
              <div key={r.label} style={{ display:'flex', justifyContent:'space-between', alignItems:'center' }}>
                <span style={{ fontSize:12, color:T.textMid, fontWeight: 500 }}>{r.label}</span>
                <span style={{ fontSize:12, fontWeight:600, color:T.green }}>{r.cap}</span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  )
}

// ─── DeloadingCard ────────────────────────────────────────────────────────────
// Manual non-teaching units (designation, research, admin work). They count
// against the faculty's load, so the scheduler leaves room for them.
const DELOAD_SUGGESTIONS = ['Program Chair', 'Assistant Dean', 'Research', 'Extension', 'Administrative Work', 'Committee']

export function DeloadingCard({ items, setItems, changed, saving, saved, error, onSave }) {
  const list  = items || []
  const total = list.reduce((n, d) => n + Math.max(0, Number(d.units) || 0), 0)
  const update = (i, patch) => setItems(list.map((d, k) => k === i ? { ...d, ...patch } : d))
  const remove = i => setItems(list.filter((_, k) => k !== i))
  const add    = () => setItems([...list, { label: '', units: 0 }])

  const field = { padding:'9px 12px', borderRadius:9, border:`1.5px solid ${T.border}`, background:T.bg, color:T.textMain, fontSize:13, fontFamily:"'Inter',sans-serif", outline:'none', boxSizing:'border-box' }

  return (
    <div style={{ background:T.bg, borderRadius:'16px', border:`1px solid ${T.border}`, overflow:'hidden', boxShadow:'0 4px 20px rgba(0,0,0,0.08)', fontFamily:"'Inter',sans-serif" }}>
      <CardHeader
        title="Deloading and Designations"
        sub="Non-teaching units that count against this faculty's load"
        info={(
          <ReadinessInfoBadge
            label="About deloading"
            title="Deloading & Designations"
          >
            Non-teaching units (Program Chair, Research, Admin, Committee) count against the regular unit cap so the scheduler automatically leaves room for them.
          </ReadinessInfoBadge>
        )}
        right={<span style={{ fontSize:12, fontWeight:700, color:T.green }}>{total} units</span>}
      />
      <div style={{ padding:'20px', display:'flex', flexDirection:'column', gap:12 }}>
        <datalist id="deload-suggestions">
          {DELOAD_SUGGESTIONS.map(x => <option key={x} value={x} />)}
        </datalist>

        {list.length === 0 && (
          <div style={{ fontSize:12.5, color:T.textMuted }}>No deloading added. Add a designation or other assignment if this faculty has one.</div>
        )}

        {list.map((d, i) => (
          <div key={i} style={{ display:'flex', gap:10, alignItems:'center' }}>
            <input list="deload-suggestions" value={d.label || ''} onChange={e => update(i, { label: e.target.value })}
              placeholder="Designation or assignment" style={{ ...field, flex:1, minWidth:0 }} />
            <input type="number" min="0" step="0.5" value={d.units ?? 0} onChange={e => update(i, { units: e.target.value === '' ? '' : Number(e.target.value) })}
              style={{ ...field, width:84 }} />
            <span style={{ fontSize:12, color:T.textMuted }}>units</span>
            <button type="button" onClick={() => remove(i)} title="Remove"
              style={{ width:30, height:30, borderRadius:8, border:'1px solid rgba(239, 68, 68, 0.25)', background:T.dangerSoft, color:T.danger, cursor:'pointer', padding:0, fontSize:16, lineHeight:1 }}>×</button>
          </div>
        ))}

        <div style={{ display:'flex', alignItems:'center', gap:10, marginTop:4 }}>
          <button type="button" onClick={add}
            style={{ padding:'8px 14px', borderRadius:9, border:`1.5px dashed ${T.greenBorder}`, background:'transparent', color:T.green, fontSize:12.5, fontWeight:600, cursor:'pointer', fontFamily:"'Inter',sans-serif" }}>
            + Add deloading
          </button>
          <div style={{ flex:1 }} />
          {error && <span style={{ fontSize:12, color:T.danger }}>{error}</span>}
          {saved && !changed && <span style={{ fontSize:12, color:T.green, fontWeight:600 }}>Saved</span>}
          <button type="button" onClick={onSave} disabled={!changed || saving}
            style={{ padding:'8px 18px', borderRadius:9, border:'none', background: changed ? T.green : T.borderLight, color: changed ? '#fff' : T.textLight, fontSize:12.5, fontWeight:700, cursor: changed && !saving ? 'pointer' : 'default', fontFamily:"'Inter',sans-serif", opacity: saving ? 0.7 : 1 }}>
            {saving ? 'Saving…' : 'Save deloading'}
          </button>
        </div>
      </div>
    </div>
  )
}

// ─── SchedulePrefsCard ────────────────────────────────────────────────────────
// ── Time options: 6:00 AM → 9:30 PM in 30-min steps, formatted as 12h AM/PM ──
const TIME_OPTIONS = (() => {
  const opts = []
  for (let h = 6; h <= 21.5; h += 0.5) {
    const hh   = Math.floor(h)
    const mm   = h % 1 === 0.5 ? '30' : '00'
    const ampm = hh >= 12 ? 'PM' : 'AM'
    const disp = hh > 12 ? hh - 12 : (hh === 0 ? 12 : hh)
    opts.push({ value: h, label: `${disp}:${mm} ${ampm}` })
  }
  return opts
})()

export function SchedulePrefsCard({ form, setForm, isNew, prefsChanged, prefSaving, prefSaved, prefError, onSavePrefs }) {
  const dayTimes = form.preferredDayTimes || {}
  const toggleDay = day => setForm(f => {
    const exists = f.preferredDays.includes(day)
    const nextDays = exists ? f.preferredDays.filter(d => d !== day) : [...f.preferredDays, day]
    const nextMap = { ...(f.preferredDayTimes || {}) }
    if (exists) delete nextMap[day]
    return { ...f, preferredDays: nextDays, preferredDayTimes: nextMap }
  })
  const setDayTime = (day, field, val) => setForm(f => {
    const cur = f.preferredDayTimes?.[day] || { start: f.preferredTimeStart ?? 7, end: f.preferredTimeEnd ?? 21 }
    const next = { ...cur, [field]: Number(val) }
    return { ...f, preferredDayTimes: { ...(f.preferredDayTimes || {}), [day]: next } }
  })
  const clearDayTime = day => setForm(f => {
    const nextMap = { ...(f.preferredDayTimes || {}) }
    delete nextMap[day]
    return { ...f, preferredDayTimes: nextMap }
  })
  const selectedDaysOrdered = ALL_DAYS.filter(d => (form.preferredDays || []).includes(d))

  return (
    <div style={{ background:T.bg, borderRadius:'16px', border:`1px solid ${T.border}`, overflow:'hidden', boxShadow:'0 4px 20px rgba(0,0,0,0.08)', fontFamily:"'Inter',sans-serif" }}>
      <CardHeader
        title="Schedule Preferences"
        sub="Set preferred teaching days and default or per-day hours"
        info={(
          <ReadinessInfoBadge
            label="About schedule preferences"
            title="Schedule Preferences"
          >
            Preferred days and time windows guide placement for Part-Time faculty. Custom per-day windows override the default start and end hours.
          </ReadinessInfoBadge>
        )}
        right={!isNew && (prefsChanged||prefSaving||prefSaved) ? <SectionSaveBtn saving={prefSaving} saved={prefSaved} onClick={onSavePrefs}/> : undefined}
      />

      <div style={{ padding:'20px 18px', display:'flex', gap:20, flexWrap:'wrap', alignItems:'flex-start' }}>

        {/* Days — takes most of the space */}
        <div style={{ flex:'1 1 260px', minWidth:0 }}>
          <div style={{ fontSize:11, fontWeight:700, color:T.textMuted, textTransform:'uppercase', letterSpacing:'.6px', marginBottom:10 }}>
            Preferred Teaching Days
          </div>
          <div style={{ display:'flex', gap:8, flexWrap:'wrap' }}>
            {ALL_DAYS.map(day => {
              const active = form.preferredDays.includes(day)
              return (
                <button key={day} type="button" onClick={() => toggleDay(day)} style={{
                  padding:'7px 18px', fontSize:12.5, borderRadius:'99px', fontFamily:"'Inter',sans-serif",
                  background:active ? T.green : T.bgAlt,
                  color: active ? '#fff' : T.textMuted,
                  border:active ? `1.5px solid transparent` : `1.5px solid ${T.border}`,
                  cursor:'pointer', fontWeight:active ? 700 : 500,
                  transition:'all 0.15s',
                  boxShadow: active ? '0 2px 8px rgba(0,0,0,0.28)' : 'none',
                }}>
                  {day.slice(0,3)}
                </button>
              )
            })}
          </div>
          <div style={{ marginTop:8, fontSize:11.5, color:T.textLight }}>
            {form.preferredDays.length === 0
              ? 'No days selected'
              : `${form.preferredDays.length} day${form.preferredDays.length !== 1 ? 's' : ''} selected`}
          </div>
        </div>

        {/* Divider */}
        <div className="hide-mobile" style={{ width:1, background:T.borderLight, alignSelf:'stretch', flexShrink:0, minHeight:60 }}/>

        {/* Default time range */}
        <div style={{ flex:'1 1 240px', display:'flex', gap:14, flexWrap:'wrap', alignItems:'flex-end' }}>
          {[
            { label:'Default Start', key:'preferredTimeStart' },
            { label:'Default End',   key:'preferredTimeEnd'   },
          ].map(({ label, key }) => (
            <div key={key} style={{ display:'flex', flexDirection:'column', gap:6 }}>
              <label style={{ fontSize:11, fontWeight:700, color:T.textMuted, textTransform:'uppercase', letterSpacing:'.6px' }}>
                {label}
              </label>
              <div style={{ position:'relative' }}>
                <select
                  value={form[key]}
                  onChange={e => setForm(f => ({ ...f, [key]: Number(e.target.value) }))}
                  style={{
                    appearance:'none',
                    padding:'9px 36px 9px 14px',
                    borderRadius:'8px',
                    border:`1.5px solid ${T.border}`,
                    fontSize:13, fontWeight:600,
                    fontFamily:"'Inter',sans-serif",
                    background:T.bg, color:T.textMain,
                    cursor:'pointer', outline:'none',
                    width:130,
                    transition:'border-color .15s',
                  }}
                  onFocus={e => e.target.style.borderColor = T.green}
                  onBlur={e => e.target.style.borderColor = T.border}
                >
                  {TIME_OPTIONS.map(opt => (
                    <option key={opt.value} value={opt.value}>{opt.label}</option>
                  ))}
                </select>
                <div style={{ position:'absolute', right:11, top:'50%', transform:'translateY(-50%)', pointerEvents:'none', color:T.green }}>
                  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round"><polyline points="6 9 12 15 18 9"/></svg>
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Per-day custom time overrides */}
      {selectedDaysOrdered.length > 0 && (
        <div style={{ padding:'0 24px 20px', borderTop:`1px solid ${T.borderLight}`, paddingTop:16 }}>
          <div style={{ display:'flex', alignItems:'center', justifyContent:'space-between', marginBottom:10, flexWrap:'wrap', gap:8 }}>
            <div>
              <div style={{ fontSize:11, fontWeight:700, color:T.textMuted, textTransform:'uppercase', letterSpacing:'.6px' }}>
                Per-Day Availability Hours (Optional)
              </div>
              <div style={{ fontSize:11.5, color:T.textLight, marginTop:2 }}>
                Override the default window on specific days (e.g., evening on weekdays, morning on Saturday).
              </div>
            </div>
            {Object.keys(dayTimes).length > 0 && (
              <button type="button" onClick={() => setForm(f => ({ ...f, preferredDayTimes: {} }))} style={{ fontSize:11.5, fontWeight:600, color:T.textMuted, background:'none', border:`1px solid ${T.border}`, borderRadius:7, padding:'4px 10px', cursor:'pointer' }}>
                Reset all to default
              </button>
            )}
          </div>
          <div style={{ display:'grid', gridTemplateColumns:'repeat(auto-fill, minmax(min(100%, 240px), 1fr))', gap:10 }}>
            {selectedDaysOrdered.map(day => {
              const custom = dayTimes[day]
              const startVal = custom ? custom.start : (form.preferredTimeStart ?? 7)
              const endVal   = custom ? custom.end   : (form.preferredTimeEnd ?? 21)
              return (
                <div key={day} style={{
                  display:'flex', alignItems:'center', gap:8, padding:'8px 12px', borderRadius:10,
                  background: custom ? T.greenSoft : T.bgAlt,
                  border: `1px solid ${custom ? T.greenBorder : T.border}`,
                }}>
                  <span style={{ fontSize:12, fontWeight:700, color: custom ? 'var(--meadow-text)' : T.textMain, minWidth:36 }}>{day.slice(0,3)}</span>
                  <select
                    aria-label={`${day} start time`}
                    value={startVal}
                    onChange={e => setDayTime(day, 'start', e.target.value)}
                    style={{ flex:1, padding:'5px 8px', borderRadius:6, border:`1px solid ${T.border}`, fontSize:11.5, fontWeight:600, background:T.bg, color:T.textMain }}
                  >
                    {TIME_OPTIONS.filter(o => o.value < endVal).map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
                  </select>
                  <span style={{ fontSize:11, color:T.textLight }}>–</span>
                  <select
                    aria-label={`${day} end time`}
                    value={endVal}
                    onChange={e => setDayTime(day, 'end', e.target.value)}
                    style={{ flex:1, padding:'5px 8px', borderRadius:6, border:`1px solid ${T.border}`, fontSize:11.5, fontWeight:600, background:T.bg, color:T.textMain }}
                  >
                    {TIME_OPTIONS.filter(o => o.value > startVal).map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
                  </select>
                  {custom && (
                    <button type="button" onClick={() => clearDayTime(day)} title="Use default hours" style={{ padding:'2px 6px', borderRadius:6, border:'none', background:'transparent', color:T.textMuted, fontSize:13, fontWeight:700, cursor:'pointer' }}>×</button>
                  )}
                </div>
              )
            })}
          </div>
        </div>
      )}

      {prefError && !isNew && (
        <div style={{ margin:'0 24px 20px', padding:'10px 14px', borderRadius:'8px', background:T.dangerSoft, border:'1px solid #FECACA', display:'flex', gap:8, alignItems:'center' }}>
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke={T.danger} strokeWidth="2"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/></svg>
          <span style={{ fontSize:12, color:T.danger, fontWeight:500 }}>{prefError}</span>
        </div>
      )}
    </div>
  )
}

import { useState, useEffect, useLayoutEffect, useRef } from 'react'
import { createPortal } from 'react-dom'
import {
  fmtHour12,
  resolveCandidate,
  roomStyle,
  CAT_BADGE_COLORS,
  catName,
  dayShort,
  AUTO_CAT_DEFAULT,
  describeAutoOverride,
  autoOptionError,
  deanRuleNotes,
} from './manualPlacementHelpers'
import { getLunchWindow, fmtWindowFull } from '../../utils/workloadRules'

const fmtLunchWindow = () => {
  const lw = getLunchWindow()
  return fmtWindowFull(lw.start, lw.end)
}

/* ─────────────────────────── tiny UI pieces ─────────────────────────── */

export function Chip({ active, onClick, children, count }) {
  return (
    <button
      type="button"
      onClick={onClick}
      style={{
        padding: '5px 10px',
        borderRadius: 999,
        fontSize: 11.5,
        fontWeight: 700,
        cursor: 'pointer',
        whiteSpace: 'nowrap',
        border: `1px solid ${active ? 'var(--meadow)' : 'var(--border)'}`,
        background: active ? 'var(--meadow-soft)' : 'var(--surface)',
        color: active ? 'var(--meadow-text)' : 'var(--muted)',
        display: 'inline-flex',
        alignItems: 'center',
        gap: 5,
      }}
    >
      {children}
      {count != null && (
        <span style={{ fontSize: 10, opacity: 0.75, fontWeight: 800 }}>{count}</span>
      )}
    </button>
  )
}

export function FilterLabel({ children }) {
  return (
    <div style={{ fontSize: 10, fontWeight: 800, letterSpacing: '.6px', textTransform: 'uppercase', color: 'var(--muted)', marginBottom: 5 }}>
      {children}
    </div>
  )
}

export const btnBase = {
  padding: '9px 16px',
  borderRadius: 9,
  fontSize: 12.5,
  fontWeight: 700,
  cursor: 'pointer',
  fontFamily: 'inherit',
}

export function IconBtn({ title, onClick, active, disabled, children }) {
  return (
    <button
      type="button"
      title={title}
      aria-label={title}
      onClick={onClick}
      disabled={disabled}
      style={{
        width: 28, height: 28, borderRadius: 8, padding: 0, flexShrink: 0,
        display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
        border: `1px solid ${active ? 'var(--meadow)' : 'var(--border)'}`,
        background: active ? 'var(--meadow-soft)' : 'var(--surface)',
        color: active ? 'var(--meadow-text)' : 'var(--muted)',
        cursor: disabled ? 'not-allowed' : 'pointer', opacity: disabled ? 0.45 : 1,
      }}
    >
      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">{children}</svg>
    </button>
  )
}

/* Small "i" badge. Click, hover or focus opens a short note on what each choice does.
   Portal + fixed position so it is never clipped by the scrolling options panel. */
export function InfoBadge({ title, intro, items = [] }) {
  const [pos, setPos] = useState(null)
  const btn = useRef(null)
  const open = () => {
    const r = btn.current?.getBoundingClientRect()
    if (!r) return
    const w = 270
    setPos({ left: Math.max(8, Math.min(r.left - 8, window.innerWidth - w - 8)), top: r.bottom + 6, w })
  }
  const close = () => setPos(null)
  useEffect(() => {
    if (!pos) return
    const onKey = e => { if (e.key === 'Escape') close() }
    const onDown = e => { if (btn.current && !btn.current.contains(e.target)) close() }
    window.addEventListener('keydown', onKey)
    window.addEventListener('mousedown', onDown)
    window.addEventListener('scroll', close, true)
    window.addEventListener('resize', close)
    return () => {
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('mousedown', onDown)
      window.removeEventListener('scroll', close, true)
      window.removeEventListener('resize', close)
    }
  }, [pos])
  return (
    <>
      <button
        ref={btn}
        type="button"
        aria-label={`About: ${title}`}
        aria-expanded={!!pos}
        onClick={() => (pos ? close() : open())}
        onMouseEnter={open}
        onMouseLeave={close}
        onFocus={open}
        onBlur={close}
        style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', width: 15, height: 15, marginLeft: 6, padding: 0, borderRadius: 999, border: '1px solid var(--border)', background: 'var(--hover)', color: 'var(--muted)', fontFamily: 'inherit', fontSize: 10, fontWeight: 800, lineHeight: 1, cursor: 'help', verticalAlign: 'middle' }}
      >
        i
      </button>
      {pos && createPortal(
        <div role="tooltip" style={{ position: 'fixed', left: pos.left, top: pos.top, width: pos.w, zIndex: 100000, padding: '10px 12px', borderRadius: 10, background: 'var(--surface)', border: '1px solid var(--border)', boxShadow: '0 8px 24px rgba(0,0,0,.18)', color: 'var(--ink)', fontSize: 11.5, lineHeight: 1.45, fontWeight: 500, pointerEvents: 'none' }}>
          <div style={{ fontWeight: 800, fontSize: 12, marginBottom: intro || items.length ? 4 : 0 }}>{title}</div>
          {intro && <div style={{ color: 'var(--muted)', marginBottom: items.length ? 6 : 0 }}>{intro}</div>}
          {items.map(([k, v]) => (
            <div key={k} style={{ marginTop: 3 }}><strong>{k}:</strong> <span style={{ color: 'var(--muted)' }}>{v}</span></div>
          ))}
        </div>,
        document.body,
      )}
    </>
  )
}

export function AutoSeg({ value, options, onChange, label }) {
  return (
    <div role="group" aria-label={label} style={{ display: 'inline-flex', padding: 3, gap: 2, borderRadius: 9, background: 'var(--hover)', border: '1px solid var(--border)', flexWrap: 'wrap' }}>
      {options.map(o => (
        <button
          key={String(o.v)}
          type="button"
          aria-pressed={value === o.v}
          onClick={() => onChange(o.v)}
          style={{
            padding: '5px 10px', borderRadius: 6, border: 'none', cursor: 'pointer', fontFamily: 'inherit', fontSize: 11.5, fontWeight: 700,
            background: value === o.v ? 'var(--surface)' : 'transparent',
            color: value === o.v ? 'var(--meadow-text)' : 'var(--muted)',
            boxShadow: value === o.v ? '0 1px 3px rgba(0,0,0,.14)' : 'none',
          }}
        >
          {o.l}
        </button>
      ))}
    </div>
  )
}

export function RuleNote({ text }) {
  if (!text) return null
  return <span style={{ fontWeight: 500, color: 'var(--muted)' }}> · Dean's rule: {text}</span>
}

export function AutoCatEditor({ catKey, count, policyText, value, onChange, days, startHour, endHour, selectStyle, canMerge, mergeMode, onMergeChange, mergeLocked, rule }) {
  const e = value || AUTO_CAT_DEFAULT
  const set = patch => onChange({ ...e, ...patch })
  const err = autoOptionError(e)
  const changed = describeAutoOverride(e).length > 0 || mergeMode === true || mergeMode === false
  const halfHours = []
  for (let h = startHour; h < endHour; h += 0.5) halfHours.push(h)
  const label = { fontSize: 12, fontWeight: 800, color: 'var(--ink)', marginBottom: 6 }
  return (
    <div style={{ padding: 14, borderRadius: 12, border: `1px solid ${changed ? 'var(--meadow)' : 'var(--border)'}`, background: changed ? 'var(--meadow-soft)' : 'var(--bg)', display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 10 }}>
        <div style={{ minWidth: 0 }}>
          <div style={{ fontSize: 13.5, fontWeight: 800 }}>
            {catName(catKey)} <span style={{ fontWeight: 600, color: 'var(--muted)' }}>· {count} class{count === 1 ? '' : 'es'}</span>
          </div>
          {policyText && (
            <div title={policyText} style={{ fontSize: 11.5, color: 'var(--muted)', fontWeight: 500, marginTop: 3, lineHeight: 1.45, display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>
              Dean's rules: {policyText}
            </div>
          )}
        </div>
        {changed && (
          <button type="button" onClick={() => { onChange(null); if (canMerge) onMergeChange(null) }} style={{ background: 'none', border: 'none', padding: 0, cursor: 'pointer', fontFamily: 'inherit', fontSize: 11.5, fontWeight: 700, color: 'var(--meadow-text)', whiteSpace: 'nowrap' }}>
            Use the dean's rules
          </button>
        )}
      </div>

      {canMerge && (
        <div>
          <div style={label}>Combine Block A + B<RuleNote text={rule?.merge} /><InfoBadge title="Combine Block A + B" intro="Merging classes, like GEC lectures shared by two blocks." items={[['Rules','follows the dean\'s settings.'],['Merge','blocks are paired as A+B, C+D. Each pair is one class, same days, time and room, and is never placed as two separate classes (the same as Blocks must merge).'],['Split','each block is placed on its own.'],['Note','lectures only. Labs and practicum are not changed.']]} /></div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            <div style={{ opacity: mergeLocked ? 0.5 : 1, pointerEvents: mergeLocked ? 'none' : 'auto' }}>
              <AutoSeg label="Combine blocks" value={mergeMode ?? null} onChange={onMergeChange} options={[{ v: null, l: 'Rules' }, { v: true, l: 'Merge' }, { v: false, l: 'Split' }]} />
            </div>
            <span style={{ fontSize: 11.5, color: 'var(--muted)', fontWeight: 500, flex: 1, minWidth: 160, lineHeight: 1.4 }}>
              {mergeLocked
                ? 'Some lecture blocks here are pinned. Unpin them to change this.'
                : mergeMode === true
                  ? 'Blocks pair up as A+B, C+D. Each pair is one class and is never placed separately.'
                  : mergeMode === false
                    ? 'Each block is placed on its own.'
                    : 'Follows the dean\'s settings.'}
            </span>
          </div>
        </div>
      )}

      <div>
        <div style={label}>Days <RuleNote text={rule?.days} /><InfoBadge title="Days" intro="Which days this class may use." items={[['None picked', 'uses the day patterns from the dean\'s settings.'], ['Days picked', 'only those days are tried. Long block on other days is switched off unless you set it below.']]} /></div>
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          {days.map(d => (
            <Chip key={d} active={e.days.includes(d)} onClick={() => set({ days: e.days.includes(d) ? e.days.filter(x => x !== d) : [...e.days, d] })}>
              {dayShort(d)}
            </Chip>
          ))}
        </div>
      </div>

      <div>
        <div style={label}>Time of day<RuleNote text={rule?.time} /><InfoBadge title="Time of day" intro="The part of the day to place this class in." items={[['Rules', 'uses the dean\'s settings.'], ['Any', 'no time window.'], ['Morning / Afternoon', 'favours that half of the day.'], ['Custom', 'you set the earliest and latest start.'], ['Prefer / Only', 'Prefer ranks the window first but can use other times. Only never goes outside it, so the class may stay unplaced.']]} /></div>
        <AutoSeg
          label="Time of day"
          value={e.timeOfDay}
          onChange={v => set({ timeOfDay: v })}
          options={[{ v: '', l: 'Rules' }, { v: 'any', l: 'Any' }, { v: 'morning', l: 'Morning' }, { v: 'afternoon', l: 'Afternoon' }, { v: 'custom', l: 'Custom' }]}
        />
        {(e.timeOfDay === 'morning' || e.timeOfDay === 'afternoon' || e.timeOfDay === 'custom') && (
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', marginTop: 10 }}>
            <AutoSeg label="How strict" value={e.timeStrength} onChange={v => set({ timeStrength: v })} options={[{ v: 'prefer', l: 'Prefer' }, { v: 'only', l: 'Only' }]} />
            <span style={{ fontSize: 11.5, color: 'var(--muted)', fontWeight: 500, flex: 1, minWidth: 160, lineHeight: 1.4 }}>
              {e.timeStrength === 'only' ? 'Never outside this window. A class may stay unplaced.' : 'Ranks this window first, but can use other times.'}
            </span>
          </div>
        )}
        {e.timeOfDay === 'custom' && (
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginTop: 10 }}>
            <span style={{ fontSize: 12, fontWeight: 700 }}>Start between</span>
            <select aria-label="Earliest start" value={e.timeFrom} onChange={ev => set({ timeFrom: parseFloat(ev.target.value) })} style={{ ...selectStyle, width: 'auto', minWidth: 110, borderColor: err ? '#DC2626' : undefined }}>
              {halfHours.map(h => <option key={h} value={h}>{fmtHour12(h)}</option>)}
            </select>
            <span style={{ fontSize: 12, fontWeight: 700 }}>and</span>
            <select aria-label="Latest start" value={e.timeTo} onChange={ev => set({ timeTo: parseFloat(ev.target.value) })} style={{ ...selectStyle, width: 'auto', minWidth: 110, borderColor: err ? '#DC2626' : undefined }}>
              {[...halfHours.slice(1), endHour].map(h => <option key={h} value={h}>{fmtHour12(h)}</option>)}
            </select>
          </div>
        )}
        {err && <div role="alert" style={{ fontSize: 11.5, fontWeight: 700, color: '#DC2626', marginTop: 6 }}>{err}</div>}
      </div>

      <div style={{ display: 'flex', gap: 22, flexWrap: 'wrap' }}>
        <div>
          <div style={label}>Start times<RuleNote text={rule?.start} /><InfoBadge title="Start times" intro="Which start times a class may use." items={[['Rules', 'only the start times in the dean\'s settings, such as a bell schedule.'], ['Any 30-min slot', 'a class may start at every 30-minute mark inside opening hours.']]} /></div>
          <AutoSeg label="Start times" value={e.anyStart} onChange={v => set({ anyStart: v })} options={[{ v: false, l: 'Rules' }, { v: true, l: 'Any 30-min slot' }]} />
        </div>
        <div>
          <div style={label}>Spread over the week<RuleNote text={rule?.spread} /><InfoBadge title="Spread over the week" intro="How a section's classes are distributed across days." items={[['Rules', 'follows the dean\'s settings.'], ['On', 'tries to spread classes evenly across the allowed days or patterns.'], ['Off', 'classes may bunch up on the same days.']]} /></div>
          <AutoSeg label="Spread" value={e.spread} onChange={v => set({ spread: v })} options={[{ v: null, l: 'Rules' }, { v: true, l: 'On' }, { v: false, l: 'Off' }]} />
        </div>
        <div>
          <div style={label}>Long block on other days<RuleNote text={rule?.relax} /><InfoBadge title="Long block on other days" intro="What to do when the normal day patterns cannot fit the class." items={[['Rules', 'follows the dean\'s settings (Bend the patterns).'], ['Allow', 'the class may be placed as one long block on another active day.'], ['Off', 'normal patterns only. The class may stay unplaced.'], ['Note', 'only affects groups that use weekly patterns.']]} /></div>
          <AutoSeg label="Relax" value={e.relax} onChange={v => set({ relax: v })} options={[{ v: null, l: 'Rules' }, { v: true, l: 'Allow' }, { v: false, l: 'Off' }]} />
        </div>
      </div>

      {catKey === 'PE' && (
        <div>
          <div style={label}>Start or end of the day<RuleNote text={rule?.edge} /><InfoBadge title="Start or end of the day" intro="PE classes are normally put right before or right after the section's other classes, or first thing on a free day." items={[['Rules','follows the dean\'s settings (a preference, so other times can still be used).'],['Strict','only the start or end of the section\'s day. A class may stay unplaced.'],['Flexible','any free time. The start or end of the day is not favoured.']]} /></div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            <AutoSeg label="Start or end of the day" value={e.peEdge} onChange={v => set({ peEdge: v })} options={[{ v: null, l: 'Rules' }, { v: 'strict', l: 'Strict' }, { v: 'flexible', l: 'Flexible' }]} />
            <span style={{ fontSize: 11.5, color: 'var(--muted)', fontWeight: 500, flex: 1, minWidth: 160, lineHeight: 1.4 }}>
              {e.peEdge === 'strict'
                ? 'Only right before or after the section\'s other classes. A class may stay unplaced.'
                : e.peEdge === 'flexible'
                  ? 'Any free time. The start or end of the day is not favoured.'
                  : 'Follows the dean\'s settings.'}
            </span>
          </div>
        </div>
      )}

      <div>
        <div style={label}>Lunch<RuleNote text={rule?.lunch} /><InfoBadge title="Lunch" intro={`The lunch break, ${fmtLunchWindow()}.`} items={[['Rules', 'follows the dean\'s settings.'], ['Strict', 'no class starts, ends or runs through lunch. A class may stay unplaced.'], ['Flexible', 'lunch is only a preference. A class may cross it to fit.']]} /></div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div>
            <div style={{ fontSize: 12, fontWeight: 700, marginBottom: 6 }}>Lunch ({fmtLunchWindow()})</div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
              <AutoSeg label="Strict lunch" value={e.strictLunch} onChange={v => set({ strictLunch: v })} options={[{ v: null, l: 'Rules' }, { v: true, l: 'Strict' }, { v: false, l: 'Flexible' }]} />
              <span style={{ fontSize: 11.5, color: 'var(--muted)', fontWeight: 500, flex: 1, minWidth: 160, lineHeight: 1.4 }}>
                {e.strictLunch === true
                  ? 'No class starts, ends or runs through lunch. A class may stay unplaced.'
                  : e.strictLunch === false
                    ? 'Lunch is only a preference. A class may cross it to fit.'
                    : 'Follows the dean\'s settings.'}
              </span>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}

/* Small "i" button that opens a plain-language help popover (click, not hover). */
export function Tip({ title, children, width = 300, label = 'More info' }) {
  const [open, setOpen] = useState(false)
  const [shift, setShift] = useState(0)
  const wrap = useRef(null)
  const pop = useRef(null)
  useEffect(() => {
    if (!open) return undefined
    const onDown = e => { if (wrap.current && !wrap.current.contains(e.target)) setOpen(false) }
    const onKey = e => { if (e.key === 'Escape') { e.stopPropagation(); setOpen(false) } }
    document.addEventListener('pointerdown', onDown)
    document.addEventListener('keydown', onKey, true)
    return () => { document.removeEventListener('pointerdown', onDown); document.removeEventListener('keydown', onKey, true) }
  }, [open])
  useLayoutEffect(() => {
    if (!open || !pop.current) return
    const r = pop.current.getBoundingClientRect()
    let x = 0
    if (r.right > window.innerWidth - 12) x = window.innerWidth - 12 - r.right
    if (r.left + x < 12) x = 12 - r.left
    setShift(x)
  }, [open])
  return (
    <span ref={wrap} style={{ position: 'relative', display: 'inline-flex', verticalAlign: 'middle', flexShrink: 0 }}>
      <button
        type="button" aria-label={label} aria-expanded={open}
        onClick={e => { e.stopPropagation(); setOpen(o => !o) }}
        style={{
          width: 18, height: 18, borderRadius: 999, padding: 0, cursor: 'pointer', fontSize: 11, fontWeight: 800, fontFamily: 'inherit', lineHeight: 1,
          display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
          border: `1px solid ${open ? 'var(--meadow)' : 'var(--border)'}`,
          background: open ? 'var(--meadow-soft)' : 'var(--surface)', color: open ? 'var(--meadow-text)' : 'var(--muted)',
        }}
      >i</button>
      {open && (
        <div
          ref={pop} role="dialog" aria-label={title || label} onClick={e => e.stopPropagation()}
          style={{
            position: 'absolute', zIndex: 10050, top: '100%', left: 0, marginTop: 8, width, maxWidth: 'calc(100vw - 24px)', transform: `translateX(${shift}px)`,
            padding: '14px 16px', borderRadius: 12, background: 'var(--surface)', color: 'var(--ink)', border: '1px solid var(--border)',
            boxShadow: '0 16px 40px rgba(0,0,0,.28)', fontSize: 12.5, lineHeight: 1.6, fontWeight: 500, textAlign: 'left', whiteSpace: 'normal',
            display: 'flex', flexDirection: 'column', gap: 8,
          }}
        >
          {title && <div style={{ fontSize: 13.5, fontWeight: 800 }}>{title}</div>}
          <div>{children}</div>
        </div>
      )}
    </span>
  )
}

export function AutoFillModal({
  autoFill,
  setAutoFill,
  filterChips,
  autoCatKeys,
  autoByCat,
  autoTargets,
  autoLabCount,
  autoListOpen,
  setAutoListOpen,
  setFiltersOpen,
  sessionShort,
  autoAdvOpen,
  setAutoAdvOpen,
  autoCustomLines,
  autoAdv,
  setAutoAdv,
  autoPolicyText,
  setAutoCat,
  days,
  timeCfg,
  selectStyle,
  mergeCats,
  mergeModes,
  setMergeMode,
  mergeLockedFor,
  policy,
  autoOptionsInvalid,
  runAutoFill,
  autoCancelRef,
}) {
  if (!autoFill) return null
  return (
    <div style={{ position: 'fixed', inset: 0, zIndex: 10001, background: 'rgba(0,0,0,.45)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }}>
      <div style={{ width: autoFill.phase === 'confirm' ? 580 : autoFill.phase === 'running' ? 500 : 440, maxWidth: '100%', maxHeight: 'calc(100vh - 32px)', display: 'flex', flexDirection: 'column', background: 'var(--surface)', color: 'var(--ink)', border: '1px solid var(--border)', borderRadius: 14, padding: 20, boxShadow: '0 20px 50px rgba(0,0,0,.35)' }}>
        {autoFill.phase === 'confirm' && (
          <>
            <div style={{ fontSize: 16, fontWeight: 800 }}>Auto-fill {autoFill.total} class{autoFill.total === 1 ? '' : 'es'}?</div>

            <div style={{ flex: 1, minHeight: 0, overflowY: 'auto', marginTop: 12, display: 'flex', flexDirection: 'column', gap: 14, paddingRight: 2 }}>
              {/* Which classes */}
              <div style={{ padding: 14, borderRadius: 12, border: '1px solid var(--border)', background: 'var(--bg)', display: 'flex', flexDirection: 'column', gap: 10 }}>
                <div style={{ fontSize: 12, fontWeight: 800 }}>Which classes</div>
                {filterChips.length > 0 ? (
                  <>
                    <div style={{ fontSize: 12.5, color: 'var(--muted)', fontWeight: 600, lineHeight: 1.5 }}>Unpinned classes that match these filters:</div>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                      {filterChips.map(c => (
                        <span key={c.key} style={{ padding: '3px 10px', borderRadius: 999, fontSize: 11.5, fontWeight: 700, background: 'var(--meadow-soft)', color: 'var(--meadow-text)', border: '1px solid var(--meadow-border)' }}>{c.label}</span>
                      ))}
                    </div>
                  </>
                ) : (
                  <div style={{ fontSize: 12.5, color: 'var(--ink)', fontWeight: 600, lineHeight: 1.5 }}>
                    No filters are on, so this covers <strong>every unpinned class</strong>.
                  </div>
                )}
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center' }}>
                  {autoCatKeys.map(k => (
                    <span key={k} style={{ padding: '3px 10px', borderRadius: 6, fontSize: 11.5, fontWeight: 700, background: 'var(--surface)', border: '1px solid var(--border)' }}>
                      {autoByCat[k]} {catName(k)}
                    </span>
                  ))}
                  <span style={{ fontSize: 11.5, color: 'var(--muted)', fontWeight: 600 }}>
                    {autoTargets.length - autoLabCount} lecture{autoTargets.length - autoLabCount === 1 ? '' : 's'} · {autoLabCount} lab{autoLabCount === 1 ? '' : 's'}
                  </span>
                </div>
                <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap', alignItems: 'center' }}>
                  <button type="button" onClick={() => setAutoListOpen(o => !o)} aria-expanded={autoListOpen} style={{ background: 'none', border: 'none', padding: 0, cursor: 'pointer', fontFamily: 'inherit', fontSize: 12, fontWeight: 700, color: 'var(--meadow-text)' }}>
                    {autoListOpen ? 'Hide the list' : `See the ${autoTargets.length} class${autoTargets.length === 1 ? '' : 'es'}`}
                  </button>
                  <button type="button" onClick={() => { setAutoFill(null); setFiltersOpen(true) }} style={{ background: 'none', border: 'none', padding: 0, cursor: 'pointer', fontFamily: 'inherit', fontSize: 12, fontWeight: 700, color: 'var(--meadow-text)' }}>
                    Change filters
                  </button>
                </div>
                {autoListOpen && (
                  <div style={{ maxHeight: 160, overflowY: 'auto', borderTop: '1px solid var(--border)', paddingTop: 8, display: 'flex', flexDirection: 'column', gap: 3 }}>
                    {autoTargets.map(r => (
                      <div key={r.reqId} style={{ fontSize: 12, fontWeight: 700, display: 'flex', gap: 8, justifyContent: 'space-between' }}>
                        <span>{r.courseCode} <span style={{ fontWeight: 500, color: 'var(--muted)' }}>{sessionShort(r)}</span></span>
                        <span style={{ fontWeight: 500, color: 'var(--muted)' }}>{r.program} {r.year}{(r.blocks || []).join('+')}</span>
                      </div>
                    ))}
                  </div>
                )}
                <div style={{ fontSize: 11.5, color: 'var(--muted)', fontWeight: 500 }}>Classes you already pinned are not touched.</div>
              </div>

              {/* Advanced options */}
              <div>
                <button
                  type="button"
                  onClick={() => setAutoAdvOpen(o => !o)}
                  aria-expanded={autoAdvOpen}
                  style={{ background: 'none', border: 'none', padding: 0, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 8, fontFamily: 'inherit', fontSize: 13.5, fontWeight: 800, color: 'var(--ink)' }}
                >
                  <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" style={{ transform: autoAdvOpen ? 'rotate(90deg)' : 'none', transition: 'transform .15s' }}><polyline points="9 6 15 12 9 18" /></svg>
                  Advanced options
                  {(autoCustomLines.length > 0 || autoAdv.outside) && (
                    <span style={{ fontSize: 10.5, fontWeight: 800, padding: '2px 8px', borderRadius: 999, background: 'var(--meadow)', color: '#fff' }}>Customized</span>
                  )}
                </button>
                {!autoAdvOpen && (
                  <div style={{ fontSize: 12, color: 'var(--muted)', fontWeight: 500, marginTop: 4, lineHeight: 1.5 }}>
                    {autoCustomLines.length || autoAdv.outside
                      ? [...autoCustomLines, ...(autoAdv.outside ? ['Slots outside the rules allowed'] : [])].join(' · ')
                      : 'Following the dean\'s placement settings. Open this to change how these classes are scheduled for this run.'}
                  </div>
                )}
                {autoAdvOpen && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 12, marginTop: 10 }}>
                    <div style={{ fontSize: 12, color: 'var(--muted)', fontWeight: 500, lineHeight: 1.5 }}>
                      Change how these classes are scheduled, group by group.
                      This applies to <strong>this auto-fill only</strong> and does not change the dean's settings.
                      Leave something on <strong>Rules</strong> to follow the dean's settings.
                    </div>
                    <label style={{ display: 'flex', gap: 10, alignItems: 'flex-start', cursor: 'pointer', padding: '10px 12px', borderRadius: 10, border: `1px solid ${autoAdv.outside ? '#F59E0B' : 'var(--border)'}`, background: autoAdv.outside ? 'rgba(245,158,11,.1)' : 'var(--bg)' }}>
                      <input type="checkbox" checked={autoAdv.outside} onChange={ev => setAutoAdv(a => ({ ...a, outside: ev.target.checked }))} style={{ width: 16, height: 16, marginTop: 2, accentColor: 'var(--meadow)' }} />
                      <span style={{ fontSize: 12.5, fontWeight: 700 }}>
                        Allow slots outside the rules
                        <span style={{ marginLeft: 8 }}>
                          <Tip title="Outside the rules" width={300}>
                            Normally a class is only placed in a slot the dean's rules allow. If none is free it is reported as not placed.
                            Turn this on to let auto-fill use any day and time as a last resort. Slots that follow the rules are still chosen first.
                          </Tip>
                        </span>
                        <span style={{ display: 'block', fontSize: 11.5, fontWeight: 500, color: 'var(--muted)', marginTop: 2 }}>
                          {autoAdv.outside ? 'On: classes with no rule-following slot may go anywhere free.' : 'Off: classes with no rule-following slot are left for you.'}
                        </span>
                      </span>
                    </label>
                    {autoCatKeys.map(k => (
                      <AutoCatEditor
                        key={k}
                        catKey={k}
                        count={autoByCat[k]}
                        policyText={autoPolicyText[k]}
                        value={autoAdv.byCat[k]}
                        onChange={v => setAutoCat(k, v)}
                        days={days}
                        startHour={Number(timeCfg?.start_time ?? 7)}
                        endHour={Number(timeCfg?.end_time ?? 21)}
                        selectStyle={selectStyle}
                        canMerge={mergeCats.includes(k)}
                        mergeMode={mergeModes[k] ?? null}
                        onMergeChange={v => setMergeMode(k, v)}
                        mergeLocked={mergeLockedFor(k)}
                        rule={deanRuleNotes(policy?.categories?.[k])}
                      />
                    ))}
                  </div>
                )}
              </div>
            </div>

            <div style={{ fontSize: 12, color: 'var(--muted)', fontWeight: 500, marginTop: 12, lineHeight: 1.5 }}>
              Each class goes into the best free slot around what is already pinned and is pinned, so you can still move or unpin it. Undo reverts the whole batch.
            </div>
            {autoOptionsInvalid && (
              <div role="alert" style={{ fontSize: 12, fontWeight: 700, color: '#DC2626', marginTop: 6 }}>Fix the highlighted option in Advanced options to continue.</div>
            )}
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 14 }}>
              <button type="button" onClick={() => setAutoFill(null)} style={{ ...btnBase, padding: '8px 14px', border: '1px solid var(--border)', background: 'var(--bg)', color: 'var(--ink)' }}>
                Cancel
              </button>
              <button
                type="button"
                onClick={runAutoFill}
                disabled={autoOptionsInvalid}
                style={{ ...btnBase, padding: '8px 14px', border: 'none', background: 'var(--meadow)', color: '#fff', opacity: autoOptionsInvalid ? 0.5 : 1, cursor: autoOptionsInvalid ? 'not-allowed' : 'pointer' }}
              >
                Start auto-fill
              </button>
            </div>
          </>
        )}
        {autoFill.phase === 'running' && (() => {
          const cur = autoFill.current
          const st = cur ? autoFill.stages?.[cur.stage] : null
          const left = Math.max(0, autoFill.total - autoFill.done)
          const noSlot = autoFill.failed.length
          const stat = { fontSize: 12, fontWeight: 700, color: 'var(--ink)' }
          return (
            <>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 10 }}>
                <div style={{ fontSize: 16, fontWeight: 800 }}>Placing classes…</div>
                <div style={{ fontSize: 12.5, color: 'var(--muted)', fontWeight: 700 }}>{autoFill.done} of {autoFill.total}</div>
              </div>
              <div style={{ height: 7, borderRadius: 99, background: 'var(--hover)', overflow: 'hidden', marginTop: 10 }}>
                <div style={{ width: `${Math.round((autoFill.done / Math.max(1, autoFill.total)) * 100)}%`, height: '100%', background: 'var(--meadow)', transition: 'width .2s' }} />
              </div>

              {st && (
                <div style={{ marginTop: 14, padding: '10px 12px', borderRadius: 10, border: '1px solid var(--border)', background: 'var(--bg)' }}>
                  <div style={{ fontSize: 10, fontWeight: 800, letterSpacing: '.6px', textTransform: 'uppercase', color: 'var(--muted)' }}>
                    Group {cur.stage + 1} of {autoFill.stages.length} · {st.name} · {cur.inStage} of {st.total}
                  </div>
                  <div style={{ fontSize: 13.5, fontWeight: 800, marginTop: 6 }}>{cur.label}</div>
                  {cur.title && <div style={{ fontSize: 12, color: 'var(--muted)', fontWeight: 500, marginTop: 2, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{cur.title}</div>}
                  <div style={{ fontSize: 12, color: 'var(--muted)', fontWeight: 600, marginTop: 6 }}>Checking free slots and rooms around what is pinned…</div>
                </div>
              )}

              <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap', marginTop: 12 }}>
                <span style={stat}>{autoFill.placed} placed</span>
                <span style={{ ...stat, color: noSlot ? '#B45309' : 'var(--muted)' }}>{noSlot} no free slot</span>
                {autoFill.outsideRules > 0 && <span style={{ ...stat, color: '#B45309' }}>{autoFill.outsideRules} outside the dean's rules</span>}
                <span style={{ ...stat, color: 'var(--muted)' }}>{left} left</span>
              </div>

              {autoFill.log?.length > 0 && (
                <div style={{ marginTop: 12 }}>
                  <div style={{ fontSize: 10, fontWeight: 800, letterSpacing: '.6px', textTransform: 'uppercase', color: 'var(--muted)', marginBottom: 4 }}>Recent</div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                    {autoFill.log.map((en, k) => (
                      <div key={k} style={{ fontSize: 12, lineHeight: 1.4, opacity: k === 0 ? 1 : 0.75 }}>
                        <span style={{ fontWeight: 800, color: en.ok ? 'var(--meadow-text)' : '#B45309' }}>{en.ok ? 'Placed' : 'Skipped'}</span>
                        {' '}<span style={{ fontWeight: 700 }}>{en.label}</span>
                        <div style={{ color: 'var(--muted)', fontWeight: 500 }}>{en.detail}{en.note ? ` · ${en.note}` : ''}</div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 16 }}>
                <button type="button" onClick={() => { autoCancelRef.current = true }} style={{ ...btnBase, padding: '8px 14px', border: '1px solid var(--border)', background: 'var(--bg)', color: 'var(--ink)' }}>
                  Stop after this class
                </button>
              </div>
            </>
          )
        })()}
        {autoFill.phase === 'done' && (
          <>
            <div style={{ fontSize: 16, fontWeight: 800 }}>
              {autoFill.cancelled ? 'Stopped' : 'Done'}: placed {autoFill.placed} of {autoFill.total}
            </div>
            {(autoFill.usedOptions?.length > 0 || autoFill.outsideRules > 0) && (
              <div style={{ marginTop: 10, fontSize: 12, color: 'var(--muted)', fontWeight: 600, lineHeight: 1.5 }}>
                {autoFill.usedOptions?.length > 0 && <div>Options used: {autoFill.usedOptions.join(' · ')}</div>}
                {autoFill.outsideRules > 0 && (
                  <div style={{ color: '#B45309' }}>
                    {autoFill.outsideRules} {autoFill.outsideRules === 1 ? 'class was' : 'classes were'} placed outside the dean's rules.
                  </div>
                )}
              </div>
            )}
            {autoFill.failed.length > 0 && (
              <div style={{ marginTop: 10, padding: '8px 10px', borderRadius: 9, background: 'rgba(239,68,68,.08)', border: '1px solid #EF4444' }}>
                <div style={{ fontSize: 11.5, fontWeight: 800, color: '#DC2626' }}>
                  {autoFill.failed.length} had no free slot that fits
                </div>
                <div style={{ fontSize: 11.5, fontWeight: 600, color: '#DC2626', marginTop: 4, display: 'flex', flexDirection: 'column', gap: 2 }}>
                  {autoFill.failed.slice(0, 8).map((f, i) => <div key={i}>{f}</div>)}
                  {autoFill.failed.length > 8 && <div>+{autoFill.failed.length - 8} more</div>}
                </div>
                <div style={{ fontSize: 11, color: 'var(--muted)', fontWeight: 600, marginTop: 6 }}>
                  Try unpinning something nearby, loosen the Advanced options (for example Prefer instead of Only, or allow slots outside the rules), or pick them by hand.
                </div>
              </div>
            )}
            <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 16 }}>
              <button type="button" onClick={() => setAutoFill(null)} style={{ ...btnBase, padding: '8px 14px', border: 'none', background: 'var(--meadow)', color: '#fff' }}>
                Close
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  )
}

export function DetailModal({ detailInfo, onClose }) {
  if (!detailInfo) return null
  return (
    <div
      onClick={onClose}
      style={{ position: 'fixed', inset: 0, zIndex: 10000, background: 'rgba(0,0,0,.45)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }}
    >
      <div
        onClick={e => e.stopPropagation()}
        style={{ width: 380, maxWidth: '100%', maxHeight: '90dvh', overflowY: 'auto', background: 'var(--surface)', color: 'var(--ink)', border: '1px solid var(--border)', borderRadius: 14, padding: 'clamp(14px, 3vw, 18px)', boxShadow: '0 20px 50px rgba(0,0,0,.35)' }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, alignItems: 'flex-start' }}>
          <div style={{ minWidth: 0 }}>
            <div style={{ fontSize: 17, fontWeight: 800, letterSpacing: '-.2px' }}>{detailInfo.title}</div>
            {detailInfo.subtitle && <div style={{ fontSize: 12.5, color: 'var(--muted)', fontWeight: 600, marginTop: 2 }}>{detailInfo.subtitle}</div>}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            style={{ width: 26, height: 26, borderRadius: 8, border: '1px solid var(--border)', background: 'var(--bg)', color: 'var(--muted)', fontSize: 15, lineHeight: 1, cursor: 'pointer', flexShrink: 0 }}
          >
            ×
          </button>
        </div>

        <span
          style={{
            display: 'inline-block', marginTop: 10, fontSize: 11, fontWeight: 800, padding: '3px 10px', borderRadius: 999,
            background: detailInfo.bad ? '#DC2626' : 'var(--meadow-soft)',
            color: detailInfo.bad ? '#fff' : 'var(--meadow-text)',
            border: detailInfo.bad ? 'none' : '1px solid var(--meadow-border)',
          }}
        >
          {detailInfo.chip}
        </span>

        <div style={{ display: 'grid', gridTemplateColumns: '84px 1fr', rowGap: 7, columnGap: 10, marginTop: 14, fontSize: 12.5 }}>
          {detailInfo.rows.map(([k, v]) => (
            <div key={k} style={{ display: 'contents' }}>
              <div style={{ color: 'var(--muted)', fontWeight: 700 }}>{k}</div>
              <div style={{ fontWeight: 700 }}>{v}</div>
            </div>
          ))}
        </div>

        {detailInfo.hint && (
          <div style={{ marginTop: 12, fontSize: 11.5, fontWeight: 600, color: 'var(--muted)' }}>{detailInfo.hint}</div>
        )}

        {detailInfo.notes.length > 0 && (
          <div style={{ marginTop: 12, padding: '8px 10px', borderRadius: 9, background: 'rgba(239,68,68,.08)', border: '1px solid #EF4444', display: 'flex', flexDirection: 'column', gap: 3 }}>
            {detailInfo.notes.map((n, i) => (
              <div key={i} style={{ fontSize: 11.5, fontWeight: 600, color: '#DC2626' }}>{n}</div>
            ))}
          </div>
        )}

        <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'flex-end', gap: 8, marginTop: 16 }}>
          <button
            type="button"
            onClick={onClose}
            style={{ ...btnBase, padding: '8px 14px', border: '1px solid var(--border)', background: 'var(--bg)', color: 'var(--ink)' }}
          >
            Close
          </button>
          {detailInfo.edit && (
            <button
              type="button"
              onClick={detailInfo.edit.run}
              style={{ ...btnBase, padding: '8px 14px', border: 'none', background: 'var(--meadow)', color: '#fff' }}
            >
              {detailInfo.edit.label}
            </button>
          )}
          {detailInfo.action && (
            <button
              type="button"
              onClick={detailInfo.action.run}
              style={{
                ...btnBase, padding: '8px 14px', border: 'none',
                background: detailInfo.action.danger ? '#EF4444' : 'var(--meadow)', color: '#fff',
              }}
            >
              {detailInfo.action.label}
            </button>
          )}
        </div>
      </div>
    </div>
  )
}

export function ManualQueueColumn({
  showLeft,
  filterWrapRef,
  searchQuery,
  setSearchQuery,
  selectStyle,
  filtersOpen,
  setFiltersOpen,
  activeFilterCount,
  statusFilter,
  setStatusFilter,
  filteredReqs,
  requirements,
  hasQueueFilters,
  clearQueueFilters,
  filterChips,
  openAutoFill,
  autoTargets,
  programFilter,
  setProgramFilter,
  programs,
  yearFilter,
  setYearFilter,
  years,
  blockOptions,
  blockFilter,
  setBlockFilter,
  catFilter,
  setCatFilter,
  categories,
  typeFilter,
  setTypeFilter,
  mergeCats,
  mergeLockedFor,
  mergeModes,
  setMergeMode,
  lockedCount,
  skippedCount,
  activeIdx,
  setActiveIdx,
  lockedByReq,
  skippedReqs,
  handleUnlockReq,
}) {
  return (
    <div id="tour-mpm-queue" style={{ borderRight: showLeft ? '1px solid var(--border)' : 'none', background: 'var(--surface)', display: 'flex', flexDirection: 'column', minHeight: 0, minWidth: 0, overflow: 'hidden', visibility: showLeft ? 'visible' : 'hidden' }}>
      <div ref={filterWrapRef} style={{ position: 'relative', padding: '12px 14px', borderBottom: '1px solid var(--border)', display: 'flex', flexDirection: 'column', gap: 9 }}>
        <input
          type="text"
          placeholder="Search course, title, block…"
          value={searchQuery}
          onChange={e => setSearchQuery(e.target.value)}
          style={{ ...selectStyle, padding: '9px 11px', fontWeight: 500 }}
        />

        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <button
            type="button"
            onClick={() => setFiltersOpen(o => !o)}
            aria-expanded={filtersOpen}
            style={{
              padding: '6px 11px', borderRadius: 8, fontSize: 12, fontWeight: 700, cursor: 'pointer',
              display: 'inline-flex', alignItems: 'center', gap: 6,
              border: `1px solid ${filtersOpen || activeFilterCount ? 'var(--meadow)' : 'var(--border)'}`,
              background: filtersOpen || activeFilterCount ? 'var(--meadow-soft)' : 'var(--surface)',
              color: filtersOpen || activeFilterCount ? 'var(--meadow-text)' : 'var(--ink)',
            }}
          >
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><polygon points="22 3 2 3 10 12.5 10 19 14 21 14 12.5 22 3" /></svg>
            Filters
            {activeFilterCount > 0 && (
              <span style={{ minWidth: 16, height: 16, padding: '0 4px', borderRadius: 999, background: 'var(--meadow)', color: '#fff', fontSize: 10, fontWeight: 800, display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}>
                {activeFilterCount}
              </span>
            )}
            <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" style={{ transform: filtersOpen ? 'rotate(180deg)' : 'none', transition: 'transform .15s' }}><polyline points="6 9 12 15 18 9" /></svg>
          </button>
          <Chip active={statusFilter === 'UNPINNED'} onClick={() => setStatusFilter(f => (f === 'UNPINNED' ? 'ALL' : 'UNPINNED'))}>
            Unpinned only
          </Chip>
        </div>

        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 11.5, color: 'var(--muted)', fontWeight: 600 }}>
          <span>Showing {filteredReqs.length} of {requirements.length}</span>
          {hasQueueFilters && (
            <button type="button" onClick={clearQueueFilters} style={{ background: 'none', border: 'none', color: 'var(--meadow-text)', fontWeight: 700, cursor: 'pointer', fontSize: 11.5, padding: 0 }}>
              Reset filters
            </button>
          )}
        </div>

        {filterChips.length > 0 && (
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
            {filterChips.map(c => (
              <span key={c.key} style={{ display: 'inline-flex', alignItems: 'center', gap: 4, padding: '3px 4px 3px 9px', borderRadius: 999, fontSize: 11, fontWeight: 700, background: 'var(--meadow-soft)', color: 'var(--meadow-text)', border: '1px solid var(--meadow-border)' }}>
                {c.label}
                <button type="button" aria-label={`Remove filter: ${c.label}`} onClick={c.clear} style={{ border: 'none', background: 'transparent', color: 'inherit', cursor: 'pointer', fontSize: 14, lineHeight: 1, padding: '0 4px', borderRadius: 999 }}>×</button>
              </span>
            ))}
          </div>
        )}

        <button
          id="tour-mpm-autofill"
          type="button"
          onClick={openAutoFill}
          disabled={!autoTargets.length}
          title="Places the unpinned classes shown below, one by one, into the best free slots. You can still edit each one afterwards."
          style={{
            ...btnBase, padding: '7px 10px', fontSize: 12, width: '100%',
            border: '1px solid var(--meadow)', background: 'var(--meadow-soft)', color: 'var(--meadow-text)',
            display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 6,
            opacity: autoTargets.length ? 1 : 0.5, cursor: autoTargets.length ? 'pointer' : 'not-allowed',
          }}
        >
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><polygon points="5 3 19 12 5 21 5 3" /></svg>
          Auto-fill shown ({autoTargets.length})
        </button>
        <div style={{ fontSize: 11, color: 'var(--muted)', fontWeight: 600, lineHeight: 1.4, marginTop: -2 }}>
          {filterChips.length ? 'Fills the unpinned classes that match the filters above.' : 'No filters on, so this fills every unpinned class.'}
        </div>

        {filtersOpen && (
          <div
            style={{
              position: 'absolute', top: '100%', left: 10, right: 10, marginTop: 4, zIndex: 20,
              maxHeight: 'calc(100vh - 220px)', overflowY: 'auto',
              padding: 14, borderRadius: 12, background: 'var(--surface)', border: '1px solid var(--border)',
              boxShadow: '0 14px 36px rgba(0,0,0,.28)', display: 'flex', flexDirection: 'column', gap: 12,
            }}
          >
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
              <div>
                <FilterLabel>Program</FilterLabel>
                <select value={programFilter} onChange={e => setProgramFilter(e.target.value)} style={selectStyle}>
                  <option value="ALL">All programs</option>
                  {programs.map(p => <option key={p} value={p}>{p}</option>)}
                </select>
              </div>
              <div>
                <FilterLabel>Year level</FilterLabel>
                <select value={yearFilter} onChange={e => setYearFilter(e.target.value)} style={selectStyle}>
                  <option value="ALL">All years</option>
                  {years.map(y => <option key={y} value={y}>Year {y}</option>)}
                </select>
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
              {blockOptions.length > 0 && (
                <div>
                  <FilterLabel>Section</FilterLabel>
                  <select value={blockFilter} onChange={e => setBlockFilter(e.target.value)} style={selectStyle}>
                    <option value="ALL">All sections</option>
                    {blockOptions.map(b => <option key={b} value={b}>Section {b}</option>)}
                  </select>
                </div>
              )}
              <div>
                <FilterLabel>Category</FilterLabel>
                <select value={catFilter} onChange={e => setCatFilter(e.target.value)} style={selectStyle}>
                  <option value="ALL">All categories</option>
                  {categories.map(c => <option key={c} value={c}>{c === 'MAJORS' ? 'Majors' : c}</option>)}
                </select>
              </div>
            </div>

            <div>
              <FilterLabel>Session</FilterLabel>
              <div style={{ display: 'flex', gap: 5 }}>
                <Chip active={typeFilter === 'ALL'} onClick={() => setTypeFilter('ALL')}>All</Chip>
                <Chip active={typeFilter === 'LEC'} onClick={() => setTypeFilter('LEC')}>Lec</Chip>
                <Chip active={typeFilter === 'LAB'} onClick={() => setTypeFilter('LAB')}>Lab</Chip>
              </div>
            </div>

            <div>
              <FilterLabel>Lecture blocks (A + B)<InfoBadge title="Lecture blocks" intro="How a course's lecture blocks are grouped in the queue, per category." items={[['Rules', 'follows the dean\'s settings.'], ['Merge', 'blocks are paired as A+B, C+D. A pair is one class with the same days, time and room for both blocks.'], ['Split', 'one class per block, each placed on its own.'], ['Note', 'labs and practicum are never changed. Unpin a group first to change it.']]} /></FilterLabel>
              {mergeCats.map(c => (
                <div key={c} style={{ display: 'flex', alignItems: 'center', gap: 5, marginBottom: 5, opacity: mergeLockedFor(c) ? 0.5 : 1, pointerEvents: mergeLockedFor(c) ? 'none' : 'auto' }}>
                  <span style={{ fontSize: 11.5, fontWeight: 700, color: 'var(--ink)', minWidth: 64 }}>{c === 'MAJORS' ? 'Majors' : c}</span>
                  <Chip active={mergeModes[c] == null} onClick={() => setMergeMode(c, null)}>Rules</Chip>
                  <Chip active={mergeModes[c] === true} onClick={() => setMergeMode(c, true)}>Merge</Chip>
                  <Chip active={mergeModes[c] === false} onClick={() => setMergeMode(c, false)}>Split</Chip>
                </div>
              ))}
              {mergeCats.some(mergeLockedFor) && <div style={{ fontSize: 11, color: 'var(--muted)' }}>Greyed-out groups have pinned lecture blocks. Unpin them to change how blocks are combined.</div>}
            </div>

            <div>
              <FilterLabel>Status</FilterLabel>
              <select value={statusFilter} onChange={e => setStatusFilter(e.target.value)} style={selectStyle}>
                <option value="ALL">Any status</option>
                <option value="UNPINNED">Unpinned ({Math.max(0, requirements.length - lockedCount)})</option>
                <option value="TODO">Not placed ({Math.max(0, requirements.length - lockedCount - skippedCount)})</option>
                <option value="LOCKED">Pinned ({lockedCount})</option>
                <option value="AUTO">Left to auto ({skippedCount})</option>
              </select>
            </div>

            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, paddingTop: 2 }}>
              <button
                type="button"
                onClick={clearQueueFilters}
                disabled={!hasQueueFilters}
                style={{ background: 'none', border: 'none', color: 'var(--muted)', fontWeight: 700, fontSize: 12, padding: 0, cursor: hasQueueFilters ? 'pointer' : 'not-allowed', opacity: hasQueueFilters ? 1 : 0.5 }}
              >
                Reset
              </button>
              <button
                type="button"
                onClick={() => setFiltersOpen(false)}
                style={{ ...btnBase, padding: '7px 14px', fontSize: 12, border: 'none', background: 'var(--meadow)', color: '#fff' }}
              >
                Show {filteredReqs.length} class{filteredReqs.length === 1 ? '' : 'es'}
              </button>
            </div>
          </div>
        )}
      </div>

      <div style={{ flex: 1, overflowY: 'auto', padding: 12, display: 'flex', flexDirection: 'column', gap: 8 }}>
        {filteredReqs.length === 0 && (
          <div style={{ padding: 24, textAlign: 'center', color: 'var(--muted)', fontSize: 12.5 }}>
            No classes match these filters.
          </div>
        )}
        {filteredReqs.map(({ r, index }, i) => {
          const isCurrent = index === activeIdx
          const locked = lockedByReq[r.reqId]
          const skipped = skippedReqs[r.reqId]
          const catBadge = CAT_BADGE_COLORS[r.category] || CAT_BADGE_COLORS.MAJORS
          const prev = filteredReqs[i - 1]?.r
          const groupKey = `${r.program} · Year ${r.year}`
          const prevKey = prev ? `${prev.program} · Year ${prev.year}` : null
          return (
            <div key={r.reqId}>
              {groupKey !== prevKey && (
                <div style={{ fontSize: 10.5, fontWeight: 800, letterSpacing: '.6px', textTransform: 'uppercase', color: 'var(--muted)', padding: i === 0 ? '2px 4px 6px' : '12px 4px 6px' }}>
                  {groupKey}
                </div>
              )}
              <div
                onClick={() => setActiveIdx(index)}
                style={{
                  padding: '12px 14px',
                  borderRadius: 10,
                  cursor: 'pointer',
                  borderTop: `1.5px solid ${isCurrent ? 'var(--meadow)' : 'var(--border)'}`,
                  borderRight: `1.5px solid ${isCurrent ? 'var(--meadow)' : 'var(--border)'}`,
                  borderBottom: `1.5px solid ${isCurrent ? 'var(--meadow)' : 'var(--border)'}`,
                  borderLeft: `4px solid ${locked ? 'var(--meadow)' : skipped ? '#F59E0B' : isCurrent ? 'var(--meadow)' : 'var(--border)'}`,
                  background: isCurrent ? 'var(--meadow-soft)' : 'var(--bg)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 5,
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 7, minWidth: 0 }}>
                    <span style={{ fontSize: 13, fontWeight: 800 }}>{r.courseCode}</span>
                    <span style={{ fontSize: 10, fontWeight: 700, padding: '1px 7px', borderRadius: 4, background: catBadge.bg, color: catBadge.text, border: `1px solid ${catBadge.border}` }}>
                      {r.sessionLabel}
                    </span>
                  </div>
                  {locked ? (
                    <button
                      type="button"
                      onClick={e => handleUnlockReq(r.reqId, e)}
                      title="Unpin this placement"
                      style={{ fontSize: 10, fontWeight: 800, padding: '2px 8px', borderRadius: 999, border: 'none', background: 'var(--meadow)', color: '#fff', cursor: 'pointer' }}
                    >
                      Pinned ×
                    </button>
                  ) : skipped ? (
                    <span style={{ fontSize: 10, fontWeight: 700, color: '#D97706' }}>Auto</span>
                  ) : null}
                </div>
                <div style={{ fontSize: 11.5, color: 'var(--muted)', fontWeight: 600, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                  {r.blockLabel} · {r.units}h/wk · {r.title}
                </div>
                {locked?.summary && (
                  <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--meadow-text)' }}>
                    {locked.summary.days?.map(d => d.slice(0, 3)).join(' + ')} · {locked.summary.period} · {locked.summary.room}
                  </div>
                )}
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}

export function ManualPickerColumn({
  showRight,
  activeReq,
  activeIdx,
  requirements,
  sessionToggle,
  facultyPicker,
  rulesOpen,
  setRulesOpen,
  topRecs,
  rd,
  pickerTab,
  setPickerTab,
  includeCustom,
  setIncludeCustom,
  loadingRec,
  roomChoices,
  activeRoomPref,
  setRoomPref,
  setPatternFilter,
  selectStyle,
  roomSlotCounts,
  groupRooms,
  onlyOther,
  recPatterns,
  patternFilter,
  recsList,
  siblingReqs,
  lockedByReq,
  picksByReq,
  visibleRecs,
  effectiveSel,
  activeCandidate,
  choose,
  handlePinCurrent,
  timeCfg,
  sessionShort,
  selectedGuidedPattern,
  selectedGuidedTime,
  roomOptions,
}) {
  return (
    <div id="tour-mpm-picker" style={{ display: 'flex', flexDirection: 'column', minHeight: 0, minWidth: 0, overflow: 'hidden', visibility: showRight ? 'visible' : 'hidden', background: 'var(--bg)' }}>
      {!activeReq ? (
        <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--muted)', fontSize: 12.5, padding: 16, textAlign: 'center' }}>
          No course requirements found for this term.
        </div>
      ) : (
        <>
          {/* active requirement header */}
          <div style={{ padding: '16px 18px 0', background: 'var(--surface)', borderBottom: '1px solid var(--border)' }}>
            <div style={{ fontSize: 11.5, fontWeight: 700, color: 'var(--muted)' }}>
              Class {activeIdx + 1} of {requirements.length}
            </div>

            <div
              title={`${activeReq.courseCode} · ${activeReq.title}`}
              style={{ fontSize: 16, fontWeight: 800, letterSpacing: '-.2px', lineHeight: 1.3, marginTop: 4, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}
            >
              {activeReq.courseCode}
              <span style={{ fontWeight: 600, color: 'var(--muted)', fontSize: 12.5 }}> · {activeReq.title}</span>
            </div>

            <div style={{ display: 'flex', gap: 6, marginTop: 10, flexWrap: 'wrap' }}>
              <span style={{ fontSize: 11.5, fontWeight: 700, padding: '3px 9px', borderRadius: 6, background: 'var(--hover)', border: '1px solid var(--border)' }}>
                {activeReq.program} · Y{activeReq.year} · {activeReq.blockLabel}
              </span>
              <span style={{ fontSize: 11.5, fontWeight: 700, padding: '3px 9px', borderRadius: 6, background: 'var(--meadow-soft)', color: 'var(--meadow-text)', border: '1px solid var(--meadow-border)' }}>
                {activeReq.sessionLabel} · {activeReq.units}h a week
              </span>
            </div>

            {sessionToggle && <div style={{ marginTop: 12 }}>{sessionToggle}</div>}
            {facultyPicker}

            {activeReq.policySummary && (
              <div style={{ marginTop: 12 }}>
                <button
                  type="button"
                  onClick={() => setRulesOpen(o => !o)}
                  aria-expanded={rulesOpen}
                  style={{ background: 'none', border: 'none', padding: 0, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 6, fontFamily: 'inherit', fontSize: 12, fontWeight: 700, color: 'var(--meadow-text)' }}
                >
                  <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" style={{ transform: rulesOpen ? 'rotate(90deg)' : 'none', transition: 'transform .15s' }}><polyline points="9 6 15 12 9 18" /></svg>
                  Rules for this class
                </button>
                {rulesOpen && (
                  <div style={{ fontSize: 12, color: 'var(--muted)', marginTop: 6, lineHeight: 1.55, fontWeight: 500 }}>
                    {activeReq.policySummary}
                    <div style={{ marginTop: 4 }}>Set by the dean in Settings, under Placement rules.</div>
                  </div>
                )}
              </div>
            )}

            {/* tabs */}
            <div style={{ display: 'flex', gap: 4, marginTop: 14 }}>
              {[
                { k: 'recommended', l: 'Recommended', n: topRecs.length },
                { k: 'guided', l: 'Browse all', n: rd?.totalOptions || 0 },
              ].map(t => {
                const active = pickerTab === t.k
                return (
                  <button
                    key={t.k}
                    type="button"
                    onClick={() => setPickerTab(t.k)}
                    style={{
                      padding: '9px 14px', fontSize: 12.5, fontWeight: 700, cursor: 'pointer', background: 'none', borderTop: 'none', borderLeft: 'none', borderRight: 'none',
                      borderBottom: `2px solid ${active ? 'var(--meadow)' : 'transparent'}`,
                      color: active ? 'var(--meadow-text)' : 'var(--muted)',
                    }}
                  >
                    {t.l} <span style={{ opacity: 0.7, fontWeight: 800 }}>({t.n})</span>
                  </button>
                )
              })}
            </div>
          </div>

          {/* picker body */}
          <div style={{ flex: 1, overflowY: 'auto', padding: '16px 18px' }}>
            <label
              style={{
                display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, padding: '11px 14px', marginBottom: 16, borderRadius: 10, cursor: 'pointer',
                background: includeCustom ? 'rgba(245, 158, 11, 0.1)' : 'var(--surface)',
                border: `1px solid ${includeCustom ? '#F59E0B' : 'var(--border)'}`,
              }}
            >
              <span style={{ minWidth: 0 }}>
                <span style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12.5, fontWeight: 800 }}>
                  Outside policy
                  <Tip title="Outside policy" width={300}>
                    Normally only days and times your placement rules allow are offered. Turn this on to place this class on any day and time,
                    even where the rules say no. Conflicts with other classes are still checked.
                  </Tip>
                </span>
                <span style={{ display: 'block', fontSize: 11.5, color: 'var(--muted)', fontWeight: 500, marginTop: 2 }}>
                  {includeCustom ? 'On: any day and time can be used.' : 'Off: only options the dean\'s rules allow.'}
                </span>
              </span>
              <input type="checkbox" role="switch" checked={includeCustom} onChange={e => setIncludeCustom(e.target.checked)} style={{ width: 18, height: 18, accentColor: 'var(--meadow)', flexShrink: 0 }} />
            </label>
            {loadingRec ? (
              <div style={{ padding: 28, textAlign: 'center', color: 'var(--muted)', fontSize: 12.5 }}>
                Checking conflicts and ranking free slots…
              </div>
            ) : pickerTab === 'recommended' ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                {roomChoices.length > 0 && (
                  <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                    <span style={{ fontSize: 10, fontWeight: 800, color: 'var(--muted)', textTransform: 'uppercase', letterSpacing: '.6px' }}>Room</span>
                    <select
                      value={activeRoomPref}
                      onChange={e => {
                        const v = e.target.value
                        setRoomPref(v)
                        setPatternFilter('ALL')
                      }}
                      title="Rank the suggestions around one room. Only slots where that room is still free are listed."
                      style={{ ...selectStyle, flex: 1, minWidth: 0, width: 'auto', padding: '4px 7px', fontSize: 11.5 }}
                    >
                      <option value="ANY">Any room (best overall)</option>
                      {(() => {
                        const opt = rm => <option key={rm} value={rm}>{rm} · {roomSlotCounts[rm]} free slot{roomSlotCounts[rm] === 1 ? '' : 's'}</option>
                        const groups = groupRooms(roomChoices)
                        if (onlyOther(groups)) return roomChoices.map(opt)
                        return groups.map(([label, names]) => <optgroup key={label} label={label}>{names.map(opt)}</optgroup>)
                      })()}
                    </select>
                  </div>
                )}
                {recPatterns.length > 1 && (
                  <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap', alignItems: 'center' }}>
                    <span style={{ fontSize: 10, fontWeight: 800, color: 'var(--muted)', textTransform: 'uppercase', letterSpacing: '.6px', marginRight: 2 }}>Days</span>
                    <Chip active={patternFilter === 'ALL'} onClick={() => setPatternFilter('ALL')}>All</Chip>
                    {recPatterns.map(p => (
                      <Chip key={p} active={patternFilter === p} onClick={() => setPatternFilter(p)}>{p.split(' · ')[0]}</Chip>
                    ))}
                  </div>
                )}

                {recsList.length === 0 ? (
                  <div style={{ padding: 18, borderRadius: 10, border: '1px dashed var(--border)', background: 'var(--surface)', textAlign: 'center', color: 'var(--muted)', fontSize: 12, lineHeight: 1.55 }}>
                    {activeRoomPref !== 'ANY'
                      ? <>{activeRoomPref} has no free slot for this section.<br />Pick another room or choose Any room.</>
                      : <>No conflict-free slot matches the policy for this section.<br />
                    Turn on <strong>Outside policy</strong> above to see more options.</>}
                    {siblingReqs.some(({ r }) => r.reqId !== activeReq.reqId && (lockedByReq[r.reqId] || picksByReq[r.reqId]?.candidate?.conflictFree)) && (
                      <><br />The other session of this course (pinned or picked) may be using the free slots.</>
                    )}
                  </div>
                ) : (
                  visibleRecs.map(({ rec, idx }) => {
                    const selected = !!effectiveSel && rec.patternId === effectiveSel.patternId && rec.offset === effectiveSel.offset
                    const activeRoom = selected ? activeCandidate?.room || rec.room : rec.room
                    const reasons = rec.reasons || []
                    return (
                      <div
                        key={rec.recId}
                        onClick={() => choose({ patternId: rec.patternId, offset: rec.offset, room: rec.room })}
                        style={{
                          padding: '12px 14px',
                          borderRadius: 10,
                          cursor: 'pointer',
                          border: `1.5px solid ${selected ? 'var(--meadow)' : 'var(--border)'}`,
                          background: selected ? 'var(--meadow-soft)' : 'var(--surface)',
                          display: 'flex', flexDirection: 'column', gap: 6,
                        }}
                      >
                        <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 8 }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap', minWidth: 0 }}>
                            {idx === 0 && (
                              <span style={{ fontSize: 9.5, fontWeight: 800, padding: '2px 7px', borderRadius: 999, background: 'var(--meadow)', color: '#fff' }}>
                                ★ Best
                              </span>
                            )}
                            <span style={{ fontSize: 12, fontWeight: 800 }}>{rec.patternLabel}</span>
                          </div>
                          <span style={{ fontSize: 11.5, fontWeight: 800, color: 'var(--meadow-text)', whiteSpace: 'nowrap' }}>{rec.period}</span>
                        </div>

                        {reasons.length > 0 && (
                          <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                            {reasons.slice(0, 2).map((reason, rIdx) => (
                              <span
                                key={rIdx}
                                style={{
                                  fontSize: 10.5, fontWeight: 600, padding: '1px 6px', borderRadius: 5,
                                  background: 'var(--bg)', border: '1px solid var(--border)',
                                  color: reason.startsWith('Exceeds') ? '#D97706' : 'var(--muted)',
                                }}
                              >
                                {reason}
                              </span>
                            ))}
                            {reasons.length > 2 && (
                              <span title={reasons.slice(2).join('\n')} style={{ fontSize: 10.5, fontWeight: 700, padding: '1px 6px', color: 'var(--muted)' }}>
                                +{reasons.length - 2}
                              </span>
                            )}
                          </div>
                        )}

                        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }} onClick={e => e.stopPropagation()}>
                          <span style={{ width: 9, height: 9, borderRadius: 3, background: roomStyle(activeRoom).dot, flexShrink: 0 }} />
                          <select
                            value={activeRoom}
                            title={`${rec.availableRooms?.length || 1} room${(rec.availableRooms?.length || 1) === 1 ? '' : 's'} free`}
                            onChange={e => choose({ patternId: rec.patternId, offset: rec.offset, room: e.target.value })}
                            style={{ ...selectStyle, flex: 1, minWidth: 0, width: 'auto', padding: '4px 7px', fontSize: 11.5 }}
                          >
                            {(rec.availableRooms || [rec.room]).map(rm => <option key={rm} value={rm}>{rm}</option>)}
                          </select>
                          <button
                            type="button"
                            onClick={() => {
                              const sel = { patternId: rec.patternId, offset: rec.offset, room: activeRoom }
                              choose(sel)
                              handlePinCurrent(resolveCandidate({ rd, req: activeReq, sel, timeCfg }))
                            }}
                            style={{ ...btnBase, padding: '6px 11px', fontSize: 11.5, border: 'none', background: 'var(--meadow)', color: '#fff', whiteSpace: 'nowrap' }}
                          >
                            Pin {sessionShort(activeReq)}
                          </button>
                        </div>
                      </div>
                    )
                  })
                )}
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                <section>
                  <div style={{ fontSize: 10.5, fontWeight: 800, letterSpacing: '.5px', textTransform: 'uppercase', color: 'var(--muted)', marginBottom: 6 }}>
                    1 · Day pattern
                  </div>
                  <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap' }}>
                    {(rd?.patterns || []).map(pat => {
                      const active = pat.patternId === effectiveSel?.patternId
                      return (
                        <button
                          key={pat.patternId}
                          type="button"
                          title={pat.label}
                          onClick={() => {
                            const firstT = pat.times?.[0]
                            if (firstT) choose({ patternId: pat.patternId, offset: firstT.offset, room: firstT.bestRoom })
                          }}
                          style={{
                            padding: '5px 9px', borderRadius: 8, cursor: 'pointer', fontSize: 11.5, fontWeight: 700,
                            border: `1.5px solid ${active ? 'var(--meadow)' : 'var(--border)'}`,
                            background: active ? 'var(--meadow-soft)' : 'var(--surface)',
                            color: active ? 'var(--meadow-text)' : 'var(--ink)',
                          }}
                        >
                          {pat.label.split(' · ')[0]} <span style={{ opacity: 0.65 }}>· {pat.times?.length || 0}</span>
                        </button>
                      )
                    })}
                  </div>
                </section>

                {selectedGuidedPattern && (
                  <section>
                    <div style={{ fontSize: 10.5, fontWeight: 800, letterSpacing: '.5px', textTransform: 'uppercase', color: 'var(--muted)', marginBottom: 6 }}>
                      2 · Time window
                    </div>
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(150px, 1fr))', gap: 6 }}>
                      {(selectedGuidedPattern.times || []).map(t => {
                        const active = t.offset === selectedGuidedTime?.offset
                        return (
                          <button
                            key={t.offset}
                            type="button"
                            onClick={() => choose({ offset: t.offset, room: t.bestRoom })}
                            style={{
                              padding: '6px 9px', borderRadius: 8, cursor: 'pointer', textAlign: 'left',
                              border: `1.5px solid ${active ? 'var(--meadow)' : 'var(--border)'}`,
                              background: active ? 'var(--meadow-soft)' : 'var(--surface)',
                            }}
                          >
                            <div style={{ fontSize: 11.5, fontWeight: 800, color: 'var(--ink)' }}>{t.period.replace(/:00/g, '')}</div>
                            <div style={{ fontSize: 10, color: 'var(--muted)', marginTop: 1 }}>
                              {t.rooms?.length || 0} room{t.rooms?.length === 1 ? '' : 's'} · {t.noLunch ? 'No lunch' : 'Lunch hour'}
                            </div>
                          </button>
                        )
                      })}
                    </div>
                  </section>
                )}

                {selectedGuidedTime && (
                  <section>
                    <div style={{ fontSize: 10.5, fontWeight: 800, letterSpacing: '.5px', textTransform: 'uppercase', color: 'var(--muted)', marginBottom: 6 }}>
                      3 · Room
                    </div>
                    <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap' }}>
                      {(roomOptions.length ? roomOptions : (selectedGuidedTime.rooms || []).map(r => ({ ...r, busy: false }))).map(r => {
                        const currentRoom = activeCandidate?.room || selectedGuidedTime.bestRoom
                        const active = r.name === currentRoom
                        return (
                          <button
                            key={r.name}
                            type="button"
                            onClick={() => choose({ room: r.name })}
                            title={r.busy ? `In use: ${r.busyText}. You can still pick it to see the overlap.` : undefined}
                            style={{
                              padding: '5px 10px', borderRadius: 8, cursor: 'pointer', fontSize: 11.5, fontWeight: 700,
                              display: 'inline-flex', alignItems: 'center', gap: 6,
                              border: `1.5px ${r.busy && !active ? 'dashed' : 'solid'} ${active ? roomStyle(r.name).border : r.busy ? '#EF4444' : 'var(--border)'}`,
                              background: active ? roomStyle(r.name).bg : 'var(--surface)',
                              color: 'var(--ink)',
                            }}
                          >
                            <span style={{ width: 8, height: 8, borderRadius: 3, background: roomStyle(r.name).dot }} />
                            {r.name}{r.preferred ? ' ★' : ''}{r.busy ? ' · busy' : ''}
                          </button>
                        )
                      })}
                    </div>
                  </section>
                )}
              </div>
            )}
          </div>
        </>
      )}
    </div>
  )
}


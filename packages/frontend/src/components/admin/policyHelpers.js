/* Shared by SettingsPage and SchedulingPolicyCard.
 * Keeps ONE copy of the day/time maths and of the "is this setting possible?"
 * rules, so the page, the policy card and the save button always agree.
 * The same rules are enforced again on the server (scheduling_policy.py). */

export const ALL_DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']
export const CATEGORY_KEYS = ['GEC', 'MAJORS', 'NSTP', 'PE']
export const MIN_WINDOW_HOURS = 4
export const NOON = 12 // morning = class STARTS before 12:00 PM, afternoon = starts at/after it
export const LUNCH_START = 11.5 // the midday break the solver and the audit both use (11:30 AM - 12:30 PM)
export const LUNCH_END = 12.5

export const TIME_OF_DAY = [
  { id: 'any', label: 'Any time', desc: 'No preference.' },
  { id: 'morning', label: 'Morning', desc: 'Classes start before 12:00 PM.' },
  { id: 'afternoon', label: 'Afternoon', desc: 'Classes start at 12:00 PM or later.' },
  { id: 'custom', label: 'Custom', desc: 'Pick your own start-time window.' },
]

/** Clock-hour window [lo, hi) a class START must fall in, or null for no rule. */
export function timeWindow(cat, openH = 0, closeH = 24) {
  const t = cat?.timeOfDay || 'any'
  if (t === 'morning') return [openH, NOON]
  if (t === 'afternoon') return [NOON, closeH]
  if (t === 'custom') return [cat.timeFrom ?? openH, cat.timeTo ?? closeH]
  return null
}
export const todName = cat => ({ morning: 'morning', afternoon: 'afternoon', custom: 'chosen time window' }[cat?.timeOfDay] || '')

export const short = d => d.slice(0, 3)
export const sortDays = list => [...list].sort((a, b) => ALL_DAYS.indexOf(a) - ALL_DAYS.indexOf(b))
export const joinDays = list => sortDays(list).map(short).join(', ')

export function fmtHourSlot(h) {
  const hr = Math.floor(h)
  const min = Math.round((h - hr) * 60)
  const ap = hr % 24 < 12 ? 'AM' : 'PM'
  const h12 = hr % 12 || 12
  return `${h12}:${String(min).padStart(2, '0')} ${ap}`
}

export const CATEGORY_META = {
  GEC: {
    title: 'GEC & MAT',
    phase: 'Placed 2nd',
    blurb: 'General education and math subjects.',
  },
  MAJORS: {
    title: 'Major courses',
    phase: 'Placed 3rd to 6th',
    blurb: 'Lectures and labs of the program\u2019s own subjects, year 1 to 4.',
  },
  NSTP: {
    title: 'NSTP',
    phase: 'Placed 1st',
    blurb: 'National Service Training Program sections.',
  },
  PE: {
    title: 'PE / PATHFIT',
    phase: 'Placed last',
    blurb: 'Physical education. Prefers weekends and the start or end of the day.',
  },
}

export const MAJORS_TEMPLATES = [
  { days: ['Monday', 'Tuesday'], layout: 'mirrored' },
  { days: ['Wednesday'], layout: 'full' },
  { days: ['Thursday', 'Friday'], layout: 'mirrored' },
  { days: ['Saturday'], layout: 'full' },
]
export const CLASSIC_GEC_TIMES = [7.0, 8.5, 10.0, 12.5, 14.0, 15.5, 17.5, 19.0]
export const NSTP_TIMES = [9.0, 13.0, 15.0]

/** One plain-English sentence about what a category will do. */
export function describeCategory(cat) {
  if (!cat) return ''
  let days
  if (cat.mode === 'templates') {
    const t = cat.templates || []
    if (!t.length) return 'No weekly patterns set yet.'
    days = t
      .map(x => (x.layout === 'mirrored' ? `${short(x.days[0])} + ${short(x.days[1])} (same time)` : `${short(x.days[0])} (one long block)`))
      .join(', ')
    days = `Uses these weekly patterns: ${days}.`
  } else {
    const allowed = cat.allowedDays || []
    if (!allowed.length) return 'No days selected yet.'
    days = `Placed on ${joinDays(allowed)}.`
    if (cat.dayPairs?.length) {
      days += ` Two-part classes use ${cat.dayPairs.map(p => `${short(p[0])} + ${short(p[1])}`).join(' or ')}, at the same time.`
    }
  }
  const times = cat.startTimes?.length
    ? ` Starts only at ${cat.startTimes.map(fmtHourSlot).join(', ')}.`
    : ' Can start at any 30-minute slot.'
  let tod = ''
  if (cat.timeOfDay && cat.timeOfDay !== 'any') {
    const what = cat.timeOfDay === 'custom'
      ? `starting between ${fmtHourSlot(cat.timeFrom)} and ${fmtHourSlot(cat.timeTo)}`
      : cat.timeOfDay === 'morning' ? 'in the morning' : 'in the afternoon'
    tod = cat.timeStrength === 'only' ? ` Only placed ${what}.` : ` Placed ${what} when possible.`
  }
  const spread = cat.spreadDays ? ' Spread evenly across the options.' : ''
  const strict = [
    cat.mergeBlocks && cat.strictMerge ? ' Blocks must merge (strict).' : '',
    cat.strictLunch ? ' Never overlaps lunch (strict).' : '',
  ].join('')
  const edge = cat.edgeRule === 'only' ? ' Only placed at the start or end of the day.'
    : cat.edgeRule === 'any' ? ' The start or end of the day is not favoured.' : ''
  return days + times + tod + spread + strict + edge
}

/** Short badge text for the category tabs. */
export function modeBadge(cat) {
  return cat?.mode === 'templates' ? 'Weekly patterns' : 'Allowed days'
}

/* ── Draft validation ─────────────────────────────────────────────────────── */

function usableTemplates(cat, days) {
  return (cat.templates || []).filter(t => t.days.every(d => days.includes(d)))
}

/**
 * Returns [{ id, level: 'error'|'warn', scope: 'days'|'time'|'policy', cat?, message, hint?, fixLabel?, fix? }]
 * `fix(draft)` receives { policy, days } and returns the changed pieces: { policy?, days? }.
 */
export function validateDraft({ policy, days, startHour, endHour }) {
  const issues = []
  const push = i => issues.push(i)

  /* Days */
  if (!days.length) {
    push({ id: 'days-none', level: 'error', scope: 'days',
      message: 'Pick at least one active day.',
      hint: 'With no active days there is nowhere to place a class.' })
  } else if (days.length < 5) {
    push({ id: 'days-few', level: 'warn', scope: 'days',
      message: `Only ${days.length} active day${days.length === 1 ? '' : 's'}.`,
      hint: 'Fewer days means fewer free slots, so the scheduler may fail to fit every class.' })
  }

  /* Hours */
  const span = endHour - startHour
  if (endHour <= startHour) {
    push({ id: 'time-order', level: 'error', scope: 'time',
      message: 'Closing time must be later than opening time.',
      hint: `Right now the day would close at ${fmtHourSlot(endHour)} and open at ${fmtHourSlot(startHour)}.` })
  } else if (span < MIN_WINDOW_HOURS) {
    push({ id: 'time-short', level: 'error', scope: 'time',
      message: `A ${span}-hour day is too short.`,
      hint: `Leave at least ${MIN_WINDOW_HOURS} hours so a 3-hour class and a break can fit.` })
  } else if (span < 11) {
    push({ id: 'time-tight', level: 'warn', scope: 'time',
      message: `A ${span}-hour day is tight.`,
      hint: 'Not many slots to share between all sections. The scheduler may not manage to fit every class.' })
  }

  if (!policy) return issues
  const timeOk = endHour > startHour
  const dayOk = days.length > 0

  for (const key of CATEGORY_KEYS) {
    const c = policy.categories?.[key]
    if (!c) continue
    const add = i => push({ scope: 'policy', cat: key, ...i })

    if (c.mode === 'templates') {
      const tpls = c.templates || []
      if (!tpls.length) {
        add({ id: `${key}-no-tpl`, level: 'error',
          message: 'Weekly patterns are on, but none are set.',
          hint: 'Add at least one pattern, or switch to \u201cPick from allowed days\u201d.',
          fixLabel: 'Use the standard patterns',
          fix: d => ({ policy: setCat(d.policy, key, { templates: MAJORS_TEMPLATES.map(t => ({ ...t, days: [...t.days] })) }) }) })
      } else {
        if (!tpls.some(t => t.layout === 'full')) {
          add({ id: `${key}-no-full`, level: 'warn',
            message: 'No one-day (full block) pattern.',
            hint: 'Short classes that cannot be split in half will sit on one day of a two-day pattern.' })
        }
        if (dayOk) {
          const usable = usableTemplates(c, days)
          if (!usable.length) {
            const needed = sortDays(Array.from(new Set(tpls.flatMap(t => t.days))))
            add({ id: `${key}-tpl-dead`, level: 'error',
              message: `No pattern can be used. Every day they need (${needed.map(short).join(', ')}) is switched off.`,
              hint: 'Turn a day back on in Active days, or change the patterns.',
              fixLabel: `Turn on ${short(tpls[0].days[0])}${tpls[0].days[1] ? ' + ' + short(tpls[0].days[1]) : ''}`,
              fix: d => ({ days: sortDays(Array.from(new Set([...d.days, ...tpls[0].days]))) }) })
          } else if (usable.length < tpls.length) {
            add({ id: `${key}-tpl-some`, level: 'warn',
              message: `${tpls.length - usable.length} pattern${tpls.length - usable.length === 1 ? '' : 's'} will be skipped because a day is switched off.` })
          }
          if (c.spreadDays && usable.length < 2) {
            add({ id: `${key}-spread-tpl`, level: 'warn',
              message: '\u201cSpread evenly\u201d does nothing with fewer than two usable patterns.' })
          }
        }
      }
    } else {
      const allowed = c.allowedDays || []
      if (!allowed.length) {
        add({ id: `${key}-no-days`, level: 'error',
          message: 'Pick at least one allowed day.',
          hint: 'Without a day, none of these classes can be placed.' })
      } else if (dayOk && !allowed.some(d => days.includes(d))) {
        add({ id: `${key}-days-dead`, level: 'error',
          message: `Every allowed day (${joinDays(allowed)}) is switched off in Active days.`,
          hint: 'These classes could not be placed anywhere.',
          fixLabel: `Turn on ${short(allowed[0])}`,
          fix: d => ({ days: sortDays(Array.from(new Set([...d.days, allowed[0]]))) }) })
      }
      for (const p of c.dayPairs || []) {
        const missing = p.filter(d => !allowed.includes(d))
        if (missing.length) {
          add({ id: `${key}-pair-${p.join('')}`, level: 'error',
            message: `Pair ${short(p[0])} + ${short(p[1])} uses ${joinDays(missing)}, which is not an allowed day.`,
            hint: 'A pair can only use days this category is allowed on.',
            fixLabel: `Allow ${joinDays(missing)}`,
            fix: d => ({ policy: setCat(d.policy, key, { allowedDays: sortDays(Array.from(new Set([...(d.policy.categories[key].allowedDays || []), ...missing]))) }) }) })
        } else if (dayOk && p.some(x => !days.includes(x))) {
          add({ id: `${key}-pair-off-${p.join('')}`, level: 'warn',
            message: `Pair ${short(p[0])} + ${short(p[1])} will be skipped because a day is switched off.` })
        }
      }
      if (c.spreadDays) {
        const live = (c.dayPairs || []).filter(p => !dayOk || p.every(x => days.includes(x)))
        if (live.length < 2) {
          add({ id: `${key}-spread-pairs`, level: 'warn',
            message: '\u201cSpread evenly\u201d does nothing with fewer than two day pairs.',
            hint: 'Add another pair (for example Wed + Thu) so there is something to spread across.' })
        }
      }
    }

    const starts = c.startTimes || []
    if (starts.length && timeOk) {
      const inside = starts.filter(t => t >= startHour && t < endHour)
      const outside = starts.filter(t => !(t >= startHour && t < endHour))
      if (!inside.length) {
        add({ id: `${key}-times-dead`, level: 'error',
          message: `Every start time is outside opening hours (${fmtHourSlot(startHour)} to ${fmtHourSlot(endHour)}).`,
          hint: 'No class of this type could be placed.',
          fixLabel: 'Allow any time',
          fix: d => ({ policy: setCat(d.policy, key, { startTimes: [] }) }) })
      } else if (outside.length) {
        add({ id: `${key}-times-some`, level: 'warn',
          message: `${outside.map(fmtHourSlot).join(', ')} ${outside.length === 1 ? 'is' : 'are'} outside opening hours and will be ignored.`,
          fixLabel: 'Remove them',
          fix: d => ({ policy: setCat(d.policy, key, { startTimes: inside }) }) })
      }
    }

    if (c.edgeRule === 'only' && starts.length) {
      add({ id: `${key}-edge-vs-times`, level: 'warn',
        message: 'Start or end of the day only, together with fixed start times, leaves very few options.',
        hint: 'A fixed start time rarely lines up with the edge of a day, so many classes may stay unplaced.',
        fixLabel: 'Allow any time',
        fix: d => ({ policy: setCat(d.policy, key, { startTimes: [] }) }) })
    }

    /* strict merge / strict lunch */
    if (c.strictMerge && !c.mergeBlocks) {
      add({ id: `${key}-strictmerge-off`, level: 'warn',
        message: '\u201cBlocks must merge\u201d does nothing while combining blocks is off.',
        fixLabel: 'Turn off strict merge',
        fix: d => ({ policy: setCat(d.policy, key, { strictMerge: false }) }) })
    }
    if (c.strictLunch) {
      if (starts.length && !starts.some(t => t + 1 <= LUNCH_START || t >= LUNCH_END)) {
        add({ id: `${key}-lunch-dead`, level: 'error',
          message: `\u201cNever overlap lunch\u201d is on, but every start time (${starts.map(fmtHourSlot).join(', ')}) runs into lunch.`,
          hint: `Lunch is ${fmtHourSlot(LUNCH_START)} to ${fmtHourSlot(LUNCH_END)}. No class could be placed.`,
          fixLabel: 'Turn off the lunch rule',
          fix: d => ({ policy: setCat(d.policy, key, { strictLunch: false }) }) })
      } else if (timeOk && endHour - startHour < 6) {
        add({ id: `${key}-lunch-short`, level: 'warn',
          message: 'Strict lunch on a short day leaves very little room.',
          hint: 'The scheduler may not manage to fit every class.' })
      }
    }
    if ((c.strictMerge || c.strictLunch) && c.mode === 'templates' && c.allowRelaxation) {
      add({ id: `${key}-strict-vs-relax`, level: 'warn',
        message: 'Strict rules are never bent, even with \u201cBend the patterns\u201d on.',
        hint: 'Bending only loosens the weekly patterns. A strict merge or lunch rule still has to hold, so a class may be left unplaced.' })
    }

    /* time of day */
    const win = timeWindow(c, timeOk ? startHour : 0, timeOk ? endHour : 24)
    if (win) {
      const [lo, hi] = win
      const strict = c.timeStrength === 'only'
      const name = todName(c)
      const level = strict ? 'error' : 'warn'
      if (hi <= lo) {
        if (c.timeOfDay === 'custom') {
          add({ id: `${key}-tod-order`, level: 'error',
            message: 'The custom time window must end after it starts.',
            hint: `Right now it runs from ${fmtHourSlot(lo)} to ${fmtHourSlot(hi)}.` })
        } else if (timeOk) {
          add({ id: `${key}-tod-none`, level,
            message: `The day opens at ${fmtHourSlot(startHour)}, so there is no ${name} to use.`,
            hint: strict ? 'No class of this type could be placed.' : 'The preference will be ignored.',
            fixLabel: 'Use any time of day', fix: d => ({ policy: setCat(d.policy, key, { timeOfDay: 'any' }) }) })
        }
      } else if (timeOk) {
        const cands = starts.length
          ? starts.filter(t => t >= startHour && t < endHour && t >= lo && t < hi)
          : Array.from({ length: Math.max(0, Math.round((endHour - startHour) * 2)) }, (_, i) => startHour + i / 2).filter(t => t >= lo && t < hi)
        if (!cands.length) {
          add({ id: `${key}-tod-nostart`, level,
            message: `No start time falls in the ${name} (${fmtHourSlot(lo)} to ${fmtHourSlot(hi)}).`,
            hint: strict
              ? 'Your allowed start times and this time of day never overlap, so nothing could be placed.'
              : 'The preference will be ignored.',
            fixLabel: starts.length ? 'Allow any start time' : 'Use any time of day',
            fix: d => ({ policy: setCat(d.policy, key, starts.length ? { startTimes: [] } : { timeOfDay: 'any' }) }) })
        } else if (strict && (hi - lo) < 3) {
          add({ id: `${key}-tod-narrow`, level: 'warn',
            message: `Only ${hi - lo} hour${hi - lo === 1 ? '' : 's'} of start times are allowed.`,
            hint: 'A narrow window leaves few slots, so the scheduler may fail to fit every class. Use "Prefer" if that happens.' })
        }
      }
    }

    if (key !== 'MAJORS') {
      const m = c.match || {}
      if (!(m.prefixes || []).length && !(m.contains || []).length) {
        add({ id: `${key}-no-match`, level: 'warn',
          message: 'No course codes are assigned to this category.',
          hint: `Open \u201cWhich courses?\u201d and add a prefix such as ${key === 'NSTP' ? 'NSTP' : key === 'PE' ? 'PATHFIT' : 'GEC'}.` })
      }
    }
  }
  return issues
}

export function setCat(policy, key, patch) {
  return {
    ...policy,
    categories: { ...policy.categories, [key]: { ...policy.categories[key], ...patch } },
  }
}
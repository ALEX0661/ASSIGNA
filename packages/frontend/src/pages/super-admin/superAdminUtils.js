import cssLogoImg from '../../assets/CSSlogo.png'
import gcLogoImg from '../../assets/GClogo.png'

const SUPER_ADMIN_CSS = `
:root {
  --in-oklab: ;
  --in-oklch: ;
}
@supports (background: linear-gradient(in oklab, white, black)) {
  :root {
    --in-oklab: in oklab;
    --in-oklch: in oklch;
  }
}

.sa-shell {
  --sa-emerald: #15803D;
  --sa-emerald-soft: color-mix(in oklab, #15803D 11%, var(--surface));
  --sa-emerald-border: color-mix(in oklab, #15803D 28%, var(--surface));
  --sa-emerald-text: #065F46;

  --sa-blue: #2563EB;
  --sa-blue-soft: color-mix(in oklab, #2563EB 11%, var(--surface));
  --sa-blue-border: color-mix(in oklab, #2563EB 28%, var(--surface));
  --sa-blue-text: #1E40AF;

  --sa-amber: #D97706;
  --sa-amber-soft: color-mix(in oklab, #D97706 12%, var(--surface));
  --sa-amber-border: color-mix(in oklab, #D97706 30%, var(--surface));
  --sa-amber-text: #92400E;

  --sa-violet: #7C3AED;
  --sa-violet-soft: color-mix(in oklab, #7C3AED 11%, var(--surface));
  --sa-violet-border: color-mix(in oklab, #7C3AED 28%, var(--surface));
  --sa-violet-text: #5B21B6;

  --sa-rose: #E11D48;
  --sa-rose-soft: color-mix(in oklab, #E11D48 11%, var(--surface));
  --sa-rose-border: color-mix(in oklab, #E11D48 28%, var(--surface));
  --sa-rose-text: #9F1239;

  --sa-shadow-sm: 0 1px 2px rgba(10, 30, 20, 0.04), 0 4px 12px rgba(10, 30, 20, 0.03);
  --sa-shadow-md: 0 4px 10px rgba(10, 30, 20, 0.05), 0 14px 32px rgba(10, 30, 20, 0.07);
}

:root[data-mode="dark"] .sa-shell {
  --sa-emerald-text: #6EE7B7;
  --sa-blue-text: #93C5FD;
  --sa-amber-text: #FCD34D;
  --sa-violet-text: #C4B5FD;
  --sa-rose-text: #FDA4AF;
  --sa-shadow-sm: 0 1px 2px rgba(0, 0, 0, 0.25), 0 4px 14px rgba(0, 0, 0, 0.22);
  --sa-shadow-md: 0 8px 24px rgba(0, 0, 0, 0.36);
}

/* ── Match AdminLayout sidebar link styling on <button class="sidebar-link"> ── */
.sa-shell button.sidebar-link {
  width: calc(100% - 16px);
  border: none;
  background: transparent;
  text-align: start;
  font-family: 'Inter', sans-serif;
}
.sa-shell button.sidebar-link:hover {
  color: var(--sb-text);
  background: var(--sb-hover-bg);
}
.sa-shell button.sidebar-link.active,
.sa-shell button.sidebar-link[aria-current="page"] {
  color: var(--sb-active-text);
  background: var(--sb-active-bg);
  font-weight: 700;
}
.sa-shell button.sidebar-link:focus-visible {
  outline: 2px solid var(--sb-text);
  outline-offset: 1px;
}

.sa-sb-badge {
  margin-inline-start: auto;
  font-size: 10px;
  font-weight: 800;
  padding: 1px 7px;
  border-radius: 99px;
  background: var(--sb-badge-bg, rgba(255, 255, 255, 0.16));
  color: var(--sb-badge-text, var(--sb-text));
  flex-shrink: 0;
  font-variant-numeric: tabular-nums;
}
.sa-shell button.sidebar-link.active .sa-sb-badge,
.sa-shell button.sidebar-link[aria-current="page"] .sa-sb-badge {
  background: color-mix(in oklab, currentColor 13%, transparent);
  color: currentColor;
}

.sa-sb-health-pill {
  margin: 4px 10px 8px;
  padding: 8px 10px;
  border-radius: 9px;
  background: rgba(0, 0, 0, 0.14);
  border: 1px solid var(--sb-divider);
  display: flex;
  flex-direction: column;
  gap: 3px;
  font-size: 10.5px;
  color: var(--sb-text-soft);
}

.sa-page-main {
  width: 100%;
  max-inline-size: 1320px;
  margin-inline: auto;
  padding: clamp(16px, 2.6vw, 26px) clamp(14px, 2.8vw, 28px) 48px;
}

@media (max-width: 767px) {
  .sa-page-main {
    padding: 14px 12px 24px;
  }
  .sa-hide-sm {
    display: none !important;
  }
}

/* ── Executive Hero Banner (matches sidebar 32px grid + active theme accent) ── */
.sa-hero {
  position: relative;
  overflow: hidden;
  border-radius: 16px;
  padding: clamp(18px, 3vw, 24px) clamp(18px, 3vw, 26px);
  margin-block-end: 18px;
  color: #FFFFFF;
  background:
    radial-gradient(560px 240px at 96% -20%, rgba(255, 255, 255, 0.20), transparent 68%),
    linear-gradient(rgba(255, 255, 255, 0.03) 1px, transparent 1px) 0 0 / 32px 32px,
    linear-gradient(90deg, rgba(255, 255, 255, 0.03) 1px, transparent 1px) 0 0 / 32px 32px,
    linear-gradient(135deg var(--in-oklab), var(--meadow-deep) 0%, var(--meadow-mid) 56%, var(--meadow) 100%);
  box-shadow: 0 10px 28px var(--meadow-shadow);
  border: 1px solid rgba(255, 255, 255, 0.16);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 18px;
  flex-wrap: wrap;
}

.sa-hero-meta {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  font-size: 11px;
  font-weight: 700;
  padding: 4px 10px;
  border-radius: 99px;
  background: rgba(0, 0, 0, 0.22);
  border: 1px solid rgba(255, 255, 255, 0.18);
  color: rgba(255, 255, 255, 0.96);
  font-variant-numeric: tabular-nums;
}

.sa-hero-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 7px;
  padding: 9px 14px;
  border-radius: 10px;
  border: 1px solid rgba(255, 255, 255, 0.28);
  background: rgba(255, 255, 255, 0.14);
  color: #FFFFFF;
  font-family: 'Inter', sans-serif;
  font-size: 12.5px;
  font-weight: 700;
  cursor: pointer;
  white-space: nowrap;
  backdrop-filter: blur(6px);
  transition: background 0.14s ease, transform 0.12s ease;
}
.sa-hero-btn:hover:not(:disabled) {
  background: rgba(255, 255, 255, 0.24);
  transform: translateY(-1px);
}
.sa-hero-btn-solid {
  background: #FFFFFF;
  color: var(--meadow-deep);
  border-color: #FFFFFF;
  box-shadow: 0 6px 16px rgba(0, 0, 0, 0.16);
}
.sa-hero-btn-solid:hover:not(:disabled) {
  background: #F8FAFC;
}

/* ── Section Heads, Balanced 3x2 KPI Grid & Cards ─────────────────────────── */
.sa-section-head {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  gap: 14px;
  flex-wrap: wrap;
  margin-block-end: 18px;
}
.sa-section-head > div:first-child {
  flex: 1 1 280px;
  min-inline-size: 0;
}

.sa-kpi-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 12px;
  margin-block-end: 18px;
}

@media (max-width: 959px) {
  .sa-kpi-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}

@media (max-width: 519px) {
  .sa-kpi-grid {
    grid-template-columns: 1fr;
  }
}

.sa-kpi {
  position: relative;
  overflow: hidden;
  background: var(--surface);
  border: 1px solid var(--border);
  border-inline-start: 3.5px solid var(--kpi-accent, var(--meadow));
  border-radius: 13px;
  padding: 14px 16px;
  box-shadow: var(--sa-shadow-sm);
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
  text-align: start;
  width: 100%;
  transition: transform 0.14s ease, box-shadow 0.16s ease, border-color 0.15s ease;
}

button.sa-kpi {
  cursor: pointer;
  font-family: inherit;
  color: inherit;
}

.sa-kpi-num {
  font-size: 24px;
  font-weight: 800;
  color: var(--ink);
  margin-top: 3px;
  font-family: 'Sora', sans-serif;
  line-height: 1.1;
  font-variant-numeric: tabular-nums;
}

.sa-kpi:hover {
  transform: translateY(-2px);
  box-shadow: var(--sa-shadow-md);
  border-color: var(--kpi-border, var(--meadow-border));
}

.sa-kpi:focus-visible {
  outline: 2px solid var(--meadow);
  outline-offset: 2px;
}

.sa-kpi.is-active {
  background: color-mix(in oklab, var(--kpi-accent, var(--meadow)) 8%, var(--surface));
  border-color: var(--kpi-accent, var(--meadow));
  box-shadow: 0 0 0 3px color-mix(in oklab, var(--kpi-accent, var(--meadow)) 20%, transparent);
}

.sa-card {
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: 14px;
  padding: clamp(15px, 2.4vw, 20px);
  box-shadow: var(--sa-shadow-sm);
}

.sa-grid-2 {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 360px), 1fr));
  gap: 16px;
  margin-block-end: 18px;
}

.sa-dept-card {
  position: relative;
  overflow: hidden;
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: 14px;
  padding: 18px 18px 16px;
  display: flex;
  flex-direction: column;
  gap: 13px;
  box-shadow: var(--sa-shadow-sm);
  transition: transform 0.16s ease, box-shadow 0.16s ease, border-color 0.16s ease;
}
.sa-dept-card::before {
  content: "";
  position: absolute;
  inset-block-start: 0;
  inset-inline: 0;
  block-size: 3.5px;
  background: var(--dept-accent, var(--meadow));
}
.sa-dept-card:hover {
  transform: translateY(-2px);
  box-shadow: var(--sa-shadow-md);
  border-color: color-mix(in oklab, var(--dept-accent, var(--meadow)) 45%, var(--border));
}

.sa-chip-list {
  display: flex;
  flex-wrap: wrap;
  flex-wrap: balance;
  gap: 6px;
}

/* ── Donut Chart & Progress ───────────────────────────────────────────────── */
.sa-donut {
  position: relative;
  inline-size: var(--donut-size, 128px);
  block-size: var(--donut-size, 128px);
  border-radius: 50%;
  flex-shrink: 0;
  display: grid;
  place-items: center;
}
.sa-donut::after {
  content: "";
  position: absolute;
  inset: var(--donut-cut, 19px);
  border-radius: 50%;
  background: var(--surface);
  border: 1px solid var(--border-light);
}
.sa-donut-center {
  position: relative;
  z-index: 1;
  text-align: center;
  line-height: 1.1;
}

.sa-progress-track {
  height: 8px;
  border-radius: 99px;
  background: var(--bg);
  border: 1px solid var(--border);
  overflow: hidden;
}
.sa-progress-fill {
  height: 100%;
  border-radius: 99px;
  background: var(--fill-color, var(--meadow));
  transition: width 0.35s ease;
}

/* ── Toolbars, Inputs & Buttons ───────────────────────────────────────────── */
.sa-toolbar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  margin-block-end: 14px;
}
.sa-toolbar > :not(button, input, select, textarea, a, [role="button"], label) {
  min-inline-size: 0;
}

.sa-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  padding: 8px 13px;
  border-radius: 9px;
  border: 1px solid var(--border);
  background: var(--surface);
  color: var(--ink);
  font-family: 'Inter', sans-serif;
  font-size: 12.5px;
  font-weight: 600;
  cursor: pointer;
  white-space: nowrap;
  transition: filter 0.14s ease, transform 0.12s ease, background 0.14s ease, border-color 0.14s ease;
}
.sa-btn:hover:not(:disabled) {
  background: var(--hover);
  border-color: var(--meadow-border);
}
.sa-btn:active:not(:disabled) {
  transform: scale(0.985);
}
.sa-btn:focus-visible {
  outline: 2px solid var(--meadow);
  outline-offset: 2px;
}
.sa-btn:disabled {
  opacity: 0.48;
  cursor: not-allowed;
}

.sa-btn-primary {
  background: linear-gradient(135deg, var(--meadow), var(--meadow-deep));
  border-color: transparent;
  color: #FFFFFF;
  font-weight: 700;
  box-shadow: 0 3px 12px var(--meadow-shadow);
}
.sa-btn-primary:hover:not(:disabled) {
  background: linear-gradient(135deg, var(--meadow-mid), var(--meadow-deep));
  border-color: transparent;
}

.sa-btn-soft {
  background: var(--meadow-soft);
  border-color: var(--meadow-border);
  color: var(--meadow-text);
  font-weight: 700;
}
.sa-btn-soft:hover:not(:disabled) {
  background: color-mix(in oklab, var(--meadow) 17%, var(--surface));
}

.sa-btn-danger {
  background: var(--status-err-bg);
  border-color: var(--status-err-border);
  color: var(--status-err-text);
  font-weight: 700;
}
.sa-btn-danger:hover:not(:disabled) {
  filter: brightness(0.96);
  border-color: var(--status-err-border);
}

.sa-btn-icon {
  padding: 6px 8px;
  min-inline-size: 32px;
  min-block-size: 32px;
  border-radius: 8px;
}

.sa-input, .sa-select {
  width: 100%;
  padding: 8px 11px;
  border-radius: 9px;
  border: 1.5px solid var(--border);
  background: var(--bg);
  color: var(--ink);
  font-family: 'Inter', sans-serif;
  font-size: 12.5px;
  outline: none;
  box-sizing: border-box;
  transition: border-color 0.15s ease, box-shadow 0.15s ease;
}
.sa-input:focus, .sa-select:focus {
  border-color: var(--meadow);
  box-shadow: 0 0 0 3px var(--meadow-ring);
}

.sa-bulk-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  flex-wrap: wrap;
  padding: 10px 14px;
  margin-block-end: 12px;
  border-radius: 12px;
  background: var(--meadow-soft);
  border: 1px solid var(--meadow-border);
}

/* ── Responsive Table (@container) ─────────────────────────────────────────── */
.sa-table-wrap {
  container-type: inline-size;
  overflow: auto;
  overscroll-behavior: contain;
  scrollbar-gutter: stable;
  max-inline-size: 100%;
  max-block-size: min(640px, 72dvh);
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: 14px;
  box-shadow: var(--sa-shadow-sm);
}
.sa-table-wrap:focus-visible {
  outline: 2px solid var(--meadow);
  outline-offset: 2px;
}

.sa-table {
  width: 100%;
  border-collapse: separate;
  border-spacing: 0;
  font-size: 12.5px;
}

.sa-table thead {
  position: sticky;
  inset-block-start: 0;
  z-index: 3;
}

.sa-table th[scope="col"] {
  text-align: start;
  padding: 11px 14px;
  font-size: 10.5px;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.05em;
  color: var(--muted);
  background: var(--bg);
  border-block-end: 1px solid var(--border);
  white-space: nowrap;
}

.sa-table td,
.sa-table tbody th[scope="row"] {
  padding: 11px 14px;
  border-block-end: 1px solid var(--border-light);
  vertical-align: middle;
  text-align: start;
  font-weight: 500;
}

.sa-table tbody tr:last-child td,
.sa-table tbody tr:last-child th[scope="row"] {
  border-block-end: none;
}

.sa-table tbody tr:hover td,
.sa-table tbody tr:hover th[scope="row"] {
  background: var(--hover);
}

@container (width < 680px) {
  .sa-table,
  .sa-table tbody,
  .sa-table tr,
  .sa-table tbody th[scope="row"],
  .sa-table td {
    display: block;
    width: 100%;
  }
  .sa-table thead {
    display: none;
  }
  .sa-table tbody tr {
    padding: 10px 12px;
    border-block-end: 1px solid var(--border);
  }
  .sa-table tbody tr:last-child {
    border-block-end: none;
  }
  .sa-table tbody th[scope="row"] {
    position: sticky;
    inset-block-start: 0;
    z-index: 2;
    background: var(--surface);
    padding: 6px 4px 10px;
    margin-block-end: 6px;
    border-block-end: 1px solid var(--border-light);
  }
  .sa-table td {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    padding: 6px 4px;
    border-block-end: none;
    text-align: end;
  }
  .sa-table td[data-label]::before {
    content: attr(data-label);
    font-size: 10.5px;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.04em;
    color: var(--muted);
    text-align: start;
    flex-shrink: 0;
  }
  .sa-table td.sa-cell-actions {
    width: 100%;
    white-space: normal;
  }
}

/* ── Table Row Actions & Viewport-Aware Overflow Menu ──────────────────────── */
.sa-table th.sa-col-actions {
  text-align: end;
  width: 1%;
  white-space: nowrap;
}

.sa-table td.sa-cell-actions {
  width: 1%;
  white-space: nowrap;
  text-align: end;
}

.sa-table tbody tr.sa-row-disabled > th[scope="row"],
.sa-table tbody tr.sa-row-disabled > td:not(.sa-cell-actions) {
  opacity: 0.68;
}

.sa-row-actions {
  display: inline-flex;
  align-items: center;
  justify-content: flex-end;
  gap: 6px;
  flex-wrap: nowrap;
}

.sa-row-act-primary {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
  height: 30px;
  padding: 0 10px;
  border-radius: 8px;
  border: 1px solid var(--border);
  background: var(--surface);
  color: var(--ink);
  font-family: 'Inter', sans-serif;
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
  white-space: nowrap;
  transition: background 0.14s ease, border-color 0.14s ease, color 0.14s ease, box-shadow 0.14s ease, transform 0.12s ease;
}
.sa-row-act-primary:hover:not(:disabled) {
  background: var(--meadow-soft);
  border-color: var(--meadow-border);
  color: var(--meadow-text);
}
.sa-row-act-primary:active:not(:disabled) {
  transform: scale(0.97);
}
.sa-row-act-primary:focus-visible {
  outline: 2px solid var(--meadow);
  outline-offset: 2px;
}
.sa-row-act-primary:disabled {
  opacity: 0.48;
  cursor: not-allowed;
}

.sa-row-act-more {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 30px;
  height: 30px;
  padding: 0;
  border-radius: 8px;
  border: 1px solid var(--border);
  background: var(--surface);
  color: var(--muted);
  cursor: pointer;
  flex-shrink: 0;
  transition: background 0.14s ease, border-color 0.14s ease, color 0.14s ease, box-shadow 0.14s ease, transform 0.12s ease;
}
.sa-row-act-more:hover:not(:disabled) {
  background: var(--hover);
  border-color: var(--meadow-border);
  color: var(--ink);
}
.sa-row-act-more[aria-expanded="true"] {
  background: var(--meadow-soft);
  border-color: var(--meadow-border);
  color: var(--meadow-text);
  box-shadow: 0 0 0 2px var(--meadow-ring);
}
.sa-row-act-more:active:not(:disabled) {
  transform: scale(0.97);
}
.sa-row-act-more:focus-visible {
  outline: 2px solid var(--meadow);
  outline-offset: 2px;
}
.sa-row-act-more:disabled {
  opacity: 0.48;
  cursor: not-allowed;
}

.sa-action-popover {
  min-inline-size: 212px;
  max-inline-size: min(260px, calc(100dvw - 24px));
  padding: 5px;
  border-radius: 12px;
  border: 1px solid var(--border);
  background: var(--surface);
  color: var(--ink);
  box-shadow: 0 12px 32px rgba(10, 30, 20, 0.16), 0 2px 6px rgba(10, 30, 20, 0.08);
  text-align: start;
  white-space: normal;
  overflow: visible;
}

:root[data-mode="dark"] .sa-action-popover {
  box-shadow: 0 16px 40px rgba(0, 0, 0, 0.52), 0 2px 8px rgba(0, 0, 0, 0.32);
}

@supports (position-area: block-end) {
  [popover].sa-action-popover {
    inset: auto;
    margin: 0;
    margin-block: 6px;
    position-area: block-end span-inline-start;
    position-try-fallbacks: flip-block, flip-inline, flip-block flip-inline;
  }
}

@supports not (position-area: block-end) {
  [popover].sa-action-popover.sa-menu-positioned {
    position: fixed;
    inset: var(--sa-menu-top, auto) auto auto var(--sa-menu-left, 12px);
    margin: 0;
  }
}

.sa-action-popover.sa-menu-legacy {
  display: none;
  position: fixed;
  z-index: 10050;
  inset: var(--sa-menu-top, 16px) auto auto var(--sa-menu-left, 12px);
  margin: 0;
}
.sa-action-popover.sa-menu-legacy.sa-menu-legacy-open {
  display: block;
}

@media (prefers-reduced-motion: no-preference) {
  @supports selector(:popover-open) {
    [popover].sa-action-popover {
      opacity: 0;
      translate: 0 -4px;
      transition: opacity, translate, display, overlay;
      transition-duration: 0.13s;
      transition-behavior: allow-discrete;
    }
    [popover].sa-action-popover:popover-open {
      opacity: 1;
      translate: 0 0;
      transition-duration: 0.1s;
    }
    @starting-style {
      [popover].sa-action-popover:popover-open {
        opacity: 0;
        translate: 0 -4px;
      }
    }
  }
}

.sa-menu-head {
  padding: 6px 9px 7px;
  border-block-end: 1px solid var(--border-light);
  margin-block-end: 4px;
}
.sa-menu-head-title {
  font-size: 11.5px;
  font-weight: 700;
  color: var(--ink);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.sa-menu-head-sub {
  font-size: 10.5px;
  color: var(--muted);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  margin-top: 1px;
}

.sa-menu-list {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.sa-menu-item {
  display: flex;
  align-items: center;
  gap: 9px;
  width: 100%;
  padding: 7px 9px;
  border: none;
  border-radius: 8px;
  background: transparent;
  color: var(--ink);
  font-family: 'Inter', sans-serif;
  font-size: 12.5px;
  font-weight: 600;
  text-align: start;
  cursor: pointer;
  transition: background 0.12s ease, color 0.12s ease;
}
.sa-menu-item:hover:not(:disabled) {
  background: var(--hover);
}
.sa-menu-item:focus-visible {
  outline: 2px solid var(--meadow);
  outline-offset: -2px;
  background: var(--hover);
}
.sa-menu-item:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}

.sa-menu-item-icon {
  width: 16px;
  height: 16px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
  color: var(--muted);
}
.sa-menu-item:hover:not(:disabled) .sa-menu-item-icon {
  color: var(--ink);
}

.sa-menu-item-ok .sa-menu-item-icon {
  color: var(--status-ok-text);
}
.sa-menu-item-ok:hover:not(:disabled) {
  background: var(--status-ok-bg);
  color: var(--status-ok-text);
}
.sa-menu-item-ok:hover:not(:disabled) .sa-menu-item-icon {
  color: var(--status-ok-text);
}

.sa-menu-item-warn:hover:not(:disabled) .sa-menu-item-icon {
  color: var(--status-warn-text);
}

.sa-menu-item-danger {
  color: var(--status-err-text);
}
.sa-menu-item-danger .sa-menu-item-icon {
  color: var(--status-err-text);
}
.sa-menu-item-danger:hover:not(:disabled),
.sa-menu-item-danger:focus-visible {
  background: var(--status-err-bg);
  color: var(--status-err-text);
}
.sa-menu-item-danger:focus-visible {
  outline: 2px solid var(--status-err-text);
  outline-offset: -2px;
}
.sa-menu-item-danger:hover:not(:disabled) .sa-menu-item-icon {
  color: var(--status-err-text);
}

.sa-menu-item-hint {
  margin-inline-start: auto;
  font-size: 10.5px;
  font-weight: 600;
  color: var(--muted2);
}

.sa-menu-sep {
  border: none;
  border-block-start: 1px solid var(--border-light);
  margin: 4px 6px;
}

/* ── Native <dialog> Modal ─────────────────────────────────────────────────── */
dialog.sa-dialog {
  border: 1px solid var(--border);
  border-radius: 17px;
  padding: 0;
  background: var(--surface);
  color: var(--ink);
  width: min(560px, calc(100dvw - 24px));
  max-block-size: min(90dvh, 840px);
  box-shadow: 0 24px 64px rgba(0, 0, 0, 0.30);
  overflow: hidden;
}
dialog.sa-dialog.sa-dialog-wide {
  width: min(760px, calc(100dvw - 24px));
}
dialog.sa-dialog[open] {
  display: flex;
  flex-direction: column;
  margin: auto;
}
dialog.sa-dialog:modal {
  overscroll-behavior: contain;
}
dialog.sa-dialog::backdrop {
  overflow: hidden;
  overscroll-behavior: contain;
  background: var(--backdrop);
  backdrop-filter: blur(4px);
}

.sa-dialog-head {
  padding: clamp(14px, 3vw, 17px) clamp(16px, 3vw, 22px);
  border-block-end: 1px solid var(--border);
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
  flex-shrink: 0;
}
.sa-dialog-title {
  margin: 0;
  font-size: 16px;
  font-weight: 800;
  font-family: 'Sora', sans-serif;
  color: var(--ink);
}
.sa-dialog-body {
  padding: clamp(14px, 3vw, 22px);
  overflow-y: auto;
  overscroll-behavior: contain;
  flex: 1 1 auto;
}

.sa-diag-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 340px), 1fr));
  gap: 16px;
  margin-block-end: 18px;
}

@keyframes sa-pulse {
  0%, 100% { opacity: 1; transform: scale(1); }
  50% { opacity: 0.45; transform: scale(0.86); }
}
.sa-pulse-dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  display: inline-block;
  flex-shrink: 0;
  animation: sa-pulse 1.8s ease-in-out infinite;
}

@media (prefers-reduced-motion: reduce) {
  .sa-pulse-dot { animation: none; }
  .sa-dept-card, .sa-kpi, .sa-btn, .sa-hero-btn, .sa-row-act-primary, .sa-row-act-more, .sa-menu-item { transition: none; }
}

@media (pointer: coarse) {
  .sa-shell button:not(.sa-compact-chip):not(.mobile-bottom-nav-item):not(.sidebar-logout-btn):not(.sidebar-toggle),
  .sa-shell select,
  .sa-shell input:not([type="checkbox"]):not([type="radio"]):not([type="file"]),
  dialog.sa-dialog button:not(.sa-compact-chip),
  dialog.sa-dialog select,
  dialog.sa-dialog input:not([type="checkbox"]):not([type="radio"]):not([type="file"]) {
    min-block-size: 44px;
  }
  .sa-row-act-primary,
  .sa-row-act-more {
    min-block-size: 38px;
  }
  .sa-row-act-more {
    min-inline-size: 38px;
  }
  .sa-menu-item {
    min-block-size: 40px;
    padding: 9px 10px;
  }
}

@media (forced-colors: active) {
  .sa-hero,
  .sa-card,
  .sa-kpi,
  .sa-dept-card,
  .sa-btn,
  .sa-donut,
  .sa-row-act-primary,
  .sa-row-act-more,
  .sa-action-popover {
    border: 1px solid CanvasText;
  }
  .sa-shell button.sidebar-link[aria-current="page"],
  .sa-shell button.mobile-bottom-nav-item[aria-current="page"] {
    outline: 2px solid Highlight;
    border: 1px solid Highlight;
  }
}
`

export function ensureSuperAdminStyles() {
  if (typeof document === 'undefined') return
  let styleEl = document.getElementById('super-admin-style')
  if (!styleEl) {
    styleEl = document.createElement('style')
    styleEl.id = 'super-admin-style'
    document.head.appendChild(styleEl)
  }
  if (styleEl.textContent !== SUPER_ADMIN_CSS) {
    styleEl.textContent = SUPER_ADMIN_CSS
  }
}

export const SA_THEMES = [
  { id: 'default',    name: 'Meadow Green', color: '#15803D' },
  { id: 'ccs-orange', name: 'CCS Orange',   color: '#F97316' },
  { id: 'ceas-blue',  name: 'CEAS Blue',    color: '#0F2B6B' },
  { id: 'chtm-pink',  name: 'CHTM Pink',    color: '#EC4899' },
  { id: 'cahs-red',   name: 'CAHS Red',     color: '#DC1414' },
  { id: 'cba-yellow', name: 'CBA Yellow',   color: '#FFD426' },
  { id: 'blue',       name: 'Ocean Blue',   color: '#1D4ED8' },
  { id: 'purple',     name: 'Royal Purple', color: '#7E22CE' },
  { id: 'rose',       name: 'Rose Red',     color: '#BE123C' },
  { id: 'amber',      name: 'Sunset Amber', color: '#B45309' },
  { id: 'teal',       name: 'Teal',         color: '#0F766E' },
  { id: 'indigo',     name: 'Indigo',       color: '#4338CA' },
  { id: 'crimson',    name: 'Crimson',      color: '#B91C1C' },
  { id: 'slate',      name: 'Slate Gray',   color: '#334155' },
]

export const DEPT_ACCENT_PALETTE = [
  { color: '#EA580C', label: 'CCS Orange' },
  { color: '#CA8A04', label: 'CBA Gold' },
  { color: '#2563EB', label: 'CEAS Blue' },
  { color: '#DC2626', label: 'CAHS Red' },
  { color: '#DB2777', label: 'CHTM Pink' },
  { color: '#15803D', label: 'Emerald' },
  { color: '#4F46E5', label: 'Indigo' },
  { color: '#0F766E', label: 'Teal' },
  { color: '#7C3AED', label: 'Violet' },
]

const DEFAULT_DEPT_ACCENT_BY_CODE = {
  CCS: '#EA580C',
  CBA: '#CA8A04',
  CEAS: '#2563EB',
  CAHS: '#DC2626',
  CHTM: '#DB2777',
}

export function getDeptAccent(deptOrCode) {
  if (deptOrCode && typeof deptOrCode === 'object') {
    if (deptOrCode.accentColor) return deptOrCode.accentColor
    const c = String(deptOrCode.code || deptOrCode.displayCode || '').trim().toUpperCase()
    return DEFAULT_DEPT_ACCENT_BY_CODE[c] || '#15803D'
  }
  const code = String(deptOrCode || '').trim().toUpperCase()
  return DEFAULT_DEPT_ACCENT_BY_CODE[code] || '#15803D'
}

export function getDeptReadiness(dept) {
  const checks = [
    { key: 'dean', label: 'Dean', ok: (dept?.deans || []).length > 0 },
    { key: 'programs', label: 'Programs', ok: (dept?.programs || []).length > 0 },
    { key: 'rooms', label: 'Rooms', ok: (dept?.roomCount || 0) > 0 },
    { key: 'courses', label: 'Courses', ok: (dept?.courseCount || 0) > 0 },
  ]
  const score = checks.filter(c => c.ok).length
  const missing = checks.filter(c => !c.ok).map(c => c.label)
  return { score, total: checks.length, ready: score === checks.length, checks, missing }
}

export const GC_COLLEGE_PRESETS = [
  {
    code: 'CCS',
    name: 'College of Computer Studies',
    accentColor: '#EA580C',
    programs: [
      { code: 'BSCS', name: 'Bachelor of Science in Computer Science' },
      { code: 'BSIT', name: 'Bachelor of Science in Information Technology' },
      { code: 'BSEMC-GD', name: 'Bachelor of Science in Entertainment and Multimedia Computing – Game Development' },
      { code: 'BSEMC-DAT', name: 'Bachelor of Science in Entertainment and Multimedia Computing – Digital Animation' },
    ],
  },
  {
    code: 'CBA',
    name: 'College of Business and Accountancy',
    accentColor: '#CA8A04',
    programs: [
      { code: 'BSA', name: 'Bachelor of Science in Accountancy' },
      { code: 'BSCA', name: 'Bachelor of Science in Customs Administration' },
      { code: 'BSBA-FM', name: 'Bachelor of Science in Business Administration – Financial Management' },
      { code: 'BSBA-HRM', name: 'Bachelor of Science in Business Administration – Human Resource Management' },
      { code: 'BSBA-MM', name: 'Bachelor of Science in Business Administration – Marketing Management' },
    ],
  },
  {
    code: 'CAHS',
    name: 'College of Allied Health Studies',
    accentColor: '#DC2626',
    programs: [
      { code: 'BSN', name: 'Bachelor of Science in Nursing' },
      { code: 'BSM', name: 'Bachelor of Science in Midwifery' },
    ],
  },
  {
    code: 'CEAS',
    name: 'College of Education, Arts and Sciences',
    accentColor: '#2563EB',
    programs: [
      { code: 'BEED', name: 'Bachelor of Elementary Education' },
      { code: 'BSED-ENG', name: 'Bachelor of Secondary Education – English' },
      { code: 'BSED-FIL', name: 'Bachelor of Secondary Education – Filipino' },
      { code: 'BSED-MATH', name: 'Bachelor of Secondary Education – Mathematics' },
      { code: 'BSED-SCI', name: 'Bachelor of Secondary Education – Science' },
      { code: 'BSED-SOCSTUD', name: 'Bachelor of Secondary Education – Social Studies' },
      { code: 'BCAED', name: 'Bachelor of Culture and Arts Education' },
      { code: 'BPED', name: 'Bachelor of Physical Education' },
      { code: 'BACOMM', name: 'Bachelor of Arts in Communication' },
    ],
  },
  {
    code: 'CHTM',
    name: 'College of Hospitality and Tourism Management',
    accentColor: '#DB2777',
    programs: [
      { code: 'BSHM', name: 'Bachelor of Science in Hospitality Management' },
      { code: 'BSTM', name: 'Bachelor of Science in Tourism Management' },
    ],
  },
]

export const LABEL_STYLE = {
  display: 'block',
  fontSize: 10.5,
  fontWeight: 700,
  color: 'var(--muted)',
  textTransform: 'uppercase',
  letterSpacing: '0.05em',
  marginBottom: 5,
}

export function getDeptSeal(dept) {
  if (dept?.logoDataUrl) return dept.logoDataUrl
  if (dept?.code === 'CCS') return cssLogoImg
  return gcLogoImg
}

export function toProgramItems(dept) {
  const codes = Array.isArray(dept?.programs) ? dept.programs : []
  const names = dept?.programNames || {}
  return codes.map(code => ({ code, name: names[code] || code }))
}

export function fromProgramItems(items) {
  const programs = items.map(p => p.code)
  const programNames = {}
  items.forEach(p => {
    if (p.code) programNames[p.code] = p.name || p.code
  })
  return { programs, programNames }
}

export function getApiError(err, fallback = 'Something went wrong.') {
  const detail = err?.response?.data?.detail
  if (typeof detail === 'string' && detail.trim()) return detail
  if (Array.isArray(detail) && detail.length > 0) {
    return detail.map(d => d?.msg || JSON.stringify(d)).join('; ')
  }
  return err?.message || fallback
}

export function formatRelativeTime(iso) {
  if (!iso) return 'Never'
  const ts = Date.parse(iso)
  if (Number.isNaN(ts)) return '—'
  const diffSec = Math.round((Date.now() - ts) / 1000)
  if (diffSec < 45) return 'Just now'
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`
  if (diffSec < 86400 * 30) return `${Math.floor(diffSec / 86400)}d ago`
  return new Date(ts).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })
}

export function formatUptime(totalSec) {
  const s = Math.max(0, Math.floor(Number(totalSec) || 0))
  const d = Math.floor(s / 86400)
  const h = Math.floor((s % 86400) / 3600)
  const m = Math.floor((s % 3600) / 60)
  const rem = s % 60
  if (d > 0) return `${d}d ${h}h ${m}m`
  if (h > 0) return `${h}h ${m}m`
  if (m > 0) return `${m}m ${rem}s`
  return `${rem}s`
}

export async function copyToClipboard(text) {
  if (!text) return false
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    try {
      const ta = document.createElement('textarea')
      ta.value = text
      ta.style.position = 'fixed'
      ta.style.opacity = '0'
      document.body.appendChild(ta)
      ta.select()
      const ok = document.execCommand('copy')
      ta.remove()
      return ok
    } catch {
      return false
    }
  }
}

function escapeCsvCell(val) {
  let str = val == null ? '' : String(val)
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`
  }
  if (/[",\r\n]/.test(str)) {
    return `"${str.replaceAll('"', '""')}"`
  }
  return str
}

export function exportCsv(filename, headers, rows) {
  const lines = [
    headers.map(escapeCsvCell).join(','),
    ...rows.map(row => row.map(escapeCsvCell).join(',')),
  ]
  const blob = new Blob(['\uFEFF' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8;' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  URL.revokeObjectURL(url)
}

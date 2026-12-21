import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  saCreateAccount,
  saDeleteAccount,
  saListAccounts,
  saResetAccountPassword,
  saRevokeAccountSessions,
  saSetAccountStatus,
  saUpdateAccount,
} from '../../services/api'
import { DeptChip, RoleBadges, SaActionMenu, SaDialog, StatusPill } from './SuperAdmin.parts'
import ReadinessInfoBadge from '../../components/common/ReadinessInfoBadge'
import {
  copyToClipboard,
  exportCsv,
  formatRelativeTime,
  getApiError,
  getDeptAccent,
  LABEL_STYLE,
} from './superAdminUtils'

const ROLE_PRESETS = [
  {
    id: 'faculty',
    label: 'Faculty',
    desc: 'View teaching schedule & submit availability',
    flags: { isSuperAdmin: false, isAdmin: false, isFaculty: true, isCoordinator: false },
  },
  {
    id: 'chair',
    label: 'Program Chair',
    desc: 'Faculty + schedule drafting for 1 program',
    flags: { isSuperAdmin: false, isAdmin: false, isFaculty: true, isCoordinator: true },
  },
  {
    id: 'dean',
    label: 'Dean',
    desc: 'Department admin, solver, approvals & rules',
    flags: { isSuperAdmin: false, isAdmin: true, isFaculty: false, isCoordinator: false },
  },
  {
    id: 'dean_faculty',
    label: 'Dean + Faculty',
    desc: 'Department Dean who also teaches courses',
    flags: { isSuperAdmin: false, isAdmin: true, isFaculty: true, isCoordinator: false },
  },
  {
    id: 'super_admin',
    label: 'Super Admin',
    desc: 'System-wide college & account oversight',
    flags: { isSuperAdmin: true, isAdmin: false, isFaculty: false, isCoordinator: false },
  },
]

function presetFromAccount(acc) {
  if (!acc) return 'faculty'
  if (acc.isSuperAdmin) return 'super_admin'
  if (acc.isAdmin && acc.isFaculty) return 'dean_faculty'
  if (acc.isAdmin) return 'dean'
  if (acc.isCoordinator) return 'chair'
  return 'faculty'
}

function getInitials(name, email) {
  const src = (name || email || 'U').trim()
  const parts = src.replace(/,/g, ' ').split(/\s+/).filter(Boolean)
  if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase()
  return src.slice(0, 2).toUpperCase()
}

export default function AccountsTab({
  departments = [],
  currentUid = '',
  initialJump = null,
  onClearJump,
  onToast,
  onAccountsChanged,
}) {
  const [accounts, setAccounts] = useState([])
  const [summary, setSummary] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [busyUid, setBusyUid] = useState('')
  const [bulkBusy, setBulkBusy] = useState(false)
  const [selectedUids, setSelectedUids] = useState(() => new Set())

  // Filters
  const [search, setSearch] = useState('')
  const [deptFilter, setDeptFilter] = useState('ALL')
  const [roleFilter, setRoleFilter] = useState('ALL')
  const [statusFilter, setStatusFilter] = useState('ALL')

  // Create Dialog
  const [showCreate, setShowCreate] = useState(false)
  const [cPreset, setCPreset] = useState('faculty')
  const [cDept, setCDept] = useState('CCS')
  const [cProg, setCProg] = useState('')
  const [cName, setCName] = useState('')
  const [cEmail, setCEmail] = useState('')
  const [cPassword, setCPassword] = useState('')
  const [cFacultyType, setCFacultyType] = useState('full-time')
  const [cResult, setCResult] = useState(null)

  // Edit Dialog
  const [editTarget, setEditTarget] = useState(null)
  const [eName, setEName] = useState('')
  const [eDept, setEDept] = useState('CCS')
  const [ePreset, setEPreset] = useState('faculty')
  const [eProg, setEProg] = useState('')

  // Reset Password Dialog
  const [resetTarget, setResetTarget] = useState(null)
  const [rPassword, setRPassword] = useState('')
  const [rResult, setRResult] = useState(null)

  // Delete Dialog
  const [deleteTarget, setDeleteTarget] = useState(null)
  const [deleteProfile, setDeleteProfile] = useState(false)

  // Shared modal state
  const [submitting, setSubmitting] = useState(false)
  const [modalErr, setModalErr] = useState('')
  const [copiedPw, setCopiedPw] = useState(false)

  const deptByCode = useMemo(() => {
    const map = {}
    departments.forEach(d => {
      map[d.code] = d
    })
    return map
  }, [departments])

  const onAccountsChangedRef = useRef(onAccountsChanged)
  const onClearJumpRef = useRef(onClearJump)
  useEffect(() => {
    onAccountsChangedRef.current = onAccountsChanged
    onClearJumpRef.current = onClearJump
  }, [onAccountsChanged, onClearJump])

  const loadAccounts = useCallback(async ({ mutated = false } = {}) => {
    setLoading(true)
    setError('')
    try {
      const data = await saListAccounts()
      const list = Array.isArray(data?.accounts) ? data.accounts : []
      setAccounts(list)
      setSummary(data?.summary || null)
      onAccountsChangedRef.current?.(data, { mutated })
    } catch (err) {
      setError(getApiError(err, 'Could not load user accounts.'))
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    loadAccounts({ mutated: false })
  }, [loadAccounts])

  const openCreateDialog = useCallback((preferredDept = '') => {
    const defaultDept = preferredDept || (departments[0]?.code || 'CCS')
    const defaultProgs = departments.find(d => d.code === defaultDept)?.programs || []
    setCPreset('faculty')
    setCDept(defaultDept)
    setCProg(defaultProgs[0] || '')
    setCName('')
    setCEmail('')
    setCPassword('')
    setCFacultyType('full-time')
    setCResult(null)
    setModalErr('')
    setCopiedPw(false)
    setShowCreate(true)
  }, [departments])

  useEffect(() => {
    if (!initialJump) return
    if (initialJump.dept) setDeptFilter(initialJump.dept)
    if (initialJump.role) setRoleFilter(initialJump.role)
    if (initialJump.status) setStatusFilter(initialJump.status)
    if (initialJump.openCreate) {
      openCreateDialog(initialJump.dept || '')
    }
    onClearJumpRef.current?.()
  }, [initialJump, openCreateDialog])

  const cDeptPrograms = useMemo(() => {
    const found = departments.find(d => d.code === cDept)
    return Array.isArray(found?.programs) ? found.programs : []
  }, [departments, cDept])

  const eDeptPrograms = useMemo(() => {
    const found = departments.find(d => d.code === eDept)
    return Array.isArray(found?.programs) ? found.programs : []
  }, [departments, eDept])

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase()
    return accounts.filter(acc => {
      if (deptFilter !== 'ALL' && acc.department !== deptFilter) return false
      if (statusFilter === 'ACTIVE' && acc.disabled) return false
      if (statusFilter === 'DISABLED' && !acc.disabled) return false
      if (roleFilter === 'SUPER_ADMIN' && !acc.isSuperAdmin) return false
      if (roleFilter === 'DEAN' && !acc.isAdmin) return false
      if (roleFilter === 'CHAIR' && !acc.isCoordinator) return false
      if (roleFilter === 'FACULTY' && !acc.isFaculty) return false
      if (!q) return true
      return (
        (acc.displayName || '').toLowerCase().includes(q) ||
        (acc.email || '').toLowerCase().includes(q) ||
        (acc.department || '').toLowerCase().includes(q) ||
        (acc.coordinatorProgram || '').toLowerCase().includes(q)
      )
    })
  }, [accounts, search, deptFilter, roleFilter, statusFilter])

  const allVisibleSelected = filtered.length > 0 && filtered.every(a => selectedUids.has(a.uid))

  function toggleSelectAllVisible() {
    setSelectedUids(prev => {
      const next = new Set(prev)
      if (allVisibleSelected) {
        filtered.forEach(a => next.delete(a.uid))
      } else {
        filtered.forEach(a => next.add(a.uid))
      }
      return next
    })
  }

  function toggleSelectRow(uid) {
    setSelectedUids(prev => {
      const next = new Set(prev)
      if (next.has(uid)) next.delete(uid)
      else next.add(uid)
      return next
    })
  }

  function handleExportCsv(rowsToExport) {
    const list = rowsToExport || filtered
    const dateTag = new Date().toISOString().slice(0, 10)
    const headers = ['Display Name', 'Email', 'Department', 'Roles', 'Program', 'Status', 'Archived', 'Last Sign-In']
    const rows = list.map(a => {
      const roles = []
      if (a.isSuperAdmin) roles.push('Super Admin')
      if (a.isAdmin) roles.push('Dean')
      if (a.isCoordinator) roles.push('Program Chair')
      if (a.isFaculty && !a.isCoordinator) roles.push('Faculty')
      return [
        a.displayName || '',
        a.email || '',
        deptByCode[a.department]?.displayCode || a.department || '',
        roles.join(' + ') || 'User',
        a.coordinatorProgram || '',
        a.disabled ? 'Disabled' : 'Active',
        a.archived ? 'Yes' : 'No',
        a.lastSignInAt || 'Never',
      ]
    })
    exportCsv(`assigna-accounts-${dateTag}.csv`, headers, rows)
    onToast?.(`Exported ${list.length} account${list.length === 1 ? '' : 's'} to CSV.`)
  }

  async function handleBulkStatus(disabled) {
    const targets = accounts.filter(a => selectedUids.has(a.uid) && !(disabled && currentUid && a.uid === currentUid))
    if (targets.length === 0) return
    setBulkBusy(true)
    try {
      const results = await Promise.allSettled(targets.map(a => saSetAccountStatus(a.uid, disabled)))
      const ok = results.filter(r => r.status === 'fulfilled').length
      const fail = results.length - ok
      onToast?.(
        `${disabled ? 'Suspended' : 'Enabled'} ${ok} account${ok === 1 ? '' : 's'}${fail ? ` (${fail} failed)` : ''}.`,
        fail && !ok ? 'err' : 'ok',
      )
      setSelectedUids(new Set())
      await loadAccounts({ mutated: true })
    } finally {
      setBulkBusy(false)
    }
  }

  async function handleBulkRevoke() {
    const targets = accounts.filter(a => selectedUids.has(a.uid))
    if (targets.length === 0) return
    setBulkBusy(true)
    try {
      const results = await Promise.allSettled(targets.map(a => saRevokeAccountSessions(a.uid)))
      const ok = results.filter(r => r.status === 'fulfilled').length
      onToast?.(`Revoked active login sessions for ${ok} selected account${ok === 1 ? '' : 's'}.`)
      setSelectedUids(new Set())
    } finally {
      setBulkBusy(false)
    }
  }

  async function handleCreateSubmit(e) {
    e.preventDefault()
    const preset = ROLE_PRESETS.find(p => p.id === cPreset) || ROLE_PRESETS[0]
    if (preset.flags.isCoordinator && !cProg.trim()) {
      setModalErr('Select or enter a program for the Program Chair role.')
      return
    }
    setSubmitting(true)
    setModalErr('')
    try {
      const res = await saCreateAccount({
        name: cName.trim(),
        email: cEmail.trim(),
        password: cPassword.trim() || null,
        department: cDept,
        ...preset.flags,
        coordinatorProgram: preset.flags.isCoordinator ? cProg.trim().toUpperCase() : null,
        facultyType: cFacultyType,
      })
      await loadAccounts({ mutated: true })
      if (res?.tempPassword) {
        setCResult(res)
      } else {
        setShowCreate(false)
        onToast?.(`Created account ${res.email}.`)
      }
    } catch (err) {
      setModalErr(getApiError(err, 'Failed to create user account.'))
    } finally {
      setSubmitting(false)
    }
  }

  function openEditDialog(acc) {
    const pId = presetFromAccount(acc)
    const progs = departments.find(d => d.code === acc.department)?.programs || []
    setEditTarget(acc)
    setEName(acc.displayName || '')
    setEDept(acc.department || 'CCS')
    setEPreset(pId)
    setEProg(acc.coordinatorProgram || progs[0] || '')
    setModalErr('')
  }

  async function handleEditSubmit(e) {
    e.preventDefault()
    if (!editTarget) return
    const preset = ROLE_PRESETS.find(p => p.id === ePreset) || ROLE_PRESETS[0]
    if (preset.flags.isCoordinator && !eProg.trim()) {
      setModalErr('Program is required when assigning Program Chair role.')
      return
    }
    setSubmitting(true)
    setModalErr('')
    try {
      await saUpdateAccount(editTarget.uid, {
        displayName: eName.trim(),
        department: eDept,
        ...preset.flags,
        coordinatorProgram: preset.flags.isCoordinator ? eProg.trim().toUpperCase() : null,
      })
      setEditTarget(null)
      onToast?.(`Updated ${editTarget.email}.`)
      await loadAccounts({ mutated: true })
    } catch (err) {
      setModalErr(getApiError(err, 'Failed to update account.'))
    } finally {
      setSubmitting(false)
    }
  }

  async function handleToggleStatus(acc) {
    setBusyUid(acc.uid)
    try {
      await saSetAccountStatus(acc.uid, !acc.disabled)
      onToast?.(acc.disabled ? `Re-enabled ${acc.email}.` : `Suspended ${acc.email} and revoked active sessions.`)
      await loadAccounts({ mutated: true })
    } catch (err) {
      onToast?.(getApiError(err, 'Could not change account status.'), 'err')
    } finally {
      setBusyUid('')
    }
  }

  async function handleRevokeSessions(acc) {
    setBusyUid(acc.uid)
    try {
      await saRevokeAccountSessions(acc.uid)
      onToast?.(`Revoked active sessions for ${acc.email}.`)
    } catch (err) {
      onToast?.(getApiError(err, 'Could not revoke sessions.'), 'err')
    } finally {
      setBusyUid('')
    }
  }

  function openResetDialog(acc) {
    setResetTarget(acc)
    setRPassword('')
    setRResult(null)
    setModalErr('')
    setCopiedPw(false)
  }

  async function handleResetSubmit(e) {
    e.preventDefault()
    if (!resetTarget) return
    setSubmitting(true)
    setModalErr('')
    try {
      const res = await saResetAccountPassword(resetTarget.uid, rPassword.trim() || null)
      if (res?.tempPassword) {
        setRResult(res)
      } else {
        const email = resetTarget.email
        setResetTarget(null)
        onToast?.(`Updated password for ${email} and revoked active sessions.`)
      }
    } catch (err) {
      setModalErr(getApiError(err, 'Failed to reset password.'))
    } finally {
      setSubmitting(false)
    }
  }

  function openDeleteDialog(acc) {
    setDeleteTarget(acc)
    setDeleteProfile(false)
    setModalErr('')
  }

  async function handleDeleteConfirm(e) {
    e.preventDefault()
    if (!deleteTarget) return
    setSubmitting(true)
    setModalErr('')
    try {
      const email = deleteTarget.email
      await saDeleteAccount(deleteTarget.uid, deleteProfile)
      setDeleteTarget(null)
      onToast?.(`Deleted account ${email}.`)
      await loadAccounts({ mutated: true })
    } catch (err) {
      setModalErr(getApiError(err, 'Could not delete account.'))
    } finally {
      setSubmitting(false)
    }
  }

  const hasActiveFilter = search.trim() || deptFilter !== 'ALL' || roleFilter !== 'ALL' || statusFilter !== 'ALL'

  const summaryCards = [
    {
      label: 'Total Accounts',
      val: summary?.total ?? accounts.length,
      accent: 'var(--meadow)',
      soft: 'var(--meadow-soft)',
      text: 'var(--meadow-text)',
      border: 'var(--meadow-border)',
      active: roleFilter === 'ALL' && statusFilter === 'ALL',
      onClick: () => { setRoleFilter('ALL'); setStatusFilter('ALL') },
    },
    {
      label: 'Active',
      val: summary?.active ?? 0,
      accent: 'var(--sa-emerald)',
      soft: 'var(--sa-emerald-soft)',
      text: 'var(--sa-emerald-text)',
      border: 'var(--sa-emerald-border)',
      active: statusFilter === 'ACTIVE',
      onClick: () => setStatusFilter(s => (s === 'ACTIVE' ? 'ALL' : 'ACTIVE')),
    },
    {
      label: 'Disabled',
      val: summary?.disabled ?? 0,
      accent: 'var(--sa-rose)',
      soft: 'var(--sa-rose-soft)',
      text: 'var(--sa-rose-text)',
      border: 'var(--sa-rose-border)',
      active: statusFilter === 'DISABLED',
      onClick: () => setStatusFilter(s => (s === 'DISABLED' ? 'ALL' : 'DISABLED')),
    },
    {
      label: 'Deans',
      val: summary?.deans ?? 0,
      accent: 'var(--sa-amber)',
      soft: 'var(--sa-amber-soft)',
      text: 'var(--sa-amber-text)',
      border: 'var(--sa-amber-border)',
      active: roleFilter === 'DEAN',
      onClick: () => setRoleFilter(r => (r === 'DEAN' ? 'ALL' : 'DEAN')),
    },
    {
      label: 'Program Chairs',
      val: summary?.coordinators ?? 0,
      accent: 'var(--sa-blue)',
      soft: 'var(--sa-blue-soft)',
      text: 'var(--sa-blue-text)',
      border: 'var(--sa-blue-border)',
      active: roleFilter === 'CHAIR',
      onClick: () => setRoleFilter(r => (r === 'CHAIR' ? 'ALL' : 'CHAIR')),
    },
    {
      label: 'Super Admins',
      val: summary?.superAdmins ?? 0,
      accent: 'var(--sa-violet)',
      soft: 'var(--sa-violet-soft)',
      text: 'var(--sa-violet-text)',
      border: 'var(--sa-violet-border)',
      active: roleFilter === 'SUPER_ADMIN',
      onClick: () => setRoleFilter(r => (r === 'SUPER_ADMIN' ? 'ALL' : 'SUPER_ADMIN')),
    },
  ]

  return (
    <div>
      <div id="tour-sa-accounts-head" className="sa-section-head">
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <h1 style={{ margin: 0, fontSize: 'clamp(20px, 3.6vw, 24px)', fontWeight: 800, fontFamily: "'Sora', sans-serif", color: 'var(--ink)' }}>
            Account Control &amp; Access
          </h1>
          <ReadinessInfoBadge
            label="About Account Control"
            title="Account Control & Access"
            items={[
              { key: 'roles', label: 'Role tiers', text: 'Assign Faculty, Program Chair, Dean, Dean + Faculty, or Super Admin access.' },
              { key: 'actions', label: 'Actions', text: 'Suspend access, revoke sessions, reset passwords, or export filtered accounts to CSV.' },
            ]}
          />
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button type="button" className="sa-btn" onClick={() => handleExportCsv(filtered)} disabled={filtered.length === 0}>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden="true">
              <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/>
            </svg>
            Export CSV
          </button>
          <button type="button" className="sa-btn" onClick={() => loadAccounts({ mutated: false })} disabled={loading}>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden="true">
              <path d="M23 4v6h-6"/><path d="M1 20v-6h6"/><path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15"/>
            </svg>
            Refresh
          </button>
          <button
            type="button"
            className="sa-btn sa-btn-primary"
            onClick={() => openCreateDialog(deptFilter !== 'ALL' ? deptFilter : '')}
          >
            + Create Account
          </button>
        </div>
      </div>

      {/* Clickable Color-Coded Summary KPI Strip (Balanced 3x2 grid) */}
      <div id="tour-sa-accounts-kpis" className="sa-kpi-grid" style={{ marginBottom: 16 }}>
        {summaryCards.map(item => (
          <button
            key={item.label}
            type="button"
            className={`sa-kpi${item.active ? ' is-active' : ''}`}
            onClick={item.onClick}
            title="Click to filter"
            style={{ '--kpi-accent': item.accent, '--kpi-border': item.border }}
          >
            <div>
              <div style={{ fontSize: 10.5, fontWeight: 700, color: 'var(--muted)', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                {item.label}
              </div>
              <div className="sa-kpi-num">
                {loading && !summary ? '—' : item.val}
              </div>
            </div>
            {item.active && (
              <span style={{
                fontSize: 10.5, fontWeight: 800, padding: '2px 8px', borderRadius: 99,
                background: item.soft, border: `1px solid ${item.border}`, color: item.text,
              }}>
                Filtered
              </span>
            )}
          </button>
        ))}
      </div>

      {/* Filter Toolbar */}
      <div id="tour-sa-accounts-toolbar" className="sa-toolbar">
        <div style={{ flex: '1 1 220px', minWidth: 0 }}>
          <input
            type="search"
            className="sa-input"
            aria-label="Search accounts"
            style={{ background: 'var(--surface)' }}
            value={search}
            onChange={e => setSearch(e.target.value)}
            placeholder="Search name, email, or program…"
          />
        </div>
        <select
          className="sa-select"
          aria-label="Filter by department"
          style={{ width: 'auto', minWidth: 145, background: 'var(--surface)' }}
          value={deptFilter}
          onChange={e => setDeptFilter(e.target.value)}
        >
          <option value="ALL">All Departments</option>
          {departments.map(d => (
            <option key={d.code} value={d.code}>
              {d.displayCode || d.code} — {d.name}
            </option>
          ))}
        </select>
        <select
          className="sa-select"
          aria-label="Filter by role"
          style={{ width: 'auto', minWidth: 135, background: 'var(--surface)' }}
          value={roleFilter}
          onChange={e => setRoleFilter(e.target.value)}
        >
          <option value="ALL">All Roles</option>
          <option value="SUPER_ADMIN">Super Admin</option>
          <option value="DEAN">Dean</option>
          <option value="CHAIR">Program Chair</option>
          <option value="FACULTY">Faculty</option>
        </select>
        <select
          className="sa-select"
          aria-label="Filter by status"
          style={{ width: 'auto', minWidth: 120, background: 'var(--surface)' }}
          value={statusFilter}
          onChange={e => setStatusFilter(e.target.value)}
        >
          <option value="ALL">All Status</option>
          <option value="ACTIVE">Active</option>
          <option value="DISABLED">Disabled</option>
        </select>
        {hasActiveFilter && (
          <button
            type="button"
            className="sa-btn"
            onClick={() => { setSearch(''); setDeptFilter('ALL'); setRoleFilter('ALL'); setStatusFilter('ALL') }}
          >
            Reset Filters
          </button>
        )}
      </div>

      {/* Contextual Bulk Action Bar */}
      {selectedUids.size > 0 && (
        <div className="sa-bulk-bar" role="region" aria-label="Bulk account actions">
          <div style={{ fontSize: 12.5, fontWeight: 700, color: 'var(--meadow-text)' }}>
            {selectedUids.size} account{selectedUids.size === 1 ? '' : 's'} selected
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
            <button
              type="button"
              className="sa-btn sa-compact-chip"
              style={{ padding: '6px 10px', fontSize: 12 }}
              disabled={bulkBusy}
              onClick={() => handleBulkStatus(false)}
            >
              Enable Selected
            </button>
            <button
              type="button"
              className="sa-btn sa-compact-chip"
              style={{ padding: '6px 10px', fontSize: 12 }}
              disabled={bulkBusy}
              onClick={() => handleBulkStatus(true)}
            >
              Disable Selected
            </button>
            <button
              type="button"
              className="sa-btn sa-compact-chip"
              style={{ padding: '6px 10px', fontSize: 12 }}
              disabled={bulkBusy}
              onClick={handleBulkRevoke}
            >
              Revoke Sessions
            </button>
            <button
              type="button"
              className="sa-btn sa-compact-chip"
              style={{ padding: '6px 10px', fontSize: 12 }}
              disabled={bulkBusy}
              onClick={() => handleExportCsv(accounts.filter(a => selectedUids.has(a.uid)))}
            >
              Export Selected
            </button>
            <button
              type="button"
              className="sa-btn sa-compact-chip"
              style={{ padding: '6px 10px', fontSize: 12 }}
              onClick={() => setSelectedUids(new Set())}
            >
              Clear
            </button>
          </div>
        </div>
      )}

      {error && (
        <div style={{
          marginBottom: 14, padding: '10px 14px', borderRadius: 10,
          background: 'var(--status-err-bg)', border: '1px solid var(--status-err-border)',
          color: 'var(--status-err-text)', fontSize: 12.5, fontWeight: 600,
        }}>
          {error}
        </div>
      )}

      {/* Accounts Responsive Table */}
      <div className="sa-table-wrap" tabIndex={0} role="region" aria-label="System user accounts">
        <table className="sa-table">
          <thead>
            <tr>
              <th scope="col" style={{ width: 38 }}>
                <input
                  type="checkbox"
                  aria-label="Select all visible accounts"
                  checked={allVisibleSelected}
                  onChange={toggleSelectAllVisible}
                />
              </th>
              <th scope="col">Account</th>
              <th scope="col">Roles</th>
              <th scope="col">Department</th>
              <th scope="col">Status</th>
              <th scope="col">Last Sign-In</th>
              <th scope="col" className="sa-col-actions">Actions</th>
            </tr>
          </thead>
          <tbody>
            {loading && accounts.length === 0 ? (
              <tr>
                <td colSpan={7} style={{ textAlign: 'center', padding: 36, color: 'var(--muted)' }}>
                  Loading system accounts…
                </td>
              </tr>
            ) : filtered.length === 0 ? (
              <tr>
                <td colSpan={7} style={{ textAlign: 'center', padding: 36, color: 'var(--muted)' }}>
                  No accounts match your current filters.
                </td>
              </tr>
            ) : filtered.map(acc => {
              const isSelf = Boolean(currentUid && acc.uid === currentUid)
              const busy = busyUid === acc.uid || bulkBusy
              const deptObj = deptByCode[acc.department] || acc.department
              const deptAccent = acc.isSuperAdmin ? '#7C3AED' : getDeptAccent(deptObj)
              const checked = selectedUids.has(acc.uid)
              return (
                <tr key={acc.uid} className={acc.disabled ? 'sa-row-disabled' : undefined}>
                  <td data-label="Select">
                    <input
                      type="checkbox"
                      aria-label={`Select ${acc.displayName || acc.email}`}
                      checked={checked}
                      onChange={() => toggleSelectRow(acc.uid)}
                    />
                  </td>
                  <th scope="row">
                    <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
                      <div style={{
                        width: 34, height: 34, borderRadius: 10, flexShrink: 0,
                        background: `color-mix(in oklab, ${deptAccent} 15%, var(--surface))`,
                        border: `1px solid color-mix(in oklab, ${deptAccent} 36%, var(--surface))`,
                        color: 'var(--ink)',
                        display: 'flex', alignItems: 'center', justifyContent: 'center',
                        fontSize: 11.5, fontWeight: 800,
                      }}>
                        {getInitials(acc.displayName, acc.email)}
                      </div>
                      <div style={{ minWidth: 0 }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                          <span style={{ fontWeight: 700, color: 'var(--ink)', fontSize: 13 }}>
                            {acc.displayName}
                          </span>
                          {isSelf && (
                            <span style={{
                              fontSize: 10, fontWeight: 800, padding: '1px 6px', borderRadius: 5,
                              background: 'var(--meadow-soft)', color: 'var(--meadow-text)',
                              border: '1px solid var(--meadow-border)',
                            }}>
                              You
                            </span>
                          )}
                        </div>
                        <div style={{ fontSize: 11.5, color: 'var(--muted)', overflowWrap: 'anywhere' }}>
                          {acc.email}
                        </div>
                      </div>
                    </div>
                  </th>
                  <td data-label="Roles">
                    <RoleBadges account={acc} />
                  </td>
                  <td data-label="Department">
                    <DeptChip
                      department={deptObj}
                      label={deptByCode[acc.department]?.displayCode || acc.department}
                    />
                  </td>
                  <td data-label="Status">
                    <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                      <StatusPill
                        tone={acc.disabled ? 'err' : 'ok'}
                        label={acc.disabled ? 'Disabled' : 'Active'}
                      />
                      {acc.archived && (
                        <StatusPill tone="neutral" label="Archived" />
                      )}
                    </div>
                  </td>
                  <td data-label="Last Sign-In" title={acc.lastSignInAt ? new Date(acc.lastSignInAt).toLocaleString() : 'Never signed in'}>
                    <span style={{ fontSize: 12, color: 'var(--muted)' }}>
                      {formatRelativeTime(acc.lastSignInAt)}
                    </span>
                  </td>
                  <td data-label="Actions" className="sa-cell-actions">
                    <div className="sa-row-actions">
                      <button
                        type="button"
                        className="sa-row-act-primary sa-compact-chip"
                        aria-label={`Edit ${acc.displayName || acc.email}`}
                        onClick={() => openEditDialog(acc)}
                        disabled={busy}
                      >
                        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                          <path d="M12 20h9" />
                          <path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4Z" />
                        </svg>
                        <span>Edit</span>
                      </button>
                      <SaActionMenu
                        triggerLabel={`More actions for ${acc.displayName || acc.email}`}
                        headerTitle={acc.displayName}
                        headerSubtitle={acc.email}
                        disabled={busy}
                        busy={busyUid === acc.uid}
                        groups={[
                          [
                            {
                              id: 'reset-pw',
                              label: 'Reset Password',
                              opensDialog: true,
                              icon: (
                                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
                                  <circle cx="7.5" cy="15.5" r="4.5" />
                                  <path d="m10.85 12.15 9.15-9.15" />
                                  <path d="m18 5 3 3" />
                                  <path d="m15 8 2.5 2.5" />
                                </svg>
                              ),
                              onSelect: () => openResetDialog(acc),
                            },
                            {
                              id: 'revoke-sessions',
                              label: 'Revoke Sessions',
                              tone: 'warn',
                              icon: (
                                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
                                  <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
                                  <polyline points="16 17 21 12 16 7" />
                                  <line x1="21" y1="12" x2="9" y2="12" />
                                </svg>
                              ),
                              onSelect: () => handleRevokeSessions(acc),
                            },
                          ],
                          [
                            acc.disabled
                              ? {
                                  id: 'toggle-status',
                                  label: 'Enable Account',
                                  tone: 'ok',
                                  icon: (
                                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
                                      <circle cx="12" cy="12" r="9.5" />
                                      <polyline points="8.5 12.5 11 15 15.5 9.5" />
                                    </svg>
                                  ),
                                  onSelect: () => handleToggleStatus(acc),
                                }
                              : {
                                  id: 'toggle-status',
                                  label: 'Disable Account',
                                  tone: 'warn',
                                  disabled: isSelf,
                                  hint: isSelf ? 'You' : undefined,
                                  title: isSelf ? 'Cannot disable your own active account' : undefined,
                                  icon: (
                                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
                                      <circle cx="12" cy="12" r="9.5" />
                                      <line x1="5.3" y1="5.3" x2="18.7" y2="18.7" />
                                    </svg>
                                  ),
                                  onSelect: () => handleToggleStatus(acc),
                                },
                          ],
                          [
                            {
                              id: 'delete',
                              label: 'Delete Account',
                              tone: 'danger',
                              opensDialog: true,
                              disabled: isSelf,
                              hint: isSelf ? 'You' : undefined,
                              title: isSelf ? 'Cannot delete your own account' : undefined,
                              icon: (
                                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
                                  <polyline points="3 6 5 6 21 6" />
                                  <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
                                </svg>
                              ),
                              onSelect: () => openDeleteDialog(acc),
                            },
                          ],
                        ]}
                      />
                    </div>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>

      {/* Create Account Dialog */}
      <SaDialog
        open={showCreate}
        wide
        title={cResult ? 'Account Provisioned' : 'Create User Account'}
        subtitle={cResult ? 'Copy and share the one-time temporary password securely.' : 'Provision any role across Gordon College departments.'}
        closeDisabled={submitting}
        onClose={() => setShowCreate(false)}
      >
        {cResult ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div style={{
              padding: 14, borderRadius: 12,
              background: 'var(--status-ok-bg)', border: '1px solid var(--status-ok-border)',
              color: 'var(--status-ok-text)', fontSize: 13, fontWeight: 600,
            }}>
              Account created for <strong>{cResult.displayName}</strong> ({cResult.email}) in <strong>{cResult.claims?.department}</strong>.
            </div>
            <div style={{
              padding: 14, borderRadius: 12, background: 'var(--bg)', border: '1.5px solid var(--border)',
              display: 'flex', flexDirection: 'column', gap: 8,
            }}>
              <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--muted)', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                One-Time Temporary Password (Shown Once)
              </div>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}>
                <code style={{ fontSize: 16, fontWeight: 800, color: 'var(--ink)', letterSpacing: '0.04em' }}>
                  {cResult.tempPassword}
                </code>
                <button
                  type="button"
                  className="sa-btn sa-btn-soft"
                  onClick={async () => {
                    const ok = await copyToClipboard(cResult.tempPassword)
                    if (ok) setCopiedPw(true)
                  }}
                >
                  {copiedPw ? 'Copied!' : 'Copy Password'}
                </button>
              </div>
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
              <button type="button" className="sa-btn sa-btn-primary" onClick={() => setShowCreate(false)}>
                Done
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleCreateSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div>
              <span style={LABEL_STYLE}>Account Role *</span>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 135px), 1fr))', gap: 8 }}>
                {ROLE_PRESETS.map(preset => {
                  const active = cPreset === preset.id
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => { setCPreset(preset.id); setModalErr('') }}
                      style={{
                        textAlign: 'start',
                        padding: '10px 11px',
                        borderRadius: 10,
                        border: `1.5px solid ${active ? 'var(--meadow)' : 'var(--border)'}`,
                        background: active ? 'var(--meadow-soft)' : 'var(--bg)',
                        color: 'var(--ink)',
                        cursor: 'pointer',
                        display: 'flex', flexDirection: 'column', gap: 3,
                      }}
                    >
                      <span style={{ fontSize: 12.5, fontWeight: 700, color: active ? 'var(--meadow-text)' : 'var(--ink)' }}>
                        {preset.label}
                      </span>
                      <span style={{ fontSize: 11, color: 'var(--muted)', lineHeight: 1.3 }}>
                        {preset.desc}
                      </span>
                    </button>
                  )
                })}
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 200px), 1fr))', gap: 10 }}>
              <div>
                <label htmlFor="sa-c-name" style={LABEL_STYLE}>Full Name *</label>
                <input
                  id="sa-c-name"
                  className="sa-input"
                  value={cName}
                  onChange={e => setCName(e.target.value)}
                  placeholder="DELA CRUZ, JUAN"
                  autoFocus
                  required
                />
              </div>
              <div>
                <label htmlFor="sa-c-email" style={LABEL_STYLE}>Email Address *</label>
                <input
                  id="sa-c-email"
                  className="sa-input"
                  value={cEmail}
                  onChange={e => setCEmail(e.target.value)}
                  placeholder="juan.delacruz@gordoncollege.edu.ph"
                  required
                />
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 180px), 1fr))', gap: 10 }}>
              <div>
                <label htmlFor="sa-c-dept" style={LABEL_STYLE}>Department *</label>
                <select
                  id="sa-c-dept"
                  className="sa-select"
                  value={cDept}
                  onChange={e => {
                    const nextDept = e.target.value
                    setCDept(nextDept)
                    const progs = departments.find(d => d.code === nextDept)?.programs || []
                    setCProg(progs[0] || '')
                  }}
                >
                  {departments.map(d => (
                    <option key={d.code} value={d.code}>
                      {d.displayCode || d.code} — {d.name}
                    </option>
                  ))}
                </select>
              </div>

              {cPreset === 'chair' && (
                <div>
                  <label htmlFor="sa-c-prog" style={LABEL_STYLE}>Coordinator Program *</label>
                  {cDeptPrograms.length > 0 ? (
                    <select
                      id="sa-c-prog"
                      className="sa-select"
                      value={cProg}
                      onChange={e => setCProg(e.target.value)}
                      required
                    >
                      <option value="">Select program…</option>
                      {cDeptPrograms.map(p => <option key={p} value={p}>{p}</option>)}
                    </select>
                  ) : (
                    <input
                      id="sa-c-prog"
                      className="sa-input"
                      value={cProg}
                      onChange={e => setCProg(e.target.value.toUpperCase())}
                      placeholder="e.g. BSCS"
                      required
                    />
                  )}
                </div>
              )}

              {(cPreset === 'faculty' || cPreset === 'chair' || cPreset === 'dean_faculty') && (
                <div>
                  <label htmlFor="sa-c-type" style={LABEL_STYLE}>Employment Status</label>
                  <select
                    id="sa-c-type"
                    className="sa-select"
                    value={cFacultyType}
                    onChange={e => setCFacultyType(e.target.value)}
                  >
                    <option value="full-time">Full-Time</option>
                    <option value="part-time">Part-Time</option>
                  </select>
                </div>
              )}
            </div>

            <div>
              <label htmlFor="sa-c-pw" style={LABEL_STYLE}>Initial Password (Optional)</label>
              <input
                id="sa-c-pw"
                type="password"
                className="sa-input"
                value={cPassword}
                onChange={e => setCPassword(e.target.value)}
                minLength={cPassword ? 6 : undefined}
                placeholder="Leave blank to auto-generate a secure one-time temporary password"
              />
            </div>

            {modalErr && (
              <div style={{ fontSize: 12, color: 'var(--status-err-text)', fontWeight: 600 }}>
                {modalErr}
              </div>
            )}

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 4 }}>
              <button type="button" className="sa-btn" onClick={() => setShowCreate(false)} disabled={submitting}>
                Cancel
              </button>
              <button type="submit" className="sa-btn sa-btn-primary" disabled={submitting}>
                {submitting ? 'Creating…' : 'Create Account'}
              </button>
            </div>
          </form>
        )}
      </SaDialog>

      {/* Edit Account Dialog */}
      <SaDialog
        open={Boolean(editTarget)}
        title="Edit Account & Roles"
        subtitle={editTarget?.email || ''}
        closeDisabled={submitting}
        onClose={() => setEditTarget(null)}
      >
        <form onSubmit={handleEditSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div>
            <label htmlFor="sa-e-name" style={LABEL_STYLE}>Display Name *</label>
            <input
              id="sa-e-name"
              className="sa-input"
              value={eName}
              onChange={e => setEName(e.target.value)}
              autoFocus
              required
            />
          </div>

          <div>
            <label htmlFor="sa-e-dept" style={LABEL_STYLE}>Department *</label>
            <select
              id="sa-e-dept"
              className="sa-select"
              value={eDept}
              onChange={e => {
                const nextDept = e.target.value
                setEDept(nextDept)
                const progs = departments.find(d => d.code === nextDept)?.programs || []
                if (ePreset === 'chair' && progs.length > 0 && !progs.includes(eProg)) {
                  setEProg(progs[0])
                }
              }}
            >
              {departments.map(d => (
                <option key={d.code} value={d.code}>
                  {d.displayCode || d.code} — {d.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="sa-e-role" style={LABEL_STYLE}>Role Assignment *</label>
            <select
              id="sa-e-role"
              className="sa-select"
              value={ePreset}
              onChange={e => { setEPreset(e.target.value); setModalErr('') }}
            >
              {ROLE_PRESETS.map(p => (
                <option
                  key={p.id}
                  value={p.id}
                  disabled={Boolean(editTarget && editTarget.uid === currentUid && !p.flags.isSuperAdmin)}
                >
                  {p.label} — {p.desc}
                </option>
              ))}
            </select>
            {editTarget && editTarget.uid === currentUid && (
              <div style={{ marginTop: 5, fontSize: 11, color: 'var(--muted)' }}>
                You cannot demote your own Super Admin role.
              </div>
            )}
          </div>

          {ePreset === 'chair' && (
            <div>
              <label htmlFor="sa-e-prog" style={LABEL_STYLE}>Coordinator Program *</label>
              {eDeptPrograms.length > 0 ? (
                <select
                  id="sa-e-prog"
                  className="sa-select"
                  value={eProg}
                  onChange={e => setEProg(e.target.value)}
                  required
                >
                  <option value="">Select program…</option>
                  {eDeptPrograms.map(p => <option key={p} value={p}>{p}</option>)}
                </select>
              ) : (
                <input
                  id="sa-e-prog"
                  className="sa-input"
                  value={eProg}
                  onChange={e => setEProg(e.target.value.toUpperCase())}
                  placeholder="e.g. BSCS"
                  required
                />
              )}
            </div>
          )}

          {modalErr && (
            <div style={{ fontSize: 12, color: 'var(--status-err-text)', fontWeight: 600 }}>
              {modalErr}
            </div>
          )}

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
            <button type="button" className="sa-btn" onClick={() => setEditTarget(null)} disabled={submitting}>
              Cancel
            </button>
            <button type="submit" className="sa-btn sa-btn-primary" disabled={submitting}>
              {submitting ? 'Saving…' : 'Save Changes'}
            </button>
          </div>
        </form>
      </SaDialog>

      {/* Reset Password Dialog */}
      <SaDialog
        open={Boolean(resetTarget)}
        title={rResult ? 'Temporary Password Issued' : 'Reset User Password'}
        subtitle={resetTarget?.email || ''}
        closeDisabled={submitting}
        onClose={() => setResetTarget(null)}
      >
        {rResult ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div style={{
              padding: 13, borderRadius: 12,
              background: 'var(--status-ok-bg)', border: '1px solid var(--status-ok-border)',
              color: 'var(--status-ok-text)', fontSize: 12.5, fontWeight: 600,
            }}>
              Password updated and all active sessions revoked for <strong>{resetTarget?.email}</strong>.
            </div>
            <div style={{
              padding: 13, borderRadius: 12, background: 'var(--bg)', border: '1.5px solid var(--border)',
              display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap',
            }}>
              <code style={{ fontSize: 15, fontWeight: 800, color: 'var(--ink)' }}>{rResult.tempPassword}</code>
              <button
                type="button"
                className="sa-btn sa-btn-soft"
                onClick={async () => {
                  const ok = await copyToClipboard(rResult.tempPassword)
                  if (ok) setCopiedPw(true)
                }}
              >
                {copiedPw ? 'Copied!' : 'Copy Password'}
              </button>
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
              <button type="button" className="sa-btn sa-btn-primary" onClick={() => setResetTarget(null)}>
                Done
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleResetSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div style={{ fontSize: 12.5, color: 'var(--muted)' }}>
              Setting a new password immediately revokes existing login sessions for this user.
            </div>
            <div>
              <label htmlFor="sa-r-pw" style={LABEL_STYLE}>New Password (Optional)</label>
              <input
                id="sa-r-pw"
                type="password"
                className="sa-input"
                value={rPassword}
                onChange={e => setRPassword(e.target.value)}
                minLength={rPassword ? 6 : undefined}
                placeholder="Leave blank to generate a one-time temporary password"
                autoFocus
              />
            </div>
            {modalErr && (
              <div style={{ fontSize: 12, color: 'var(--status-err-text)', fontWeight: 600 }}>
                {modalErr}
              </div>
            )}
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              <button type="button" className="sa-btn" onClick={() => setResetTarget(null)} disabled={submitting}>
                Cancel
              </button>
              <button type="submit" className="sa-btn sa-btn-primary" disabled={submitting}>
                {submitting ? 'Resetting…' : 'Reset Password'}
              </button>
            </div>
          </form>
        )}
      </SaDialog>

      {/* Delete Account Dialog */}
      <SaDialog
        open={Boolean(deleteTarget)}
        title="Delete User Account?"
        subtitle={deleteTarget?.email || ''}
        closeDisabled={submitting}
        onClose={() => setDeleteTarget(null)}
      >
        <form onSubmit={handleDeleteConfirm} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div style={{ fontSize: 13, color: 'var(--ink)', lineHeight: 1.5 }}>
            This permanently removes <strong>{deleteTarget?.displayName}</strong> ({deleteTarget?.email}) from Firebase Authentication.
          </div>
          {deleteTarget?.hasFacultyProfile && (
            <label style={{
              display: 'flex', alignItems: 'flex-start', gap: 9,
              padding: '10px 12px', borderRadius: 10, background: 'var(--bg)', border: '1px solid var(--border)',
              fontSize: 12.5, color: 'var(--ink)', cursor: 'pointer',
            }}>
              <input
                type="checkbox"
                checked={deleteProfile}
                onChange={e => setDeleteProfile(e.target.checked)}
                style={{ marginTop: 2 }}
              />
              <span>
                Also permanently delete their Firestore faculty profile
                <span style={{ display: 'block', fontSize: 11.5, color: 'var(--muted)' }}>
                  When unchecked, the profile is archived so historical schedule records remain readable.
                </span>
              </span>
            </label>
          )}
          {modalErr && (
            <div style={{ fontSize: 12, color: 'var(--status-err-text)', fontWeight: 600 }}>
              {modalErr}
            </div>
          )}
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
            <button type="button" className="sa-btn" onClick={() => setDeleteTarget(null)} autoFocus disabled={submitting}>
              Cancel
            </button>
            <button type="submit" className="sa-btn sa-btn-danger" disabled={submitting}>
              {submitting ? 'Deleting…' : 'Delete Account'}
            </button>
          </div>
        </form>
      </SaDialog>
    </div>
  )
}

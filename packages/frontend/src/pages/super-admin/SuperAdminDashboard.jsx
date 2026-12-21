import { useCallback, useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useAuth } from '../../hooks/useAuth'
import { useThemeLogo } from '../../hooks/useThemeLogo'
import { useTour } from '../../hooks/useTour.jsx'
import FaqModal from '../../components/common/FaqModal'
import ReadinessInfoBadge from '../../components/common/ReadinessInfoBadge'
import {
  addDepartmentDean,
  adminUpdateDepartment,
  createDepartment,
  deleteDepartment,
  listDepartments,
  saClearEventCache,
  saGetMonitor,
  saListAccounts,
  saRefreshCaches,
} from '../../services/api'
import ProgramListEditor from '../../components/common/ProgramListEditor'
import MinorPrefixesEditor from '../../components/common/MinorPrefixesEditor'
import { DEFAULT_MINOR_PREFIXES } from '../../utils/departments'
import { compressLogoImage } from '../../utils/compressImage'
import OverviewTab from './OverviewTab'
import AccountsTab from './AccountsTab'
import AuditLogsTab from './AuditLogsTab'
import MonitoringTab from './MonitoringTab'
import {
  AccentColorPicker,
  DeptChip,
  SaDialog,
  StatusPill,
  ToastBanner,
} from './SuperAdmin.parts'
import {
  ensureSuperAdminStyles,
  fromProgramItems,
  GC_COLLEGE_PRESETS,
  getApiError,
  getDeptAccent,
  getDeptReadiness,
  getDeptSeal,
  LABEL_STYLE,
  SA_THEMES,
  toProgramItems,
} from './superAdminUtils'

const NAV_GROUPS = [
  {
    section: 'Overview',
    items: [
      { id: 'overview', label: 'Dashboard', mobileLabel: 'Home' },
    ],
  },
  {
    section: 'Management',
    items: [
      { id: 'departments', label: 'Departments', mobileLabel: 'Depts' },
      { id: 'accounts', label: 'Account Control', mobileLabel: 'Accounts' },
    ],
  },
  {
    section: 'System',
    items: [
      { id: 'monitor', label: 'System Monitor', mobileLabel: 'Monitor' },
      { id: 'audit', label: 'Audit Log', mobileLabel: 'Audit' },
    ],
  },
]

const ALL_NAV_ITEMS = NAV_GROUPS.flatMap(g => g.items)

function NavIcon({ id, className = 'nav-icon' }) {
  if (id === 'overview') {
    return (
      <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
        <rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/>
        <rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>
      </svg>
    )
  }
  if (id === 'departments') {
    return (
      <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
        <path d="M3 21h18"/><path d="M5 21V7l8-4v18"/><path d="M19 21V11l-6-4"/>
      </svg>
    )
  }
  if (id === 'accounts') {
    return (
      <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
        <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/>
        <path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/>
      </svg>
    )
  }
  if (id === 'monitor') {
    return (
      <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
        <polyline points="22 12 18 12 15 21 9 3 6 12 2 12"/>
      </svg>
    )
  }
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
      <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/>
      <polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/>
      <line x1="16" y1="17" x2="8" y2="17"/>
    </svg>
  )
}

const SA_TOUR_STEPS = {
  overview: [
    {
      target: '#tour-sa-hero',
      title: 'Oversight & Quick Actions',
      content: 'See live platform status and jump straight to adding a department, creating an account, or refreshing Firestore caches.',
      placement: 'bottom',
      disableBeacon: true,
    },
    {
      target: '#tour-sa-kpis',
      title: 'Platform Metrics',
      content: 'Click any summary card to drill into Departments, Account Control, or System Monitor.',
      placement: 'bottom',
    },
    {
      target: '#tour-sa-alerts',
      title: 'Governance & Health Checks',
      content: 'Review missing Deans, incomplete college setups, suspended accounts, or fallback caches with one-click actions.',
      placement: 'top',
    },
  ],
  departments: [
    {
      target: '#tour-sa-depts-head',
      title: 'Colleges & Workspaces',
      content: 'Add new college workspaces or refresh the registry. Each college keeps isolated programs, rooms, courses, and Deans.',
      placement: 'bottom',
      disableBeacon: true,
    },
    {
      target: '#tour-sa-depts-toolbar',
      title: 'Filter & View Toggle',
      content: 'Filter by setup readiness or missing Deans, search across programs, and switch between Cards and Table views.',
      placement: 'bottom',
    },
    {
      target: '#tour-sa-depts-list',
      title: 'Manage Each College',
      content: 'Update logos, accent colors, programs, minor prefixes, assign Deans, or jump directly to that college’s accounts and logs.',
      placement: 'top',
    },
  ],
  accounts: [
    {
      target: '#tour-sa-accounts-head',
      title: 'Account Control',
      content: 'Create new accounts, refresh the directory, or export filtered accounts to CSV.',
      placement: 'bottom',
      disableBeacon: true,
    },
    {
      target: '#tour-sa-accounts-kpis',
      title: 'Quick Role & Status Filters',
      content: 'Click any summary card to filter the table by status or role tier. Click again to clear.',
      placement: 'bottom',
    },
    {
      target: '#tour-sa-accounts-toolbar',
      title: 'Search & Filter Controls',
      content: 'Narrow accounts by department, role, status, or keyword, then manage passwords, sessions, and roles from each row.',
      placement: 'bottom',
    },
  ],
  monitor: [
    {
      target: '#tour-sa-monitor-health',
      title: 'Runtime Health',
      content: 'Check server uptime, live vs. fallback status, active solvers, and pending approvals across all colleges.',
      placement: 'bottom',
      disableBeacon: true,
    },
    {
      target: '#tour-sa-monitor-ops',
      title: 'Cache Operations',
      content: 'Reload Firestore master caches after recovery or bulk updates, or clear only the schedule event cache.',
      placement: 'left',
    },
    {
      target: '#tour-sa-monitor-caches',
      title: 'Caches & Live Solvers',
      content: 'Inspect live vs. fallback cache state and watch or cancel active CP-SAT solver jobs.',
      placement: 'top',
    },
  ],
  audit: [
    {
      target: '#tour-sa-audit-head',
      title: 'System Audit Log',
      content: 'Track cross-department changes to courses, faculty, rooms, policies, roles, schedules, and accounts. Export filtered logs as CSV.',
      placement: 'bottom',
      disableBeacon: true,
    },
    {
      target: '#tour-sa-audit-toolbar',
      title: 'Category & Dept Filters',
      content: 'Filter events by category, department, or search by actor, target, or details.',
      placement: 'bottom',
    },
    {
      target: '#tour-sa-audit-table',
      title: 'Event Trail',
      content: 'Review exact timestamps, actors, targets, departments, and change summaries.',
      placement: 'top',
    },
  ],
}

function SuperAdminTabTour({ activeTab, isReady }) {
  const steps = SA_TOUR_STEPS[activeTab] || SA_TOUR_STEPS.overview
  const { TourElement } = useTour(`sa_${activeTab}`, steps, isReady)
  return TourElement
}

export default function SuperAdminDashboard() {
  ensureSuperAdminStyles()

  const { user, logout } = useAuth()
  const navigate = useNavigate()
  const themeLogo = useThemeLogo()

  const [activeTab, setActiveTab] = useState('overview')
  const [visitedTabs, setVisitedTabs] = useState(() => new Set(['overview']))
  const [isMobile, setIsMobile] = useState(() => window.innerWidth < 768)
  const [collapsed, setCollapsed] = useState(() => window.innerWidth < 768)
  const [commandOpen, setCommandOpen] = useState(false)
  const [commandQuery, setCommandQuery] = useState('')
  const [appearanceOpen, setAppearanceOpen] = useState(false)
  const [showLogoutModal, setShowLogoutModal] = useState(false)
  const [showFaq, setShowFaq] = useState(false)

  // Live Clock matching AdminLayout topbar
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 1000)
    return () => clearInterval(id)
  }, [])
  const timeStr = now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
  const dateStr = now.toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' })

  // Responsive sidebar state matching AdminLayout
  useEffect(() => {
    const handleResize = () => {
      const mobile = window.innerWidth < 768
      setIsMobile(mobile)
      if (mobile) setCollapsed(true)
    }
    window.addEventListener('resize', handleResize)
    return () => window.removeEventListener('resize', handleResize)
  }, [])

  useEffect(() => {
    if (!isMobile || collapsed) return undefined
    const onKeyDown = e => {
      if (e.key === 'Escape') setCollapsed(true)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [isMobile, collapsed])

  // Auto-collapse mobile sidebar when a tour starts (matches AdminLayout)
  useEffect(() => {
    if (!isMobile) return undefined
    const onTourStart = () => setCollapsed(true)
    window.addEventListener('tour-started', onTourStart)
    return () => window.removeEventListener('tour-started', onTourStart)
  }, [isMobile])

  // Light / Dark Mode + 14-Theme Accent synced with root (identical to SettingsPage & AdminLayout)
  const [isDark, setIsDark] = useState(() => {
    try {
      return (
        document.documentElement.getAttribute('data-mode') === 'dark' ||
        localStorage.getItem('agy-mode') === 'dark'
      )
    } catch {
      return false
    }
  })

  const [accentTheme, setAccentTheme] = useState(() => {
    try {
      return document.documentElement.getAttribute('data-theme') || localStorage.getItem('agy-theme') || 'default'
    } catch {
      return 'default'
    }
  })

  useEffect(() => {
    try {
      if (isDark) {
        document.documentElement.setAttribute('data-mode', 'dark')
        localStorage.setItem('agy-mode', 'dark')
      } else {
        document.documentElement.removeAttribute('data-mode')
        localStorage.setItem('agy-mode', 'light')
      }
    } catch { /* storage unavailable */ }
  }, [isDark])

  useEffect(() => {
    try {
      if (accentTheme && accentTheme !== 'default') {
        document.documentElement.setAttribute('data-theme', accentTheme)
        localStorage.setItem('agy-theme', accentTheme)
      } else {
        document.documentElement.removeAttribute('data-theme')
        localStorage.setItem('agy-theme', 'default')
      }
    } catch { /* storage unavailable */ }
  }, [accentTheme])

  // Global Ctrl+K / Cmd+K Quick Command shortcut
  useEffect(() => {
    function onKeyDown(e) {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        setCommandQuery('')
        setCommandOpen(v => !v)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])

  // Departments state
  const [departments, setDepartments] = useState([])
  const [deptSearch, setDeptSearch] = useState('')
  const [deptStatusFilter, setDeptStatusFilter] = useState('ALL')
  const [deptView, setDeptView] = useState('grid')
  const [loadingDepts, setLoadingDepts] = useState(true)
  const [deptError, setDeptError] = useState('')
  const [toast, setToast] = useState(null)

  // Shared cross-tab summaries and jumps
  const [accountSummary, setAccountSummary] = useState(null)
  const [monitorSnap, setMonitorSnap] = useState(null)
  const [accountsJump, setAccountsJump] = useState(null)
  const [auditJumpDept, setAuditJumpDept] = useState('')

  // Department dialogs
  const [showCreate, setShowCreate] = useState(false)
  const [editingDept, setEditingDept] = useState(null)
  const [deanTarget, setDeanTarget] = useState(null)
  const [deleteDeptTarget, setDeleteDeptTarget] = useState(null)
  const [deleteNeedsForce, setDeleteNeedsForce] = useState(false)
  const [deleteWarningMsg, setDeleteWarningMsg] = useState('')

  // Create dept form
  const [cPreset, setCPreset] = useState('')
  const [cEditIdentity, setCEditIdentity] = useState(false)
  const [cCode, setCCode] = useState('')
  const [cName, setCName] = useState('')
  const [cPrograms, setCPrograms] = useState([])
  const [cMinorPrefixes, setCMinorPrefixes] = useState(() => [...DEFAULT_MINOR_PREFIXES])
  const [cAccentColor, setCAccentColor] = useState('#15803D')
  const [cLogo, setCLogo] = useState(null)
  const [cDeanFirst, setCDeanFirst] = useState('')
  const [cDeanLast, setCDeanLast] = useState('')
  const [cDeanEmail, setCDeanEmail] = useState('')
  const [cDeanPass, setCDeanPass] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [modalErr, setModalErr] = useState('')

  // Edit dept form
  const [eDisplayCode, setEDisplayCode] = useState('')
  const [eName, setEName] = useState('')
  const [eSubtitle, setESubtitle] = useState('')
  const [ePrograms, setEPrograms] = useState([])
  const [eMinorPrefixes, setEMinorPrefixes] = useState(() => [...DEFAULT_MINOR_PREFIXES])
  const [eAccentColor, setEAccentColor] = useState('#15803D')
  const [eLogo, setELogo] = useState(null)

  // Assign dean form
  const [dFirst, setDFirst] = useState('')
  const [dLast, setDLast] = useState('')
  const [dEmail, setDEmail] = useState('')
  const [dPass, setDPass] = useState('')

  const showToast = useCallback((text, tone = 'ok') => {
    setToast({ text, tone })
  }, [])

  useEffect(() => {
    if (!toast) return undefined
    const timer = setTimeout(() => setToast(null), 4500)
    return () => clearTimeout(timer)
  }, [toast])

  const loadDepartments = useCallback(async () => {
    setLoadingDepts(true)
    setDeptError('')
    try {
      const list = await listDepartments()
      setDepartments(Array.isArray(list) ? list : [])
    } catch (err) {
      setDeptError(getApiError(err, 'Could not load departments.'))
    } finally {
      setLoadingDepts(false)
    }
  }, [])

  const loadOverviewSnapshots = useCallback(async () => {
    const [accRes, monRes] = await Promise.allSettled([saListAccounts(), saGetMonitor()])
    if (accRes.status === 'fulfilled' && accRes.value?.summary) {
      setAccountSummary(accRes.value.summary)
    }
    if (monRes.status === 'fulfilled' && monRes.value) {
      setMonitorSnap(monRes.value)
    }
  }, [])

  useEffect(() => {
    loadDepartments()
    loadOverviewSnapshots()
  }, [loadDepartments, loadOverviewSnapshots])

  const switchTab = useCallback((id) => {
    setActiveTab(id)
    if (isMobile) setCollapsed(true)
    setVisitedTabs(prev => {
      if (prev.has(id)) return prev
      const next = new Set(prev)
      next.add(id)
      return next
    })
  }, [isMobile])

  const handleClearAccountsJump = useCallback(() => {
    setAccountsJump(null)
  }, [])

  const handleClearAuditJump = useCallback(() => {
    setAuditJumpDept('')
  }, [])

  const handleAccountsChanged = useCallback((data, opts) => {
    if (data?.summary) setAccountSummary(data.summary)
    if (opts?.mutated) loadDepartments()
  }, [loadDepartments])

  const handleMonitorUpdate = useCallback((snap) => {
    setMonitorSnap(snap)
  }, [])

  const jumpToAccounts = useCallback((opts = {}) => {
    setAccountsJump({
      dept: opts.dept || '',
      role: opts.role || '',
      status: opts.status || '',
      openCreate: Boolean(opts.openCreate),
      _ts: Date.now(),
    })
    switchTab('accounts')
  }, [switchTab])

  const jumpToAudit = useCallback((deptCode = '') => {
    setAuditJumpDept(deptCode || '')
    switchTab('audit')
  }, [switchTab])

  const openCreateDepartmentDialog = useCallback(() => {
    setShowCreate(true)
    setModalErr('')
  }, [])

  const openEditDept = useCallback((dept) => {
    setEditingDept(dept)
    setEDisplayCode(dept.displayCode || dept.code || '')
    setEName(dept.name || '')
    setESubtitle(dept.subtitle || 'Academic Scheduling Portal')
    setEPrograms(toProgramItems(dept))
    setEMinorPrefixes(Array.isArray(dept.minorPrefixes) ? dept.minorPrefixes : [...DEFAULT_MINOR_PREFIXES])
    setEAccentColor(getDeptAccent(dept))
    setELogo(dept.logoDataUrl || null)
    setModalErr('')
  }, [])

  const openAssignDeanModal = useCallback((dept) => {
    setDeanTarget(dept)
    setDEmail(`dean.${dept.code.toLowerCase()}@gordoncollege.edu.ph`)
    setDFirst('')
    setDLast('')
    setDPass('')
    setModalErr('')
  }, [])

  function handlePresetChange(val) {
    setCPreset(val)
    setCEditIdentity(false)
    setModalErr('')
    if (val === 'OTHER' || !val) {
      setCCode('')
      setCName('')
      setCPrograms([])
      setCAccentColor('#15803D')
      return
    }
    const found = GC_COLLEGE_PRESETS.find(p => p.code === val)
    if (found) {
      setCCode(found.code)
      setCName(found.name)
      setCPrograms(found.programs.map(p => ({ ...p })))
      setCAccentColor(found.accentColor || '#15803D')
      setCDeanEmail(`dean.${found.code.toLowerCase()}@gordoncollege.edu.ph`)
    }
  }

  async function handleLogoPick(file, setter) {
    if (!file) return
    try {
      const compressed = await compressLogoImage(file, 160)
      setter(compressed)
      setModalErr('')
    } catch (err) {
      setModalErr(err?.message || 'Could not process image.')
    }
  }

  async function handleQuickLogoUpload(dept, file) {
    if (!dept || !file) return
    try {
      const compressed = await compressLogoImage(file, 180)
      await adminUpdateDepartment(dept.code, { logoDataUrl: compressed })
      showToast(`Updated ${dept.displayCode || dept.code} logo.`)
      loadDepartments()
    } catch (err) {
      showToast(getApiError(err, 'Could not update department logo.'), 'err')
    }
  }

  async function handleCreateDept(e) {
    e.preventDefault()
    setSubmitting(true)
    setModalErr('')
    try {
      const { programs, programNames } = fromProgramItems(cPrograms)
      const res = await createDepartment({
        code: cCode.trim().toUpperCase(),
        name: cName.trim(),
        programs,
        programNames,
        minorPrefixes: cMinorPrefixes,
        accentColor: cAccentColor,
        logoDataUrl: cLogo,
        deanFirstName: cDeanFirst.trim(),
        deanLastName: cDeanLast.trim(),
        deanEmail: cDeanEmail.trim(),
        deanPassword: cDeanPass.trim(),
      })
      setShowCreate(false)
      setCPreset(''); setCCode(''); setCName(''); setCPrograms([]); setCMinorPrefixes([...DEFAULT_MINOR_PREFIXES]); setCAccentColor('#15803D'); setCLogo(null)
      setCDeanFirst(''); setCDeanLast(''); setCDeanEmail(''); setCDeanPass('')
      showToast(`Created ${res.department?.code} and provisioned Dean ${res.dean?.email || ''}.`)
      loadDepartments()
      loadOverviewSnapshots()
    } catch (err) {
      setModalErr(getApiError(err, 'Failed to create department.'))
    } finally {
      setSubmitting(false)
    }
  }

  async function handleEditDeptSave(e) {
    e.preventDefault()
    if (!editingDept) return
    setSubmitting(true)
    setModalErr('')
    try {
      const { programs, programNames } = fromProgramItems(ePrograms)
      await adminUpdateDepartment(editingDept.code, {
        displayCode: eDisplayCode.trim().toUpperCase(),
        name: eName.trim(),
        subtitle: eSubtitle.trim(),
        programs,
        programNames,
        minorPrefixes: eMinorPrefixes,
        accentColor: eAccentColor,
        logoDataUrl: eLogo,
      })
      setEditingDept(null)
      showToast(`Updated ${eDisplayCode.trim().toUpperCase() || editingDept.code} profile.`)
      loadDepartments()
    } catch (err) {
      setModalErr(getApiError(err, 'Failed to update department.'))
    } finally {
      setSubmitting(false)
    }
  }

  async function handleAddDean(e) {
    e.preventDefault()
    if (!deanTarget) return
    setSubmitting(true)
    setModalErr('')
    try {
      const res = await addDepartmentDean(deanTarget.code, {
        deanFirstName: dFirst.trim(),
        deanLastName: dLast.trim(),
        deanEmail: dEmail.trim(),
        deanPassword: dPass.trim(),
      })
      setDeanTarget(null)
      setDFirst(''); setDLast(''); setDEmail(''); setDPass('')
      showToast(`Assigned Dean ${res.dean?.email || ''} to ${deanTarget.displayCode || deanTarget.code}.`)
      loadDepartments()
      loadOverviewSnapshots()
    } catch (err) {
      setModalErr(getApiError(err, 'Failed to assign Dean account.'))
    } finally {
      setSubmitting(false)
    }
  }

  function openDeleteDept(dept) {
    setDeleteDeptTarget(dept)
    setDeleteNeedsForce(false)
    setDeleteWarningMsg('')
    setModalErr('')
  }

  async function handleDeleteDept(e) {
    e.preventDefault()
    if (!deleteDeptTarget) return
    setSubmitting(true)
    setModalErr('')
    try {
      await deleteDepartment(deleteDeptTarget.code, deleteNeedsForce)
      const code = deleteDeptTarget.displayCode || deleteDeptTarget.code
      setDeleteDeptTarget(null)
      showToast(`Removed department ${code}.`)
      loadDepartments()
      loadOverviewSnapshots()
    } catch (err) {
      if (err?.response?.status === 409 && !deleteNeedsForce) {
        setDeleteNeedsForce(true)
        setDeleteWarningMsg(getApiError(err, 'This department still has associated records.'))
      } else {
        setModalErr(getApiError(err, 'Could not remove department.'))
      }
    } finally {
      setSubmitting(false)
    }
  }

  async function handleLogout() {
    setShowLogoutModal(false)
    await logout()
    navigate('/login/super-admin')
  }

  const filteredDepartments = useMemo(() => {
    const q = deptSearch.trim().toLowerCase()
    return departments.filter(d => {
      const r = getDeptReadiness(d)
      if (deptStatusFilter === 'READY' && !r.ready) return false
      if (deptStatusFilter === 'INCOMPLETE' && r.ready) return false
      if (deptStatusFilter === 'NO_DEAN' && (d.deans || []).length > 0) return false
      if (!q) return true
      return (
        d.code.toLowerCase().includes(q) ||
        (d.displayCode || '').toLowerCase().includes(q) ||
        (d.name || '').toLowerCase().includes(q) ||
        (d.programs || []).some(p => p.toLowerCase().includes(q)) ||
        (d.deans || []).some(x => (x.name || '').toLowerCase().includes(q) || (x.email || '').toLowerCase().includes(q))
      )
    })
  }, [departments, deptSearch, deptStatusFilter])

  const activeSolvers = monitorSnap?.solvers?.activeCount ?? 0
  const sysHealthy = monitorSnap ? monitorSnap.runtime?.status === 'healthy' : null
  const currentMeta = ALL_NAV_ITEMS.find(i => i.id === activeTab) || ALL_NAV_ITEMS[0]
  const initials = user?.email ? user.email.slice(0, 2).toUpperCase() : 'SA'
  const sidebarWidth = collapsed ? 58 : 220

  const commandActions = useMemo(() => {
    const q = commandQuery.trim().toLowerCase()
    const base = [
      { id: 'cmd-overview', group: 'Navigate', label: 'Go to Dashboard Overview', run: () => switchTab('overview') },
      { id: 'cmd-depts', group: 'Navigate', label: 'Go to Colleges & Departments', run: () => switchTab('departments') },
      { id: 'cmd-accounts', group: 'Navigate', label: 'Go to Account Control', run: () => switchTab('accounts') },
      { id: 'cmd-monitor', group: 'Navigate', label: 'Go to System Monitor', run: () => switchTab('monitor') },
      { id: 'cmd-audit', group: 'Navigate', label: 'Go to System Audit Log', run: () => switchTab('audit') },
      { id: 'cmd-appearance', group: 'Theme', label: 'Customize Console Appearance & Theme', run: () => setAppearanceOpen(true) },
      { id: 'cmd-new-dept', group: 'Actions', label: '+ Add New Department', run: () => openCreateDepartmentDialog() },
      { id: 'cmd-new-acc', group: 'Actions', label: '+ Create User Account', run: () => jumpToAccounts({ openCreate: true }) },
      {
        id: 'cmd-refresh-cache',
        group: 'Operations',
        label: 'Refresh All Firestore Caches',
        run: async () => {
          try {
            await saRefreshCaches()
            showToast('Reloaded all Firestore caches.')
            loadOverviewSnapshots()
          } catch (err) {
            showToast(getApiError(err, 'Failed to refresh caches.'), 'err')
          }
        },
      },
      {
        id: 'cmd-clear-evt',
        group: 'Operations',
        label: 'Clear Schedule Event Cache',
        run: async () => {
          try {
            const res = await saClearEventCache()
            showToast(`Cleared ${res?.cleared ?? 0} cached event collections.`)
          } catch (err) {
            showToast(getApiError(err, 'Failed to clear event cache.'), 'err')
          }
        },
      },
    ]

    const deptItems = departments.map(d => ({
      id: `cmd-dept-${d.code}`,
      group: 'Colleges',
      label: `Manage ${d.displayCode || d.code} — ${d.name}`,
      dept: d,
      run: () => openEditDept(d),
    }))

    const all = [...base, ...deptItems]
    if (!q) return all
    return all.filter(item => item.label.toLowerCase().includes(q) || item.group.toLowerCase().includes(q))
  }, [
    commandQuery, departments, switchTab, openCreateDepartmentDialog, jumpToAccounts,
    showToast, loadOverviewSnapshots, openEditDept,
  ])

  const getTabBadge = id => {
    if (id === 'departments') return departments.length || null
    if (id === 'accounts') return accountSummary?.total ?? null
    if (id === 'monitor') return activeSolvers > 0 ? `${activeSolvers}` : null
    return null
  }

  return (
    <div className="sa-shell" style={{ display: 'flex', height: '100dvh', minHeight: '100dvh', overflow: 'hidden', fontFamily: "'Inter',sans-serif" }}>
      <SuperAdminTabTour
        key={activeTab}
        activeTab={activeTab}
        isReady={activeTab === 'overview' || activeTab === 'departments' ? !loadingDepts : true}
      />
      {/* ── Unified Sidebar (matches AdminLayout.jsx) ── */}
      <aside style={{
        width: isMobile ? 248 : sidebarWidth,
        background: 'var(--sb-bg)',
        display: 'flex', flexDirection: 'column', flexShrink: 0,
        boxShadow: '4px 0 20px rgba(15,23,42,0.22)', zIndex: 110,
        position: isMobile ? 'fixed' : 'sticky', top: 0, left: 0, height: '100dvh', overflow: 'visible',
        paddingBottom: isMobile ? 'env(safe-area-inset-bottom, 0px)' : 0,
        transition: 'transform 0.25s cubic-bezier(0.4,0,0.2,1), width 0.25s cubic-bezier(0.4,0,0.2,1)',
        transform: isMobile ? (collapsed ? 'translateX(-100%)' : 'translateX(0)') : 'none',
      }}>
        {/* subtle 32px texture matching other portals */}
        <div style={{
          position: 'absolute', inset: 0, zIndex: 0, pointerEvents: 'none', overflow: 'hidden',
          backgroundImage: 'linear-gradient(rgba(255,255,255,0.025) 1px,transparent 1px),linear-gradient(90deg,rgba(255,255,255,0.025) 1px,transparent 1px)',
          backgroundSize: '32px 32px',
        }} />

        {!isMobile && (
          <button
            type="button"
            className="sidebar-toggle"
            onClick={() => setCollapsed(c => !c)}
            title={collapsed ? 'Expand' : 'Collapse'}
            aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          >
            <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" aria-hidden="true">
              {collapsed ? <polyline points="9 18 15 12 9 6"/> : <polyline points="15 18 9 12 15 6"/>}
            </svg>
          </button>
        )}

        <div style={{ position: 'relative', zIndex: 1, display: 'flex', flexDirection: 'column', flex: 1, overflow: 'hidden' }}>
          {/* Brand Logo Header */}
          <div className="sidebar-logo-area" style={{ justifyContent: collapsed ? 'center' : 'flex-start' }}>
            <span className="sidebar-logo-wrap">
              <img src={themeLogo} alt="Assigna" className="sidebar-logo-img no-theme-filter" />
            </span>
            {!collapsed && (
              <div style={{ minWidth: 0 }}>
                <span className="sidebar-logo-name" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  Assigna
                  <span style={{
                    fontSize: 9, fontWeight: 800, padding: '1px 6px', borderRadius: 5,
                    background: 'var(--sb-badge-bg, rgba(255,255,255,0.16))',
                    color: 'var(--sb-badge-text, inherit)', letterSpacing: '0.05em',
                  }}>
                    SYS
                  </span>
                </span>
                <span className="sidebar-logo-sub" title="System Administration">
                  Gordon College
                </span>
              </div>
            )}
          </div>

          {/* Nav */}
          <nav id="tour-sa-sidebar" aria-label="System administration" style={{ flex: 1, overflowY: 'auto', overflowX: 'hidden', paddingBottom: 8, paddingTop: 4 }}>
            {NAV_GROUPS.map(group => (
              <div key={group.section}>
                {!collapsed && <div className="nav-section-label">{group.section}</div>}
                {collapsed && <div style={{ height: 10 }} />}
                {group.items.map(({ id, label }) => {
                  const isActive = activeTab === id
                  const badge = getTabBadge(id)
                  return (
                    <button
                      key={id}
                      type="button"
                      className={`sidebar-link${isActive ? ' active' : ''}`}
                      aria-current={isActive ? 'page' : undefined}
                      title={collapsed ? label : undefined}
                      onClick={() => switchTab(id)}
                      style={{ justifyContent: collapsed ? 'center' : 'flex-start', padding: collapsed ? '9px' : '9px 14px' }}
                    >
                      <NavIcon id={id} />
                      {!collapsed && (
                        <>
                          <span className="sidebar-link-label">{label}</span>
                          {badge !== null && <span className="sa-sb-badge">{badge}</span>}
                        </>
                      )}
                    </button>
                  )
                })}
              </div>
            ))}

            {/* Quick Appearance trigger under System */}
            <button
              type="button"
              className="sidebar-link"
              title={collapsed ? 'Appearance & Theme' : undefined}
              onClick={() => { setAppearanceOpen(true); if (isMobile) setCollapsed(true) }}
              style={{ justifyContent: collapsed ? 'center' : 'flex-start', padding: collapsed ? '9px' : '9px 14px' }}
            >
              <svg className="nav-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                <circle cx="13.5" cy="6.5" r=".5" /><circle cx="17.5" cy="10.5" r=".5" />
                <circle cx="8.5" cy="7.5" r=".5" /><circle cx="6.5" cy="12.5" r=".5" />
                <path d="M12 2C6.5 2 2 6.5 2 12s4.5 10 10 10c.926 0 1.648-.746 1.648-1.688 0-.437-.18-.835-.437-1.125-.29-.289-.438-.652-.438-1.125a1.64 1.64 0 0 1 1.668-1.668h1.996c3.051 0 5.555-2.503 5.555-5.554C21.965 6.012 17.461 2 12 2z" />
              </svg>
              {!collapsed && <span className="sidebar-link-label">Appearance</span>}
            </button>
          </nav>

          {/* Sidebar User Footer matching AdminLayout */}
          <div className="sidebar-user" style={{ justifyContent: collapsed ? 'center' : 'flex-start' }}>
            <div className="sidebar-avatar">
              {initials}
            </div>
            {!collapsed && (
              <>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div className="sidebar-user-email" title={user?.email || ''}>{user?.email || 'sysadmin'}</div>
                  <div className="sidebar-user-role">System Admin</div>
                </div>
                <button
                  type="button"
                  className="sidebar-logout-btn"
                  onClick={() => setShowLogoutModal(true)}
                  title="Sign out"
                  aria-label="Sign out"
                >
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                    <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/>
                    <polyline points="16 17 21 12 16 7"/><line x1="21" y1="12" x2="9" y2="12"/>
                  </svg>
                </button>
              </>
            )}
          </div>
        </div>
      </aside>

      {/* Overlay for mobile when sidebar is open */}
      {isMobile && !collapsed && (
        <div
          onClick={() => setCollapsed(true)}
          style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.5)', zIndex: 105, backdropFilter: 'blur(2px)' }}
          aria-hidden="true"
        />
      )}

      {/* ── Right Panel (matches AdminLayout.jsx) ── */}
      <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', height: '100dvh', background: 'var(--bg)', overflow: 'hidden' }}>
        <header className="topbar" style={{ position: 'relative' }}>
          <div className="topbar-left" style={{ display: 'flex', alignItems: 'center', gap: 18, minWidth: 0 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
              {isMobile && (
                <button
                  type="button"
                  className="topbar-menu-btn"
                  onClick={() => setCollapsed(false)}
                  aria-label="Open navigation menu"
                  style={{
                    display: 'flex', alignItems: 'center', justifyContent: 'center',
                    background: 'transparent', border: 'none', cursor: 'pointer',
                    color: 'var(--ink)', padding: '6px', marginRight: '2px',
                    borderRadius: '8px', flexShrink: 0,
                  }}
                  title="Open Menu"
                >
                  <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <line x1="3" y1="12" x2="21" y2="12"/><line x1="3" y1="6" x2="21" y2="6"/><line x1="3" y1="18" x2="21" y2="18"/>
                  </svg>
                </button>
              )}
              <span className="topbar-title" style={{ fontSize: 18, fontWeight: 700, color: 'var(--ink)', letterSpacing: '-.3px', fontFamily: "'Sora',sans-serif", whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                {currentMeta.label}
              </span>
              <button
                type="button"
                onClick={() => window.dispatchEvent(new Event('start-tour'))}
                title="Page Tour / Help"
                aria-label="Page Tour and Help"
                style={{
                  display: 'flex', alignItems: 'center', justifyContent: 'center',
                  width: 24, height: 24, borderRadius: '50%', border: '1.5px solid var(--border)',
                  background: 'var(--surface)', color: 'var(--muted)', cursor: 'pointer', transition: 'all .15s', flexShrink: 0,
                  fontSize: 13, fontWeight: 800, fontFamily: "'Inter',sans-serif", padding: 0, lineHeight: 1,
                }}
                onMouseEnter={e => { e.currentTarget.style.background = 'var(--meadow-soft)'; e.currentTarget.style.color = 'var(--meadow-text)' }}
                onMouseLeave={e => { e.currentTarget.style.background = 'var(--surface)'; e.currentTarget.style.color = 'var(--muted)' }}
              >
                ?
              </button>
            </div>
            <span className="topbar-badge" style={{ display: 'inline-flex', alignItems: 'center', gap: 5, padding: '3px 10px', borderRadius: 99, background: 'var(--hover)', border: '1px solid var(--border)', fontSize: 10.5, fontWeight: 700, color: 'var(--muted)', letterSpacing: '.3px' }}>
              <svg width="9" height="9" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" aria-hidden="true">
                <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/>
              </svg>
              System Admin
            </span>
          </div>

          <div style={{ flex: 1 }} />

          <div style={{ display: 'flex', alignItems: 'center', gap: isMobile ? 8 : 12, marginLeft: isMobile ? 8 : 16 }}>
            <button
              type="button"
              onClick={() => setShowFaq(true)}
              title="Frequently Asked Questions"
              aria-label="Frequently Asked Questions"
              style={{
                display: 'inline-flex', alignItems: 'center', gap: 6,
                padding: isMobile ? '7px 9px' : '6px 12px', borderRadius: 9,
                border: '1.5px solid var(--meadow-border)',
                background: 'var(--meadow-soft)', color: 'var(--meadow-text)',
                fontSize: 12, fontWeight: 700, cursor: 'pointer', fontFamily: 'Inter,sans-serif',
                whiteSpace: 'nowrap', transition: 'all 0.15s',
              }}
            >
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <circle cx="12" cy="12" r="10"/>
                <path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3"/>
                <line x1="12" y1="17" x2="12.01" y2="17"/>
              </svg>
              {!isMobile && <span>FAQ</span>}
            </button>

            <div className="topbar-time" style={{ display: 'flex', flexDirection: 'column', gap: 1, textAlign: 'right' }}>
              <span style={{ fontSize: 11.5, fontWeight: 700, color: 'var(--meadow-text)', fontVariantNumeric: 'tabular-nums' }}>{timeStr}</span>
              <span style={{ fontSize: 10.5, fontWeight: 500, color: 'var(--muted2)' }}>{dateStr}</span>
            </div>

            {collapsed && !isMobile && (
              <button
                type="button"
                className="topbar-logout"
                onClick={() => setShowLogoutModal(true)}
                style={{
                  display: 'flex', alignItems: 'center', gap: 6, padding: '6px 13px',
                  borderRadius: 9, border: '1.5px solid var(--border)', background: 'var(--hover)',
                  color: 'var(--muted)', fontSize: 12, fontWeight: 600, cursor: 'pointer', fontFamily: 'Inter,sans-serif',
                }}
              >
                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                  <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/>
                  <polyline points="16 17 21 12 16 7"/><line x1="21" y1="12" x2="9" y2="12"/>
                </svg>
                Logout
              </button>
            )}
          </div>
        </header>

        <main className="app-main-scroll" style={{ flex: 1, minHeight: 0, overflowY: 'auto', overflowX: 'hidden', display: 'flex', flexDirection: 'column' }}>
          <div className="sa-page-main">
            <ToastBanner toast={toast} onDismiss={() => setToast(null)} />

            {/* Overview Tab */}
            <section hidden={activeTab !== 'overview'} aria-label="Dashboard overview">
              {activeTab === 'overview' && (
                <OverviewTab
                  departments={departments}
                  loadingDepts={loadingDepts}
                  accountSummary={accountSummary}
                  monitorSnap={monitorSnap}
                  onRefreshAll={() => { loadDepartments(); loadOverviewSnapshots() }}
                  onToast={showToast}
                  onNavigateTab={switchTab}
                  onOpenCreateDept={openCreateDepartmentDialog}
                  onOpenCreateAccount={() => jumpToAccounts({ openCreate: true })}
                  onManageDept={openEditDept}
                  onAssignDean={openAssignDeanModal}
                  onJumpToAccounts={jumpToAccounts}
                  onJumpToAudit={jumpToAudit}
                />
              )}
            </section>

            {/* Departments Tab */}
            <section hidden={activeTab !== 'departments'} aria-label="Colleges and departments">
              {visitedTabs.has('departments') && activeTab === 'departments' && (
                <div>
                  <div id="tour-sa-depts-head" className="sa-section-head">
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <h1 style={{ margin: 0, fontSize: 'clamp(20px, 3.6vw, 24px)', fontWeight: 800, fontFamily: "'Sora', sans-serif", color: 'var(--ink)' }}>
                        Colleges &amp; Departments
                      </h1>
                      <ReadinessInfoBadge
                        label="About isolated college workspaces"
                        title="Isolated college workspaces"
                        items={[
                          { key: 'isolation', label: 'Data isolation', text: 'Each college keeps its own degree programs, minor prefixes, rooms, courses, faculty, and schedules.' },
                          { key: 'deans', label: 'Branding & Deans', text: 'Manage college logos, accent colors, and assigned Dean logins from each card.' },
                        ]}
                      />
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                      <button type="button" className="sa-btn" onClick={loadDepartments} disabled={loadingDepts}>
                        Refresh
                      </button>
                      <button
                        type="button"
                        className="sa-btn sa-btn-primary"
                        onClick={openCreateDepartmentDialog}
                      >
                        + Add Department
                      </button>
                    </div>
                  </div>

                  <div id="tour-sa-depts-toolbar" className="sa-toolbar">
                    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                      {[
                        { id: 'ALL', label: `All (${departments.length})` },
                        { id: 'READY', label: `Ready (${departments.filter(d => getDeptReadiness(d).ready).length})` },
                        { id: 'INCOMPLETE', label: `Needs Setup (${departments.filter(d => !getDeptReadiness(d).ready).length})` },
                        { id: 'NO_DEAN', label: `No Dean (${departments.filter(d => (d.deans || []).length === 0).length})` },
                      ].map(f => (
                        <button
                          key={f.id}
                          type="button"
                          className={`sa-btn sa-compact-chip${deptStatusFilter === f.id ? ' sa-btn-soft' : ''}`}
                          style={{ padding: '7px 12px', fontSize: 12 }}
                          onClick={() => setDeptStatusFilter(f.id)}
                        >
                          {f.label}
                        </button>
                      ))}
                    </div>

                    <div style={{ flex: '1 1 200px', minWidth: 0 }}>
                      <input
                        type="search"
                        className="sa-input"
                        aria-label="Search departments"
                        style={{ background: 'var(--surface)' }}
                        value={deptSearch}
                        onChange={e => setDeptSearch(e.target.value)}
                        placeholder="Search code, name, program, or Dean…"
                      />
                    </div>

                    <div style={{ display: 'inline-flex', border: '1px solid var(--border)', borderRadius: 9, overflow: 'hidden', background: 'var(--surface)' }}>
                      <button
                        type="button"
                        className="sa-compact-chip"
                        aria-pressed={deptView === 'grid'}
                        onClick={() => setDeptView('grid')}
                        style={{
                          padding: '7px 11px', fontSize: 12, fontWeight: 700, border: 'none', cursor: 'pointer',
                          background: deptView === 'grid' ? 'var(--meadow-soft)' : 'transparent',
                          color: deptView === 'grid' ? 'var(--meadow-text)' : 'var(--muted)',
                        }}
                      >
                        Cards
                      </button>
                      <button
                        type="button"
                        className="sa-compact-chip"
                        aria-pressed={deptView === 'table'}
                        onClick={() => setDeptView('table')}
                        style={{
                          padding: '7px 11px', fontSize: 12, fontWeight: 700, border: 'none', borderInlineStart: '1px solid var(--border)', cursor: 'pointer',
                          background: deptView === 'table' ? 'var(--meadow-soft)' : 'transparent',
                          color: deptView === 'table' ? 'var(--meadow-text)' : 'var(--muted)',
                        }}
                      >
                        Table
                      </button>
                    </div>
                  </div>

                  {deptError && (
                    <div style={{
                      marginBottom: 16, padding: '11px 16px', borderRadius: 10,
                      background: 'var(--status-err-bg)', border: '1px solid var(--status-err-border)',
                      color: 'var(--status-err-text)', fontSize: 12.5, fontWeight: 600,
                    }}>
                      {deptError}
                    </div>
                  )}

                  <div id="tour-sa-depts-list">
                  {loadingDepts ? (
                    <div style={{ padding: 40, textAlign: 'center', color: 'var(--muted)', fontSize: 13 }}>
                      Loading departments…
                    </div>
                  ) : filteredDepartments.length === 0 ? (
                    <div style={{ padding: 40, textAlign: 'center', color: 'var(--muted)', fontSize: 13 }}>
                      No departments match your current filter.
                    </div>
                  ) : deptView === 'table' ? (
                    <div className="sa-table-wrap" tabIndex={0} role="region" aria-label="Registered colleges">
                      <table className="sa-table">
                        <thead>
                          <tr>
                            <th scope="col">College</th>
                            <th scope="col">Readiness</th>
                            <th scope="col">Programs</th>
                            <th scope="col">Minor Prefixes</th>
                            <th scope="col">Stats</th>
                            <th scope="col">Assigned Deans</th>
                            <th scope="col">Actions</th>
                          </tr>
                        </thead>
                        <tbody>
                          {filteredDepartments.map(dept => {
                            const readiness = getDeptReadiness(dept)
                            const minors = Array.isArray(dept.minorPrefixes) ? dept.minorPrefixes : DEFAULT_MINOR_PREFIXES
                            return (
                              <tr key={dept.code}>
                                <th scope="row">
                                  <div style={{ display: 'flex', alignItems: 'center', gap: 9 }}>
                                    <img
                                      src={getDeptSeal(dept)}
                                      alt={dept.displayCode || dept.code}
                                      className="no-theme-filter"
                                      style={{ width: 32, height: 32, borderRadius: '50%', objectFit: 'contain', background: '#fff', border: '1px solid var(--border)', padding: 1, flexShrink: 0 }}
                                    />
                                    <div style={{ minWidth: 0 }}>
                                      <DeptChip department={dept} />
                                      <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--ink)', marginTop: 2 }}>{dept.name}</div>
                                    </div>
                                  </div>
                                </th>
                                <td data-label="Readiness">
                                  <StatusPill tone={readiness.ready ? 'ok' : 'warn'} label={readiness.ready ? 'Ready' : `${readiness.score}/${readiness.total}`} />
                                </td>
                                <td data-label="Programs">
                                  <span style={{ fontSize: 12, fontWeight: 600 }}>{(dept.programs || []).join(', ') || 'None'}</span>
                                </td>
                                <td data-label="Minor Prefixes">
                                  <span style={{ fontSize: 11.5, color: 'var(--muted)' }}>{minors.length ? minors.join(', ') : 'None'}</span>
                                </td>
                                <td data-label="Stats">
                                  <span style={{ fontSize: 12 }}>
                                    {dept.facultyCount ?? 0}F · {dept.courseCount ?? 0}C · {dept.roomCount ?? 0}R
                                  </span>
                                </td>
                                <td data-label="Deans">
                                  <span style={{ fontSize: 12 }}>{(dept.deans || []).map(x => x.name).join(', ') || 'Unassigned'}</span>
                                </td>
                                <td data-label="Actions">
                                  <div style={{ display: 'inline-flex', gap: 5, flexWrap: 'wrap' }}>
                                    <button type="button" className="sa-btn sa-compact-chip" style={{ padding: '4px 8px', fontSize: 11.5 }} onClick={() => openEditDept(dept)}>Manage</button>
                                    <button type="button" className="sa-btn sa-btn-soft sa-compact-chip" style={{ padding: '4px 8px', fontSize: 11.5 }} onClick={() => openAssignDeanModal(dept)}>+ Dean</button>
                                    <button type="button" className="sa-btn sa-compact-chip" style={{ padding: '4px 8px', fontSize: 11.5 }} onClick={() => jumpToAccounts({ dept: dept.code })}>Accounts</button>
                                  </div>
                                </td>
                              </tr>
                            )
                          })}
                        </tbody>
                      </table>
                    </div>
                  ) : (
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 320px), 1fr))', gap: 16 }}>
                      {filteredDepartments.map(dept => {
                        const accent = getDeptAccent(dept)
                        const readiness = getDeptReadiness(dept)
                        const minors = Array.isArray(dept.minorPrefixes) ? dept.minorPrefixes : DEFAULT_MINOR_PREFIXES
                        return (
                          <article
                            key={dept.code}
                            className="sa-dept-card"
                            style={{ '--dept-accent': accent }}
                          >
                            <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                              <label
                                title={`Click to change ${dept.displayCode || dept.code} logo`}
                                style={{ position: 'relative', flexShrink: 0, cursor: 'pointer', display: 'block' }}
                              >
                                <img
                                  src={getDeptSeal(dept)}
                                  alt={dept.displayCode || dept.code}
                                  className="no-theme-filter"
                                  style={{
                                    width: 48, height: 48, borderRadius: '50%', objectFit: 'contain',
                                    border: `2px solid color-mix(in oklab, ${accent} 45%, var(--border))`, background: '#fff', padding: 2,
                                    display: 'block',
                                  }}
                                />
                                <span style={{
                                  position: 'absolute', right: -2, bottom: -2,
                                  width: 19, height: 19, borderRadius: '50%',
                                  background: 'var(--surface)', color: 'var(--ink)',
                                  border: '1.5px solid var(--border)',
                                  display: 'flex', alignItems: 'center', justifyContent: 'center',
                                  boxShadow: '0 1px 4px rgba(0,0,0,0.16)',
                                }}>
                                  <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" aria-hidden="true">
                                    <path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"/>
                                    <circle cx="12" cy="13" r="4"/>
                                  </svg>
                                </span>
                                <input
                                  type="file"
                                  accept="image/png,image/jpeg,image/webp"
                                  onChange={e => { const f = e.target.files?.[0]; e.target.value = ''; if (f) handleQuickLogoUpload(dept, f) }}
                                  style={{ display: 'none' }}
                                />
                              </label>
                              <div style={{ minWidth: 0, flex: 1 }}>
                                <div style={{ display: 'flex', alignItems: 'center', gap: 7, flexWrap: 'wrap' }}>
                                  <DeptChip department={dept} />
                                  <StatusPill
                                    tone={readiness.ready ? 'ok' : 'warn'}
                                    label={readiness.ready ? 'Ready' : `${readiness.score}/${readiness.total}`}
                                  />
                                </div>
                                <div style={{ fontSize: 14, fontWeight: 700, color: 'var(--ink)', marginTop: 4, lineHeight: 1.3 }} title={dept.name}>
                                  {dept.name}
                                </div>
                                <div style={{ fontSize: 11.5, color: 'var(--muted)', marginTop: 1 }}>{dept.subtitle}</div>
                              </div>
                              {dept.code !== 'CCS' && (
                                <button
                                  type="button"
                                  className="sa-btn sa-btn-danger sa-btn-icon sa-compact-chip"
                                  aria-label={`Remove department ${dept.displayCode || dept.code}`}
                                  title="Remove department"
                                  onClick={() => openDeleteDept(dept)}
                                >
                                  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" aria-hidden="true">
                                    <polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/>
                                  </svg>
                                </button>
                              )}
                            </div>

                            <div className="sa-chip-list">
                              {(dept.programs || []).length > 0 ? dept.programs.map(p => (
                                <span
                                  key={p}
                                  title={(dept.programNames && dept.programNames[p]) || p}
                                  style={{
                                    fontSize: 11, fontWeight: 600, padding: '3px 8px', borderRadius: 6,
                                    background: 'var(--bg)', border: '1px solid var(--border)', color: 'var(--ink)',
                                  }}
                                >
                                  {p}
                                </span>
                              )) : (
                                <span style={{ fontSize: 11, color: 'var(--muted)' }}>No programs configured</span>
                              )}
                            </div>

                            <div style={{ fontSize: 11, color: 'var(--muted)', display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                              <strong style={{ color: 'var(--ink2)', fontSize: 10.5, textTransform: 'uppercase', letterSpacing: '0.04em' }}>Minor prefixes:</strong>
                              <span>{minors.length > 0 ? minors.join(', ') : 'None (all major)'}</span>
                            </div>

                            <div style={{
                              display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 8,
                              padding: '10px 12px', borderRadius: 10, background: 'var(--bg)', border: '1px solid var(--border)',
                              textAlign: 'center',
                            }}>
                              <div>
                                <div style={{ fontSize: 15, fontWeight: 800, color: 'var(--ink)' }}>{dept.facultyCount ?? 0}</div>
                                <div style={{ fontSize: 10, color: 'var(--muted)', fontWeight: 600 }}>Faculty</div>
                              </div>
                              <div>
                                <div style={{ fontSize: 15, fontWeight: 800, color: 'var(--ink)' }}>{dept.courseCount ?? 0}</div>
                                <div style={{ fontSize: 10, color: 'var(--muted)', fontWeight: 600 }}>Courses</div>
                              </div>
                              <div>
                                <div style={{ fontSize: 15, fontWeight: 800, color: 'var(--ink)' }}>{dept.roomCount ?? 0}</div>
                                <div style={{ fontSize: 10, color: 'var(--muted)', fontWeight: 600 }}>Rooms</div>
                              </div>
                            </div>

                            <div>
                              <div style={{ fontSize: 10.5, fontWeight: 700, color: 'var(--muted)', textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: 4 }}>
                                Assigned Dean{(dept.deans || []).length === 1 ? '' : 's'}
                              </div>
                              {(dept.deans || []).length > 0 ? (
                                <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
                                  {dept.deans.map(d => (
                                    <div key={d.id || d.email} style={{ fontSize: 12, color: 'var(--ink)' }}>
                                      <strong>{d.name}</strong> <span style={{ color: 'var(--muted)' }}>· {d.email}</span>
                                    </div>
                                  ))}
                                </div>
                              ) : (
                                <div style={{ fontSize: 12, color: 'var(--status-err-text)', fontWeight: 700 }}>No Dean assigned yet</div>
                              )}
                            </div>

                            <div style={{ display: 'flex', gap: 6, marginTop: 'auto', paddingTop: 4, flexWrap: 'wrap' }}>
                              <button
                                type="button"
                                className="sa-btn"
                                style={{ flex: '1 1 82px', padding: '7px 10px', fontSize: 12 }}
                                onClick={() => openEditDept(dept)}
                              >
                                Manage
                              </button>
                              <button
                                type="button"
                                className="sa-btn sa-btn-soft"
                                style={{ flex: '1 1 76px', padding: '7px 10px', fontSize: 12 }}
                                onClick={() => openAssignDeanModal(dept)}
                              >
                                + Dean
                              </button>
                              <button
                                type="button"
                                className="sa-btn"
                                style={{ padding: '7px 10px', fontSize: 12 }}
                                onClick={() => jumpToAccounts({ dept: dept.code })}
                              >
                                Accounts
                              </button>
                              <button
                                type="button"
                                className="sa-btn"
                                style={{ padding: '7px 10px', fontSize: 12 }}
                                onClick={() => jumpToAudit(dept.code)}
                              >
                                Logs
                              </button>
                            </div>
                          </article>
                        )
                      })}
                    </div>
                  )}
                  </div>
                </div>
              )}
            </section>

            {/* Account Control Tab */}
            <section hidden={activeTab !== 'accounts'} aria-label="Account Control">
              {visitedTabs.has('accounts') && (
                <AccountsTab
                  departments={departments}
                  currentUid={user?.uid || ''}
                  initialJump={accountsJump}
                  onClearJump={handleClearAccountsJump}
                  onToast={showToast}
                  onAccountsChanged={handleAccountsChanged}
                />
              )}
            </section>

            {/* System Monitor Tab */}
            <section hidden={activeTab !== 'monitor'} aria-label="System Monitor">
              {visitedTabs.has('monitor') && (
                <MonitoringTab
                  departments={departments}
                  onToast={showToast}
                  onMonitorUpdate={handleMonitorUpdate}
                  onJumpToAccounts={code => jumpToAccounts({ dept: code })}
                  onJumpToAudit={jumpToAudit}
                />
              )}
            </section>

            {/* Audit Log Tab */}
            <section hidden={activeTab !== 'audit'} aria-label="Audit Log">
              {visitedTabs.has('audit') && (
                <AuditLogsTab
                  departments={departments}
                  initialDeptFilter={auditJumpDept}
                  onClearInitialDeptFilter={handleClearAuditJump}
                  onToast={showToast}
                />
              )}
            </section>
          </div>
        </main>

        {/* Mobile Bottom Nav (matches AdminLayout.jsx) */}
        {isMobile && (
          <nav className="mobile-bottom-nav" aria-label="Primary navigation">
            {ALL_NAV_ITEMS.map(item => {
              const active = activeTab === item.id
              return (
                <button
                  key={item.id}
                  type="button"
                  className={`mobile-bottom-nav-item${active ? ' active' : ''}`}
                  aria-current={active ? 'page' : undefined}
                  onClick={() => switchTab(item.id)}
                >
                  <span className="mobile-bottom-nav-icon" aria-hidden="true">
                    <NavIcon id={item.id} className="" />
                  </span>
                  <span className="mobile-bottom-nav-label">{item.mobileLabel}</span>
                </button>
              )
            })}
          </nav>
        )}
      </div>

      {/* Appearance Dialog (matches SettingsPage.jsx 14-theme picker + Dark Mode switch) */}
      <SaDialog
        open={appearanceOpen}
        wide
        title="Console Appearance & Theme"
        subtitle="Applies immediately across sidebars, logos, accents, and surfaces on this device."
        onClose={() => setAppearanceOpen(false)}
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
          <div>
            <div style={{ fontSize: 13.5, fontWeight: 800, color: 'var(--ink)', marginBottom: 10 }}>
              Accent Theme
            </div>
            <div style={{ display: 'flex', gap: 9, flexWrap: 'wrap' }}>
              {SA_THEMES.map(t => {
                const on = accentTheme === t.id
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setAccentTheme(t.id)}
                    aria-pressed={on}
                    style={{
                      display: 'inline-flex', alignItems: 'center', gap: 8, padding: '8px 13px',
                      borderRadius: 10, cursor: 'pointer', fontFamily: 'inherit',
                      background: on ? 'var(--meadow-soft)' : 'var(--surface)',
                      border: `1.5px solid ${on ? 'var(--meadow)' : 'var(--border)'}`,
                      boxShadow: on ? `0 2px 8px ${t.color}33` : 'none',
                    }}
                  >
                    <span style={{
                      width: 17, height: 17, borderRadius: '50%', background: t.color,
                      boxShadow: '0 0 0 1px rgba(0,0,0,0.14)',
                      display: 'inline-flex', alignItems: 'center', justifyContent: 'center', color: '#fff',
                    }}>
                      {on && (
                        <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="4" aria-hidden="true">
                          <polyline points="20 6 9 17 4 12" />
                        </svg>
                      )}
                    </span>
                    <span style={{ fontSize: 12.5, fontWeight: on ? 700 : 500, color: on ? 'var(--meadow-text)' : 'var(--muted)' }}>
                      {t.name}
                    </span>
                  </button>
                )
              })}
            </div>
          </div>

          <div style={{
            display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 16,
            padding: '14px 16px', borderRadius: 11, background: 'var(--bg)', border: '1px solid var(--border)',
          }}>
            <div>
              <div style={{ fontSize: 13.5, fontWeight: 700, color: 'var(--ink)' }}>Dark Mode</div>
              <div style={{ fontSize: 12, color: 'var(--muted)', marginTop: 2 }}>
                Easier on the eyes in low light.
              </div>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={isDark}
              aria-label="Dark mode"
              onClick={() => setIsDark(v => !v)}
              className="sa-compact-chip"
              style={{
                width: 44, height: 24, borderRadius: 12, border: 'none', cursor: 'pointer',
                background: isDark ? 'var(--meadow)' : '#CBD5E1', position: 'relative',
                transition: 'background 0.2s', flexShrink: 0,
              }}
            >
              <span style={{
                width: 20, height: 20, borderRadius: '50%', background: 'var(--surface, #fff)',
                position: 'absolute', top: 2, left: isDark ? 22 : 2,
                transition: 'left 0.2s', boxShadow: '0 1px 3px rgba(0,0,0,0.2)',
              }} />
            </button>
          </div>
        </div>
      </SaDialog>

      {/* Confirm Logout Dialog (matches AdminLayout) */}
      <SaDialog
        open={showLogoutModal}
        title="Confirm Logout"
        subtitle="Are you sure you want to exit the System Admin console?"
        onClose={() => setShowLogoutModal(false)}
      >
        <div style={{ display: 'flex', gap: 9, justifyContent: 'flex-end', marginTop: 6 }}>
          <button type="button" className="sa-btn" onClick={() => setShowLogoutModal(false)} autoFocus>
            Cancel
          </button>
          <button type="button" className="sa-btn sa-btn-danger" onClick={handleLogout}>
            Sign Out
          </button>
        </div>
      </SaDialog>

      {/* Quick Command Palette Dialog (Ctrl+K) */}
      <SaDialog
        open={commandOpen}
        title="Quick Command & Navigation"
        subtitle="Jump to any college workspace, change theme, run cache operations, or open dialogs."
        onClose={() => setCommandOpen(false)}
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <input
            type="search"
            className="sa-input"
            aria-label="Search commands and departments"
            value={commandQuery}
            onChange={e => setCommandQuery(e.target.value)}
            placeholder="Type a college, section, or action…"
            autoFocus
          />
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6, maxHeight: 340, overflowY: 'auto' }}>
            {commandActions.length === 0 ? (
              <div style={{ padding: 24, textAlign: 'center', color: 'var(--muted)', fontSize: 12.5 }}>
                No matching commands.
              </div>
            ) : commandActions.map(cmd => (
              <button
                key={cmd.id}
                type="button"
                className="sa-btn"
                style={{ justifyContent: 'space-between', padding: '10px 12px', textAlign: 'start' }}
                onClick={() => {
                  setCommandOpen(false)
                  cmd.run()
                }}
              >
                <span style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
                  {cmd.dept && <DeptChip department={cmd.dept} />}
                  <span style={{ fontWeight: 700, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{cmd.label}</span>
                </span>
                <span style={{ fontSize: 10.5, fontWeight: 700, color: 'var(--muted)', textTransform: 'uppercase' }}>
                  {cmd.group}
                </span>
              </button>
            ))}
          </div>
        </div>
      </SaDialog>

      {/* Create Department Dialog */}
      <SaDialog
        open={showCreate}
        wide
        title="Add New Department"
        subtitle="Pick a Gordon College department or create a custom one, then provision its dedicated Dean."
        closeDisabled={submitting}
        onClose={() => setShowCreate(false)}
      >
        <form onSubmit={handleCreateDept} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div>
            <label htmlFor="sa-dept-preset" style={LABEL_STYLE}>College / Department *</label>
            <select
              id="sa-dept-preset"
              className="sa-select"
              value={cPreset}
              onChange={e => handlePresetChange(e.target.value)}
              autoFocus
              required
            >
              <option value="" disabled>Select a Gordon College department or Other…</option>
              {GC_COLLEGE_PRESETS.map(p => {
                const exists = departments.some(d => d.code === p.code)
                return (
                  <option key={p.code} value={p.code} disabled={exists}>
                    {p.code} — {p.name}{exists ? ' (Already added)' : ''}
                  </option>
                )
              })}
              <option value="OTHER">Other (Custom Department)…</option>
            </select>
          </div>

          {cPreset && cPreset !== 'OTHER' && !cEditIdentity && (
            <div style={{
              display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10,
              padding: '9px 12px', borderRadius: 10,
              background: 'var(--bg)', border: '1px solid var(--border)',
            }}>
              <div style={{ minWidth: 0, display: 'flex', alignItems: 'center', gap: 8 }}>
                <DeptChip department={{ code: cCode, displayCode: cCode, accentColor: cAccentColor }} />
                <span style={{ fontSize: 12.5, fontWeight: 600, color: 'var(--ink)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {cName}
                </span>
              </div>
              <button
                type="button"
                className="sa-compact-chip"
                onClick={() => setCEditIdentity(true)}
                style={{ fontSize: 11.5, fontWeight: 700, color: 'var(--meadow-text)', background: 'none', border: 'none', cursor: 'pointer', flexShrink: 0 }}
              >
                Edit name / acronym
              </button>
            </div>
          )}

          {(cPreset === 'OTHER' || cEditIdentity) && (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 140px), 1fr))', gap: 10 }}>
              <div>
                <label htmlFor="sa-c-code" style={LABEL_STYLE}>Acronym *</label>
                <input id="sa-c-code" className="sa-input" value={cCode} onChange={e => setCCode(e.target.value.toUpperCase())} placeholder="e.g. COE" required />
              </div>
              <div>
                <label htmlFor="sa-c-dname" style={LABEL_STYLE}>Full College Name *</label>
                <input id="sa-c-dname" className="sa-input" value={cName} onChange={e => setCName(e.target.value)} placeholder="e.g. College of Engineering" required />
              </div>
            </div>
          )}

          {cPreset && (
            <>
              <div>
                <span style={LABEL_STYLE}>College Accent Color</span>
                <AccentColorPicker value={cAccentColor} onChange={setCAccentColor} />
              </div>

              <div>
                <span style={LABEL_STYLE}>Programs ({cPrograms.length})</span>
                <ProgramListEditor items={cPrograms} onChange={setCPrograms} compact />
              </div>

              <div>
                <span style={LABEL_STYLE}>Minor / External Course Prefixes ({cMinorPrefixes.length})</span>
                <MinorPrefixesEditor prefixes={cMinorPrefixes} onChange={setCMinorPrefixes} compact />
              </div>

              <div>
                <span style={LABEL_STYLE}>Department Logo (optional · auto-resized)</span>
                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  {cLogo && <img src={cLogo} alt="Preview" className="no-theme-filter" style={{ width: 36, height: 36, borderRadius: 8, objectFit: 'cover', border: '1px solid var(--border)' }} />}
                  <label className="sa-btn" style={{ padding: '7px 12px' }}>
                    {cLogo ? 'Change Logo' : 'Upload Logo'}
                    <input type="file" accept="image/png,image/jpeg,image/webp" onChange={e => handleLogoPick(e.target.files?.[0], setCLogo)} style={{ display: 'none' }} />
                  </label>
                  {cLogo && <button type="button" className="sa-btn" onClick={() => setCLogo(null)}>Remove</button>}
                </div>
              </div>

              <div style={{ borderTop: '1px solid var(--border)', paddingTop: 14 }}>
                <div style={{ fontSize: 12.5, fontWeight: 700, color: 'var(--ink)', marginBottom: 10 }}>Dedicated Dean Login</div>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 140px), 1fr))', gap: 10 }}>
                  <div>
                    <label htmlFor="sa-cd-first" style={LABEL_STYLE}>First Name</label>
                    <input id="sa-cd-first" className="sa-input" value={cDeanFirst} onChange={e => setCDeanFirst(e.target.value)} placeholder="Juan" />
                  </div>
                  <div>
                    <label htmlFor="sa-cd-last" style={LABEL_STYLE}>Last Name</label>
                    <input id="sa-cd-last" className="sa-input" value={cDeanLast} onChange={e => setCDeanLast(e.target.value)} placeholder="Dela Cruz" />
                  </div>
                  <div>
                    <label htmlFor="sa-cd-email" style={LABEL_STYLE}>Login Email *</label>
                    <input id="sa-cd-email" className="sa-input" value={cDeanEmail} onChange={e => setCDeanEmail(e.target.value)} placeholder="dean.cba@gordoncollege.edu.ph" required />
                  </div>
                  <div>
                    <label htmlFor="sa-cd-pass" style={LABEL_STYLE}>Initial Password *</label>
                    <input id="sa-cd-pass" className="sa-input" type="password" value={cDeanPass} onChange={e => setCDeanPass(e.target.value)} placeholder="Min 6 characters" minLength={6} required />
                  </div>
                </div>
              </div>
            </>
          )}

          {modalErr && <div style={{ fontSize: 12, color: 'var(--status-err-text)', fontWeight: 600 }}>{modalErr}</div>}

          <div style={{ display: 'flex', justifyContent: 'flex-end', flexWrap: 'wrap', gap: 8, marginTop: 4 }}>
            <button type="button" className="sa-btn" onClick={() => setShowCreate(false)} disabled={submitting}>
              Cancel
            </button>
            <button type="submit" className="sa-btn sa-btn-primary" disabled={submitting || !cPreset}>
              {submitting ? 'Creating…' : 'Create Department'}
            </button>
          </div>
        </form>
      </SaDialog>

      {/* Edit Department Dialog */}
      <SaDialog
        open={Boolean(editingDept)}
        wide
        title={`Manage ${editingDept?.displayCode || editingDept?.code || ''}`}
        subtitle="Update college acronym, accent identity, full name, degree programs, minor prefixes, or logo."
        closeDisabled={submitting}
        onClose={() => setEditingDept(null)}
      >
        <form onSubmit={handleEditDeptSave} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 140px), 1fr))', gap: 10 }}>
            <div>
              <label htmlFor="sa-ed-code" style={LABEL_STYLE}>Acronym *</label>
              <input
                id="sa-ed-code"
                className="sa-input"
                style={{ fontWeight: 700 }}
                value={eDisplayCode}
                onChange={e => setEDisplayCode(e.target.value.toUpperCase())}
                placeholder="e.g. CCS"
                autoFocus
                required
              />
            </div>
            <div>
              <label htmlFor="sa-ed-name" style={LABEL_STYLE}>Full College Name *</label>
              <input id="sa-ed-name" className="sa-input" value={eName} onChange={e => setEName(e.target.value)} required />
            </div>
          </div>
          <div>
            <label htmlFor="sa-ed-sub" style={LABEL_STYLE}>Portal Subtitle</label>
            <input id="sa-ed-sub" className="sa-input" value={eSubtitle} onChange={e => setESubtitle(e.target.value)} />
          </div>
          <div style={{ fontSize: 11, color: 'var(--muted)', marginTop: -8 }}>
            Renaming the acronym updates badges and sidebars across this department without affecting existing schedules, courses, or accounts.
          </div>
          <div>
            <span style={LABEL_STYLE}>College Accent Color</span>
            <AccentColorPicker value={eAccentColor} onChange={setEAccentColor} />
          </div>
          <div>
            <span style={LABEL_STYLE}>Programs ({ePrograms.length})</span>
            <ProgramListEditor items={ePrograms} onChange={setEPrograms} compact />
          </div>
          <div>
            <span style={LABEL_STYLE}>Minor / External Course Prefixes ({eMinorPrefixes.length})</span>
            <MinorPrefixesEditor prefixes={eMinorPrefixes} onChange={setEMinorPrefixes} compact />
          </div>
          <div>
            <span style={LABEL_STYLE}>Department Logo (auto-resized)</span>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              {eLogo && <img src={eLogo} alt="Preview" className="no-theme-filter" style={{ width: 36, height: 36, borderRadius: 8, objectFit: 'cover', border: '1px solid var(--border)' }} />}
              <label className="sa-btn" style={{ padding: '7px 12px' }}>
                {eLogo ? 'Change Logo' : 'Upload Logo'}
                <input type="file" accept="image/png,image/jpeg,image/webp" onChange={e => handleLogoPick(e.target.files?.[0], setELogo)} style={{ display: 'none' }} />
              </label>
              {eLogo && <button type="button" className="sa-btn" onClick={() => setELogo(null)}>Remove</button>}
            </div>
          </div>
          {modalErr && <div style={{ fontSize: 12, color: 'var(--status-err-text)', fontWeight: 600 }}>{modalErr}</div>}
          <div style={{ display: 'flex', justifyContent: 'flex-end', flexWrap: 'wrap', gap: 8, marginTop: 4 }}>
            <button type="button" className="sa-btn" onClick={() => setEditingDept(null)} disabled={submitting}>
              Cancel
            </button>
            <button type="submit" className="sa-btn sa-btn-primary" disabled={submitting}>
              {submitting ? 'Saving…' : 'Save Changes'}
            </button>
          </div>
        </form>
      </SaDialog>

      {/* Assign Dean Dialog */}
      <SaDialog
        open={Boolean(deanTarget)}
        title={`Assign Dean to ${deanTarget?.displayCode || deanTarget?.code || ''}`}
        subtitle={`Creates a dedicated Dean login locked to ${deanTarget?.name || ''}.`}
        closeDisabled={submitting}
        onClose={() => setDeanTarget(null)}
      >
        <form onSubmit={handleAddDean} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 140px), 1fr))', gap: 10 }}>
            <div>
              <label htmlFor="sa-ad-first" style={LABEL_STYLE}>First Name</label>
              <input id="sa-ad-first" className="sa-input" value={dFirst} onChange={e => setDFirst(e.target.value)} placeholder="Maria" autoFocus />
            </div>
            <div>
              <label htmlFor="sa-ad-last" style={LABEL_STYLE}>Last Name</label>
              <input id="sa-ad-last" className="sa-input" value={dLast} onChange={e => setDLast(e.target.value)} placeholder="Santos" />
            </div>
          </div>
          <div>
            <label htmlFor="sa-ad-email" style={LABEL_STYLE}>Login Email *</label>
            <input id="sa-ad-email" className="sa-input" value={dEmail} onChange={e => setDEmail(e.target.value)} required />
          </div>
          <div>
            <label htmlFor="sa-ad-pass" style={LABEL_STYLE}>Initial Password *</label>
            <input id="sa-ad-pass" className="sa-input" type="password" value={dPass} onChange={e => setDPass(e.target.value)} placeholder="Min 6 characters" minLength={6} required />
          </div>
          {modalErr && <div style={{ fontSize: 12, color: 'var(--status-err-text)', fontWeight: 600 }}>{modalErr}</div>}
          <div style={{ display: 'flex', justifyContent: 'flex-end', flexWrap: 'wrap', gap: 8, marginTop: 4 }}>
            <button type="button" className="sa-btn" onClick={() => setDeanTarget(null)} disabled={submitting}>
              Cancel
            </button>
            <button type="submit" className="sa-btn sa-btn-primary" disabled={submitting}>
              {submitting ? 'Creating…' : 'Create Dean Account'}
            </button>
          </div>
        </form>
      </SaDialog>

      {/* Delete Department Confirmation Dialog */}
      <SaDialog
        open={Boolean(deleteDeptTarget)}
        title={`Remove ${deleteDeptTarget?.displayCode || deleteDeptTarget?.code || ''}?`}
        subtitle={deleteDeptTarget?.name || ''}
        closeDisabled={submitting}
        onClose={() => setDeleteDeptTarget(null)}
      >
        <form onSubmit={handleDeleteDept} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div style={{ fontSize: 13, color: 'var(--ink)', lineHeight: 1.55 }}>
            Removes this department registration from the Super Admin registry. Existing faculty, courses, and schedules are preserved safely inside Firestore.
          </div>
          {deleteNeedsForce && (
            <div style={{
              padding: '11px 13px', borderRadius: 10,
              background: 'var(--status-warn-bg)', border: '1px solid var(--status-warn-border)',
              color: 'var(--status-warn-text)', fontSize: 12.5, fontWeight: 600,
            }}>
              {deleteWarningMsg} Click &ldquo;Force Remove Department&rdquo; below to confirm removal anyway.
            </div>
          )}
          {modalErr && <div style={{ fontSize: 12, color: 'var(--status-err-text)', fontWeight: 600 }}>{modalErr}</div>}
          <div style={{ display: 'flex', justifyContent: 'flex-end', flexWrap: 'wrap', gap: 8 }}>
            <button type="button" className="sa-btn" onClick={() => setDeleteDeptTarget(null)} autoFocus disabled={submitting}>
              Cancel
            </button>
            <button type="submit" className="sa-btn sa-btn-danger" disabled={submitting}>
              {submitting ? 'Removing…' : (deleteNeedsForce ? 'Force Remove Department' : 'Remove Department')}
            </button>
          </div>
        </form>
      </SaDialog>

      <FaqModal
        open={showFaq}
        onClose={() => setShowFaq(false)}
        role="super_admin"
        replayLabel="Replay Page Tour"
        onReplayGuide={() => window.dispatchEvent(new Event('start-tour'))}
      />
    </div>
  )
}

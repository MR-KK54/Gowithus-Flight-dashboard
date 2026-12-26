import { useCallback, useEffect, useRef, useState } from 'react'
import {
  AlertTriangle,
  Bell,
  Building2,
  CalendarClock,
  CalendarDays,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Database,
  ExternalLink,
  Eye,
  EyeOff,
  FileBadge2,
  FileCheck2,
  FileText,
  FileUp,
  Hotel,
  Layers,
  LayoutDashboard,
  Loader2,
  LogOut,
  Menu,
  Pencil,
  Plane,
  Plus,
  Search,
  Settings,
  ShieldCheck,
  Ticket,
  Trash2,
  UploadCloud,
  User,
  Users,
  X,
  XCircle,
} from 'lucide-react'
import BirthdayDetailsSection from './components/BirthdayDetailsSection'
import BoardingPassSection, {
  isAllowedBoardingPassFlight,
  isInternationalRoute,
} from './components/BoardingPassSection'
import DashboardSection from './components/DashboardSection'
import ExpiringDetailsSection from './components/ExpiringDetailsSection'
import ExportSection, { formatMainDetailsAsText } from './components/ExportSection'
import FlightReportSection from './components/FlightReportSection'
import HotelCalendarSection from './components/HotelCalendarSection'
import LoginScreen from './components/LoginScreen'
import NewCustomerSection from './components/NewCustomerSection'
import ScanPassportModal, { EMPTY_FIELDS } from './components/ScanPassportModal'
import TourCalendarSection from './components/TourCalendarSection'
import TravelCalendarSection from './components/TravelCalendarSection'
import VisaSection from './components/VisaSection'
import VisaStageDetailsSection from './components/VisaStageDetailsSection'
import {
  ALL_MODULE_IDS,
  APP_MODULES,
  apiFetch,
  checkDatabaseHealth,
  clearAllPassportRecords,
  createTeamUser,
  deleteHotelEvent,
  deletePassportRecord,
  deleteTeamUser,
  deleteTourEvent,
  deleteTravelEvent,
  deleteVisaRecord,
  fetchAppSetting,
  fetchHotelEvents,
  fetchPassportRecordMedia,
  fetchPassportRecords,
  fetchTeamUsers,
  fetchTourEvents,
  fetchTravelEvents,
  fetchVisaRecords,
  getApiUrl,
  isSupabaseConfigured,
  scheduleDailyFlightSlotChecks,
  changePasswordDirect,
  checkRegistrationApprovalStatus,
  supabase,
  updatePassportRecord,
  updateTeamUserDetails,
  upsertAppSetting,
  upsertHotelEvent,
  upsertPassportRecord,
  upsertTeamUser,
  upsertTourEvent,
  upsertTravelEvent,
  upsertVisaRecord,
} from './lib/supabase'

const ACCEPT_ATTR =
  '.pdf,.jpg,.jpeg,.png,.webp,.tif,.tiff,.bmp,.gif,.heic,.heif,application/pdf,image/*'

const SUPPORTED_BADGES = [
  'PDF (Standard & Scanned)',
  'Multi-page PDF',
  'JPG / JPEG',
  'PNG',
  'WEBP',
  'TIFF',
  'BMP / GIF',
  'HEIC / HEIF',
]

function makeId() {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
}

function parseDobDate(dob) {
  const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec((dob || '').trim())
  if (!m) return null
  const d = new Date(Number(m[3]), Number(m[2]) - 1, Number(m[1]))
  return Number.isNaN(d.getTime()) ? null : d
}

function getAgeYears(dob) {
  const d = parseDobDate(dob)
  if (!d) return null
  const now = new Date()
  let age = now.getFullYear() - d.getFullYear()
  const mDiff = now.getMonth() - d.getMonth()
  if (mDiff < 0 || (mDiff === 0 && now.getDate() < d.getDate())) age -= 1
  return age
}

function isFemaleTitle(title) {
  return ['MS', 'MRS', 'MISS'].includes((title || '').trim().toUpperCase())
}

function inferParentalRelation(memberFields, parentRec, allRecords = []) {
  const mAge = getAgeYears(memberFields.date_of_birth)
  const pAge = getAgeYears(parentRec?.date_of_birth)
  const female = isFemaleTitle(memberFields.title)

  const parentHasParent = Boolean(
    parentRec?.familyHeadId &&
      parentRec.familyHeadId !== parentRec.id &&
      allRecords.some((r) => r.id === parentRec.familyHeadId)
  )

  if (mAge !== null && pAge !== null) {
    const diff = pAge - mAge // positive => parent is older
    if (diff >= 15) {
      if (parentHasParent || diff >= 38) {
        return female ? 'Daughter' : 'Son'
      }
      return female ? 'Daughter' : 'Son'
    }
    if (Math.abs(diff) < 15) {
      return 'Spouse'
    }
    if (diff <= -15) {
      return female ? 'Mother' : 'Father'
    }
  }
  return female ? 'Daughter / Spouse' : 'Son'
}

function inferRootRole(rec, hasGrandchild = false) {
  const female = isFemaleTitle(rec?.title)
  if (hasGrandchild) return female ? 'Grandmother' : 'Grandfather'
  return female ? 'Mother' : 'Father'
}

function autoMatchFamilyInRecords(fields, existingRecords = []) {
  const mFirst = (fields.first_name || '').trim().toUpperCase()
  const mLast = (fields.last_name || '').trim().toUpperCase()
  if (!mLast && !mFirst) return null

  const mAge = getAgeYears(fields.date_of_birth)

  // 1. Prefer patronymic match: child/spouse's Surname === parent's Given Name
  const patronymicMatches = existingRecords.filter((r) => {
    const rFirst = (r.first_name || '').trim().toUpperCase()
    return mLast && rFirst && mLast === rFirst
  })

  // 2. Otherwise match by shared Surname (last_name)
  const surnameMatches = existingRecords.filter((r) => {
    const rLast = (r.last_name || '').trim().toUpperCase()
    return mLast && rLast && mLast === rLast
  })

  const candidates = patronymicMatches.length > 0 ? patronymicMatches : surnameMatches
  if (candidates.length === 0) return null

  // Pick best parent candidate (prefer older generation closest above member, else root)
  let bestParent = candidates[0]
  if (mAge !== null) {
    const older = candidates
      .map((c) => ({ rec: c, age: getAgeYears(c.date_of_birth) }))
      .filter((x) => x.age !== null && x.age - mAge >= 15)
      .sort((a, b) => a.age - b.age) // closest older parent (Father before Grandfather)
    if (older.length > 0) {
      bestParent = older[0].rec
    } else {
      const root = candidates.find(
        (c) => !c.familyHeadId || c.familyHeadId === c.id
      )
      if (root) bestParent = root
    }
  } else {
    const root = candidates.find((c) => !c.familyHeadId || c.familyHeadId === c.id)
    if (root) bestParent = root
  }

  const pFirst = (bestParent.first_name || '').trim().toUpperCase()
  const pLast = (bestParent.last_name || '').trim().toUpperCase()
  const reason =
    patronymicMatches.length > 0
      ? `Auto-matched Surname (${mLast}) with ${pFirst} ${pLast}`
      : `Auto-matched Surname (${mLast}) in family tree`

  const relation = inferParentalRelation(fields, bestParent, existingRecords)
  return {
    matched: true,
    parent: bestParent,
    relation,
    reason,
  }
}

function checkFamilyMatch(fields, head) {
  if (!head) return null
  const mFirst = (fields.first_name || '').trim().toUpperCase()
  const mLast = (fields.last_name || '').trim().toUpperCase()
  const hFirst = (head.first_name || '').trim().toUpperCase()
  const hLast = (head.last_name || '').trim().toUpperCase()

  if (mLast && hFirst && mLast === hFirst) {
    return {
      matched: true,
      reason: `Surname (${mLast}) matches Family Head's Given Name (${hFirst})`,
    }
  }
  if (mLast && hLast && mLast === hLast) {
    return {
      matched: true,
      reason: `Surname (${mLast}) matches Family Head's Surname (${hLast})`,
    }
  }
  if (mFirst && hFirst && mFirst === hFirst) {
    return {
      matched: true,
      reason: `Given Name (${mFirst}) matches Family Head (${hFirst})`,
    }
  }
  return {
    matched: false,
    reason: `Surname/Given Name does not match Family Head (${hFirst} ${hLast})`,
  }
}

const STORAGE_KEY = 'gowithus_stored_passports'
const TRAVEL_STORAGE_KEY = 'gowithus_travel_events'
const ACK_FLIGHT_ALERTS_KEY = 'gowithus_ack_flight_alerts'
const SENT_FLIGHT_ALERTS_KEY = 'gowithus_sent_flight_alerts'
const VISA_STORAGE_KEY = 'gowithus_visa_records'
const COMPANY_PROFILE_KEY = 'gowithus_company_profile'
const DEFAULT_COMPANY_PROFILE = {
  companyName: 'Go With Us Holidays',
  shortName: 'GoWithUs',
  mobile: '',
  address: '',
  logoUrl: '/gowithus-logo.png',
}

const SUPER_ADMIN_EMAILS = ['info@gowithus.in', 'kishorekumar.78k@gmail.com']

const SEARCH_SCOPES = [
  { id: 'customers', label: 'Customers', tab: 'customers' },
  { id: 'plan', label: 'Air Ticket', tab: 'plan' },
  { id: 'tour_calendar', label: 'Tour Calendar', tab: 'tour_calendar' },
  { id: 'hotel', label: 'Hotel', tab: 'hotel' },
  { id: 'visa', label: 'Visa', tab: 'visa' },
  { id: 'travel', label: 'Travel Calendar', tab: 'travel' },
  { id: 'boarding_pass', label: 'Boarding Pass', tab: 'boarding_pass' },
  { id: 'flight_report', label: 'Reports', tab: 'flight_report' },
]
const BOARDING_STORAGE_KEY = 'gowithus_boarding_stages_v1'
const TOUR_STORAGE_KEY = 'gowithus_tour_events_v1'
const HOTEL_STORAGE_KEY = 'gowithus_hotel_events_v1'

function getUserStorageKey(userId, key) {
  return `gowithus_user_${userId}_${key}`
}

function readUserStorage(userId, key, fallback) {
  try {
    const saved = localStorage.getItem(getUserStorageKey(userId, key))
    return saved ? JSON.parse(saved) : fallback
  } catch {
    return fallback
  }
}

const DAILY_TRAVEL_AGENDAS = [
  {
    category: 'Air Tickets',
    quote: 'Smooth skies start with early checks — verify PNRs, terminals, and live flight timings before guests head out.',
  },
  {
    category: 'Holidays',
    quote: 'Jobs fill your pockets, adventures fill the soul — craft every itinerary like a memory waiting to happen.',
  },
  {
    category: 'Passport & Visa',
    quote: 'A stamped passport opens the world — keep expiry dates and visa stages ahead of schedule.',
  },
  {
    category: 'Hotels & Stays',
    quote: 'Great hospitality turns a trip into home — confirm check-ins and transfers so travelers arrive stress-free.',
  },
  {
    category: 'Cruises & Tours',
    quote: 'Sail beyond the ordinary — every curated detail today creates tomorrow’s five-star referral.',
  },
  {
    category: 'Forex & Insurance',
    quote: 'Prepared travelers explore with confidence — protect every journey before takeoff.',
  },
  {
    category: 'Client Care',
    quote: 'We’re here to take you there — one timely boarding pass or birthday wish builds lifelong trust.',
  },
]

function getDailyAgendaIndex() {
  const now = new Date()
  const localDayEpoch = Math.floor(
    new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime() / 86400000
  )
  return localDayEpoch % DAILY_TRAVEL_AGENDAS.length
}

const VALID_TABS = new Set([
  'dashboard',
  'customers',
  'new_customer',
  'upload',
  'expiring',
  'birthdays',
  'travel',
  'tour_calendar',
  'hotel',
  'plan',
  'visa',
  'visa_stage',
  'boarding_pass',
  'flight_report',
])

const TAB_TO_MODULE = {
  dashboard: 'dashboard',
  customers: 'customers',
  new_customer: 'customers',
  upload: 'customers',
  expiring: 'customers',
  birthdays: 'customers',
  travel: 'travel',
  plan: 'travel',
  boarding_pass: 'boarding_pass',
  tour_calendar: 'tour_calendar',
  hotel: 'hotel',
  visa: 'visa',
  visa_stage: 'visa',
  flight_report: 'flight_report',
}

function getModuleLabel(moduleId) {
  return APP_MODULES.find((m) => m.id === moduleId)?.label || moduleId
}

function PassportDashboard({
  userId,
  userEmail = '',
  userName = '',
  userRole = '',
  userModules = null,
}) {
  const normalizedUserEmail = (userEmail || '').trim().toLowerCase()
  const [teamUsers, setTeamUsers] = useState([])
  const [teamUsersSynced, setTeamUsersSynced] = useState(null)
  const [isLoadingUsers, setIsLoadingUsers] = useState(false)
  const [editingUserEmail, setEditingUserEmail] = useState('')
  const [editUserDraft, setEditUserDraft] = useState(null)
  const [isSavingUserEdit, setIsSavingUserEdit] = useState(false)
  const [userEditFeedback, setUserEditFeedback] = useState(null)
  const [approvingUserEmail, setApprovingUserEmail] = useState('')
  const [deletingUserEmail, setDeletingUserEmail] = useState('')
  const [deleteConfirmInput, setDeleteConfirmInput] = useState('')
  const [isDeletingUser, setIsDeletingUser] = useState(false)

  const currentDirectoryUser = teamUsers.find((u) => u.email === normalizedUserEmail) || null
  const displayUserName =
    (currentDirectoryUser?.full_name || '').trim() ||
    `${currentDirectoryUser?.given_name || ''} ${currentDirectoryUser?.surname || ''}`.trim() ||
    userName ||
    (userEmail ? userEmail.split('@')[0] : 'User')
  const isSuperAdmin =
    SUPER_ADMIN_EMAILS.includes(normalizedUserEmail) ||
    currentDirectoryUser?.role === 'super_admin' ||
    (!currentDirectoryUser && userRole === 'super_admin')
  const allowedModules = isSuperAdmin
    ? ALL_MODULE_IDS
    : Array.isArray(currentDirectoryUser?.modules)
      ? currentDirectoryUser.modules
      : Array.isArray(userModules)
        ? userModules.filter((id) => ALL_MODULE_IDS.includes(id))
        : ALL_MODULE_IDS
  const canAccessModule = (moduleId) => isSuperAdmin || allowedModules.includes(moduleId)
  const canAccessTab = (tabId) => canAccessModule(TAB_TO_MODULE[tabId] || tabId)

  const isLoadingUsersRef = useRef(false)
  const loadTeamUsers = useCallback(async ({ silent = false } = {}) => {
    if (isLoadingUsersRef.current) return
    isLoadingUsersRef.current = true
    if (!silent) setIsLoadingUsers(true)
    try {
      const { users, synced } = await fetchTeamUsers()
      setTeamUsersSynced(synced)
      const list = Array.isArray(users) ? [...users] : []
      if (normalizedUserEmail && !list.some((u) => u.email === normalizedUserEmail)) {
        const nameParts = (userName || '').trim().split(/\s+/)
        const selfEntry = {
          email: normalizedUserEmail,
          given_name: nameParts[0] || '',
          surname: nameParts.slice(1).join(' ') || '',
          full_name: (userName || normalizedUserEmail).trim(),
          contact_no: '',
          role:
            SUPER_ADMIN_EMAILS.includes(normalizedUserEmail) || userRole === 'super_admin'
              ? 'super_admin'
              : 'staff',
          modules:
            SUPER_ADMIN_EMAILS.includes(normalizedUserEmail) || userRole === 'super_admin'
              ? [...ALL_MODULE_IDS]
              : Array.isArray(userModules)
                ? userModules.filter((id) => ALL_MODULE_IDS.includes(id))
                : [...ALL_MODULE_IDS],
        }
        list.unshift(selfEntry)
        upsertTeamUser(selfEntry).catch(() => {})
      }
      for (const adminEmail of SUPER_ADMIN_EMAILS) {
        const normAdmin = adminEmail.trim().toLowerCase()
        if (normAdmin && !list.some((u) => u.email === normAdmin)) {
          list.push({
            email: normAdmin,
            given_name: 'Admin',
            surname: '',
            full_name: normAdmin,
            contact_no: '',
            role: 'super_admin',
            modules: [...ALL_MODULE_IDS],
          })
        }
      }
      setTeamUsers(list)
    } finally {
      isLoadingUsersRef.current = false
      if (!silent) setIsLoadingUsers(false)
    }
  }, [normalizedUserEmail, userName, userRole, userModules])

  useEffect(() => {
    loadTeamUsers()
  }, [loadTeamUsers])

  const slideNotifSeenKey = `gowithus_slide_seen_${userId}`
  const [slideNotif, setSlideNotif] = useState(null)
  const slideNotifQueueRef = useRef([])
  const slideNotifSeenRef = useRef(null)
  if (slideNotifSeenRef.current === null) {
    try {
      const raw = window.sessionStorage.getItem(slideNotifSeenKey)
      slideNotifSeenRef.current = new Set(raw ? JSON.parse(raw) : [])
    } catch {
      slideNotifSeenRef.current = new Set()
    }
  }
  const slideNotifTimerRef = useRef(null)
  const [activeTab, setActiveTab] = useState(() => {
    try {
      const hashTab = window.location.hash.replace(/^#\/?/, '').trim()
      if (hashTab && VALID_TABS.has(hashTab)) return hashTab
      const saved = sessionStorage.getItem(`gowithus_active_tab_${userId}`)
      if (saved && VALID_TABS.has(saved)) return saved
    } catch {
      // Ignore storage errors
    }
    return 'dashboard'
  })

  useEffect(() => {
    if (!canAccessTab(activeTab) && allowedModules.length > 0) {
      setActiveTab(allowedModules[0])
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTab, isSuperAdmin, allowedModules.join(',')])

  const isHistoryNavRef = useRef(false)
  const hasInitializedHashRef = useRef(false)

  useEffect(() => {
    const syncFromHash = () => {
      try {
        const hashTab = window.location.hash.replace(/^#\/?/, '').trim()
        if (hashTab && VALID_TABS.has(hashTab) && canAccessTab(hashTab)) {
          isHistoryNavRef.current = true
          setActiveTab((prev) => (prev === hashTab ? prev : hashTab))
        }
      } catch {
        // Ignore history errors
      }
    }
    window.addEventListener('popstate', syncFromHash)
    window.addEventListener('hashchange', syncFromHash)
    return () => {
      window.removeEventListener('popstate', syncFromHash)
      window.removeEventListener('hashchange', syncFromHash)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isSuperAdmin, allowedModules.join(',')])

  useEffect(() => {
    try {
      sessionStorage.setItem(`gowithus_active_tab_${userId}`, activeTab)
      const targetHash = `#/${activeTab}`
      if (!hasInitializedHashRef.current) {
        hasInitializedHashRef.current = true
        if (window.location.hash !== targetHash) {
          window.history.replaceState({ tab: activeTab }, '', targetHash)
        }
      } else if (isHistoryNavRef.current) {
        isHistoryNavRef.current = false
      } else if (window.location.hash !== targetHash) {
        window.history.pushState({ tab: activeTab }, '', targetHash)
      }
    } catch {
      // Ignore storage/history errors
    }
  }, [userId, activeTab])
  const [expiringFilter, setExpiringFilter] = useState('within6m')
  const [visaStatusFilter, setVisaStatusFilter] = useState('ALL')
  const [visaOpenAdd, setVisaOpenAdd] = useState(false)
  const [visaResetKey, setVisaResetKey] = useState(0)
  const [initialViewingTravel, setInitialViewingTravel] = useState(null)
  const [initialViewingVisa, setInitialViewingVisa] = useState(null)
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false)
  const [companyProfile, setCompanyProfile] = useState(() => {
    try {
      const saved = localStorage.getItem(COMPANY_PROFILE_KEY)
      return saved ? { ...DEFAULT_COMPANY_PROFILE, ...JSON.parse(saved) } : DEFAULT_COMPANY_PROFILE
    } catch {
      return DEFAULT_COMPANY_PROFILE
    }
  })
  const [isProfileModalOpen, setIsProfileModalOpen] = useState(false)
  const [isSettingsModalOpen, setIsSettingsModalOpen] = useState(false)
  const [settingsTab, setSettingsTab] = useState('account') // 'account' | 'export' | 'other'
  const [userSettingsPrefs, setUserSettingsPrefs] = useState(() =>
    readUserStorage(userId, 'gowithus_user_prefs_v1', {
      defaultTab: 'dashboard',
      autoLiveFlightCheck: true,
      showFlightNotifications: true,
      showSlideNotifications: false,
      compactView: false,
    })
  )
  const [leaveRequests, setLeaveRequests] = useState([])
  const [activityLogs, setActivityLogs] = useState([])
  const [deletedAdminLogIds, setDeletedAdminLogIds] = useState([])
  const recordActivityLog = useCallback(
    (category, action, details = '') => {
      const entry = {
        id: `log-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        timestamp: new Date().toISOString(),
        actor: displayUserName || userName || normalizedUserEmail || userEmail || 'User',
        actor_email: normalizedUserEmail || userEmail || '',
        category: String(category || 'System'),
        action: String(action || ''),
        details: String(details || ''),
      }
      setActivityLogs((prev) => {
        const next = [entry, ...prev].slice(0, 300)
        upsertAppSetting('activity_logs', next)
          .then(() => broadcastWorkspaceUpdate('activity_logs'))
          .catch(() => {})
        return next
      })
    },
    [displayUserName, userName, normalizedUserEmail, userEmail]
  )
  const loadActivityLogs = useCallback(async () => {
    try {
      const [saved, deletedIds] = await Promise.all([
        fetchAppSetting('activity_logs'),
        fetchAppSetting('deleted_admin_log_ids'),
      ])
      if (Array.isArray(saved)) setActivityLogs(saved)
      if (Array.isArray(deletedIds)) setDeletedAdminLogIds(deletedIds)
    } catch {
      // ignore load error
    }
  }, [])
  useEffect(() => {
    loadActivityLogs()
  }, [loadActivityLogs])
  const [isLeaveModalOpen, setIsLeaveModalOpen] = useState(false)
  const parsePermissionTimeWindow = (raw) => {
    const upper = String(raw || '').toUpperCase().trim()
    const matches = Array.from(
      upper.matchAll(/(\d{1,2})(?::(\d{2}))?\s*(AM|PM)/g)
    )
    if (matches.length < 2) {
      return { valid: false, formatted: upper, hours: 0 }
    }
    const toMins = (m) => {
      let hr = Number(m[1])
      const min = Number(m[2] || 0)
      const mer = m[3]
      if (hr < 1 || hr > 12 || min < 0 || min > 59) return null
      if (mer === 'AM' && hr === 12) hr = 0
      if (mer === 'PM' && hr !== 12) hr += 12
      return hr * 60 + min
    }
    const fmt = (m) => `${Number(m[1])}:${String(Number(m[2] || 0)).padStart(2, '0')} ${m[3]}`
    const m1 = toMins(matches[0])
    const m2 = toMins(matches[1])
    if (m1 === null || m2 === null || m2 <= m1) {
      return { valid: false, formatted: upper, hours: 0 }
    }
    const hrs = Math.round(((m2 - m1) / 60) * 100) / 100
    return {
      valid: true,
      formatted: `${fmt(matches[0])} - ${fmt(matches[1])}`,
      hours: hrs,
    }
  }
  const autoFormatPermissionInput = (raw, prevRaw = '') => {
    let val = String(raw || '').toUpperCase()
    const isDeleting = val.length < String(prevRaw || '').length
    if (isDeleting) return val
    // Auto-insert colon for 3- or 4-digit times (e.g. 700 -> 7:00, 0700 -> 7:00, 1000 -> 10:00)
    val = val.replace(/\b(0?[1-9]|1[0-2])(\d{2})\b/g, (_, h, m) => `${Number(h)}:${m}`)
    // Auto-expand bare hour + AM/PM (e.g. 7PM -> 7:00 PM, 10AM -> 10:00 AM)
    val = val.replace(
      /\b(0?[1-9]|1[0-2])\s*(AM|PM)\b/g,
      (_, h, mer) => `${Number(h)}:00 ${mer}`
    )
    // Auto-space before AM/PM like 10:00AM -> 10:00 AM
    val = val.replace(/(\d)(AM|PM)\b/g, '$1 $2')
    // Auto-append " - " after first AM/PM if user hasn't typed separator yet
    if (/^\s*\d{1,2}(?::\d{2})?\s+(?:AM|PM)$/.test(val)) {
      return `${val.trim()} - `
    }
    return val
  }
  const [leaveDraft, setLeaveDraft] = useState({
    type: 'Leave Request',
    date: '',
    durationHours: '0',
    timeRange: '',
    reason: '',
  })
  const getMonthlyLeaveStats = (emailVal, dateVal, excludeId = '') => {
    const cleanEm = String(emailVal || '').trim().toLowerCase()
    const monthKey = String(dateVal || new Date().toISOString().slice(0, 10)).slice(0, 7)
    let leavesUsed = 0
    let permissionHoursUsed = 0
    for (const r of leaveRequests) {
      if (excludeId && r.id === excludeId) continue
      if (r.status === 'rejected') continue
      if (String(r.user_email || '').trim().toLowerCase() !== cleanEm) continue
      if (String(r.date || '').slice(0, 7) !== monthKey) continue
      if (r.type === 'Permission') {
        permissionHoursUsed += Number(r.durationHours || 1) || 0
      } else {
        leavesUsed += 1
      }
    }
    return { monthKey, leavesUsed, permissionHoursUsed }
  }
  const computeLeaveRuleTag = (emailVal, typeVal, dateVal, durationHrs, excludeId = '') => {
    const { leavesUsed, permissionHoursUsed } = getMonthlyLeaveStats(emailVal, dateVal, excludeId)
    if (typeVal === 'Leave Request' && leavesUsed >= 1) return 'LOP'
    if (typeVal === 'Permission' && permissionHoursUsed + (Number(durationHrs || 0) || 0) > 2) {
      return 'Half Day Leave'
    }
    return ''
  }
  const [isSavingLeave, setIsSavingLeave] = useState(false)
  const loadLeaveRequests = useCallback(async () => {
    try {
      const saved = await fetchAppSetting('leave_requests')
      if (Array.isArray(saved)) setLeaveRequests(saved)
    } catch {
      // ignore load error
    }
  }, [])
  useEffect(() => {
    loadLeaveRequests()
  }, [loadLeaveRequests])

  const broadcastWorkspaceUpdate = useCallback((type = 'workspace_updated') => {
    try {
      if (typeof BroadcastChannel !== 'undefined') {
        const ch = new BroadcastChannel('gowithus_notifications_v1')
        ch.postMessage({ type, ts: Date.now() })
        ch.close()
      }
    } catch {
      // Ignore BroadcastChannel errors
    }
    apiFetch('/api/notifications/broadcast', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ type }),
    }).catch(() => {})
  }, [])

  const TITLE_PREFIXES = ['Mr', 'Mrs', 'Ms', 'Miss', 'Dr', 'Mstr']
  const normalizeCustomerNameKey = (val) =>
    String(val || '')
      .trim()
      .replace(/^(?:mr|mrs|ms|miss|dr|mstr)\.?\s+/i, '')
      .replace(/\s+/g, ' ')
      .toLowerCase()

  const parseCustomerNameParts = (rawName) => {
    const clean = String(rawName || '').trim().replace(/\s+/g, ' ')
    const parts = clean.split(' ').filter(Boolean)
    const titleMatch = TITLE_PREFIXES.find(
      (t) => parts[0] && t.toLowerCase() === parts[0].replace('.', '').toLowerCase()
    )
    const rest = titleMatch ? parts.slice(1) : parts
    return {
      title: titleMatch || 'Mr',
      firstName: rest[0] || clean || 'Domestic Client',
      lastName: rest.slice(1).join(' '),
    }
  }

  const findExistingCustomerByName = (records, rawName) => {
    const key = normalizeCustomerNameKey(rawName)
    if (!key) return null
    return (
      (records || []).find((r) => {
        const candidate = normalizeCustomerNameKey(`${r.first_name || ''} ${r.last_name || ''}`)
        const candidateWithTitle = normalizeCustomerNameKey(
          `${r.title || ''} ${r.first_name || ''} ${r.last_name || ''}`
        )
        return (candidate && candidate === key) || (candidateWithTitle && candidateWithTitle === key)
      }) || null
    )
  }

  const handleQuickSaveDomesticCustomer = (raw) => {
    const fullName = String(raw?.name || '').trim()
    const existing = findExistingCustomerByName(confirmedRecords, fullName)
    if (existing) {
      showToast('Linked existing customer.')
      return existing
    }
    const { title, firstName, lastName } = parseCustomerNameParts(fullName)
    const newRec = {
      id: `cust-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      title,
      first_name: firstName,
      last_name: lastName,
      passport_number: '',
      is_domestic: true,
      familyRole: raw?.familyRole || '',
      familyHeadId: raw?.familyHeadId || '',
      familyHeadName: raw?.familyHeadName || '',
      remarks: raw?.remarks || 'Domestic Travel (Without Passport)',
      created_at: new Date().toISOString(),
    }
    setConfirmedRecords((prev) => [newRec, ...prev])
    if (isSupabaseConfigured) {
      upsertPassportRecord(newRec).catch((err) => {
        console.error('Failed to save domestic customer to Supabase:', err)
        showToast('Saved locally, but failed to sync customer to Supabase.', 'error')
      })
    }
    showToast('Domestic customer saved (without passport).')
    return newRec
  }

  const isSyncingWorkspaceRef = useRef(false)
  const syncWorkspaceFromServer = useCallback(async () => {
    if (!isSupabaseConfigured || isSyncingWorkspaceRef.current) return
    isSyncingWorkspaceRef.current = true
    try {
      await Promise.all([
        fetchPassportRecords()
          .then((remote) => {
            if (Array.isArray(remote)) {
              setConfirmedRecords((prev) => {
                const localById = new Map(prev.map((p) => [p.id, p]))
                return remote.map((r) => {
                  const local = localById.get(r.id)
                  if (!local) return r
                  return {
                    ...r,
                    passport_preview: r.passport_preview || local.passport_preview || '',
                    passport_photo: r.passport_photo || local.passport_photo || '',
                    photo_name: r.photo_name || local.photo_name || '',
                  }
                })
              })
            }
          })
          .catch(() => {}),
        fetchTravelEvents()
          .then((remote) => {
            if (Array.isArray(remote)) setTravelEvents(remote)
          })
          .catch(() => {}),
        fetchVisaRecords()
          .then((remote) => {
            if (Array.isArray(remote)) setVisaRecords(remote)
          })
          .catch(() => {}),
        fetchTourEvents()
          .then((remote) => {
            if (Array.isArray(remote)) setTourEvents(remote)
          })
          .catch(() => {}),
        fetchHotelEvents()
          .then((remote) => {
            if (Array.isArray(remote)) setHotelEvents(remote)
          })
          .catch(() => {}),
        fetchAppSetting('boarding_stages')
          .then((val) => {
            if (val && typeof val === 'object') {
              setBoardingStages((prev) => ({ ...prev, ...val }))
            }
          })
          .catch(() => {}),
        fetchAppSetting('company_profile')
          .then((val) => {
            if (val && typeof val === 'object') {
              setCompanyProfile((prev) => ({ ...prev, ...val }))
            }
          })
          .catch(() => {}),
        fetchAppSetting('acknowledged_flight_alerts')
          .then((val) => {
            if (Array.isArray(val)) setAcknowledgedFlightAlerts(val)
          })
          .catch(() => {}),
        loadLeaveRequests(),
        loadActivityLogs(),
      ])
    } finally {
      isSyncingWorkspaceRef.current = false
    }
  }, [loadLeaveRequests, loadActivityLogs])

  useEffect(() => {
    let es = null
    try {
      es = new EventSource(getApiUrl('/api/notifications/stream'))
      es.onmessage = () => {
        if (isSuperAdmin) loadTeamUsers({ silent: true })
        syncWorkspaceFromServer()
      }
    } catch {
      // Ignore SSE unsupported environment
    }

    let bc = null
    try {
      if (typeof BroadcastChannel !== 'undefined') {
        bc = new BroadcastChannel('gowithus_notifications_v1')
        bc.onmessage = () => {
          if (isSuperAdmin) loadTeamUsers({ silent: true })
          syncWorkspaceFromServer()
        }
      }
    } catch {
      // Ignore BroadcastChannel errors
    }

    const onFocus = () => {
      if (isSuperAdmin) loadTeamUsers({ silent: true })
      syncWorkspaceFromServer()
    }
    window.addEventListener('focus', onFocus)

    return () => {
      if (es) es.close()
      if (bc) bc.close()
      window.removeEventListener('focus', onFocus)
    }
  }, [isSuperAdmin, loadTeamUsers, syncWorkspaceFromServer])
  const [selfEditDraft, setSelfEditDraft] = useState({
    email: '',
    given_name: '',
    surname: '',
    contact_no: '',
  })
  const [isSavingSelfEdit, setIsSavingSelfEdit] = useState(false)
  const [selfEditFeedback, setSelfEditFeedback] = useState(null)
  const [otpSent, setOtpSent] = useState(false)
  const [otpCode, setOtpCode] = useState('')
  const [otpNewPassword, setOtpNewPassword] = useState('')
  const [otpConfirmPassword, setOtpConfirmPassword] = useState('')
  const [isSendingOtp, setIsSendingOtp] = useState(false)
  const [isVerifyingOtp, setIsVerifyingOtp] = useState(false)
  const [otpFeedback, setOtpFeedback] = useState(null)
  const [isAccountMenuOpen, setIsAccountMenuOpen] = useState(false)
  const [isNotificationOpen, setIsNotificationOpen] = useState(false)
  const [notifPermission, setNotifPermission] = useState(() =>
    typeof Notification !== 'undefined' ? Notification.permission : 'unsupported'
  )
  const sentSiteNotifsRef = useRef(
    new Set(readUserStorage(userId, 'gowithus_sent_site_notifs_v1', []))
  )
  const [notificationTab, setNotificationTab] = useState('alerts') // 'alerts' | 'notify'
  const [dismissedNotifIds, setDismissedNotifIds] = useState(() =>
    readUserStorage(userId, 'gowithus_dismissed_notifs_v1', [])
  )
  useEffect(() => {
    try {
      localStorage.setItem(
        getUserStorageKey(userId, 'gowithus_dismissed_notifs_v1'),
        JSON.stringify(dismissedNotifIds)
      )
    } catch {}
  }, [userId, dismissedNotifIds])
  const [readNotifIds, setReadNotifIds] = useState([])
  const notifReceivedRef = useRef(readUserStorage(userId, 'gowithus_notif_received_v1', {}))
  const getNotifReceivedAt = (id) => {
    const map = notifReceivedRef.current || {}
    if (map[id]) return map[id]
    const now = new Date()
    const dd = String(now.getDate()).padStart(2, '0')
    const mm = String(now.getMonth() + 1).padStart(2, '0')
    const yyyy = now.getFullYear()
    const tm = now.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hour12: true })
    const stamp = `${dd}/${mm}/${yyyy} • ${tm}`
    map[id] = stamp
    notifReceivedRef.current = map
    try {
      localStorage.setItem(getUserStorageKey(userId, 'gowithus_notif_received_v1'), JSON.stringify(map))
    } catch {}
    return stamp
  }

  const openMySettingsModal = () => {
    setIsAccountMenuOpen(false)
    setSettingsTab('account')
    const fallbackParts = (userName || '').trim().split(/\s+/)
    setSelfEditDraft({
      email: currentDirectoryUser?.email || normalizedUserEmail || userEmail || '',
      given_name: currentDirectoryUser?.given_name || fallbackParts[0] || '',
      surname: currentDirectoryUser?.surname || fallbackParts.slice(1).join(' ') || '',
      contact_no: currentDirectoryUser?.contact_no || '',
      smtp_password: '',
    })
    setSelfEditFeedback(null)
    setOtpSent(false)
    setOtpCode('')
    setOtpNewPassword('')
    setOtpConfirmPassword('')
    setOtpFeedback(null)
    setIsSettingsModalOpen(true)
  }
  const [deleteConfirm, setDeleteConfirm] = useState(null)
  const [duplicatePrompt, setDuplicatePrompt] = useState(null)

  const requestDeleteConfirmation = (title, description, onConfirm) => {
    if (!isSuperAdmin) return
    setDeleteConfirm({
      title,
      description,
      step: 1,
      confirmText: '',
      onConfirm,
    })
  }
  const [searchScope, setSearchScope] = useState(SEARCH_SCOPES[0])
  const [isSearchScopeOpen, setIsSearchScopeOpen] = useState(false)
  const [searchText, setSearchText] = useState('')
  const [customerSearchTarget, setCustomerSearchTarget] = useState({
    query: '',
    customerId: null,
    ts: 0,
  })
  const searchInputRef = useRef(null)

  useEffect(() => {
    const onKeyDown = (e) => {
      if (
        e.key === '/' &&
        !['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName)
      ) {
        e.preventDefault()
        searchInputRef.current?.focus()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])
  const [profileModalTab, setProfileModalTab] = useState('company')
  const [isAddUserModalOpen, setIsAddUserModalOpen] = useState(false)
  const [showPassFields, setShowPassFields] = useState({
    addUser: false,
    editUser: false,
    otpNew: false,
    otpConfirm: false,
  })
  const [profileDraft, setProfileDraft] = useState(DEFAULT_COMPANY_PROFILE)
  const [newUserForm, setNewUserForm] = useState({
    userName: '',
    email: '',
    givenName: '',
    surname: '',
    contactNo: '',
    password: '',
    role: 'staff',
    modules: [...ALL_MODULE_IDS],
  })
  const [isCreatingUser, setIsCreatingUser] = useState(false)
  const [newUserFeedback, setNewUserFeedback] = useState(null)
  const [dailyAgendaIndex, setDailyAgendaIndex] = useState(() => getDailyAgendaIndex())
  const dailyAgenda = DAILY_TRAVEL_AGENDAS[dailyAgendaIndex]

  useEffect(() => {
    const timer = setInterval(() => {
      setDailyAgendaIndex(getDailyAgendaIndex())
    }, 60000)
    return () => clearInterval(timer)
  }, [])
  const DEFAULT_COUNTRIES = [
    'Australia', 'Austria', 'Bahrain', 'Bangladesh', 'Belgium', 'Bhutan', 'Brazil',
    'Cambodia', 'Canada', 'China', 'Croatia', 'Czech Republic', 'Denmark', 'Egypt',
    'Finland', 'France', 'Germany', 'Greece', 'Hong Kong', 'Hungary', 'Iceland',
    'India', 'Indonesia', 'Ireland', 'Israel', 'Italy', 'Japan', 'Jordan', 'Kenya',
    'Kuwait', 'Malaysia', 'Maldives', 'Mauritius', 'Mexico', 'Morocco', 'Nepal',
    'Netherlands', 'New Zealand', 'Norway', 'Oman', 'Philippines', 'Poland',
    'Portugal', 'Qatar', 'Russia', 'Saudi Arabia', 'Singapore', 'South Africa',
    'South Korea', 'Spain', 'Sri Lanka', 'Sweden', 'Switzerland', 'Taiwan',
    'Tanzania', 'Thailand', 'Turkey', 'United Arab Emirates', 'United Kingdom',
    'United States', 'Vietnam',
  ]
  const [countries, setCountries] = useState(DEFAULT_COUNTRIES)
  const [queue, setQueue] = useState([]) // Pending/scanned items waiting for review
  const [activeId, setActiveId] = useState(null)
  const [familyMode, setFamilyMode] = useState(false)
  const [familyHead, setFamilyHead] = useState(null) // { id, first_name, last_name }
  const [familyPromptRecord, setFamilyPromptRecord] = useState(null)
  const [travelEvents, setTravelEvents] = useState(() =>
    readUserStorage(userId, TRAVEL_STORAGE_KEY, [])
  )
  const [visaRecords, setVisaRecords] = useState(() =>
    readUserStorage(userId, VISA_STORAGE_KEY, [])
  )
  const [confirmedRecords, setConfirmedRecords] = useState(() =>
    readUserStorage(userId, STORAGE_KEY, [])
  )
  const [flightAlerts, setFlightAlerts] = useState([])
  const [showDashboardAlertBanner, setShowDashboardAlertBanner] = useState(false)
  useEffect(() => {
    if (flightAlerts.length === 0) {
      setShowDashboardAlertBanner(false)
      return undefined
    }
    setShowDashboardAlertBanner(true)
    const timer = setTimeout(() => {
      setShowDashboardAlertBanner(false)
    }, 5000)
    return () => clearTimeout(timer)
  }, [flightAlerts])
  const sentFlightAlertsRef = useRef(
    new Set(readUserStorage(userId, SENT_FLIGHT_ALERTS_KEY, []))
  )
  useEffect(() => {
    sentFlightAlertsRef.current = new Set(readUserStorage(userId, SENT_FLIGHT_ALERTS_KEY, []))
  }, [userId])
  const [acknowledgedFlightAlerts, setAcknowledgedFlightAlerts] = useState(() =>
    readUserStorage(userId, ACK_FLIGHT_ALERTS_KEY, [])
  )
  const acknowledgedFlightAlertsRef = useRef(acknowledgedFlightAlerts)
  useEffect(() => {
    acknowledgedFlightAlertsRef.current = acknowledgedFlightAlerts
    try {
      localStorage.setItem(
        getUserStorageKey(userId, ACK_FLIGHT_ALERTS_KEY),
        JSON.stringify(acknowledgedFlightAlerts)
      )
    } catch {
      // ignore quota errors
    }
  }, [userId, acknowledgedFlightAlerts])

  const handleAcknowledgeFlightAlert = (alertKey, acknowledgedBy = '') => {
    if (!alertKey) return
    const byName = (acknowledgedBy || '').trim()
    setAcknowledgedFlightAlerts((prev) => {
      const exists = prev.some((item) =>
        typeof item === 'string' ? item === alertKey : item?.key === alertKey
      )
      if (exists) return prev
      const next = [
        ...prev,
        { key: alertKey, by: byName, at: new Date().toISOString() },
      ]
      upsertAppSetting('acknowledged_flight_alerts', next).catch(() => {})
      return next
    })
    setFlightAlerts((prev) => prev.filter((a) => a.key !== alertKey))
    const [evId, msgText] = String(alertKey).split(/:(.+)/)
    const cleanId = String(evId || '').replace(/-return$/, '')
    const matchedEv = (travelEvents || []).find((e) => e.id === cleanId || e.id === evId)
    const paxLabel = matchedEv
      ? `${matchedEv.passenger_name || 'Passenger'}${matchedEv.flight_number ? ` (${matchedEv.flight_number})` : ''}`
      : evId
    recordActivityLog(
      'Air Ticket',
      'Acknowledged Time Change',
      `${paxLabel}${msgText ? ` — ${msgText}` : ''}${byName ? ` (Ack by ${byName})` : ''}`
    )
    showToast(byName ? `Flight delay acknowledged by ${byName}.` : 'Flight delay acknowledged.')
  }
  const [boardingStages, setBoardingStages] = useState(() =>
    readUserStorage(userId, BOARDING_STORAGE_KEY, {})
  )
  const [tourEvents, setTourEvents] = useState(() =>
    readUserStorage(userId, TOUR_STORAGE_KEY, [])
  )
  const [tourOpenAdd, setTourOpenAdd] = useState(false)
  const [hotelEvents, setHotelEvents] = useState(() =>
    readUserStorage(userId, HOTEL_STORAGE_KEY, [])
  )
  const [hotelOpenAdd, setHotelOpenAdd] = useState(false)
  const [travelOpenAdd, setTravelOpenAdd] = useState(false)
  const [sidebarNavSeq, setSidebarNavSeq] = useState(0)
  const navigateFromSidebar = (tab, { openAdd = false } = {}) => {
    setIsNotificationOpen(false)
    setIsAccountMenuOpen(false)
    setIsSettingsModalOpen(false)
    setIsLeaveModalOpen(false)
    setMobileMenuOpen(false)
    setSidebarNavSeq((n) => n + 1)
    if (tab === 'travel') {
      setInitialViewingTravel(null)
      setTravelOpenAdd(openAdd)
    } else if (tab === 'tour_calendar') {
      setTourOpenAdd(openAdd)
    } else if (tab === 'hotel') {
      setHotelOpenAdd(openAdd)
    } else if (tab === 'visa') {
      setInitialViewingVisa(null)
      setVisaStatusFilter('ALL')
      setVisaOpenAdd(openAdd)
      setVisaResetKey((k) => k + 1)
    } else if (tab === 'new_customer') {
      setEditingCustomerRecord(null)
      setNewCustomerFamilyHead(null)
    }
    setActiveTab(tab)
  }
  const [editingCustomerRecord, setEditingCustomerRecord] = useState(null)
  const [newCustomerFamilyHead, setNewCustomerFamilyHead] = useState(null)
  const [hasNewCustomerDraft, setHasNewCustomerDraft] = useState(() => {
    try {
      return Boolean(localStorage.getItem('gowithus_new_customer_draft_v1'))
    } catch {
      return false
    }
  })
  const [hasTicketDraft, setHasTicketDraft] = useState(() => {
    try {
      return Boolean(localStorage.getItem('gowithus_new_ticket_draft_v1'))
    } catch {
      return false
    }
  })
  const [hasVisaDraft, setHasVisaDraft] = useState(() => {
    try {
      return Boolean(localStorage.getItem('gowithus_new_visa_draft_v1'))
    } catch {
      return false
    }
  })

  useEffect(() => {
    try {
      localStorage.setItem(
        getUserStorageKey(userId, TOUR_STORAGE_KEY),
        JSON.stringify(tourEvents)
      )
    } catch {
      // Ignore storage quota errors
    }
  }, [userId, tourEvents])

  useEffect(() => {
    try {
      localStorage.setItem(
        getUserStorageKey(userId, HOTEL_STORAGE_KEY),
        JSON.stringify(hotelEvents)
      )
    } catch {
      // Ignore storage quota errors
    }
  }, [userId, hotelEvents])

  useEffect(() => {
    try {
      localStorage.setItem(
        getUserStorageKey(userId, BOARDING_STORAGE_KEY),
        JSON.stringify(boardingStages)
      )
    } catch {
      // Ignore storage quota errors
    }
  }, [userId, boardingStages])

  useEffect(() => {
    try {
      const compactRecords = confirmedRecords.map((r) => ({
        ...r,
        passport_photo:
          r.passport_photo && !r.passport_photo.startsWith('data:') ? r.passport_photo : '',
        passport_preview:
          r.passport_preview && !r.passport_preview.startsWith('data:') ? r.passport_preview : '',
      }))
      localStorage.setItem(
        getUserStorageKey(userId, STORAGE_KEY),
        JSON.stringify(compactRecords)
      )
    } catch {
      // Ignore storage quota errors
    }
  }, [userId, confirmedRecords])

  useEffect(() => {
    try {
      localStorage.setItem(
        getUserStorageKey(userId, TRAVEL_STORAGE_KEY),
        JSON.stringify(travelEvents)
      )
    } catch {
      // Ignore storage quota errors
    }
  }, [userId, travelEvents])

  useEffect(() => {
    try {
      localStorage.setItem(
        getUserStorageKey(userId, VISA_STORAGE_KEY),
        JSON.stringify(visaRecords)
      )
    } catch {
      // Ignore storage quota errors
    }
  }, [userId, visaRecords])

  useEffect(() => {
    if (!isSupabaseConfigured) {
      setDbStatus('inactive')
      return
    }
    let cancelled = false
    fetchPassportRecords()
      .then((remoteRecords) => {
        if (cancelled) return
        setDbStatus('active')
        if (remoteRecords.length > 0) {
          setConfirmedRecords((localRecords) => {
            const localById = new Map(localRecords.map((r) => [r.id, r]))
            return remoteRecords.map((r) => {
              const local = localById.get(r.id)
              if (!local) return r
              return {
                ...r,
                passport_preview: r.passport_preview || local.passport_preview || '',
                passport_photo: r.passport_photo || local.passport_photo || '',
                photo_name: r.photo_name || local.photo_name || '',
              }
            })
          })
        } else {
          // If Supabase is empty but localStorage has records, sync them up once
          setConfirmedRecords((localRecords) => {
            if (localRecords.length > 0) {
              Promise.all(localRecords.map((rec) => upsertPassportRecord(rec))).catch((err) =>
                console.error('Failed to migrate local records to Supabase:', err)
              )
            }
            return localRecords
          })
        }
      })
      .catch((err) => {
        if (!cancelled) setDbStatus('inactive')
        console.error('Failed to load records from Supabase:', err)
      })

    fetchTravelEvents()
      .then((remoteEvents) => {
        if (cancelled) return
        if (remoteEvents.length > 0) {
          setTravelEvents(remoteEvents)
        } else {
          setTravelEvents((localEvents) => {
            if (localEvents.length > 0) {
              Promise.all(localEvents.map((ev) => upsertTravelEvent(ev))).catch(() => {})
            }
            return localEvents
          })
        }
      })
      .catch((err) => {
        console.error('Failed to load travel events from Supabase:', err)
      })

    fetchVisaRecords()
      .then((remoteVisas) => {
        if (cancelled) return
        if (remoteVisas.length > 0) {
          setVisaRecords(remoteVisas)
        } else {
          setVisaRecords((localVisas) => {
            if (localVisas.length > 0) {
              Promise.all(localVisas.map((v) => upsertVisaRecord(v))).catch(() => {})
            }
            return localVisas
          })
        }
      })
      .catch((err) => {
        console.error('Failed to load visa records from Supabase:', err)
      })

    fetchTourEvents()
      .then((remoteTours) => {
        if (cancelled) return
        if (remoteTours.length > 0) {
          setTourEvents(remoteTours)
        } else {
          setTourEvents((localTours) => {
            if (localTours.length > 0) {
              Promise.all(localTours.map((t) => upsertTourEvent(t))).catch(() => {})
            }
            return localTours
          })
        }
      })
      .catch((err) => {
        console.error('Failed to load tour events from Supabase:', err)
      })

    fetchHotelEvents()
      .then((remoteHotels) => {
        if (cancelled) return
        if (remoteHotels.length > 0) {
          setHotelEvents(remoteHotels)
        } else {
          setHotelEvents((localHotels) => {
            if (localHotels.length > 0) {
              Promise.all(localHotels.map((h) => upsertHotelEvent(h))).catch(() => {})
            }
            return localHotels
          })
        }
      })
      .catch((err) => {
        console.error('Failed to load hotel events from Supabase:', err)
      })

    fetchAppSetting('company_profile')
      .then((val) => {
        if (!cancelled && val && typeof val === 'object') {
          setCompanyProfile((prev) => ({ ...prev, ...val }))
        }
      })
      .catch(() => {})

    fetchAppSetting('boarding_stages')
      .then((val) => {
        if (!cancelled && val && typeof val === 'object') {
          setBoardingStages((prev) => ({ ...prev, ...val }))
        }
      })
      .catch(() => {})

    fetchAppSetting('acknowledged_flight_alerts')
      .then((val) => {
        if (!cancelled && Array.isArray(val) && val.length > 0) {
          setAcknowledgedFlightAlerts(val)
        }
      })
      .catch(() => {})

    const refreshDbStatus = () => {
      checkDatabaseHealth().then((ok) => {
        if (!cancelled) setDbStatus(ok ? 'active' : 'inactive')
      })
    }
    const intervalId = setInterval(refreshDbStatus, 30000)
    const handleOffline = () => setDbStatus('inactive')
    window.addEventListener('online', refreshDbStatus)
    window.addEventListener('offline', handleOffline)

    return () => {
      cancelled = true
      clearInterval(intervalId)
      window.removeEventListener('online', refreshDbStatus)
      window.removeEventListener('offline', handleOffline)
    }
  }, [userId])

  useEffect(() => {
    const todayStart = new Date()
    todayStart.setHours(0, 0, 0, 0)
    const sevenDaysOut = new Date(todayStart)
    sevenDaysOut.setDate(sevenDaysOut.getDate() + 7)
    sevenDaysOut.setHours(23, 59, 59, 999)
    const isWithin7Days = (dateStr) => {
      const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec((dateStr || '').trim())
      if (!m) return false
      const dt = new Date(Number(m[3]), Number(m[2]) - 1, Number(m[1]))
      return dt >= todayStart && dt <= sevenDaysOut
    }
    const withFlights = (travelEvents || []).filter(
      (ev) => (ev.flight_number || '').trim() && isWithin7Days(ev.travel_date)
    )
    if (withFlights.length === 0) return undefined

    let cancelled = false

    const runAutoFlightCheck = async () => {
      try {
        const resp = await apiFetch('/api/flights/check-live', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            flights: withFlights.map((t) => ({
              id: t.id,
              passenger_name: t.passenger_name || '',
              flight_number: t.flight_number || '',
              travel_date: t.travel_date || '',
              departure_time: t.departure_time || '',
              arrival_time: t.arrival_time || '',
            })),
          }),
        })
        if (!resp.ok || cancelled) return
        const data = await resp.json()
        const changedResults = (data.results || []).filter((r) => r.changed)
        if (changedResults.length === 0 || cancelled) return

        for (const r of changedResults) {
          const ev = withFlights.find((t) => t.id === r.id)
          if (!ev) continue
          const alertKey = `${ev.id}:${r.message}`
          if (
            acknowledgedFlightAlertsRef.current.some((item) =>
              typeof item === 'string' ? item === alertKey : item?.key === alertKey
            )
          ) {
            continue
          }

          const alreadyNotified = sentFlightAlertsRef.current.has(alertKey)
          setFlightAlerts((prev) => {
            if (prev.some((a) => a.key === alertKey)) return prev
            return [
              {
                key: alertKey,
                event: ev,
                passenger_name: ev.passenger_name || 'Passenger',
                flight_number: ev.flight_number || '',
                message: r.message,
                google_url: r.google_url,
                emailStatus: '',
              },
              ...prev,
            ]
          })

          if (!alreadyNotified) {
            sentFlightAlertsRef.current.add(alertKey)
            try {
              localStorage.setItem(
                getUserStorageKey(userId, SENT_FLIGHT_ALERTS_KEY),
                JSON.stringify(Array.from(sentFlightAlertsRef.current))
              )
            } catch {
              // ignore quota errors
            }

            if (typeof Notification !== 'undefined') {
              if (Notification.permission === 'granted') {
                new Notification(`Flight Schedule Changed: ${ev.flight_number}`, {
                  body: `${ev.passenger_name}: ${r.message}`,
                })
              } else if (Notification.permission === 'default') {
                Notification.requestPermission().then((perm) => {
                  if (perm === 'granted') {
                    new Notification(`Flight Schedule Changed: ${ev.flight_number}`, {
                      body: `${ev.passenger_name}: ${r.message}`,
                    })
                  }
                })
              }
            }
          }
        }
      } catch {
        // Ignore background polling errors
      }
    }

    const stopSchedule = scheduleDailyFlightSlotChecks(runAutoFlightCheck)
    return () => {
      cancelled = true
      stopSchedule()
    }
  }, [travelEvents, confirmedRecords])
  const [isDragging, setIsDragging] = useState(false)
  const [isProcessing, setIsProcessing] = useState(false)
  const [isDownloading, setIsDownloading] = useState(false)
  const [copiedId, setCopiedId] = useState(null)
  const [toast, setToast] = useState(null)
  const [scanAllPdfPages, setScanAllPdfPages] = useState(true)
  const [isUploadExpanded, setIsUploadExpanded] = useState(true)
  const [dbStatus, setDbStatus] = useState(isSupabaseConfigured ? 'checking' : 'inactive')

  const fileInputRef = useRef(null)

  const showToast = useCallback((message, type = 'success', durationMs = 3200) => {
    setToast({ message, type })
    setTimeout(() => {
      setToast((curr) => (curr?.message === message ? null : curr))
    }, durationMs)
  }, [])

  const handleDeleteActivityLogs = useCallback(
    (range, visibleMatchingIds = []) => {
      const nowMs = Date.now()
      const rangeMsMap = {
        day: 24 * 3600 * 1000,
        week: 7 * 24 * 3600 * 1000,
        month: 30 * 24 * 3600 * 1000,
      }
      const cutoffMs = range === 'all' ? 0 : nowMs - (rangeMsMap[range] || rangeMsMap.day)
      const isInRange = (ts) => {
        if (range === 'all') return true
        const ms = ts ? new Date(ts).getTime() : 0
        return !Number.isNaN(ms) && ms >= cutoffMs
      }
      setActivityLogs((prev) => {
        const next = prev.filter((item) => !isInRange(item.timestamp))
        upsertAppSetting('activity_logs', next)
          .then(() => broadcastWorkspaceUpdate('activity_logs'))
          .catch(() => {})
        return next
      })
      if (Array.isArray(visibleMatchingIds) && visibleMatchingIds.length > 0) {
        setDeletedAdminLogIds((prev) => {
          const next = Array.from(new Set([...prev, ...visibleMatchingIds])).slice(-1000)
          upsertAppSetting('deleted_admin_log_ids', next).catch(() => {})
          return next
        })
      }
      const labelMap = { day: 'last 24 hours (Day)', week: 'last 7 days (Week)', month: 'last 30 days (Month)', all: 'all' }
      showToast(`Deleted logs for ${labelMap[range] || range}.`)
    },
    [broadcastWorkspaceUpdate, showToast]
  )

  useEffect(() => {
    apiFetch('/api/countries', { skipAuth: true })
      .then((r) => {
        if (!r.ok) throw new Error('Failed to load countries')
        return r.json()
      })
      .then((data) => {
        if (Array.isArray(data.countries) && data.countries.length > 0) {
          setCountries(data.countries)
        }
      })
      .catch(() => {
        // Keep DEFAULT_COUNTRIES fallback if backend isn't reachable
      })
  }, [])

  const activeItem = queue.find((item) => item.id === activeId) || null

  const runScanRequest = useCallback(
    async (file, opts = {}) => {
      const {
        pageIndex = 0,
        rotation = 0,
        crop = null,
        enhance = true,
        scanAllPages = false,
      } = opts

      const formData = new FormData()
      formData.append('file', file)
      formData.append('page_index', String(pageIndex))
      formData.append('rotation', String(rotation))
      formData.append('auto_orient', 'true')
      formData.append('enhance', enhance ? 'true' : 'false')
      formData.append('scan_all_pages', scanAllPages ? 'true' : 'false')
      if (crop) {
        formData.append('crop', JSON.stringify(crop))
      }

      const resp = await apiFetch('/api/scan', {
        method: 'POST',
        body: formData,
      })
      if (!resp.ok) {
        const err = await resp.json().catch(() => ({}))
        throw new Error(err.detail || `Scan failed (${resp.status})`)
      }
      return resp.json()
    },
    []
  )

  const handleFilesSelected = async (fileList) => {
    const files = Array.from(fileList || [])
    if (files.length === 0) return

    setIsProcessing(true)
    const newItems = []

    try {
      for (const file of files) {
        const isPdf =
          file.type === 'application/pdf' ||
          file.name.toLowerCase().endsWith('.pdf')

        // Show immediate local preview for single image while OCR runs
        if (!isPdf && files.length === 1 && !activeItem) {
          const tempUrl = URL.createObjectURL(file)
          const tempId = makeId()
          setQueue((prev) => [
            ...prev,
            {
              id: tempId,
              file,
              filename: file.name,
              previewUrl: tempUrl,
              fields: { ...EMPTY_FIELDS },
              initialFields: { ...EMPTY_FIELDS },
              fieldStatus: {},
              warnings: [],
              mrzFound: false,
              overallConfidence: null,
              pageIndex: 0,
              pageCount: 1,
              rotation: 0,
              enhance: true,
            },
          ])
          setActiveId(tempId)

          const data = await runScanRequest(file, {
            scanAllPages: false,
            enhance: true,
          })
          URL.revokeObjectURL(tempUrl)

          const r = data.results[0]
          setQueue((prev) =>
            prev.map((it) =>
              it.id === tempId
                ? {
                    ...it,
                    previewUrl: r.preview_url,
                    fields: {
                      ...EMPTY_FIELDS,
                      ...r.fields,
                      address: r.additional_fields?.address || r.fields?.address || '',
                      passport_photo: r.fields?.passport_photo || '',
                    },
                    initialFields: {
                      ...EMPTY_FIELDS,
                      ...r.fields,
                      address: r.additional_fields?.address || r.fields?.address || '',
                      passport_photo: r.fields?.passport_photo || '',
                    },
                    fieldStatus: {
                      ...(r.field_status || {}),
                      ...(r.additional_field_status?.address
                        ? { address: r.additional_field_status.address }
                        : {}),
                    },
                    warnings: r.warnings || [],
                    mrzFound: r.mrz_found,
                    overallConfidence: r.overall_confidence,
                    pageIndex: r.page_index,
                    pageCount: data.page_count,
                  }
                : it
            )
          )
          continue
        }

        const data = await runScanRequest(file, {
          scanAllPages: isPdf ? scanAllPdfPages : false,
          enhance: true,
        })

        for (const r of data.results) {
          newItems.push({
            id: makeId(),
            file,
            filename:
              data.page_count > 1
                ? `${file.name} (Page ${r.page_index + 1})`
                : file.name,
            previewUrl: r.preview_url,
            fields: {
              ...EMPTY_FIELDS,
              ...r.fields,
              address: r.additional_fields?.address || r.fields?.address || '',
              passport_photo: r.fields?.passport_photo || '',
            },
            initialFields: {
              ...EMPTY_FIELDS,
              ...r.fields,
              address: r.additional_fields?.address || r.fields?.address || '',
              passport_photo: r.fields?.passport_photo || '',
            },
            fieldStatus: {
                      ...(r.field_status || {}),
                      ...(r.additional_field_status?.address
                        ? { address: r.additional_field_status.address }
                        : {}),
                    },
            warnings: r.warnings || [],
            mrzFound: r.mrz_found,
            overallConfidence: r.overall_confidence,
            pageIndex: r.page_index,
            pageCount: data.page_count,
            rotation: 0,
            enhance: true,
          })
        }
      }

      if (newItems.length > 0) {
        setQueue((prev) => [...prev, ...newItems])
        setActiveId((prev) => prev || newItems[0].id)
      }
      setIsUploadExpanded(false)
      showToast('Passport document(s) processed successfully.')
    } catch (err) {
      showToast(err.message || 'Failed to process uploaded file.', 'error')
    } finally {
      setIsProcessing(false)
      if (fileInputRef.current) {
        fileInputRef.current.value = ''
      }
    }
  }

  const rescanActiveItem = async (overrides = {}) => {
    if (!activeItem || !activeItem.file) {
      showToast('Original file is not attached for re-scanning.', 'error')
      return
    }
    const nextRotation =
      overrides.rotation !== undefined ? overrides.rotation : activeItem.rotation
    const nextPageIndex =
      overrides.pageIndex !== undefined
        ? overrides.pageIndex
        : activeItem.pageIndex
    const nextEnhance =
      overrides.enhance !== undefined ? overrides.enhance : activeItem.enhance
    const crop = overrides.crop || null

    setIsProcessing(true)
    try {
      const data = await runScanRequest(activeItem.file, {
        pageIndex: nextPageIndex,
        rotation: nextRotation,
        crop,
        enhance: nextEnhance,
        scanAllPages: false,
      })
      const r = data.results[0]
      const isPageSwitch = overrides.pageIndex !== undefined
      setQueue((prev) =>
        prev.map((it) => {
          if (it.id !== activeItem.id) return it
          const nextFields = { ...EMPTY_FIELDS, ...r.fields }
          nextFields.address = r.additional_fields?.address || r.fields?.address || ''
          nextFields.passport_photo = r.fields?.passport_photo || ''

          if (isPageSwitch && it.fields) {
            for (const key of Object.keys(nextFields)) {
              const existing = String(it.fields[key] || '').trim()
              if (existing) {
                nextFields[key] = it.fields[key]
              }
            }
          }

          const incomingStatus = {
            ...(r.field_status || {}),
            ...(r.additional_field_status?.address
              ? { address: r.additional_field_status.address }
              : {}),
          }
          const mergedStatus = isPageSwitch
            ? { ...(it.fieldStatus || {}), ...incomingStatus }
            : incomingStatus

          return {
            ...it,
            previewUrl: r.preview_url,
            fields: nextFields,
            initialFields: isPageSwitch ? it.initialFields || nextFields : nextFields,
            fieldStatus: mergedStatus,
            warnings: r.warnings || [],
            mrzFound: r.mrz_found || (isPageSwitch ? it.mrzFound : false),
            overallConfidence: r.overall_confidence ?? (isPageSwitch ? it.overallConfidence : null),
            pageIndex: r.page_index,
            pageCount: data.page_count,
            rotation: nextRotation,
            enhance: nextEnhance,
          }
        })
      )
    } catch (err) {
      showToast(err.message || 'Re-scan failed.', 'error')
    } finally {
      setIsProcessing(false)
    }
  }

  const handleFieldChange = (key, val) => {
    if (!activeItem) return
    setQueue((prev) =>
      prev.map((it) =>
        it.id === activeItem.id
          ? { ...it, fields: { ...it.fields, [key]: val } }
          : it
      )
    )
  }

  const handleToggleVerify = (key) => {
    if (!activeItem) return
    setQueue((prev) =>
      prev.map((it) => {
        if (it.id !== activeItem.id) return it
        const curr = Boolean(it.verifiedFields?.[key])
        return {
          ...it,
          verifiedFields: { ...(it.verifiedFields || {}), [key]: !curr },
        }
      })
    )
  }

  const handleVerifyAll = () => {
    if (!activeItem) return
    const keys = Object.keys(EMPTY_FIELDS)
    const allDone = keys.every((k) => Boolean(activeItem.verifiedFields?.[k]))
    const nextMap = {}
    for (const k of keys) {
      nextMap[k] = !allDone
    }
    setQueue((prev) =>
      prev.map((it) =>
        it.id === activeItem.id ? { ...it, verifiedFields: nextMap } : it
      )
    )
  }

  const handleReset = () => {
    if (!activeItem) return
    setQueue((prev) =>
      prev.map((it) =>
        it.id === activeItem.id
          ? {
              ...it,
              fields: { ...EMPTY_FIELDS },
              verifiedFields: {},
            }
          : it
      )
    )
  }

  const findDuplicatePassport = (payload, records) => {
    const pp = (payload.passport_number || '').trim().toUpperCase()
    const fn = (payload.first_name || '').trim().toUpperCase()
    const ln = (payload.last_name || '').trim().toUpperCase()
    const dob = (payload.date_of_birth || '').trim()

    return (records || []).find((r) => {
      const rPp = (r.passport_number || '').trim().toUpperCase()
      if (pp && rPp && pp === rPp) return true
      const rFn = (r.first_name || '').trim().toUpperCase()
      const rLn = (r.last_name || '').trim().toUpperCase()
      const rDob = (r.date_of_birth || '').trim()
      return Boolean(fn && ln && dob && fn === rFn && ln === rLn && dob === rDob)
    })
  }

  const commitConfirmedRecord = (payload, remaining, replaceOldId = null) => {
    const baseRecords = replaceOldId
      ? confirmedRecords.filter((r) => r.id !== replaceOldId)
      : confirmedRecords
    if (replaceOldId && isSupabaseConfigured) {
      deletePassportRecord(replaceOldId).catch((err) => {
        console.error('Failed to delete old duplicate record from Supabase:', err)
      })
    }

    const newId = makeId()
    let recordToSave = {
      id: newId,
      ...payload,
      company_name: (payload.company_name || '').trim(),
    }

    if (familyMode && familyHead) {
      const patronymicMatch = autoMatchFamilyInRecords(payload, baseRecords)
      const chosenParent =
        patronymicMatch &&
        (patronymicMatch.parent.first_name || '').trim().toUpperCase() ===
          (payload.last_name || '').trim().toUpperCase()
          ? patronymicMatch.parent
          : baseRecords.find((r) => r.id === familyHead.id) || familyHead
      const matchInfo = checkFamilyMatch(payload, chosenParent)
      const relation = inferParentalRelation(payload, chosenParent, baseRecords)
      recordToSave = {
        ...recordToSave,
        familyHeadId: chosenParent.id,
        familyHeadName: `${chosenParent.first_name} ${chosenParent.last_name}`.trim(),
        familyRole: relation,
        familyMatchReason:
          patronymicMatch && chosenParent.id === patronymicMatch.parent.id
            ? patronymicMatch.reason
            : matchInfo?.reason || '',
        familyMatched: Boolean(matchInfo?.matched),
      }
      const parentHasParent = Boolean(
        chosenParent.familyHeadId &&
          chosenParent.familyHeadId !== chosenParent.id &&
          baseRecords.some((r) => r.id === chosenParent.familyHeadId)
      )
      const grandParentId = parentHasParent ? chosenParent.familyHeadId : null
      const updatedParentRole = inferRootRole(chosenParent, false)

      setConfirmedRecords(() => [
        ...baseRecords.map((r) => {
          if (r.id === chosenParent.id && (!r.familyRole || r.familyRole === 'Head' || r.familyRole === 'Member')) {
            return { ...r, familyRole: updatedParentRole }
          }
          if (grandParentId && r.id === grandParentId) {
            return { ...r, familyRole: inferRootRole(r, true) }
          }
          return r
        }),
        recordToSave,
      ])
      if (isSupabaseConfigured) {
        upsertPassportRecord(recordToSave).catch((err) => {
          console.error('Failed to save family member to Supabase:', err)
          showToast('Saved locally, but failed to sync to Supabase.', 'error')
        })
        if (!chosenParent.familyRole || chosenParent.familyRole === 'Head' || chosenParent.familyRole === 'Member') {
          updatePassportRecord(chosenParent.id, { familyRole: updatedParentRole }).catch(() => {})
        }
        if (grandParentId) {
          const gp = baseRecords.find((r) => r.id === grandParentId)
          if (gp) {
            updatePassportRecord(grandParentId, { familyRole: inferRootRole(gp, true) }).catch(() => {})
          }
        }
      }
      showToast(
        replaceOldId
          ? `Replaced old passport & linked under ${chosenParent.first_name} ${chosenParent.last_name}.`
          : matchInfo?.matched
            ? `Linked under ${chosenParent.first_name} ${chosenParent.last_name} as ${relation}.`
            : 'Passenger stored under family group.'
      )
    } else {
      const autoMatch = autoMatchFamilyInRecords(payload, baseRecords)
      if (autoMatch) {
        const parent = autoMatch.parent
        const parentHasParent = Boolean(
          parent.familyHeadId &&
            parent.familyHeadId !== parent.id &&
            baseRecords.some((r) => r.id === parent.familyHeadId)
        )
        const updatedParentRole =
          !parent.familyRole || parent.familyRole === 'Head' || parent.familyRole === 'Member'
            ? inferRootRole(parent, false)
            : parent.familyRole

        recordToSave = {
          ...recordToSave,
          familyHeadId: parent.id,
          familyHeadName: `${parent.first_name} ${parent.last_name}`.trim(),
          familyRole: autoMatch.relation,
          familyMatchReason: autoMatch.reason,
          familyMatched: true,
        }

        const grandParentId = parentHasParent ? parent.familyHeadId : null

        setConfirmedRecords(() => [
          ...baseRecords.map((r) => {
            if (r.id === parent.id && r.familyRole !== updatedParentRole) {
              return { ...r, familyRole: updatedParentRole }
            }
            if (grandParentId && r.id === grandParentId) {
              const gpRole = inferRootRole(r, true)
              if (r.familyRole !== gpRole) return { ...r, familyRole: gpRole }
            }
            return r
          }),
          recordToSave,
        ])
        if (isSupabaseConfigured) {
          upsertPassportRecord(recordToSave).catch((err) => {
            console.error('Failed to save record to Supabase:', err)
            showToast('Saved locally, but failed to sync to Supabase.', 'error')
          })
          if (parent.familyRole !== updatedParentRole) {
            updatePassportRecord(parent.id, { familyRole: updatedParentRole }).catch(() => {})
          }
          if (grandParentId) {
            const gp = baseRecords.find((r) => r.id === grandParentId)
            if (gp) {
              updatePassportRecord(grandParentId, { familyRole: inferRootRole(gp, true) }).catch(() => {})
            }
          }
        }
        showToast(
          replaceOldId
            ? `Old passport deleted & replaced under ${parent.first_name} ${parent.last_name}.`
            : `Auto-linked to ${parent.first_name} ${parent.last_name} as ${autoMatch.relation}.`
        )
      } else {
        recordToSave = {
          ...recordToSave,
          familyHeadId: newId,
          familyHeadName: `${payload.first_name} ${payload.last_name}`.trim(),
          familyRole: familyMode ? inferRootRole(payload, false) : '',
        }
        setConfirmedRecords(() => [...baseRecords, recordToSave])
        if (isSupabaseConfigured) {
          upsertPassportRecord(recordToSave).catch((err) => {
            console.error('Failed to save record to Supabase:', err)
            showToast('Saved locally, but failed to sync to Supabase.', 'error')
          })
        }
        if (familyMode) {
          setFamilyHead({
            id: newId,
            first_name: payload.first_name,
            last_name: payload.last_name,
            date_of_birth: payload.date_of_birth,
            title: payload.title,
          })
          showToast('Family Head saved! Now upload family member passport(s).')
        } else if (remaining.length === 0) {
          setFamilyPromptRecord({
            id: newId,
            first_name: payload.first_name,
            last_name: payload.last_name,
          })
          showToast(replaceOldId ? 'Old passport deleted & new passport saved!' : 'Passenger record saved!')
        } else {
          showToast(replaceOldId ? 'Old passport deleted & new passport saved.' : 'Passenger record confirmed and added to Stored Data.')
        }
      }
    }

    setQueue(remaining)
    setActiveId(remaining.length > 0 ? remaining[0].id : null)
  }

  const handleConfirm = async () => {
    if (!activeItem) return
    let passportPreview =
      activeItem.previewUrl && !activeItem.previewUrl.startsWith('blob:')
        ? activeItem.previewUrl
        : ''
    if (!passportPreview && activeItem.file) {
      try {
        const fileDataUrl = await new Promise((resolve, reject) => {
          const reader = new FileReader()
          reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : '')
          reader.onerror = () => reject(new Error('Failed to read passport file'))
          reader.readAsDataURL(activeItem.file)
        })
        if (fileDataUrl) {
          passportPreview = fileDataUrl
        }
      } catch {
        // Fallback to processed previewUrl
      }
    }
    const passportDocName = activeItem.file?.name || activeItem.passport_doc_name || ''
    const payload = {
      ...activeItem.fields,
      ...(passportPreview ? { passport_preview: passportPreview } : {}),
      ...(passportDocName ? { passport_doc_name: passportDocName } : {}),
    }
    const remaining = queue.filter((it) => it.id !== activeItem.id)

    if (activeItem.editingRecordId) {
      const targetId = activeItem.editingRecordId
      const editedPayload = { ...payload }
      if (editedPayload.familyRole === 'Head') {
        editedPayload.familyHeadId = targetId
        editedPayload.familyHeadName = [editedPayload.first_name, editedPayload.last_name]
          .filter(Boolean)
          .join(' ')
          .trim()
        editedPayload.familyMatched = true
      } else if (editedPayload.familyRole) {
        editedPayload.familyMatched = true
      } else {
        editedPayload.familyHeadId = targetId
        editedPayload.familyHeadName = ''
        editedPayload.familyMatched = false
      }
      setConfirmedRecords((prev) =>
        prev.map((rec) =>
          rec.id === targetId
            ? { ...rec, ...editedPayload }
            : rec
        )
      )
      if (isSupabaseConfigured) {
        updatePassportRecord(targetId, editedPayload).catch((err) => {
          console.error('Failed to update record in Supabase:', err)
          showToast('Saved locally, but failed to sync update to Supabase.', 'error')
        })
      }
      showToast('Passenger record updated.')
      setQueue(remaining)
      setActiveId(remaining.length > 0 ? remaining[0].id : null)
      return
    }

    const existingDup = findDuplicatePassport(payload, confirmedRecords)
    if (existingDup) {
      setDuplicatePrompt({
        existing: existingDup,
        payload,
        remaining,
      })
      return
    }

    commitConfirmedRecord(payload, remaining, null)
  }

  const handleCloseScanner = () => {
    if (!activeItem) return
    const remaining = queue.filter((it) => it.id !== activeItem.id)
    setQueue(remaining)
    setActiveId(remaining.length > 0 ? remaining[0].id : null)
  }

  const handleEditRecord = async (rec) => {
    setEditingCustomerRecord(rec)
    setActiveTab('new_customer')
    window.scrollTo({ top: 0, behavior: 'smooth' })
    if ((!rec.passport_preview || !rec.passport_photo) && isSupabaseConfigured) {
      try {
        const media = await fetchPassportRecordMedia(rec.id)
        if (media && (media.passport_preview || media.passport_photo)) {
          setEditingCustomerRecord((prev) =>
            prev && prev.id === rec.id
              ? {
                  ...prev,
                  passport_preview: prev.passport_preview || media.passport_preview || '',
                  passport_photo: prev.passport_photo || media.passport_photo || '',
                }
              : prev
          )
        }
      } catch {
        // ignore media load error
      }
    }
  }

  const handleCopyOne = async (rec, idx) => {
    try {
      await navigator.clipboard.writeText(formatMainDetailsAsText(rec, idx))
      setCopiedId(rec.id)
      showToast(`Copied Passenger #${idx + 1} details to clipboard.`)
      setTimeout(() => setCopiedId((c) => (c === rec.id ? null : c)), 2000)
    } catch {
      showToast('Clipboard access failed. Please copy manually.', 'error')
    }
  }

  const handleCopyAdditional = async (rec, idx) => {
    try {
      await navigator.clipboard.writeText(formatAdditionalDetailsAsText(rec, idx))
      setCopiedId(`${rec.id}_ADD`)
      showToast(`Copied Passenger #${idx + 1} additional info to clipboard.`)
      setTimeout(() => setCopiedId((c) => (c === `${rec.id}_ADD` ? null : c)), 2000)
    } catch {
      showToast('Clipboard access failed. Please copy manually.', 'error')
    }
  }

  const handleCopyAllMain = async () => {
    try {
      const text = confirmedRecords
        .map((rec, idx) => formatMainDetailsAsText(rec, idx))
        .join('\n\n')
      await navigator.clipboard.writeText(text)
      setCopiedId('ALL_MAIN')
      showToast(`Copied main passenger details for ${confirmedRecords.length} record(s).`)
      setTimeout(() => setCopiedId((c) => (c === 'ALL_MAIN' ? null : c)), 2000)
    } catch {
      showToast('Clipboard access failed. Please copy manually.', 'error')
    }
  }

  const handleCopyAllFull = async () => {
    try {
      const text = confirmedRecords
        .map((rec, idx) => formatFullRecordAsText(rec, idx))
        .join('\n\n')
      await navigator.clipboard.writeText(text)
      setCopiedId('ALL_FULL')
      showToast(`Copied all ${confirmedRecords.length} full record(s) to clipboard.`)
      setTimeout(() => setCopiedId((c) => (c === 'ALL_FULL' ? null : c)), 2000)
    } catch {
      showToast('Clipboard access failed. Please copy manually.', 'error')
    }
  }

  const handleDownloadExcel = async (targetRecords = confirmedRecords) => {
    const list = Array.isArray(targetRecords) ? targetRecords : confirmedRecords
    if (list.length === 0) return
    setIsDownloading(true)
    try {
      const resp = await apiFetch('/api/export/excel', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          records: list.map((r) => ({
            title: r.title || '',
            first_name: r.first_name || '',
            last_name: r.last_name || '',
            date_of_birth: r.date_of_birth || '',
            nationality: r.nationality || '',
            passport_number: r.passport_number || '',
            issue_date: r.issue_date || '',
            expiry_date: r.expiry_date || '',
            issue_country: r.issue_country || '',
            family_role: r.familyRole || '',
            family_head_name: r.familyHeadName || '',
            company_name: r.company_name || '',
            phone_number: r.phone_number || '',
            email_address: r.email_address || '',
            address: r.address || '',
          })),
        }),
      })
      if (!resp.ok) {
        throw new Error('Failed to generate Excel file.')
      }
      const blob = await resp.blob()
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = 'Gowithus_Passport_Records.xlsx'
      document.body.appendChild(a)
      a.click()
      a.remove()
      URL.revokeObjectURL(url)
      showToast('Excel file (.xlsx) downloaded.')
    } catch (err) {
      showToast(err.message || 'Excel export failed.', 'error')
    } finally {
      setIsDownloading(false)
    }
  }

  const notifyItems = (() => {
    const list = []
    if (isSuperAdmin) {
      for (const u of teamUsers) {
        if (u.approved === false) {
          const notifId = `pending-user-${u.email}`
          list.push({
            id: notifId,
            moduleLabel: 'Team Access',
            title: 'Pending Approval',
            message: `${u.full_name || u.email} (${u.email}${u.contact_no ? ` • ${u.contact_no}` : ''}) is waiting for Admin approval.`,
            receivedAt: getNotifReceivedAt(notifId),
            actionLabel: 'View Details',
            onAction: () => {
              setIsNotificationOpen(false)
              setSettingsTab('users')
              setNewUserFeedback(null)
              setUserEditFeedback(null)
              setEditingUserEmail(u.email)
              setEditUserDraft({
                ...u,
                modules: Array.isArray(u.modules) ? [...u.modules] : [...ALL_MODULE_IDS],
                can_edit_profile: Boolean(u.can_edit_profile),
                approved: u.approved !== false,
              })
              loadTeamUsers()
              setIsSettingsModalOpen(true)
            },
            onApprove: async () => {
              try {
                const { user: saved, synced } = await updateTeamUserDetails(u.email, {
                  ...u,
                  approved: true,
                })
                setTeamUsersSynced(synced)
                setTeamUsers((prev) =>
                  prev.map((row) => (row.email === u.email ? saved : row))
                )
                setDismissedNotifIds((prev) =>
                  prev.includes(notifId) ? prev : [...prev, notifId]
                )
                recordActivityLog(
                  'Account',
                  'Approved User',
                  `${saved.full_name || saved.email} (${saved.email})`
                )
                showToast(`Approved ${saved.full_name || saved.email}.`)
              } catch (err) {
                showToast(err?.message || 'Failed to approve user.', 'error')
              }
            },
            onDecline: async () => {
              try {
                await deleteTeamUser(u.email)
                setTeamUsers((prev) => prev.filter((row) => row.email !== u.email))
                setDismissedNotifIds((prev) =>
                  prev.includes(notifId) ? prev : [...prev, notifId]
                )
                recordActivityLog(
                  'Account',
                  'Rejected User',
                  `${u.full_name || u.email} (${u.email})`
                )
                showToast(`Rejected registration for ${u.full_name || u.email}.`)
              } catch (err) {
                showToast(err?.message || 'Failed to reject user.', 'error')
              }
            },
          })
        }
      }
      for (const req of leaveRequests) {
        if (req.status === 'pending') {
          const notifId = `leave-req-${req.id}`
          list.push({
            id: notifId,
            moduleLabel: req.type || 'Leave Request',
            title: 'Pending Approval',
            message: `${req.user_name || req.user_email} (${String(req.date || '').replace(/^(\d{4})-(\d{2})-(\d{2})$/, '$3-$2-$1')}${req.timeRange ? ` • ${req.timeRange}` : ''})${req.rule_tag ? ` [${req.rule_tag}]` : ''} — ${req.reason}`,
            receivedAt: req.created_at
              ? new Date(req.created_at).toLocaleString('en-IN', {
                  day: '2-digit',
                  month: '2-digit',
                  year: 'numeric',
                  hour: '2-digit',
                  minute: '2-digit',
                })
              : getNotifReceivedAt(notifId),
            actionLabel: 'View Details',
            onAction: () => {
              setIsNotificationOpen(false)
              setIsLeaveModalOpen(true)
            },
            onApprove: async () => {
              const nextList = leaveRequests.map((r) =>
                r.id === req.id ? { ...r, status: 'approved', reviewed_at: new Date().toISOString() } : r
              )
              setLeaveRequests(nextList)
              await upsertAppSetting('leave_requests', nextList).catch(() => {})
              apiFetch('/api/notifications/broadcast', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ type: 'leave_updated' }),
              }).catch(() => {})
              recordActivityLog(
                'Attendance',
                'Approved Request',
                `${req.user_name || req.user_email} • ${req.type} (${req.date})`
              )
              showToast(`Approved ${req.type} for ${req.user_name || req.user_email}.`)
            },
            onDecline: async () => {
              const nextList = leaveRequests.map((r) =>
                r.id === req.id ? { ...r, status: 'rejected', reviewed_at: new Date().toISOString() } : r
              )
              setLeaveRequests(nextList)
              await upsertAppSetting('leave_requests', nextList).catch(() => {})
              apiFetch('/api/notifications/broadcast', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ type: 'leave_updated' }),
              }).catch(() => {})
              recordActivityLog(
                'Attendance',
                'Rejected Request',
                `${req.user_name || req.user_email} • ${req.type} (${req.date})`
              )
              showToast(`Rejected ${req.type} for ${req.user_name || req.user_email}.`)
            },
          })
        }
      }
    }
    if (canAccessModule('boarding_pass')) {
      const nowMs = Date.now()
      const horizonMs = nowMs + 48 * 3600 * 1000
      const todayKey = new Date().toISOString().slice(0, 10)
      for (const ev of travelEvents) {
        if (!ev?.travel_date) continue
        const dm = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(ev.travel_date.trim())
        const isoDate = dm ? `${dm[3]}-${dm[2]}-${dm[1]}` : ev.travel_date
        const depMs = new Date(`${isoDate}T${ev.departure_time || '00:00'}`).getTime()
        if (!Number.isNaN(depMs) && depMs >= nowMs && depMs <= horizonMs) {
          const isIntl = isInternationalRoute(ev.travel_from, ev.travel_to || ev.destination)
          const notifId = isIntl ? `bp-${ev.id}-${todayKey}` : `bp-${ev.id}`
          list.push({
            id: notifId,
            moduleLabel: 'Boarding Pass',
            badgeLabel: isIntl ? 'International' : 'Domestic',
            isIntl,
            message: `${ev.passenger_name || 'Passenger'}${ev.flight_number ? ` • ${ev.flight_number}` : ''} • ${ev.travel_date}`,
            receivedAt: getNotifReceivedAt(notifId),
            actionLabel: 'Open',
            onAction: () => {
              setDismissedNotifIds((prev) => (prev.includes(notifId) ? prev : [...prev, notifId]))
              setIsNotificationOpen(false)
              setActiveTab('boarding_pass')
            },
          })
        }
      }
    }
    return list.filter(
      (item) =>
        item.id.startsWith('pending-user-') ||
        item.id.startsWith('leave-req-') ||
        !dismissedNotifIds.includes(item.id)
    )
  })()
  const visibleFlightAlerts = flightAlerts
  const unreadNotificationCount =
    visibleFlightAlerts.filter((a) => !readNotifIds.includes(a.key)).length +
    notifyItems.filter((item) => !readNotifIds.includes(item.id)).length

  useEffect(() => {
    const pendingItems = [
      ...flightAlerts.map((a) => ({
        id: a.key,
        title: `Air Ticket: ${a.passenger_name}${a.flight_number ? ` (${a.flight_number})` : ''}`,
        body: a.message,
      })),
      ...notifyItems.map((item) => ({
        id: item.id,
        title: `${item.moduleLabel || 'Notification'}${item.badgeLabel ? ` (${item.badgeLabel})` : ''}`,
        body: item.message,
      })),
    ]
    if (pendingItems.length === 0) return

    const dispatchBrowserNotifs = () => {
      if (typeof Notification === 'undefined' || Notification.permission !== 'granted') return
      let changed = false
      for (const n of pendingItems) {
        if (sentSiteNotifsRef.current.has(n.id)) continue
        sentSiteNotifsRef.current.add(n.id)
        changed = true
        try {
          new Notification(n.title, {
            body: n.body,
            icon: '/gowithus-logo.png',
          })
        } catch {}
      }
      if (changed) {
        try {
          localStorage.setItem(
            getUserStorageKey(userId, 'gowithus_sent_site_notifs_v1'),
            JSON.stringify(Array.from(sentSiteNotifsRef.current))
          )
        } catch {}
      }
    }

    if (typeof Notification !== 'undefined') {
      if (Notification.permission === 'granted') {
        dispatchBrowserNotifs()
      } else if (Notification.permission === 'default') {
        Notification.requestPermission()
          .then((perm) => {
            setNotifPermission(perm)
            if (perm === 'granted') dispatchBrowserNotifs()
          })
          .catch(() => {})
      }
    }
  }, [flightAlerts, notifyItems, userId])

  useEffect(() => {
    const canSlideAlerts = !isSuperAdmin && userSettingsPrefs.showSlideNotifications === true
    if (!canSlideAlerts) {
      setSlideNotif(null)
      return undefined
    }
    const allBoxItems = [
      ...visibleFlightAlerts.map((a) => ({
            id: a.key,
            moduleLabel: 'Air Ticket',
            badgeLabel: a.flight_number || 'Flight Alert',
            title: `${a.passenger_name}${a.flight_number ? ` • ${a.flight_number}` : ''}`,
            message: a.message,
            onClick: () => {
              setIsNotificationOpen(false)
              setInitialViewingTravel(a.event)
              setActiveTab('plan')
            },
          })),
      ...notifyItems
        .map((item) => ({
          id: item.id,
          moduleLabel: item.moduleLabel || 'Notification',
          badgeLabel: item.badgeLabel || item.title,
          title: item.title,
          message: item.message,
          onClick: () => {
            if (item.onAction) {
              item.onAction()
            } else {
              setIsNotificationOpen(true)
            }
          },
        })),
    ]

    const freshItems = allBoxItems.filter(
      (n) =>
        !slideNotifSeenRef.current.has(n.id) &&
        !slideNotifQueueRef.current.some((q) => q.id === n.id)
    )
    if (freshItems.length > 0) {
      slideNotifQueueRef.current = [...slideNotifQueueRef.current, ...freshItems]
    }

    const showNextSlide = () => {
      if (slideNotifTimerRef.current) {
        window.clearTimeout(slideNotifTimerRef.current)
        slideNotifTimerRef.current = null
      }
      if (slideNotifQueueRef.current.length === 0) {
        setSlideNotif(null)
        return
      }
      const next = slideNotifQueueRef.current.shift()
      slideNotifSeenRef.current.add(next.id)
      try {
        window.sessionStorage.setItem(
          slideNotifSeenKey,
          JSON.stringify(Array.from(slideNotifSeenRef.current))
        )
      } catch {
        // Ignore sessionStorage errors
      }
      setSlideNotif(next)
      slideNotifTimerRef.current = window.setTimeout(() => {
        showNextSlide()
      }, 5000)
    }

    if (!slideNotifTimerRef.current && slideNotifQueueRef.current.length > 0) {
      showNextSlide()
    }
  }, [isSuperAdmin, visibleFlightAlerts, notifyItems, userSettingsPrefs.showFlightNotifications, userSettingsPrefs.showSlideNotifications])

  useEffect(() => {
    return () => {
      if (slideNotifTimerRef.current) {
        window.clearTimeout(slideNotifTimerRef.current)
      }
    }
  }, [])

  if (!isSuperAdmin && currentDirectoryUser && currentDirectoryUser.approved === false) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-[#F3F8FD] p-4">
        <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 text-center shadow-xl">
          <h2 className="text-lg font-bold text-slate-900">Account Pending Admin Approval</h2>
          <p className="mt-2 text-sm text-slate-600">
            Your registration for <span className="font-semibold">{currentDirectoryUser.email}</span>{' '}
            is waiting for Super Admin approval before you can access the dashboard.
          </p>
          <button
            type="button"
            onClick={() => supabase?.auth?.signOut({ scope: 'local' })}
            className="mt-5 inline-flex items-center gap-1.5 rounded-lg bg-[#2474E5] px-4 py-2 text-xs font-bold text-white hover:bg-[#1D63C8]"
          >
            <LogOut className="h-3.5 w-3.5" />
            <span>Back to Sign In</span>
          </button>
        </div>
      </main>
    )
  }

  return (
    <div className="min-h-screen bg-[#F3F8FD] text-slate-900">
      {/* Toast Notification */}
      {toast && (
        <div
          className={`fixed right-5 top-5 z-50 flex items-center gap-2.5 rounded-xl border px-4 py-3 text-sm font-medium shadow-lg transition ${
            toast.type === 'error'
              ? 'border-red-200 bg-red-50 text-red-800'
              : 'border-emerald-200 bg-emerald-50 text-emerald-800'
          }`}
        >
          {toast.type === 'error' ? (
            <XCircle className="h-4 w-4 text-red-600" />
          ) : (
            <CheckCircle2 className="h-4 w-4 text-emerald-600" />
          )}
          <span>{toast.message}</span>
        </div>
      )}

      {/* 5-Second Top-Center Slide-In Notification Shade */}
      {slideNotif && (
        <div className="fixed left-1/2 top-14 z-50 w-[min(92vw,440px)] -translate-x-1/2 overflow-hidden rounded-2xl border border-blue-200/90 bg-white/95 shadow-[0_24px_60px_-12px_rgba(15,23,42,0.35)] backdrop-blur-md transition-all duration-300">
          <div className="h-1 w-full bg-gradient-to-r from-[#2474E5] via-[#0EA5E9] to-[#10B981]" />
          <div className="p-3.5 sm:px-4 sm:py-3">
            <div className="flex items-start justify-between gap-2.5">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="inline-flex items-center gap-1 rounded-full bg-[#2474E5] px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-white shadow-2xs">
                  <Bell className="h-3 w-3" />
                  {slideNotif.moduleLabel}
                </span>
                {slideNotif.badgeLabel && (
                  <span className="rounded-full border border-slate-200 bg-slate-50 px-2 py-0.5 text-[10px] font-semibold text-slate-700">
                    {slideNotif.badgeLabel}
                  </span>
                )}
              </div>
              <button
                type="button"
                onClick={() => setSlideNotif(null)}
                aria-label="Dismiss notification"
                className="rounded-full p-1 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
            <button
              type="button"
              onClick={() => {
                const fn = slideNotif.onClick
                setSlideNotif(null)
                if (fn) fn()
              }}
              className="mt-2 flex w-full items-center justify-between gap-3 text-left"
            >
              <div className="min-w-0 flex-1">
                <p className="truncate text-[13px] font-bold text-slate-900">{slideNotif.title}</p>
                <p className="mt-0.5 line-clamp-2 text-xs text-slate-600">
                  {slideNotif.message}
                </p>
              </div>
              <span className="shrink-0 rounded-lg bg-blue-50 px-2.5 py-1 text-[11px] font-bold text-[#2474E5]">
                View
              </span>
            </button>
          </div>
        </div>
      )}

      {/* Top App Bar (Zoho-style Dark Navy Header) */}
      <header className="sticky top-0 z-40 border-b border-slate-800 bg-[#1E2538] text-white shadow-sm">
        <div className="flex h-12 items-center justify-between gap-3 px-3 sm:px-4">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileMenuOpen((v) => !v)}
              className="flex h-8 w-8 items-center justify-center rounded-lg bg-white/10 text-slate-200 hover:bg-white/20 lg:hidden"
              aria-label="Toggle navigation menu"
            >
              {mobileMenuOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
            </button>
            <div className="flex items-center gap-2.5">
              <img
                src={companyProfile.logoUrl || '/gowithus-logo.png'}
                alt={companyProfile.companyName}
                className="h-7 w-auto max-w-[110px] shrink-0 rounded bg-white/95 px-1 py-0.5 object-contain"
              />
              <h1 className="hidden text-sm font-bold tracking-tight text-white sm:block">
                {companyProfile.companyName}
              </h1>
            </div>

            <div className="hidden items-center gap-1.5 pl-3 md:flex">
              <div className="relative flex h-7 items-center rounded-md border border-slate-600/70 bg-[#2B344C] focus-within:border-[#2474E5] focus-within:bg-[#313B56]">
                <button
                  type="button"
                  onClick={() => setIsSearchScopeOpen((v) => !v)}
                  title="Select search category"
                  className="flex h-full items-center gap-1 border-r border-slate-600/70 px-2 text-slate-300 transition hover:text-white"
                >
                  <Search className="h-3.5 w-3.5" />
                  <ChevronDown className="h-3 w-3" />
                </button>
                <input
                  ref={searchInputRef}
                  type="text"
                  value={searchText}
                  onChange={(e) => setSearchText(e.target.value)}
                  placeholder={`Search in ${searchScope.label} ( / )`}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      setIsSearchScopeOpen(false)
                      const q = searchText.trim().toLowerCase()
                      if (searchScope.id === 'customers') {
                        const matches = q
                          ? confirmedRecords.filter((r) =>
                              [
                                r.title,
                                r.first_name,
                                r.last_name,
                                r.display_name,
                                r.passport_number,
                                r.company_name,
                                r.email_address,
                                r.phone_number,
                                r.remarks,
                              ]
                                .filter(Boolean)
                                .join(' ')
                                .toLowerCase()
                                .includes(q)
                            )
                          : []
                        if (matches.length >= 1) {
                          setCustomerSearchTarget({
                            query: searchText.trim(),
                            customerId: matches[0].id,
                            ts: Date.now(),
                          })
                          setSearchText('')
                          setActiveTab('customers')
                          return
                        }
                        const ticketMatch = q
                          ? travelEvents.find((ev) =>
                              [
                                ev.passenger_name,
                                ev.pnr,
                                ev.flight_number,
                                ev.travel_from,
                                ev.travel_to,
                                ev.destination,
                              ]
                                .filter(Boolean)
                                .join(' ')
                                .toLowerCase()
                                .includes(q)
                            )
                          : null
                        if (ticketMatch) {
                          setInitialViewingTravel(ticketMatch)
                          setSearchText('')
                          setActiveTab('plan')
                          return
                        }
                        setCustomerSearchTarget({
                          query: searchText.trim(),
                          customerId: null,
                          ts: Date.now(),
                        })
                        setSearchText('')
                        setActiveTab('customers')
                        return
                      }
                      if (searchScope.id === 'plan' || searchScope.id === 'travel') {
                        const ticketMatch = q
                          ? travelEvents.find((ev) =>
                              [
                                ev.passenger_name,
                                ev.pnr,
                                ev.flight_number,
                                ev.travel_from,
                                ev.travel_to,
                                ev.destination,
                                ev.travel_date,
                              ]
                                .filter(Boolean)
                                .join(' ')
                                .toLowerCase()
                                .includes(q)
                            )
                          : null
                        if (ticketMatch) {
                          setInitialViewingTravel(ticketMatch)
                          setSearchText('')
                          setActiveTab('plan')
                          return
                        }
                      }
                      if (searchScope.id === 'visa') {
                        const visaMatch = q
                          ? visaRecords.find((v) =>
                              [
                                v.application_no,
                                v.customer_name,
                                v.vendor_name,
                                v.passenger_name,
                                v.country,
                                v.visa_category,
                                v.status,
                              ]
                                .filter(Boolean)
                                .join(' ')
                                .toLowerCase()
                                .includes(q)
                            )
                          : null
                        if (visaMatch) {
                          setInitialViewingVisa(visaMatch)
                          setSearchText('')
                          setActiveTab('visa')
                          return
                        }
                      }
                      setSearchText('')
                      setActiveTab(searchScope.tab)
                    } else if (e.key === 'Escape') {
                      setIsSearchScopeOpen(false)
                      setSearchText('')
                    }
                  }}
                  className="h-full w-52 bg-transparent px-2.5 text-xs text-slate-100 placeholder:text-slate-400 outline-none"
                />

                {!isSearchScopeOpen &&
                  searchText.trim().length > 0 && (() => {
                    const q = searchText.trim().toLowerCase()
                    const custMatches =
                      searchScope.id === 'customers'
                        ? confirmedRecords
                            .filter((r) =>
                              [
                                r.title,
                                r.first_name,
                                r.last_name,
                                r.display_name,
                                r.passport_number,
                                r.company_name,
                                r.email_address,
                                r.phone_number,
                                r.remarks,
                              ]
                                .filter(Boolean)
                                .join(' ')
                                .toLowerCase()
                                .includes(q)
                            )
                            .slice(0, 8)
                        : []
                    const travelMatches =
                      searchScope.id === 'customers' || searchScope.id === 'plan' || searchScope.id === 'travel'
                        ? travelEvents
                            .filter((ev) =>
                              [
                                ev.passenger_name,
                                ev.pnr,
                                ev.flight_number,
                                ev.travel_from,
                                ev.travel_to,
                                ev.destination,
                                ev.travel_date,
                              ]
                                .filter(Boolean)
                                .join(' ')
                                .toLowerCase()
                                .includes(q)
                            )
                            .slice(0, searchScope.id === 'customers' ? 3 : 8)
                        : []
                    const visaMatches =
                      searchScope.id === 'visa'
                        ? visaRecords
                            .filter((v) =>
                              [
                                v.application_no,
                                v.customer_name,
                                v.vendor_name,
                                v.passenger_name,
                                v.country,
                                v.visa_category,
                                v.status,
                              ]
                                .filter(Boolean)
                                .join(' ')
                                .toLowerCase()
                                .includes(q)
                            )
                            .slice(0, 8)
                        : []
                    const hasSupportedList =
                      searchScope.id === 'customers' ||
                      searchScope.id === 'plan' ||
                      searchScope.id === 'travel' ||
                      searchScope.id === 'visa'
                    if (!hasSupportedList) {
                      return null
                    }
                    return (
                      <div className="absolute left-0 top-9 z-50 w-80 overflow-hidden rounded-lg border border-slate-200 bg-white text-slate-800 shadow-xl">
                        {custMatches.length === 0 && travelMatches.length === 0 && visaMatches.length === 0 ? (
                          <div className="px-3 py-2.5 text-xs text-slate-400">
                            No matching records found.
                          </div>
                        ) : (
                          <div className="max-h-72 divide-y divide-slate-100 overflow-y-auto">
                            {custMatches.map((rec) => {
                              const fullName = [rec.title, rec.first_name, rec.last_name]
                                .filter(Boolean)
                                .join(' ')
                              return (
                                <button
                                  key={rec.id}
                                  type="button"
                                  onClick={() => {
                                    setCustomerSearchTarget({
                                      query: fullName || rec.passport_number || searchText.trim(),
                                      customerId: rec.id,
                                      ts: Date.now(),
                                    })
                                    setSearchText('')
                                    setActiveTab('customers')
                                  }}
                                  className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-xs hover:bg-blue-50"
                                >
                                  <div className="min-w-0">
                                    <div className="truncate font-semibold text-slate-900">
                                      {fullName || 'Unnamed Passenger'}
                                    </div>
                                    <div className="truncate text-[10px] text-slate-500">
                                      {rec.phone_number || rec.company_name || (rec.is_domestic ? 'Domestic • No PP' : '')}
                                    </div>
                                  </div>
                                  <span className="shrink-0 font-mono text-[11px] font-semibold text-blue-700">
                                    {rec.passport_number || 'Domestic'}
                                  </span>
                                </button>
                              )
                            })}
                            {travelMatches.map((ev) => (
                              <button
                                key={`trv-${ev.id}`}
                                type="button"
                                onClick={() => {
                                  setInitialViewingTravel(ev)
                                  setSearchText('')
                                  setActiveTab('plan')
                                }}
                                className="flex w-full items-center justify-between gap-2 bg-slate-50/60 px-3 py-2 text-left text-xs hover:bg-blue-50"
                              >
                                <div className="min-w-0">
                                  <div className="truncate font-semibold text-slate-900">
                                    {ev.passenger_name || 'Passenger'}
                                  </div>
                                  <div className="truncate text-[10px] text-slate-500">
                                    {ev.flight_number || ''} • {ev.travel_from && ev.travel_to ? `${ev.travel_from} → ${ev.travel_to}` : ev.destination || ''} • {ev.travel_date || ''}
                                  </div>
                                </div>
                                <span className="shrink-0 font-mono text-[11px] font-semibold text-emerald-700">
                                  {ev.pnr || 'Ticket'}
                                </span>
                              </button>
                            ))}
                            {visaMatches.map((v) => (
                              <button
                                key={`visa-${v.id}`}
                                type="button"
                                onClick={() => {
                                  setInitialViewingVisa(v)
                                  setSearchText('')
                                  setActiveTab('visa')
                                }}
                                className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-xs hover:bg-blue-50"
                              >
                                <div className="min-w-0">
                                  <div className="truncate font-semibold text-slate-900">
                                    {v.customer_name || v.vendor_name || v.passenger_name || 'Visa'}
                                  </div>
                                  <div className="truncate text-[10px] text-slate-500">
                                    {v.country || ''} • {v.status || ''}
                                  </div>
                                </div>
                                <span className="shrink-0 font-mono text-[11px] font-semibold text-indigo-700">
                                  {v.application_no || 'Visa'}
                                </span>
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                    )
                  })()}

                {isSearchScopeOpen && (
                  <>
                    <div
                      className="fixed inset-0 z-40"
                      onClick={() => setIsSearchScopeOpen(false)}
                    />
                    <div className="absolute left-0 top-9 z-50 w-56 rounded-lg border border-slate-200 bg-white p-1.5 text-slate-800 shadow-xl">
                      {SEARCH_SCOPES.filter((scope) => canAccessTab(scope.tab)).map((scope) => {
                        const isSelected = scope.id === searchScope.id
                        return (
                          <button
                            key={scope.id}
                            type="button"
                            onClick={() => {
                              setSearchScope(scope)
                              setIsSearchScopeOpen(false)
                              searchInputRef.current?.focus()
                            }}
                            className={`flex w-full items-center justify-between rounded-md px-3 py-2 text-left text-xs font-medium transition ${
                              isSelected
                                ? 'bg-slate-100 text-slate-900 font-semibold'
                                : 'text-slate-700 hover:bg-slate-50'
                            }`}
                          >
                            <span>{scope.label}</span>
                            {isSelected && <Check className="h-3.5 w-3.5 text-[#2474E5]" />}
                          </button>
                        )
                      })}
                    </div>
                  </>
                )}
              </div>
            </div>
          </div>

          <div className="relative flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => {
                loadLeaveRequests()
                setIsAccountMenuOpen(false)
                setIsNotificationOpen(false)
                setIsLeaveModalOpen(true)
              }}
              title="Leave Tracker"
              className="group relative inline-flex h-7 items-center gap-1.5 rounded-md px-2 text-xs font-medium text-slate-300 transition hover:bg-white/10 hover:text-white"
            >
              <CalendarClock className="h-4 w-4 text-slate-300 transition group-hover:text-white" />
              <span className="hidden sm:inline">Leave Tracker</span>
              {isSuperAdmin && leaveRequests.filter((r) => r.status === 'pending').length > 0 && (
                <span className="flex h-4 min-w-[16px] items-center justify-center rounded-full bg-amber-500 px-1 text-[9px] font-bold text-white shadow-xs">
                  {leaveRequests.filter((r) => r.status === 'pending').length}
                </span>
              )}
            </button>

            <span className="hidden h-4 w-px bg-slate-600/70 sm:inline-block" />

            <div className="relative">
              <button
                type="button"
                onClick={() => {
                  setIsAccountMenuOpen(false)
                  setIsNotificationOpen((v) => {
                    const next = !v
                    if (next && isSuperAdmin) loadTeamUsers()
                    return next
                  })
                }}
                title="Alerts & Notifications"
                aria-label="Alerts and Notifications"
                className="relative flex h-7 w-7 items-center justify-center rounded-md text-slate-300 transition hover:bg-white/10 hover:text-white"
              >
                <Bell className="h-4 w-4" />
                {unreadNotificationCount > 0 && (
                  <span className="absolute -right-0.5 -top-0.5 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-red-500 px-1 text-[9px] font-bold text-white">
                    {unreadNotificationCount}
                  </span>
                )}
              </button>

              {isNotificationOpen && (
                <>
                  <div
                    className="fixed inset-0 z-40"
                    onClick={() => setIsNotificationOpen(false)}
                  />
                  <div className="absolute right-0 top-10 z-50 w-80 overflow-hidden rounded-2xl border border-slate-200 bg-[#F8FAFC] text-slate-800 shadow-[0_24px_60px_-15px_rgba(15,23,42,0.3)] sm:w-[380px]">
                    <div className="flex items-center justify-between bg-gradient-to-r from-[#0F172A] to-[#1E293B] px-4 py-3 text-white">
                      <div className="flex items-center gap-2.5">
                        <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-white/10 text-sky-300">
                          <Bell className="h-3.5 w-3.5" />
                        </span>
                        <span className="text-xs font-bold tracking-wide">Notifications</span>
                        {notifPermission === 'default' && (
                          <button
                            type="button"
                            onClick={() => {
                              if (typeof Notification !== 'undefined') {
                                Notification.requestPermission()
                                  .then((perm) => setNotifPermission(perm))
                                  .catch(() => {})
                              }
                            }}
                            className="rounded-md bg-sky-500/20 px-2 py-0.5 text-[10px] font-semibold text-sky-200 hover:bg-sky-500/30"
                          >
                            Enable Alerts
                          </button>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() => setIsNotificationOpen(false)}
                        className="rounded-lg p-1 text-slate-300 transition hover:bg-white/10 hover:text-white"
                        aria-label="Close notifications"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    </div>

                    <div className="max-h-[70vh] space-y-2 overflow-y-auto p-2.5">
                      {visibleFlightAlerts.length === 0 && notifyItems.length === 0 ? (
                        <div className="flex flex-col items-center justify-center rounded-xl bg-white py-10 text-center ring-1 ring-slate-200/70">
                          <div className="mb-2 flex h-9 w-9 items-center justify-center rounded-full bg-slate-100 text-slate-400">
                            <Bell className="h-4 w-4" />
                          </div>
                          <p className="text-xs font-semibold text-slate-600">All caught up!</p>
                          <p className="mt-0.5 text-[11px] text-slate-400">No new notifications.</p>
                        </div>
                      ) : (
                        <>
                          {visibleFlightAlerts.map((alert) => (
                            <div
                              key={alert.key}
                              className="rounded-xl bg-white p-3 shadow-2xs ring-1 ring-amber-200/90 transition hover:ring-amber-300"
                            >
                              <div className="flex items-center justify-between gap-2">
                                <div className="flex items-center gap-1.5">
                                  <span className="inline-flex items-center gap-1 rounded-md bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-800">
                                    <AlertTriangle className="h-2.5 w-2.5" />
                                    Air Ticket
                                  </span>
                                  <span className="text-[10px] font-semibold text-amber-700">
                                    Time Changed
                                  </span>
                                </div>
                                <div className="flex items-center gap-1">
                                  <button
                                    type="button"
                                    title="Mark as read"
                                    onClick={() => {
                                      setReadNotifIds((prev) =>
                                        prev.includes(alert.key) ? prev : [...prev, alert.key]
                                      )
                                      setFlightAlerts((prev) =>
                                        prev.filter((a) => a.key !== alert.key)
                                      )
                                    }}
                                    className="rounded-md p-1 text-slate-400 transition hover:bg-blue-50 hover:text-[#2474E5]"
                                  >
                                    <Check className="h-3.5 w-3.5" />
                                  </button>
                                  <button
                                    type="button"
                                    title="Clear"
                                    onClick={() =>
                                      setFlightAlerts((prev) =>
                                        prev.filter((a) => a.key !== alert.key)
                                      )
                                    }
                                    className="rounded-md p-1 text-slate-400 transition hover:bg-red-50 hover:text-red-600"
                                  >
                                    <X className="h-3.5 w-3.5" />
                                  </button>
                                </div>
                              </div>
                              <button
                                type="button"
                                onClick={() => {
                                  setFlightAlerts((prev) =>
                                    prev.filter((a) => a.key !== alert.key)
                                  )
                                  setIsNotificationOpen(false)
                                  setInitialViewingTravel(alert.event)
                                  setActiveTab('plan')
                                }}
                                className="mt-1.5 block w-full text-left"
                              >
                                <p className="truncate text-xs font-bold text-slate-900">
                                  {alert.passenger_name}
                                  {alert.flight_number ? ` • ${alert.flight_number}` : ''}
                                </p>
                                <p className="mt-0.5 text-[11px] text-slate-500">
                                  {alert.message}
                                </p>
                                <p className="mt-1 text-[10px] font-medium text-slate-400">
                                  Received: {getNotifReceivedAt(alert.key)}
                                </p>
                              </button>
                            </div>
                          ))}

                          {notifyItems.map((item) => (
                            <div
                              key={item.id}
                              className="rounded-xl bg-white p-3 shadow-2xs ring-1 ring-slate-200/80 transition hover:ring-blue-300"
                            >
                              <div className="flex items-center justify-between gap-2">
                                <div className="flex items-center gap-1.5">
                                  <span className="inline-flex items-center gap-1 rounded-md bg-slate-100 px-1.5 py-0.5 text-[10px] font-bold text-slate-700">
                                    <Ticket className="h-2.5 w-2.5 text-[#2474E5]" />
                                    {item.moduleLabel || 'Module'}
                                  </span>
                                  <span
                                    className={`rounded-md px-1.5 py-0.5 text-[10px] font-semibold ${
                                      item.isIntl
                                        ? 'bg-indigo-50 text-indigo-700'
                                        : 'bg-blue-50 text-[#1D63C8]'
                                    }`}
                                  >
                                    {item.badgeLabel || item.title}
                                  </span>
                                </div>
                                {!item.id.startsWith('pending-user-') && (
                                <div className="flex items-center gap-1">
                                  <button
                                    type="button"
                                    title="Mark as read"
                                    onClick={() => {
                                      setReadNotifIds((prev) =>
                                        prev.includes(item.id) ? prev : [...prev, item.id]
                                      )
                                      setDismissedNotifIds((prev) =>
                                        prev.includes(item.id) ? prev : [...prev, item.id]
                                      )
                                    }}
                                    className="rounded-md p-1 text-slate-400 transition hover:bg-blue-50 hover:text-[#2474E5]"
                                  >
                                    <Check className="h-3.5 w-3.5" />
                                  </button>
                                  <button
                                    type="button"
                                    title="Clear"
                                    onClick={() =>
                                      setDismissedNotifIds((prev) => [...prev, item.id])
                                    }
                                    className="rounded-md p-1 text-slate-400 transition hover:bg-red-50 hover:text-red-600"
                                  >
                                    <X className="h-3.5 w-3.5" />
                                  </button>
                                </div>
                                )}
                              </div>
                              <button
                                type="button"
                                onClick={item.onAction}
                                className="mt-1.5 block w-full text-left"
                              >
                                <p className="text-xs font-semibold text-slate-800 hover:text-[#2474E5]">
                                  {item.message}
                                </p>
                                {item.receivedAt && (
                                  <p className="mt-1 text-[10px] font-medium text-slate-400">
                                    Received: {item.receivedAt}
                                  </p>
                                )}
                              </button>
                              {(item.onApprove || item.onDecline) && (
                                <div className="mt-2 flex flex-wrap items-center gap-2">
                                  <button
                                    type="button"
                                    onClick={item.onAction}
                                    className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-bold text-slate-700 transition hover:bg-slate-100"
                                  >
                                    <Eye className="h-3 w-3" />
                                    <span>View Details</span>
                                  </button>
                                  {item.onApprove && (
                                    <button
                                      type="button"
                                      onClick={item.onApprove}
                                      className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1 text-[11px] font-bold text-white transition hover:bg-emerald-700"
                                    >
                                      <Check className="h-3 w-3" />
                                      <span>Approve</span>
                                    </button>
                                  )}
                                  {item.onDecline && (
                                    <button
                                      type="button"
                                      onClick={item.onDecline}
                                      className="inline-flex items-center gap-1 rounded-lg bg-red-600 px-2.5 py-1 text-[11px] font-bold text-white transition hover:bg-red-700"
                                    >
                                      <X className="h-3 w-3" />
                                      <span>Reject</span>
                                    </button>
                                  )}
                                </div>
                              )}
                            </div>
                          ))}
                        </>
                      )}
                    </div>

                    {(visibleFlightAlerts.length > 0 || notifyItems.length > 0) && (
                      <div className="flex items-center justify-end border-t border-slate-200/70 bg-white px-3 py-2">
                        <button
                          type="button"
                          onClick={() => {
                            setFlightAlerts([])
                            setDismissedNotifIds((prev) => [
                              ...new Set([...prev, ...notifyItems.map((i) => i.id)]),
                            ])
                          }}
                          className="rounded-lg bg-red-50 px-3 py-1 text-[11px] font-semibold text-red-600 transition hover:bg-red-100"
                        >
                          All Clear
                        </button>
                      </div>
                    )}
                  </div>
                </>
              )}
            </div>

            <button
              type="button"
              onClick={() => setIsAccountMenuOpen((v) => !v)}
              title="Account & Sign Out"
              aria-label="Account menu"
              className="flex h-8 w-8 items-center justify-center rounded-full border-2 border-slate-400/70 bg-slate-200 text-slate-600 transition hover:border-white"
            >
              <User className="h-4 w-4" />
            </button>

            {/* Zoho-style Account Popover */}
            {isAccountMenuOpen && (
              <>
                <div
                  className="fixed inset-0 z-40"
                  onClick={() => setIsAccountMenuOpen(false)}
                />
                <div className="absolute right-0 top-11 z-50 w-80 max-w-[calc(100vw-1rem)] rounded-lg border border-slate-200 bg-white p-4 text-slate-800 shadow-xl">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex min-w-0 flex-1 items-center gap-3">
                      <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-md bg-slate-100 text-slate-400">
                        <User className="h-6 w-6" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="break-words text-xs font-extrabold uppercase leading-snug tracking-wide text-slate-900">
                          {isSuperAdmin
                            ? companyProfile.companyName || 'GO WITH US HOLIDAYS'
                            : displayUserName}
                        </p>
                        <p className="truncate text-xs text-slate-500">
                          {currentDirectoryUser?.email || userEmail || ''}
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setIsAccountMenuOpen(false)}
                      className="shrink-0 rounded p-0.5 text-red-500 hover:bg-red-50"
                      aria-label="Close account menu"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>

                  {isSuperAdmin && (
                    <p className="mt-3 text-[11px] text-slate-500">
                      Role:{' '}
                      <span className="font-semibold text-slate-800">Super Admin</span>
                      {' • '}ID: <span className="font-mono text-slate-700">{String(userId || '').slice(0, 12)}</span>
                    </p>
                  )}

                  <div className="my-3 border-t border-slate-100" />

                  <div className="flex items-center justify-between gap-2 text-xs">
                    <div className="flex items-center gap-3">
                      {isSuperAdmin && (
                        <button
                          type="button"
                          onClick={() => {
                            setIsAccountMenuOpen(false)
                            setProfileDraft(companyProfile)
                            setProfileModalTab('company')
                            setNewUserFeedback(null)
                            setIsProfileModalOpen(true)
                          }}
                          className="font-medium text-[#2474E5] hover:underline"
                        >
                          Company Profile
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={openMySettingsModal}
                        className="inline-flex items-center gap-1 font-medium text-slate-700 hover:text-[#2474E5]"
                      >
                        <Settings className="h-3.5 w-3.5" />
                        <span>Settings</span>
                      </button>
                    </div>
                    <button
                      type="button"
                      onClick={async () => {
                        setIsAccountMenuOpen(false)
                        const { error } = await supabase.auth.signOut({ scope: 'local' })
                        if (error) showToast(error.message, 'error')
                      }}
                      className="inline-flex items-center gap-1.5 font-semibold text-red-500 hover:text-red-700"
                    >
                      <LogOut className="h-3.5 w-3.5" />
                      <span>Sign Out</span>
                    </button>
                  </div>
                </div>
              </>
            )}
          </div>
        </div>
      </header>

      <div className="flex min-h-[calc(100vh-49px)]">
        {/* Mobile Sidebar Backdrop */}
        {mobileMenuOpen && (
          <div
            onClick={() => setMobileMenuOpen(false)}
            className="fixed inset-0 z-30 bg-slate-900/30 backdrop-blur-[1px] lg:hidden"
          />
        )}

        {/* Left Side Panel Menu (Zoho-style Light Grey Sidebar) */}
        <aside
          className={`fixed bottom-0 left-0 top-12 z-30 flex w-56 shrink-0 flex-col justify-between overflow-y-auto border-r border-slate-200 bg-[#F7F8FA] pt-3 text-slate-700 transition-transform lg:sticky lg:top-12 lg:h-[calc(100vh-49px)] lg:translate-x-0 ${
            mobileMenuOpen ? 'translate-x-0' : '-translate-x-full'
          }`}
        >
          <div className="px-2.5">
            <nav className="space-y-1">
              {canAccessModule('dashboard') && (
              <button
                type="button"
                onClick={() => navigateFromSidebar('dashboard')}
                className={`flex w-full items-center justify-between rounded-lg px-3 py-2 text-[13px] font-medium transition ${
                  activeTab === 'dashboard'
                    ? 'bg-[#2474E5] text-white shadow-xs'
                    : 'text-slate-700 hover:bg-slate-200/60 hover:text-slate-900'
                }`}
              >
                <span className="inline-flex items-center gap-2.5">
                  <LayoutDashboard className="h-4 w-4" />
                  <span>Dashboard</span>
                </span>
              </button>
              )}

              {canAccessModule('customers') && (
              <div
                className={`group flex w-full items-center justify-between rounded-lg px-3 py-2 text-[13px] font-medium transition ${
                  activeTab === 'customers' || activeTab === 'upload' || activeTab === 'new_customer'
                    ? 'bg-[#2474E5] text-white shadow-xs'
                    : 'text-slate-700 hover:bg-slate-200/60 hover:text-slate-900'
                }`}
              >
                <button
                  type="button"
                  onClick={() => navigateFromSidebar('customers')}
                  className="flex flex-1 items-center gap-2.5 text-left"
                >
                  <Database className="h-4 w-4 shrink-0" />
                  <span>Customers</span>
                </button>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation()
                    navigateFromSidebar('new_customer')
                  }}
                  title="New Customer"
                  aria-label="New Customer"
                  className={`flex h-5 w-5 items-center justify-center rounded transition ${
                    activeTab === 'customers' || activeTab === 'upload' || activeTab === 'new_customer'
                      ? 'bg-white/20 text-white hover:bg-white/30'
                      : 'bg-slate-200/80 text-slate-600 hover:bg-[#2474E5] hover:text-white'
                  }`}
                >
                  <Plus className="h-3.5 w-3.5" />
                </button>
              </div>
              )}

              {canAccessModule('travel') && (
              <div
                className={`group flex w-full items-center justify-between rounded-lg px-3 py-2 text-[13px] font-medium transition ${
                  activeTab === 'plan' || activeTab === 'travel'
                    ? 'bg-[#2474E5] text-white shadow-xs'
                    : 'text-slate-700 hover:bg-slate-200/60 hover:text-slate-900'
                }`}
              >
                <button
                  type="button"
                  onClick={() => navigateFromSidebar('travel', { openAdd: false })}
                  className="flex flex-1 items-center gap-2.5 text-left"
                >
                  <CalendarDays className="h-4 w-4 shrink-0" />
                  <span>Air Ticket</span>
                </button>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation()
                    navigateFromSidebar('travel', { openAdd: true })
                  }}
                  title="Add Air Ticket"
                  aria-label="Add Air Ticket"
                  className={`flex h-5 w-5 items-center justify-center rounded transition ${
                    activeTab === 'plan' || activeTab === 'travel'
                      ? 'bg-white/20 text-white hover:bg-white/30'
                      : 'bg-slate-200/80 text-slate-600 hover:bg-[#2474E5] hover:text-white'
                  }`}
                >
                  <Plus className="h-3.5 w-3.5" />
                </button>
              </div>
              )}

              {canAccessModule('boarding_pass') && (activeTab === 'plan' || activeTab === 'travel' || activeTab === 'boarding_pass') && (
                <div className="ml-4 border-l-2 border-slate-200 pl-2">
                  <button
                    type="button"
                    onClick={() => navigateFromSidebar('boarding_pass')}
                    className={`flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-[12px] font-medium transition ${
                      activeTab === 'boarding_pass'
                        ? 'bg-[#2474E5] text-white shadow-xs'
                        : 'text-slate-600 hover:bg-slate-200/60 hover:text-slate-900'
                    }`}
                  >
                    <Ticket className="h-3.5 w-3.5 shrink-0" />
                    <span>Boarding Pass</span>
                  </button>
                </div>
              )}

              {canAccessModule('tour_calendar') && (
              <div
                className={`group flex w-full items-center justify-between rounded-lg px-3 py-2 text-[13px] font-medium transition ${
                  activeTab === 'tour_calendar'
                    ? 'bg-[#2474E5] text-white shadow-xs'
                    : 'text-slate-700 hover:bg-slate-200/60 hover:text-slate-900'
                }`}
              >
                <button
                  type="button"
                  onClick={() => navigateFromSidebar('tour_calendar', { openAdd: false })}
                  className="flex flex-1 items-center gap-2.5 text-left"
                >
                  <CalendarDays className="h-4 w-4 shrink-0" />
                  <span>Tour Calendar</span>
                </button>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation()
                    navigateFromSidebar('tour_calendar', { openAdd: true })
                  }}
                  title="Add Tour"
                  aria-label="Add Tour"
                  className={`flex h-5 w-5 items-center justify-center rounded transition ${
                    activeTab === 'tour_calendar'
                      ? 'bg-white/20 text-white hover:bg-white/30'
                      : 'bg-slate-200/80 text-slate-600 hover:bg-[#2474E5] hover:text-white'
                  }`}
                >
                  <Plus className="h-3.5 w-3.5" />
                </button>
              </div>
              )}

              {canAccessModule('hotel') && (
              <div
                className={`group flex w-full items-center justify-between rounded-lg px-3 py-2 text-[13px] font-medium transition ${
                  activeTab === 'hotel'
                    ? 'bg-[#2474E5] text-white shadow-xs'
                    : 'text-slate-700 hover:bg-slate-200/60 hover:text-slate-900'
                }`}
              >
                <button
                  type="button"
                  onClick={() => navigateFromSidebar('hotel', { openAdd: false })}
                  className="flex flex-1 items-center gap-2.5 text-left"
                >
                  <Hotel className="h-4 w-4 shrink-0" />
                  <span>Hotel</span>
                </button>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation()
                    navigateFromSidebar('hotel', { openAdd: true })
                  }}
                  title="Add Hotel"
                  aria-label="Add Hotel"
                  className={`flex h-5 w-5 items-center justify-center rounded transition ${
                    activeTab === 'hotel'
                      ? 'bg-white/20 text-white hover:bg-white/30'
                      : 'bg-slate-200/80 text-slate-600 hover:bg-[#2474E5] hover:text-white'
                  }`}
                >
                  <Plus className="h-3.5 w-3.5" />
                </button>
              </div>
              )}

              {canAccessModule('visa') && (
              <div
                className={`group flex w-full items-center justify-between rounded-lg px-3 py-2 text-[13px] font-medium transition ${
                  activeTab === 'visa'
                    ? 'bg-[#2474E5] text-white shadow-xs'
                    : 'text-slate-700 hover:bg-slate-200/60 hover:text-slate-900'
                }`}
              >
                <button
                  type="button"
                  onClick={() => navigateFromSidebar('visa', { openAdd: false })}
                  className="flex flex-1 items-center gap-2.5 text-left"
                >
                  <FileBadge2 className="h-4 w-4 shrink-0" />
                  <span>Visa</span>
                </button>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation()
                    navigateFromSidebar('visa', { openAdd: true })
                  }}
                  title="Add Visa"
                  aria-label="Add Visa"
                  className={`flex h-5 w-5 items-center justify-center rounded transition ${
                    activeTab === 'visa'
                      ? 'bg-white/20 text-white hover:bg-white/30'
                      : 'bg-slate-200/80 text-slate-600 hover:bg-[#2474E5] hover:text-white'
                  }`}
                >
                  <Plus className="h-3.5 w-3.5" />
                </button>
              </div>
              )}

              {canAccessModule('flight_report') && (
              <button
                type="button"
                onClick={() => navigateFromSidebar('flight_report')}
                className={`flex w-full items-center justify-between rounded-lg px-3 py-2 text-[13px] font-medium transition ${
                  activeTab === 'flight_report'
                    ? 'bg-[#2474E5] text-white shadow-xs'
                    : 'text-slate-700 hover:bg-slate-200/60 hover:text-slate-900'
                }`}
              >
                <span className="inline-flex items-center gap-2.5">
                  <FileText className="h-4 w-4" />
                  <span>Reports</span>
                </span>
              </button>
              )}
            </nav>
          </div>

          {/* Quick Summary (Travel Boarding-Pass Manifest Card) */}
          <div className="border-t border-slate-200/80 p-2">
            {(() => {
              const todayStart = new Date()
              todayStart.setHours(0, 0, 0, 0)
              const todayMs = todayStart.getTime()
              const parseD = (s) => {
                const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec((s || '').trim())
                return m ? new Date(Number(m[3]), Number(m[2]) - 1, Number(m[1])).getTime() : null
              }
              const todayFlightsCount = travelEvents.filter((ev) => {
                const d1 = parseD(ev.travel_date)
                const d2 = ev.return_date ? parseD(ev.return_date) : null
                return d1 === todayMs || d2 === todayMs
              }).length

              const pendingVisasCount =
                visaRecords.filter(
                  (v) =>
                    ![
                      'Approved',
                      'Ready for Collection',
                      'Document ready to collect',
                      'Rejected',
                    ].includes(v.status)
                ).length + (hasVisaDraft ? 1 : 0)

              const nowMs = Date.now()
              const parseTs = (dStr, tStr) => {
                const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec((dStr || '').trim())
                if (!m) return null
                const d = new Date(Number(m[3]), Number(m[2]) - 1, Number(m[1]))
                const tm = /^(\d{1,2}):(\d{2})/.exec((tStr || '').trim())
                if (tm) d.setHours(Number(tm[1]), Number(tm[2]), 0, 0)
                else d.setHours(9, 0, 0, 0)
                return d.getTime()
              }
              const doneStages = new Set([
                'Completed & Sent to WhatsApp / Email',
                'Boarding Pass Issued',
                'Completed',
              ])
              let boarding48Count = 0
              for (const ev of travelEvents) {
                const outTs = parseTs(ev.travel_date, ev.departure_time)
                if (
                  outTs !== null &&
                  isAllowedBoardingPassFlight(
                    ev.flight_number,
                    ev.travel_from,
                    ev.travel_to || ev.destination
                  )
                ) {
                  const hrs = (outTs - nowMs) / 3600000
                  if (hrs >= 0 && hrs <= 48 && !doneStages.has(boardingStages[`${ev.id}-outbound`] || 'Web Check-in Open')) {
                    boarding48Count += 1
                  }
                }
                if (ev.return_date) {
                  const retTs = parseTs(ev.return_date, ev.return_departure_time)
                  const retFlightNo = ev.return_flight_number || ev.flight_number || ''
                  if (
                    retTs !== null &&
                    isAllowedBoardingPassFlight(
                      retFlightNo,
                      ev.return_from || ev.travel_to,
                      ev.return_to || ev.travel_from
                    )
                  ) {
                    const hrs = (retTs - nowMs) / 3600000
                    if (hrs >= 0 && hrs <= 48 && !doneStages.has(boardingStages[`${ev.id}-return`] || 'Web Check-in Open')) {
                      boarding48Count += 1
                    }
                  }
                }
              }

              const custDraftsCount = queue.length + (hasNewCustomerDraft ? 1 : 0)
              const ticketDraftsCount = hasTicketDraft ? 1 : 0

              return (
                <div className="overflow-hidden rounded-xl border border-sky-200/90 bg-white shadow-xs">
                  {/* Boarding Pass Header Strip */}
                  <div className="flex items-center justify-between bg-gradient-to-r from-[#1d63dc] to-[#2b7fff] px-2.5 py-1.5 text-white">
                    <span className="flex items-center gap-1.5 text-[9.5px] font-bold uppercase tracking-widest">
                      <Plane className="h-3 w-3 -rotate-12" />
                      Quick Summary
                    </span>
                    <span className="text-[9px] font-medium tracking-wider text-sky-100/90">
                      • • • ✈
                    </span>
                  </div>

                  {/* Main Travel KPIs */}
                  <div className="grid grid-cols-3 divide-x divide-slate-100 px-1 py-2">
                    <button
                      type="button"
                      disabled={todayFlightsCount === 0}
                      title={todayFlightsCount > 0 ? "View Today's Flights" : "No flights today"}
                      onClick={() => {
                        if (todayFlightsCount === 0) return
                        setInitialViewingTravel(null)
                        setTravelOpenAdd(false)
                        setActiveTab('travel')
                        setMobileMenuOpen(false)
                      }}
                      className={`flex flex-col items-center rounded-md px-1 py-0.5 text-center transition ${
                        todayFlightsCount > 0
                          ? 'cursor-pointer hover:bg-sky-50/70'
                          : 'cursor-default opacity-75'
                      }`}
                    >
                      <span className="text-sm font-extrabold leading-none tabular-nums text-[#1d63dc]">
                        {todayFlightsCount}
                      </span>
                      <span className="mt-1 flex items-center gap-0.5 text-[9px] font-semibold text-slate-500">
                        <Plane className="h-2.5 w-2.5 text-sky-500" />
                        Flights
                      </span>
                    </button>

                    <button
                      type="button"
                      disabled={pendingVisasCount === 0}
                      title={pendingVisasCount > 0 ? 'View Pending Visas' : 'No pending visas'}
                      onClick={() => {
                        if (pendingVisasCount === 0) return
                        setInitialViewingVisa(null)
                        setVisaStatusFilter('ALL')
                        setVisaOpenAdd(hasVisaDraft)
                        setActiveTab('visa')
                        setMobileMenuOpen(false)
                      }}
                      className={`flex flex-col items-center rounded-md px-1 py-0.5 text-center transition ${
                        pendingVisasCount > 0
                          ? 'cursor-pointer hover:bg-amber-50/70'
                          : 'cursor-default opacity-75'
                      }`}
                    >
                      <span className="text-sm font-extrabold leading-none tabular-nums text-amber-600">
                        {pendingVisasCount}
                      </span>
                      <span className="mt-1 flex items-center gap-0.5 text-[9px] font-semibold text-slate-500">
                        <FileCheck2 className="h-2.5 w-2.5 text-amber-500" />
                        Visas
                      </span>
                    </button>

                    <button
                      type="button"
                      disabled={boarding48Count === 0}
                      title={boarding48Count > 0 ? 'View Boarding Pass (48h)' : 'No boarding passes due in 48h'}
                      onClick={() => {
                        if (boarding48Count === 0) return
                        setActiveTab('boarding_pass')
                        setMobileMenuOpen(false)
                      }}
                      className={`flex flex-col items-center rounded-md px-1 py-0.5 text-center transition ${
                        boarding48Count > 0
                          ? 'cursor-pointer hover:bg-indigo-50/70'
                          : 'cursor-default opacity-75'
                      }`}
                    >
                      <span className="text-sm font-extrabold leading-none tabular-nums text-indigo-600">
                        {boarding48Count}
                      </span>
                      <span className="mt-1 flex items-center gap-0.5 text-[9px] font-semibold text-slate-500">
                        <Ticket className="h-2.5 w-2.5 shrink-0 text-indigo-500" />
                        B.Pass
                      </span>
                    </button>
                  </div>

                  {/* Perforated Ticket Tear Line */}
                  <div className="relative flex items-center">
                    <span className="-ml-1.5 h-3 w-3 shrink-0 rounded-full border border-sky-200/90 bg-slate-50" />
                    <div className="w-full border-t border-dashed border-sky-200" />
                    <span className="-mr-1.5 h-3 w-3 shrink-0 rounded-full border border-sky-200/90 bg-slate-50" />
                  </div>

                  {/* Bottom Stub: Drafts */}
                  <div className="grid grid-cols-2 divide-x divide-slate-100 bg-sky-50/35">
                    <button
                      type="button"
                      disabled={custDraftsCount === 0}
                      title={custDraftsCount > 0 ? 'View Customer Drafts' : 'No customer drafts'}
                      onClick={() => {
                        if (custDraftsCount === 0) return
                        setActiveTab(hasNewCustomerDraft && queue.length === 0 ? 'new_customer' : 'upload')
                        setMobileMenuOpen(false)
                      }}
                      className={`flex items-center justify-between px-2.5 py-1.5 text-[9.5px] transition ${
                        custDraftsCount > 0
                          ? 'cursor-pointer hover:bg-sky-50'
                          : 'cursor-default opacity-75'
                      }`}
                    >
                      <span className="truncate font-medium text-slate-600">Cust. Draft</span>
                      <span className="ml-1 font-bold tabular-nums text-slate-800">
                        {custDraftsCount}
                      </span>
                    </button>

                    <button
                      type="button"
                      disabled={ticketDraftsCount === 0}
                      title={ticketDraftsCount > 0 ? 'View Ticket Drafts' : 'No ticket drafts'}
                      onClick={() => {
                        if (ticketDraftsCount === 0) return
                        setInitialViewingTravel(null)
                        setTravelOpenAdd(true)
                        setActiveTab('travel')
                        setMobileMenuOpen(false)
                      }}
                      className={`flex items-center justify-between px-2.5 py-1.5 text-[9.5px] transition ${
                        ticketDraftsCount > 0
                          ? 'cursor-pointer hover:bg-sky-50'
                          : 'cursor-default opacity-75'
                      }`}
                    >
                      <span className="truncate font-medium text-slate-600">Tkt. Draft</span>
                      <span className="ml-1 font-bold tabular-nums text-slate-800">
                        {ticketDraftsCount}
                      </span>
                    </button>
                  </div>
                </div>
              )
            })()}
          </div>
        </aside>

        <main className="min-w-0 flex-1 space-y-4 px-3 py-4 pb-20 sm:px-5 lg:px-6 lg:pb-6">
          {activeTab === 'dashboard' && showDashboardAlertBanner && flightAlerts.length > 0 && (
            <div className="space-y-2">
              {flightAlerts.map((alert) => (
                <div
                  key={alert.key}
                  className="flex flex-col gap-2 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-xs text-amber-950 shadow-sm sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="flex items-start gap-2.5">
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                    <div>
                      <div className="flex flex-wrap items-center gap-1.5 font-bold">
                        <span>URGENT Flight Schedule Change:</span>
                        <span>{alert.passenger_name}</span>
                        {alert.flight_number && (
                          <span className="rounded bg-amber-200/80 px-1.5 py-0.5 font-mono text-[11px]">
                            {alert.flight_number}
                          </span>
                        )}
                      </div>
                      <p className="mt-0.5 font-medium text-amber-900">{alert.message}</p>
                      {alert.emailStatus && (
                        <p className="mt-0.5 text-[11px] text-amber-800">{alert.emailStatus}</p>
                      )}
                    </div>
                  </div>
                  <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                    {alert.google_url && (
                      <a
                        href={alert.google_url}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 rounded-lg border border-amber-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-amber-900 hover:bg-amber-100"
                      >
                        <span>Google</span>
                        <ExternalLink className="h-3 w-3" />
                      </a>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        setInitialViewingTravel(alert.event)
                        setActiveTab('plan')
                      }}
                      className="rounded-lg bg-amber-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-amber-700"
                    >
                      View
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setFlightAlerts((prev) => prev.filter((a) => a.key !== alert.key))
                      }
                      className="rounded-lg p-1 text-amber-700 hover:bg-amber-200/60"
                      title="Dismiss alert"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
          {/* Dashboard Tab */}
          {activeTab === 'dashboard' && (
            <DashboardSection
              records={confirmedRecords}
              travelEvents={travelEvents}
              tourEvents={tourEvents}
              hotelEvents={hotelEvents}
              visaRecords={visaRecords}
              boardingStages={boardingStages}
              acknowledgedFlightAlerts={acknowledgedFlightAlerts}
              onAcknowledgeFlightAlert={handleAcknowledgeFlightAlert}
              onDraftChange={setHasTicketDraft}
              onQuickSaveDomesticCustomer={handleQuickSaveDomesticCustomer}
              companyProfile={companyProfile}
              userName={displayUserName}
              onNavigate={(tab) => setActiveTab(tab)}
              onViewExpiring={(mode) => {
                setExpiringFilter(mode || 'within6m')
                setActiveTab('expiring')
              }}
              onViewBirthdays={() => setActiveTab('birthdays')}
              onViewBoardingPass={() => setActiveTab('boarding_pass')}
              onViewReport={() => setActiveTab('flight_report')}
              onViewTravelCalendar={() => setActiveTab('travel')}
              onViewTourCalendar={() => {
                setTourOpenAdd(false)
                setActiveTab('tour_calendar')
              }}
              onViewVisa={(st) => {
                if (st && st !== 'ALL') {
                  setVisaStatusFilter(st)
                  setActiveTab('visa_stage')
                } else {
                  setVisaStatusFilter('ALL')
                  setActiveTab('visa')
                }
              }}
            />
          )}

          {activeTab === 'boarding_pass' && (
            <BoardingPassSection
              travelEvents={travelEvents}
              boardingStages={boardingStages}
              onChangeStage={(legKey, newStage) => {
                setBoardingStages((prev) => {
                  const next = { ...prev, [legKey]: newStage }
                  upsertAppSetting('boarding_stages', next)
                    .then(() => broadcastWorkspaceUpdate('boarding_stages'))
                    .catch(() => {})
                  return next
                })
                const cleanEvId = String(legKey).replace(/-(outbound|return)$/, '')
                const legType = String(legKey).endsWith('-return') ? 'Return' : 'Outbound'
                const matchedEv = (travelEvents || []).find((e) => e.id === cleanEvId)
                const paxDesc = matchedEv
                  ? `${matchedEv.passenger_name || 'Passenger'}${matchedEv.flight_number ? ` (${matchedEv.flight_number})` : ''} • ${legType}`
                  : legKey
                recordActivityLog('Boarding Pass', 'Status Changed', `${paxDesc} → ${newStage}`)
              }}
              onBack={() => setActiveTab('dashboard')}
            />
          )}

          {activeTab === 'flight_report' && (
            <FlightReportSection
              travelEvents={travelEvents}
              visaRecords={visaRecords}
              hotelEvents={hotelEvents}
              tourEvents={tourEvents}
              records={confirmedRecords}
              onViewHotel={() => setActiveTab('hotel')}
              leaveRequests={leaveRequests}
              isSuperAdmin={isSuperAdmin}
              currentUserEmail={normalizedUserEmail || userEmail}
              teamUsers={teamUsers}
              activityLogs={activityLogs}
              deletedAdminLogIds={deletedAdminLogIds}
              onDeleteActivityLogs={handleDeleteActivityLogs}
              acknowledgedFlightAlerts={acknowledgedFlightAlerts}
              onAcknowledgeFlightAlert={handleAcknowledgeFlightAlert}
              onDraftChange={setHasTicketDraft}
              onQuickSaveDomesticCustomer={handleQuickSaveDomesticCustomer}
              onBack={() => setActiveTab('dashboard')}
            />
          )}

          {/* Visa Stage Details Page (from Dashboard Stage Card) */}
          {activeTab === 'visa_stage' && (
            <VisaStageDetailsSection
              key={visaStatusFilter}
              visas={visaRecords}
              initialStage={visaStatusFilter}
              onBack={() => setActiveTab('dashboard')}
              onOpenVisaRecord={(v) => {
                setVisaStatusFilter(v.status || 'ALL')
                setActiveTab('visa')
              }}
            />
          )}

          {/* Visa Page */}
          {activeTab === 'visa' && (
            <VisaSection
              key={`${visaStatusFilter}-${initialViewingVisa?.id || 'list'}-${visaOpenAdd ? 'add' : 'view'}`}
              visas={visaRecords}
              records={confirmedRecords}
              countries={countries}
              currentUserName={displayUserName || userName || normalizedUserEmail || userEmail}
              initialStatusFilter={visaStatusFilter}
              initialViewingVisa={initialViewingVisa}
              initialOpenAdd={visaOpenAdd}
              resetTriggerKey={visaResetKey}
              onDraftChange={setHasVisaDraft}
              onSaveVisa={async (v, prevStatus, forceSendEmail = 'auto') => {
                setVisaRecords((prev) => {
                  const exists = prev.some((item) => item.id === v.id)
                  return exists
                    ? prev.map((item) => (item.id === v.id ? v : item))
                    : [...prev, v]
                })
                if (isSupabaseConfigured) {
                  upsertVisaRecord(v).catch((err) => {
                    console.error('Failed to save visa record to Supabase:', err)
                    showToast('Saved locally, but failed to sync visa to Supabase.', 'error')
                  })
                }
                if (!prevStatus || prevStatus !== v.status) {
                  const custLabel = v.customer_name || v.passenger_name || 'Customer'
                  const countryLabel = v.country ? ` (${v.country})` : ''
                  recordActivityLog(
                    'Visa',
                    prevStatus ? 'Status Changed' : 'Created Visa',
                    `${custLabel}${countryLabel}: ${prevStatus ? `${prevStatus} → ` : ''}${v.status || 'In Review'}`
                  )
                }
                const hasAnyEmail = Boolean(
                  v.customer_email ||
                    (Array.isArray(v.group_members) && v.group_members.some((m) => m?.email))
                )
                const forceSendMode = String(forceSendEmail)
                const shouldSend =
                  forceSendMode === 'false' || forceSendMode === 'never'
                    ? false
                    : forceSendMode === 'true' || prevStatus !== v.status
                if (shouldSend && hasAnyEmail) {
                  try {
                    const resp = await apiFetch('/api/visa/notify-status', {
                      method: 'POST',
                      headers: { 'Content-Type': 'application/json' },
                      body: JSON.stringify({
                        application_number: v.application_number || '',
                        vendor_name: v.vendor_name || '',
                        customer_name: v.customer_name,
                        customer_email: v.customer_email || '',
                        passport_number: v.passport_number,
                        country: v.country,
                        visa_type: v.visa_type,
                        visa_number: v.visa_number,
                        old_status: prevStatus || 'New',
                        new_status: v.status,
                        issue_date: v.issue_date,
                        expiry_date: v.expiry_date,
                        notes: v.notes,
                        remarks: v.remarks || '',
                        group_name: v.group_name || '',
                        group_members: Array.isArray(v.group_members) ? v.group_members : [],
                      }),
                    })
                    const res = await resp.json().catch(() => ({}))
                    const emailLogLabel =
                      resp.ok && res.sent
                        ? `Sent to ${res.recipient || v.customer_email}`
                        : resp.ok && !res.configured
                          ? 'SMTP Not Configured'
                          : 'Email Failed'
                    const updateLastStageEmailLog = (rec) => {
                      const hist = Array.isArray(rec.stage_history) ? [...rec.stage_history] : []
                      if (hist.length === 0) return rec
                      hist[hist.length - 1] = {
                        ...hist[hist.length - 1],
                        email_log: emailLogLabel,
                        email_sent_at: new Date().toISOString(),
                      }
                      return { ...rec, stage_history: hist }
                    }
                    const updatedVisaWithLog = updateLastStageEmailLog(v)
                    setVisaRecords((prev) =>
                      prev.map((item) => (item.id === v.id ? updatedVisaWithLog : item))
                    )
                    if (isSupabaseConfigured) {
                      upsertVisaRecord(updatedVisaWithLog).catch(() => {})
                    }
                    if (resp.ok && res.sent) {
                      showToast(`Visa status updated & emailed to ${res.recipient}.`)
                    } else if (resp.ok && !res.configured) {
                      showToast(`Visa saved. Set SMTP credentials in backend/.env to email ${v.customer_email}.`)
                    } else {
                      showToast('Visa saved, but email notification failed.', 'error')
                    }
                  } catch {
                    showToast('Visa saved, but email notification failed.', 'error')
                  }
                } else {
                  showToast('Visa record saved.')
                }
              }}
              onDeleteVisa={
                isSuperAdmin
                  ? (id) => {
                      const target = visaRecords.find((v) => v.id === id)
                      requestDeleteConfirmation(
                        'Delete Visa Record',
                        target
                          ? `${target.passenger_name || 'Customer'} — ${target.country || 'Visa'}`
                          : 'This visa record will be permanently removed.',
                        () => {
                          setVisaRecords((prev) => prev.filter((v) => v.id !== id))
                          if (isSupabaseConfigured) {
                            deleteVisaRecord(id).catch((err) => {
                              console.error('Failed to delete visa record from Supabase:', err)
                            })
                          }
                          showToast('Visa record deleted.')
                        }
                      )
                    }
                  : undefined
              }
            />
          )}

          {/* Travel Plan Menu Page (All Travel Schedules Only) */}
          {activeTab === 'plan' && (
            <TravelCalendarSection
              key={initialViewingTravel?.id || 'plan'}
              schedulesOnly
              events={travelEvents}
              records={confirmedRecords}
              initialViewingEvent={initialViewingTravel}
              acknowledgedFlightAlerts={acknowledgedFlightAlerts}
              onAcknowledgeFlightAlert={handleAcknowledgeFlightAlert}
              onDraftChange={setHasTicketDraft}
              onQuickSaveDomesticCustomer={handleQuickSaveDomesticCustomer}
              onUpdateEvent={(updatedEv) => {
                setTravelEvents((prev) =>
                  prev.map((e) => (e.id === updatedEv.id ? { ...e, ...updatedEv } : e))
                )
                if (isSupabaseConfigured) {
                  upsertTravelEvent(updatedEv).catch((err) => {
                    console.error('Failed to update travel event in Supabase:', err)
                    showToast('Updated locally, but failed to sync travel event to Supabase.', 'error')
                  })
                }
                recordActivityLog(
                  'Air Ticket',
                  'Updated Ticket',
                  `${updatedEv.passenger_name || 'Passenger'}${updatedEv.flight_number ? ` (${updatedEv.flight_number})` : ''}${updatedEv.travel_date ? ` • ${updatedEv.travel_date}` : ''}`
                )
                showToast('Travel schedule updated.')
              }}
              onDeleteEvent={
                isSuperAdmin
                  ? (id) => {
                      const cleanId = String(id).replace(/-return$/, '')
                      const target = travelEvents.find((e) => e.id === cleanId || e.id === id)
                      requestDeleteConfirmation(
                        'Delete Air Ticket / Travel Schedule',
                        target
                          ? `${target.passenger_name || 'Passenger'} • ${target.flight_number || target.travel_date || ''}`
                          : 'This travel schedule will be permanently removed.',
                        () => {
                          setTravelEvents((prev) => prev.filter((e) => e.id !== cleanId && e.id !== id))
                          if (isSupabaseConfigured) {
                            deleteTravelEvent(cleanId).catch((err) => {
                              console.error('Failed to delete travel event from Supabase:', err)
                            })
                          }
                          recordActivityLog(
                            'Air Ticket',
                            'Deleted Ticket',
                            `${target?.passenger_name || 'Passenger'}${target?.flight_number ? ` (${target.flight_number})` : ''}`
                          )
                          showToast('Travel schedule deleted.')
                        }
                      )
                    }
                  : undefined
              }
            />
          )}

          {/* Tour Calendar Page */}
          {activeTab === 'tour_calendar' && (
            <TourCalendarSection
              key={`tour-${tourOpenAdd ? 'add' : 'view'}-${sidebarNavSeq}`}
              tours={tourEvents}
              records={confirmedRecords}
              openAddInitially={tourOpenAdd}
              onBack={() => setActiveTab('dashboard')}
              onAddTour={(t) => {
                setTourEvents((prev) => [...prev, t])
                upsertTourEvent(t).catch(() => {})
                recordActivityLog(
                  'Tour Calendar',
                  'Added Tour',
                  `${t.passenger_name || 'Passenger'}${t.destination ? ` • ${t.destination}` : ''}${t.travel_date ? ` (${t.travel_date})` : ''}`
                )
                showToast('Tour schedule added.')
              }}
              onDeleteTour={
                isSuperAdmin
                  ? (id) => {
                      const target = tourEvents.find((t) => t.id === id)
                      requestDeleteConfirmation(
                        'Delete Tour Schedule',
                        `Are you sure you want to delete the tour schedule for "${
                          target?.passenger_name || 'this passenger'
                        }"?`,
                        () => {
                          setTourEvents((prev) => prev.filter((t) => t.id !== id))
                          deleteTourEvent(id).catch(() => {})
                          recordActivityLog(
                            'Tour Calendar',
                            'Deleted Tour',
                            `${target?.passenger_name || 'Passenger'}${target?.destination ? ` • ${target.destination}` : ''}`
                          )
                          showToast('Tour schedule deleted.')
                        }
                      )
                    }
                  : undefined
              }
            />
          )}

          {/* Hotel Page */}
          {activeTab === 'hotel' && (
            <HotelCalendarSection
              key={`hotel-${hotelOpenAdd ? 'add' : 'view'}-${sidebarNavSeq}`}
              hotels={hotelEvents}
              records={confirmedRecords}
              openAddInitially={hotelOpenAdd}
              onBack={() => setActiveTab('dashboard')}
              onAddHotel={(h) => {
                const guestName = String(h?.passenger_name || '').trim()
                if (guestName && !findExistingCustomerByName(confirmedRecords, guestName)) {
                  const { title, firstName, lastName } = parseCustomerNameParts(guestName)
                  const newCust = {
                    id: `cust-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
                    title,
                    first_name: firstName,
                    last_name: lastName,
                    passport_number: '',
                    is_domestic: true,
                    remarks: 'Added from Hotel Booking',
                    created_at: new Date().toISOString(),
                  }
                  setConfirmedRecords((prev) => [newCust, ...prev])
                  if (isSupabaseConfigured) {
                    upsertPassportRecord(newCust).catch(() => {})
                  }
                }
                setHotelEvents((prev) => [...prev, h])
                upsertHotelEvent(h).catch(() => {})
                recordActivityLog(
                  'Hotel',
                  'Added Hotel',
                  `${h.passenger_name || 'Guest'} • ${h.hotel_name || 'Hotel'}${h.check_in_date ? ` (${h.check_in_date})` : ''}`
                )
                showToast('Hotel booking added.')
              }}
              onUpdateHotel={(updated) => {
                setHotelEvents((prev) => {
                  const next = prev.map((h) => (h.id === updated.id ? { ...h, ...updated } : h))
                  const merged = next.find((h) => h.id === updated.id) || updated
                  upsertHotelEvent(merged).catch(() => {})
                  return next
                })
                recordActivityLog(
                  'Hotel',
                  'Updated Hotel',
                  `${updated.passenger_name || 'Guest'} • ${updated.hotel_name || 'Hotel'}${updated.check_in_date ? ` (${updated.check_in_date})` : ''}`
                )
                showToast('Hotel booking updated.')
              }}
              onDeleteHotel={
                isSuperAdmin
                  ? (id) => {
                      const target = hotelEvents.find((h) => h.id === id)
                      requestDeleteConfirm(
                        'Delete Hotel Booking',
                        `Are you sure you want to delete the hotel booking for "${
                          target?.passenger_name || 'this guest'
                        }"?`,
                        () => {
                          setHotelEvents((prev) => prev.filter((h) => h.id !== id))
                          deleteHotelEvent(id).catch(() => {})
                          recordActivityLog(
                            'Hotel',
                            'Deleted Hotel',
                            `${target?.passenger_name || 'Guest'} • ${target?.hotel_name || 'Hotel'}`
                          )
                          showToast('Hotel booking deleted.')
                        }
                      )
                    }
                  : undefined
              }
            />
          )}

          {/* Travel Calendar Page */}
          {activeTab === 'travel' && (
            <TravelCalendarSection
              key={`travel-${travelOpenAdd ? 'add' : 'view'}-${sidebarNavSeq}`}
              events={travelEvents}
              records={confirmedRecords}
              openAddInitially={travelOpenAdd}
              acknowledgedFlightAlerts={acknowledgedFlightAlerts}
              onAcknowledgeFlightAlert={handleAcknowledgeFlightAlert}
              onDraftChange={setHasTicketDraft}
              onQuickSaveDomesticCustomer={handleQuickSaveDomesticCustomer}
              onBack={() => setActiveTab('dashboard')}
              onAddEvent={(ev) => {
                setTravelEvents((prev) => [...prev, ev])
                if (isSupabaseConfigured) {
                  upsertTravelEvent(ev).catch((err) => {
                    console.error('Failed to save travel event to Supabase:', err)
                    showToast('Saved locally, but failed to sync travel event to Supabase.', 'error')
                  })
                }
                recordActivityLog(
                  'Air Ticket',
                  'Added Ticket',
                  `${ev.passenger_name || 'Passenger'}${ev.flight_number ? ` (${ev.flight_number})` : ''}${ev.travel_date ? ` • ${ev.travel_date}` : ''}`
                )
                showToast('Travel schedule added.')
              }}
              onUpdateEvent={(updatedEv) => {
                setTravelEvents((prev) =>
                  prev.map((e) => (e.id === updatedEv.id ? { ...e, ...updatedEv } : e))
                )
                if (isSupabaseConfigured) {
                  upsertTravelEvent(updatedEv).catch((err) => {
                    console.error('Failed to update travel event in Supabase:', err)
                    showToast('Updated locally, but failed to sync travel event to Supabase.', 'error')
                  })
                }
                recordActivityLog(
                  'Air Ticket',
                  'Updated Ticket',
                  `${updatedEv.passenger_name || 'Passenger'}${updatedEv.flight_number ? ` (${updatedEv.flight_number})` : ''}${updatedEv.travel_date ? ` • ${updatedEv.travel_date}` : ''}`
                )
                showToast('Travel schedule updated.')
              }}
              onDeleteEvent={
                isSuperAdmin
                  ? (id) => {
                      const cleanId = String(id).replace(/-return$/, '')
                      const target = travelEvents.find((e) => e.id === cleanId || e.id === id)
                      requestDeleteConfirmation(
                        'Delete Air Ticket / Travel Schedule',
                        target
                          ? `${target.passenger_name || 'Passenger'} • ${target.flight_number || target.travel_date || ''}`
                          : 'This travel schedule will be permanently removed.',
                        () => {
                          setTravelEvents((prev) => prev.filter((e) => e.id !== cleanId && e.id !== id))
                          if (isSupabaseConfigured) {
                            deleteTravelEvent(cleanId).catch((err) => {
                              console.error('Failed to delete travel event from Supabase:', err)
                            })
                          }
                          recordActivityLog(
                            'Air Ticket',
                            'Deleted Ticket',
                            `${target?.passenger_name || 'Passenger'}${target?.flight_number ? ` (${target.flight_number})` : ''}`
                          )
                          showToast('Travel schedule deleted.')
                        }
                      )
                    }
                  : undefined
              }
            />
          )}

          {/* Birthday Alerts Details Page */}
          {activeTab === 'birthdays' && (
            <BirthdayDetailsSection
              records={confirmedRecords}
              isDownloading={isDownloading}
              onBack={() => setActiveTab('dashboard')}
              onDownloadExcel={handleDownloadExcel}
              onEditRecord={handleEditRecord}
            />
          )}

          {/* Expiring Passport Details Page */}
          {activeTab === 'expiring' && (
            <ExpiringDetailsSection
              records={confirmedRecords}
              initialFilter={expiringFilter}
              isDownloading={isDownloading}
              onBack={() => setActiveTab('dashboard')}
              onDownloadExcel={handleDownloadExcel}
              onEditRecord={handleEditRecord}
            />
          )}

          {/* New Customer Page */}
          {activeTab === 'new_customer' && (
            <NewCustomerSection
              key={editingCustomerRecord?.id || newCustomerFamilyHead?.id || 'new-customer'}
              existingCustomers={confirmedRecords}
              editingRecord={editingCustomerRecord}
              initialFamilyHead={newCustomerFamilyHead}
              onBack={() => {
                setEditingCustomerRecord(null)
                setNewCustomerFamilyHead(null)
                setActiveTab('customers')
              }}
              onDraftChange={setHasNewCustomerDraft}
              onSaveCustomer={(newRec, opts) => {
                const norm = (v) => String(v || '').trim().replace(/\s+/g, ' ').toUpperCase()
                const newPass = norm(newRec.passport_number)
                const newName = norm(`${newRec.first_name || ''} ${newRec.last_name || ''}`)
                const newDob = norm(newRec.date_of_birth)
                const isDup = confirmedRecords.some((r) => {
                  if (opts?.isEdit && r.id === newRec.id) return false
                  const rPass = norm(r.passport_number)
                  if (newPass && rPass && newPass === rPass) return true
                  const rName = norm(`${r.first_name || ''} ${r.last_name || ''}`)
                  const rDob = norm(r.date_of_birth)
                  return Boolean(
                    newName &&
                      rName &&
                      newName === rName &&
                      ((newDob && rDob && newDob === rDob) || (!newDob && !rDob))
                  )
                })
                if (isDup) {
                  showToast('Duplicate customer/passport already exists. Not saved.', 'error')
                  return
                }
                if (opts?.isEdit) {
                  setConfirmedRecords((prev) =>
                    prev.map((r) => (r.id === newRec.id ? newRec : r))
                  )
                } else {
                  setConfirmedRecords((prev) => [newRec, ...prev])
                }
                if (isSupabaseConfigured) {
                  upsertPassportRecord(newRec).catch((err) => {
                    console.error('Failed to save customer to Supabase:', err)
                    showToast('Saved locally, but failed to sync customer to Supabase.', 'error')
                  })
                }
                showToast(opts?.isEdit ? 'Customer updated successfully.' : 'Customer added successfully.')
                if (opts?.isEdit) {
                  setEditingCustomerRecord(null)
                }
                if (!opts?.stayOnPage) {
                  setActiveTab('customers')
                }
              }}
            />
          )}

          {/* Scan & Upload Page */}
          {activeTab === 'upload' && (
            <>
              <div className="flex items-center justify-between">
                <button
                  type="button"
                  onClick={() => setActiveTab('customers')}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 shadow-2xs transition hover:bg-slate-50"
                >
                  <span>← Back to Customers</span>
                </button>
              </div>
      {/* Upload Section (auto-compacts after fetch so details stay on top) */}
            <section
              className={`rounded-2xl border border-slate-200 bg-white shadow-sm transition-all ${
                activeItem && !isUploadExpanded ? 'px-4 py-3' : 'p-6'
              }`}
            >
              <input
                ref={fileInputRef}
                type="file"
                accept={ACCEPT_ATTR}
                multiple
                onChange={(e) => handleFilesSelected(e.target.files)}
                className="hidden"
              />

              {activeItem && !isUploadExpanded ? (
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-2.5">
                    <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-blue-50 text-blue-600">
                      <UploadCloud className="h-4 w-4" />
                    </div>
                    <div>
                      <p className="text-xs font-semibold text-slate-800">
                        Passport loaded for review
                        {queue.length > 1 ? ` (${queue.length} in queue)` : ''}
                      </p>
                      {familyMode && (
                        <p className="text-[11px] text-blue-700">
                          Family Mode Active
                          {familyHead
                            ? ` • Head: ${familyHead.first_name} ${familyHead.last_name}`
                            : ''}
                        </p>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      disabled={isProcessing}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50 px-3 py-1.5 text-xs font-semibold text-blue-700 transition hover:bg-blue-100 disabled:opacity-50"
                    >
                      <FileUp className="h-3.5 w-3.5" />
                      <span>Upload More</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setIsUploadExpanded(true)}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-600 transition hover:bg-slate-50"
                      title="Expand upload area"
                    >
                      <span>Show Upload</span>
                      <ChevronDown className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              ) : (
                <>
                  <div className="mb-4 flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
                    <div>
                      <h2 className="text-base font-bold text-slate-900 sm:text-lg">
                        Scan Passport – Upload to auto-fill passenger details
                      </h2>
                      <p className="mt-0.5 text-xs text-slate-500">
                        Supports single or multiple passport images, front/back pages, and
                        scanned or multi-page PDFs.
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-4">
                      <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-medium text-slate-600">
                        <input
                          type="checkbox"
                          checked={familyMode}
                          onChange={(e) => {
                            const checked = e.target.checked
                            setFamilyMode(checked)
                            if (!checked) {
                              setFamilyHead(null)
                            } else if (confirmedRecords.length > 0 && !familyHead) {
                              const last = confirmedRecords[confirmedRecords.length - 1]
                              setFamilyHead({
                                id: last.familyHeadId || last.id,
                                first_name: last.first_name,
                                last_name: last.last_name,
                              })
                            }
                          }}
                          className="h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                        />
                        <span>Add Family Members</span>
                      </label>

                      <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-medium text-slate-600">
                        <input
                          type="checkbox"
                          checked={scanAllPdfPages}
                          onChange={(e) => setScanAllPdfPages(e.target.checked)}
                          className="h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                        />
                        <span>Auto-scan all pages in multi-page PDFs</span>
                      </label>

                      {activeItem && (
                        <button
                          type="button"
                          onClick={() => setIsUploadExpanded(false)}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-600 hover:bg-slate-50"
                        >
                          <span>Hide Upload</span>
                          <ChevronUp className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </div>

                  {familyMode && (
                    <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-blue-200 bg-blue-50/70 px-4 py-2.5 text-xs text-blue-900">
                      <div>
                        {familyHead ? (
                          <span>
                            <strong>Family Head:</strong> {familyHead.first_name} {familyHead.last_name}{' '}
                            — Next uploaded passports will be checked against Given Name (
                            <strong>{familyHead.first_name || '—'}</strong>) and Surname (
                            <strong>{familyHead.last_name || '—'}</strong>).
                          </span>
                        ) : (
                          <span>
                            <strong>Family Mode Active:</strong> The first confirmed passport will be set as the{' '}
                            <strong>Family Head</strong>.
                          </span>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setFamilyMode(false)
                          setFamilyHead(null)
                        }}
                        className="rounded-md bg-white px-2.5 py-1 font-semibold text-blue-700 shadow-2xs hover:bg-blue-100"
                      >
                        Finish Family Group
                      </button>
                    </div>
                  )}

                  <div
                    onDragOver={(e) => {
                      e.preventDefault()
                      setIsDragging(true)
                    }}
                    onDragLeave={() => setIsDragging(false)}
                    onDrop={(e) => {
                      e.preventDefault()
                      setIsDragging(false)
                      handleFilesSelected(e.dataTransfer.files)
                    }}
                    onClick={() => fileInputRef.current?.click()}
                    className={`group flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed px-6 py-8 text-center transition ${
                      isDragging
                        ? 'border-blue-500 bg-blue-50/60'
                        : 'border-slate-300 bg-slate-50/50 hover:border-blue-400 hover:bg-blue-50/30'
                    }`}
                  >
                    <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-blue-50 text-blue-600 transition group-hover:scale-105">
                      {isProcessing ? (
                        <Loader2 className="h-6 w-6 animate-spin" />
                      ) : (
                        <UploadCloud className="h-6 w-6" />
                      )}
                    </div>

                    <p className="text-sm font-semibold text-slate-800">
                      {isProcessing
                        ? 'Processing passport document(s)...'
                        : 'Drag & drop passport PDF or image files here'}
                    </p>
                    <p className="mt-1 text-xs text-slate-500">
                      or{' '}
                      <span className="font-semibold text-blue-600 underline decoration-blue-300 underline-offset-2">
                        Browse files
                      </span>{' '}
                      from your computer (multiple files supported)
                    </p>

                    <div className="mt-4 flex flex-wrap justify-center gap-1.5">
                      {SUPPORTED_BADGES.map((fmt) => (
                        <span
                          key={fmt}
                          className="rounded-md border border-slate-200 bg-white px-2 py-0.5 text-[11px] font-medium text-slate-600"
                        >
                          {fmt}
                        </span>
                      ))}
                    </div>
                  </div>
                </>
              )}

          {/* Queued Passports Strip when > 1 item in queue */}
          {queue.length > 1 && (
            <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-slate-100 pt-4">
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600">
                <Layers className="h-3.5 w-3.5 text-blue-600" />
                Pending Review ({queue.length}):
              </span>
              {queue.map((item, idx) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveId(item.id)}
                  className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-medium transition ${
                    item.id === activeId
                      ? 'border-blue-500 bg-blue-50 text-blue-700'
                      : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  <FileUp className="h-3 w-3" />
                  <span className="max-w-[160px] truncate">
                    #{idx + 1} {item.filename}
                  </span>
                </button>
              ))}
            </div>
          )}
        </section>

        {/* Post-Confirm Prompt: Add Family Members or Skip */}
        {familyPromptRecord && !activeItem && (
          <div className="rounded-2xl border border-blue-200 bg-blue-50/80 p-5 shadow-sm">
            <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  Passport Saved — Add Family Members?
                </h3>
                <p className="mt-1 text-xs text-slate-600">
                  Set{' '}
                  <span className="font-semibold text-slate-900">
                    {familyPromptRecord.first_name} {familyPromptRecord.last_name}
                  </span>{' '}
                  as the Family Head to match and store family members&apos; passports, or skip to view Stored Data.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => {
                    setFamilyPromptRecord(null)
                    setFamilyMode(false)
                    setFamilyHead(null)
                    setActiveTab('stored')
                  }}
                  className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Skip
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setFamilyHead(familyPromptRecord)
                    setFamilyMode(true)
                    const headId = familyPromptRecord.id
                    setConfirmedRecords((prev) =>
                      prev.map((r) =>
                        r.id === headId
                          ? { ...r, familyRole: 'Head' }
                          : r
                      )
                    )
                    if (isSupabaseConfigured) {
                      updatePassportRecord(headId, { familyRole: 'Head' }).catch((err) => {
                        console.error('Failed to update family role in Supabase:', err)
                      })
                    }
                    setFamilyPromptRecord(null)
                    fileInputRef.current?.click()
                  }}
                  className="rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white shadow-xs hover:bg-blue-700"
                >
                  + Add Family Members
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Active Scanner & Auto-Fill Form Section */}
        {activeItem && (
          <ScanPassportModal
            activeItem={activeItem}
            countries={countries}
            allRecords={confirmedRecords}
            isProcessing={isProcessing}
            familyHead={familyMode ? familyHead : null}
            familyMatch={
              familyMode && familyHead
                ? checkFamilyMatch(activeItem.fields, familyHead)
                : null
            }
            onFieldChange={handleFieldChange}
            onToggleVerify={handleToggleVerify}
            onVerifyAll={handleVerifyAll}
            onReset={handleReset}
            onConfirm={handleConfirm}
            onClose={handleCloseScanner}
            onToggleEnhance={() =>
              rescanActiveItem({ enhance: !activeItem.enhance })
            }
            onSelectPage={(nextIdx) =>
              rescanActiveItem({ pageIndex: nextIdx, rotation: 0 })
            }
            onRescan={() => rescanActiveItem()}
          />
        )}
          </>
        )}

          {/* Customer Data List & Export Page */}
          {activeTab === 'customers' && (
            <ExportSection
              isSuperAdmin={isSuperAdmin}
              records={confirmedRecords}
              travelEvents={travelEvents}
              visaRecords={visaRecords}
              hotelEvents={hotelEvents}
              onViewHotel={() => setActiveTab('hotel')}
              initialSearchQuery={customerSearchTarget.query}
              initialExpandedCustomerId={customerSearchTarget.customerId}
              searchTriggerKey={customerSearchTarget.ts}
              isDownloading={isDownloading}
              copiedId={copiedId}
              onCopyOne={handleCopyOne}
              onCopyAllMain={handleCopyAllMain}
              onDownloadExcel={handleDownloadExcel}
              onScanNew={() => {
                setEditingCustomerRecord(null)
                setNewCustomerFamilyHead(null)
                setActiveTab('new_customer')
              }}
              onViewTravel={(ev) => {
                setInitialViewingTravel(ev)
                setActiveTab('plan')
              }}
              onViewVisa={(v) => {
                setInitialViewingVisa(v)
                setVisaStatusFilter('ALL')
                setActiveTab('visa')
              }}
              onAttachPassportMedia={async (recId, dataUrl, kind = 'passport', fileName = '') => {
                setConfirmedRecords((prev) =>
                  prev.map((r) => {
                    if (r.id !== recId) return r
                    return kind === 'photo'
                      ? { ...r, passport_photo: dataUrl, ...(fileName ? { photo_name: fileName } : {}) }
                      : { ...r, passport_preview: dataUrl, ...(fileName ? { passport_doc_name: fileName } : {}) }
                  })
                )
                if (isSupabaseConfigured) {
                  try {
                    const patch =
                      kind === 'photo'
                        ? { passport_photo: dataUrl }
                        : { passport_preview: dataUrl }
                    await updatePassportRecord(recId, patch)
                    showToast(
                      kind === 'photo'
                        ? 'Person photo saved to database.'
                        : 'Passport document saved to database.'
                    )
                  } catch (err) {
                    console.error('Failed to save media to Supabase:', err)
                    showToast('Saved locally, but failed to save to database.', 'error')
                  }
                } else {
                  showToast(kind === 'photo' ? 'Person photo saved.' : 'Passport document attached.')
                }
              }}
              onLoadRecordMedia={async (recId) => {
                const media = await fetchPassportRecordMedia(recId)
                if (media.passport_photo || media.passport_preview) {
                  setConfirmedRecords((prev) =>
                    prev.map((r) =>
                      r.id === recId
                        ? {
                            ...r,
                            passport_photo: r.passport_photo || media.passport_photo,
                            passport_preview: r.passport_preview || media.passport_preview,
                          }
                        : r
                    )
                  )
                }
                return media
              }}
              onAddFamilyMember={(headRec) => {
                const headName = [headRec.first_name, headRec.last_name]
                  .filter(Boolean)
                  .join(' ')
                  .trim()
                setEditingCustomerRecord(null)
                setNewCustomerFamilyHead({
                  id: headRec.id,
                  name: headName,
                })
                setActiveTab('new_customer')
                window.scrollTo({ top: 0, behavior: 'smooth' })
                showToast(`Adding family member under ${headName}.`)
              }}
              onMoveToFamily={(targetRec, newHeadId) => {
                const headRec = newHeadId
                  ? confirmedRecords.find((r) => r.id === newHeadId)
                  : null
                const headName = headRec
                  ? [headRec.first_name, headRec.last_name].filter(Boolean).join(' ').trim()
                  : [targetRec.first_name, targetRec.last_name].filter(Boolean).join(' ').trim()
                const patch = headRec
                  ? {
                      familyRole: 'Member',
                      familyHeadId: headRec.id,
                      familyHeadName: headName,
                    }
                  : {
                      familyRole: 'Head',
                      familyHeadId: targetRec.id,
                      familyHeadName: headName,
                    }
                setConfirmedRecords((prev) =>
                  prev.map((r) => (r.id === targetRec.id ? { ...r, ...patch } : r))
                )
                if (isSupabaseConfigured) {
                  updatePassportRecord(targetRec.id, patch).catch((err) => {
                    console.error('Failed to move customer family in Supabase:', err)
                    showToast('Updated locally, but failed to sync to Supabase.', 'error')
                  })
                }
                showToast(
                  headRec
                    ? `Moved under ${headName}.`
                    : 'Updated to standalone Family Head.'
                )
              }}
              onEditRecord={handleEditRecord}
              onDeleteRecord={
                isSuperAdmin
                  ? (id) => {
                      const target = confirmedRecords.find((r) => r.id === id)
                      const label = target
                        ? [target.title, target.first_name, target.last_name].filter(Boolean).join(' ')
                        : 'Customer record'
                      requestDeleteConfirmation(
                        'Delete Customer Record',
                        `${label}${target?.passport_number ? ` (${target.passport_number})` : ''}`,
                        () => {
                          setConfirmedRecords((prev) => prev.filter((r) => r.id !== id))
                          if (isSupabaseConfigured) {
                            deletePassportRecord(id).catch((err) => {
                              console.error('Failed to delete record from Supabase:', err)
                              showToast('Deleted locally, but failed to delete from Supabase.', 'error')
                            })
                          }
                          recordActivityLog(
                            'Customers',
                            'Deleted Customer',
                            `${label}${target?.passport_number ? ` (${target.passport_number})` : ''}`
                          )
                          showToast('Customer record deleted.')
                        }
                      )
                    }
                  : undefined
              }
              onClearAll={
                isSuperAdmin
                  ? () => {
                      requestDeleteConfirmation(
                        'Clear All Customer Records',
                        `All ${confirmedRecords.length} stored customer passport record(s) will be permanently deleted.`,
                        () => {
                          setConfirmedRecords([])
                          if (isSupabaseConfigured) {
                            clearAllPassportRecords().catch((err) => {
                              console.error('Failed to clear records from Supabase:', err)
                              showToast('Cleared locally, but failed to clear Supabase.', 'error')
                            })
                          }
                          showToast('All customer records cleared.')
                        }
                      )
                    }
                  : undefined
              }
            />
          )}

          {/* Travel Desk Daily Motivation & Agenda Footer removed */}
        </main>
      </div>

      {/* Two-Step Double Confirmation Delete Modal */}
      {deleteConfirm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-[1px]">
          <div className="w-full max-w-md rounded-2xl border border-red-200 bg-white p-5 shadow-xl">
            <div className="mb-3 flex items-start justify-between gap-2 border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2.5">
                <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-red-100 text-red-600">
                  <AlertTriangle className="h-4 w-4" />
                </div>
                <div>
                  <h2 className="text-sm font-extrabold text-slate-900">
                    {deleteConfirm.title}
                  </h2>
                  <p className="text-[11px] font-semibold text-red-600">
                    Step {deleteConfirm.step} of 2 — Double Confirmation
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setDeleteConfirm(null)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2.5 text-xs font-medium text-slate-800">
              {deleteConfirm.description}
            </div>

            {deleteConfirm.step === 1 ? (
              <>
                <p className="mt-3 text-xs text-slate-600">
                  This action cannot be undone. Click <strong>Continue</strong> to proceed to final verification.
                </p>
                <div className="mt-5 flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setDeleteConfirm(null)}
                    className="rounded-lg border border-slate-200 px-3.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setDeleteConfirm((prev) => (prev ? { ...prev, step: 2 } : null))
                    }
                    className="rounded-lg bg-amber-600 px-4 py-1.5 text-xs font-bold text-white hover:bg-amber-700"
                  >
                    Continue to Step 2 →
                  </button>
                </div>
              </>
            ) : (
              <>
                <p className="mt-3 text-xs text-slate-600">
                  Type <strong className="font-mono text-red-700">DELETE</strong> below to confirm permanent deletion:
                </p>
                <input
                  type="text"
                  autoFocus
                  value={deleteConfirm.confirmText}
                  onChange={(e) =>
                    setDeleteConfirm((prev) =>
                      prev ? { ...prev, confirmText: e.target.value } : null
                    )
                  }
                  placeholder="Type DELETE"
                  className="mt-2 w-full rounded-lg border border-red-300 px-3 py-2 font-mono text-xs text-slate-900 outline-none focus:border-red-500"
                />
                <div className="mt-5 flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setDeleteConfirm(null)}
                    className="rounded-lg border border-slate-200 px-3.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    disabled={deleteConfirm.confirmText.trim().toUpperCase() !== 'DELETE'}
                    onClick={() => {
                      const fn = deleteConfirm.onConfirm
                      setDeleteConfirm(null)
                      fn?.()
                    }}
                    className="rounded-lg bg-red-600 px-4 py-1.5 text-xs font-bold text-white transition hover:bg-red-700 disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    Confirm Permanent Delete
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* Duplicate Passport Reminder Modal */}
      {duplicatePrompt && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4 backdrop-blur-[1px]">
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-5 shadow-xl">
            <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-3">
              <div>
                <h3 className="text-sm font-extrabold text-slate-900">
                  Duplicate Passport Found
                </h3>
                <p className="mt-0.5 text-xs text-slate-500">
                  This customer/passport already exists in Customers. Choose whether to keep the old passport or delete it and save the new one.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setDuplicatePrompt(null)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-3 space-y-2 text-xs">
              <div className="rounded-lg border border-amber-200 bg-amber-50/70 p-2.5">
                <p className="font-bold text-amber-900">Existing (Old) Passport</p>
                <p className="mt-0.5 font-semibold text-slate-800">
                  {[duplicatePrompt.existing.title, duplicatePrompt.existing.first_name, duplicatePrompt.existing.last_name]
                    .filter(Boolean)
                    .join(' ')}{' '}
                  • {duplicatePrompt.existing.passport_number || 'No PP'}
                </p>
                <p className="text-[11px] text-slate-500">
                  DOB: {duplicatePrompt.existing.date_of_birth || '—'} • Exp:{' '}
                  {duplicatePrompt.existing.expiry_date || '—'}
                </p>
              </div>
              <div className="rounded-lg border border-blue-200 bg-blue-50/70 p-2.5">
                <p className="font-bold text-blue-900">New Passport to Save</p>
                <p className="mt-0.5 font-semibold text-slate-800">
                  {[duplicatePrompt.payload.title, duplicatePrompt.payload.first_name, duplicatePrompt.payload.last_name]
                    .filter(Boolean)
                    .join(' ')}{' '}
                  • {duplicatePrompt.payload.passport_number || 'No PP'}
                </p>
                <p className="text-[11px] text-slate-500">
                  DOB: {duplicatePrompt.payload.date_of_birth || '—'} • Exp:{' '}
                  {duplicatePrompt.payload.expiry_date || '—'}
                </p>
              </div>
            </div>

            <div className="mt-4 flex flex-wrap justify-end gap-2">
              <button
                type="button"
                onClick={() => setDuplicatePrompt(null)}
                className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  const { payload, remaining } = duplicatePrompt
                  setDuplicatePrompt(null)
                  commitConfirmedRecord(payload, remaining, null)
                }}
                className="rounded-lg border border-blue-200 bg-blue-50 px-3 py-1.5 text-xs font-semibold text-[#2474E5] hover:bg-blue-100"
              >
                Keep Both
              </button>
              <button
                type="button"
                onClick={() => {
                  const { existing, payload, remaining } = duplicatePrompt
                  setDuplicatePrompt(null)
                  commitConfirmedRecord(payload, remaining, existing.id)
                }}
                className="rounded-lg bg-red-600 px-3.5 py-1.5 text-xs font-bold text-white hover:bg-red-700"
              >
                Delete Old &amp; Save New
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Leave Request & Permission Modal */}
      {isLeaveModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-[2px]">
          <div className="flex h-[84vh] max-h-[680px] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-2xl">
            <div className="flex items-center justify-between bg-[#0F172A] px-5 py-3.5 text-white">
              <div className="flex items-center gap-2.5">
                <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#2474E5]/20 text-sky-300">
                  <CalendarClock className="h-4 w-4" />
                </div>
                <div>
                  <h2 className="text-sm font-bold tracking-tight text-white">
                    Leave Tracker
                  </h2>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsLeaveModalOpen(false)}
                className="rounded-lg p-1.5 text-slate-300 transition hover:bg-white/10 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex flex-1 flex-col gap-4 overflow-y-auto p-5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
              {(() => {
                const stats = !isSuperAdmin
                  ? getMonthlyLeaveStats(normalizedUserEmail || userEmail, leaveDraft.date)
                  : null
                const monthLabel = stats
                  ? new Date(`${stats.monthKey}-01T00:00:00`).toLocaleString('en-US', {
                      month: 'long',
                      year: 'numeric',
                    })
                  : ''
                return (
                  <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                    <div className="flex flex-col justify-between rounded-xl border border-slate-200/90 bg-slate-50/70 px-3.5 py-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate text-[11px] font-bold uppercase tracking-wider text-slate-500">
                          Leave Allowance
                        </span>
                        {stats ? (
                          <span
                            className={`shrink-0 whitespace-nowrap rounded-full px-2 py-0.5 text-[10px] font-bold ${
                              stats.leavesUsed >= 1
                                ? 'bg-red-100 text-red-700'
                                : 'bg-emerald-100 text-emerald-700'
                            }`}
                          >
                            {stats.leavesUsed} / 1 Day
                          </span>
                        ) : (
                          <span className="shrink-0 whitespace-nowrap rounded-full bg-blue-100 px-2 py-0.5 text-[10px] font-bold text-[#1D63C8]">
                            1 Day / Month
                          </span>
                        )}
                      </div>
                      <p className="mt-1.5 whitespace-nowrap text-[11px] text-slate-600">
                        {stats ? `${monthLabel} • ` : ''}More than 1 day ={' '}
                        <span className="font-bold text-red-600">LOP</span>
                      </p>
                    </div>

                    <div className="flex flex-col justify-between rounded-xl border border-slate-200/90 bg-slate-50/70 px-3.5 py-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate text-[11px] font-bold uppercase tracking-wider text-slate-500">
                          Permission Allowance
                        </span>
                        {stats ? (
                          <span
                            className={`shrink-0 whitespace-nowrap rounded-full px-2 py-0.5 text-[10px] font-bold ${
                              stats.permissionHoursUsed >= 2
                                ? 'bg-amber-100 text-amber-800'
                                : 'bg-emerald-100 text-emerald-700'
                            }`}
                          >
                            {stats.permissionHoursUsed} / 2 Hrs
                          </span>
                        ) : (
                          <span className="shrink-0 whitespace-nowrap rounded-full bg-blue-100 px-2 py-0.5 text-[10px] font-bold text-[#1D63C8]">
                            2 Hrs / Month
                          </span>
                        )}
                      </div>
                      <p className="mt-1.5 whitespace-nowrap text-[11px] text-slate-600">
                        {stats ? `${monthLabel} • ` : ''}Over 2 hrs ={' '}
                        <span className="font-bold text-amber-700">Half Day Leave</span>
                      </p>
                    </div>
                  </div>
                )
              })()}

            {!isSuperAdmin && (
              <form
                onSubmit={async (e) => {
                  e.preventDefault()
                  if (!leaveDraft.date.trim() || !leaveDraft.reason.trim()) return
                  setIsSavingLeave(true)
                  try {
                    const submitterEmail = normalizedUserEmail || userEmail
                    const parsedTime =
                      leaveDraft.type === 'Permission'
                        ? parsePermissionTimeWindow(leaveDraft.timeRange)
                        : null
                    if (leaveDraft.type === 'Permission' && !parsedTime?.valid) {
                      showToast(
                        'Please enter a valid time window like 10:00 AM - 7:00 PM.',
                        'error'
                      )
                      setIsSavingLeave(false)
                      return
                    }
                    const effectiveHours =
                      leaveDraft.type === 'Permission' ? parsedTime.hours : 0
                    const ruleTag = computeLeaveRuleTag(
                      submitterEmail,
                      leaveDraft.type,
                      leaveDraft.date.trim(),
                      effectiveHours
                    )
                    const entry = {
                      id: `lr-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
                      type: leaveDraft.type,
                      date: leaveDraft.date.trim(),
                      durationHours:
                        leaveDraft.type === 'Permission' ? effectiveHours : undefined,
                      timeRange:
                        leaveDraft.type === 'Permission' ? parsedTime.formatted : '',
                      rule_tag: ruleTag,
                      reason: leaveDraft.reason.trim(),
                      user_email: submitterEmail,
                      user_name: displayUserName || userName || submitterEmail,
                      status: 'pending',
                      created_at: new Date().toISOString(),
                    }
                    const nextList = [entry, ...leaveRequests]
                    setLeaveRequests(nextList)
                    await upsertAppSetting('leave_requests', nextList)
                    recordActivityLog(
                      'Attendance',
                      `Submitted ${entry.type}`,
                      `${entry.date}${entry.timeRange ? ` (${entry.timeRange})` : ''}${ruleTag ? ` [${ruleTag}]` : ''} — ${entry.reason}`
                    )
                    apiFetch('/api/notifications/broadcast', {
                      method: 'POST',
                      headers: { 'Content-Type': 'application/json' },
                      body: JSON.stringify({ type: 'leave_created' }),
                    }).catch(() => {})
                    setLeaveDraft({
                      type: 'Leave Request',
                      date: '',
                      durationHours: '0',
                      timeRange: '',
                      reason: '',
                    })
                    showToast(
                      ruleTag
                        ? `${entry.type} submitted (${ruleTag}) for Admin approval.`
                        : `${entry.type} submitted for Admin approval.`
                    )
                  } catch (err) {
                    showToast(err?.message || 'Failed to submit request.', 'error')
                  } finally {
                    setIsSavingLeave(false)
                  }
                }}
                className="space-y-3 rounded-xl border border-slate-200 bg-white p-4 shadow-2xs"
              >
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <div>
                    <span className="block text-xs font-semibold text-slate-700">
                      Request Type
                    </span>
                    <div className="mt-1 grid h-[36px] grid-cols-2 rounded-lg border border-slate-200 bg-slate-100 p-0.5">
                      {['Leave Request', 'Permission'].map((opt) => (
                        <button
                          key={opt}
                          type="button"
                          onClick={() =>
                            setLeaveDraft((prev) => ({ ...prev, type: opt }))
                          }
                          className={`rounded-md text-[11px] font-bold outline-none transition ${
                            leaveDraft.type === opt
                              ? 'bg-[#2474E5] text-white shadow-2xs'
                              : 'text-slate-600 hover:text-slate-900'
                          }`}
                        >
                          {opt === 'Leave Request' ? 'Leave' : 'Permission'}
                        </button>
                      ))}
                    </div>
                  </div>
                  <label className="block text-xs font-semibold text-slate-700">
                    Date
                    <input
                      type="date"
                      required
                      value={leaveDraft.date}
                      onChange={(e) =>
                        setLeaveDraft((prev) => ({ ...prev, date: e.target.value }))
                      }
                      className="mt-1 h-[36px] w-full rounded-lg border border-slate-300 bg-white px-3 text-xs text-slate-900 outline-none focus:border-[#2474E5]"
                    />
                  </label>
                  {(() => {
                    const isPerm = leaveDraft.type === 'Permission'
                    const parsed = isPerm
                      ? parsePermissionTimeWindow(leaveDraft.timeRange)
                      : { valid: false, hours: 0 }
                    return (
                      <div>
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-semibold text-slate-700">
                            Time Window
                          </span>
                          {isPerm && parsed.valid && (
                            <span className="rounded-full bg-blue-50 px-2 py-0.5 text-[10px] font-bold text-[#1D63C8]">
                              {parsed.hours} {parsed.hours === 1 ? 'hr' : 'hrs'}
                            </span>
                          )}
                        </div>
                        <input
                          type="text"
                          required={isPerm}
                          disabled={!isPerm}
                          value={isPerm ? leaveDraft.timeRange : ''}
                          onChange={(e) => {
                            const formattedVal = autoFormatPermissionInput(
                              e.target.value,
                              leaveDraft.timeRange
                            )
                            const res = parsePermissionTimeWindow(formattedVal)
                            setLeaveDraft((prev) => ({
                              ...prev,
                              timeRange: formattedVal,
                              durationHours: res.valid ? String(res.hours) : '0',
                            }))
                          }}
                          onBlur={() => {
                            if (!isPerm) return
                            const res = parsePermissionTimeWindow(leaveDraft.timeRange)
                            if (res.valid) {
                              setLeaveDraft((prev) => ({
                                ...prev,
                                timeRange: res.formatted,
                                durationHours: String(res.hours),
                              }))
                            }
                          }}
                          placeholder={isPerm ? '10:00 AM - 7:00 PM' : 'Full Day'}
                          className={`mt-1 h-[36px] w-full rounded-lg border px-3 text-xs font-medium outline-none ${
                            isPerm
                              ? 'border-slate-300 bg-white uppercase text-slate-900 focus:border-[#2474E5]'
                              : 'cursor-not-allowed border-slate-200 bg-slate-100 text-slate-400'
                          }`}
                        />
                      </div>
                    )
                  })()}
                </div>
                {(() => {
                  const previewRule = computeLeaveRuleTag(
                    normalizedUserEmail || userEmail,
                    leaveDraft.type,
                    leaveDraft.date,
                    leaveDraft.durationHours
                  )
                  if (!previewRule) return null
                  return (
                    <div
                      className={`rounded-lg px-3 py-2 text-[11px] font-semibold ${
                        previewRule === 'LOP'
                          ? 'border border-red-200 bg-red-50 text-red-700'
                          : 'border border-amber-200 bg-amber-50 text-amber-800'
                      }`}
                    >
                      {previewRule === 'LOP'
                        ? 'Note: You have already used your 1 monthly Leave. This request will be marked as LOP (Loss of Pay).'
                        : 'Note: This exceeds the 2 hrs/month Permission limit and will be marked as Half Day Leave.'}
                    </div>
                  )
                })()}
                <label className="block text-xs font-semibold text-slate-700">
                  Reason
                  <textarea
                    rows={2}
                    required
                    value={leaveDraft.reason}
                    onChange={(e) =>
                      setLeaveDraft((prev) => ({ ...prev, reason: e.target.value }))
                    }
                    placeholder="Enter reason for leave or permission..."
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-900 outline-none focus:border-[#2474E5]"
                  />
                </label>
                <div className="flex justify-end">
                  <button
                    type="submit"
                    disabled={isSavingLeave}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#2474E5] px-4 py-1.5 text-xs font-bold text-white hover:bg-[#1D63C8] disabled:opacity-60"
                  >
                    {isSavingLeave && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                    <span>Submit Request</span>
                  </button>
                </div>
              </form>
            )}

            <div className="space-y-2">
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-600">
                {isSuperAdmin ? 'Staff Leave & Permission Requests' : 'My Requests'}
              </h3>
              {leaveRequests
                .filter((r) => isSuperAdmin || r.user_email === (normalizedUserEmail || userEmail))
                .map((req) => (
                  <div
                    key={req.id}
                    className="rounded-xl border border-slate-200 bg-slate-50/50 p-3 text-xs"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <p className="font-bold text-slate-900">
                            {req.type} •{' '}
                            {String(req.date || '').replace(/^(\d{4})-(\d{2})-(\d{2})$/, '$3-$2-$1')}
                            {req.timeRange ? ` (${req.timeRange})` : ''}
                          </p>
                          {req.rule_tag && (
                            <span
                              className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${
                                req.rule_tag === 'LOP'
                                  ? 'bg-red-100 text-red-700'
                                  : 'bg-amber-100 text-amber-800'
                              }`}
                            >
                              {req.rule_tag}
                            </span>
                          )}
                        </div>
                        {isSuperAdmin && (
                          <p className="text-[11px] font-medium text-slate-600">
                            {req.user_name}
                          </p>
                        )}
                        <p className="mt-1 text-slate-600">{req.reason}</p>
                      </div>
                      <span
                        className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${
                          req.status === 'approved'
                            ? 'bg-emerald-100 text-emerald-800'
                            : req.status === 'rejected'
                              ? 'bg-red-100 text-red-700'
                              : 'bg-amber-100 text-amber-800'
                        }`}
                      >
                        {req.status}
                      </span>
                    </div>
                    {isSuperAdmin && (
                      <div className="mt-2.5 flex flex-wrap items-center gap-2">
                        {req.status === 'pending' && (
                          <>
                            <button
                              type="button"
                              onClick={async () => {
                                const nextList = leaveRequests.map((r) =>
                                  r.id === req.id
                                    ? {
                                        ...r,
                                        status: 'approved',
                                        reviewed_at: new Date().toISOString(),
                                      }
                                    : r
                                )
                                setLeaveRequests(nextList)
                                await upsertAppSetting('leave_requests', nextList).catch(() => {})
                                recordActivityLog(
                                  'Attendance',
                                  `Approved ${req.type}`,
                                  `${req.user_name} • ${req.date}`
                                )
                                apiFetch('/api/notifications/broadcast', {
                                  method: 'POST',
                                  headers: { 'Content-Type': 'application/json' },
                                  body: JSON.stringify({ type: 'leave_updated' }),
                                }).catch(() => {})
                                showToast(`Approved ${req.type} for ${req.user_name}.`)
                              }}
                              className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-emerald-700"
                            >
                              <Check className="h-3 w-3" />
                              <span>Approve</span>
                            </button>
                            <button
                              type="button"
                              onClick={async () => {
                                const nextList = leaveRequests.map((r) =>
                                  r.id === req.id
                                    ? {
                                        ...r,
                                        status: 'rejected',
                                        reviewed_at: new Date().toISOString(),
                                      }
                                    : r
                                )
                                setLeaveRequests(nextList)
                                await upsertAppSetting('leave_requests', nextList).catch(() => {})
                                recordActivityLog(
                                  'Attendance',
                                  `Rejected ${req.type}`,
                                  `${req.user_name} • ${req.date}`
                                )
                                apiFetch('/api/notifications/broadcast', {
                                  method: 'POST',
                                  headers: { 'Content-Type': 'application/json' },
                                  body: JSON.stringify({ type: 'leave_updated' }),
                                }).catch(() => {})
                                showToast(`Rejected ${req.type} for ${req.user_name}.`)
                              }}
                              className="inline-flex items-center gap-1 rounded-lg bg-red-600 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-red-700"
                            >
                              <X className="h-3 w-3" />
                              <span>Reject</span>
                            </button>
                          </>
                        )}
                        <button
                          type="button"
                          onClick={async () => {
                            const nextList = leaveRequests.filter((r) => r.id !== req.id)
                            setLeaveRequests(nextList)
                            await upsertAppSetting('leave_requests', nextList).catch(() => {})
                            apiFetch('/api/notifications/broadcast', {
                              method: 'POST',
                              headers: { 'Content-Type': 'application/json' },
                              body: JSON.stringify({ type: 'leave_updated' }),
                            }).catch(() => {})
                            showToast('Request removed.')
                          }}
                          className="ml-auto inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-600 hover:border-red-200 hover:bg-red-50 hover:text-red-600"
                        >
                          <Trash2 className="h-3 w-3" />
                          <span>Remove</span>
                        </button>
                      </div>
                    )}
                  </div>
                ))}
              {leaveRequests.filter(
                (r) => isSuperAdmin || r.user_email === (normalizedUserEmail || userEmail)
              ).length === 0 && (
                <p className="rounded-xl border border-dashed border-slate-200 py-6 text-center text-xs text-slate-400">
                  No leave or permission requests yet.
                </p>
              )}
            </div>
            </div>
          </div>
        </div>
      )}

      {/* Company Profile & User Management Modal */}
      {isProfileModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4 backdrop-blur-[1px]">
          <div
            className={`max-h-[90vh] w-full overflow-y-auto rounded-2xl border border-slate-200 bg-white p-5 shadow-xl transition-all ${
              profileModalTab === 'users' || profileModalTab === 'user' ? 'max-w-2xl' : 'max-w-md'
            }`}
          >
            <div className="mb-3 flex items-center justify-between border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2">
                <Building2 className="h-4 w-4 text-slate-700" />
                <h2 className="text-sm font-extrabold text-slate-900">Company Profile</h2>
              </div>
              <button
                type="button"
                onClick={() => setIsProfileModalOpen(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {profileModalTab === 'company' ? (
              <>
                <div className="space-y-4">
                  <div className="flex items-center gap-3 rounded-xl border border-slate-200 bg-slate-50 p-3">
                    <img
                      src={profileDraft.logoUrl || '/gowithus-logo.png'}
                      alt="Preview"
                      className="h-12 w-12 rounded-lg border border-slate-200 bg-white object-contain p-1"
                    />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-bold text-slate-900">
                        {profileDraft.companyName || 'Company Name'}
                      </p>
                      {(profileDraft.mobile || profileDraft.address) && (
                        <p className="truncate text-xs text-slate-500">
                          {[profileDraft.mobile, profileDraft.address].filter(Boolean).join(' • ')}
                        </p>
                      )}
                    </div>
                  </div>

                  <label className="block text-xs font-semibold text-slate-700">
                    Company Name
                    <input
                      type="text"
                      value={profileDraft.companyName}
                      onChange={(e) =>
                        setProfileDraft((prev) => ({ ...prev, companyName: e.target.value }))
                      }
                      placeholder="Enter company name"
                      className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 outline-none focus:border-slate-500"
                    />
                  </label>

                  <label className="block text-xs font-semibold text-slate-700">
                    Mobile Number
                    <input
                      type="tel"
                      value={profileDraft.mobile || ''}
                      onChange={(e) =>
                        setProfileDraft((prev) => ({ ...prev, mobile: e.target.value }))
                      }
                      placeholder="Enter company mobile number"
                      className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 outline-none focus:border-slate-500"
                    />
                  </label>

                  <label className="block text-xs font-semibold text-slate-700">
                    Address
                    <textarea
                      rows={2}
                      value={profileDraft.address || ''}
                      onChange={(e) =>
                        setProfileDraft((prev) => ({ ...prev, address: e.target.value }))
                      }
                      placeholder="Enter company address"
                      className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 outline-none focus:border-slate-500"
                    />
                  </label>

                  <div>
                    <span className="block text-xs font-semibold text-slate-700">Company Logo</span>
                    <div className="mt-1.5 flex items-center gap-2">
                      <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50">
                        <UploadCloud className="h-3.5 w-3.5" />
                        <span>Upload Logo</span>
                        <input
                          type="file"
                          accept="image/*"
                          className="hidden"
                          onChange={(e) => {
                            const file = e.target.files?.[0]
                            if (!file) return
                            const reader = new FileReader()
                            reader.onload = () => {
                              if (typeof reader.result === 'string') {
                                setProfileDraft((prev) => ({ ...prev, logoUrl: reader.result }))
                              }
                            }
                            reader.readAsDataURL(file)
                          }}
                        />
                      </label>
                    </div>
                  </div>
                </div>

                <div className="mt-5 flex justify-end gap-2 border-t border-slate-100 pt-3">
                  <button
                    type="button"
                    onClick={() => setIsProfileModalOpen(false)}
                    className="rounded-lg border border-slate-200 px-3.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const cleaned = {
                        companyName: (profileDraft.companyName || '').trim() || DEFAULT_COMPANY_PROFILE.companyName,
                        shortName: (profileDraft.shortName || '').trim() || DEFAULT_COMPANY_PROFILE.shortName,
                        mobile: (profileDraft.mobile || '').trim(),
                        address: (profileDraft.address || '').trim(),
                        logoUrl: profileDraft.logoUrl || DEFAULT_COMPANY_PROFILE.logoUrl,
                      }
                      setCompanyProfile(cleaned)
                  upsertAppSetting('company_profile', cleaned).catch(() => {})
                      localStorage.setItem(COMPANY_PROFILE_KEY, JSON.stringify(cleaned))
                      document.title = `${cleaned.companyName} — Travel Operations`
                      setIsProfileModalOpen(false)
                      showToast('Company profile updated!', 'success')
                    }}
                    className="rounded-lg bg-slate-900 px-4 py-1.5 text-xs font-bold text-white hover:bg-slate-800"
                  >
                    Save Profile
                  </button>
                </div>
              </>
            ) : profileModalTab === 'users' ? (
              <div className="space-y-3">

                {userEditFeedback && (
                  <p
                    className={`rounded-lg px-3 py-2 text-xs font-medium ${
                      userEditFeedback.type === 'success'
                        ? 'bg-emerald-50 text-emerald-800'
                        : 'bg-red-50 text-red-700'
                    }`}
                  >
                    {userEditFeedback.text}
                  </p>
                )}

                {isLoadingUsers && teamUsers.length === 0 ? (
                  <div className="flex items-center justify-center gap-2 py-8 text-xs text-slate-500">
                    <Loader2 className="h-4 w-4 animate-spin text-[#2474E5]" />
                    <span>Loading team users...</span>
                  </div>
                ) : teamUsers.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-slate-200 py-8 text-center text-xs text-slate-500">
                    No team users yet. Click <strong>+ Add User</strong> to add one.
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    {teamUsers.map((u) => {
                      const isEditing = editingUserEmail === u.email && editUserDraft
                      const isRootAdmin = SUPER_ADMIN_EMAILS.includes(u.email)
                      return (
                        <div
                          key={u.email}
                          className="rounded-xl border border-slate-200 bg-slate-50/60 p-3"
                        >
                          <div className="flex flex-wrap items-start justify-between gap-2">
                            <div className="min-w-0 flex-1">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="text-xs font-bold text-slate-900">
                                  {u.full_name || u.email}
                                </span>
                                <span
                                  className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold ${
                                    u.role === 'super_admin'
                                      ? 'bg-blue-100 text-[#1D63C8]'
                                      : 'bg-slate-200 text-slate-700'
                                  }`}
                                >
                                  <ShieldCheck className="h-3 w-3" />
                                  {u.role === 'super_admin' ? 'Super Admin' : 'Staff'}
                                </span>
                                {u.email === normalizedUserEmail && (
                                  <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-semibold text-emerald-700">
                                    You
                                  </span>
                                )}
                                {u.approved === false && (
                                  <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-800">
                                    Pending Approval
                                  </span>
                                )}
                              </div>
                              <p className="mt-0.5 truncate text-[11px] text-slate-600">
                                {u.email}
                                {u.contact_no ? ` • ${u.contact_no}` : ''}
                              </p>
                            </div>
                            {!isEditing && (
                              <div className="flex shrink-0 items-center gap-1.5">
                                {u.approved === false && (
                                  <button
                                    type="button"
                                    disabled={approvingUserEmail === u.email}
                                    onClick={async () => {
                                      setApprovingUserEmail(u.email)
                                      setUserEditFeedback(null)
                                      try {
                                        const { user: saved, synced } = await updateTeamUserDetails(u.email, {
                                          ...u,
                                          approved: true,
                                        })
                                        setTeamUsersSynced(synced)
                                        setTeamUsers((prev) =>
                                          prev.map((row) => (row.email === u.email ? saved : row))
                                        )
                                        setUserEditFeedback({
                                          type: 'success',
                                          text: `Approved ${saved.full_name || saved.email} to sign in.`,
                                        })
                                      } catch (err) {
                                        setUserEditFeedback({
                                          type: 'error',
                                          text: err?.message || 'Failed to approve user.',
                                        })
                                      } finally {
                                        setApprovingUserEmail('')
                                      }
                                    }}
                                    className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1.5 text-[11px] font-bold text-white hover:bg-emerald-700 disabled:opacity-60"
                                  >
                                    {approvingUserEmail === u.email ? (
                                      <Loader2 className="h-3 w-3 animate-spin" />
                                    ) : (
                                      <CheckCircle2 className="h-3 w-3" />
                                    )}
                                    <span>Approve</span>
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() => {
                                    setUserEditFeedback(null)
                                    setDeletingUserEmail('')
                                    setDeleteConfirmInput('')
                                    setEditingUserEmail(u.email)
                                    setEditUserDraft({
                                      email: u.email,
                                      given_name: u.given_name || '',
                                      surname: u.surname || '',
                                      contact_no: u.contact_no || '',
                                      role: u.role || 'staff',
                                      approved: u.approved !== false,
                                      can_edit_profile: Boolean(u.can_edit_profile),
                                      modules:
                                        u.role === 'super_admin'
                                          ? [...ALL_MODULE_IDS]
                                          : Array.isArray(u.modules)
                                            ? [...u.modules]
                                            : [...ALL_MODULE_IDS],
                                    })
                                  }}
                                  className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 hover:border-[#2474E5] hover:text-[#2474E5]"
                                >
                                  <Pencil className="h-3 w-3" />
                                  <span>Edit</span>
                                </button>
                                {!isRootAdmin && u.email !== normalizedUserEmail && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setUserEditFeedback(null)
                                      setDeletingUserEmail(u.email)
                                      setDeleteConfirmInput('')
                                    }}
                                    className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-red-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-red-600 hover:bg-red-50"
                                    title="Delete user (2-step verification)"
                                  >
                                    <Trash2 className="h-3 w-3" />
                                    <span>Delete</span>
                                  </button>
                                )}
                              </div>
                            )}
                          </div>

                          {deletingUserEmail === u.email && !isEditing && (
                            <div className="mt-3 space-y-2 rounded-lg border border-red-200 bg-red-50/70 p-3">
                              <p className="text-[11px] font-semibold text-red-800">
                                Two-Step Verification: Type{' '}
                                <code className="rounded bg-white px-1 py-0.5 font-mono text-red-700">
                                  DELETE
                                </code>{' '}
                                or{' '}
                                <code className="rounded bg-white px-1 py-0.5 font-mono text-red-700">
                                  {u.email}
                                </code>{' '}
                                to permanently remove this user.
                              </p>
                              <div className="flex flex-wrap items-center gap-2">
                                <input
                                  type="text"
                                  value={deleteConfirmInput}
                                  onChange={(e) => setDeleteConfirmInput(e.target.value)}
                                  placeholder="Type DELETE to confirm"
                                  className="min-w-[180px] flex-1 rounded-lg border border-red-200 bg-white px-2.5 py-1.5 text-xs text-slate-900 outline-none focus:border-red-500"
                                />
                                <button
                                  type="button"
                                  disabled={isDeletingUser}
                                  onClick={() => {
                                    setDeletingUserEmail('')
                                    setDeleteConfirmInput('')
                                  }}
                                  className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                                >
                                  Cancel
                                </button>
                                <button
                                  type="button"
                                  disabled={
                                    isDeletingUser ||
                                    !['DELETE', u.email.toLowerCase()].includes(
                                      deleteConfirmInput.trim().toUpperCase() === 'DELETE'
                                        ? 'DELETE'
                                        : deleteConfirmInput.trim().toLowerCase()
                                    )
                                  }
                                  onClick={async () => {
                                    setIsDeletingUser(true)
                                    setUserEditFeedback(null)
                                    try {
                                      await deleteTeamUser(u.email)
                                      setTeamUsers((prev) =>
                                        prev.filter((item) => item.email !== u.email)
                                      )
                                      setDeletingUserEmail('')
                                      setDeleteConfirmInput('')
                                      setUserEditFeedback({
                                        type: 'success',
                                        text: `Deleted user ${u.email}.`,
                                      })
                                    } catch (err) {
                                      setUserEditFeedback({
                                        type: 'error',
                                        text: err?.message || 'Failed to delete user.',
                                      })
                                    } finally {
                                      setIsDeletingUser(false)
                                    }
                                  }}
                                  className="inline-flex items-center gap-1 rounded-lg bg-red-600 px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-red-700 disabled:cursor-not-allowed disabled:opacity-50"
                                >
                                  {isDeletingUser && <Loader2 className="h-3 w-3 animate-spin" />}
                                  <span>Confirm Delete</span>
                                </button>
                              </div>
                            </div>
                          )}

                          {isEditing && (
                            <div className="mt-3 space-y-3 border-t border-slate-200 pt-3">
                              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                                <label className="block text-[11px] font-semibold text-slate-700">
                                  Given Name
                                  <input
                                    type="text"
                                    value={editUserDraft.given_name}
                                    onChange={(e) =>
                                      setEditUserDraft((prev) => ({
                                        ...prev,
                                        given_name: e.target.value,
                                      }))
                                    }
                                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 outline-none focus:border-[#2474E5]"
                                  />
                                </label>
                                <label className="block text-[11px] font-semibold text-slate-700">
                                  Surname
                                  <input
                                    type="text"
                                    value={editUserDraft.surname}
                                    onChange={(e) =>
                                      setEditUserDraft((prev) => ({
                                        ...prev,
                                        surname: e.target.value,
                                      }))
                                    }
                                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 outline-none focus:border-[#2474E5]"
                                  />
                                </label>
                                <label className="block text-[11px] font-semibold text-slate-700">
                                  Email ID
                                  <input
                                    type="email"
                                    autoComplete="off"
                                    value={editUserDraft.email}
                                    disabled={isRootAdmin}
                                    onChange={(e) =>
                                      setEditUserDraft((prev) => ({
                                        ...prev,
                                        email: e.target.value,
                                      }))
                                    }
                                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 outline-none focus:border-[#2474E5] disabled:bg-slate-100 disabled:text-slate-500"
                                  />
                                </label>
                                <label className="block text-[11px] font-semibold text-slate-700">
                                  Contact No
                                  <input
                                    type="tel"
                                    value={editUserDraft.contact_no}
                                    onChange={(e) =>
                                      setEditUserDraft((prev) => ({
                                        ...prev,
                                        contact_no: e.target.value,
                                      }))
                                    }
                                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 outline-none focus:border-[#2474E5]"
                                  />
                                </label>
                              </div>

                              <label className="block text-[11px] font-semibold text-slate-700">
                                User Permission Role
                                <select
                                  value={editUserDraft.role}
                                  disabled={isRootAdmin}
                                  onChange={(e) => {
                                    const nextRole = e.target.value
                                    setEditUserDraft((prev) => ({
                                      ...prev,
                                      role: nextRole,
                                      modules:
                                        nextRole === 'super_admin'
                                          ? [...ALL_MODULE_IDS]
                                          : prev.modules,
                                    }))
                                  }}
                                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 outline-none focus:border-[#2474E5] disabled:bg-slate-100 disabled:text-slate-500"
                                >
                                  <option value="staff">Staff</option>
                                  <option value="super_admin">Super Admin</option>
                                </select>
                              </label>

                              {editUserDraft.role !== 'super_admin' && (
                                <div className="rounded-lg border border-slate-200 bg-white p-2.5">
                                  <div className="mb-2 flex items-center justify-between">
                                    <span className="text-[11px] font-semibold text-slate-700">
                                      Module Access Permissions
                                    </span>
                                    <div className="flex items-center gap-2 text-[10px] font-semibold">
                                      <button
                                        type="button"
                                        onClick={() =>
                                          setEditUserDraft((prev) => ({
                                            ...prev,
                                            modules: [...ALL_MODULE_IDS],
                                          }))
                                        }
                                        className="text-[#2474E5] hover:underline"
                                      >
                                        Select All
                                      </button>
                                      <span className="text-slate-300">|</span>
                                      <button
                                        type="button"
                                        onClick={() =>
                                          setEditUserDraft((prev) => ({
                                            ...prev,
                                            modules: [],
                                          }))
                                        }
                                        className="text-slate-500 hover:underline"
                                      >
                                        Clear
                                      </button>
                                    </div>
                                  </div>
                                  <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
                                    {APP_MODULES.map((mod) => {
                                      const checked = (editUserDraft.modules || []).includes(mod.id)
                                      return (
                                        <label
                                          key={mod.id}
                                          className="flex cursor-pointer items-center gap-1.5 rounded border border-slate-200 px-2 py-1 text-[11px] text-slate-700 hover:bg-slate-50"
                                        >
                                          <input
                                            type="checkbox"
                                            checked={checked}
                                            onChange={() =>
                                              setEditUserDraft((prev) => {
                                                const cur = prev.modules || []
                                                const next = cur.includes(mod.id)
                                                  ? cur.filter((id) => id !== mod.id)
                                                  : [...cur, mod.id]
                                                return { ...prev, modules: next }
                                              })
                                            }
                                            className="h-3.5 w-3.5 rounded border-slate-300 text-[#2474E5] focus:ring-[#2474E5]"
                                          />
                                          <span className="truncate">{mod.label}</span>
                                        </label>
                                      )
                                    })}
                                  </div>
                                  <label className="mt-2.5 flex cursor-pointer items-center gap-2 border-t border-slate-100 pt-2 text-[11px] font-semibold text-slate-700">
                                    <input
                                      type="checkbox"
                                      checked={Boolean(editUserDraft.can_edit_profile)}
                                      onChange={(e) =>
                                        setEditUserDraft((prev) => ({
                                          ...prev,
                                          can_edit_profile: e.target.checked,
                                        }))
                                      }
                                      className="h-3.5 w-3.5 rounded border-slate-300 text-[#2474E5]"
                                    />
                                    <span>Allow Staff to Edit My Profile Details</span>
                                  </label>
                                </div>
                              )}

                              {!isRootAdmin && (
                                <div className="space-y-1.5">
                                  <label className="flex cursor-pointer items-center gap-2 text-[11px] font-semibold text-slate-700">
                                    <input
                                      type="checkbox"
                                      checked={editUserDraft.approved !== false}
                                      onChange={(e) =>
                                        setEditUserDraft((prev) => ({
                                          ...prev,
                                          approved: e.target.checked,
                                        }))
                                      }
                                      className="h-3.5 w-3.5 rounded border-slate-300 text-[#2474E5] focus:ring-[#2474E5]"
                                    />
                                    <span>Approved to Sign In</span>
                                  </label>
                                  {editUserDraft.role !== 'super_admin' && (
                                    <label className="flex cursor-pointer items-center gap-2 text-[11px] font-semibold text-slate-700">
                                      <input
                                        type="checkbox"
                                        checked={Boolean(editUserDraft.can_edit_profile)}
                                        onChange={(e) =>
                                          setEditUserDraft((prev) => ({
                                            ...prev,
                                            can_edit_profile: e.target.checked,
                                          }))
                                        }
                                        className="h-3.5 w-3.5 rounded border-slate-300 text-[#2474E5] focus:ring-[#2474E5]"
                                      />
                                      <span>Allow Staff to Edit My Profile Details</span>
                                    </label>
                                  )}
                                </div>
                              )}

                              <div className="flex justify-end gap-2 pt-1">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEditingUserEmail('')
                                    setEditUserDraft(null)
                                  }}
                                  className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                                >
                                  Cancel
                                </button>
                                <button
                                  type="button"
                                  disabled={isSavingUserEdit}
                                  onClick={async () => {
                                    setIsSavingUserEdit(true)
                                    setUserEditFeedback(null)
                                    try {
                                      const prevEmail = editingUserEmail
                                      const { user: saved, synced } = await updateTeamUserDetails(prevEmail, {
                                        email: editUserDraft.email,
                                        given_name: editUserDraft.given_name,
                                        surname: editUserDraft.surname,
                                        contact_no: editUserDraft.contact_no,
                                        role: isRootAdmin ? 'super_admin' : editUserDraft.role,
                                        modules: editUserDraft.modules,
                                        can_edit_profile: isRootAdmin ? true : Boolean(editUserDraft.can_edit_profile),
                                        approved: isRootAdmin ? true : editUserDraft.approved !== false,
                                      })
                                      setTeamUsersSynced(synced)
                                      setTeamUsers((prev) =>
                                        prev.map((row) =>
                                          row.email === prevEmail || row.email === saved.email ? saved : row
                                        )
                                      )
                                      setEditingUserEmail('')
                                      setEditUserDraft(null)
                                      setUserEditFeedback({
                                        type: 'success',
                                        text: `Updated details for ${saved.full_name || saved.email}${
                                          synced ? ' (synced).' : ' (saved locally).'
                                        }`,
                                      })
                                    } catch (err) {
                                      setUserEditFeedback({
                                        type: 'error',
                                        text: err?.message || 'Failed to update user permissions.',
                                      })
                                    } finally {
                                      setIsSavingUserEdit(false)
                                    }
                                  }}
                                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#2474E5] px-3.5 py-1.5 text-xs font-bold text-white hover:bg-[#1D63C8] disabled:opacity-60"
                                >
                                  {isSavingUserEdit && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                                  <span>{isSavingUserEdit ? 'Saving...' : 'Save Changes'}</span>
                                </button>
                              </div>
                            </div>
                          )}
                        </div>
                      )
                    })}
                  </div>
                )}

                <div className="mt-4 flex justify-end border-t border-slate-100 pt-3">
                  <button
                    type="button"
                    onClick={() => setIsProfileModalOpen(false)}
                    className="rounded-lg border border-slate-200 px-3.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    Close
                  </button>
                </div>
              </div>
            ) : null}
          </div>
        </div>
      )}

      {isAddUserModalOpen && isSuperAdmin && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs">
          <div className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl">
            <div className="mb-4 flex items-center justify-between border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2">
                <Users className="h-5 w-5 text-[#2474E5]" />
                <h2 className="text-base font-bold text-slate-900">Add New User</h2>
              </div>
              <button
                type="button"
                onClick={() => setIsAddUserModalOpen(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <form
                autoComplete="off"
                onSubmit={async (e) => {
                  e.preventDefault()
                  setNewUserFeedback(null)
                  setIsCreatingUser(true)
                  try {
                    const res = await createTeamUser(newUserForm)
                    await loadTeamUsers()
                    const displayFullName = [newUserForm.givenName, newUserForm.surname]
                      .filter(Boolean)
                      .join(' ')
                      .trim()
                    setNewUserFeedback({
                      type: 'success',
                      text: res?.needsEmailConfirmation
                        ? `User "${displayFullName || newUserForm.email.trim()}" added! Check ${newUserForm.email.trim()} inbox to confirm the email (or disable Confirm Email in Supabase Auth) before signing in.`
                        : `User "${displayFullName || newUserForm.email.trim()}" (${newUserForm.email.trim()}) added!`,
                    })
                    setNewUserForm({
                      userName: '',
                      email: '',
                      givenName: '',
                      surname: '',
                      contactNo: '',
                      password: '',
                      role: 'staff',
                      modules: [...ALL_MODULE_IDS],
                    })
                  } catch (err) {
                    setNewUserFeedback({
                      type: 'error',
                      text: err?.message || 'Failed to add user.',
                    })
                  } finally {
                    setIsCreatingUser(false)
                  }
                }}
                className="space-y-3.5"
              >
                <label className="block text-xs font-semibold text-slate-700">
                  User Name (Email ID)
                  <input
                    type="email"
                    required
                    autoComplete="off"
                    name="add_user_email_no_autofill"
                    readOnly
                    onFocus={(e) => {
                      e.currentTarget.readOnly = false
                    }}
                    value={newUserForm.email}
                    onChange={(e) => {
                      const val = e.target.value
                      setNewUserForm((prev) => ({ ...prev, email: val, userName: val }))
                    }}
                    placeholder="e.g. staff@company.com"
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 outline-none focus:border-[#2474E5]"
                  />
                </label>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <label className="block text-xs font-semibold text-slate-700">
                    Given Name
                    <input
                      type="text"
                      required
                      value={newUserForm.givenName}
                      onChange={(e) =>
                        setNewUserForm((prev) => ({ ...prev, givenName: e.target.value }))
                      }
                      placeholder="e.g. Arun"
                      className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 outline-none focus:border-[#2474E5]"
                    />
                  </label>
                  <label className="block text-xs font-semibold text-slate-700">
                    Surname
                    <input
                      type="text"
                      required
                      value={newUserForm.surname}
                      onChange={(e) =>
                        setNewUserForm((prev) => ({ ...prev, surname: e.target.value }))
                      }
                      placeholder="e.g. Kumar"
                      className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 outline-none focus:border-[#2474E5]"
                    />
                  </label>
                </div>

                <label className="block text-xs font-semibold text-slate-700">
                  Contact No
                  <input
                    type="tel"
                    required
                    value={newUserForm.contactNo}
                    onChange={(e) =>
                      setNewUserForm((prev) => ({ ...prev, contactNo: e.target.value }))
                    }
                    placeholder="e.g. +91 98765 43210"
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 outline-none focus:border-[#2474E5]"
                  />
                </label>

                <label className="block text-xs font-semibold text-slate-700">
                  Password
                  <div className="relative mt-1">
                    <input
                      type="text"
                      style={showPassFields.addUser ? undefined : { WebkitTextSecurity: 'disc' }}
                      required
                      minLength={6}
                      autoComplete="off"
                      name="add_user_pass_field"
                      value={newUserForm.password}
                      onChange={(e) =>
                        setNewUserForm((prev) => ({ ...prev, password: e.target.value }))
                      }
                      placeholder="Minimum 6 characters"
                      className="w-full rounded-lg border border-slate-300 py-2 pl-3 pr-10 text-sm text-slate-900 outline-none focus:border-[#2474E5]"
                    />
                    <button
                      type="button"
                      onClick={() =>
                        setShowPassFields((prev) => ({ ...prev, addUser: !prev.addUser }))
                      }
                      aria-label={showPassFields.addUser ? 'Hide password' : 'Show password'}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                    >
                      {showPassFields.addUser ? (
                        <EyeOff className="h-4 w-4" />
                      ) : (
                        <Eye className="h-4 w-4" />
                      )}
                    </button>
                  </div>
                </label>

                <label className="block text-xs font-semibold text-slate-700">
                  User Permission Role
                  <select
                    value={newUserForm.role}
                    onChange={(e) => {
                      const nextRole = e.target.value
                      setNewUserForm((prev) => ({
                        ...prev,
                        role: nextRole,
                        modules: nextRole === 'super_admin' ? [...ALL_MODULE_IDS] : prev.modules,
                      }))
                    }}
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 outline-none focus:border-[#2474E5]"
                  >
                    <option value="staff">Staff</option>
                    <option value="super_admin">Super Admin</option>
                  </select>
                </label>

                {newUserForm.role !== 'super_admin' && (
                  <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                    <div className="mb-2 flex items-center justify-between">
                      <span className="text-xs font-semibold text-slate-700">
                        Module Access Permissions
                      </span>
                      <div className="flex items-center gap-2 text-[11px] font-semibold">
                        <button
                          type="button"
                          onClick={() =>
                            setNewUserForm((prev) => ({ ...prev, modules: [...ALL_MODULE_IDS] }))
                          }
                          className="text-[#2474E5] hover:underline"
                        >
                          Select All
                        </button>
                        <span className="text-slate-300">|</span>
                        <button
                          type="button"
                          onClick={() => setNewUserForm((prev) => ({ ...prev, modules: [] }))}
                          className="text-slate-500 hover:underline"
                        >
                          Clear
                        </button>
                      </div>
                    </div>
                    <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3">
                      {APP_MODULES.map((mod) => {
                        const checked = (newUserForm.modules || []).includes(mod.id)
                        return (
                          <label
                            key={mod.id}
                            className="flex cursor-pointer items-center gap-1.5 rounded border border-slate-200 bg-white px-2 py-1 text-xs text-slate-700 hover:bg-slate-50"
                          >
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() =>
                                setNewUserForm((prev) => {
                                  const cur = prev.modules || []
                                  const next = cur.includes(mod.id)
                                    ? cur.filter((id) => id !== mod.id)
                                    : [...cur, mod.id]
                                  return { ...prev, modules: next }
                                })
                              }
                              className="h-3.5 w-3.5 rounded border-slate-300 text-[#2474E5] focus:ring-[#2474E5]"
                            />
                            <span className="truncate">{mod.label}</span>
                          </label>
                        )
                      })}
                    </div>
                  </div>
                )}

                {newUserFeedback && (
                  <p
                    className={`rounded-lg px-3 py-2 text-xs font-medium ${
                      newUserFeedback.type === 'success'
                        ? 'bg-emerald-50 text-emerald-800'
                        : 'bg-red-50 text-red-700'
                    }`}
                  >
                    {newUserFeedback.text}
                  </p>
                )}

                <div className="mt-4 flex justify-end gap-2 border-t border-slate-100 pt-3">
                  <button
                    type="button"
                    onClick={() => {
                      setIsAddUserModalOpen(false)
                      setSettingsTab('users')
                      setIsSettingsModalOpen(true)
                    }}
                    className="rounded-lg border border-slate-200 px-3.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    Back to Settings
                  </button>
                  <button
                    type="submit"
                    disabled={isCreatingUser}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#2474E5] px-4 py-1.5 text-xs font-bold text-white hover:bg-[#1D63C8] disabled:opacity-60"
                  >
                    {isCreatingUser && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                    <span>{isCreatingUser ? 'Adding...' : 'Add User'}</span>
                  </button>
                </div>
              </form>
          </div>
        </div>
      )}

      {isSettingsModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs">
          <div className="flex h-[82vh] max-h-[600px] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
            <div className="flex shrink-0 items-center justify-between border-b border-slate-100 px-5 py-3.5">
              <div className="flex items-center gap-2">
                <Settings className="h-5 w-5 text-[#2474E5]" />
                <h2 className="text-base font-bold text-slate-900">Settings</h2>
              </div>
              <button
                type="button"
                onClick={() => setIsSettingsModalOpen(false)}
                className="rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="grid min-h-0 flex-1 grid-cols-1 sm:grid-cols-[190px_1fr]">
              {/* Left Line-by-Line Settings Menu */}
              <nav className="flex shrink-0 flex-col gap-1 border-b border-slate-100 bg-slate-50/70 p-3 text-xs font-semibold sm:border-b-0 sm:border-r">
                <button
                  type="button"
                  onClick={() => setSettingsTab('account')}
                  className={`flex w-full items-center justify-between rounded-lg px-3 py-2 text-left transition ${
                    settingsTab === 'account'
                      ? 'bg-[#2474E5] text-white shadow-2xs'
                      : 'text-slate-700 hover:bg-slate-200/70'
                  }`}
                >
                  <span>Account</span>
                </button>
                {isSuperAdmin && (
                  <button
                    type="button"
                    onClick={() => {
                      setSettingsTab('users')
                      setEditingUserEmail('')
                      setEditUserDraft(null)
                      setUserEditFeedback(null)
                      loadTeamUsers()
                    }}
                    className={`flex w-full items-center justify-between rounded-lg px-3 py-2 text-left transition ${
                      settingsTab === 'users'
                        ? 'bg-[#2474E5] text-white shadow-2xs'
                        : 'text-slate-700 hover:bg-slate-200/70'
                    }`}
                  >
                    <span>User Details</span>
                  </button>
                )}
                {isSuperAdmin && (
                  <button
                    type="button"
                    onClick={() => setSettingsTab('export')}
                    className={`flex w-full items-center justify-between rounded-lg px-3 py-2 text-left transition ${
                      settingsTab === 'export'
                        ? 'bg-[#2474E5] text-white shadow-2xs'
                        : 'text-slate-700 hover:bg-slate-200/70'
                    }`}
                  >
                    <span>Export Data</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setSettingsTab('other')}
                  className={`flex w-full items-center justify-between rounded-lg px-3 py-2 text-left transition ${
                    settingsTab === 'other'
                      ? 'bg-[#2474E5] text-white shadow-2xs'
                      : 'text-slate-700 hover:bg-slate-200/70'
                  }`}
                >
                  <span>Other Settings</span>
                </button>
              </nav>

              {/* Right Static Preview Pane */}
              <div className="min-h-0 flex-1 overflow-y-auto p-5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
                {settingsTab === 'account' && (() => {
                  const canEditMyProfile =
                    isSuperAdmin || Boolean(currentDirectoryUser?.can_edit_profile)
                  return (
                <div className="space-y-5">
              {/* Personal Details */}
              <form
                autoComplete="off"
                onSubmit={async (e) => {
                  e.preventDefault()
                  const trimmedNewPass = otpNewPassword.trim()
                  if (trimmedNewPass && trimmedNewPass.length < 6) {
                    setSelfEditFeedback({
                      type: 'error',
                      text: 'Password must be at least 6 characters.',
                    })
                    return
                  }
                  setIsSavingSelfEdit(true)
                  setSelfEditFeedback(null)
                  try {
                    if (!canEditMyProfile) {
                      if (!trimmedNewPass) {
                        setSelfEditFeedback({
                          type: 'error',
                          text: 'Please enter a new password to update.',
                        })
                        return
                      }
                      await changePasswordDirect(trimmedNewPass)
                      setOtpNewPassword('')
                      if (supabase?.auth?.refreshSession) {
                        await supabase.auth.refreshSession().catch(() => {})
                      }
                      setSelfEditFeedback({
                        type: 'success',
                        text: 'Your password has been updated.',
                      })
                      return
                    }
                    const prevEmail = normalizedUserEmail || userEmail
                    const { user: saved, synced } = await updateTeamUserDetails(prevEmail, {
                      email: selfEditDraft.email,
                      given_name: selfEditDraft.given_name,
                      surname: selfEditDraft.surname,
                      contact_no: selfEditDraft.contact_no,
                      role: isSuperAdmin ? 'super_admin' : currentDirectoryUser?.role || 'staff',
                      modules: isSuperAdmin
                        ? [...ALL_MODULE_IDS]
                        : currentDirectoryUser?.modules || [...ALL_MODULE_IDS],
                      can_edit_profile: canEditMyProfile,
                      approved: true,
                      smtp_password: selfEditDraft.smtp_password || '',
                    })
                    if (trimmedNewPass) {
                      await changePasswordDirect(trimmedNewPass)
                      setOtpNewPassword('')
                    }
                    setTeamUsersSynced(synced)
                    setTeamUsers((prev) =>
                      prev.map((row) =>
                        row.email === prevEmail || row.email === saved.email ? saved : row
                      )
                    )
                    if (supabase?.auth?.refreshSession) {
                      await supabase.auth.refreshSession().catch(() => {})
                    }
                    setSelfEditFeedback({
                      type: 'success',
                      text:
                        saved.email !== prevEmail
                          ? trimmedNewPass
                            ? 'Profile, email & password updated. Use your new credentials next time you sign in.'
                            : 'Profile & email updated. Use your new email next time you sign in.'
                          : trimmedNewPass
                            ? 'Your details and password have been updated.'
                            : 'Your details have been updated.',
                    })
                  } catch (err) {
                    setSelfEditFeedback({
                      type: 'error',
                      text: err?.message || 'Failed to update your details.',
                    })
                  } finally {
                    setIsSavingSelfEdit(false)
                  }
                }}
                className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/60 p-4"
              >
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-600">
                  My Profile Details
                </h3>
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  <label className="block text-xs font-semibold text-slate-700">
                    First Name
                    <input
                      type="text"
                      required
                      disabled={!canEditMyProfile}
                      value={selfEditDraft.given_name}
                      onChange={(e) =>
                        setSelfEditDraft((prev) => ({ ...prev, given_name: e.target.value }))
                      }
                      className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-900 outline-none focus:border-[#2474E5] disabled:cursor-not-allowed disabled:bg-slate-100 disabled:text-slate-500"
                    />
                  </label>
                  <label className="block text-xs font-semibold text-slate-700">
                    Last Name
                    <input
                      type="text"
                      disabled={!canEditMyProfile}
                      value={selfEditDraft.surname}
                      onChange={(e) =>
                        setSelfEditDraft((prev) => ({ ...prev, surname: e.target.value }))
                      }
                      className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-900 outline-none focus:border-[#2474E5] disabled:cursor-not-allowed disabled:bg-slate-100 disabled:text-slate-500"
                    />
                  </label>
                  <label className="block text-xs font-semibold text-slate-700">
                    Mobile Number
                    <input
                      type="tel"
                      disabled={!canEditMyProfile}
                      value={selfEditDraft.contact_no}
                      onChange={(e) =>
                        setSelfEditDraft((prev) => ({ ...prev, contact_no: e.target.value }))
                      }
                      placeholder="+91 98765 43210"
                      className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-900 outline-none focus:border-[#2474E5] disabled:cursor-not-allowed disabled:bg-slate-100 disabled:text-slate-500"
                    />
                  </label>
                  <label className="block text-xs font-semibold text-slate-700">
                    Email ID
                    <input
                      type="email"
                      required
                      disabled={!canEditMyProfile}
                      autoComplete="off"
                      value={selfEditDraft.email}
                      onChange={(e) =>
                        setSelfEditDraft((prev) => ({ ...prev, email: e.target.value }))
                      }
                      className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-900 outline-none focus:border-[#2474E5] disabled:cursor-not-allowed disabled:bg-slate-100 disabled:text-slate-500"
                    />
                  </label>
                  <label className="block text-xs font-semibold text-slate-700 sm:col-span-2">
                    Password
                    <div className="relative mt-1">
                      <input
                        type="text"
                        style={showPassFields.otpNew ? undefined : { WebkitTextSecurity: 'disc' }}
                        autoComplete="new-password"
                        value={otpNewPassword}
                        onChange={(e) => setOtpNewPassword(e.target.value)}
                        placeholder="Enter new password to change (min 6 chars, optional)"
                        className="w-full rounded-lg border border-slate-300 bg-white py-1.5 pl-3 pr-9 text-sm text-slate-900 outline-none focus:border-[#2474E5]"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          setShowPassFields((prev) => ({ ...prev, otpNew: !prev.otpNew }))
                        }
                        aria-label={showPassFields.otpNew ? 'Hide password' : 'Show password'}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                      >
                        {showPassFields.otpNew ? (
                          <EyeOff className="h-4 w-4" />
                        ) : (
                          <Eye className="h-4 w-4" />
                        )}
                      </button>
                    </div>
                  </label>
                </div>

                {selfEditFeedback && (
                  <p
                    className={`rounded-lg px-3 py-2 text-xs font-medium ${
                      selfEditFeedback.type === 'success'
                        ? 'bg-emerald-50 text-emerald-800'
                        : 'bg-red-50 text-red-700'
                    }`}
                  >
                    {selfEditFeedback.text}
                  </p>
                )}

                <div className="flex justify-end">
                  <button
                    type="submit"
                    disabled={isSavingSelfEdit}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#2474E5] px-4 py-1.5 text-xs font-bold text-white hover:bg-[#1D63C8] disabled:opacity-60"
                  >
                    {isSavingSelfEdit && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                    <span>
                      {isSavingSelfEdit
                        ? 'Saving...'
                        : canEditMyProfile
                          ? 'Save Details'
                          : 'Update Password'}
                    </span>
                  </button>
                </div>
              </form>
            </div>
                  )
                })()}

            {settingsTab === 'users' && isSuperAdmin && (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-bold text-slate-900">User Accounts</h3>
                    <p className="text-[11px] text-slate-500">
                      View and edit staff and admin account details.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setIsSettingsModalOpen(false)
                      setNewUserFeedback(null)
                      setIsAddUserModalOpen(true)
                    }}
                    className="inline-flex items-center gap-1 rounded-lg bg-[#2474E5] px-3 py-1.5 text-xs font-bold text-white hover:bg-[#1D63C8]"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>Add User</span>
                  </button>
                </div>

                {userEditFeedback && (
                  <p
                    className={`rounded-lg px-3 py-2 text-xs font-medium ${
                      userEditFeedback.type === 'success'
                        ? 'bg-emerald-50 text-emerald-800'
                        : 'bg-red-50 text-red-700'
                    }`}
                  >
                    {userEditFeedback.text}
                  </p>
                )}

                {isLoadingUsers && teamUsers.length === 0 ? (
                  <div className="flex items-center justify-center gap-2 py-8 text-xs text-slate-500">
                    <Loader2 className="h-4 w-4 animate-spin text-[#2474E5]" />
                    <span>Loading user accounts...</span>
                  </div>
                ) : teamUsers.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-slate-200 py-8 text-center text-xs text-slate-500">
                    No user accounts found.
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    {teamUsers.map((u) => {
                      const isEditing = editingUserEmail === u.email && editUserDraft
                      const isRootAdmin = SUPER_ADMIN_EMAILS.includes(u.email)
                      return (
                        <div
                          key={`settings-user-${u.email}`}
                          className="rounded-xl border border-slate-200 bg-slate-50/60 p-3"
                        >
                          <div className="flex flex-wrap items-start justify-between gap-2">
                            <div className="min-w-0 flex-1">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="text-xs font-bold text-slate-900">
                                  {u.full_name || u.email}
                                </span>
                                <span
                                  className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold ${
                                    u.role === 'super_admin'
                                      ? 'bg-blue-100 text-[#1D63C8]'
                                      : 'bg-slate-200 text-slate-700'
                                  }`}
                                >
                                  <ShieldCheck className="h-3 w-3" />
                                  {u.role === 'super_admin' ? 'Super Admin' : 'Staff'}
                                </span>
                                {u.approved === false && (
                                  <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-800">
                                    Pending Approval
                                  </span>
                                )}
                              </div>
                              <p className="mt-0.5 truncate text-[11px] text-slate-600">
                                {u.email}
                                {u.contact_no ? ` • ${u.contact_no}` : ''}
                              </p>
                            </div>
                            {!isEditing && (
                              <div className="flex shrink-0 items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEditingUserEmail(u.email)
                                    setEditUserDraft({
                                      given_name: u.given_name || '',
                                      surname: u.surname || '',
                                      email: u.email,
                                      contact_no: u.contact_no || '',
                                      password: '',
                                      role: u.role || 'staff',
                                      modules: Array.isArray(u.modules) ? u.modules : ALL_MODULE_IDS,
                                      can_edit_profile: Boolean(u.can_edit_profile),
                                      approved: u.approved !== false,
                                    })
                                    setUserEditFeedback(null)
                                  }}
                                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
                                >
                                  <Pencil className="h-3 w-3" />
                                  <span>Edit</span>
                                </button>
                                {u.email !== normalizedUserEmail && u.email !== 'info@gowithus.in' && (
                                  <button
                                    type="button"
                                    onClick={async () => {
                                      if (
                                        !window.confirm(
                                          `Delete user account "${u.full_name || u.email}" (${u.email})?`
                                        )
                                      ) {
                                        return
                                      }
                                      setUserEditFeedback(null)
                                      try {
                                        await deleteTeamUser(u.email)
                                        setTeamUsers((prev) =>
                                          prev.filter((row) => row.email !== u.email)
                                        )
                                        setUserEditFeedback({
                                          type: 'success',
                                          text: `Deleted ${u.full_name || u.email}.`,
                                        })
                                      } catch (err) {
                                        setUserEditFeedback({
                                          type: 'error',
                                          text: err?.message || 'Failed to delete user.',
                                        })
                                      }
                                    }}
                                    className="inline-flex items-center gap-1 rounded-lg border border-red-200 bg-red-50 px-2.5 py-1 text-[11px] font-semibold text-red-700 hover:bg-red-100"
                                  >
                                    <Trash2 className="h-3 w-3" />
                                    <span>Delete</span>
                                  </button>
                                )}
                              </div>
                            )}
                          </div>

                          {isEditing && (
                            <div className="mt-3 space-y-2.5 border-t border-slate-200 pt-3">
                              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                                <label className="block text-[11px] font-semibold text-slate-700">
                                  First Name
                                  <input
                                    type="text"
                                    value={editUserDraft.given_name}
                                    onChange={(e) =>
                                      setEditUserDraft((prev) => ({
                                        ...prev,
                                        given_name: e.target.value,
                                      }))
                                    }
                                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 outline-none focus:border-[#2474E5]"
                                  />
                                </label>
                                <label className="block text-[11px] font-semibold text-slate-700">
                                  Surname
                                  <input
                                    type="text"
                                    value={editUserDraft.surname}
                                    onChange={(e) =>
                                      setEditUserDraft((prev) => ({
                                        ...prev,
                                        surname: e.target.value,
                                      }))
                                    }
                                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 outline-none focus:border-[#2474E5]"
                                  />
                                </label>
                                <label className="block text-[11px] font-semibold text-slate-700">
                                  Email ID
                                  <input
                                    type="email"
                                    autoComplete="off"
                                    value={editUserDraft.email}
                                    disabled={isRootAdmin}
                                    onChange={(e) =>
                                      setEditUserDraft((prev) => ({
                                        ...prev,
                                        email: e.target.value,
                                      }))
                                    }
                                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 outline-none focus:border-[#2474E5] disabled:bg-slate-100 disabled:text-slate-500"
                                  />
                                </label>
                                <label className="block text-[11px] font-semibold text-slate-700">
                                  Mobile Number
                                  <input
                                    type="tel"
                                    value={editUserDraft.contact_no}
                                    onChange={(e) =>
                                      setEditUserDraft((prev) => ({
                                        ...prev,
                                        contact_no: e.target.value,
                                      }))
                                    }
                                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 outline-none focus:border-[#2474E5]"
                                  />
                                </label>
                                <label className="block text-[11px] font-semibold text-slate-700">
                                  New Password (Optional)
                                  <div className="relative mt-1">
                                    <input
                                      type="text"
                                      style={showPassFields.editUser ? undefined : { WebkitTextSecurity: 'disc' }}
                                      autoComplete="off"
                                      minLength={6}
                                      placeholder="Leave blank to keep current"
                                      value={editUserDraft.password || ''}
                                      onChange={(e) =>
                                        setEditUserDraft((prev) => ({
                                          ...prev,
                                          password: e.target.value,
                                        }))
                                      }
                                      className="w-full rounded-lg border border-slate-300 bg-white py-1.5 pl-2.5 pr-8 text-xs text-slate-900 outline-none focus:border-[#2474E5]"
                                    />
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setShowPassFields((prev) => ({
                                          ...prev,
                                          editUser: !prev.editUser,
                                        }))
                                      }
                                      aria-label={showPassFields.editUser ? 'Hide password' : 'Show password'}
                                      className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                                    >
                                      {showPassFields.editUser ? (
                                        <EyeOff className="h-3.5 w-3.5" />
                                      ) : (
                                        <Eye className="h-3.5 w-3.5" />
                                      )}
                                    </button>
                                  </div>
                                </label>
                                <label className="block text-[11px] font-semibold text-slate-700">
                                  User Permission Role
                                  <select
                                    value={isRootAdmin ? 'super_admin' : editUserDraft.role}
                                    disabled={isRootAdmin}
                                    onChange={(e) =>
                                      setEditUserDraft((prev) => ({
                                        ...prev,
                                        role: e.target.value,
                                      }))
                                    }
                                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 outline-none focus:border-[#2474E5] disabled:bg-slate-100 disabled:text-slate-500"
                                  >
                                    <option value="staff">Staff</option>
                                    <option value="super_admin">Super Admin</option>
                                  </select>
                                </label>
                              </div>

                              {(isRootAdmin ? 'super_admin' : editUserDraft.role) !== 'super_admin' && (
                                <div className="rounded-lg border border-slate-200 bg-white p-2.5">
                                  <div className="mb-1.5 flex items-center justify-between">
                                    <span className="text-[11px] font-semibold text-slate-700">
                                      Module Access Permissions
                                    </span>
                                    <div className="flex items-center gap-2 text-[10.5px] font-semibold">
                                      <button
                                        type="button"
                                        onClick={() =>
                                          setEditUserDraft((prev) => ({
                                            ...prev,
                                            modules: [...ALL_MODULE_IDS],
                                          }))
                                        }
                                        className="text-[#2474E5] hover:underline"
                                      >
                                        Select All
                                      </button>
                                      <span className="text-slate-300">|</span>
                                      <button
                                        type="button"
                                        onClick={() =>
                                          setEditUserDraft((prev) => ({
                                            ...prev,
                                            modules: [],
                                          }))
                                        }
                                        className="text-slate-500 hover:underline"
                                      >
                                        Clear
                                      </button>
                                    </div>
                                  </div>
                                  <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
                                    {APP_MODULES.map((m) => {
                                      const checked = (editUserDraft.modules || []).includes(m.id)
                                      return (
                                        <label
                                          key={m.id}
                                          className="flex cursor-pointer items-center gap-1.5 rounded border border-slate-200 px-2 py-1 text-[11px] text-slate-700 hover:bg-slate-50"
                                        >
                                          <input
                                            type="checkbox"
                                            checked={checked}
                                            onChange={() =>
                                              setEditUserDraft((prev) => {
                                                const cur = prev.modules || []
                                                return {
                                                  ...prev,
                                                  modules: cur.includes(m.id)
                                                    ? cur.filter((id) => id !== m.id)
                                                    : [...cur, m.id],
                                                }
                                              })
                                            }
                                            className="h-3.5 w-3.5 rounded border-slate-300 text-[#2474E5]"
                                          />
                                          <span className="truncate">{m.label}</span>
                                        </label>
                                      )
                                    })}
                                  </div>
                                  <label className="mt-2.5 flex cursor-pointer items-center gap-2 border-t border-slate-100 pt-2 text-[11px] font-semibold text-slate-700">
                                    <input
                                      type="checkbox"
                                      checked={Boolean(editUserDraft.can_edit_profile)}
                                      onChange={(e) =>
                                        setEditUserDraft((prev) => ({
                                          ...prev,
                                          can_edit_profile: e.target.checked,
                                        }))
                                      }
                                      className="h-3.5 w-3.5 rounded border-slate-300 text-[#2474E5]"
                                    />
                                    <span>Allow Staff to Edit My Profile Details</span>
                                  </label>
                                </div>
                              )}

                              <div className="flex justify-end gap-2 pt-1">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEditingUserEmail('')
                                    setEditUserDraft(null)
                                  }}
                                  className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                                >
                                  Cancel
                                </button>
                                <button
                                  type="button"
                                  disabled={isSavingUserEdit}
                                  onClick={async () => {
                                    const nextPass = (editUserDraft.password || '').trim()
                                    if (nextPass && nextPass.length < 6) {
                                      setUserEditFeedback({
                                        type: 'error',
                                        text: 'New password must be at least 6 characters.',
                                      })
                                      return
                                    }
                                    setIsSavingUserEdit(true)
                                    setUserEditFeedback(null)
                                    try {
                                      const prevEmail = editingUserEmail
                                      const { user: saved, synced } = await updateTeamUserDetails(prevEmail, {
                                        email: editUserDraft.email,
                                        given_name: editUserDraft.given_name,
                                        surname: editUserDraft.surname,
                                        contact_no: editUserDraft.contact_no,
                                        password: nextPass,
                                        role: isRootAdmin ? 'super_admin' : editUserDraft.role,
                                        modules: editUserDraft.modules,
                                        can_edit_profile: isRootAdmin ? true : Boolean(editUserDraft.can_edit_profile),
                                        approved: isRootAdmin ? true : editUserDraft.approved !== false,
                                      })
                                      setTeamUsersSynced(synced)
                                      setTeamUsers((prev) =>
                                        prev.map((row) =>
                                          row.email === prevEmail || row.email === saved.email ? saved : row
                                        )
                                      )
                                      setEditingUserEmail('')
                                      setEditUserDraft(null)
                                      setUserEditFeedback({
                                        type: 'success',
                                        text: `Updated ${saved.full_name || saved.email}.`,
                                      })
                                    } catch (err) {
                                      setUserEditFeedback({
                                        type: 'error',
                                        text: err?.message || 'Failed to update user.',
                                      })
                                    } finally {
                                      setIsSavingUserEdit(false)
                                    }
                                  }}
                                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#2474E5] px-3.5 py-1.5 text-xs font-bold text-white hover:bg-[#1D63C8] disabled:opacity-60"
                                >
                                  {isSavingUserEdit && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                                  <span>{isSavingUserEdit ? 'Saving...' : 'Save Changes'}</span>
                                </button>
                              </div>
                            </div>
                          )}
                        </div>
                      )
                    })}
                  </div>
                )}
              </div>
            )}

            {settingsTab === 'export' && isSuperAdmin && (() => {
              const downloadFile = (filename, content, mime = 'text/csv;charset=utf-8;') => {
                const blob = new Blob([content], { type: mime })
                const url = URL.createObjectURL(blob)
                const a = document.createElement('a')
                a.href = url
                a.download = filename
                document.body.appendChild(a)
                a.click()
                a.remove()
                URL.revokeObjectURL(url)
              }
              const toCsv = (rows, columns) => {
                const escCell = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`
                const header = columns.map((c) => escCell(c.label)).join(',')
                const body = rows.map((r) => columns.map((c) => escCell(r?.[c.key])).join(',')).join('\n')
                return `${header}\n${body}`
              }
              const downloadXlsxSheets = async (filename, sheets) => {
                try {
                  const resp = await apiFetch('/api/export/sheets-xlsx', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ filename, sheets }),
                  })
                  if (!resp.ok) {
                    const errJson = await resp.json().catch(() => ({}))
                    throw new Error(errJson.detail || 'Excel export failed.')
                  }
                  const blob = await resp.blob()
                  const url = URL.createObjectURL(blob)
                  const a = document.createElement('a')
                  a.href = url
                  a.download = filename
                  document.body.appendChild(a)
                  a.click()
                  a.remove()
                  URL.revokeObjectURL(url)
                  showToast(`${filename} downloaded.`)
                } catch (err) {
                  showToast(err?.message || 'Excel export failed.', 'error')
                }
              }
              const customerCols = [
                { key: 'title', label: 'Title' },
                { key: 'first_name', label: 'First Name' },
                { key: 'last_name', label: 'Last Name' },
                { key: 'passport_number', label: 'Passport Number' },
                { key: 'nationality', label: 'Nationality' },
                { key: 'date_of_birth', label: 'DOB' },
                { key: 'issue_date', label: 'Issue Date' },
                { key: 'expiry_date', label: 'Expiry Date' },
                { key: 'phone_number', label: 'Phone' },
                { key: 'email_address', label: 'Email' },
                { key: 'company_name', label: 'Company' },
                { key: 'address', label: 'Address' },
              ]
              const visaCols = [
                { key: 'application_number', label: 'App No' },
                { key: 'customer_name', label: 'Customer Name' },
                { key: 'customer_email', label: 'Email' },
                { key: 'passport_number', label: 'Passport Number' },
                { key: 'country', label: 'Country' },
                { key: 'visa_type', label: 'Visa Type' },
                { key: 'visa_number', label: 'Visa Number' },
                { key: 'status', label: 'Status' },
                { key: 'issue_date', label: 'Issue Date' },
                { key: 'expiry_date', label: 'Expiry Date' },
                { key: 'notes', label: 'Remarks' },
              ]
              const airTicketCols = [
                { key: 'passenger_name', label: 'Passenger Name' },
                { key: 'flight_number', label: 'Flight No' },
                { key: 'pnr', label: 'PNR' },
                { key: 'travel_from', label: 'From' },
                { key: 'travel_to', label: 'To' },
                { key: 'travel_date', label: 'Travel Date' },
                { key: 'departure_time', label: 'Departure' },
                { key: 'arrival_time', label: 'Arrival' },
                { key: 'return_date', label: 'Return Date' },
                { key: 'return_flight_number', label: 'Return Flight' },
                { key: 'trip_type', label: 'Trip Type' },
                { key: 'issue_from', label: 'Issued Platform' },
              ]
              const tourCols = [
                { key: 'passenger_name', label: 'Guest Name' },
                { key: 'tour_name', label: 'Tour Name' },
                { key: 'destination', label: 'Destination' },
                { key: 'tour_date', label: 'Start Date' },
                { key: 'end_date', label: 'End Date' },
                { key: 'notes', label: 'Notes' },
              ]
              const hotelCols = [
                { key: 'passenger_name', label: 'Guest Name' },
                { key: 'hotel_name', label: 'Hotel Name' },
                { key: 'city', label: 'City' },
                { key: 'checkin_date', label: 'Check-In' },
                { key: 'checkout_date', label: 'Check-Out' },
                { key: 'booking_ref', label: 'Booking Ref' },
              ]
              const exportCards = [
                {
                  title: 'Customer Details',
                  count: confirmedRecords.length,
                  onCsv: () => {
                    downloadFile('Gowithus_Customers.csv', toCsv(confirmedRecords, customerCols))
                    showToast('Customer Details CSV downloaded.')
                  },
                  onExcel: () => handleDownloadExcel(confirmedRecords),
                },
                {
                  title: 'Visa Records',
                  count: visaRecords.length,
                  onCsv: () => {
                    downloadFile('Gowithus_Visa_Records.csv', toCsv(visaRecords, visaCols))
                    showToast('Visa Records CSV downloaded.')
                  },
                  onExcel: () =>
                    downloadXlsxSheets('Gowithus_Visa_Records.xlsx', [
                      { name: 'Visa Records', columns: visaCols, rows: visaRecords },
                    ]),
                },
                {
                  title: 'Air Ticket Schedules',
                  count: travelEvents.length,
                  onCsv: () => {
                    downloadFile('Gowithus_Air_Tickets.csv', toCsv(travelEvents, airTicketCols))
                    showToast('Air Ticket Schedules CSV downloaded.')
                  },
                  onExcel: () =>
                    downloadXlsxSheets('Gowithus_Air_Tickets.xlsx', [
                      { name: 'Air Tickets', columns: airTicketCols, rows: travelEvents },
                    ]),
                },
                {
                  title: 'Tour Calendar',
                  count: tourEvents.length,
                  onCsv: () => {
                    downloadFile('Gowithus_Tour_Calendar.csv', toCsv(tourEvents, tourCols))
                    showToast('Tour Calendar CSV downloaded.')
                  },
                  onExcel: () =>
                    downloadXlsxSheets('Gowithus_Tour_Calendar.xlsx', [
                      { name: 'Tour Calendar', columns: tourCols, rows: tourEvents },
                    ]),
                },
                {
                  title: 'Hotel Bookings',
                  count: hotelEvents.length,
                  onCsv: () => {
                    downloadFile('Gowithus_Hotel_Bookings.csv', toCsv(hotelEvents, hotelCols))
                    showToast('Hotel Bookings CSV downloaded.')
                  },
                  onExcel: () =>
                    downloadXlsxSheets('Gowithus_Hotel_Bookings.xlsx', [
                      { name: 'Hotel Bookings', columns: hotelCols, rows: hotelEvents },
                    ]),
                },
              ]
              return (
                <div className="mt-4 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-blue-200 bg-blue-50/70 p-4">
                    <div>
                      <h3 className="text-xs font-bold uppercase tracking-wider text-[#1D63C8]">
                        Full Database Export (Admin Only)
                      </h3>
                      <p className="mt-0.5 text-[11px] text-slate-600">
                        Download all modules together in Excel or JSON, or export individual modules below.
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          downloadXlsxSheets(
                            `Gowithus_Full_Backup_${new Date().toISOString().slice(0, 10)}.xlsx`,
                            [
                              { name: 'Customers', columns: customerCols, rows: confirmedRecords },
                              { name: 'Visa Records', columns: visaCols, rows: visaRecords },
                              { name: 'Air Tickets', columns: airTicketCols, rows: travelEvents },
                              { name: 'Tour Calendar', columns: tourCols, rows: tourEvents },
                              { name: 'Hotel Bookings', columns: hotelCols, rows: hotelEvents },
                            ]
                          )
                        }
                        className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-emerald-700"
                      >
                        <span>Export All (Excel .xlsx)</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          const bundle = {
                            exported_at: new Date().toISOString(),
                            customers: confirmedRecords,
                            visa_records: visaRecords,
                            air_tickets: travelEvents,
                            tour_calendar: tourEvents,
                            hotel_bookings: hotelEvents,
                          }
                          downloadFile(
                            `Gowithus_Full_Backup_${new Date().toISOString().slice(0, 10)}.json`,
                            JSON.stringify(bundle, null, 2),
                            'application/json;charset=utf-8;'
                          )
                          showToast('Full backup JSON downloaded.')
                        }}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-[#2474E5] px-3.5 py-2 text-xs font-bold text-white hover:bg-[#1D63C8]"
                      >
                        <span>Export All (JSON)</span>
                      </button>
                    </div>
                  </div>

                  <div className="space-y-2">
                    {exportCards.map((card) => (
                      <div
                        key={card.title}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50/60 px-4 py-3"
                      >
                        <div>
                          <p className="text-xs font-bold text-slate-900">{card.title}</p>
                          <p className="text-[11px] text-slate-500">{card.count} record(s)</p>
                        </div>
                        <div className="flex items-center gap-2">
                          {card.onExcel && (
                            <button
                              type="button"
                              onClick={card.onExcel}
                              disabled={card.count === 0}
                              className="rounded-lg border border-emerald-300 bg-emerald-50 px-3 py-1.5 text-[11px] font-semibold text-emerald-800 hover:bg-emerald-100 disabled:opacity-50"
                            >
                              Excel (.xlsx)
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={card.onCsv}
                            disabled={card.count === 0}
                            className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-50"
                          >
                            Export CSV
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )
            })()}

            {settingsTab === 'other' && (
              <div className="mt-4 space-y-4">
                {isSuperAdmin ? (
                  <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/60 p-4">
                    <h3 className="text-xs font-bold uppercase tracking-wider text-slate-600">
                      Admin Preferences
                    </h3>

                    <label className="block text-xs font-semibold text-slate-700">
                      Default Landing Module
                      <select
                        value={userSettingsPrefs.defaultTab || 'dashboard'}
                        onChange={(e) => {
                          const next = { ...userSettingsPrefs, defaultTab: e.target.value }
                          setUserSettingsPrefs(next)
                          try {
                            localStorage.setItem(
                              getUserStorageKey(userId, 'gowithus_user_prefs_v1'),
                              JSON.stringify(next)
                            )
                          } catch {}
                          showToast('Default landing page updated.')
                        }}
                        className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-900 outline-none focus:border-[#2474E5]"
                      >
                        {APP_MODULES.map((m) => (
                          <option key={m.id} value={m.id}>
                            {m.label}
                          </option>
                        ))}
                      </select>
                    </label>

                    <label className="flex cursor-pointer items-center justify-between gap-3 rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-xs font-semibold text-slate-700">
                      <span>Auto Live Flight Timing Checks</span>
                      <input
                        type="checkbox"
                        checked={userSettingsPrefs.autoLiveFlightCheck !== false}
                        onChange={(e) => {
                          const next = { ...userSettingsPrefs, autoLiveFlightCheck: e.target.checked }
                          setUserSettingsPrefs(next)
                          try {
                            localStorage.setItem(
                              getUserStorageKey(userId, 'gowithus_user_prefs_v1'),
                              JSON.stringify(next)
                            )
                          } catch {}
                        }}
                        className="h-4 w-4 rounded border-slate-300 text-[#2474E5]"
                      />
                    </label>
                  </div>
                ) : (
                  <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/60 p-4">
                    <h3 className="text-xs font-bold uppercase tracking-wider text-slate-600">
                      User Preferences
                    </h3>

                    <label className="flex cursor-pointer items-center justify-between gap-3 rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-xs font-semibold text-slate-700">
                      <span>Show Slide Notifications</span>
                      <input
                        type="checkbox"
                        checked={userSettingsPrefs.showSlideNotifications === true}
                        onChange={(e) => {
                          const next = {
                            ...userSettingsPrefs,
                            showSlideNotifications: e.target.checked,
                          }
                          setUserSettingsPrefs(next)
                          try {
                            localStorage.setItem(
                              getUserStorageKey(userId, 'gowithus_user_prefs_v1'),
                              JSON.stringify(next)
                            )
                          } catch {}
                        }}
                        className="h-4 w-4 rounded border-slate-300 text-[#2474E5]"
                      />
                    </label>

                    <div className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2.5">
                      <div>
                        <p className="text-xs font-semibold text-slate-800">Sync Latest Records</p>
                        <p className="text-[11px] text-slate-500">
                          Refresh your workspace data from the server.
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => window.location.reload()}
                        className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                      >
                        Refresh Sync
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Compact Mobile Bottom Navigation Bar */}
      <nav className="fixed inset-x-0 bottom-0 z-30 flex border-t border-slate-200 bg-white/95 backdrop-blur-xs lg:hidden">
        {canAccessModule('dashboard') && (
        <button
          type="button"
          onClick={() => setActiveTab('dashboard')}
          className={`flex flex-1 flex-col items-center justify-center gap-0.5 py-2 text-[10px] font-semibold ${
            activeTab === 'dashboard' ? 'text-slate-900' : 'text-slate-500'
          }`}
        >
          <LayoutDashboard className="h-4 w-4" />
          <span>Dashboard</span>
        </button>
        )}
        {canAccessModule('customers') && (
        <button
          type="button"
          onClick={() => setActiveTab('customers')}
          className={`flex flex-1 flex-col items-center justify-center gap-0.5 py-2 text-[10px] font-semibold ${
            activeTab === 'customers' || activeTab === 'upload' ? 'text-slate-900' : 'text-slate-500'
          }`}
        >
          <Database className="h-4 w-4" />
          <span>Customers</span>
        </button>
        )}
        {canAccessModule('travel') && (
        <button
          type="button"
          onClick={() => {
            setInitialViewingTravel(null)
            setActiveTab('travel')
          }}
          className={`flex flex-1 flex-col items-center justify-center gap-0.5 py-2 text-[10px] font-semibold ${
            activeTab === 'plan' || activeTab === 'travel' ? 'text-slate-900' : 'text-slate-500'
          }`}
        >
          <CalendarDays className="h-4 w-4" />
          <span>Air Ticket</span>
        </button>
        )}
        {canAccessModule('visa') && (
        <button
          type="button"
          onClick={() => {
            setInitialViewingVisa(null)
            setVisaStatusFilter('ALL')
            setVisaOpenAdd(false)
            setVisaResetKey((k) => k + 1)
            setActiveTab('visa')
          }}
          className={`flex flex-1 flex-col items-center justify-center gap-0.5 py-2 text-[10px] font-semibold ${
            activeTab === 'visa' || activeTab === 'visa_stage' ? 'text-slate-900' : 'text-slate-500'
          }`}
        >
          <FileBadge2 className="h-4 w-4" />
          <span>Visa</span>
        </button>
        )}
      </nav>
    </div>
  )
}

export default function App() {
  const [session, setSession] = useState(null)
  const [authLoading, setAuthLoading] = useState(true)
  const [authError, setAuthError] = useState('')
  const duplicateBlockedRef = useRef(false)

  useEffect(() => {
    if (!authLoading && !session && typeof window !== 'undefined') {
      if (window.location.hash !== '#/login') {
        window.history.replaceState(null, '', '#/login')
      }
    }
  }, [authLoading, session])

  useEffect(() => {
    const email = (session?.user?.email || '').trim().toLowerCase()
    if (!email || SUPER_ADMIN_EMAILS.includes(email) || !supabase) return undefined

    let active = true
    const verifyActiveAccount = async () => {
      try {
        const res = await checkRegistrationApprovalStatus(email)
        if (!active) return
        if (res?.status === 'rejected' || res?.status === 'pending') {
          await supabase.auth.signOut({ scope: 'local' }).catch(() => {})
          if (!active) return
          setSession(null)
          setAuthError(
            res.status === 'rejected'
              ? 'Your account has been removed by the Admin.'
              : 'Your account has been deactivated by the Admin.'
          )
        }
      } catch {
        // Ignore transient network error
      }
    }

    const intervalId = window.setInterval(verifyActiveAccount, 15000)
    const onFocus = () => verifyActiveAccount()
    window.addEventListener('focus', onFocus)
    return () => {
      active = false
      window.clearInterval(intervalId)
      window.removeEventListener('focus', onFocus)
    }
  }, [session?.user?.email])

  useEffect(() => {
    if (!isSupabaseConfigured || !supabase) {
      setAuthLoading(false)
      return undefined
    }

    const isPendingApprovalUser = (nextSession) => {
      const user = nextSession?.user
      if (!user) return false
      const email = (user.email || '').trim().toLowerCase()
      if (SUPER_ADMIN_EMAILS.includes(email)) return false
      return user.user_metadata?.approved === false
    }

    let active = true
    let hasActiveSession = false
    const instanceId =
      typeof crypto !== 'undefined' && crypto.randomUUID
        ? crypto.randomUUID()
        : `${Date.now()}-${Math.random()}`
    let tabId = window.sessionStorage.getItem('gowithus_tab_id')
    if (!tabId) {
      tabId = instanceId
      window.sessionStorage.setItem('gowithus_tab_id', tabId)
    }

    let tabChannel = null
    let duplicateDetected = false
    const clearDuplicateTabSession = async () => {
      duplicateDetected = true
      duplicateBlockedRef.current = true
      const freshId =
        typeof crypto !== 'undefined' && crypto.randomUUID
          ? crypto.randomUUID()
          : `${Date.now()}-${Math.random()}`
      tabId = freshId
      window.sessionStorage.setItem('gowithus_tab_id', freshId)
      for (let i = window.sessionStorage.length - 1; i >= 0; i -= 1) {
        const k = window.sessionStorage.key(i)
        if (k && (k.includes('auth-token') || k.startsWith('gowithus-auth-'))) {
          window.sessionStorage.removeItem(k)
        }
      }
      await supabase.auth.signOut({ scope: 'local' }).catch(() => {})
      if (!active) return
      hasActiveSession = false
      setSession(null)
      setAuthError('')
      window.history.replaceState(null, '', '#/login')
    }

    if (typeof BroadcastChannel !== 'undefined') {
      tabChannel = new BroadcastChannel('gowithus_tab_session_guard')
      tabChannel.onmessage = (ev) => {
        const msg = ev?.data
        if (!msg || msg.from === instanceId) return
        if (msg.type === 'CLAIM_TAB' && msg.tabId === tabId && hasActiveSession) {
          tabChannel.postMessage({ type: 'TAB_IN_USE', tabId, from: instanceId, hasSession: true })
        } else if (msg.type === 'TAB_IN_USE' && msg.tabId === tabId && msg.hasSession && !hasActiveSession && active) {
          clearDuplicateTabSession()
        }
      }
      tabChannel.postMessage({ type: 'CLAIM_TAB', tabId, from: instanceId })
    }

    let authReady = false
    const initAuth = async () => {
      if (tabChannel) {
        await new Promise((resolve) => setTimeout(resolve, 180))
      }
      if (!active) return
      if (duplicateDetected) {
        await supabase.auth.signOut({ scope: 'local' }).catch(() => {})
        if (!active) return
        authReady = true
        setSession(null)
        setAuthError('')
        window.history.replaceState(null, '', '#/login')
        setAuthLoading(false)
        return
      }
      try {
        const { data, error } = await supabase.auth.getSession()
        if (!active) return
        if (duplicateDetected) {
          await supabase.auth.signOut({ scope: 'local' }).catch(() => {})
          if (!active) return
          authReady = true
          setSession(null)
          setAuthError('')
          window.history.replaceState(null, '', '#/login')
          setAuthLoading(false)
          return
        }
        if (error) setAuthError(error.message)
        if (isPendingApprovalUser(data.session)) {
          await supabase.auth.signOut({ scope: 'local' }).catch(() => {})
          if (!active) return
          authReady = true
          setSession(null)
          setAuthError('Your account is pending Admin approval.')
          setAuthLoading(false)
          return
        }
        authReady = true
        hasActiveSession = Boolean(data.session)
        setSession(data.session)
        setAuthLoading(false)
      } catch (error) {
        if (!active) return
        authReady = true
        setAuthError(error?.message || 'Unable to load your session.')
        setAuthLoading(false)
      }
    }
    initAuth()

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange(async (event, nextSession) => {
      if (!active || !authReady) return
      if (duplicateBlockedRef.current) return
      if (isPendingApprovalUser(nextSession)) {
        await supabase.auth.signOut({ scope: 'local' }).catch(() => {})
        if (!active) return
        hasActiveSession = false
        setSession(null)
        setAuthError('Your account is pending Admin approval.')
        setAuthLoading(false)
        return
      }
      if (nextSession) {
        hasActiveSession = true
        setSession(nextSession)
        setAuthError('')
      } else if (event === 'SIGNED_OUT') {
        hasActiveSession = false
        setSession(null)
      }
      setAuthLoading(false)
    })

    return () => {
      active = false
      tabChannel?.close()
      subscription.unsubscribe()
    }
  }, [])

  const handleSignIn = async (email, password) => {
    if (!supabase) return
    duplicateBlockedRef.current = false
    const { data, error } = await supabase.auth.signInWithPassword({ email, password })
    if (error) {
      setAuthError(error.message)
      return
    }
    const signedEmail = (data?.user?.email || '').trim().toLowerCase()
    if (!SUPER_ADMIN_EMAILS.includes(signedEmail) && data?.user?.user_metadata?.approved === false) {
      await supabase.auth.signOut({ scope: 'local' }).catch(() => {})
      setSession(null)
      setAuthError('Your account is pending Admin approval.')
      return
    }
    if (!data?.user?.user_metadata?.smtp?.password && password) {
      apiFetch('/api/auth/sync-smtp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password }),
      }).catch(() => {})
    }
  }

  if (!isSupabaseConfigured) {
    return <LoginScreen configurationError />
  }

  if (authLoading) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-[#F3F8FD] text-sm font-medium text-slate-600">
        Checking your team session…
      </main>
    )
  }

  if (!session) {
    return <LoginScreen onSignIn={handleSignIn} error={authError} />
  }

  return (
    <PassportDashboard
      key={session.user.id}
      userId={session.user.id}
      userEmail={session.user.email || ''}
      userName={
        session.user.user_metadata?.full_name ||
        session.user.user_metadata?.name ||
        (session.user.email ? session.user.email.split('@')[0] : 'User')
      }
      userRole={session.user.user_metadata?.role || ''}
      userModules={session.user.user_metadata?.modules || null}
    />
  )
}

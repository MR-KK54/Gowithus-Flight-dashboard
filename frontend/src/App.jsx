import { useCallback, useEffect, useRef, useState } from 'react'
import {
  AlertTriangle,
  Bell,
  Building2,
  CalendarDays,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Database,
  ExternalLink,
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
  Plus,
  Search,
  Ticket,
  UploadCloud,
  User,
  X,
  XCircle,
} from 'lucide-react'
import BirthdayDetailsSection from './components/BirthdayDetailsSection'
import BoardingPassSection from './components/BoardingPassSection'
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
  apiFetch,
  checkDatabaseHealth,
  clearAllPassportRecords,
  createTeamUser,
  deletePassportRecord,
  deleteTravelEvent,
  deleteVisaRecord,
  fetchPassportRecordMedia,
  fetchPassportRecords,
  fetchTravelEvents,
  fetchVisaRecords,
  isSupabaseConfigured,
  supabase,
  updatePassportRecord,
  upsertPassportRecord,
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
const VISA_STORAGE_KEY = 'gowithus_visa_records'
const COMPANY_PROFILE_KEY = 'gowithus_company_profile'
const DEFAULT_COMPANY_PROFILE = {
  companyName: 'Go With Us Holidays',
  shortName: 'GoWithUs',
  logoUrl: '/gowithus-logo.png',
}

const SUPER_ADMIN_EMAILS = ['info@gowithus.in']

const SEARCH_SCOPES = [
  { id: 'customers', label: 'Customers', tab: 'customers' },
  { id: 'new_customer', label: 'New Customer', tab: 'new_customer' },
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

function PassportDashboard({ userId, userEmail = '', userName = '', userRole = '' }) {
  const isSuperAdmin =
    SUPER_ADMIN_EMAILS.includes((userEmail || '').trim().toLowerCase()) ||
    userRole === 'super_admin'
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
    try {
      sessionStorage.setItem(`gowithus_active_tab_${userId}`, activeTab)
      if (window.location.hash !== `#/${activeTab}`) {
        window.history.replaceState(null, '', `#/${activeTab}`)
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
  const [isAccountMenuOpen, setIsAccountMenuOpen] = useState(false)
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
  const [profileDraft, setProfileDraft] = useState(DEFAULT_COMPANY_PROFILE)
  const [newUserForm, setNewUserForm] = useState({
    userName: '',
    email: '',
    givenName: '',
    surname: '',
    contactNo: '',
    password: '',
    role: 'staff',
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
  const [countries, setCountries] = useState([])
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
  const sentFlightAlertsRef = useRef(new Set())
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
      return [
        ...prev,
        { key: alertKey, by: byName, at: new Date().toISOString() },
      ]
    })
    setFlightAlerts((prev) => prev.filter((a) => a.key !== alertKey))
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
        if (!cancelled && remoteEvents.length > 0) {
          setTravelEvents(remoteEvents)
        }
      })
      .catch((err) => {
        console.error('Failed to load travel events from Supabase:', err)
      })

    fetchVisaRecords()
      .then((remoteVisas) => {
        if (!cancelled && remoteVisas.length > 0) {
          setVisaRecords(remoteVisas)
        }
      })
      .catch((err) => {
        console.error('Failed to load visa records from Supabase:', err)
      })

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
    const isPresentOrFuture = (dateStr) => {
      const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec((dateStr || '').trim())
      if (!m) return true
      const dt = new Date(Number(m[3]), Number(m[2]) - 1, Number(m[1]))
      return dt >= todayStart
    }
    const withFlights = (travelEvents || []).filter(
      (ev) => (ev.flight_number || '').trim() && isPresentOrFuture(ev.travel_date)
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
                emailStatus: 'Sending immediate email alert...',
              },
              ...prev,
            ]
          })

          if (!sentFlightAlertsRef.current.has(alertKey)) {
            sentFlightAlertsRef.current.add(alertKey)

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

            const matchedCustomer = (confirmedRecords || []).find(
              (rec) =>
                (ev.passport_number && rec.passport_number === ev.passport_number) ||
                (`${rec.given_names || ''} ${rec.surname || ''}`.trim().toLowerCase() ===
                  (ev.passenger_name || '').trim().toLowerCase())
            )

            apiFetch('/api/flights/send-alert', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                passenger_name: ev.passenger_name || '',
                flight_number: ev.flight_number || '',
                pnr: ev.pnr || '',
                travel_from: ev.travel_from || '',
                travel_to: ev.travel_to || ev.destination || '',
                saved_date: ev.travel_date || '',
                saved_departure_time: ev.departure_time || '',
                saved_arrival_time: ev.arrival_time || '',
                live_date: r.live_date || '',
                live_departure_time: r.live_departure_time || '',
                live_arrival_time: r.live_arrival_time || '',
                change_summary: r.message || '',
                customer_email: matchedCustomer?.email || '',
                google_url: r.google_url || '',
              }),
            })
              .then((res) => res.json())
              .then((emailRes) => {
                if (cancelled) return
                const statusText = emailRes.sent
                  ? `Email alert sent immediately to ${emailRes.recipient}`
                  : emailRes.detail || 'Email alert not sent (SMTP not configured)'
                setFlightAlerts((prev) =>
                  prev.map((a) => (a.key === alertKey ? { ...a, emailStatus: statusText } : a))
                )
              })
              .catch(() => {
                if (cancelled) return
                setFlightAlerts((prev) =>
                  prev.map((a) =>
                    a.key === alertKey ? { ...a, emailStatus: 'Failed to send email alert' } : a
                  )
                )
              })
          }
        }
      } catch {
        // Ignore background polling errors
      }
    }

    runAutoFlightCheck()
    const timer = setInterval(runAutoFlightCheck, 5 * 60 * 1000)
    return () => {
      cancelled = true
      clearInterval(timer)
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

  const showToast = useCallback((message, type = 'success') => {
    setToast({ message, type })
    setTimeout(() => {
      setToast((curr) => (curr?.message === message ? null : curr))
    }, 3200)
  }, [])

  useEffect(() => {
    apiFetch('/api/countries')
      .then((r) => r.json())
      .then((data) => {
        if (Array.isArray(data.countries)) {
          setCountries(data.countries)
        }
      })
      .catch(() => {
        // Fallback minimal list if backend isn't reachable yet
        setCountries([
          'Australia',
          'Canada',
          'France',
          'Germany',
          'India',
          'Japan',
          'Singapore',
          'United Arab Emirates',
          'United Kingdom',
          'United States',
        ])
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
    if (activeItem.file) {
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

  return (
    <div
      className={`min-h-screen bg-[#F3F8FD] text-slate-900 ${!isSuperAdmin ? 'select-none' : ''}`}
      onCopy={!isSuperAdmin ? (e) => { e.preventDefault(); showToast('Copying is disabled for Staff accounts.', 'error') } : undefined}
      onCut={!isSuperAdmin ? (e) => e.preventDefault() : undefined}
      onContextMenu={!isSuperAdmin ? (e) => e.preventDefault() : undefined}
    >
      {!isSuperAdmin && (
        <div
          aria-hidden="true"
          className="pointer-events-none fixed inset-0 z-50 flex flex-wrap items-center justify-around gap-16 overflow-hidden opacity-[0.06]"
        >
          {Array.from({ length: 12 }).map((_, idx) => (
            <span
              key={idx}
              className="-rotate-24 whitespace-nowrap text-sm font-extrabold tracking-widest text-slate-900"
            >
              STAFF • {userEmail || displayUserName}
            </span>
          ))}
        </div>
      )}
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
                      if (searchScope.id === 'customers') {
                        const q = searchText.trim().toLowerCase()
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
                              ]
                                .filter(Boolean)
                                .join(' ')
                                .toLowerCase()
                                .includes(q)
                            )
                          : []
                        setCustomerSearchTarget({
                          query: searchText.trim(),
                          customerId: matches.length >= 1 ? matches[0].id : null,
                          ts: Date.now(),
                        })
                        setSearchText('')
                      }
                      setActiveTab(searchScope.tab)
                    } else if (e.key === 'Escape') {
                      setIsSearchScopeOpen(false)
                      setSearchText('')
                    }
                  }}
                  className="h-full w-52 bg-transparent px-2.5 text-xs text-slate-100 placeholder:text-slate-400 outline-none"
                />

                {!isSearchScopeOpen &&
                  searchScope.id === 'customers' &&
                  searchText.trim().length > 0 && (() => {
                    const q = searchText.trim().toLowerCase()
                    const matches = confirmedRecords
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
                        ]
                          .filter(Boolean)
                          .join(' ')
                          .toLowerCase()
                          .includes(q)
                      )
                      .slice(0, 8)
                    return (
                      <div className="absolute left-0 top-9 z-50 w-80 overflow-hidden rounded-lg border border-slate-200 bg-white text-slate-800 shadow-xl">
                        {matches.length === 0 ? (
                          <div className="px-3 py-2.5 text-xs text-slate-400">
                            No matching customers found.
                          </div>
                        ) : (
                          <div className="max-h-72 divide-y divide-slate-100 overflow-y-auto">
                            {matches.map((rec) => {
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
                                    {rec.company_name && (
                                      <div className="truncate text-[10px] text-slate-500">
                                        {rec.company_name}
                                      </div>
                                    )}
                                  </div>
                                  <span className="shrink-0 font-mono text-[11px] font-semibold text-blue-700">
                                    {rec.passport_number || '—'}
                                  </span>
                                </button>
                              )
                            })}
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
                      {SEARCH_SCOPES.map((scope) => {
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

                {searchText.trim().length > 0 && !isSearchScopeOpen && (
                  <div className="absolute left-0 top-9 z-50 max-h-64 w-72 overflow-y-auto rounded-lg border border-slate-200 bg-white p-1.5 text-slate-800 shadow-xl">
                    {(() => {
                      const q = searchText.trim().toLowerCase()
                      const matches =
                        searchScope.id === 'customers'
                          ? confirmedRecords
                              .filter((r) =>
                                [r.first_name, r.last_name, r.passport_number, r.phone_number, r.company_name]
                                  .join(' ')
                                  .toLowerCase()
                                  .includes(q)
                              )
                              .slice(0, 6)
                              .map((r) => ({
                                id: r.id,
                                title: [r.title, r.first_name, r.last_name].filter(Boolean).join(' ') || 'Customer',
                                sub: `${r.passport_number || '—'} • ${r.nationality || ''}`,
                                onPick: () => {
                                  setActiveTab('customers')
                                  setSearchText('')
                                },
                              }))
                          : searchScope.id === 'visa'
                            ? visaRecords
                                .filter((v) =>
                                  [v.passenger_name, v.country, v.visa_type, v.status]
                                    .join(' ')
                                    .toLowerCase()
                                    .includes(q)
                                )
                                .slice(0, 6)
                                .map((v) => ({
                                  id: v.id,
                                  title: v.passenger_name || 'Visa',
                                  sub: `${v.country || ''} • ${v.status || ''}`,
                                  onPick: () => {
                                    setInitialViewingVisa(v)
                                    setActiveTab('visa')
                                    setSearchText('')
                                  },
                                }))
                            : travelEvents
                                .filter((ev) =>
                                  [ev.passenger_name, ev.flight_number, ev.pnr, ev.travel_from, ev.travel_to, ev.travel_date]
                                    .join(' ')
                                    .toLowerCase()
                                    .includes(q)
                                )
                                .slice(0, 6)
                                .map((ev) => ({
                                  id: ev.id,
                                  title: `${ev.passenger_name || 'Passenger'} (${ev.flight_number || ev.pnr || ''})`,
                                  sub: `${ev.travel_date || ''} • ${ev.travel_from || ''} → ${ev.travel_to || ''}`,
                                  onPick: () => {
                                    setInitialViewingTravel(ev)
                                    setActiveTab(searchScope.tab)
                                    setSearchText('')
                                  },
                                }))
                      if (matches.length === 0) {
                        return (
                          <button
                            type="button"
                            onClick={() => {
                              setActiveTab(searchScope.tab)
                              setSearchText('')
                            }}
                            className="w-full rounded-md px-3 py-2 text-left text-xs text-slate-500 hover:bg-slate-50"
                          >
                            Open {searchScope.label} →
                          </button>
                        )
                      }
                      return matches.map((m) => (
                        <button
                          key={m.id}
                          type="button"
                          onClick={m.onPick}
                          className="flex w-full flex-col rounded-md px-3 py-1.5 text-left transition hover:bg-slate-50"
                        >
                          <span className="truncate text-xs font-semibold text-slate-900">{m.title}</span>
                          <span className="truncate text-[10px] text-slate-500">{m.sub}</span>
                        </button>
                      ))
                    })()}
                  </div>
                )}
              </div>
            </div>
          </div>

          <div className="relative flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setProfileDraft(companyProfile)
                setProfileModalTab('company')
                setNewUserFeedback(null)
                setIsAccountMenuOpen(false)
                setIsProfileModalOpen(true)
              }}
              title="Edit Company Profile"
              className="hidden items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-slate-200 transition hover:bg-white/10 sm:flex"
            >
              <span className="max-w-[130px] truncate">
                {companyProfile.companyName || companyProfile.shortName}
              </span>
              <ChevronDown className="h-3.5 w-3.5 text-slate-400" />
            </button>

            <span className="hidden h-4 w-px bg-slate-600/70 sm:inline-block" />

            <button
              type="button"
              onClick={() => setActiveTab('boarding_pass')}
              title="Flight & Boarding Alerts"
              className="relative flex h-7 w-7 items-center justify-center rounded-md text-slate-300 transition hover:bg-white/10 hover:text-white"
            >
              <Bell className="h-4 w-4" />
              {flightAlerts.length > 0 && (
                <span className="absolute -right-0.5 -top-0.5 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-red-500 px-1 text-[9px] font-bold text-white">
                  {flightAlerts.length}
                </span>
              )}
            </button>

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
                <div className="absolute right-0 top-11 z-50 w-72 rounded-lg border border-slate-200 bg-white p-4 text-slate-800 shadow-xl">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-3">
                      <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-md bg-slate-100 text-slate-400">
                        <User className="h-6 w-6" />
                      </div>
                      <div className="min-w-0">
                        <p className="truncate text-xs font-extrabold uppercase tracking-wide text-slate-900">
                          {companyProfile.companyName || 'GO WITH US HOLIDAYS'}
                        </p>
                        <p className="truncate text-xs text-slate-500">
                          {userEmail || 'info@gowithus.in'}
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setIsAccountMenuOpen(false)}
                      className="rounded p-0.5 text-red-500 hover:bg-red-50"
                      aria-label="Close account menu"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>

                  <p className="mt-3 text-[11px] text-slate-500">
                    Role:{' '}
                    <span className="font-semibold text-slate-800">
                      {isSuperAdmin ? 'Super Admin' : 'Staff'}
                    </span>
                    {' • '}ID: <span className="font-mono text-slate-700">{String(userId || '').slice(0, 12)}</span>
                  </p>

                  <div className="my-3 border-t border-slate-100" />

                  <div className="flex items-center justify-between text-xs">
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
                      My Account
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        setIsAccountMenuOpen(false)
                        const { error } = await supabase.auth.signOut()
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
              <button
                type="button"
                onClick={() => {
                  setActiveTab('dashboard')
                  setMobileMenuOpen(false)
                }}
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

              <div
                className={`group flex w-full items-center justify-between rounded-lg px-3 py-2 text-[13px] font-medium transition ${
                  activeTab === 'customers' || activeTab === 'upload' || activeTab === 'new_customer'
                    ? 'bg-[#2474E5] text-white shadow-xs'
                    : 'text-slate-700 hover:bg-slate-200/60 hover:text-slate-900'
                }`}
              >
                <button
                  type="button"
                  onClick={() => {
                    setActiveTab('customers')
                    setMobileMenuOpen(false)
                  }}
                  className="flex flex-1 items-center gap-2.5 text-left"
                >
                  <Database className="h-4 w-4 shrink-0" />
                  <span>Customers</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setEditingCustomerRecord(null)
                    setNewCustomerFamilyHead(null)
                    setActiveTab('new_customer')
                    setMobileMenuOpen(false)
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

              <div
                className={`group flex w-full items-center justify-between rounded-lg px-3 py-2 text-[13px] font-medium transition ${
                  activeTab === 'plan' || activeTab === 'travel'
                    ? 'bg-[#2474E5] text-white shadow-xs'
                    : 'text-slate-700 hover:bg-slate-200/60 hover:text-slate-900'
                }`}
              >
                <button
                  type="button"
                  onClick={() => {
                    setInitialViewingTravel(null)
                    setTravelOpenAdd(false)
                    setActiveTab('travel')
                    setMobileMenuOpen(false)
                  }}
                  className="flex flex-1 items-center gap-2.5 text-left"
                >
                  <CalendarDays className="h-4 w-4 shrink-0" />
                  <span>Air Ticket</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setInitialViewingTravel(null)
                    setTravelOpenAdd(true)
                    setActiveTab('travel')
                    setMobileMenuOpen(false)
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

              {(activeTab === 'plan' || activeTab === 'travel' || activeTab === 'boarding_pass') && (
                <div className="ml-4 border-l-2 border-slate-200 pl-2">
                  <button
                    type="button"
                    onClick={() => {
                      setActiveTab('boarding_pass')
                      setMobileMenuOpen(false)
                    }}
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

              <div
                className={`group flex w-full items-center justify-between rounded-lg px-3 py-2 text-[13px] font-medium transition ${
                  activeTab === 'tour_calendar'
                    ? 'bg-[#2474E5] text-white shadow-xs'
                    : 'text-slate-700 hover:bg-slate-200/60 hover:text-slate-900'
                }`}
              >
                <button
                  type="button"
                  onClick={() => {
                    setTourOpenAdd(false)
                    setActiveTab('tour_calendar')
                    setMobileMenuOpen(false)
                  }}
                  className="flex flex-1 items-center gap-2.5 text-left"
                >
                  <CalendarDays className="h-4 w-4 shrink-0" />
                  <span>Tour Calendar</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setTourOpenAdd(true)
                    setActiveTab('tour_calendar')
                    setMobileMenuOpen(false)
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

              <div
                className={`group flex w-full items-center justify-between rounded-lg px-3 py-2 text-[13px] font-medium transition ${
                  activeTab === 'hotel'
                    ? 'bg-[#2474E5] text-white shadow-xs'
                    : 'text-slate-700 hover:bg-slate-200/60 hover:text-slate-900'
                }`}
              >
                <button
                  type="button"
                  onClick={() => {
                    setHotelOpenAdd(false)
                    setActiveTab('hotel')
                    setMobileMenuOpen(false)
                  }}
                  className="flex flex-1 items-center gap-2.5 text-left"
                >
                  <Hotel className="h-4 w-4 shrink-0" />
                  <span>Hotel</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setHotelOpenAdd(true)
                    setActiveTab('hotel')
                    setMobileMenuOpen(false)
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

              <div
                className={`group flex w-full items-center justify-between rounded-lg px-3 py-2 text-[13px] font-medium transition ${
                  activeTab === 'visa'
                    ? 'bg-[#2474E5] text-white shadow-xs'
                    : 'text-slate-700 hover:bg-slate-200/60 hover:text-slate-900'
                }`}
              >
                <button
                  type="button"
                  onClick={() => {
                    setInitialViewingVisa(null)
                    setVisaStatusFilter('ALL')
                    setVisaOpenAdd(false)
                    setVisaResetKey((k) => k + 1)
                    setActiveTab('visa')
                    setMobileMenuOpen(false)
                  }}
                  className="flex flex-1 items-center gap-2.5 text-left"
                >
                  <FileBadge2 className="h-4 w-4 shrink-0" />
                  <span>Visa</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setInitialViewingVisa(null)
                    setVisaStatusFilter('ALL')
                    setVisaOpenAdd(true)
                    setActiveTab('visa')
                    setMobileMenuOpen(false)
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

              <button
                type="button"
                onClick={() => {
                  setActiveTab('flight_report')
                  setMobileMenuOpen(false)
                }}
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
            </nav>
          </div>

          {/* Quick Summary (Compact 2x2 at Bottom of Sidebar) */}
          <div className="border-t border-slate-200 p-2">
            <div className="rounded-lg border border-slate-200 bg-white p-2 shadow-2xs">
              <p className="mb-1.5 px-1 text-[9px] font-bold uppercase tracking-wider text-slate-400">
                Quick Summary
              </p>
              <div className="grid grid-cols-2 gap-1 text-[11px]">
                <button
                  type="button"
                  onClick={() => {
                    setActiveTab(hasNewCustomerDraft && queue.length === 0 ? 'new_customer' : 'upload')
                    setMobileMenuOpen(false)
                  }}
                  className="flex items-center justify-between rounded bg-amber-50/70 px-2 py-1 text-slate-600 hover:bg-amber-100/70"
                  title="Pending Customers (Uploaded / draft passports waiting confirmation)"
                >
                  <span>P.Cust</span>
                  <span className="font-bold text-amber-600">
                    {queue.length + (hasNewCustomerDraft ? 1 : 0)}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setInitialViewingTravel(null)
                    setTravelOpenAdd(false)
                    setActiveTab('travel')
                    setMobileMenuOpen(false)
                  }}
                  className="flex items-center justify-between rounded bg-slate-50 px-2 py-1 text-slate-600 hover:bg-slate-100"
                  title="Today's Tickets"
                >
                  <span>Tickets</span>
                  <span className="font-bold text-[#2474E5]">
                    {
                      travelEvents.filter((ev) => {
                        const todayStart = new Date()
                        todayStart.setHours(0, 0, 0, 0)
                        const todayMs = todayStart.getTime()
                        const parseD = (s) => {
                          const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec((s || '').trim())
                          return m ? new Date(Number(m[3]), Number(m[2]) - 1, Number(m[1])).getTime() : null
                        }
                        const d1 = parseD(ev.travel_date)
                        const d2 = ev.return_date ? parseD(ev.return_date) : null
                        return d1 === todayMs || d2 === todayMs
                      }).length
                    }
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setInitialViewingTravel(null)
                    setTravelOpenAdd(true)
                    setActiveTab('travel')
                    setMobileMenuOpen(false)
                  }}
                  className="flex items-center justify-between rounded bg-amber-50/70 px-2 py-1 text-slate-600 hover:bg-amber-100/70"
                  title="Pending Ticket (Auto-saved Air Ticket draft)"
                >
                  <span>P.Tkt</span>
                  <span className="font-bold text-amber-600">
                    {hasTicketDraft ? 1 : 0}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setInitialViewingVisa(null)
                    setVisaStatusFilter('ALL')
                    setVisaOpenAdd(hasVisaDraft)
                    setActiveTab('visa')
                    setMobileMenuOpen(false)
                  }}
                  className="flex items-center justify-between rounded bg-amber-50/70 px-2 py-1 text-slate-600 hover:bg-amber-100/70"
                  title="Pending Visas + Visa Draft"
                >
                  <span>P.Visa</span>
                  <span className="font-bold text-amber-600">
                    {
                      visaRecords.filter(
                        (v) =>
                          ![
                            'Approved',
                            'Ready for Collection',
                            'Document ready to collect',
                            'Rejected',
                          ].includes(v.status)
                      ).length + (hasVisaDraft ? 1 : 0)
                    }
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setActiveTab('boarding_pass')
                    setMobileMenuOpen(false)
                  }}
                  className="flex items-center justify-between rounded bg-amber-50/70 px-2 py-1 text-slate-600 hover:bg-amber-100/70"
                  title="Pending Boarding (48h)"
                >
                  <span>P.Brd</span>
                  <span className="font-bold text-amber-600">
                    {
                      (() => {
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
                        let pendingCount = 0
                        for (const ev of travelEvents) {
                          const outTs = parseTs(ev.travel_date, ev.departure_time)
                          if (outTs !== null) {
                            const hrs = (outTs - nowMs) / 3600000
                            if (hrs >= 0 && hrs <= 48 && !doneStages.has(boardingStages[`${ev.id}-outbound`] || 'Web Check-in Open')) {
                              pendingCount += 1
                            }
                          }
                          if (ev.return_date) {
                            const retTs = parseTs(ev.return_date, ev.return_departure_time)
                            if (retTs !== null) {
                              const hrs = (retTs - nowMs) / 3600000
                              if (hrs >= 0 && hrs <= 48 && !doneStages.has(boardingStages[`${ev.id}-return`] || 'Web Check-in Open')) {
                                pendingCount += 1
                              }
                            }
                          }
                        }
                        return pendingCount
                      })()
                    }
                  </span>
                </button>
              </div>
            </div>
          </div>
        </aside>

        <main className="min-w-0 flex-1 space-y-4 px-3 py-4 pb-20 sm:px-5 lg:px-6 lg:pb-6">
          {activeTab === 'dashboard' && flightAlerts.length > 0 && (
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
              companyProfile={companyProfile}
              userName={userName || (userEmail ? userEmail.split('@')[0] : 'User')}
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
              onChangeStage={(legKey, newStage) =>
                setBoardingStages((prev) => ({ ...prev, [legKey]: newStage }))
              }
              onBack={() => setActiveTab('dashboard')}
            />
          )}

          {activeTab === 'flight_report' && (
            <FlightReportSection
              travelEvents={travelEvents}
              acknowledgedFlightAlerts={acknowledgedFlightAlerts}
              onAcknowledgeFlightAlert={handleAcknowledgeFlightAlert}
              onDraftChange={setHasTicketDraft}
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
                const hasAnyEmail = Boolean(
                  v.customer_email ||
                    (Array.isArray(v.group_members) && v.group_members.some((m) => m?.email))
                )
                const shouldSend =
                  forceSendEmail === false || forceSendEmail === 'never'
                    ? false
                    : forceSendEmail === true || prevStatus !== v.status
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
              tours={tourEvents}
              records={confirmedRecords}
              openAddInitially={tourOpenAdd}
              onBack={() => setActiveTab('dashboard')}
              onAddTour={(t) => {
                setTourEvents((prev) => [...prev, t])
                showToast('Tour schedule added.')
              }}
              onDeleteTour={
                isSuperAdmin
                  ? (id) => {
                      const target = tourEvents.find((t) => t.id === id)
                      requestDeleteConfirm(
                        'Delete Tour Schedule',
                        `Are you sure you want to delete the tour schedule for "${
                          target?.passenger_name || 'this passenger'
                        }"?`,
                        () => {
                          setTourEvents((prev) => prev.filter((t) => t.id !== id))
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
              hotels={hotelEvents}
              records={confirmedRecords}
              openAddInitially={hotelOpenAdd}
              onBack={() => setActiveTab('dashboard')}
              onAddHotel={(h) => {
                setHotelEvents((prev) => [...prev, h])
                showToast('Hotel booking added.')
              }}
              onUpdateHotel={(updated) => {
                setHotelEvents((prev) =>
                  prev.map((h) => (h.id === updated.id ? { ...h, ...updated } : h))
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
              events={travelEvents}
              records={confirmedRecords}
              openAddInitially={travelOpenAdd}
              acknowledgedFlightAlerts={acknowledgedFlightAlerts}
              onAcknowledgeFlightAlert={handleAcknowledgeFlightAlert}
              onDraftChange={setHasTicketDraft}
              onBack={() => setActiveTab('dashboard')}
              onAddEvent={(ev) => {
                setTravelEvents((prev) => [...prev, ev])
                if (isSupabaseConfigured) {
                  upsertTravelEvent(ev).catch((err) => {
                    console.error('Failed to save travel event to Supabase:', err)
                    showToast('Saved locally, but failed to sync travel event to Supabase.', 'error')
                  })
                }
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

      {/* Company Profile & User Management Modal */}
      {isProfileModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4 backdrop-blur-[1px]">
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-5 shadow-xl">
            <div className="mb-3 flex items-center justify-between border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2">
                <Building2 className="h-4 w-4 text-slate-700" />
                <h2 className="text-sm font-extrabold text-slate-900">Profile &amp; Team Access</h2>
              </div>
              <button
                type="button"
                onClick={() => setIsProfileModalOpen(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mb-4 flex gap-2 border-b border-slate-100 pb-2">
              <button
                type="button"
                onClick={() => setProfileModalTab('company')}
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                  profileModalTab === 'company'
                    ? 'bg-[#2474E5] text-white'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                }`}
              >
                Company Profile
              </button>
              {isSuperAdmin && (
                <button
                  type="button"
                  onClick={() => {
                    setProfileModalTab('user')
                    setNewUserFeedback(null)
                  }}
                  className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                    profileModalTab === 'user'
                      ? 'bg-[#2474E5] text-white'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                  }`}
                >
                  + Add User
                </button>
              )}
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
                      <p className="truncate text-xs text-slate-500">
                        Profile badge: {profileDraft.shortName || profileDraft.companyName || 'Company'}
                      </p>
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
                    Profile Short Name
                    <input
                      type="text"
                      value={profileDraft.shortName}
                      onChange={(e) =>
                        setProfileDraft((prev) => ({ ...prev, shortName: e.target.value }))
                      }
                      placeholder="Short label shown in top bar"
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
                      <button
                        type="button"
                        onClick={() => setProfileDraft(DEFAULT_COMPANY_PROFILE)}
                        className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-50"
                      >
                        Reset Default
                      </button>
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
                        logoUrl: profileDraft.logoUrl || DEFAULT_COMPANY_PROFILE.logoUrl,
                      }
                      setCompanyProfile(cleaned)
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
            ) : (
              <form
                onSubmit={async (e) => {
                  e.preventDefault()
                  setNewUserFeedback(null)
                  setIsCreatingUser(true)
                  try {
                    await createTeamUser(newUserForm)
                    const displayFullName = [newUserForm.givenName, newUserForm.surname]
                      .filter(Boolean)
                      .join(' ')
                      .trim()
                    setNewUserFeedback({
                      type: 'success',
                      text: `User "${displayFullName || newUserForm.email.trim()}" (${newUserForm.email.trim()}) added!`,
                    })
                    setNewUserForm({
                      userName: '',
                      email: '',
                      givenName: '',
                      surname: '',
                      contactNo: '',
                      password: '',
                      role: 'staff',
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
                  <input
                    type="password"
                    required
                    minLength={6}
                    value={newUserForm.password}
                    onChange={(e) =>
                      setNewUserForm((prev) => ({ ...prev, password: e.target.value }))
                    }
                    placeholder="Minimum 6 characters"
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 outline-none focus:border-[#2474E5]"
                  />
                </label>

                <label className="block text-xs font-semibold text-slate-700">
                  User Permission Role
                  <select
                    value={newUserForm.role}
                    onChange={(e) =>
                      setNewUserForm((prev) => ({ ...prev, role: e.target.value }))
                    }
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 outline-none focus:border-[#2474E5]"
                  >
                    <option value="staff">Staff (Cannot Delete Records)</option>
                    <option value="super_admin">Super Admin (Full Access + Delete)</option>
                  </select>
                </label>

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
                    onClick={() => setIsProfileModalOpen(false)}
                    className="rounded-lg border border-slate-200 px-3.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    Close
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
            )}
          </div>
        </div>
      )}

      {/* Compact Mobile Bottom Navigation Bar */}
      <nav className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-4 border-t border-slate-200 bg-white/95 backdrop-blur-xs lg:hidden">
        <button
          type="button"
          onClick={() => setActiveTab('dashboard')}
          className={`flex flex-col items-center justify-center gap-0.5 py-2 text-[10px] font-semibold ${
            activeTab === 'dashboard' ? 'text-slate-900' : 'text-slate-500'
          }`}
        >
          <LayoutDashboard className="h-4 w-4" />
          <span>Dashboard</span>
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('customers')}
          className={`flex flex-col items-center justify-center gap-0.5 py-2 text-[10px] font-semibold ${
            activeTab === 'customers' || activeTab === 'upload' ? 'text-slate-900' : 'text-slate-500'
          }`}
        >
          <Database className="h-4 w-4" />
          <span>Customers</span>
        </button>
        <button
          type="button"
          onClick={() => {
            setInitialViewingTravel(null)
            setActiveTab('travel')
          }}
          className={`flex flex-col items-center justify-center gap-0.5 py-2 text-[10px] font-semibold ${
            activeTab === 'plan' || activeTab === 'travel' ? 'text-slate-900' : 'text-slate-500'
          }`}
        >
          <CalendarDays className="h-4 w-4" />
          <span>Air Ticket</span>
        </button>
        <button
          type="button"
          onClick={() => {
            setInitialViewingVisa(null)
            setVisaStatusFilter('ALL')
            setVisaOpenAdd(false)
            setVisaResetKey((k) => k + 1)
            setActiveTab('visa')
          }}
          className={`flex flex-col items-center justify-center gap-0.5 py-2 text-[10px] font-semibold ${
            activeTab === 'visa' || activeTab === 'visa_stage' ? 'text-slate-900' : 'text-slate-500'
          }`}
        >
          <FileBadge2 className="h-4 w-4" />
          <span>Visa</span>
        </button>
      </nav>
    </div>
  )
}

export default function App() {
  const [session, setSession] = useState(null)
  const [authLoading, setAuthLoading] = useState(true)
  const [authError, setAuthError] = useState('')

  useEffect(() => {
    if (!isSupabaseConfigured || !supabase) {
      setAuthLoading(false)
      return undefined
    }

    let active = true
    supabase.auth.getSession()
      .then(({ data, error }) => {
        if (!active) return
        if (error) setAuthError(error.message)
        setSession(data.session)
        setAuthLoading(false)
      })
      .catch((error) => {
        if (!active) return
        setAuthError(error.message || 'Unable to load your session.')
        setAuthLoading(false)
      })

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      if (!active) return
      setSession(nextSession)
      setAuthError('')
      setAuthLoading(false)
    })

    return () => {
      active = false
      subscription.unsubscribe()
    }
  }, [])

  const handleSignIn = async (email, password) => {
    if (!supabase) return
    const { error } = await supabase.auth.signInWithPassword({ email, password })
    if (error) setAuthError(error.message)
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
    />
  )
}

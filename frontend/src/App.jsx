import { useCallback, useEffect, useRef, useState } from 'react'
import {
  AlertTriangle,
  CalendarDays,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Compass,
  Database,
  ExternalLink,
  FileBadge2,
  FileCheck2,
  FileUp,
  Layers,
  LayoutDashboard,
  Loader2,
  LogOut,
  Menu,
  UploadCloud,
  X,
  XCircle,
} from 'lucide-react'
import BirthdayDetailsSection from './components/BirthdayDetailsSection'
import BoardingPassSection from './components/BoardingPassSection'
import DashboardSection from './components/DashboardSection'
import ExpiringDetailsSection from './components/ExpiringDetailsSection'
import ExportSection, { formatMainDetailsAsText } from './components/ExportSection'
import FlightReportSection from './components/FlightReportSection'
import LoginScreen from './components/LoginScreen'
import ScanPassportModal, { EMPTY_FIELDS } from './components/ScanPassportModal'
import TravelCalendarSection from './components/TravelCalendarSection'
import VisaSection from './components/VisaSection'
import VisaStageDetailsSection from './components/VisaStageDetailsSection'
import {
  apiFetch,
  checkDatabaseHealth,
  clearAllPassportRecords,
  deletePassportRecord,
  deleteTravelEvent,
  deleteVisaRecord,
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
const VISA_STORAGE_KEY = 'gowithus_visa_records'
const BOARDING_STORAGE_KEY = 'gowithus_boarding_stages_v1'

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

const SESSION_TIMEOUT_KEY = 'gowithus_session_timeout_min'
const SESSION_TIMEOUT_OPTIONS = [
  { label: '15 min', value: 15 },
  { label: '30 min', value: 30 },
  { label: '1 hour', value: 60 },
  { label: '2 hours', value: 120 },
]

function PassportDashboard({ userId, onSessionExpired }) {
  const [activeTab, setActiveTab] = useState('dashboard') // 'dashboard' | 'customers' | 'upload' | 'expiring' | 'birthdays' | 'travel' | 'plan' | 'visa'
  const [expiringFilter, setExpiringFilter] = useState('within6m')
  const [visaStatusFilter, setVisaStatusFilter] = useState('ALL')
  const [initialViewingTravel, setInitialViewingTravel] = useState(null)
  const [initialViewingVisa, setInitialViewingVisa] = useState(null)
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false)
  const [sessionTimeoutMin, setSessionTimeoutMin] = useState(() => {
    const saved = Number(localStorage.getItem(SESSION_TIMEOUT_KEY))
    return [15, 30, 60, 120].includes(saved) ? saved : 30
  })
  const [remainingSeconds, setRemainingSeconds] = useState(() => {
    const saved = Number(localStorage.getItem(SESSION_TIMEOUT_KEY))
    return ([15, 30, 60, 120].includes(saved) ? saved : 30) * 60
  })
  const lastActivityRef = useRef(Date.now())
  const [dailyAgendaIndex, setDailyAgendaIndex] = useState(() => getDailyAgendaIndex())
  const dailyAgenda = DAILY_TRAVEL_AGENDAS[dailyAgendaIndex]

  useEffect(() => {
    lastActivityRef.current = Date.now()
    const markActive = () => {
      lastActivityRef.current = Date.now()
    }
    const events = ['mousemove', 'mousedown', 'keydown', 'touchstart', 'scroll']
    for (const ev of events) {
      window.addEventListener(ev, markActive, { passive: true })
    }

    const interval = setInterval(() => {
      const timeoutMs = sessionTimeoutMin * 60 * 1000
      const elapsed = Date.now() - lastActivityRef.current
      const leftSec = Math.max(0, Math.ceil((timeoutMs - elapsed) / 1000))
      setRemainingSeconds(leftSec)
      if (elapsed >= timeoutMs) {
        clearInterval(interval)
        if (onSessionExpired) {
          onSessionExpired()
        } else if (supabase) {
          supabase.auth.signOut()
        }
      }
    }, 1000)

    return () => {
      clearInterval(interval)
      for (const ev of events) {
        window.removeEventListener(ev, markActive)
      }
    }
  }, [sessionTimeoutMin, onSessionExpired])

  const formatCountdown = (totalSec) => {
    const mins = Math.floor(totalSec / 60)
    const secs = totalSec % 60
    return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`
  }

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
  const [boardingStages, setBoardingStages] = useState(() =>
    readUserStorage(userId, BOARDING_STORAGE_KEY, {})
  )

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
      localStorage.setItem(
        getUserStorageKey(userId, STORAGE_KEY),
        JSON.stringify(confirmedRecords)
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
          setConfirmedRecords(remoteRecords)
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
                    },
                    initialFields: {
                      ...EMPTY_FIELDS,
                      ...r.fields,
                      address: r.additional_fields?.address || r.fields?.address || '',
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
            },
            initialFields: {
              ...EMPTY_FIELDS,
              ...r.fields,
              address: r.additional_fields?.address || r.fields?.address || '',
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
      setQueue((prev) =>
        prev.map((it) =>
          it.id === activeItem.id
            ? {
                ...it,
                previewUrl: r.preview_url,
                fields: { ...EMPTY_FIELDS, ...r.fields },
                initialFields: { ...EMPTY_FIELDS, ...r.fields },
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
                rotation: nextRotation,
                enhance: nextEnhance,
              }
            : it
        )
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

  const handleConfirm = () => {
    if (!activeItem) return
    // Store text-only 9 main passenger fields
    const payload = { ...activeItem.fields }
    const remaining = queue.filter((it) => it.id !== activeItem.id)

    if (activeItem.editingRecordId) {
      const targetId = activeItem.editingRecordId
      setConfirmedRecords((prev) =>
        prev.map((rec) =>
          rec.id === targetId
            ? { ...rec, ...payload }
            : rec
        )
      )
      if (isSupabaseConfigured) {
        updatePassportRecord(targetId, payload).catch((err) => {
          console.error('Failed to update record in Supabase:', err)
          showToast('Saved locally, but failed to sync update to Supabase.', 'error')
        })
      }
      showToast('Passenger record updated.')
      setQueue(remaining)
      setActiveId(remaining.length > 0 ? remaining[0].id : null)
      return
    }

    const newId = makeId()
    let recordToSave = {
      id: newId,
      ...payload,
      company_name: (payload.company_name || '').trim(),
    }

    if (familyMode && familyHead) {
      const matchInfo = checkFamilyMatch(payload, familyHead)
      recordToSave = {
        ...recordToSave,
        familyHeadId: familyHead.id,
        familyHeadName: `${familyHead.first_name} ${familyHead.last_name}`.trim(),
        familyRole: 'Member',
        familyMatchReason: matchInfo?.reason || '',
        familyMatched: Boolean(matchInfo?.matched),
      }
      setConfirmedRecords((prev) => [...prev, recordToSave])
      if (isSupabaseConfigured) {
        upsertPassportRecord(recordToSave).catch((err) => {
          console.error('Failed to save family member to Supabase:', err)
          showToast('Saved locally, but failed to sync to Supabase.', 'error')
        })
      }
      showToast(
        matchInfo?.matched
          ? 'Family member matched & stored.'
          : 'Passenger stored under family group.'
      )
    } else {
      // First/standalone passenger: mark as potential Family Head and ask Add Family Members or Skip
      recordToSave = {
        ...recordToSave,
        familyHeadId: newId,
        familyHeadName: `${payload.first_name} ${payload.last_name}`.trim(),
        familyRole: familyMode ? 'Head' : '',
      }
      setConfirmedRecords((prev) => [...prev, recordToSave])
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
        })
        showToast('Family Head saved! Now upload family member passport(s).')
      } else if (remaining.length === 0) {
        setFamilyPromptRecord({
          id: newId,
          first_name: payload.first_name,
          last_name: payload.last_name,
        })
        showToast('Passenger record saved!')
      } else {
        showToast('Passenger record confirmed and added to Stored Data.')
      }
    }

    // Advance to next queued passport if any
    setQueue(remaining)
    setActiveId(remaining.length > 0 ? remaining[0].id : null)
  }

  const handleCloseScanner = () => {
    if (!activeItem) return
    const remaining = queue.filter((it) => it.id !== activeItem.id)
    setQueue(remaining)
    setActiveId(remaining.length > 0 ? remaining[0].id : null)
  }

  const handleEditRecord = (rec) => {
    setActiveTab('upload')
    const editId = makeId()
    const item = {
      id: editId,
      editingRecordId: rec.id,
      file: null,
      filename: `${rec.first_name || 'Passenger'} ${rec.last_name || ''}`.trim(),
      previewUrl: '',
      fields: {
        title: rec.title || '',
        first_name: rec.first_name || '',
        last_name: rec.last_name || '',
        date_of_birth: rec.date_of_birth || '',
        nationality: rec.nationality || '',
        passport_number: rec.passport_number || '',
        issue_date: rec.issue_date || '',
        expiry_date: rec.expiry_date || '',
        issue_country: rec.issue_country || '',
        company_name: rec.company_name || '',
        phone_number: rec.phone_number || '',
        email_address: rec.email_address || '',
        address: rec.address || '',
        passport_photo: rec.passport_photo || '',
      },
      fieldStatus: {},
      warnings: [],
      mrzFound: true,
      overallConfidence: null,
      pageIndex: 0,
      pageCount: 1,
      rotation: 0,
      enhance: true,
    }
    setQueue((prev) => [item, ...prev])
    setActiveId(editId)
    setActiveTab('upload')
    window.scrollTo({ top: 0, behavior: 'smooth' })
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

      {/* Top App Bar */}
      <header className="sticky top-0 z-30 border-b border-[#00AEEF]/25 bg-white shadow-2xs">
        <div className="h-1 w-full bg-gradient-to-r from-[#00529B] via-[#00AEEF] to-[#FACC15]" />
        <div className="flex items-center justify-between gap-3 px-3 py-2 sm:px-5">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileMenuOpen((v) => !v)}
              className="flex h-8 w-8 items-center justify-center rounded-lg border border-sky-200 bg-sky-50 text-[#00529B] hover:bg-sky-100 lg:hidden"
              aria-label="Toggle navigation menu"
            >
              {mobileMenuOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
            </button>
            <img
              src="/gowithus-logo.png"
              alt="Go With Us.in"
              className="h-10 w-auto shrink-0 object-contain sm:h-11"
            />
            <div className="hidden border-l border-slate-200 pl-3 sm:block">
              <h1 className="text-sm font-extrabold tracking-tight text-[#00529B] sm:text-base">
                Go With Us Holidays
              </h1>
              <p className="text-[10px] font-semibold uppercase tracking-wider text-[#00AEEF]">
                Travel • Passports • Visas • Boarding
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <div
              className="hidden items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-[11px] text-slate-600 sm:flex"
              title="Session auto-logout period"
            >
              <span className="font-semibold text-slate-500">Session:</span>
              <select
                value={sessionTimeoutMin}
                onChange={(e) => {
                  const val = Number(e.target.value)
                  setSessionTimeoutMin(val)
                  localStorage.setItem(SESSION_TIMEOUT_KEY, String(val))
                  lastActivityRef.current = Date.now()
                }}
                aria-label="Session expiry period"
                className="bg-transparent font-bold text-[#00529B] outline-none cursor-pointer"
              >
                {SESSION_TIMEOUT_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
              <span className="font-mono text-[10px] text-slate-400">
                ({formatCountdown(remainingSeconds)})
              </span>
            </div>

            <button
              type="button"
              onClick={() => {
                setDbStatus('checking')
                checkDatabaseHealth().then((ok) =>
                  setDbStatus(ok ? 'active' : 'inactive')
                )
              }}
              title={
                dbStatus === 'active'
                  ? 'Database Active (click to re-check)'
                  : dbStatus === 'inactive'
                    ? 'Database Deactivated (click to re-check)'
                    : 'Checking Database...'
              }
              aria-label={
                dbStatus === 'active'
                  ? 'Database Active'
                  : dbStatus === 'inactive'
                    ? 'Database Deactivated'
                    : 'Checking Database'
              }
              className="flex h-8 w-8 items-center justify-center rounded-full border border-slate-200 bg-white shadow-2xs transition hover:bg-slate-50"
            >
              <span
                className={`inline-flex h-3 w-3 rounded-full ${
                  dbStatus === 'active'
                    ? 'bg-emerald-500'
                    : dbStatus === 'inactive'
                      ? 'bg-red-500'
                      : 'bg-slate-400'
                }`}
              />
            </button>

            <button
              type="button"
              onClick={async () => {
                const { error } = await supabase.auth.signOut()
                if (error) showToast(error.message, 'error')
              }}
              title="Logout"
              aria-label="Logout"
              className="flex h-8 items-center gap-1.5 rounded-lg border border-red-200 bg-red-50 px-2.5 text-xs font-bold text-red-700 shadow-2xs transition hover:bg-red-100"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span>Logout</span>
            </button>
          </div>
        </div>
      </header>

      <div className="flex min-h-[calc(100vh-69px)]">
        {/* Mobile Sidebar Backdrop */}
        {mobileMenuOpen && (
          <div
            onClick={() => setMobileMenuOpen(false)}
            className="fixed inset-0 z-30 bg-slate-900/30 backdrop-blur-[1px] lg:hidden"
          />
        )}

        {/* Left Side Panel Menu (GoWithUs Royal Blue) */}
        <aside
          className={`fixed inset-y-0 left-0 z-40 flex w-56 shrink-0 flex-col justify-between bg-gradient-to-b from-[#004B8D] via-[#0059A8] to-[#003A70] pt-4 text-white shadow-lg transition-transform lg:static lg:translate-x-0 ${
            mobileMenuOpen ? 'translate-x-0' : '-translate-x-full'
          }`}
        >
          <div className="px-3">
            <p className="mb-2 px-3 text-[10px] font-bold uppercase tracking-widest text-sky-200/80">
              Travel Desk
            </p>
            <nav className="space-y-1.5">
              <button
                type="button"
                onClick={() => {
                  setActiveTab('dashboard')
                  setMobileMenuOpen(false)
                }}
                className={`flex w-full items-center justify-between rounded-xl px-3.5 py-2.5 text-sm font-semibold transition ${
                  activeTab === 'dashboard'
                    ? 'bg-white text-[#00529B] shadow-[0_0_16px_rgba(255,255,255,0.45)]'
                    : 'text-sky-100 hover:bg-white/10 hover:text-white'
                }`}
              >
                <span className="inline-flex items-center gap-2.5">
                  <LayoutDashboard className="h-4 w-4" />
                  <span>Dashboard</span>
                </span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setActiveTab('customers')
                  setMobileMenuOpen(false)
                }}
                className={`flex w-full items-center justify-between rounded-xl px-3.5 py-2.5 text-sm font-semibold transition ${
                  activeTab === 'customers' || activeTab === 'upload'
                    ? 'bg-white text-[#00529B] shadow-[0_0_16px_rgba(255,255,255,0.45)]'
                    : 'text-sky-100 hover:bg-white/10 hover:text-white'
                }`}
              >
                <span className="inline-flex items-center gap-2.5">
                  <Database className="h-4 w-4" />
                  <span>Customer Data</span>
                </span>
                <span
                  className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${
                    activeTab === 'customers' || activeTab === 'upload'
                      ? 'bg-[#00529B]/10 text-[#00529B]'
                      : 'bg-white/15 text-white'
                  }`}
                >
                  {confirmedRecords.length}
                </span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setInitialViewingTravel(null)
                  setActiveTab('plan')
                  setMobileMenuOpen(false)
                }}
                className={`flex w-full items-center justify-between rounded-xl px-3.5 py-2.5 text-sm font-semibold transition ${
                  activeTab === 'plan'
                    ? 'bg-white text-[#00529B] shadow-[0_0_16px_rgba(255,255,255,0.45)]'
                    : 'text-sky-100 hover:bg-white/10 hover:text-white'
                }`}
              >
                <span className="inline-flex items-center gap-2.5">
                  <CalendarDays className="h-4 w-4" />
                  <span>Travel Plan</span>
                </span>
                <span
                  className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${
                    activeTab === 'plan'
                      ? 'bg-[#00529B]/10 text-[#00529B]'
                      : 'bg-white/15 text-white'
                  }`}
                >
                  {travelEvents.length}
                </span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setInitialViewingVisa(null)
                  setVisaStatusFilter('ALL')
                  setActiveTab('visa')
                  setMobileMenuOpen(false)
                }}
                className={`flex w-full items-center justify-between rounded-xl px-3.5 py-2.5 text-sm font-semibold transition ${
                  activeTab === 'visa'
                    ? 'bg-white text-[#00529B] shadow-[0_0_16px_rgba(255,255,255,0.45)]'
                    : 'text-sky-100 hover:bg-white/10 hover:text-white'
                }`}
              >
                <span className="inline-flex items-center gap-2.5">
                  <FileBadge2 className="h-4 w-4" />
                  <span>Visa</span>
                </span>
                <span
                  className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${
                    activeTab === 'visa'
                      ? 'bg-[#00529B]/10 text-[#00529B]'
                      : 'bg-white/15 text-white'
                  }`}
                >
                  {visaRecords.length}
                </span>
              </button>
            </nav>
          </div>

          <div className="border-t border-white/15 p-3.5">
            <div className="rounded-xl border border-white/15 bg-white/10 p-3 text-xs text-sky-50 backdrop-blur-xs">
              <p className="font-bold text-[#FACC15]">Our Services</p>
              <p className="mt-1 text-[10px] leading-relaxed text-sky-100/90">
                Air Tickets • Passport &amp; Visa • Hotel • Holidays • Cruises • Forex • Travel Insurance
              </p>
              <p className="mt-2 border-t border-white/15 pt-1.5 text-[10px] text-sky-200">
                {confirmedRecords.length} customer(s) • {travelEvents.length} trip(s)
              </p>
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
              visaRecords={visaRecords}
              boardingStages={boardingStages}
              onNavigate={(tab) => setActiveTab(tab)}
              onViewExpiring={(mode) => {
                setExpiringFilter(mode || 'within6m')
                setActiveTab('expiring')
              }}
              onViewBirthdays={() => setActiveTab('birthdays')}
              onViewBoardingPass={() => setActiveTab('boarding_pass')}
              onViewReport={() => setActiveTab('flight_report')}
              onViewTravelCalendar={() => setActiveTab('travel')}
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
              key={`${visaStatusFilter}-${initialViewingVisa?.id || 'list'}`}
              visas={visaRecords}
              records={confirmedRecords}
              countries={countries}
              initialStatusFilter={visaStatusFilter}
              initialViewingVisa={initialViewingVisa}
              onSaveVisa={async (v, prevStatus, forceSendEmail = false) => {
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
                if ((forceSendEmail || prevStatus !== v.status) && v.customer_email) {
                  try {
                    const resp = await apiFetch('/api/visa/notify-status', {
                      method: 'POST',
                      headers: { 'Content-Type': 'application/json' },
                      body: JSON.stringify({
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
              onDeleteVisa={(id) => {
                setVisaRecords((prev) => prev.filter((v) => v.id !== id))
                if (isSupabaseConfigured) {
                  deleteVisaRecord(id).catch((err) => {
                    console.error('Failed to delete visa record from Supabase:', err)
                  })
                }
              }}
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
              onDeleteEvent={(id) => {
                setTravelEvents((prev) => prev.filter((e) => e.id !== id))
                if (isSupabaseConfigured) {
                  deleteTravelEvent(id).catch((err) => {
                    console.error('Failed to delete travel event from Supabase:', err)
                  })
                }
              }}
            />
          )}

          {/* Travel Calendar Page */}
          {activeTab === 'travel' && (
            <TravelCalendarSection
              events={travelEvents}
              records={confirmedRecords}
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
              onDeleteEvent={(id) => {
                setTravelEvents((prev) => prev.filter((e) => e.id !== id))
                if (isSupabaseConfigured) {
                  deleteTravelEvent(id).catch((err) => {
                    console.error('Failed to delete travel event from Supabase:', err)
                  })
                }
              }}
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

          {/* Scan & Upload Page */}
          {activeTab === 'upload' && (
            <>
              <div className="flex items-center justify-between">
                <button
                  type="button"
                  onClick={() => setActiveTab('customers')}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 shadow-2xs transition hover:bg-slate-50"
                >
                  <span>← Back to Customer Data</span>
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
              records={confirmedRecords}
              travelEvents={travelEvents}
              visaRecords={visaRecords}
              isDownloading={isDownloading}
              copiedId={copiedId}
              onCopyOne={handleCopyOne}
              onCopyAllMain={handleCopyAllMain}
              onDownloadExcel={handleDownloadExcel}
              onScanNew={() => {
                setIsUploadExpanded(true)
                setActiveTab('upload')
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
              onEditRecord={handleEditRecord}
              onDeleteRecord={(id) => {
                setConfirmedRecords((prev) => prev.filter((r) => r.id !== id))
                if (isSupabaseConfigured) {
                  deletePassportRecord(id).catch((err) => {
                    console.error('Failed to delete record from Supabase:', err)
                    showToast('Deleted locally, but failed to delete from Supabase.', 'error')
                  })
                }
              }}
              onClearAll={() => {
                setConfirmedRecords([])
                if (isSupabaseConfigured) {
                  clearAllPassportRecords().catch((err) => {
                    console.error('Failed to clear records from Supabase:', err)
                    showToast('Cleared locally, but failed to clear Supabase.', 'error')
                  })
                }
              }}
            />
          )}

          {/* Travel Desk Daily Motivation & Agenda Footer */}
          <footer className="mt-6 overflow-hidden rounded-xl border border-sky-200/70 bg-white shadow-2xs">
            <div className="bg-gradient-to-r from-[#00529B] via-[#0077CC] to-[#00AEEF] px-4 py-2.5 text-[11px] text-white">
              <div className="flex flex-col gap-1.5 sm:flex-row sm:items-center sm:justify-between">
                <span className="shrink-0 font-bold tracking-wide text-[#FACC15]">
                  GO WITH US TRAVEL DESK
                </span>
                <div className="flex flex-wrap items-center gap-2 sm:justify-end">
                  <span className="inline-flex items-center gap-1 rounded-full bg-white/20 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-white">
                    <Compass className="h-3 w-3" />
                    {dailyAgenda.category}
                  </span>
                  <span className="text-sky-50">
                    “{dailyAgenda.quote}”
                  </span>
                </div>
              </div>
            </div>
          </footer>
        </main>
      </div>

      {/* Compact Mobile Bottom Navigation Bar */}
      <nav className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-4 border-t border-slate-200 bg-white/95 backdrop-blur-xs lg:hidden">
        <button
          type="button"
          onClick={() => setActiveTab('dashboard')}
          className={`flex flex-col items-center justify-center gap-0.5 py-2 text-[10px] font-semibold ${
            activeTab === 'dashboard' ? 'text-blue-600' : 'text-slate-500'
          }`}
        >
          <LayoutDashboard className="h-4 w-4" />
          <span>Dashboard</span>
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('customers')}
          className={`flex flex-col items-center justify-center gap-0.5 py-2 text-[10px] font-semibold ${
            activeTab === 'customers' || activeTab === 'upload' ? 'text-blue-600' : 'text-slate-500'
          }`}
        >
          <Database className="h-4 w-4" />
          <span>Customers</span>
        </button>
        <button
          type="button"
          onClick={() => {
            setInitialViewingTravel(null)
            setActiveTab('plan')
          }}
          className={`flex flex-col items-center justify-center gap-0.5 py-2 text-[10px] font-semibold ${
            activeTab === 'plan' || activeTab === 'travel' ? 'text-blue-600' : 'text-slate-500'
          }`}
        >
          <CalendarDays className="h-4 w-4" />
          <span>Travel</span>
        </button>
        <button
          type="button"
          onClick={() => {
            setInitialViewingVisa(null)
            setVisaStatusFilter('ALL')
            setActiveTab('visa')
          }}
          className={`flex flex-col items-center justify-center gap-0.5 py-2 text-[10px] font-semibold ${
            activeTab === 'visa' || activeTab === 'visa_stage' ? 'text-blue-600' : 'text-slate-500'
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

  const handleSessionExpired = useCallback(async () => {
    if (!supabase) return
    await supabase.auth.signOut()
    setAuthError('Session expired due to inactivity. Please sign in again.')
  }, [])

  return <PassportDashboard key={session.user.id} userId={session.user.id} onSessionExpired={handleSessionExpired} />
}

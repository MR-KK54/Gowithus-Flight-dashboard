import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  AlertTriangle,
  ArrowLeft,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  Eye,
  FileText,
  Loader2,
  MapPin,
  MoreVertical,
  Move,
  Pencil,
  Plane,
  Plus,
  RefreshCw,
  RotateCcw,
  RotateCw,
  Search,
  ShieldCheck,
  Trash2,
  UploadCloud,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react'
import DateField from './DateField'
import { apiFetch, scheduleDailyFlightSlotChecks } from '../lib/supabase'
import { renderPdfToImages } from '../lib/pdfPreview'

function parseDdmmyyyy(val) {
  const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec((val || '').trim())
  if (!m) return null
  const day = Number(m[1])
  const month = Number(m[2]) - 1
  const year = Number(m[3])
  const d = new Date(year, month, day)
  if (d.getFullYear() !== year || d.getMonth() !== month || d.getDate() !== day) {
    return null
  }
  return d
}

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const ISSUE_FROM_OPTIONS = ['Air India', 'IndiGo', 'Aerticket', 'Alhind', 'TBO', 'Scoot']

function inferCompanyFromFlight(flightNo, currentPortal = '') {
  const flt = String(flightNo || '').trim().toUpperCase()
  if (flt.startsWith('6E')) return 'IndiGo'
  if (flt.startsWith('TR')) return 'Scoot'
  if (flt.startsWith('AI')) return 'Air India'
  return currentPortal || ''
}
const TICKET_DRAFT_KEY = 'gowithus_new_ticket_draft_v1'

function readTicketDraft() {
  try {
    const raw = localStorage.getItem(TICKET_DRAFT_KEY)
    return raw ? JSON.parse(raw) : {}
  } catch {
    return {}
  }
}

export default function TravelCalendarSection({
  events,
  records,
  schedulesOnly = false,
  openAddInitially = false,
  initialViewingEvent = null,
  onBack,
  onAddEvent,
  onUpdateEvent,
  onDeleteEvent,
  acknowledgedFlightAlerts = [],
  onAcknowledgeFlightAlert,
  onDraftChange,
  onQuickSaveDomesticCustomer,
}) {
  const today = new Date()
  const [viewYear, setViewYear] = useState(today.getFullYear())
  const [viewMonth, setViewMonth] = useState(today.getMonth())
  const [selectedDay, setSelectedDay] = useState(null)
  const [scheduleScope, setScheduleScope] = useState('month') // 'today' | 'month' | 'all'
  const [viewingEvent, setViewingEvent] = useState(initialViewingEvent)
  const [searchQuery, setSearchQuery] = useState('')
  const [showAddForm, setShowAddForm] = useState(Boolean(openAddInitially))
  const [editingEventId, setEditingEventId] = useState(null)
  const [openActionMenu, setOpenActionMenu] = useState(null) // { ev, top, right }
  const [ackModalState, setAckModalState] = useState(null)
  const [ackByName, setAckByName] = useState('')

  const findAckEntry = (key) =>
    key
      ? acknowledgedFlightAlerts.find((item) =>
          typeof item === 'string' ? item === key : item?.key === key
        )
      : null

  const openAcknowledgeModal = (ev, alertKey, message) => {
    setAckByName('')
    setAckModalState({
      alertKey,
      passengerName: ev?.passenger_name || 'Passenger',
      flightNumber: ev?.flight_number || '',
      message: message || 'Flight timing/date changed',
    })
  }

  useEffect(() => {
    if (!openActionMenu) return
    const closeMenu = () => setOpenActionMenu(null)
    document.addEventListener('click', closeMenu)
    return () => document.removeEventListener('click', closeMenu)
  }, [openActionMenu])

  useEffect(() => {
    if (openAddInitially) {
      setShowAddForm(true)
    }
  }, [openAddInitially])
  const [isScanningTicket, setIsScanningTicket] = useState(false)
  const [ticketError, setTicketError] = useState('')
  const [ticketDocDataUrl, setTicketDocDataUrl] = useState('')
  const [ticketPreviewImage, setTicketPreviewImage] = useState('')
  const [ticketPages, setTicketPages] = useState([])
  const [ticketPageIndex, setTicketPageIndex] = useState(0)
  const [ticketFileName, setTicketFileName] = useState('ticket.pdf')
  const [ticketZoom, setTicketZoom] = useState(1)
  const [ticketRotation, setTicketRotation] = useState(0)
  const [ticketPan, setTicketPan] = useState({ x: 0, y: 0 })
  const [ticketMoveMode, setTicketMoveMode] = useState(false)
  const [isTicketDragging, setIsTicketDragging] = useState(false)

  useEffect(() => {
    if (
      !ticketDocDataUrl ||
      !ticketDocDataUrl.startsWith('data:application/pdf') ||
      ticketPages.length > 0
    ) {
      return
    }
    let cancelled = false
    renderPdfToImages(ticketDocDataUrl)
      .then((pages) => {
        if (!cancelled && pages.length > 0) {
          setTicketPages(pages)
          setTicketPageIndex(0)
          setTicketPreviewImage(pages[0].preview_url)
        }
      })
      .catch(() => {
        // ignore and keep embed fallback
      })
    return () => {
      cancelled = true
    }
  }, [ticketDocDataUrl, ticketPages.length])
  const [isTicketDragOver, setIsTicketDragOver] = useState(false)
  const ticketDragStartRef = useRef({ x: 0, y: 0 })
  const ticketInputRef = useRef(null)

  const [liveCheckLoading, setLiveCheckLoading] = useState(false)
  const [liveFlightResults, setLiveFlightResults] = useState({})
  const [liveCheckError, setLiveCheckError] = useState('')

  const getGoogleFlightUrl = (fn, dateStr) =>
    `https://www.google.com/search?q=${encodeURIComponent(`${fn || ''} ${dateStr || ''} flight status`.trim())}`

  const handleCheckLiveFlights = useCallback(async (targetEvents) => {
    const todayStart = new Date()
    todayStart.setHours(0, 0, 0, 0)
    const flightsToCheck = []
    for (const ev of targetEvents || []) {
      const depDate = parseDdmmyyyy(ev.travel_date)
      if ((ev.flight_number || '').trim() && (!depDate || depDate >= todayStart)) {
        flightsToCheck.push({
          id: ev.id,
          flight_number: ev.flight_number || '',
          travel_date: ev.travel_date || '',
          departure_time: ev.departure_time || '',
          arrival_time: ev.arrival_time || '',
          travel_from: ev.travel_from || '',
          travel_to: ev.travel_to || ev.destination || '',
        })
      }
      const retFn = (ev.return_flight_number || '').trim()
      const retDate = parseDdmmyyyy(ev.return_date || ev.travel_date)
      if ((retFn || ev.return_date) && (!retDate || retDate >= todayStart)) {
        flightsToCheck.push({
          id: `${ev.id}-return`,
          flight_number: retFn || ev.flight_number || '',
          travel_date: ev.return_date || ev.travel_date || '',
          departure_time: ev.return_departure_time || '',
          arrival_time: ev.return_arrival_time || '',
          travel_from: ev.return_from || ev.travel_to || '',
          travel_to: ev.return_to || ev.travel_from || '',
        })
      }
    }
    if (flightsToCheck.length === 0) {
      return
    }
    setLiveCheckLoading(true)
    setLiveCheckError('')
    try {
      const res = await apiFetch('/api/flights/check-live', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ flights: flightsToCheck }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        throw new Error(data.detail || `Live check failed (${res.status})`)
      }
      setLiveFlightResults((prev) => {
        const next = { ...prev }
        for (const item of data.results || []) {
          if (item.id) next[item.id] = item
        }
        return next
      })
    } catch (err) {
      setLiveCheckError(err.message || 'Failed to check live flight timing.')
    } finally {
      setLiveCheckLoading(false)
    }
  }, [])

  const ticketDraft = useMemo(() => readTicketDraft(), [])
  const [selectedCustomerId, setSelectedCustomerId] = useState(ticketDraft.selectedCustomerId || '')
  const [clientSearchQuery, setClientSearchQuery] = useState('')
  const [passengerName, setPassengerName] = useState(ticketDraft.passengerName || '')
  const [passengerCount, setPassengerCount] = useState(ticketDraft.passengerCount || 1)
  const [passengersList, setPassengersList] = useState(
    Array.isArray(ticketDraft.passengersList) ? ticketDraft.passengersList : []
  )
  const [flightNumber, setFlightNumber] = useState(ticketDraft.flightNumber || '')
  const [travelFrom, setTravelFrom] = useState(ticketDraft.travelFrom || '')
  const [travelTo, setTravelTo] = useState(ticketDraft.travelTo || '')
  const [pnr, setPnr] = useState(ticketDraft.pnr || '')
  const [travelDate, setTravelDate] = useState(ticketDraft.travelDate || '')
  const [returnDate, setReturnDate] = useState(ticketDraft.returnDate || '')
  const [departureTime, setDepartureTime] = useState(ticketDraft.departureTime || '')
  const [arrivalTime, setArrivalTime] = useState(ticketDraft.arrivalTime || '')
  const [issueFrom, setIssueFrom] = useState(ticketDraft.issueFrom || '')
  const [notes, setNotes] = useState(ticketDraft.notes || '')
  const [tripType, setTripType] = useState(ticketDraft.tripType || 'one_way') // 'one_way' | 'round_trip'
  const [returnFlightNumber, setReturnFlightNumber] = useState(ticketDraft.returnFlightNumber || '')
  const [returnPnr, setReturnPnr] = useState(ticketDraft.returnPnr || '')
  const [returnFrom, setReturnFrom] = useState(ticketDraft.returnFrom || '')
  const [returnTo, setReturnTo] = useState(ticketDraft.returnTo || '')
  const [returnDepartureTime, setReturnDepartureTime] = useState(ticketDraft.returnDepartureTime || '')
  const [returnArrivalTime, setReturnArrivalTime] = useState(ticketDraft.returnArrivalTime || '')
  const [isVerified, setIsVerified] = useState(false)

  useEffect(() => {
    if (editingEventId) return
    const hasDraft = Boolean(
      passengerName.trim() ||
        flightNumber.trim() ||
        travelFrom.trim() ||
        travelTo.trim() ||
        pnr.trim() ||
        travelDate.trim() ||
        returnDate.trim() ||
        departureTime.trim() ||
        arrivalTime.trim() ||
        issueFrom ||
        notes.trim() ||
        returnFlightNumber.trim() ||
        returnPnr.trim() ||
        returnFrom.trim() ||
        returnTo.trim() ||
        selectedCustomerId
    )
    if (!hasDraft) {
      try {
        localStorage.removeItem(TICKET_DRAFT_KEY)
      } catch {
        // ignore
      }
      onDraftChange?.(false)
      return
    }
    try {
      localStorage.setItem(
        TICKET_DRAFT_KEY,
        JSON.stringify({
          selectedCustomerId,
          passengerName,
          passengerCount,
          passengersList,
          flightNumber,
          travelFrom,
          travelTo,
          pnr,
          travelDate,
          returnDate,
          departureTime,
          arrivalTime,
          issueFrom,
          notes,
          tripType,
          returnFlightNumber,
          returnPnr,
          returnFrom,
          returnTo,
          returnDepartureTime,
          returnArrivalTime,
        })
      )
    } catch {
      // ignore quota errors
    }
    onDraftChange?.(true)
  }, [
    editingEventId,
    selectedCustomerId,
    passengerName,
    passengerCount,
    passengersList,
    flightNumber,
    travelFrom,
    travelTo,
    pnr,
    travelDate,
    returnDate,
    departureTime,
    arrivalTime,
    issueFrom,
    notes,
    tripType,
    returnFlightNumber,
    returnPnr,
    returnFrom,
    returnTo,
    returnDepartureTime,
    returnArrivalTime,
    onDraftChange,
  ])

  const monthLabel = new Date(viewYear, viewMonth, 1).toLocaleString('en-US', {
    month: 'long',
    year: 'numeric',
  })

  const calendarCells = useMemo(() => {
    const firstDay = new Date(viewYear, viewMonth, 1).getDay()
    const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate()
    const prevMonthDays = new Date(viewYear, viewMonth, 0).getDate()
    const cells = []
    for (let i = firstDay - 1; i >= 0; i--) {
      cells.push({ day: prevMonthDays - i, offset: -1 })
    }
    for (let d = 1; d <= daysInMonth; d++) {
      cells.push({ day: d, offset: 0 })
    }
    let nextDay = 1
    while (cells.length % 7 !== 0) {
      cells.push({ day: nextDay++, offset: 1 })
    }
    return cells
  }, [viewYear, viewMonth])

  const upcomingEvents = useMemo(() => {
    const todayStart = new Date()
    todayStart.setHours(0, 0, 0, 0)
    return (events || []).filter((ev) => {
      const dep = parseDdmmyyyy(ev.travel_date)
      const ret = parseDdmmyyyy(ev.return_date)
      return Boolean((dep && dep >= todayStart) || (ret && ret >= todayStart))
    })
  }, [events])

  const eventsByDay = useMemo(() => {
    const map = new Map()
    const pushDay = (dt, ev, kind) => {
      if (!dt || dt.getFullYear() !== viewYear || dt.getMonth() !== viewMonth) return
      const day = dt.getDate()
      if (!map.has(day)) map.set(day, [])
      map.get(day).push({ ev, kind })
    }
    const list = events || []
    const hasEarlierOutbound = (ev) => {
      const evDt = parseDdmmyyyy(ev.travel_date)
      const from = (ev.travel_from || '').trim().toUpperCase()
      const to = (ev.travel_to || '').trim().toUpperCase()
      const name = (ev.passenger_name || '').trim().toLowerCase()
      if (!evDt || !from || !to || from === to || !name) return false
      return list.some((other) => {
        if (other.id === ev.id) return false
        const otherDt = parseDdmmyyyy(other.travel_date)
        if (!otherDt || otherDt > evDt) return false
        const oFrom = (other.travel_from || '').trim().toUpperCase()
        const oTo = (other.travel_to || '').trim().toUpperCase()
        const oName = (other.passenger_name || '').trim().toLowerCase()
        return oName === name && oFrom === to && oTo === from
      })
    }
    for (const ev of list) {
      const isRet = ev.trip_type === 'return_only' || (ev.trip_type !== 'round_trip' && hasEarlierOutbound(ev))
      pushDay(
        parseDdmmyyyy(ev.travel_date),
        ev,
        isRet ? 'return' : 'depart'
      )
      if (ev.return_date) {
        pushDay(parseDdmmyyyy(ev.return_date), ev, 'return')
      }
    }
    return map
  }, [events, viewYear, viewMonth])

  const selectedDateLabel = selectedDay
    ? `${String(selectedDay).padStart(2, '0')}/${String(viewMonth + 1).padStart(2, '0')}/${viewYear}`
    : ''

  const filteredEvents = useMemo(() => {
    const q = searchQuery.trim().toLowerCase()
    const todayStart = new Date()
    todayStart.setHours(0, 0, 0, 0)
    const todayLabel = `${String(todayStart.getDate()).padStart(2, '0')}/${String(
      todayStart.getMonth() + 1
    ).padStart(2, '0')}/${todayStart.getFullYear()}`

    const sourceList = scheduleScope === 'all' ? upcomingEvents : (events || [])
    const list = sourceList.filter((ev) => {
      if (selectedDateLabel) {
        const matchesDate =
          ev.travel_date === selectedDateLabel || ev.return_date === selectedDateLabel
        if (!matchesDate) return false
      } else if (scheduleScope === 'today') {
        if (ev.travel_date !== todayLabel && ev.return_date !== todayLabel) return false
      } else if (scheduleScope === 'month') {
        const dt = parseDdmmyyyy(ev.travel_date)
        const retDt = parseDdmmyyyy(ev.return_date)
        const inMonth =
          (dt && dt.getFullYear() === viewYear && dt.getMonth() === viewMonth) ||
          (retDt && retDt.getFullYear() === viewYear && retDt.getMonth() === viewMonth)
        if (!inMonth) return false
      }
      if (!q) return true
      const hay = [
        ev.passenger_name,
        ev.flight_number,
        ev.return_flight_number,
        ev.travel_from,
        ev.travel_to,
        ev.return_from,
        ev.return_to,
        ev.destination,
        ev.pnr,
        ev.return_pnr,
        ev.travel_date,
        ev.return_date,
        ev.issue_from,
        ev.notes,
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase()
      return hay.includes(q)
    })
    return [...list].sort((a, b) => {
      const da = parseDdmmyyyy(a.travel_date)?.getTime() || 0
      const db = parseDdmmyyyy(b.travel_date)?.getTime() || 0
      return da - db
    })
  }, [events, upcomingEvents, searchQuery, selectedDateLabel, scheduleScope, viewYear, viewMonth])

  useEffect(() => {
    if (showAddForm || viewingEvent) return undefined
    const targetList = schedulesOnly ? filteredEvents : upcomingEvents
    const withFlights = targetList.filter(
      (ev) => (ev.flight_number || '').trim() || (ev.return_flight_number || '').trim()
    )
    if (withFlights.length === 0) return undefined
    return scheduleDailyFlightSlotChecks(() => {
      handleCheckLiveFlights(withFlights)
    })
  }, [schedulesOnly, filteredEvents, upcomingEvents, showAddForm, viewingEvent, handleCheckLiveFlights])

  const handleCustomerPick = (id) => {
    setSelectedCustomerId(id)
    setIsVerified(false)
    const rec = (records || []).find((r) => r.id === id)
    if (rec && !passengerName.trim()) {
      setPassengerName([rec.title, rec.first_name, rec.last_name].filter(Boolean).join(' '))
    }
  }

  const handleTicketUpload = async (file) => {
    if (!file) return
    setIsScanningTicket(true)
    setTicketError('')
    setTicketFileName(file.name || 'ticket.pdf')
    setTicketPages([])
    setTicketPageIndex(0)
    setTicketPreviewImage('')
    setTicketZoom(1)
    setTicketRotation(0)
    setTicketPan({ x: 0, y: 0 })
    setTicketMoveMode(false)

    if (!file.type || !file.type.startsWith('image/')) {
      renderPdfToImages(file)
        .then(async (pages) => {
          if (pages.length > 0) {
            setTicketPages(pages)
            setTicketPageIndex(0)
            setTicketPreviewImage(pages[0].preview_url)
            return
          }
          throw new Error('No pages rendered')
        })
        .catch(async () => {
          try {
            const previewForm = new FormData()
            previewForm.append('file', file)
            const pResp = await apiFetch('/api/pdf-preview', { method: 'POST', body: previewForm })
            if (pResp.ok) {
              const pData = await pResp.json()
              const pagesForViewer = Array.isArray(pData?.pages) ? pData.pages : []
              if (pagesForViewer.length > 0) {
                setTicketPages(pagesForViewer)
                setTicketPageIndex(0)
                if (pagesForViewer[0]?.preview_url) {
                  setTicketPreviewImage(pagesForViewer[0].preview_url)
                }
              }
            }
          } catch {
            // fallback to embed
          }
        })
    }

    const reader = new FileReader()
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setTicketDocDataUrl(reader.result)
        if (reader.result.startsWith('data:image/')) {
          setTicketPreviewImage(reader.result)
        }
      }
    }
    reader.readAsDataURL(file)

    try {
      const formData = new FormData()
      formData.append('file', file)
      if (issueFrom) {
        formData.append('issue_from', issueFrom)
      }
      const resp = await apiFetch('/api/scan-ticket', {
        method: 'POST',
        body: formData,
      })
      if (!resp.ok) {
        const err = await resp.json().catch(() => ({}))
        throw new Error(err.detail || 'Failed to read ticket.')
      }
      const data = await resp.json()
      const t = data.ticket || {}
      if (t.passenger_name) {
        setPassengerName(t.passenger_name)
        // Try matching an existing customer as Client Ref
        const nameLower = t.passenger_name.toLowerCase()
        const matched = (records || []).find((r) => {
          const fn = (r.first_name || '').toLowerCase()
          const ln = (r.last_name || '').toLowerCase()
          return (fn && nameLower.includes(fn)) || (ln && nameLower.includes(ln))
        })
        if (matched) {
          setSelectedCustomerId(matched.id)
        }
      }
      if (Array.isArray(t.passengers) && t.passengers.length > 0) {
        setPassengersList(t.passengers)
        setPassengerCount(Number(t.passenger_count) || t.passengers.length)
      } else {
        setPassengersList(t.passenger_name ? [t.passenger_name] : [])
        if (t.passenger_count) {
          setPassengerCount(Number(t.passenger_count) || 1)
        }
      }
      if (t.travel_from) setTravelFrom(t.travel_from)
      if (t.travel_to) setTravelTo(t.travel_to)
      if (t.flight) setFlightNumber(t.flight)
      if (t.pnr) setPnr(t.pnr)
      if (t.travel_date) setTravelDate(t.travel_date)
      if (t.return_date) setReturnDate(t.return_date)
      if (t.departure_time) setDepartureTime(t.departure_time)
      if (t.arrival_time) setArrivalTime(t.arrival_time)
      if (t.issue_from) {
        setIssueFrom(t.issue_from)
      } else if (t.flight) {
        const inferred = inferCompanyFromFlight(t.flight, issueFrom)
        if (inferred) setIssueFrom(inferred)
      }
      if (t.notes) setNotes(t.notes)
      if (t.is_round_trip || t.return_date || t.return_flight) {
        setTripType('round_trip')
        if (t.return_flight) setReturnFlightNumber(t.return_flight)
        if (t.return_from) setReturnFrom(t.return_from)
        if (t.return_to) setReturnTo(t.return_to)
        if (t.return_departure_time) setReturnDepartureTime(t.return_departure_time)
        if (t.return_arrival_time) setReturnArrivalTime(t.return_arrival_time)
      } else {
        setTripType('one_way')
      }
      setIsVerified(false)
    } catch (err) {
      setTicketError(err.message || 'Could not extract ticket details.')
    } finally {
      setIsScanningTicket(false)
      if (ticketInputRef.current) ticketInputRef.current.value = ''
    }
  }

  const startEditingEvent = (ev) => {
    if (!ev) return
    const cleanId = String(ev.id || '').replace(/-return$/, '')
    const baseEv = (events || []).find((item) => item.id === cleanId) || ev
    const matchedCustomer =
      (baseEv.client_id && (records || []).find((r) => r.id === baseEv.client_id)) ||
      (baseEv.passport_number
        ? (records || []).find((r) => r.passport_number === baseEv.passport_number)
        : null)
    const hasRet = Boolean(
      baseEv.trip_type === 'round_trip' ||
        baseEv.return_date ||
        baseEv.return_flight_number ||
        baseEv.return_from ||
        baseEv.return_to ||
        baseEv.return_departure_time ||
        baseEv.return_arrival_time
    )

    setSelectedCustomerId(matchedCustomer?.id || '')
    setClientSearchQuery('')
    setPassengerName(baseEv.passenger_name || '')
    setPassengerCount(Math.max(1, Number(baseEv.passenger_count) || 1))
    setPassengersList(Array.isArray(baseEv.passengers) ? baseEv.passengers : [])
    setFlightNumber(baseEv.flight_number || '')
    setTravelFrom(baseEv.travel_from || '')
    setTravelTo(baseEv.travel_to || '')
    setPnr(baseEv.pnr || '')
    setTravelDate(baseEv.travel_date || '')
    setReturnDate(baseEv.return_date || '')
    setDepartureTime(baseEv.departure_time || '')
    setArrivalTime(baseEv.arrival_time || '')
    setIssueFrom(baseEv.issue_from || '')
    setNotes(baseEv.notes || '')
    setTripType(
      baseEv.trip_type === 'return_only'
        ? 'return_only'
        : hasRet
          ? 'round_trip'
          : 'one_way'
    )
    setReturnFlightNumber(baseEv.return_flight_number || '')
    setReturnPnr(baseEv.return_pnr || '')
    setReturnFrom(baseEv.return_from || '')
    setReturnTo(baseEv.return_to || '')
    setReturnDepartureTime(baseEv.return_departure_time || '')
    setReturnArrivalTime(baseEv.return_arrival_time || '')
    setTicketError('')
    setIsVerified(false)
    setEditingEventId(baseEv.id)
    setViewingEvent(null)
    setShowAddForm(true)
  }

  const findDuplicateEvent = () => {
    const norm = (val) => (val || '').trim().toUpperCase().replace(/\s+/g, '')
    const pName = norm(passengerName)
    const pnrVal = norm(pnr)
    const fnVal = norm(flightNumber)
    const dateVal = norm(travelDate)

    return (events || []).find((ev) => {
      if (editingEventId && ev.id === editingEventId) return false
      const evPnr = norm(ev.pnr)
      const evFn = norm(ev.flight_number)
      const evDate = norm(ev.travel_date)
      const evName = norm(ev.passenger_name)

      if (pnrVal && evPnr && pnrVal === evPnr && dateVal && evDate === dateVal) {
        return true
      }
      if (pnrVal && evPnr && pnrVal === evPnr && fnVal && evFn === fnVal) {
        return true
      }
      if (pName && evName === pName && dateVal && evDate === dateVal && fnVal && evFn === fnVal) {
        return true
      }
      return false
    })
  }

  const handleVerifyTicket = () => {
    if (isVerified) {
      setIsVerified(false)
      setTicketError('')
      return
    }
    if (!passengerName.trim()) {
      setTicketError('Please enter Passenger Name before verifying.')
      return
    }
    if (!travelDate.trim()) {
      setTicketError('Please enter Travel Date before verifying.')
      return
    }
    if (tripType === 'round_trip' && !returnDate.trim()) {
      setTicketError('Please enter Return Date for Round Trip before verifying.')
      return
    }
    const dup = findDuplicateEvent()
    if (dup) {
      setIsVerified(false)
      setTicketError(
        `Duplicate Air Ticket: "${dup.passenger_name}" (${dup.pnr || dup.flight_number || 'Existing'} on ${dup.travel_date}) already exists. Duplicate information cannot be added.`
      )
      return
    }
    if (!['Aerticket', 'Alhind', 'TBO'].includes(issueFrom)) {
      const inferred = inferCompanyFromFlight(flightNumber, issueFrom)
      if (inferred) setIssueFrom(inferred)
    }
    setTicketError('')
    setIsVerified(true)
  }

  const handleSubmit = (e) => {
    e.preventDefault()
    if (!isVerified || !passengerName.trim() || !travelDate.trim()) return
    const dup = findDuplicateEvent()
    if (dup) {
      setIsVerified(false)
      setTicketError(
        `Duplicate Air Ticket: "${dup.passenger_name}" (${dup.pnr || dup.flight_number || 'Existing'} on ${dup.travel_date}) already exists. Duplicate information cannot be added.`
      )
      return
    }
    const fromVal = travelFrom.trim()
    const toVal = travelTo.trim()
    const routeLabel =
      fromVal && toVal ? `${fromVal} → ${toVal}` : toVal || fromVal
    let refCustomer = (records || []).find((r) => r.id === selectedCustomerId)
    const cleanedPax = passengersList.map((s) => String(s || '').trim()).filter(Boolean)
    const paxNames = cleanedPax.length > 0 ? cleanedPax : [passengerName.trim()]
    if (!editingEventId && !refCustomer && onQuickSaveDomesticCustomer) {
      const headSaved = onQuickSaveDomesticCustomer({
        name: passengerName.trim(),
        familyRole: paxNames.length > 1 ? 'Head' : '',
      })
      if (headSaved?.id) {
        refCustomer = headSaved
        if (paxNames.length > 1) {
          const headFullName = [headSaved.first_name, headSaved.last_name].filter(Boolean).join(' ')
          paxNames.slice(1).forEach((subName) => {
            if (subName && subName.trim().toLowerCase() !== passengerName.trim().toLowerCase()) {
              onQuickSaveDomesticCustomer({
                name: subName.trim(),
                familyRole: 'Member',
                familyHeadId: headSaved.id,
                familyHeadName: headFullName,
              })
            }
          })
        }
      }
    }
    const existingEv = editingEventId
      ? (events || []).find((item) => item.id === editingEventId)
      : null
    const payload = {
      ...(existingEv || {}),
      id: editingEventId || `trv-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      passenger_name: passengerName.trim(),
      passenger_count: Math.max(1, Number(passengerCount) || paxNames.length || 1),
      passengers: paxNames,
      passport_number: refCustomer?.passport_number || existingEv?.passport_number || '',
      client_id: refCustomer?.id || existingEv?.client_id || '',
      client_name: refCustomer
        ? [refCustomer.first_name, refCustomer.last_name].filter(Boolean).join(' ')
        : existingEv?.client_name || '',
      flight_number: flightNumber.trim().toUpperCase(),
      travel_from: fromVal,
      travel_to: toVal,
      destination: routeLabel,
      pnr: pnr.trim().toUpperCase(),
      travel_date: travelDate.trim(),
      return_date: returnDate.trim(),
      departure_time: departureTime.trim(),
      arrival_time: arrivalTime.trim(),
      trip_type: tripType,
      return_flight_number: tripType === 'round_trip' ? returnFlightNumber.trim().toUpperCase() : '',
      return_pnr: tripType === 'round_trip' ? returnPnr.trim().toUpperCase() : '',
      return_from: tripType === 'round_trip' ? returnFrom.trim() : '',
      return_to: tripType === 'round_trip' ? returnTo.trim() : '',
      return_departure_time: tripType === 'round_trip' ? returnDepartureTime.trim() : '',
      return_arrival_time: tripType === 'round_trip' ? returnArrivalTime.trim() : '',
      issue_from: issueFrom,
      notes: notes.trim(),
    }
    if (editingEventId && onUpdateEvent) {
      onUpdateEvent(payload)
    } else if (onAddEvent) {
      onAddEvent(payload)
    }
    setEditingEventId(null)
    setSelectedCustomerId('')
    setPassengerName('')
    setPassengerCount(1)
    setPassengersList([])
    setFlightNumber('')
    setTravelFrom('')
    setTravelTo('')
    setPnr('')
    setTravelDate('')
    setReturnDate('')
    setDepartureTime('')
    setArrivalTime('')
    setIssueFrom('')
    setNotes('')
    setTripType('one_way')
    setReturnFlightNumber('')
    setReturnPnr('')
    setReturnFrom('')
    setReturnTo('')
    setReturnDepartureTime('')
    setReturnArrivalTime('')
    setIsVerified(false)
    setShowAddForm(false)
    try {
      localStorage.removeItem(TICKET_DRAFT_KEY)
    } catch {
      // ignore
    }
    onDraftChange?.(false)
    if (editingEventId) {
      setViewingEvent(payload)
    }
  }

  const prevMonth = () => {
    setSelectedDay(null)
    if (viewMonth === 0) {
      setViewMonth(11)
      setViewYear((y) => y - 1)
    } else {
      setViewMonth((m) => m - 1)
    }
  }

  const nextMonth = () => {
    setSelectedDay(null)
    if (viewMonth === 11) {
      setViewMonth(0)
      setViewYear((y) => y + 1)
    } else {
      setViewMonth((m) => m + 1)
    }
  }

  if (viewingEvent) {
    const outboundRoute =
      viewingEvent.travel_from && viewingEvent.travel_to
        ? `${viewingEvent.travel_from} → ${viewingEvent.travel_to}`
        : viewingEvent.destination || viewingEvent.travel_to || viewingEvent.travel_from || '—'
    const returnRoute =
      viewingEvent.return_from && viewingEvent.return_to
        ? `${viewingEvent.return_from} → ${viewingEvent.return_to}`
        : viewingEvent.travel_to && viewingEvent.travel_from
          ? `${viewingEvent.travel_to} → ${viewingEvent.travel_from}`
          : '—'
    const hasReturn = Boolean(
      viewingEvent.trip_type === 'round_trip' ||
        viewingEvent.return_date ||
        viewingEvent.return_flight_number
    )

    return (
      <div className="space-y-4">
        <div className="flex items-center justify-between">
          <button
            type="button"
            onClick={() => setViewingEvent(null)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 shadow-2xs transition hover:bg-slate-50"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>Back to {schedulesOnly ? 'Travel Plan' : 'Travel Calendar'}</span>
          </button>

          <div className="flex items-center gap-2">
            {onUpdateEvent && (
              <button
                type="button"
                onClick={() => startEditingEvent(viewingEvent)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50 px-3 py-1.5 text-xs font-semibold text-blue-700 transition hover:bg-blue-100"
              >
                <Pencil className="h-3.5 w-3.5" />
                <span>Edit</span>
              </button>
            )}
            {onDeleteEvent && (
              <button
                type="button"
                onClick={() => {
                  onDeleteEvent(viewingEvent.id)
                  setViewingEvent(null)
                }}
                className="inline-flex items-center gap-1.5 rounded-lg border border-red-200 bg-white px-3 py-1.5 text-xs font-semibold text-red-600 transition hover:bg-red-50"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>Delete Schedule</span>
              </button>
            )}
          </div>
        </div>

        <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
          <div className="mb-5 flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-4">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-blue-50 text-blue-600">
                <CalendarDays className="h-5 w-5" />
              </div>
              <div>
                <h2 className="text-lg font-bold text-slate-900">
                  {viewingEvent.passenger_name}
                </h2>
                <p className="text-xs text-slate-500">
                  Travel Schedule Details
                  {viewingEvent.passport_number ? ` • Client Ref: ${viewingEvent.passport_number}` : ''}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {viewingEvent.flight_number && (
                <>
                  <button
                    type="button"
                    disabled={liveCheckLoading}
                    onClick={() => handleCheckLiveFlights([viewingEvent])}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50 px-2.5 py-1 text-xs font-semibold text-blue-700 transition hover:bg-blue-100 disabled:opacity-50"
                  >
                    <RefreshCw className={`h-3.5 w-3.5 ${liveCheckLoading ? 'animate-spin' : ''}`} />
                    <span>{liveCheckLoading ? 'Checking...' : 'Check Live Timing'}</span>
                  </button>
                  <a
                    href={
                      liveFlightResults[viewingEvent.id]?.google_url ||
                      getGoogleFlightUrl(viewingEvent.flight_number, viewingEvent.travel_date)
                    }
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 transition hover:bg-slate-50"
                  >
                    <span>Google</span>
                    <ExternalLink className="h-3 w-3" />
                  </a>
                </>
              )}
              <span
                className={`rounded-full px-3 py-1 text-xs font-bold ${
                  hasReturn
                    ? 'bg-emerald-100 text-emerald-800'
                    : 'bg-blue-100 text-blue-800'
                }`}
              >
                {viewingEvent.trip_type === 'return_only'
                  ? 'Return'
                  : hasReturn
                    ? 'Round Trip'
                    : 'Onward (One Way)'}
              </span>
              {viewingEvent.issue_from && (
                <span className="rounded-full bg-indigo-100 px-3 py-1 text-xs font-bold text-indigo-800">
                  {viewingEvent.issue_from}
                </span>
              )}
            </div>
          </div>

          {liveCheckError && (
            <div className="mb-4 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2 text-xs text-red-700">
              {liveCheckError}
            </div>
          )}

          {liveFlightResults[viewingEvent.id] && (() => {
            const live = liveFlightResults[viewingEvent.id]
            const alertKey = live.changed ? `${viewingEvent.id}:${live.message || ''}` : ''
            const ackEntry = findAckEntry(alertKey)
            const isAcknowledged = Boolean(ackEntry)
            const ackBy = typeof ackEntry === 'object' ? ackEntry?.by : ''
            return (
              <div
                className={`mb-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3.5 py-2.5 text-xs ${
                  live.changed && !isAcknowledged
                    ? 'border-amber-300 bg-amber-50 text-amber-900'
                    : isAcknowledged
                      ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                      : 'border-blue-200 bg-blue-50/70 text-blue-900'
                }`}
              >
                <div className="flex items-center gap-2 font-semibold">
                  {live.changed && !isAcknowledged && (
                    <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600" />
                  )}
                  <span>
                    {isAcknowledged
                      ? `Acknowledged${ackBy ? ` by ${ackBy}` : ''}: ${live.message}`
                      : live.message}
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  {live.live_departure_time && (
                    <span className="font-mono text-[11px]">
                      Live: {live.live_date || viewingEvent.travel_date} •{' '}
                      {live.live_departure_time}
                      {live.live_arrival_time ? `–${live.live_arrival_time}` : ''}
                    </span>
                  )}
                  {live.changed && !isAcknowledged && onAcknowledgeFlightAlert && (
                    <button
                      type="button"
                      onClick={() => openAcknowledgeModal(viewingEvent, alertKey, live.message)}
                      className="rounded-lg border border-emerald-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-emerald-800 hover:bg-emerald-50"
                    >
                      Acknowledge
                    </button>
                  )}
                </div>
              </div>
            )
          })()}

          <div className={`grid grid-cols-1 gap-5 ${hasReturn ? 'lg:grid-cols-2' : ''}`}>
            <div className="rounded-xl border border-blue-200 bg-blue-50/30 p-5">
              <p className="mb-3 text-xs font-bold uppercase tracking-wider text-blue-800">
                Departure / Outbound Details
              </p>
              <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-xs">
                <div>
                  <dt className="text-slate-500">Travel From</dt>
                  <dd className="mt-0.5 font-semibold text-slate-900">
                    {viewingEvent.travel_from || '—'}
                  </dd>
                </div>
                <div>
                  <dt className="text-slate-500">Travel To</dt>
                  <dd className="mt-0.5 font-semibold text-slate-900">
                    {viewingEvent.travel_to || viewingEvent.destination || '—'}
                  </dd>
                </div>
                <div>
                  <dt className="text-slate-500">Route</dt>
                  <dd className="mt-0.5 font-semibold text-slate-900">{outboundRoute}</dd>
                </div>
                <div>
                  <dt className="text-slate-500">Flight Number</dt>
                  <dd className="mt-0.5 font-mono font-semibold text-slate-900">
                    {viewingEvent.flight_number || '—'}
                  </dd>
                </div>
                <div>
                  <dt className="text-slate-500">PNR</dt>
                  <dd className="mt-0.5 font-mono font-semibold text-slate-900">
                    {viewingEvent.pnr || '—'}
                  </dd>
                </div>
                <div>
                  <dt className="text-slate-500">Travel Date</dt>
                  <dd className="mt-0.5 font-semibold text-slate-900">
                    {viewingEvent.travel_date || '—'}
                  </dd>
                </div>
                <div>
                  <dt className="text-slate-500">Departure Time</dt>
                  <dd className="mt-0.5 font-semibold text-slate-900">
                    {viewingEvent.departure_time || '—'}
                  </dd>
                </div>
                <div>
                  <dt className="text-slate-500">Arrival Time</dt>
                  <dd className="mt-0.5 font-semibold text-slate-900">
                    {viewingEvent.arrival_time || '—'}
                  </dd>
                </div>
              </dl>
            </div>

            {hasReturn && (
              <div className="rounded-xl border border-emerald-200 bg-emerald-50/30 p-5">
                <p className="mb-3 text-xs font-bold uppercase tracking-wider text-emerald-800">
                  Return Leg Details
                </p>
                <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-xs">
                  <div>
                    <dt className="text-slate-500">Return From</dt>
                    <dd className="mt-0.5 font-semibold text-slate-900">
                      {viewingEvent.return_from || viewingEvent.travel_to || '—'}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-slate-500">Return To</dt>
                    <dd className="mt-0.5 font-semibold text-slate-900">
                      {viewingEvent.return_to || viewingEvent.travel_from || '—'}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-slate-500">Return Route</dt>
                    <dd className="mt-0.5 font-semibold text-slate-900">{returnRoute}</dd>
                  </div>
                  <div>
                    <dt className="text-slate-500">Return Flight No.</dt>
                    <dd className="mt-0.5 font-mono font-semibold text-slate-900">
                      {viewingEvent.return_flight_number || viewingEvent.flight_number || '—'}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-slate-500">Return PNR</dt>
                    <dd className="mt-0.5 font-mono font-semibold text-slate-900">
                      {viewingEvent.return_pnr || viewingEvent.pnr || '—'}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-slate-500">Return Date</dt>
                    <dd className="mt-0.5 font-semibold text-slate-900">
                      {viewingEvent.return_date || '—'}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-slate-500">Return Departure</dt>
                    <dd className="mt-0.5 font-semibold text-slate-900">
                      {viewingEvent.return_departure_time || '—'}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-slate-500">Return Arrival</dt>
                    <dd className="mt-0.5 font-semibold text-slate-900">
                      {viewingEvent.return_arrival_time || '—'}
                    </dd>
                  </div>
                </dl>
              </div>
            )}
          </div>

          {(viewingEvent.passport_number || viewingEvent.notes) && (
            <div className="mt-5 rounded-xl border border-slate-200 bg-slate-50/70 p-4 text-xs">
              <p className="mb-1.5 font-bold text-slate-700">Client Ref &amp; Notes</p>
              <p className="text-slate-600">
                {viewingEvent.passport_number ? `Passport Ref: ${viewingEvent.passport_number}` : ''}
                {viewingEvent.passport_number && viewingEvent.notes ? ' • ' : ''}
                {viewingEvent.notes || ''}
              </p>
            </div>
          )}
        </section>
      </div>
    )
  }

  return (
    <div className="space-y-4">
      {!schedulesOnly && (
        <>
          {showAddForm && (
            <div className="flex items-center justify-end">
              <button
                type="button"
                onClick={() => setShowAddForm(false)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#1d6ce0] px-3.5 py-2 text-xs font-semibold text-white shadow-sm transition hover:bg-blue-700"
              >
                <X className="h-3.5 w-3.5" />
                <span>Close Form</span>
              </button>
            </div>
          )}

          {showAddForm && (
        <form
          onSubmit={handleSubmit}
          className="rounded-xl border border-slate-200 bg-white p-3 shadow-sm"
        >
          <div className="grid grid-cols-1 items-stretch gap-4 lg:grid-cols-12">
            {/* LEFT: Air Ticket View + Drag & Drop + Zoom + Multi-Page */}
            <div className="flex flex-col rounded-xl border border-slate-200 bg-slate-50/70 p-3 lg:col-span-5">
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-xs font-bold text-slate-800">Air Ticket View</h3>
                <div className="flex flex-wrap items-center gap-1">
                  {(ticketPages[ticketPageIndex]?.preview_url ||
                    ticketPreviewImage ||
                    (ticketDocDataUrl && ticketDocDataUrl.startsWith('data:image/'))) && (
                    <div className="mr-1 inline-flex items-center gap-0.5 rounded-md border border-slate-200 bg-white px-1 py-0.5 text-[11px]">
                      <button
                        type="button"
                        onClick={() => setTicketMoveMode((m) => !m)}
                        className={`inline-flex items-center gap-0.5 rounded px-1 py-0.5 text-[10px] font-semibold transition ${
                          ticketMoveMode || ticketZoom > 1
                            ? 'bg-blue-50 text-[#2474E5] ring-1 ring-blue-200'
                            : 'text-slate-600 hover:bg-slate-100'
                        }`}
                        title="Move / Drag Cursor"
                      >
                        <Move className="h-3 w-3" />
                        <span>Move</span>
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setTicketZoom((z) => {
                            const next = Math.max(0.5, Number((z - 0.25).toFixed(2)))
                            if (next <= 1) setTicketPan({ x: 0, y: 0 })
                            return next
                          })
                        }
                        className="rounded p-0.5 text-slate-600 hover:bg-slate-100"
                        title="Zoom Out"
                      >
                        <ZoomOut className="h-3.5 w-3.5" />
                      </button>
                      <span className="min-w-[34px] text-center text-[10px] font-semibold text-slate-700">
                        {Math.round(ticketZoom * 100)}%
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          setTicketZoom((z) => Math.min(3.5, Number((z + 0.25).toFixed(2))))
                        }
                        className="rounded p-0.5 text-slate-600 hover:bg-slate-100"
                        title="Zoom In"
                      >
                        <ZoomIn className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setTicketZoom(1)
                          setTicketRotation(0)
                          setTicketPan({ x: 0, y: 0 })

                        }}
                        className="rounded p-0.5 text-slate-600 hover:bg-slate-100"
                        title="Reset Zoom & Rotation"
                      >
                        <RotateCcw className="h-3 w-3" />
                      </button>
                      <span className="mx-0.5 h-3.5 w-px bg-slate-200" />
                      <button
                        type="button"
                        onClick={() => setTicketRotation((r) => (r - 90 + 360) % 360)}
                        className="rounded p-0.5 text-slate-600 hover:bg-slate-100"
                        title="Rotate Left 90°"
                      >
                        <RotateCcw className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setTicketRotation((r) => (r + 90) % 360)}
                        className="rounded p-0.5 text-slate-600 hover:bg-slate-100"
                        title="Rotate Right 90°"
                      >
                        <RotateCw className="h-3.5 w-3.5" />
                      </button>
                      {ticketPages.length > 0 && (
                        <>
                          <span className="mx-0.5 h-3.5 w-px bg-slate-200" />
                          <button
                            type="button"
                            disabled={ticketPages.length <= 1}
                            onClick={() => {
                              const prev = (ticketPageIndex - 1 + ticketPages.length) % ticketPages.length
                              setTicketPageIndex(prev)
                              if (ticketPages[prev]?.preview_url) {
                                setTicketPreviewImage(ticketPages[prev].preview_url)
                              }
                              setTicketZoom(1)
                              setTicketPan({ x: 0, y: 0 })

                            }}
                            className="rounded p-0.5 text-slate-600 hover:bg-slate-100 disabled:opacity-40"
                            title="Previous Page"
                          >
                            <ChevronLeft className="h-3.5 w-3.5" />
                          </button>
                          <span className="min-w-[30px] text-center text-[10px] font-semibold text-slate-700">
                            {ticketPageIndex + 1}/{ticketPages.length}
                          </span>
                          <button
                            type="button"
                            disabled={ticketPages.length <= 1}
                            onClick={() => {
                              const next = (ticketPageIndex + 1) % ticketPages.length
                              setTicketPageIndex(next)
                              if (ticketPages[next]?.preview_url) {
                                setTicketPreviewImage(ticketPages[next].preview_url)
                              }
                              setTicketZoom(1)
                              setTicketPan({ x: 0, y: 0 })

                            }}
                            className="rounded p-0.5 text-slate-600 hover:bg-slate-100 disabled:opacity-40"
                            title="Next Page"
                          >
                            <ChevronRight className="h-3.5 w-3.5" />
                          </button>
                        </>
                      )}
                    </div>
                  )}

                  <div className="flex items-center gap-1.5">
                    <select
                      aria-label="Issued From"
                      title="Issued From (Portal)"
                      value={issueFrom || 'Air India'}
                      onChange={(e) => {
                        setIssueFrom(e.target.value)
                        setIsVerified(false)
                      }}
                      className="rounded-lg border-2 border-[#2474E5] bg-blue-50 px-2.5 py-1 text-[11px] font-bold text-[#1d4ed8] shadow-xs focus:outline-none focus:ring-2 focus:ring-blue-300"
                    >
                      {ISSUE_FROM_OPTIONS.map((opt) => (
                        <option key={opt} value={opt}>
                          {opt}
                        </option>
                      ))}
                    </select>
                    <input
                      ref={ticketInputRef}
                      type="file"
                      accept=".pdf,.jpg,.jpeg,.png,.webp,application/pdf,image/*"
                      onChange={(e) => handleTicketUpload(e.target.files?.[0])}
                      className="hidden"
                    />
                  </div>
                  {(ticketDocDataUrl || ticketPreviewImage) && (
                    <button
                      type="button"
                      onClick={() => ticketInputRef.current?.click()}
                      disabled={isScanningTicket}
                      className="inline-flex items-center gap-1 rounded-md bg-[#2474E5] px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-blue-700 disabled:opacity-60"
                    >
                      {isScanningTicket ? (
                        <Loader2 className="h-3 w-3 animate-spin" />
                      ) : (
                        <UploadCloud className="h-3 w-3" />
                      )}
                      <span>{isScanningTicket ? 'Reading...' : 'Change'}</span>
                    </button>
                  )}
                  {(ticketDocDataUrl || ticketPreviewImage) && (
                    <button
                      type="button"
                      onClick={() => {
                        setTicketDocDataUrl('')
                        setTicketPreviewImage('')
                        setTicketPages([])
                        setTicketPageIndex(0)
                        setTicketError('')
                        setTicketZoom(1)
                        setTicketPan({ x: 0, y: 0 })

                      }}
                      className="inline-flex items-center rounded-md border border-red-200 bg-white p-1 text-red-600 hover:bg-red-50"
                      title="Remove Ticket"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              </div>

              <div
                onDragOver={(e) => {
                  e.preventDefault()
                  e.stopPropagation()
                  setIsTicketDragOver(true)
                }}
                onDragLeave={(e) => {
                  e.preventDefault()
                  e.stopPropagation()
                  setIsTicketDragOver(false)
                }}
                onDrop={(e) => {
                  e.preventDefault()
                  e.stopPropagation()
                  setIsTicketDragOver(false)
                  const dropped = e.dataTransfer?.files?.[0]
                  if (dropped) handleTicketUpload(dropped)
                }}
                onWheel={(e) => {
                  if (
                    !(
                      ticketPages[ticketPageIndex]?.preview_url ||
                      ticketPreviewImage ||
                      (ticketDocDataUrl && ticketDocDataUrl.startsWith('data:image/'))
                    )
                  ) {
                    return
                  }
                  e.preventDefault()
                  const delta = e.deltaY < 0 ? 0.2 : -0.2
                  setTicketZoom((z) => {
                    const next = Math.min(3.5, Math.max(0.5, Number((z + delta).toFixed(2))))
                    if (next <= 1) setTicketPan({ x: 0, y: 0 })
                    return next
                  })
                }}
                onMouseDown={(e) => {
                  if (!ticketMoveMode && ticketZoom <= 1) return
                  setIsTicketDragging(true)
                  ticketDragStartRef.current = {
                    x: e.clientX - ticketPan.x,
                    y: e.clientY - ticketPan.y,
                  }
                }}
                onMouseMove={(e) => {
                  if (!isTicketDragging || (!ticketMoveMode && ticketZoom <= 1)) return
                  setTicketPan({
                    x: e.clientX - ticketDragStartRef.current.x,
                    y: e.clientY - ticketDragStartRef.current.y,
                  })
                }}
                onMouseUp={() => setIsTicketDragging(false)}
                onMouseLeave={() => setIsTicketDragging(false)}
                className={`relative flex h-[370px] w-full items-center justify-center overflow-hidden rounded-lg border-2 border-dashed select-none transition ${
                  isTicketDragOver
                    ? 'border-[#2474E5] bg-blue-50/70'
                    : 'border-slate-300 bg-white'
                } ${
                  ticketMoveMode || ticketZoom > 1
                    ? isTicketDragging
                      ? 'cursor-grabbing'
                      : 'cursor-grab'
                    : ticketPages[ticketPageIndex]?.preview_url ||
                        ticketPreviewImage ||
                        (ticketDocDataUrl && ticketDocDataUrl.startsWith('data:image/'))
                      ? 'cursor-zoom-in'
                      : ''
                }`}
              >
                {isScanningTicket && (
                  <div className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-2 bg-white/80 text-xs font-semibold text-[#2474E5]">
                    <Loader2 className="h-6 w-6 animate-spin" />
                    <span>Scanning &amp; extracting ticket details...</span>
                  </div>
                )}
                {ticketPages[ticketPageIndex]?.preview_url ||
                ticketPreviewImage ||
                (ticketDocDataUrl && ticketDocDataUrl.startsWith('data:image/')) ? (
                  <img
                    src={
                      ticketPages[ticketPageIndex]?.preview_url ||
                      ticketPreviewImage ||
                      ticketDocDataUrl
                    }
                    alt="Air Ticket Preview"
                    draggable={false}
                    style={{
                      transform: `translate(${ticketPan.x}px, ${ticketPan.y}px) scale(${ticketZoom}) rotate(${ticketRotation}deg)`,
                      transition: isTicketDragging ? 'none' : 'transform 120ms ease-out',
                    }}
                    className="max-h-full max-w-full object-contain"
                  />
                ) : ticketDocDataUrl && ticketDocDataUrl.startsWith('data:application/pdf') ? (
                  <embed
                    src={`${ticketDocDataUrl}#toolbar=0&navpanes=0`}
                    type="application/pdf"
                    className="h-full w-full rounded"
                  />
                ) : ticketDocDataUrl ? (
                  <div className="flex flex-col items-center gap-2 px-4 text-center text-[#2474E5]">
                    <FileText className="h-10 w-10" />
                    <span className="max-w-full truncate text-xs font-semibold text-slate-700">
                      {ticketFileName}
                    </span>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => ticketInputRef.current?.click()}
                    className="flex flex-col items-center gap-2 px-6 py-8 text-center text-slate-400 transition hover:text-[#2474E5]"
                  >
                    <UploadCloud className="h-9 w-9" />
                    <span className="text-xs font-semibold text-slate-600">
                      Drag &amp; drop or click here to upload ticket
                    </span>
                    <span className="text-[11px] text-slate-400">
                      Auto-fills PNR, Flight No, Sector, Dates &amp; Timings
                    </span>
                  </button>
                )}

                {ticketPages.length > 1 && (
                  <>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation()
                        const prev = (ticketPageIndex - 1 + ticketPages.length) % ticketPages.length
                        setTicketPageIndex(prev)
                        if (ticketPages[prev]?.preview_url) {
                          setTicketPreviewImage(ticketPages[prev].preview_url)
                        }
                        setTicketZoom(1)
                        setTicketPan({ x: 0, y: 0 })

                      }}
                      className="absolute left-2 top-1/2 z-10 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-full border border-slate-200 bg-white/90 text-slate-700 shadow-md transition hover:bg-[#2474E5] hover:text-white"
                      title="Previous Page"
                    >
                      <ChevronLeft className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation()
                        const next = (ticketPageIndex + 1) % ticketPages.length
                        setTicketPageIndex(next)
                        if (ticketPages[next]?.preview_url) {
                          setTicketPreviewImage(ticketPages[next].preview_url)
                        }
                        setTicketZoom(1)
                        setTicketPan({ x: 0, y: 0 })

                      }}
                      className="absolute right-2 top-1/2 z-10 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-full border border-slate-200 bg-white/90 text-slate-700 shadow-md transition hover:bg-[#2474E5] hover:text-white"
                      title="Next Page"
                    >
                      <ChevronRight className="h-4 w-4" />
                    </button>
                    <div className="absolute bottom-2.5 left-1/2 z-10 -translate-x-1/2 rounded-full border border-slate-200 bg-white/95 px-3 py-0.5 text-[11px] font-semibold text-slate-700 shadow-sm">
                      Page {ticketPageIndex + 1} / {ticketPages.length}
                    </div>
                  </>
                )}
              </div>

              {ticketError && (
                <p className="mt-2 rounded-md border border-red-200 bg-red-50 px-2.5 py-1.5 text-[11px] text-red-700">
                  {ticketError}
                </p>
              )}
            </div>

            {/* RIGHT: Compact Air Ticket Details */}
            <div className="flex flex-col justify-start space-y-2 lg:col-span-7">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-1.5">
                <h3 className="text-xs font-bold uppercase tracking-wide text-slate-800">
                  {editingEventId ? 'Edit Air Ticket Details' : 'New Air Ticket Details'}
                </h3>

                <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5 text-[11px] font-semibold">
                  <button
                    type="button"
                    onClick={() => {
                      setTripType('one_way')
                      setIsVerified(false)
                    }}
                    className={`rounded-md px-2 py-0.5 transition ${
                      tripType === 'one_way'
                        ? 'bg-slate-900 text-white'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Onward
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setTripType('return_only')
                      setIsVerified(false)
                    }}
                    className={`rounded-md px-2 py-0.5 transition ${
                      tripType === 'return_only'
                        ? 'bg-indigo-600 text-white'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Return
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setTripType('round_trip')
                      if (!returnFrom && travelTo) setReturnFrom(travelTo)
                      if (!returnTo && travelFrom) setReturnTo(travelFrom)
                      setIsVerified(false)
                    }}
                    className={`rounded-md px-2 py-0.5 transition ${
                      tripType === 'round_trip'
                        ? 'bg-blue-600 text-white'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Round Trip
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 items-end gap-2.5 sm:grid-cols-12">
            {/* Row 1: Passenger Name + No of Pax */}
            <div className="sm:col-span-10">
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Passenger Name *
              </label>
              <input
                type="text"
                required
                value={passengerName}
                onChange={(e) => {
                  setPassengerName(e.target.value)
                  setIsVerified(false)
                }}
                placeholder="Full name"
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-500 focus:outline-none"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                No. of Pax
              </label>
              <input
                type="number"
                min={1}
                max={99}
                value={passengerCount}
                onChange={(e) => {
                  setPassengerCount(Math.max(1, Number(e.target.value) || 1))
                  setIsVerified(false)
                }}
                className="w-full rounded-lg border border-slate-300 bg-white px-2 py-2 text-center text-sm font-semibold text-slate-900 focus:border-blue-500 focus:outline-none"
                title="Number of passengers"
              />
            </div>

            {(passengerCount > 1 || passengersList.length > 1) && (
              <div className="flex flex-col gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-2 sm:col-span-12">
                <span className="text-[11px] font-bold text-slate-600">
                  Passengers ({Math.max(passengerCount, passengersList.length)}):
                </span>
                <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                  {Array.from({ length: Math.max(passengerCount, passengersList.length) }).map((_, idx) => {
                    const val =
                      passengersList[idx] !== undefined
                        ? passengersList[idx]
                        : idx === 0
                          ? passengerName
                          : ''
                    return (
                      <div key={idx} className="flex items-center gap-1.5 rounded-md border border-blue-200 bg-white px-2 py-1">
                        <span className="text-[11px] font-bold text-[#2474E5]">{idx + 1}.</span>
                        <input
                          type="text"
                          value={val}
                          onChange={(e) => {
                            const nextVal = e.target.value
                            const nextArr = Array.from({
                              length: Math.max(passengerCount, passengersList.length),
                            }).map((__, i) =>
                              i === idx
                                ? nextVal
                                : passengersList[i] !== undefined
                                  ? passengersList[i]
                                  : i === 0
                                    ? passengerName
                                    : ''
                            )
                            setPassengersList(nextArr)
                            if (idx === 0) setPassengerName(nextVal)
                            setIsVerified(false)
                          }}
                          placeholder={`Passenger ${idx + 1} full name`}
                          className="w-full bg-transparent text-[11px] font-semibold text-slate-800 focus:outline-none"
                        />
                      </div>
                    )
                  })}
                </div>
              </div>
            )}

            {/* Row 2: Onward Single Line — Travel Date | PNR | Flight No | Departure with Timings | Arrival with Timings */}
            <div className="grid grid-cols-1 items-end gap-2 sm:col-span-12 sm:grid-cols-[1.45fr_0.9fr_0.95fr_1.35fr_1.35fr]">
              <div>
                <DateField
                  label="Travel Date *"
                  value={travelDate}
                  onChange={(v) => {
                    setTravelDate(v)
                    setIsVerified(false)
                  }}
                  verified={isVerified}
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  PNR
                </label>
                <input
                  type="text"
                  value={pnr}
                  onChange={(e) => {
                    setPnr(e.target.value.toUpperCase())
                    setIsVerified(false)
                  }}
                  placeholder="A7YYMI"
                  className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 font-mono text-sm text-slate-900 focus:border-blue-500 focus:outline-none"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Flight No
                </label>
                <input
                  type="text"
                  value={flightNumber}
                  onChange={(e) => {
                    setFlightNumber(e.target.value.toUpperCase())
                    setIsVerified(false)
                  }}
                  placeholder="6E 881"
                  className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 font-mono text-sm text-slate-900 focus:border-blue-500 focus:outline-none"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Departure &amp; Time
                </label>
                <div className="flex gap-1">
                  <input
                    type="text"
                    value={travelFrom}
                    onChange={(e) => {
                      setTravelFrom(e.target.value.toUpperCase())
                      setIsVerified(false)
                    }}
                    placeholder="CJB"
                    className="w-1/2 rounded-lg border border-slate-300 bg-white px-2 py-2 text-sm text-slate-900 focus:border-blue-500 focus:outline-none"
                  />
                  <input
                    type="text"
                    value={departureTime}
                    onChange={(e) => {
                      setDepartureTime(e.target.value)
                      setIsVerified(false)
                    }}
                    placeholder="08:45"
                    className="w-1/2 rounded-lg border border-slate-300 bg-white px-2 py-2 text-sm text-slate-900 focus:border-blue-500 focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Arrival &amp; Time
                </label>
                <div className="flex gap-1">
                  <input
                    type="text"
                    value={travelTo}
                    onChange={(e) => {
                      setTravelTo(e.target.value.toUpperCase())
                      setIsVerified(false)
                    }}
                    placeholder="MAA"
                    className="w-1/2 rounded-lg border border-slate-300 bg-white px-2 py-2 text-sm text-slate-900 focus:border-blue-500 focus:outline-none"
                  />
                  <input
                    type="text"
                    value={arrivalTime}
                    onChange={(e) => {
                      setArrivalTime(e.target.value)
                      setIsVerified(false)
                    }}
                    placeholder="09:45"
                    className="w-1/2 rounded-lg border border-slate-300 bg-white px-2 py-2 text-sm text-slate-900 focus:border-blue-500 focus:outline-none"
                  />
                </div>
              </div>
            </div>

            {/* Row 3: Return Leg Single Line (if Round Trip) */}
            {tripType === 'round_trip' && (
              <div className="mt-1 space-y-2 rounded-lg border border-blue-200 bg-blue-50/40 p-2.5 sm:col-span-12">
                <p className="text-[10px] font-bold uppercase tracking-wider text-blue-800">
                  Round Trip — Return Leg Details
                </p>
                <div className="grid grid-cols-1 items-end gap-2 sm:grid-cols-[1.45fr_0.9fr_0.95fr_1.35fr_1.35fr]">
                  <div>
                    <DateField
                      label="Return Date"
                      value={returnDate}
                      onChange={(v) => {
                        setReturnDate(v)
                        setIsVerified(false)
                      }}
                      verified={isVerified}
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-700">
                      Return PNR
                    </label>
                    <input
                      type="text"
                      value={returnPnr}
                      onChange={(e) => {
                        setReturnPnr(e.target.value.toUpperCase())
                        setIsVerified(false)
                      }}
                      placeholder="If different"
                      className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 font-mono text-sm text-slate-900 focus:border-blue-500 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-700">
                      Flight No
                    </label>
                    <input
                      type="text"
                      value={returnFlightNumber}
                      onChange={(e) => {
                        setReturnFlightNumber(e.target.value.toUpperCase())
                        setIsVerified(false)
                      }}
                      placeholder="6E 734"
                      className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 font-mono text-sm text-slate-900 focus:border-blue-500 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-700">
                      Departure &amp; Time
                    </label>
                    <div className="flex gap-1">
                      <input
                        type="text"
                        value={returnFrom}
                        onChange={(e) => {
                          setReturnFrom(e.target.value.toUpperCase())
                          setIsVerified(false)
                        }}
                        placeholder="MAA"
                        className="w-1/2 rounded-lg border border-slate-300 bg-white px-2 py-2 text-sm text-slate-900 focus:border-blue-500 focus:outline-none"
                      />
                      <input
                        type="text"
                        value={returnDepartureTime}
                        onChange={(e) => {
                          setReturnDepartureTime(e.target.value)
                          setIsVerified(false)
                        }}
                        placeholder="20:10"
                        className="w-1/2 rounded-lg border border-slate-300 bg-white px-2 py-2 text-sm text-slate-900 focus:border-blue-500 focus:outline-none"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-700">
                      Arrival &amp; Time
                    </label>
                    <div className="flex gap-1">
                      <input
                        type="text"
                        value={returnTo}
                        onChange={(e) => {
                          setReturnTo(e.target.value.toUpperCase())
                          setIsVerified(false)
                        }}
                        placeholder="CJB"
                        className="w-1/2 rounded-lg border border-slate-300 bg-white px-2 py-2 text-sm text-slate-900 focus:border-blue-500 focus:outline-none"
                      />
                      <input
                        type="text"
                        value={returnArrivalTime}
                        onChange={(e) => {
                          setReturnArrivalTime(e.target.value)
                          setIsVerified(false)
                        }}
                        placeholder="21:15"
                        className="w-1/2 rounded-lg border border-slate-300 bg-white px-2 py-2 text-sm text-slate-900 focus:border-blue-500 focus:outline-none"
                      />
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* Bottom Row: Client Ref, Notes (Optional) */}
            <div className="relative sm:col-span-6">
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Client Ref
              </label>
              {selectedCustomerId ? (
                (() => {
                  const chosen = (records || []).find((r) => r.id === selectedCustomerId)
                  const label = chosen
                    ? `${[chosen.first_name, chosen.last_name].filter(Boolean).join(' ')} (${
                        chosen.passport_number || 'Domestic • No Passport'
                      })`
                    : 'Selected Client'
                  return (
                    <div className="flex items-center justify-between rounded-lg border border-blue-200 bg-blue-50/70 px-3 py-2 text-sm font-semibold text-slate-800">
                      <span className="truncate">{label}</span>
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedCustomerId('')
                          setClientSearchQuery('')
                          setIsVerified(false)
                        }}
                        className="ml-1.5 rounded p-0.5 text-slate-500 hover:bg-blue-100 hover:text-slate-800"
                        title="Clear selected client"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  )
                })()
              ) : (
                <>
                  <div className="flex items-center gap-1.5">
                    <div className="relative flex-1">
                      <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                      <input
                        type="text"
                        value={clientSearchQuery}
                        onChange={(e) => setClientSearchQuery(e.target.value)}
                        placeholder="Search client or add domestic..."
                        className="w-full rounded-lg border border-slate-300 bg-white py-2 pl-8 pr-3 text-sm text-slate-900 focus:border-blue-500 focus:outline-none"
                      />
                    </div>
                    {onQuickSaveDomesticCustomer && (clientSearchQuery.trim() || passengerName.trim()) && (
                      <button
                        type="button"
                        onClick={() => {
                          const nameToSave = (clientSearchQuery.trim() || passengerName.trim())
                          const saved = onQuickSaveDomesticCustomer({ name: nameToSave })
                          if (saved?.id) {
                            handleCustomerPick(saved.id)
                            setClientSearchQuery('')
                          }
                        }}
                        className="shrink-0 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-2 text-[11px] font-semibold text-emerald-700 hover:bg-emerald-100"
                        title="Save passenger as Domestic Client without passport"
                      >
                        + Domestic (No PP)
                      </button>
                    )}
                  </div>
                  {clientSearchQuery.trim() && (
                    <div className="absolute left-0 right-0 top-full z-20 mt-1 max-h-48 overflow-y-auto divide-y divide-slate-100 rounded-lg border border-slate-200 bg-white shadow-lg">
                      {(() => {
                        const q = clientSearchQuery.trim().toLowerCase()
                        const matches = (records || []).filter((r) =>
                          [r.title, r.first_name, r.last_name, r.passport_number]
                            .filter(Boolean)
                            .join(' ')
                            .toLowerCase()
                            .includes(q)
                        )
                        return (
                          <>
                            {matches.length === 0 ? (
                              <p className="px-3 py-2 text-xs text-slate-400">
                                No matching client found.
                              </p>
                            ) : (
                              matches.slice(0, 15).map((r) => (
                                <button
                                  key={r.id}
                                  type="button"
                                  onClick={() => {
                                    handleCustomerPick(r.id)
                                    setClientSearchQuery('')
                                  }}
                                  className="flex w-full items-center justify-between px-3 py-2 text-left text-xs text-slate-700 hover:bg-blue-50"
                                >
                                  <span>
                                    {[r.first_name, r.last_name].filter(Boolean).join(' ')}
                                  </span>
                                  <span className="font-mono text-[11px] text-slate-500">
                                    {r.passport_number || 'Domestic • No PP'}
                                  </span>
                                </button>
                              ))
                            )}
                            {onQuickSaveDomesticCustomer && (
                              <button
                                type="button"
                                onClick={() => {
                                  const saved = onQuickSaveDomesticCustomer({
                                    name: clientSearchQuery.trim(),
                                  })
                                  if (saved?.id) {
                                    handleCustomerPick(saved.id)
                                    setClientSearchQuery('')
                                  }
                                }}
                                className="flex w-full items-center justify-between bg-emerald-50/70 px-3 py-2 text-left text-xs font-semibold text-emerald-700 hover:bg-emerald-100"
                              >
                                <span>
                                  + Save &quot;{clientSearchQuery.trim()}&quot; as Domestic Client
                                </span>
                                <span className="text-[10px] font-medium">No Passport</span>
                              </button>
                            )}
                          </>
                        )
                      })()}
                    </div>
                  )}
                </>
              )}
            </div>

            <div className="sm:col-span-6">
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Notes (Optional)
              </label>
              <input
                type="text"
                value={notes}
                onChange={(e) => {
                  setNotes(e.target.value)
                  setIsVerified(false)
                }}
                placeholder="Seat, hotel, or remarks..."
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-500 focus:outline-none"
              />
            </div>
          </div>
            </div>
          </div>

          <div className="mt-3 flex flex-wrap items-center justify-end gap-2 border-t border-slate-200 pt-2.5">
            {!isVerified ? (
              <span className="mr-auto text-xs font-medium text-amber-700">
                Verify {passengerCount} passenger(s) &bull;{' '}
                {tripType === 'round_trip'
                  ? 'Round Trip'
                  : tripType === 'return_only'
                    ? 'Return'
                    : 'Onward (One Way)'}{' '}
                before saving.
              </span>
            ) : (
              <span className="mr-auto text-xs font-semibold text-emerald-700">
                Verified: {passengerCount} passenger(s) &bull;{' '}
                {tripType === 'round_trip' ? 'Round Trip' : 'One Way'}
              </span>
            )}
            <button
              type="button"
              onClick={() => {
                setShowAddForm(false)
                setEditingEventId(null)
              }}
              className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() => {
                setPassengerName('')
                setPassengerCount(1)
                setPassengersList([])
                setFlightNumber('')
                setPnr('')
                setTravelFrom('')
                setTravelTo('')
                setTravelDate('')
                setReturnDate('')
                setDepartureTime('')
                setArrivalTime('')
                setIssueFrom('')
                setNotes('')
                setSelectedCustomerId('')
                setClientSearchQuery('')
                setTripType('one_way')
                setReturnFlightNumber('')
                setReturnPnr('')
                setReturnFrom('')
                setReturnTo('')
                setReturnDepartureTime('')
                setReturnArrivalTime('')
                setTicketDocDataUrl('')
                setTicketPreviewImage('')
                setTicketPages([])
                setTicketPageIndex(0)
                setTicketError('')
                setTicketZoom(1)
                setTicketPan({ x: 0, y: 0 })

                setIsVerified(false)
                if (ticketInputRef.current) ticketInputRef.current.value = ''
                try {
                  localStorage.removeItem(TICKET_DRAFT_KEY)
                } catch {
                  // ignore
                }
                onDraftChange?.(false)
              }}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>Reset</span>
            </button>
            <button
              type="button"
              onClick={handleVerifyTicket}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-4 py-2 text-xs font-semibold transition ${
                isVerified
                  ? 'border-emerald-300 bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
                  : 'border-emerald-500 bg-white text-emerald-700 hover:bg-emerald-50'
              }`}
            >
              <ShieldCheck className="h-3.5 w-3.5" />
              <span>{isVerified ? 'Verified' : 'Verify'}</span>
            </button>
            <button
              type="submit"
              disabled={!isVerified}
              className="rounded-lg bg-[#1d6ce0] px-4 py-2 text-xs font-semibold text-white transition hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-40"
            >
              {editingEventId ? 'Update Air Ticket' : 'Save Air Ticket'}
            </button>
          </div>
        </form>
      )}

      {/* Calendar Month Grid */}
      {!showAddForm && (
      <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <div className="mb-4 flex flex-col justify-between gap-4 border-b border-slate-200 pb-4 sm:flex-row sm:items-center">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-blue-50 text-blue-600">
              <CalendarDays className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-lg font-bold text-slate-900">
                Travel Calendar — {monthLabel}
              </h2>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setShowAddForm(true)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#1d6ce0] px-3.5 py-2 text-xs font-semibold text-white shadow-sm transition hover:bg-blue-700"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Air Ticket</span>
            </button>
          </div>
        </div>

        <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl bg-gradient-to-r from-[#1d63dc] to-[#2b7fff] px-4 py-2.5 text-white shadow-xs">
          <span className="inline-flex items-center gap-2 text-sm font-bold tracking-wide">
            <Plane className="h-4 w-4 -rotate-12" />
            {monthLabel}
          </span>

          <div className="inline-flex items-center overflow-hidden rounded-lg border border-white/25 bg-white/10 divide-x divide-white/20">
            <button
              type="button"
              onClick={prevMonth}
              className="p-1.5 text-white transition hover:bg-white/20"
              title="Previous Month"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => {
                setViewYear(today.getFullYear())
                setViewMonth(today.getMonth())
                setSelectedDay(today.getDate())
              }}
              className="px-3 py-1 text-xs font-semibold text-white transition hover:bg-white/20"
            >
              Today
            </button>
            <button
              type="button"
              onClick={nextMonth}
              className="p-1.5 text-white transition hover:bg-white/20"
              title="Next Month"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="mb-1.5 grid grid-cols-7 gap-2 text-center text-[10.5px] font-bold uppercase tracking-widest text-slate-400">
          {WEEKDAYS.map((d, i) => (
            <div
              key={d}
              className={`py-1 ${i === 0 || i === 6 ? 'text-sky-600/80' : 'text-slate-400'}`}
            >
              {d}
            </div>
          ))}
        </div>

        <div className="grid grid-cols-7 gap-2">
          {calendarCells.map((cell, idx) => {
            const { day, offset } = cell
            if (offset !== 0) {
              const targetDate = new Date(viewYear, viewMonth + offset, day)
              return (
                <button
                  key={`adj-${offset}-${day}-${idx}`}
                  type="button"
                  onClick={() => {
                    setViewYear(targetDate.getFullYear())
                    setViewMonth(targetDate.getMonth())
                    setSelectedDay(day)
                  }}
                  className="flex min-h-[92px] w-full flex-col rounded-xl border border-slate-100/80 bg-slate-50/50 p-2 text-left opacity-55 transition hover:border-slate-200 hover:bg-slate-50 hover:opacity-80"
                >
                  <span className="inline-flex h-6 w-6 items-center justify-center rounded-lg text-[11px] font-semibold text-slate-400">
                    {day}
                  </span>
                </button>
              )
            }
            const dayEvents = eventsByDay.get(day) || []
            const isToday =
              day === today.getDate() &&
              viewMonth === today.getMonth() &&
              viewYear === today.getFullYear()

            const isSelected = selectedDay === day
            const cellDate = new Date(
              viewYear,
              viewMonth,
              day
            )
            const todayStart = new Date(
              today.getFullYear(),
              today.getMonth(),
              today.getDate()
            )
            const isPastDay = cellDate < todayStart

            return (
              <button
                key={day}
                type="button"
                onClick={() => {
                  const nextDay = selectedDay === day ? null : day
                  setSelectedDay(nextDay)
                }}
                className={`flex min-h-[92px] w-full flex-col rounded-xl border p-2 text-left transition focus:outline-none ${
                  isSelected
                    ? 'border-[#1d6ce0] bg-blue-50/90 shadow-sm ring-2 ring-[#1d6ce0]/30'
                    : isToday
                      ? 'border-[#1d6ce0] border-t-[3px] bg-sky-50/50 shadow-xs'
                      : dayEvents.length > 0
                        ? 'border-sky-200/90 border-t-[3px] border-t-[#2474E5] bg-white shadow-2xs hover:bg-sky-50/30'
                        : 'border-slate-100 bg-white hover:border-slate-200 hover:bg-slate-50/60'
                }`}
              >
                <div className="flex w-full items-center justify-between">
                  <span
                    className={`inline-flex h-6 w-6 items-center justify-center rounded-lg text-[11px] font-bold ${
                      isToday
                        ? 'bg-[#1d6ce0] text-white shadow-2xs'
                        : isSelected
                          ? 'bg-blue-100 text-[#1d6ce0]'
                          : 'text-slate-800'
                    }`}
                  >
                    {day}
                  </span>
                  {isToday && (
                    <span className="rounded-full bg-[#1d6ce0]/10 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wide text-[#1d6ce0]">
                      Today
                    </span>
                  )}
                </div>

                <div className="mt-1.5 w-full space-y-1">
                  {dayEvents.slice(0, 2).map(({ ev, kind }) => {
                    const isReturnPill = kind === 'return' || ev.trip_type === 'return_only'
                    const destCode =
                      kind === 'return'
                        ? ev.return_to || ev.travel_from
                        : ev.travel_to || ev.destination
                    return (
                      <div
                        key={`${ev.id}-${kind}`}
                        className={`flex items-center justify-between gap-1 rounded-md border px-1.5 py-0.5 text-[10px] font-semibold ${
                          isPastDay
                            ? 'border-[#DFC5A6] bg-[#F5E6D3] text-[#7C4A21]'
                            : isToday
                              ? 'border-emerald-300 bg-emerald-100 text-emerald-900'
                              : 'border-amber-300 bg-amber-100 text-amber-900'
                        }`}
                        title={`${isReturnPill ? 'Return' : 'Travel'}: ${ev.passenger_name}${
                          destCode ? ` → ${destCode}` : ''
                        }`}
                      >
                        <span className="truncate">
                          {isReturnPill ? `↩ ${ev.passenger_name}` : `✈ ${ev.passenger_name}`}
                        </span>
                        {destCode && (
                          <span className="shrink-0 font-mono text-[8.5px] font-bold opacity-80">
                            {destCode}
                          </span>
                        )}
                      </div>
                    )
                  })}
                  {dayEvents.length > 2 && (
                    <div className="px-1 text-[9.5px] font-semibold text-[#1d6ce0]">
                      +{dayEvents.length - 2} more
                    </div>
                  )}
                </div>
              </button>
            )
          })}
        </div>
      </section>
      )}
        </>
      )}

      {/* Present & Future Flight Time Change Reports in Travel Calendar */}
      {!schedulesOnly && !showAddForm && (() => {
        const todayStart = new Date()
        todayStart.setHours(0, 0, 0, 0)
        const timeChangeReports = []
        for (const ev of upcomingEvents) {
          const depDate = parseDdmmyyyy(ev.travel_date)
          const outLive = liveFlightResults[ev.id]
          if (outLive?.changed && (!depDate || depDate >= todayStart)) {
            timeChangeReports.push({
              key: `${ev.id}-out`,
              event: ev,
              leg: 'Onward',
              flightNumber: ev.flight_number || '',
              dateStr: ev.travel_date || '',
              scheduledTime: `${ev.departure_time || '—'}${ev.arrival_time ? ` – ${ev.arrival_time}` : ''}`,
              live: outLive,
            })
          }
          const retDate = parseDdmmyyyy(ev.return_date || ev.travel_date)
          const retLive = liveFlightResults[`${ev.id}-return`]
          if (retLive?.changed && (!retDate || retDate >= todayStart)) {
            timeChangeReports.push({
              key: `${ev.id}-ret`,
              event: ev,
              leg: 'Return',
              flightNumber: ev.return_flight_number || ev.flight_number || '',
              dateStr: ev.return_date || ev.travel_date || '',
              scheduledTime: `${ev.return_departure_time || '—'}${ev.return_arrival_time ? ` – ${ev.return_arrival_time}` : ''}`,
              live: retLive,
            })
          }
        }
        if (timeChangeReports.length === 0) return null
        return (
          <section className="rounded-2xl border border-orange-300 bg-orange-50/70 p-4 shadow-sm sm:p-5">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <AlertTriangle className="h-4 w-4 text-orange-600" />
                <h3 className="text-sm font-bold text-orange-950">
                  Present &amp; Future Flight Time Change Reports ({timeChangeReports.length})
                </h3>
              </div>
              <button
                type="button"
                disabled={liveCheckLoading}
                onClick={() => handleCheckLiveFlights(upcomingEvents)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-orange-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-orange-900 hover:bg-orange-100 disabled:opacity-60"
              >
                <RefreshCw className={`h-3 w-3 ${liveCheckLoading ? 'animate-spin' : ''}`} />
                <span>{liveCheckLoading ? 'Checking...' : 'Refresh Live'}</span>
              </button>
            </div>
            <div className="space-y-2">
              {timeChangeReports.map((rep) => {
                const alertKey = `${rep.event.id}:${rep.live.message || ''}`
                const ackEntry = findAckEntry(alertKey)
                const isAck = Boolean(ackEntry)
                return (
                  <div
                    key={rep.key}
                    className="flex flex-col gap-2 rounded-xl border border-orange-200 bg-white p-3 text-xs sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-bold text-slate-900">
                          {rep.event.passenger_name || 'Passenger'}
                        </span>
                        {rep.flightNumber && (
                          <span className="rounded bg-orange-100 px-1.5 py-0.5 font-mono text-[10px] font-bold text-orange-900">
                            {rep.flightNumber}
                          </span>
                        )}
                        <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-700">
                          {rep.leg} • {rep.dateStr}
                        </span>
                        {isAck && (
                          <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-700">
                            Acknowledged{ackEntry?.by ? ` by ${ackEntry.by}` : ''}
                          </span>
                        )}
                      </div>
                      <p className="font-semibold text-orange-800">{rep.live.message}</p>
                      <p className="text-[11px] text-slate-600">
                        Scheduled: <span className="font-medium">{rep.scheduledTime}</span>
                        {rep.live.live_departure_time && (
                          <>
                            {' • '}Live:{' '}
                            <span className="font-bold text-orange-700">
                              {rep.live.live_departure_time}
                              {rep.live.live_arrival_time ? ` – ${rep.live.live_arrival_time}` : ''}
                            </span>
                          </>
                        )}
                      </p>
                    </div>
                    <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => openEventDetails(rep.event)}
                        className="rounded-lg bg-orange-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-orange-700"
                      >
                        View
                      </button>
                      <a
                        href={rep.live.google_url || getGoogleFlightUrl(rep.flightNumber, rep.dateStr)}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 rounded-lg border border-orange-300 bg-orange-50 px-2.5 py-1 text-[11px] font-semibold text-orange-900 hover:bg-orange-100"
                      >
                        <span>Google</span>
                        <ExternalLink className="h-3 w-3" />
                      </a>
                      {!isAck && onAcknowledgeFlightAlert && (
                        <button
                          type="button"
                          onClick={() => openAcknowledgeModal(rep.event, alertKey, rep.live.message)}
                          className="rounded-lg border border-emerald-300 bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-emerald-800 hover:bg-emerald-100"
                        >
                          Acknowledge
                        </button>
                      )}
                    </div>
                  </div>
                )
              })}
            </div>
          </section>
        )
      })()}

      {/* All Travel Schedules List */}
      {!showAddForm && (
      <section className="rounded-2xl border border-slate-200 bg-white p-3.5 shadow-sm sm:p-6">
        <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-wrap items-center gap-3">
            <h3 className="min-w-[230px] text-sm font-bold text-slate-900">
              {selectedDateLabel
                ? `Schedules — ${selectedDateLabel}`
                : scheduleScope === 'today'
                  ? 'Today Schedules'
                  : scheduleScope === 'month'
                    ? `Month Schedules (${monthLabel})`
                    : 'All Upcoming Schedules'}
            </h3>
            <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5 text-[11px] font-semibold">
              {[
                { id: 'today', label: 'Today' },
                { id: 'month', label: 'This Month' },
                { id: 'all', label: 'All Upcoming' },
              ].map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => {
                    setSelectedDay(null)
                    setScheduleScope(tab.id)
                  }}
                  className={`rounded-md px-2.5 py-1 transition ${
                    !selectedDateLabel && scheduleScope === tab.id
                      ? 'bg-[#2474E5] text-white shadow-2xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
            {selectedDateLabel && (
              <button
                type="button"
                onClick={() => setSelectedDay(null)}
                className="inline-flex items-center gap-1 rounded-full bg-blue-100 px-2.5 py-0.5 text-[11px] font-semibold text-blue-800 hover:bg-blue-200"
              >
                <span>Date: {selectedDateLabel}</span>
                <X className="h-3 w-3" />
              </button>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {filteredEvents.some((ev) => ev.flight_number) && (
              <button
                type="button"
                disabled={liveCheckLoading}
                onClick={() => handleCheckLiveFlights(filteredEvents)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50 px-3 py-1.5 text-xs font-semibold text-blue-700 transition hover:bg-blue-100 disabled:opacity-50"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${liveCheckLoading ? 'animate-spin' : ''}`} />
                <span>{liveCheckLoading ? 'Checking...' : 'Check Live Timing'}</span>
              </button>
            )}
            <div className="relative w-full sm:w-72">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search passenger, destination, date..."
                className="w-full rounded-lg border border-slate-300 bg-white py-1.5 pl-8 pr-8 text-xs text-slate-900 placeholder-slate-400 focus:border-blue-500 focus:outline-none"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-0.5 text-slate-400 hover:bg-slate-100"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          </div>
        </div>

        {liveCheckError && (
          <div className="mb-3 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2 text-xs text-red-700">
            {liveCheckError}
          </div>
        )}

        {(() => {
          const unacknowledgedChanged = Object.entries(liveFlightResults).filter(([id, r]) => {
            if (!r?.changed) return false
            const baseId = String(id).replace(/-return$/, '')
            return !findAckEntry(`${baseId}:${r.message || ''}`)
          })
          if (unacknowledgedChanged.length === 0) return null
          return (
            <div className="mb-3 flex items-center gap-2 rounded-xl border border-amber-300 bg-amber-50 px-3.5 py-2 text-xs font-semibold text-amber-900">
              <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600" />
              <span>
                Flight timing/date change detected on {unacknowledgedChanged.length} schedule(s). Review highlighted rows or verify on Google.
              </span>
            </div>
          )
        })()}

        {filteredEvents.length === 0 ? (
          <p className="rounded-xl border border-dashed border-slate-200 bg-slate-50/60 py-8 text-center text-xs text-slate-500">
            No travel schedules yet. Click <strong>Add Travel Date</strong> above to schedule one.
          </p>
        ) : (
          <>
            {/* Mobile Compact Card View */}
            <div className="space-y-3 md:hidden">
              {filteredEvents.map((ev) => {
                const outboundRoute =
                  ev.travel_from && ev.travel_to
                    ? `${ev.travel_from} → ${ev.travel_to}`
                    : ev.destination || ev.travel_to || ev.travel_from || '—'
                const hasReturn = Boolean(
                  ev.trip_type === 'round_trip' ||
                    ev.return_date ||
                    ev.return_flight_number ||
                    ev.return_from ||
                    ev.return_to ||
                    ev.return_departure_time ||
                    ev.return_arrival_time
                )
                const returnRoute =
                  ev.return_from && ev.return_to
                    ? `${ev.return_from} → ${ev.return_to}`
                    : ev.travel_to && ev.travel_from
                      ? `${ev.travel_to} → ${ev.travel_from}`
                      : ev.return_to || ev.return_from || '—'
                const outLive = liveFlightResults[ev.id]
                const retLive = liveFlightResults[`${ev.id}-return`]
                const changedLive = outLive?.changed ? outLive : retLive?.changed ? retLive : null
                const alertKey = changedLive ? `${ev.id}:${changedLive.message || ''}` : ''
                const ackEntry = findAckEntry(alertKey)
                const ackBy = typeof ackEntry === 'object' ? ackEntry?.by : ''
                return (
                  <div
                    key={`mob-${ev.id}`}
                    className="space-y-2 rounded-xl border border-slate-200 bg-slate-50/40 p-3 text-xs"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <div className="font-bold text-slate-900">{ev.passenger_name}</div>
                        <div className="mt-1 flex flex-wrap items-center gap-1.5">
                          <span className="font-semibold text-slate-800">
                            {ev.travel_date || '—'}
                          </span>
                          {hasReturn && ev.return_date && (
                            <span className="rounded border border-emerald-200 bg-emerald-50 px-1.5 py-0.5 text-[10px] font-bold text-emerald-700">
                              Ret: {ev.return_date}
                            </span>
                          )}
                          {hasReturn && (
                            <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-800">
                              Round Trip
                            </span>
                          )}
                        </div>
                      </div>
                      {ev.issue_from && (
                        <span className="rounded-full bg-indigo-100 px-2 py-0.5 text-[10px] font-bold text-indigo-800">
                          {ev.issue_from}
                        </span>
                      )}
                    </div>

                    <div className="grid grid-cols-2 gap-2 rounded-lg border border-slate-200 bg-white p-2 text-[11px]">
                      <div>
                        <span className="block text-[10px] font-semibold uppercase text-slate-400">
                          PNR
                        </span>
                        <span className="font-mono font-bold text-slate-900">{ev.pnr || '—'}</span>
                        {hasReturn && ev.return_pnr && ev.return_pnr !== ev.pnr && (
                          <div className="font-mono text-[10px] font-semibold text-emerald-700">
                            Ret: {ev.return_pnr}
                          </div>
                        )}
                      </div>
                      <div>
                        <span className="block text-[10px] font-semibold uppercase text-slate-400">
                          Flight No
                        </span>
                        <div className="flex flex-wrap items-center gap-1 font-mono font-bold text-blue-800">
                          <span>{ev.flight_number || '—'}</span>
                          {ev.flight_number && (
                            <a
                              href={
                                outLive?.google_url ||
                                getGoogleFlightUrl(ev.flight_number, ev.travel_date)
                              }
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex items-center gap-0.5 rounded border border-slate-200 px-1 py-0.5 font-sans text-[10px] text-slate-600"
                            >
                              Google <ExternalLink className="h-2.5 w-2.5" />
                            </a>
                          )}
                        </div>
                        {hasReturn && ev.return_flight_number && (
                          <div className="mt-0.5 font-mono text-[10px] font-semibold text-emerald-800">
                            Ret: {ev.return_flight_number}
                          </div>
                        )}
                      </div>
                      <div className="col-span-2 border-t border-slate-100 pt-1.5">
                        <div className="font-semibold text-slate-800">
                          {outboundRoute}{' '}
                          {(ev.departure_time || ev.arrival_time) && (
                            <span className="font-normal text-slate-500">
                              ({ev.departure_time || '—'}
                              {ev.arrival_time ? ` – ${ev.arrival_time}` : ''})
                            </span>
                          )}
                        </div>
                        {outLive?.changed && outLive?.live_departure_time && (
                          <div className="font-semibold text-amber-700">
                            Live: {outLive.live_departure_time}
                            {outLive.live_arrival_time ? ` – ${outLive.live_arrival_time}` : ''}
                          </div>
                        )}
                        {hasReturn && (
                          <div className="mt-1 font-semibold text-emerald-800">
                            {returnRoute}{' '}
                            {(ev.return_departure_time || ev.return_arrival_time) && (
                              <span className="font-normal text-slate-500">
                                ({ev.return_departure_time || '—'}
                                {ev.return_arrival_time ? ` – ${ev.return_arrival_time}` : ''})
                              </span>
                            )}
                          </div>
                        )}
                        {retLive?.changed && retLive?.live_departure_time && (
                          <div className="font-semibold text-amber-700">
                            Live: {retLive.live_departure_time}
                            {retLive.live_arrival_time ? ` – ${retLive.live_arrival_time}` : ''}
                          </div>
                        )}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                      <div>
                        {changedLive &&
                          (ackEntry ? (
                            <span className="inline-flex items-center gap-1 rounded-md border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-800">
                              <ShieldCheck className="h-3 w-3 text-emerald-600" />
                              <span>{ackBy ? `Acknowledged (${ackBy})` : 'Acknowledged'}</span>
                            </span>
                          ) : (
                            <button
                              type="button"
                              onClick={() => openAcknowledgeModal(ev, alertKey, changedLive.message)}
                              className="inline-flex items-center gap-1 rounded-md border border-emerald-300 bg-emerald-50 px-2 py-1 text-[10px] font-semibold text-emerald-800"
                            >
                              <ShieldCheck className="h-3 w-3 text-emerald-600" />
                              <span>Acknowledge</span>
                            </button>
                          ))}
                      </div>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => setViewingEvent(ev)}
                          className="rounded-md border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-blue-700"
                        >
                          View
                        </button>
                        {onUpdateEvent && (
                          <button
                            type="button"
                            onClick={() => startEditingEvent(ev)}
                            className="rounded-md border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700"
                          >
                            Edit
                          </button>
                        )}
                        {onDeleteEvent && (
                          <button
                            type="button"
                            onClick={() => onDeleteEvent(ev.id)}
                            className="rounded-md border border-red-200 bg-white px-2 py-1 text-[11px] font-semibold text-red-600"
                          >
                            Delete
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                )
              })}
            </div>

            {/* Desktop Table View */}
            <div className="hidden min-h-[210px] overflow-visible rounded-xl border border-slate-200 bg-white md:block">
            <table className="w-full table-fixed border-collapse text-left text-xs">
              <thead className="bg-slate-50 text-[11px] font-bold uppercase text-slate-500">
                <tr>
                  <th className="w-[18%] px-3.5 py-2.5">Passenger Name</th>
                  <th className="w-[10%] px-3.5 py-2.5">Travel Date</th>
                  <th className="w-[9%] px-3.5 py-2.5">PNR</th>
                  <th className="w-[13%] px-3.5 py-2.5">Flight No</th>
                  <th className="w-[16%] px-3.5 py-2.5">Sector with Timings</th>
                  <th className="w-[8%] px-3.5 py-2.5">Issued From</th>
                  <th className="w-[9%] px-3.5 py-2.5">Notes / Ref</th>
                  <th className="w-[11%] px-3.5 py-2.5">Acknowledge</th>
                  <th className="w-[6%] px-3.5 py-2.5 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 bg-white">
                {filteredEvents.map((ev) => {
                  const outboundRoute =
                    ev.travel_from && ev.travel_to
                      ? `${ev.travel_from} → ${ev.travel_to}`
                      : ev.destination || ev.travel_to || ev.travel_from || '—'
                  const hasReturn = Boolean(
                    ev.trip_type === 'round_trip' ||
                      ev.return_date ||
                      ev.return_flight_number ||
                      ev.return_from ||
                      ev.return_to ||
                      ev.return_departure_time ||
                      ev.return_arrival_time
                  )
                  const returnRoute =
                    ev.return_from && ev.return_to
                      ? `${ev.return_from} → ${ev.return_to}`
                      : ev.travel_to && ev.travel_from
                        ? `${ev.travel_to} → ${ev.travel_from}`
                        : ev.return_to || ev.return_from || '—'
                  const hasDifferentReturnPnr = Boolean(
                    ev.return_pnr && ev.return_pnr.trim() && ev.return_pnr.trim() !== (ev.pnr || '').trim()
                  )
                  const returnFlightNo = ev.return_flight_number || ''
                  return (
                    <tr key={ev.id} className="hover:bg-slate-50/70">
                        <td className="px-3.5 py-2.5 font-bold text-slate-900">
                          <div>{ev.passenger_name}</div>
                          {hasReturn && (
                            <span className="mt-0.5 inline-block rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-800">
                              Round Trip
                            </span>
                          )}
                        </td>
                        <td className="px-3.5 py-2.5">
                          <div className="font-semibold text-slate-900">
                            {ev.travel_date || '—'}
                          </div>
                          {hasReturn && ev.return_date && (
                            <span className="mt-1 inline-flex items-center rounded-md border border-emerald-200 bg-emerald-50 px-1.5 py-0.5 text-[10px] font-bold text-emerald-700">
                              Ret: {ev.return_date}
                            </span>
                          )}
                        </td>
                        <td className="px-3.5 py-2.5">
                          <div className="font-mono font-semibold text-slate-900">
                            {ev.pnr || '—'}
                          </div>
                          {hasReturn && hasDifferentReturnPnr && (
                            <div className="mt-1.5 border-t border-slate-100 pt-1 font-mono text-[11px] font-semibold text-emerald-800">
                              {ev.return_pnr}
                            </div>
                          )}
                        </td>
                        <td className="px-3.5 py-2.5">
                          <div className="flex items-center gap-1.5 font-mono text-[11px] font-semibold text-blue-800">
                            <span>{ev.flight_number || '—'}</span>
                            {ev.flight_number && (
                              <a
                                href={
                                  liveFlightResults[ev.id]?.google_url ||
                                  getGoogleFlightUrl(ev.flight_number, ev.travel_date)
                                }
                                target="_blank"
                                rel="noreferrer"
                                title="Check live timing on Google"
                                className="inline-flex items-center gap-0.5 rounded border border-slate-200 bg-white px-1.5 py-0.5 font-sans text-[10px] font-semibold text-slate-600 hover:bg-slate-50"
                              >
                                <span>Google</span>
                                <ExternalLink className="h-2.5 w-2.5" />
                              </a>
                            )}
                          </div>
                          {hasReturn && returnFlightNo && (hasDifferentReturnPnr || returnFlightNo !== ev.flight_number) && (
                            <div className="mt-1.5 flex items-center gap-1.5 border-t border-slate-100 pt-1 font-mono text-[11px] font-semibold text-emerald-800">
                              <span>{returnFlightNo}</span>
                              <a
                                href={getGoogleFlightUrl(returnFlightNo, ev.return_date || ev.travel_date)}
                                target="_blank"
                                rel="noreferrer"
                                title="Check return flight on Google"
                                className="inline-flex items-center gap-0.5 rounded border border-slate-200 bg-white px-1.5 py-0.5 font-sans text-[10px] font-semibold text-slate-600 hover:bg-slate-50"
                              >
                                <span>Google</span>
                                <ExternalLink className="h-2.5 w-2.5" />
                              </a>
                            </div>
                          )}
                          {(() => {
                            const outLive = liveFlightResults[ev.id]
                            const retLive = liveFlightResults[`${ev.id}-return`]
                            const liveItems = [
                              outLive ? { label: '', live: outLive } : null,
                              retLive ? { label: 'Ret: ', live: retLive } : null,
                            ].filter((x) => x && x.live?.changed)
                            if (liveItems.length === 0) return null
                            return liveItems.map(({ label, live }, idx) => {
                              const alertKey = `${ev.id}:${live.message || ''}`
                              const isAcknowledged = Boolean(findAckEntry(alertKey))
                              return (
                                <div key={idx} className="mt-1">
                                  <span
                                    className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                                      isAcknowledged
                                        ? 'bg-emerald-50 text-emerald-800'
                                        : 'bg-amber-100 text-amber-900'
                                    }`}
                                  >
                                    {!isAcknowledged && (
                                      <AlertTriangle className="h-2.5 w-2.5 text-amber-600" />
                                    )}
                                    <span>
                                      {label}
                                      {isAcknowledged ? 'Acknowledged' : live.message}
                                    </span>
                                  </span>
                                </div>
                              )
                            })
                          })()}
                        </td>
                        <td className="px-3.5 py-2.5">
                          <div className="font-medium text-slate-800">{outboundRoute}</div>
                          {(ev.departure_time || ev.arrival_time) && (
                            <div className="text-[11px] text-slate-500">
                              {ev.departure_time || '—'}
                              {ev.arrival_time ? ` – ${ev.arrival_time}` : ''}
                            </div>
                          )}
                          {liveFlightResults[ev.id]?.changed &&
                            (liveFlightResults[ev.id]?.live_departure_time ||
                              liveFlightResults[ev.id]?.live_arrival_time) && (
                              <div className="mt-0.5 text-[11px] font-semibold text-amber-700">
                                Live: {liveFlightResults[ev.id].live_departure_time || '—'}
                                {liveFlightResults[ev.id].live_arrival_time
                                  ? ` – ${liveFlightResults[ev.id].live_arrival_time}`
                                  : ''}
                              </div>
                            )}
                          {hasReturn && (
                            <div className="mt-1.5 border-t border-slate-100 pt-1">
                              <div className="font-medium text-emerald-800">{returnRoute}</div>
                              {(ev.return_departure_time || ev.return_arrival_time) && (
                                <div className="text-[11px] text-slate-500">
                                  {ev.return_departure_time || '—'}
                                  {ev.return_arrival_time ? ` – ${ev.return_arrival_time}` : ''}
                                </div>
                              )}
                              {liveFlightResults[`${ev.id}-return`]?.changed &&
                                (liveFlightResults[`${ev.id}-return`]?.live_departure_time ||
                                  liveFlightResults[`${ev.id}-return`]?.live_arrival_time) && (
                                  <div className="mt-0.5 text-[11px] font-semibold text-amber-700">
                                    Live: {liveFlightResults[`${ev.id}-return`].live_departure_time || '—'}
                                    {liveFlightResults[`${ev.id}-return`].live_arrival_time
                                      ? ` – ${liveFlightResults[`${ev.id}-return`].live_arrival_time}`
                                      : ''}
                                  </div>
                                )}
                            </div>
                          )}
                        </td>
                        <td className="px-3.5 py-2.5">
                          {ev.issue_from ? (
                            <span className="rounded-full bg-indigo-100 px-2 py-0.5 text-[10px] font-bold text-indigo-800">
                              {ev.issue_from}
                            </span>
                          ) : (
                            <span className="text-slate-400">—</span>
                          )}
                        </td>
                        <td className="px-3.5 py-2.5 text-[11px] text-slate-600">
                          {ev.passport_number && (
                            <div className="font-mono text-slate-700">
                              Ref: {ev.passport_number}
                            </div>
                          )}
                          {ev.notes && <div>{ev.notes}</div>}
                          {!ev.passport_number && !ev.notes && '—'}
                        </td>
                        <td className="px-3.5 py-2.5">
                          {(() => {
                            const outLive = liveFlightResults[ev.id]
                            const retLive = liveFlightResults[`${ev.id}-return`]
                            const changedLive = outLive?.changed
                              ? outLive
                              : retLive?.changed
                                ? retLive
                                : null
                            if (!changedLive) {
                              return <span className="text-slate-400">—</span>
                            }
                            const alertKey = `${ev.id}:${changedLive.message || ''}`
                            const ackEntry = findAckEntry(alertKey)
                            const ackBy = typeof ackEntry === 'object' ? ackEntry?.by : ''
                            if (ackEntry) {
                              return (
                                <span className="inline-flex items-center gap-1 rounded-md border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-800">
                                  <ShieldCheck className="h-3 w-3 text-emerald-600" />
                                  <span>{ackBy ? `Acknowledged (${ackBy})` : 'Acknowledged'}</span>
                                </span>
                              )
                            }
                            return (
                              <button
                                type="button"
                                onClick={() => openAcknowledgeModal(ev, alertKey, changedLive.message)}
                                className="inline-flex items-center gap-1 rounded-md border border-emerald-300 bg-emerald-50 px-2.5 py-1 text-[10px] font-semibold text-emerald-800 transition hover:bg-emerald-100"
                              >
                                <ShieldCheck className="h-3 w-3 text-emerald-600" />
                                <span>Acknowledge</span>
                              </button>
                            )
                          })()}
                        </td>
                        <td className="px-3.5 py-2.5 text-right">
                          <div
                            className="inline-block text-left"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation()
                                const rect = e.currentTarget.getBoundingClientRect()
                                setOpenActionMenu((curr) =>
                                  curr?.ev?.id === ev.id
                                    ? null
                                    : {
                                        ev,
                                        top:
                                          rect.bottom + 140 > window.innerHeight
                                            ? Math.max(8, rect.top - 135)
                                            : rect.bottom + 6,
                                        right: Math.max(8, window.innerWidth - rect.right),
                                      }
                                )
                              }}
                              className={`inline-flex h-8 w-8 items-center justify-center rounded-full border transition ${
                                openActionMenu?.ev?.id === ev.id
                                  ? 'border-blue-200 bg-blue-50 text-[#1d4ed8] shadow-2xs'
                                  : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-100'
                              }`}
                              title="Actions"
                            >
                              <MoreVertical className="h-4 w-4" />
                            </button>
                          </div>
                        </td>
                      </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
          </>
        )}
      </section>
      )}

      {ackModalState && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
          onClick={() => setAckModalState(null)}
        >
          <div
            className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-5 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-3 flex items-center justify-between border-b border-slate-100 pb-2.5">
              <div className="flex items-center gap-2">
                <ShieldCheck className="h-5 w-5 text-emerald-600" />
                <h3 className="text-sm font-bold text-slate-900">
                  Acknowledge Flight Delay (2-Step Verification)
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setAckModalState(null)}
                className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="mb-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
              <div className="font-bold">
                {ackModalState.passengerName}
                {ackModalState.flightNumber ? ` • ${ackModalState.flightNumber}` : ''}
              </div>
              <div className="mt-0.5 text-[11px]">{ackModalState.message}</div>
            </div>
            <form
              onSubmit={(e) => {
                e.preventDefault()
                if (!ackByName.trim()) return
                onAcknowledgeFlightAlert?.(ackModalState.alertKey, ackByName.trim())
                setAckModalState(null)
                setAckByName('')
              }}
              className="space-y-3"
            >
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Enter Your Name to Verify *
                </label>
                <input
                  type="text"
                  required
                  autoFocus
                  value={ackByName}
                  onChange={(e) => setAckByName(e.target.value)}
                  placeholder="Enter staff / verifier full name..."
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs text-slate-900 placeholder-slate-400 focus:border-emerald-500 focus:outline-none"
                />
              </div>
              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setAckModalState(null)}
                  className="rounded-lg border border-slate-200 bg-white px-3.5 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={!ackByName.trim()}
                  className="rounded-lg bg-emerald-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  Confirm &amp; Acknowledge
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
      {openActionMenu && (
        <>
          <div
            className="fixed inset-0 z-40"
            onClick={() => setOpenActionMenu(null)}
          />
          <div
            style={{ top: openActionMenu.top, right: openActionMenu.right }}
            className="animate-three-dots-menu fixed z-50 w-44 overflow-hidden rounded-xl border border-slate-200 bg-white py-1 text-xs text-slate-700 shadow-xl"
          >
            <button
              type="button"
              onClick={() => {
                const target = openActionMenu.ev
                setOpenActionMenu(null)
                setViewingEvent(target)
              }}
              className="flex w-full items-center gap-2.5 px-3.5 py-2 text-left font-medium text-slate-700 transition hover:bg-slate-50"
            >
              <Eye className="h-3.5 w-3.5 text-blue-600" />
              <span>View Schedule</span>
            </button>
            {onUpdateEvent && (
              <button
                type="button"
                onClick={() => {
                  const target = openActionMenu.ev
                  setOpenActionMenu(null)
                  startEditingEvent(target)
                }}
                className="flex w-full items-center gap-2.5 px-3.5 py-2 text-left font-medium text-slate-700 transition hover:bg-slate-50"
              >
                <Pencil className="h-3.5 w-3.5 text-slate-500" />
                <span>Edit</span>
              </button>
            )}
            {onDeleteEvent && (
              <>
                <div className="my-1 border-t border-slate-100" />
                <button
                  type="button"
                  onClick={() => {
                    const target = openActionMenu.ev
                    setOpenActionMenu(null)
                    onDeleteEvent(target.id)
                  }}
                  className="flex w-full items-center gap-2.5 px-3.5 py-2 text-left font-medium text-red-600 transition hover:bg-red-50"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  <span>Delete</span>
                </button>
              </>
            )}
          </div>
        </>
      )}
    </div>
  )
}

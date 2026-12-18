import { Fragment, useMemo, useRef, useState } from 'react'
import {
  AlertTriangle,
  ArrowLeft,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  Loader2,
  MapPin,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
  Trash2,
  UploadCloud,
  X,
} from 'lucide-react'
import DateField from './DateField'
import { apiFetch } from '../lib/supabase'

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
const ISSUE_FROM_OPTIONS = ['IndiGo', 'Aerticket', 'Alhind', 'TBO', 'Scoot']

export default function TravelCalendarSection({
  events,
  records,
  schedulesOnly = false,
  initialViewingEvent = null,
  onBack,
  onAddEvent,
  onDeleteEvent,
}) {
  const today = new Date()
  const [viewYear, setViewYear] = useState(today.getFullYear())
  const [viewMonth, setViewMonth] = useState(today.getMonth())
  const [selectedDay, setSelectedDay] = useState(null)
  const [viewingEvent, setViewingEvent] = useState(initialViewingEvent)
  const [searchQuery, setSearchQuery] = useState('')
  const [showAddForm, setShowAddForm] = useState(false)
  const [isScanningTicket, setIsScanningTicket] = useState(false)
  const [ticketError, setTicketError] = useState('')
  const ticketInputRef = useRef(null)

  const [liveCheckLoading, setLiveCheckLoading] = useState(false)
  const [liveFlightResults, setLiveFlightResults] = useState({})
  const [liveCheckError, setLiveCheckError] = useState('')

  const getGoogleFlightUrl = (fn, dateStr) =>
    `https://www.google.com/search?q=${encodeURIComponent(`${fn || ''} ${dateStr || ''} flight status`.trim())}`

  const handleCheckLiveFlights = async (targetEvents) => {
    const list = (targetEvents || []).filter((ev) => (ev.flight_number || '').trim())
    if (list.length === 0) {
      setLiveCheckError('No flight numbers found to check.')
      return
    }
    setLiveCheckLoading(true)
    setLiveCheckError('')
    try {
      const res = await apiFetch('/api/flights/check-live', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          flights: list.map((ev) => ({
            id: ev.id,
            flight_number: ev.flight_number || '',
            travel_date: ev.travel_date || '',
            departure_time: ev.departure_time || '',
            arrival_time: ev.arrival_time || '',
            travel_from: ev.travel_from || '',
            travel_to: ev.travel_to || ev.destination || '',
          })),
        }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        throw new Error(data.detail || `Live check failed (${res.status})`)
      }
      const next = { ...liveFlightResults }
      for (const item of data.results || []) {
        if (item.id) next[item.id] = item
      }
      setLiveFlightResults(next)
    } catch (err) {
      setLiveCheckError(err.message || 'Failed to check live flight timing.')
    } finally {
      setLiveCheckLoading(false)
    }
  }

  const [selectedCustomerId, setSelectedCustomerId] = useState('')
  const [passengerName, setPassengerName] = useState('')
  const [flightNumber, setFlightNumber] = useState('')
  const [travelFrom, setTravelFrom] = useState('')
  const [travelTo, setTravelTo] = useState('')
  const [pnr, setPnr] = useState('')
  const [travelDate, setTravelDate] = useState('')
  const [returnDate, setReturnDate] = useState('')
  const [departureTime, setDepartureTime] = useState('')
  const [arrivalTime, setArrivalTime] = useState('')
  const [issueFrom, setIssueFrom] = useState('')
  const [notes, setNotes] = useState('')
  const [tripType, setTripType] = useState('one_way') // 'one_way' | 'round_trip'
  const [returnFlightNumber, setReturnFlightNumber] = useState('')
  const [returnPnr, setReturnPnr] = useState('')
  const [returnFrom, setReturnFrom] = useState('')
  const [returnTo, setReturnTo] = useState('')
  const [returnDepartureTime, setReturnDepartureTime] = useState('')
  const [returnArrivalTime, setReturnArrivalTime] = useState('')
  const [isVerified, setIsVerified] = useState(false)

  const monthLabel = new Date(viewYear, viewMonth, 1).toLocaleString('en-US', {
    month: 'long',
    year: 'numeric',
  })

  const calendarCells = useMemo(() => {
    const firstDay = new Date(viewYear, viewMonth, 1).getDay()
    const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate()
    const cells = []
    for (let i = 0; i < firstDay; i++) cells.push(null)
    for (let d = 1; d <= daysInMonth; d++) cells.push(d)
    return cells
  }, [viewYear, viewMonth])

  const eventsByDay = useMemo(() => {
    const map = new Map()
    const pushDay = (dt, ev, kind) => {
      if (!dt || dt.getFullYear() !== viewYear || dt.getMonth() !== viewMonth) return
      const day = dt.getDate()
      if (!map.has(day)) map.set(day, [])
      map.get(day).push({ ev, kind })
    }
    for (const ev of events || []) {
      pushDay(parseDdmmyyyy(ev.travel_date), ev, 'depart')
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
    const list = (events || []).filter((ev) => {
      if (selectedDateLabel) {
        const matchesDate =
          ev.travel_date === selectedDateLabel || ev.return_date === selectedDateLabel
        if (!matchesDate) return false
      }
      if (!q) return true
      const hay = [
        ev.passenger_name,
        ev.flight_number,
        ev.travel_from,
        ev.travel_to,
        ev.destination,
        ev.pnr,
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
  }, [events, searchQuery, selectedDateLabel])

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
    try {
      const formData = new FormData()
      formData.append('file', file)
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
      if (t.travel_from) setTravelFrom(t.travel_from)
      if (t.travel_to) setTravelTo(t.travel_to)
      if (t.flight) setFlightNumber(t.flight)
      if (t.pnr) setPnr(t.pnr)
      if (t.travel_date) setTravelDate(t.travel_date)
      if (t.return_date) setReturnDate(t.return_date)
      if (t.departure_time) setDepartureTime(t.departure_time)
      if (t.arrival_time) setArrivalTime(t.arrival_time)
      if (t.issue_from) setIssueFrom(t.issue_from)
      if (t.notes) setNotes(t.notes)
      if (t.is_round_trip || t.return_date || t.return_flight) {
        setTripType('round_trip')
        if (t.return_flight) setReturnFlightNumber(t.return_flight)
        if (t.return_from) setReturnFrom(t.return_from)
        if (t.return_to) setReturnTo(t.return_to)
        if (t.return_departure_time) setReturnDepartureTime(t.return_departure_time)
        if (t.return_arrival_time) setReturnArrivalTime(t.return_arrival_time)
      }
      setIsVerified(false)
    } catch (err) {
      setTicketError(err.message || 'Could not extract ticket details.')
    } finally {
      setIsScanningTicket(false)
      if (ticketInputRef.current) ticketInputRef.current.value = ''
    }
  }

  const handleSubmit = (e) => {
    e.preventDefault()
    if (!isVerified || !passengerName.trim() || !travelDate.trim()) return
    const fromVal = travelFrom.trim()
    const toVal = travelTo.trim()
    const routeLabel =
      fromVal && toVal ? `${fromVal} → ${toVal}` : toVal || fromVal
    const refCustomer = (records || []).find((r) => r.id === selectedCustomerId)
    onAddEvent({
      id: `trv-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      passenger_name: passengerName.trim(),
      passport_number: refCustomer?.passport_number || '',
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
    })
    setSelectedCustomerId('')
    setPassengerName('')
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
                {hasReturn ? 'Round Trip' : 'One Way'}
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

          {liveFlightResults[viewingEvent.id] && (
            <div
              className={`mb-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3.5 py-2.5 text-xs ${
                liveFlightResults[viewingEvent.id].changed
                  ? 'border-amber-300 bg-amber-50 text-amber-900'
                  : 'border-blue-200 bg-blue-50/70 text-blue-900'
              }`}
            >
              <div className="flex items-center gap-2 font-semibold">
                {liveFlightResults[viewingEvent.id].changed && (
                  <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600" />
                )}
                <span>{liveFlightResults[viewingEvent.id].message}</span>
              </div>
              {liveFlightResults[viewingEvent.id].live_departure_time && (
                <span className="font-mono text-[11px]">
                  Live: {liveFlightResults[viewingEvent.id].live_date || viewingEvent.travel_date} •{' '}
                  {liveFlightResults[viewingEvent.id].live_departure_time}
                  {liveFlightResults[viewingEvent.id].live_arrival_time
                    ? `–${liveFlightResults[viewingEvent.id].live_arrival_time}`
                    : ''}
                </span>
              )}
            </div>
          )}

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
          <div className="flex items-center justify-between">
            <button
              type="button"
              onClick={onBack}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 shadow-2xs transition hover:bg-slate-50"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              <span>Back to Dashboard</span>
            </button>

            <button
              type="button"
              onClick={() => setShowAddForm((v) => !v)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#1d6ce0] px-3.5 py-2 text-xs font-semibold text-white shadow-sm transition hover:bg-blue-700"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>{showAddForm ? 'Close Form' : 'Add Travel Date'}</span>
            </button>
          </div>

          {showAddForm && (
        <form
          onSubmit={handleSubmit}
          className="rounded-2xl border border-blue-200 bg-white p-5 shadow-sm"
        >
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-bold text-slate-900">
              Schedule Customer Travel
            </h3>

            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5 text-xs font-semibold">
                <button
                  type="button"
                  onClick={() => {
                    setTripType('one_way')
                    setIsVerified(false)
                  }}
                  className={`rounded-md px-2.5 py-1 transition ${
                    tripType === 'one_way'
                      ? 'bg-slate-900 text-white'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  One Way
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setTripType('round_trip')
                    if (!returnFrom && travelTo) setReturnFrom(travelTo)
                    if (!returnTo && travelFrom) setReturnTo(travelFrom)
                    setIsVerified(false)
                  }}
                  className={`rounded-md px-2.5 py-1 transition ${
                    tripType === 'round_trip'
                      ? 'bg-blue-600 text-white'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Round Trip
                </button>
              </div>

              <input
                ref={ticketInputRef}
                type="file"
                accept=".pdf,.jpg,.jpeg,.png,.webp,application/pdf,image/*"
                onChange={(e) => handleTicketUpload(e.target.files?.[0])}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => ticketInputRef.current?.click()}
                disabled={isScanningTicket}
                className="inline-flex items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50 px-3 py-1.5 text-xs font-semibold text-blue-700 transition hover:bg-blue-100 disabled:opacity-50"
              >
                {isScanningTicket ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    <span>Reading Ticket...</span>
                  </>
                ) : (
                  <>
                    <UploadCloud className="h-3.5 w-3.5" />
                    <span>Upload Ticket</span>
                  </>
                )}
              </button>
            </div>
          </div>

          {ticketError && (
            <p className="mb-3 rounded-lg border border-red-200 bg-red-50 px-3 py-1.5 text-xs text-red-700">
              {ticketError}
            </p>
          )}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-12">
            <div className="sm:col-span-6">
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

            <div className="sm:col-span-3">
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Flight Number
              </label>
              <input
                type="text"
                value={flightNumber}
                onChange={(e) => {
                  setFlightNumber(e.target.value.toUpperCase())
                  setIsVerified(false)
                }}
                placeholder="e.g. 6E 881"
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-mono text-slate-900 focus:border-blue-500 focus:outline-none"
              />
            </div>

            <div className="sm:col-span-3">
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
                placeholder="e.g. A7YYMI"
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-mono text-slate-900 focus:border-blue-500 focus:outline-none"
              />
            </div>

            <div className="sm:col-span-4">
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Travel From
              </label>
              <input
                type="text"
                value={travelFrom}
                onChange={(e) => {
                  setTravelFrom(e.target.value)
                  setIsVerified(false)
                }}
                placeholder="e.g. Chennai"
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-500 focus:outline-none"
              />
            </div>

            <div className="sm:col-span-4">
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Travel To
              </label>
              <input
                type="text"
                value={travelTo}
                onChange={(e) => {
                  setTravelTo(e.target.value)
                  setIsVerified(false)
                }}
                placeholder="e.g. Coimbatore"
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-500 focus:outline-none"
              />
            </div>

            <div className="sm:col-span-4">
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Issue From
              </label>
              <select
                value={issueFrom}
                onChange={(e) => {
                  setIssueFrom(e.target.value)
                  setIsVerified(false)
                }}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-500 focus:outline-none"
              >
                <option value="">Select source</option>
                {ISSUE_FROM_OPTIONS.map((opt) => (
                  <option key={opt} value={opt}>
                    {opt}
                  </option>
                ))}
              </select>
            </div>

            <div className="sm:col-span-3">
              <DateField
                label="Travel Date *"
                value={travelDate}
                onChange={(v) => {
                  setTravelDate(v)
                  setIsVerified(false)
                }}
              />
            </div>

            <div className="sm:col-span-3">
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Departure Time
              </label>
              <input
                type="text"
                value={departureTime}
                onChange={(e) => {
                  setDepartureTime(e.target.value)
                  setIsVerified(false)
                }}
                placeholder="e.g. 13:55"
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-500 focus:outline-none"
              />
            </div>

            <div className="sm:col-span-3">
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Arrival Time
              </label>
              <input
                type="text"
                value={arrivalTime}
                onChange={(e) => {
                  setArrivalTime(e.target.value)
                  setIsVerified(false)
                }}
                placeholder="e.g. 15:10"
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-500 focus:outline-none"
              />
            </div>

            <div className="sm:col-span-3">
              <DateField
                label="Return Date (Optional)"
                value={returnDate}
                onChange={(v) => {
                  setReturnDate(v)
                  setIsVerified(false)
                }}
              />
            </div>

            <div className="sm:col-span-7">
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

            <div className="sm:col-span-5">
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Client Ref (From Passport)
              </label>
              <select
                value={selectedCustomerId}
                onChange={(e) => handleCustomerPick(e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-500 focus:outline-none"
              >
                <option value="">— Select Client Ref from Passport —</option>
                {(records || []).map((r) => (
                  <option key={r.id} value={r.id}>
                    {[r.first_name, r.last_name].filter(Boolean).join(' ')} ({r.passport_number || 'No PP'})
                  </option>
                ))}
              </select>
            </div>

            {tripType === 'round_trip' && (
              <div className="mt-2 space-y-4 rounded-xl border border-blue-200 bg-blue-50/40 p-4 sm:col-span-12">
                <p className="text-xs font-bold uppercase tracking-wider text-blue-800">
                  Round Trip — Return Leg Details
                </p>
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-12">
                  <div className="sm:col-span-3">
                    <label className="mb-1 block text-xs font-semibold text-slate-700">
                      Return Flight No.
                    </label>
                    <input
                      type="text"
                      value={returnFlightNumber}
                      onChange={(e) => {
                        setReturnFlightNumber(e.target.value.toUpperCase())
                        setIsVerified(false)
                      }}
                      placeholder="e.g. EK 544"
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-mono text-slate-900 focus:border-blue-500 focus:outline-none"
                    />
                  </div>
                  <div className="sm:col-span-3">
                    <label className="mb-1 block text-xs font-semibold text-slate-700">
                      Return PNR (Optional)
                    </label>
                    <input
                      type="text"
                      value={returnPnr}
                      onChange={(e) => {
                        setReturnPnr(e.target.value.toUpperCase())
                        setIsVerified(false)
                      }}
                      placeholder="Same if blank"
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-mono text-slate-900 focus:border-blue-500 focus:outline-none"
                    />
                  </div>
                  <div className="sm:col-span-3">
                    <label className="mb-1 block text-xs font-semibold text-slate-700">
                      Return From
                    </label>
                    <input
                      type="text"
                      value={returnFrom}
                      onChange={(e) => {
                        setReturnFrom(e.target.value)
                        setIsVerified(false)
                      }}
                      placeholder="e.g. Coimbatore"
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-500 focus:outline-none"
                    />
                  </div>
                  <div className="sm:col-span-3">
                    <label className="mb-1 block text-xs font-semibold text-slate-700">
                      Return To
                    </label>
                    <input
                      type="text"
                      value={returnTo}
                      onChange={(e) => {
                        setReturnTo(e.target.value)
                        setIsVerified(false)
                      }}
                      placeholder="e.g. Chennai"
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-500 focus:outline-none"
                    />
                  </div>
                  <div className="sm:col-span-4">
                    <DateField
                      label="Return Date"
                      value={returnDate}
                      onChange={(v) => {
                        setReturnDate(v)
                        setIsVerified(false)
                      }}
                    />
                  </div>
                  <div className="sm:col-span-4">
                    <label className="mb-1 block text-xs font-semibold text-slate-700">
                      Return Departure Time
                    </label>
                    <input
                      type="text"
                      value={returnDepartureTime}
                      onChange={(e) => {
                        setReturnDepartureTime(e.target.value)
                        setIsVerified(false)
                      }}
                      placeholder="e.g. 14:15"
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-500 focus:outline-none"
                    />
                  </div>
                  <div className="sm:col-span-4">
                    <label className="mb-1 block text-xs font-semibold text-slate-700">
                      Return Arrival Time
                    </label>
                    <input
                      type="text"
                      value={returnArrivalTime}
                      onChange={(e) => {
                        setReturnArrivalTime(e.target.value)
                        setIsVerified(false)
                      }}
                      placeholder="e.g. 19:50"
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-500 focus:outline-none"
                    />
                  </div>
                </div>
              </div>
            )}
          </div>

          <div className="mt-4 flex flex-wrap items-center justify-end gap-2.5">
            {!isVerified && (
              <span className="mr-auto text-xs font-medium text-amber-700">
                Ensure the details for verify to save travel schedule.
              </span>
            )}
            <button
              type="button"
              onClick={() => setShowAddForm(false)}
              className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() => setIsVerified((v) => !v)}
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
              Save Travel Schedule
            </button>
          </div>
        </form>
      )}

      {/* Calendar Month Grid */}
      <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <div className="mb-4 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-blue-50 text-blue-600">
              <CalendarDays className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-900">
                Travel Calendar — {monthLabel}
              </h2>
              <p className="text-xs text-slate-500">
                {(events || []).length} total scheduled trip(s)
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={prevMonth}
              className="rounded-lg border border-slate-200 bg-white p-1.5 text-slate-600 hover:bg-slate-50"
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
              className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              Today
            </button>
            <button
              type="button"
              onClick={nextMonth}
              className="rounded-lg border border-slate-200 bg-white p-1.5 text-slate-600 hover:bg-slate-50"
              title="Next Month"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="grid grid-cols-7 gap-1 text-center text-[11px] font-bold uppercase text-slate-400">
          {WEEKDAYS.map((d) => (
            <div key={d} className="py-1.5">
              {d}
            </div>
          ))}
        </div>

        <div className="grid grid-cols-7 gap-1">
          {calendarCells.map((day, idx) => {
            if (!day) {
              return <div key={`empty-${idx}`} className="min-h-[76px] rounded-lg bg-slate-50/40" />
            }
            const dayEvents = eventsByDay.get(day) || []
            const isToday =
              day === today.getDate() &&
              viewMonth === today.getMonth() &&
              viewYear === today.getFullYear()

            const isSelected = selectedDay === day

            return (
              <button
                key={day}
                type="button"
                onClick={() => {
                  const nextDay = selectedDay === day ? null : day
                  setSelectedDay(nextDay)
                }}
                className={`min-h-[76px] w-full rounded-lg border p-1.5 text-left transition hover:border-blue-300 ${
                  isSelected
                    ? 'border-blue-500 bg-blue-50/70 ring-2 ring-blue-400/50'
                    : isToday
                      ? 'border-blue-400 bg-blue-50/40'
                      : dayEvents.length > 0
                        ? 'border-indigo-200 bg-indigo-50/20'
                        : 'border-slate-100 bg-white'
                }`}
              >
                <span
                  className={`inline-flex h-5 w-5 items-center justify-center rounded-full text-[11px] font-bold ${
                    isToday ? 'bg-blue-600 text-white' : 'text-slate-700'
                  }`}
                >
                  {day}
                </span>
                <div className="mt-1 space-y-0.5">
                  {dayEvents.slice(0, 2).map(({ ev, kind }) => (
                    <div
                      key={`${ev.id}-${kind}`}
                      className={`truncate rounded px-1 py-0.5 text-[10px] font-semibold ${
                        kind === 'return'
                          ? 'bg-emerald-100 text-emerald-800'
                          : 'bg-blue-100 text-blue-800'
                      }`}
                      title={`${kind === 'return' ? 'Return' : 'Travel'}: ${ev.passenger_name}${
                        kind === 'return'
                          ? ev.return_to
                            ? ` → ${ev.return_to}`
                            : ''
                          : ev.travel_to || ev.destination
                            ? ` → ${ev.travel_to || ev.destination}`
                            : ''
                      }`}
                    >
                      {kind === 'return' ? `↩ ${ev.passenger_name}` : ev.passenger_name}
                    </div>
                  ))}
                  {dayEvents.length > 2 && (
                    <div className="text-[10px] font-semibold text-slate-500">
                      +{dayEvents.length - 2} more
                    </div>
                  )}
                </div>
              </button>
            )
          })}
        </div>
      </section>
        </>
      )}

      {/* All Travel Schedules List */}
      <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-sm font-bold text-slate-900">
              All Travel Schedules ({filteredEvents.length})
            </h3>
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

        {Object.values(liveFlightResults).some((r) => r.changed) && (
          <div className="mb-3 flex items-center gap-2 rounded-xl border border-amber-300 bg-amber-50 px-3.5 py-2 text-xs font-semibold text-amber-900">
            <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600" />
            <span>
              Flight timing/date change detected on{' '}
              {Object.values(liveFlightResults).filter((r) => r.changed).length} schedule(s). Review highlighted rows or verify on Google.
            </span>
          </div>
        )}

        {filteredEvents.length === 0 ? (
          <p className="rounded-xl border border-dashed border-slate-200 bg-slate-50/60 py-8 text-center text-xs text-slate-500">
            No travel schedules yet. Click <strong>Add Travel Date</strong> above to schedule one.
          </p>
        ) : (
          <div className="overflow-x-auto rounded-xl border border-slate-200">
            <table className="w-full border-collapse text-left text-xs">
              <thead className="bg-slate-50 text-[11px] font-bold uppercase text-slate-500">
                <tr>
                  <th className="px-3.5 py-2.5">Passenger</th>
                  <th className="px-3.5 py-2.5">Flight &amp; PNR</th>
                  <th className="px-3.5 py-2.5">Route</th>
                  <th className="px-3.5 py-2.5">Travel Date &amp; Time</th>
                  <th className="px-3.5 py-2.5">Return Leg</th>
                  <th className="px-3.5 py-2.5">Issue From</th>
                  <th className="px-3.5 py-2.5">Notes / Ref</th>
                  <th className="px-3.5 py-2.5 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 bg-white">
                {filteredEvents.map((ev) => {
                  const outboundRoute =
                    ev.travel_from && ev.travel_to
                      ? `${ev.travel_from} → ${ev.travel_to}`
                      : ev.destination || ev.travel_to || ev.travel_from || '—'
                  const returnRoute =
                    ev.return_from && ev.return_to
                      ? `${ev.return_from} → ${ev.return_to}`
                      : ''
                  return (
                    <tr key={ev.id} className="hover:bg-slate-50/70">
                        <td className="px-3.5 py-2.5 font-bold text-slate-900">
                          <div>{ev.passenger_name}</div>
                          {ev.trip_type === 'round_trip' && (
                            <span className="mt-0.5 inline-block rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-800">
                              Round Trip
                            </span>
                          )}
                        </td>
                        <td className="px-3.5 py-2.5">
                          <div className="flex items-center gap-1.5 font-mono font-semibold text-blue-800">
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
                          {ev.pnr && (
                            <div className="font-mono text-[11px] text-slate-500">
                              PNR: {ev.pnr}
                            </div>
                          )}
                          {liveFlightResults[ev.id] && (
                            <div
                              className={`mt-1 inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                                liveFlightResults[ev.id].changed
                                  ? 'bg-amber-100 text-amber-900'
                                  : 'bg-blue-50 text-blue-800'
                              }`}
                            >
                              {liveFlightResults[ev.id].changed && (
                                <AlertTriangle className="h-2.5 w-2.5 text-amber-600" />
                              )}
                              <span>{liveFlightResults[ev.id].message}</span>
                            </div>
                          )}
                        </td>
                        <td className="px-3.5 py-2.5 font-medium text-slate-800">
                          {outboundRoute}
                        </td>
                        <td className="px-3.5 py-2.5">
                          <div className="font-semibold text-slate-900">
                            {ev.travel_date || '—'}
                          </div>
                          {(ev.departure_time || ev.arrival_time) && (
                            <div className="text-[11px] text-slate-500">
                              {ev.departure_time || '—'}
                              {ev.arrival_time ? ` – ${ev.arrival_time}` : ''}
                            </div>
                          )}
                        </td>
                        <td className="px-3.5 py-2.5">
                          {ev.return_date || ev.return_flight_number ? (
                            <div>
                              <div className="font-semibold text-emerald-800">
                                {ev.return_date || '—'}
                                {ev.return_flight_number ? ` (${ev.return_flight_number})` : ''}
                              </div>
                              {(returnRoute || ev.return_departure_time) && (
                                <div className="text-[11px] text-slate-500">
                                  {returnRoute}
                                  {ev.return_departure_time
                                    ? ` • ${ev.return_departure_time}${ev.return_arrival_time ? `–${ev.return_arrival_time}` : ''}`
                                    : ''}
                                </div>
                              )}
                            </div>
                          ) : (
                            <span className="text-slate-400">—</span>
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
                        <td className="px-3.5 py-2.5 text-right">
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => setViewingEvent(ev)}
                              className="rounded-md border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-blue-700 transition hover:border-blue-300 hover:bg-blue-50"
                            >
                              View Details
                            </button>
                            <button
                              type="button"
                              onClick={() => onDeleteEvent(ev.id)}
                              className="rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-red-600"
                              title="Delete travel event"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  )
}

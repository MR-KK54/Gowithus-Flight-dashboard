import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  ExternalLink,
  FileText,
  Loader2,
  MapPin,
  Printer,
  RefreshCw,
  Search,
  X,
} from 'lucide-react'
import { apiFetch } from '../lib/supabase'

export default function FlightReportSection({
  travelEvents = [],
  visaRecords = [],
  hotelEvents = [],
  tourEvents = [],
  records = [],
  leaveRequests = [],
  isSuperAdmin = false,
  currentUserEmail = '',
  teamUsers = [],
  activityLogs = [],
  deletedAdminLogIds = [],
  onDeleteActivityLogs,
  acknowledgedFlightAlerts = [],
  onAcknowledgeFlightAlert,
  onBack,
}) {
  const [reportCategory, setReportCategory] = useState('upcoming_flights')
  const [liveMap, setLiveMap] = useState({})
  const [isChecking, setIsChecking] = useState(false)
  const [filterMode, setFilterMode] = useState('ALL')
  const [visaFilter, setVisaFilter] = useState('ALL')
  const [attendanceFilter, setAttendanceFilter] = useState('ALL')
  const [attendanceUserFilter, setAttendanceUserFilter] = useState('ALL')
  const [attendanceMonthFilter, setAttendanceMonthFilter] = useState('ALL')
  const [attendanceYearFilter, setAttendanceYearFilter] = useState('ALL')
  const [logUserFilter, setLogUserFilter] = useState('ALL')
  const [logModuleFilter, setLogModuleFilter] = useState('ALL')
  const [logSortBy, setLogSortBy] = useState('newest')
  const [logDeleteRange, setLogDeleteRange] = useState('day')
  const [searchQuery, setSearchQuery] = useState('')
  const [sortBy, setSortBy] = useState('date_desc')

  const todayDdmmyyyy = useMemo(() => {
    const d = new Date()
    return `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()}`
  }, [])

  const parseDateSortKey = (dStr, tStr = '') => {
    const parts = String(dStr || '').trim().split('/')
    if (parts.length !== 3) return ''
    const iso = `${parts[2]}-${parts[1].padStart(2, '0')}-${parts[0].padStart(2, '0')}`
    return `${iso} ${String(tStr || '00:00').trim()}`
  }

  const isCurrentOrFutureDate = (dStr) => {
    const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(String(dStr || '').trim())
    if (!m) return true
    const todayStart = new Date()
    todayStart.setHours(0, 0, 0, 0)
    const dt = new Date(Number(m[3]), Number(m[2]) - 1, Number(m[1]))
    return dt >= todayStart
  }

  const expandedFlights = useMemo(() => {
    const rows = []
    for (const ev of travelEvents || []) {
      if (isCurrentOrFutureDate(ev.travel_date)) {
        rows.push(ev)
      }
      if ((ev.return_date || ev.return_flight_number) && isCurrentOrFutureDate(ev.return_date || ev.travel_date)) {
        rows.push({
          ...ev,
          id: `${ev.id}-return`,
          legLabel: 'Return',
          travel_date: ev.return_date || ev.travel_date,
          flight_number: ev.return_flight_number || ev.flight_number,
          pnr: ev.return_pnr || ev.pnr,
          travel_from: ev.return_from || ev.travel_to,
          travel_to: ev.return_to || ev.travel_from,
          departure_time: ev.return_departure_time || '',
          arrival_time: ev.return_arrival_time || '',
          return_date: '',
        })
      }
    }
    return rows
  }, [travelEvents])

  const isWithin7Days = (dStr) => {
    const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(String(dStr || '').trim())
    if (!m) return false
    const todayStart = new Date()
    todayStart.setHours(0, 0, 0, 0)
    const sevenDaysOut = new Date(todayStart)
    sevenDaysOut.setDate(sevenDaysOut.getDate() + 7)
    sevenDaysOut.setHours(23, 59, 59, 999)
    const dt = new Date(Number(m[3]), Number(m[2]) - 1, Number(m[1]))
    return dt >= todayStart && dt <= sevenDaysOut
  }

  const runLiveCheck = useCallback(async (events) => {
    const withFlights = (events || []).filter(
      (t) => (t.flight_number || '').trim() && isWithin7Days(t.travel_date)
    )
    if (withFlights.length === 0) return
    setIsChecking(true)
    try {
      const resp = await apiFetch('/api/flights/check-live', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          flights: withFlights.map((t) => ({
            id: t.id,
            passenger_name: t.passenger_name || '',
            flight_number: t.flight_number || '',
            pnr: t.pnr || '',
            travel_from: t.travel_from || '',
            travel_to: t.travel_to || t.destination || '',
            travel_date: t.travel_date || '',
            departure_time: t.departure_time || '',
            arrival_time: t.arrival_time || '',
          })),
        }),
      })
      if (resp.ok) {
        const data = await resp.json()
        const next = {}
        for (const r of data.results || []) {
          next[r.id] = r
        }
        setLiveMap(next)
      }
    } catch {
      // Ignore network errors
    } finally {
      setIsChecking(false)
    }
  }, [])

  useEffect(() => {
    runLiveCheck(expandedFlights)
  }, [expandedFlights, runLiveCheck])

  const counts = useMemo(() => {
    let correct = 0
    let changed = 0
    for (const ev of expandedFlights) {
      const live = liveMap[ev.id]
      if (!live) continue
      if (live.changed) changed += 1
      else if (
        live.configured &&
        live.status !== 'not_found' &&
        live.status !== 'error' &&
        live.status !== 'past_flight'
      ) {
        correct += 1
      }
    }
    return { total: expandedFlights.length, correct, changed }
  }, [expandedFlights, liveMap])

  const filteredEvents = useMemo(() => {
    const q = searchQuery.trim().toLowerCase()
    const list = expandedFlights.filter((ev) => {
      if (reportCategory === 'today_flights') {
        const dtNorm = String(ev.travel_date || '').trim()
        if (dtNorm !== todayDdmmyyyy) return false
      }
      const live = liveMap[ev.id]
      if (filterMode === 'CHANGED' && !live?.changed) return false
      if (
        filterMode === 'CORRECT' &&
        (!live || live.changed || !live.configured || live.status === 'not_found' || live.status === 'error')
      ) {
        return false
      }
      if (!q) return true
      return [
        ev.passenger_name,
        ev.flight_number,
        ev.pnr,
        ev.travel_from,
        ev.travel_to,
        ev.destination,
        ev.travel_date,
        live?.message,
      ]
        .join(' ')
        .toLowerCase()
        .includes(q)
    })

    return [...list].sort((a, b) => {
      if (sortBy === 'date_asc') {
        return parseDateSortKey(a.travel_date, a.departure_time).localeCompare(
          parseDateSortKey(b.travel_date, b.departure_time)
        )
      }
      if (sortBy === 'name_asc') {
        return (a.passenger_name || '').localeCompare(b.passenger_name || '')
      }
      if (sortBy === 'name_desc') {
        return (b.passenger_name || '').localeCompare(a.passenger_name || '')
      }
      if (sortBy === 'flight_asc') {
        return (a.flight_number || '').localeCompare(b.flight_number || '')
      }
      if (sortBy === 'status_changed') {
        const aChg = liveMap[a.id]?.changed ? 1 : 0
        const bChg = liveMap[b.id]?.changed ? 1 : 0
        if (aChg !== bChg) return bChg - aChg
      }
      // Default: Newest Date first (date_desc)
      return parseDateSortKey(b.travel_date, b.departure_time).localeCompare(
        parseDateSortKey(a.travel_date, a.departure_time)
      )
    })
  }, [expandedFlights, liveMap, filterMode, searchQuery, sortBy, reportCategory, todayDdmmyyyy])

  const todayFlightsCount = useMemo(
    () => expandedFlights.filter((ev) => String(ev.travel_date || '').trim() === todayDdmmyyyy).length,
    [expandedFlights, todayDdmmyyyy]
  )

  const attendanceFilterOptions = useMemo(() => {
    const usersMap = new Map()
    for (const u of teamUsers || []) {
      const em = String(u.email || '').trim().toLowerCase()
      if (em) usersMap.set(em, u.full_name || u.email)
    }
    for (const r of leaveRequests || []) {
      const em = String(r.user_email || '').trim().toLowerCase()
      if (em && !usersMap.has(em)) usersMap.set(em, r.user_name || r.user_email)
    }
    const years = new Set([String(new Date().getFullYear())])
    for (const r of leaveRequests || []) {
      const y = String(r.date || '').slice(0, 4)
      if (/^\d{4}$/.test(y)) years.add(y)
    }
    return {
      users: Array.from(usersMap.entries())
        .map(([email, name]) => ({ email, name }))
        .sort((a, b) => a.name.localeCompare(b.name)),
      years: Array.from(years).sort((a, b) => b.localeCompare(a)),
    }
  }, [teamUsers, leaveRequests])

  const filteredAttendance = useMemo(() => {
    const q = searchQuery.trim().toLowerCase()
    const cleanEm = String(currentUserEmail || '').trim().toLowerCase()
    return (leaveRequests || []).filter((r) => {
      const rowEmail = String(r.user_email || '').trim().toLowerCase()
      if (!isSuperAdmin && rowEmail !== cleanEm) {
        return false
      }
      if (isSuperAdmin && attendanceUserFilter !== 'ALL' && rowEmail !== attendanceUserFilter) {
        return false
      }
      if (attendanceYearFilter !== 'ALL' && String(r.date || '').slice(0, 4) !== attendanceYearFilter) {
        return false
      }
      if (attendanceMonthFilter !== 'ALL' && String(r.date || '').slice(5, 7) !== attendanceMonthFilter) {
        return false
      }
      if (attendanceFilter !== 'ALL' && r.status !== attendanceFilter) return false
      if (!q) return true
      return [r.user_name, r.user_email, r.type, r.date, r.timeRange, r.reason, r.rule_tag, r.status]
        .filter(Boolean)
        .join(' ')
        .toLowerCase()
        .includes(q)
    })
  }, [
    leaveRequests,
    isSuperAdmin,
    currentUserEmail,
    attendanceFilter,
    attendanceUserFilter,
    attendanceMonthFilter,
    attendanceYearFilter,
    searchQuery,
  ])

  const attendanceUserSummaries = useMemo(() => {
    const cleanEm = String(currentUserEmail || '').trim().toLowerCase()
    const byUser = new Map()
    for (const r of leaveRequests || []) {
      if (r.status === 'rejected') continue
      const rowEmail = String(r.user_email || '').trim().toLowerCase()
      if (!isSuperAdmin && rowEmail !== cleanEm) continue
      if (isSuperAdmin && attendanceUserFilter !== 'ALL' && rowEmail !== attendanceUserFilter) {
        continue
      }
      if (attendanceYearFilter !== 'ALL' && String(r.date || '').slice(0, 4) !== attendanceYearFilter) {
        continue
      }
      if (attendanceMonthFilter !== 'ALL' && String(r.date || '').slice(5, 7) !== attendanceMonthFilter) {
        continue
      }
      const em = rowEmail || 'unknown'
      const cur = byUser.get(em) || {
        email: em,
        name: r.user_name || r.user_email || 'Staff',
        leaves: 0,
        permissionHours: 0,
        lopCount: 0,
        halfDayCount: 0,
      }
      if (r.type === 'Permission') {
        cur.permissionHours += Number(r.durationHours || 1) || 0
      } else {
        cur.leaves += 1
      }
      const tag = String(r.rule_tag || '').toUpperCase()
      if (tag === 'LOP') cur.lopCount += 1
      if (tag.includes('HALF')) cur.halfDayCount += 1
      byUser.set(em, cur)
    }
    return Array.from(byUser.values()).sort((a, b) => a.name.localeCompare(b.name))
  }, [
    leaveRequests,
    isSuperAdmin,
    currentUserEmail,
    attendanceUserFilter,
    attendanceMonthFilter,
    attendanceYearFilter,
  ])

  const filteredVisas = useMemo(() => {
    const q = searchQuery.trim().toLowerCase()
    return (visaRecords || []).filter((v) => {
      const st = String(v.status || 'Application Received and In Review')
      if (visaFilter !== 'ALL' && st !== visaFilter) return false
      if (!q) return true
      return [
        v.application_number,
        v.application_no,
        v.customer_name,
        v.vendor_name,
        v.country,
        v.visa_type,
        v.passport_number,
        v.status,
        v.remarks,
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase()
        .includes(q)
    })
  }, [visaRecords, visaFilter, searchQuery])

  const allAdminLogs = useMemo(() => {
    if (!isSuperAdmin) return []
    const combined = [
      ...(activityLogs || []),
      ...(leaveRequests || []).map((r) => ({
        id: `lr-log-${r.id}`,
        timestamp: r.reviewed_at || r.created_at || '',
        actor: r.user_name || r.user_email || 'Staff',
        actor_email: r.user_email || '',
        category: 'Attendance',
        action: `${r.type} (${String(r.status || 'pending').toUpperCase()})`,
        details: `${String(r.date || '').replace(/^(\d{4})-(\d{2})-(\d{2})$/, '$3-$2-$1')}${r.timeRange ? ` • ${r.timeRange}` : ''}${r.rule_tag ? ` [${r.rule_tag}]` : ''} — ${r.reason}`,
      })),
      ...(teamUsers || []).map((u) => ({
        id: `usr-log-${u.email}`,
        timestamp: u.updated_at || u.created_at || '',
        actor: u.full_name || u.email,
        actor_email: u.email || '',
        category: 'Account',
        action: u.approved === false ? 'Pending Admin Approval' : 'Active Account',
        details: `${u.email} • Role: ${u.role === 'super_admin' ? 'Super Admin' : 'Staff'}`,
      })),
      ...(visaRecords || [])
        .filter((v) => v.updated_at || v.created_at)
        .map((v) => ({
          id: `visa-hist-${v.id}`,
          timestamp: v.updated_at || v.created_at || '',
          actor: v.updated_by || v.created_by || 'System / Staff',
          category: 'Visa',
          action: `Visa Status: ${v.status || 'In Review'}`,
          details: `${v.customer_name || v.passenger_name || 'Customer'}${v.country ? ` (${v.country})` : ''}${v.visa_type ? ` • ${v.visa_type}` : ''}`,
        })),
      ...(travelEvents || [])
        .filter((t) => t.updated_at || t.created_at)
        .map((t) => ({
          id: `trv-hist-${t.id}`,
          timestamp: t.updated_at || t.created_at || '',
          actor: t.updated_by || t.created_by || 'System / Staff',
          category: 'Air Ticket',
          action: 'Saved Ticket',
          details: `${t.passenger_name || 'Passenger'}${t.flight_number ? ` (${t.flight_number})` : ''}${t.travel_date ? ` • ${t.travel_date}` : ''}`,
        })),
      ...(hotelEvents || [])
        .filter((h) => h.updated_at || h.created_at)
        .map((h) => ({
          id: `htl-hist-${h.id}`,
          timestamp: h.updated_at || h.created_at || '',
          actor: h.updated_by || h.created_by || 'System / Staff',
          category: 'Hotel',
          action: 'Saved Hotel',
          details: `${h.passenger_name || 'Guest'} • ${h.hotel_name || 'Hotel'}${h.check_in_date ? ` (${h.check_in_date})` : ''}`,
        })),
      ...(tourEvents || [])
        .filter((tr) => tr.updated_at || tr.created_at)
        .map((tr) => ({
          id: `tour-hist-${tr.id}`,
          timestamp: tr.updated_at || tr.created_at || '',
          actor: tr.updated_by || tr.created_by || 'System / Staff',
          category: 'Tour Calendar',
          action: 'Saved Tour',
          details: `${tr.passenger_name || 'Passenger'}${tr.destination ? ` • ${tr.destination}` : ''}${tr.travel_date ? ` (${tr.travel_date})` : ''}`,
        })),
      ...(acknowledgedFlightAlerts || [])
        .filter((a) => a && typeof a === 'object' && a.at)
        .map((a, idx) => ({
          id: `ack-hist-${a.key || idx}`,
          timestamp: a.at || '',
          actor: a.by || 'Staff',
          category: 'Air Ticket',
          action: 'Acknowledged Time Change',
          details: String(a.key || '').split(':').slice(1).join(':') || a.key || '',
        })),
    ]
      .filter((item, idx, arr) => arr.findIndex((x) => x.id === item.id) === idx)
      .filter((item) => !(deletedAdminLogIds || []).includes(item.id))
      .sort((a, b) => String(b.timestamp || '').localeCompare(String(a.timestamp || '')))

    return combined
  }, [
    isSuperAdmin,
    activityLogs,
    deletedAdminLogIds,
    leaveRequests,
    teamUsers,
    visaRecords,
    travelEvents,
    hotelEvents,
    tourEvents,
    records,
    acknowledgedFlightAlerts,
  ])

  const adminLogs = useMemo(() => {
    const q = searchQuery.trim().toLowerCase()
    const filteredBySelect = allAdminLogs.filter((l) => {
      if (logUserFilter !== 'ALL' && (l.actor || '') !== logUserFilter) return false
      if (logModuleFilter !== 'ALL' && (l.category || '') !== logModuleFilter) return false
      return true
    })

    const matched = !q
      ? filteredBySelect
      : filteredBySelect.filter((l) =>
          [l.actor, l.actor_email, l.category, l.action, l.details, l.timestamp]
            .filter(Boolean)
            .join(' ')
            .toLowerCase()
            .includes(q)
        )

    return [...matched].sort((a, b) => {
      if (logSortBy === 'oldest') {
        return String(a.timestamp || '').localeCompare(String(b.timestamp || ''))
      }
      if (logSortBy === 'user_asc') {
        return String(a.actor || '').localeCompare(String(b.actor || ''))
      }
      if (logSortBy === 'module_asc') {
        return String(a.category || '').localeCompare(String(b.category || ''))
      }
      return String(b.timestamp || '').localeCompare(String(a.timestamp || ''))
    })
  }, [allAdminLogs, searchQuery, logUserFilter, logModuleFilter, logSortBy])

  const logFilterOptions = useMemo(() => {
    const users = Array.from(
      new Set(allAdminLogs.map((l) => l.actor).filter(Boolean))
    ).sort()
    const modules = Array.from(
      new Set(allAdminLogs.map((l) => l.category).filter(Boolean))
    ).sort()
    return { users, modules }
  }, [allAdminLogs])

  const handleOpenNewWindow = () => {
    const win = window.open('', '_blank', 'width=1100,height=750')
    if (!win) return
    const rowsHtml = filteredEvents
      .map((ev) => {
        const live = liveMap[ev.id]
        const route =
          ev.travel_from && ev.travel_to
            ? `${ev.travel_from} → ${ev.travel_to}`
            : ev.destination || ev.travel_to || ev.travel_from || '—'
        const ticketStr = `${ev.travel_date || '—'}${ev.departure_time ? ` • ${ev.departure_time}` : ''}${ev.arrival_time ? `–${ev.arrival_time}` : ''}`
        const liveStr =
          live && (live.live_date || live.live_departure_time)
            ? `${live.live_date || ev.travel_date}${live.exact_date_match === false ? ' (ref)' : ''}${live.live_departure_time ? ` • ${live.live_departure_time}` : ''}${live.live_arrival_time ? `–${live.live_arrival_time}` : ''}`
            : '—'
        const statusStr = live?.changed
          ? `CHANGED: ${live.message}`
          : live?.configured && live.status !== 'not_found' && live.status !== 'error'
            ? 'Correct (On Time)'
            : live?.message || 'Pending'
        const statusColor = live?.changed ? '#b91c1c' : live?.configured ? '#047857' : '#475569'
        return `<tr>
          <td><strong>${ev.passenger_name || '—'}</strong></td>
          <td><code>${ev.flight_number || '—'}</code>${ev.pnr ? ` (${ev.pnr})` : ''}</td>
          <td>${route}</td>
          <td>${ticketStr}</td>
          <td>${liveStr}</td>
          <td style="color:${statusColor};font-weight:600">${statusStr}</td>
        </tr>`
      })
      .join('')

    win.document.write(`<!doctype html>
<html>
<head>
  <title>Flight Comparison & Difference Report - Gowithus</title>
  <style>
    body { font-family: system-ui, -apple-system, sans-serif; padding: 24px; color: #0f172a; }
    h1 { font-size: 18px; margin: 0 0 4px; }
    p { font-size: 12px; color: #64748b; margin: 0 0 16px; }
    table { width: 100%; border-collapse: collapse; font-size: 12px; }
    th, td { border: 1px solid #e2e8f0; padding: 8px 10px; text-align: left; }
    th { background: #f8fafc; font-size: 11px; text-transform: uppercase; color: #475569; }
    code { background: #eff6ff; padding: 2px 5px; border-radius: 4px; color: #1e40af; }
  </style>
</head>
<body>
  <h1>Gowithus Holiday's — Flight Comparison & Difference Report</h1>
  <p>Generated ${new Date().toLocaleString()} • Total: ${filteredEvents.length} flight(s) • Correct: ${counts.correct} • Changed: ${counts.changed}</p>
  <table>
    <thead>
      <tr>
        <th>Passenger</th>
        <th>Flight & PNR</th>
        <th>Route</th>
        <th>Ticket Date & Time</th>
        <th>Live Google Schedule</th>
        <th>Difference / Status</th>
      </tr>
    </thead>
    <tbody>${rowsHtml}</tbody>
  </table>
</body>
</html>`)
    win.document.close()
  }

  return (
    <div className="space-y-4">
      <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <div className="mb-4 flex flex-col justify-between gap-4 border-b border-slate-200 pb-4 sm:flex-row sm:items-center">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-blue-50 text-blue-600">
              <FileText className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-lg font-bold text-slate-900">
                Reports &amp; Records
              </h2>
            </div>
          </div>

          {(reportCategory === 'today_flights' || reportCategory === 'upcoming_flights') && (
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={isChecking}
              onClick={() => runLiveCheck(expandedFlights)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50 px-3.5 py-2 text-xs font-semibold text-blue-700 transition hover:bg-blue-100 disabled:opacity-50"
            >
              {isChecking ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <RefreshCw className="h-3.5 w-3.5" />
              )}
              <span>{isChecking ? 'Checking...' : 'Refresh Live Check'}</span>
            </button>
            <button
              type="button"
              onClick={handleOpenNewWindow}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#1d6ce0] px-3.5 py-2 text-xs font-semibold text-white shadow-sm transition hover:bg-blue-700"
            >
              <Printer className="h-3.5 w-3.5" />
              <span>Open in New Window</span>
            </button>
          </div>
          )}
        </div>

        {/* Report Category Tabs */}
        <div className="mb-4 flex flex-wrap items-center gap-2 border-b border-slate-100 pb-3">
          {[
            { id: 'today_flights', label: `Today Flight Tickets (${todayFlightsCount})` },
            { id: 'upcoming_flights', label: `Upcoming Flight Tickets (${counts.total})` },
            { id: 'attendance', label: `Attendance Record (${filteredAttendance.length})` },
            { id: 'visa', label: `Visa Reports (${(visaRecords || []).length})` },
            ...(isSuperAdmin ? [{ id: 'logs', label: `Logs (${adminLogs.length})` }] : []),
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setReportCategory(tab.id)}
              className={`rounded-lg px-3 py-1.5 text-xs font-bold transition ${
                reportCategory === tab.id
                  ? 'bg-[#2474E5] text-white shadow-xs'
                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="mb-4 flex w-full flex-wrap items-center justify-end gap-2">
            {(reportCategory === 'today_flights' || reportCategory === 'upcoming_flights') && (
            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value)}
              aria-label="Sort flight report"
              className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 focus:border-blue-500 focus:outline-none"
            >
              <option value="date_desc">Sort: Newest Date</option>
              <option value="date_asc">Sort: Oldest Date</option>
              <option value="name_asc">Sort: Passenger (A–Z)</option>
              <option value="name_desc">Sort: Passenger (Z–A)</option>
              <option value="flight_asc">Sort: Flight No (A–Z)</option>
              <option value="status_changed">Sort: Changed First</option>
            </select>
            )}

            <div className="relative w-full sm:w-64">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search passenger, flight, PNR..."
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

        {(reportCategory === 'today_flights' || reportCategory === 'upcoming_flights') && (
        <>
        {/* Compact Summary Filter Pills */}
        <div className="mb-4 flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => setFilterMode('ALL')}
            className={`inline-flex items-center gap-2.5 rounded-xl border px-3.5 py-2 text-xs font-semibold transition ${
              filterMode === 'ALL'
                ? 'border-[#2474E5] bg-[#2474E5] text-white shadow-xs'
                : 'border-slate-200 bg-white text-slate-700 hover:border-blue-300 hover:bg-blue-50/40'
            }`}
          >
            <span>All Flights</span>
            <span
              className={`rounded-full px-2 py-0.5 text-[11px] font-bold tabular-nums ${
                filterMode === 'ALL'
                  ? 'bg-white/20 text-white'
                  : 'bg-slate-100 text-slate-700'
              }`}
            >
              {counts.total}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setFilterMode(filterMode === 'CHANGED' ? 'ALL' : 'CHANGED')}
            className={`inline-flex items-center gap-2.5 rounded-xl border px-3.5 py-2 text-xs font-semibold transition ${
              filterMode === 'CHANGED'
                ? 'border-rose-600 bg-rose-600 text-white shadow-xs'
                : 'border-slate-200 bg-white text-slate-700 hover:border-rose-300 hover:bg-rose-50/40'
            }`}
          >
            <span>Date / Time Changed</span>
            <span
              className={`rounded-full px-2 py-0.5 text-[11px] font-bold tabular-nums ${
                filterMode === 'CHANGED'
                  ? 'bg-white/20 text-white'
                  : counts.changed > 0
                    ? 'bg-rose-100 text-rose-700'
                    : 'bg-slate-100 text-slate-600'
              }`}
            >
              {counts.changed}
            </span>
          </button>
        </div>

        {filteredEvents.length === 0 ? (
          <p className="rounded-xl border border-dashed border-slate-200 bg-slate-50/60 py-8 text-center text-xs text-slate-500">
            No flights match the selected filter.
          </p>
        ) : (
          <div className="overflow-x-auto rounded-xl border border-slate-200">
            <table className="w-full min-w-[780px] table-fixed border-collapse text-left text-xs">
              <thead className="bg-slate-50 text-[11px] font-bold uppercase text-slate-500">
                <tr>
                  <th className="w-[18%] px-3.5 py-2.5">Passenger</th>
                  <th className="w-[13%] px-3.5 py-2.5">Flight &amp; PNR</th>
                  <th className="w-[13%] px-3.5 py-2.5">Route</th>
                  <th className="w-[15%] px-3.5 py-2.5">Ticket Date &amp; Time</th>
                  <th className="w-[16%] px-3.5 py-2.5">Live Flight Schedule</th>
                  <th className="w-[15%] px-3.5 py-2.5">Difference / Signal</th>
                  <th className="w-[10%] px-3.5 py-2.5 text-right">Google</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 bg-white">
                {filteredEvents.map((ev) => {
                  const live = liveMap[ev.id]
                  const route =
                    ev.travel_from && ev.travel_to
                      ? `${ev.travel_from} → ${ev.travel_to}`
                      : ev.destination || ev.travel_to || ev.travel_from || '—'
                  const googleUrl =
                    live?.google_url ||
                    `https://www.google.com/search?q=${encodeURIComponent(
                      `${ev.flight_number || ev.destination || ev.travel_to || ''} ${ev.travel_date || ''} flight status`.trim()
                    )}`
                  return (
                    <tr key={ev.id} className="hover:bg-slate-50/70">
                      <td className="px-3.5 py-3 font-bold text-slate-900">
                        <div>{ev.passenger_name}</div>
                        {ev.issue_from && (
                          <span className="mt-0.5 inline-block rounded-full bg-indigo-50 px-2 py-0.5 text-[10px] font-semibold text-indigo-700">
                            {ev.issue_from}
                          </span>
                        )}
                      </td>
                      <td className="px-3.5 py-3">
                        <div className="font-mono font-bold text-blue-800">
                          {ev.flight_number || '—'}
                        </div>
                        {ev.pnr && (
                          <div className="font-mono text-[11px] text-slate-500">
                            PNR: {ev.pnr}
                          </div>
                        )}
                      </td>
                      <td className="px-3.5 py-3">
                        <span className="inline-flex items-center gap-1 rounded-full bg-blue-50 px-2 py-0.5 text-[11px] font-semibold text-blue-700">
                          <MapPin className="h-3 w-3" />
                          {route}
                        </span>
                      </td>
                      <td className="px-3.5 py-3 font-medium text-slate-800">
                        <div>{ev.travel_date || '—'}</div>
                        {(ev.departure_time || ev.arrival_time) && (
                          <div className="text-[11px] text-slate-500">
                            {ev.departure_time || '—'}
                            {ev.arrival_time ? ` – ${ev.arrival_time}` : ''}
                          </div>
                        )}
                      </td>
                      <td className="px-3.5 py-3 font-medium text-slate-800">
                        {live && (live.live_date || live.live_departure_time) ? (
                          <div>
                            <div>
                              {live.live_date || ev.travel_date}
                              {live.exact_date_match === false && (
                                <span className="ml-1 rounded bg-slate-100 px-1 py-0.5 text-[10px] text-slate-600">
                                  ref
                                </span>
                              )}
                            </div>
                            {(live.live_departure_time || live.live_arrival_time) && (
                              <div className="text-[11px] text-slate-500">
                                {live.live_departure_time || '—'}
                                {live.live_arrival_time ? ` – ${live.live_arrival_time}` : ''}
                              </div>
                            )}
                          </div>
                        ) : (
                          <span className="text-slate-400">—</span>
                        )}
                      </td>
                      <td className="px-3.5 py-3">
                        {(() => {
                          const baseId = String(ev.id).replace(/-return$/, '')
                          const alertKey = live?.changed ? `${baseId}:${live.message || ''}` : ''
                          const ackEntry = alertKey
                            ? acknowledgedFlightAlerts.find((item) =>
                                typeof item === 'string' ? item === alertKey : item?.key === alertKey
                              )
                            : null
                          const isAcknowledged = Boolean(ackEntry)
                          const ackBy = typeof ackEntry === 'object' ? ackEntry?.by : ''
                          if (live && live.changed && isAcknowledged) {
                            return (
                              <div className="space-y-1">
                                <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-300 bg-emerald-100 px-2.5 py-0.5 text-[11px] font-bold text-emerald-800">
                                  <CheckCircle2 className="h-3 w-3 text-emerald-600" />
                                  {ackBy ? `Acknowledged (${ackBy})` : 'Acknowledged'}
                                </span>
                                <p className="text-[11px] font-medium text-slate-600">
                                  {live.message}
                                </p>
                              </div>
                            )
                          }
                          if (live && live.changed) {
                            return (
                              <div className="space-y-1">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <span className="inline-flex items-center gap-1.5 rounded-full border border-red-300 bg-red-100 px-2.5 py-0.5 text-[11px] font-bold text-red-800">
                                    <AlertTriangle className="h-3 w-3 text-red-600" />
                                    Date and time has been changed
                                  </span>
                                  {onAcknowledgeFlightAlert && (
                                    <button
                                      type="button"
                                      onClick={() => onAcknowledgeFlightAlert(alertKey)}
                                      className="rounded-full border border-emerald-300 bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-800 hover:bg-emerald-100"
                                      title="Accept this flight delay and reflect on Dashboard"
                                    >
                                      Acknowledge
                                    </button>
                                  )}
                                </div>
                                <p className="text-[11px] font-semibold text-red-700">
                                  {live.message}
                                </p>
                              </div>
                            )
                          }
                          if (
                            live &&
                            live.configured &&
                            live.status !== 'not_found' &&
                            live.status !== 'error'
                          ) {
                            return (
                              <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-300 bg-emerald-100 px-2.5 py-0.5 text-[11px] font-bold text-emerald-800">
                                <CheckCircle2 className="h-3 w-3 text-emerald-600" />
                                Correct (On Time)
                              </span>
                            )
                          }
                          const fallbackLabel = isChecking
                            ? 'Checking...'
                            : !live?.message ||
                                live.message === 'No live schedule returned yet for this flight.'
                              ? 'Awaiting live check'
                              : live.message
                          return (
                            <span
                              title={live?.message || ''}
                              className="inline-flex items-center rounded-full border border-slate-200 bg-slate-50 px-2.5 py-0.5 text-[11px] font-medium text-slate-500"
                            >
                              {fallbackLabel}
                            </span>
                          )
                        })()}
                      </td>
                      <td className="px-3.5 py-3 text-right">
                        <a
                          href={googleUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 transition hover:border-blue-300 hover:bg-blue-50/50 hover:text-blue-600"
                        >
                          <span>Google</span>
                          <ExternalLink className="h-3 w-3" />
                        </a>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
        </>
        )}

        {reportCategory === 'attendance' && (
          <div className="space-y-4">
            {/* Separate Section: User Month & Year Summary */}
            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200/80 pb-3">
                <div>
                  <h3 className="text-xs font-bold uppercase tracking-wide text-slate-700">
                    User Month &amp; Year Record
                  </h3>
                  <p className="text-[11px] text-slate-500">
                    Filter attendance summary by user, month, and year
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {isSuperAdmin && (
                    <select
                      value={attendanceUserFilter}
                      onChange={(e) => setAttendanceUserFilter(e.target.value)}
                      className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 focus:border-[#2474E5] focus:outline-none"
                    >
                      <option value="ALL">All Users</option>
                      {attendanceFilterOptions.users.map((u) => (
                        <option key={u.email} value={u.email}>
                          {u.name}
                        </option>
                      ))}
                    </select>
                  )}
                  <select
                    value={attendanceMonthFilter}
                    onChange={(e) => setAttendanceMonthFilter(e.target.value)}
                    className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 focus:border-[#2474E5] focus:outline-none"
                  >
                    <option value="ALL">All Months</option>
                    {[
                      ['01', 'January'],
                      ['02', 'February'],
                      ['03', 'March'],
                      ['04', 'April'],
                      ['05', 'May'],
                      ['06', 'June'],
                      ['07', 'July'],
                      ['08', 'August'],
                      ['09', 'September'],
                      ['10', 'October'],
                      ['11', 'November'],
                      ['12', 'December'],
                    ].map(([val, label]) => (
                      <option key={val} value={val}>
                        {label}
                      </option>
                    ))}
                  </select>
                  <select
                    value={attendanceYearFilter}
                    onChange={(e) => setAttendanceYearFilter(e.target.value)}
                    className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 focus:border-[#2474E5] focus:outline-none"
                  >
                    <option value="ALL">All Years</option>
                    {attendanceFilterOptions.years.map((y) => (
                      <option key={y} value={y}>
                        {y}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {attendanceUserSummaries.length === 0 ? (
                <p className="pt-3 text-xs text-slate-400">
                  No leave or permission records for the selected user, month, and year.
                </p>
              ) : (
                <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
                  {attendanceUserSummaries.map((sum) => (
                    <div
                      key={sum.email}
                      className="flex items-center justify-between rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-xs shadow-2xs"
                    >
                      <div className="min-w-0">
                        <p className="truncate font-bold text-slate-900">{sum.name}</p>
                        <p className="text-[11px] text-slate-500">
                          {attendanceMonthFilter === 'ALL' ? 'All Months' : `Month ${attendanceMonthFilter}`} •{' '}
                          {attendanceYearFilter === 'ALL' ? 'All Years' : attendanceYearFilter}
                        </p>
                      </div>
                      <div className="flex shrink-0 items-center gap-2 text-[11px] font-semibold">
                        <span className="rounded-md bg-blue-50 px-2 py-0.5 text-[#1D63C8]">
                          {sum.leaves} Leave{sum.leaves === 1 ? '' : 's'}
                        </span>
                        <span className="rounded-md bg-slate-100 px-2 py-0.5 text-slate-700">
                          {sum.permissionHours}h Perm
                        </span>
                        {(sum.lopCount > 0 || sum.halfDayCount > 0) && (
                          <span className="rounded-md bg-red-50 px-2 py-0.5 text-red-700">
                            {sum.lopCount} LOP / {sum.halfDayCount} Half
                          </span>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Attendance Status Filter Pills */}
            <div className="flex flex-wrap items-center gap-2">
              {['ALL', 'pending', 'approved', 'rejected'].map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setAttendanceFilter(st)}
                  className={`rounded-lg border px-3 py-1.5 text-xs font-semibold capitalize transition ${
                    attendanceFilter === st
                      ? 'border-[#2474E5] bg-[#2474E5] text-white'
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  {st === 'ALL' ? 'All Records' : st}
                </button>
              ))}
            </div>
            {filteredAttendance.length === 0 ? (
              <p className="rounded-xl border border-dashed border-slate-200 py-10 text-center text-xs text-slate-400">
                No attendance / leave records found.
              </p>
            ) : (
              <div className="overflow-x-auto rounded-xl border border-slate-200">
                <table className="min-w-full divide-y divide-slate-200 text-left text-xs">
                  <thead className="bg-slate-50 text-[11px] font-bold uppercase text-slate-600">
                    <tr>
                      {isSuperAdmin && <th className="px-3.5 py-2.5">Staff</th>}
                      <th className="px-3.5 py-2.5">Type</th>
                      <th className="px-3.5 py-2.5">Date</th>
                      <th className="px-3.5 py-2.5">Time Window</th>
                      <th className="px-3.5 py-2.5">Rule</th>
                      <th className="px-3.5 py-2.5">Reason</th>
                      <th className="px-3.5 py-2.5">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 bg-white">
                    {filteredAttendance.map((r) => (
                      <tr key={r.id} className="hover:bg-slate-50/70">
                        {isSuperAdmin && (
                          <td className="px-3.5 py-2.5 font-semibold text-slate-900">
                            {r.user_name || r.user_email}
                          </td>
                        )}
                        <td className="px-3.5 py-2.5 font-medium text-slate-800">{r.type}</td>
                        <td className="px-3.5 py-2.5 text-slate-700">
                          {String(r.date || '').replace(/^(\d{4})-(\d{2})-(\d{2})$/, '$3-$2-$1')}
                        </td>
                        <td className="px-3.5 py-2.5 text-slate-600">{r.timeRange || '—'}</td>
                        <td className="px-3.5 py-2.5">
                          {r.rule_tag ? (
                            <span
                              className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                                r.rule_tag === 'LOP'
                                  ? 'bg-red-100 text-red-700'
                                  : 'bg-amber-100 text-amber-800'
                              }`}
                            >
                              {r.rule_tag}
                            </span>
                          ) : (
                            <span className="text-slate-400">Within Limit</span>
                          )}
                        </td>
                        <td className="px-3.5 py-2.5 text-slate-600">{r.reason}</td>
                        <td className="px-3.5 py-2.5">
                          <span
                            className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${
                              r.status === 'approved'
                                ? 'bg-emerald-100 text-emerald-800'
                                : r.status === 'rejected'
                                  ? 'bg-red-100 text-red-700'
                                  : 'bg-amber-100 text-amber-800'
                            }`}
                          >
                            {r.status}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {reportCategory === 'visa' && (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              {[
                'ALL',
                'Application Received and In Review',
                'Pending',
                'Submitted to Embassy and Under Processing',
                'Approved',
                'Rejected',
              ].map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setVisaFilter(st)}
                  className={`rounded-lg border px-3 py-1.5 text-xs font-semibold transition ${
                    visaFilter === st
                      ? 'border-[#2474E5] bg-[#2474E5] text-white'
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  {st === 'ALL' ? 'All Visas' : st}
                </button>
              ))}
            </div>
            {filteredVisas.length === 0 ? (
              <p className="rounded-xl border border-dashed border-slate-200 py-10 text-center text-xs text-slate-400">
                No visa records found.
              </p>
            ) : (
              <div className="overflow-x-auto rounded-xl border border-slate-200">
                <table className="min-w-full divide-y divide-slate-200 text-left text-xs">
                  <thead className="bg-slate-50 text-[11px] font-bold uppercase text-slate-600">
                    <tr>
                      <th className="px-3.5 py-2.5">App No</th>
                      <th className="px-3.5 py-2.5">Applicant</th>
                      <th className="px-3.5 py-2.5">Country &amp; Type</th>
                      <th className="px-3.5 py-2.5">Passport No</th>
                      <th className="px-3.5 py-2.5">Status</th>
                      <th className="px-3.5 py-2.5">Remarks</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 bg-white">
                    {filteredVisas.map((v) => (
                      <tr key={v.id} className="hover:bg-slate-50/70">
                        <td className="px-3.5 py-2.5 font-mono font-semibold text-blue-700">
                          {v.application_number || v.application_no || '—'}
                        </td>
                        <td className="px-3.5 py-2.5 font-semibold text-slate-900">
                          {v.customer_name || v.vendor_name || '—'}
                        </td>
                        <td className="px-3.5 py-2.5 text-slate-700">
                          {[v.country, v.visa_type].filter(Boolean).join(' • ') || '—'}
                        </td>
                        <td className="px-3.5 py-2.5 font-mono text-slate-600">
                          {v.passport_number || '—'}
                        </td>
                        <td className="px-3.5 py-2.5">
                          <span className="rounded-full bg-blue-50 px-2.5 py-0.5 text-[10px] font-bold text-[#1D63C8]">
                            {v.status || 'In Review'}
                          </span>
                        </td>
                        <td className="px-3.5 py-2.5 text-slate-600">{v.remarks || '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {reportCategory === 'logs' && isSuperAdmin && (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              <select
                value={logUserFilter}
                onChange={(e) => setLogUserFilter(e.target.value)}
                className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 focus:border-[#2474E5] focus:outline-none"
              >
                <option value="ALL">All Users</option>
                {logFilterOptions.users.map((u) => (
                  <option key={u} value={u}>
                    {u}
                  </option>
                ))}
              </select>
              <select
                value={logModuleFilter}
                onChange={(e) => setLogModuleFilter(e.target.value)}
                className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 focus:border-[#2474E5] focus:outline-none"
              >
                <option value="ALL">All Modules</option>
                {logFilterOptions.modules.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>
              <select
                value={logSortBy}
                onChange={(e) => setLogSortBy(e.target.value)}
                className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 focus:border-[#2474E5] focus:outline-none"
              >
                <option value="newest">Sort: Newest First</option>
                <option value="oldest">Sort: Oldest First</option>
                <option value="user_asc">Sort: Username (A–Z)</option>
                <option value="module_asc">Sort: Module (A–Z)</option>
              </select>
              <span className="text-[11px] text-slate-500">
                Showing {adminLogs.length} status update{adminLogs.length === 1 ? '' : 's'}
              </span>
              {onDeleteActivityLogs && (
                <div className="ml-auto flex flex-wrap items-center gap-1.5">
                  <select
                    value={logDeleteRange}
                    onChange={(e) => setLogDeleteRange(e.target.value)}
                    className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 focus:border-red-400 focus:outline-none"
                  >
                    <option value="day">Last 1 Day (24h)</option>
                    <option value="week">Last 1 Week (7d)</option>
                    <option value="month">Last 1 Month (30d)</option>
                    <option value="all">All Logs</option>
                  </select>
                  <button
                    type="button"
                    onClick={() => {
                      const nowMs = Date.now()
                      const rangeMsMap = {
                        day: 24 * 3600 * 1000,
                        week: 7 * 24 * 3600 * 1000,
                        month: 30 * 24 * 3600 * 1000,
                      }
                      const cutoffMs =
                        logDeleteRange === 'all'
                          ? 0
                          : nowMs - (rangeMsMap[logDeleteRange] || rangeMsMap.day)
                      const matchingIds = adminLogs
                        .filter((l) => {
                          if (logDeleteRange === 'all') return true
                          const ms = l.timestamp ? new Date(l.timestamp).getTime() : 0
                          return !Number.isNaN(ms) && ms >= cutoffMs
                        })
                        .map((l) => l.id)
                      onDeleteActivityLogs(logDeleteRange, matchingIds)
                    }}
                    className="rounded-lg border border-red-200 bg-red-50 px-3 py-1.5 text-xs font-semibold text-red-700 transition hover:bg-red-100"
                  >
                    Delete Logs
                  </button>
                </div>
              )}
            </div>
            {adminLogs.length === 0 ? (
              <p className="rounded-xl border border-dashed border-slate-200 py-10 text-center text-xs text-slate-400">
                No activity logs recorded yet.
              </p>
            ) : (
              <div className="overflow-x-auto rounded-xl border border-slate-200">
                <table className="min-w-full divide-y divide-slate-200 text-left text-xs">
                  <thead className="bg-slate-50 text-[11px] font-bold uppercase text-slate-600">
                    <tr>
                      <th className="px-3.5 py-2.5">Date &amp; Time</th>
                      <th className="px-3.5 py-2.5">Username</th>
                      <th className="px-3.5 py-2.5">Module</th>
                      <th className="px-3.5 py-2.5">Status Change</th>
                      <th className="px-3.5 py-2.5">Details</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 bg-white">
                    {adminLogs.map((log) => (
                      <tr key={log.id} className="hover:bg-slate-50/70">
                        <td className="whitespace-nowrap px-3.5 py-2.5 text-slate-600">
                          {log.timestamp ? (
                            <div className="flex flex-col leading-tight">
                              <span className="font-semibold text-slate-800">
                                {new Date(log.timestamp).toLocaleDateString('en-IN', {
                                  day: '2-digit',
                                  month: '2-digit',
                                  year: 'numeric',
                                })}
                              </span>
                              <span className="text-[11px] text-slate-500">
                                {new Date(log.timestamp).toLocaleTimeString('en-IN', {
                                  hour: '2-digit',
                                  minute: '2-digit',
                                  hour12: true,
                                })}
                              </span>
                            </div>
                          ) : (
                            '—'
                          )}
                        </td>
                        <td className="px-3.5 py-2.5">
                          <div className="font-semibold text-slate-900">{log.actor}</div>
                          {log.actor_email && (
                            <div className="text-[10px] text-slate-400">{log.actor_email}</div>
                          )}
                        </td>
                        <td className="px-3.5 py-2.5">
                          <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-700">
                            {log.category}
                          </span>
                        </td>
                        <td className="px-3.5 py-2.5 font-medium text-slate-800">{log.action}</td>
                        <td className="px-3.5 py-2.5 text-slate-600">{log.details || '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </section>
    </div>
  )
}

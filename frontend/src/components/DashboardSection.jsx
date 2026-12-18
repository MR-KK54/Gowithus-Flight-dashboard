import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  AlertTriangle,
  ArrowRight,
  Cake,
  CalendarClock,
  CalendarDays,
  ExternalLink,
  FileBadge2,
  FileText,
  Loader2,
  MapPin,
  Plane,
  RefreshCw,
  Ticket,
} from 'lucide-react'
import GoWithUs3DLogo from './GoWithUs3DLogo'
import { apiFetch } from '../lib/supabase'

function parseDepartureTimestamp(dateStr, timeStr) {
  const d = parseDdmmyyyy(dateStr)
  if (!d) return null
  const tm = /^(\d{1,2}):(\d{2})/.exec((timeStr || '').trim())
  if (tm) {
    d.setHours(Number(tm[1]), Number(tm[2]), 0, 0)
  } else {
    d.setHours(23, 59, 0, 0)
  }
  return d.getTime()
}

function formatHoursRemaining(hours) {
  if (hours < 1) {
    const mins = Math.max(1, Math.round(hours * 60))
    return `In ${mins}m`
  }
  const h = Math.floor(hours)
  const m = Math.round((hours - h) * 60)
  return m > 0 ? `In ${h}h ${m}m` : `In ${h}h`
}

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

const VISA_STATUS_LIST = [
  'Document received',
  'In review',
  'In applied',
  'In progress',
  'Approved',
  'Document ready to collect',
  'Rejected',
]

export default function DashboardSection({
  records,
  travelEvents = [],
  visaRecords = [],
  onNavigate,
  onViewExpiring,
  onViewBirthdays,
  onViewBoardingPass,
  onViewReport,
  onViewTravelCalendar,
  onViewVisa,
}) {
  const [isCheckingFlights, setIsCheckingFlights] = useState(false)
  const [liveFlightMap, setLiveFlightMap] = useState({})

  const handleCheckLiveFlights = useCallback(async (trips) => {
    const withFlights = (trips || []).filter((t) => t.flight_number || t.travel_date)
    if (withFlights.length === 0) return
    setIsCheckingFlights(true)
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
        const nextMap = {}
        for (const r of data.results || []) {
          nextMap[r.id] = r
        }
        setLiveFlightMap(nextMap)
      }
    } catch {
      // Ignore network errors
    } finally {
      setIsCheckingFlights(false)
    }
  }, [])
  const analytics = useMemo(() => {
    const list = records || []
    const now = new Date()
    now.setHours(0, 0, 0, 0)
    const currentMonth = now.getMonth()
    const currentMonthName = now.toLocaleString('en-US', { month: 'long' })
    const sixMonthsOut = new Date(now)
    sixMonthsOut.setMonth(sixMonthsOut.getMonth() + 6)

    const birthdaysThisMonth = []
    const expiringWithinSixMonths = []

    for (const r of list) {
      const dob = parseDdmmyyyy(r.date_of_birth)
      if (dob && dob.getMonth() === currentMonth) {
        birthdaysThisMonth.push({
          rec: r,
          day: dob.getDate(),
          date: r.date_of_birth,
        })
      }

      const exp = parseDdmmyyyy(r.expiry_date)
      if (exp && exp >= now && exp <= sixMonthsOut) {
        expiringWithinSixMonths.push({
          rec: r,
          timestamp: exp.getTime(),
          date: r.expiry_date,
        })
      }
    }

    const recentRecords = [...list].slice(-5).reverse()

    const presentAndFutureTrips = (travelEvents || []).filter((ev) => {
      const dt = parseDdmmyyyy(ev.travel_date)
      return dt && dt >= now
    })

    const upcomingTrips = [...presentAndFutureTrips]
      .sort((a, b) => {
        const da = parseDdmmyyyy(a.travel_date)?.getTime() || 0
        const db = parseDdmmyyyy(b.travel_date)?.getTime() || 0
        return da - db
      })
      .slice(0, 5)

    const twoDaysOut = new Date(now)
    twoDaysOut.setDate(twoDaysOut.getDate() + 2)
    const dueForTimingCheck = upcomingTrips.filter((ev) => {
      const dt = parseDdmmyyyy(ev.travel_date)
      return dt && dt >= now && dt <= twoDaysOut
    })

    const nowMs = Date.now()
    const boardingPassAlerts = []
    for (const ev of travelEvents || []) {
      const outTs = parseDepartureTimestamp(ev.travel_date, ev.departure_time)
      if (outTs !== null) {
        const hoursLeft = (outTs - nowMs) / (1000 * 60 * 60)
        if (hoursLeft >= 0 && hoursLeft <= 48) {
          boardingPassAlerts.push({
            key: `${ev.id}-outbound`,
            ev,
            leg: 'Outbound',
            passenger_name: ev.passenger_name,
            flight_number: ev.flight_number,
            pnr: ev.pnr,
            route:
              ev.travel_from && ev.travel_to
                ? `${ev.travel_from} → ${ev.travel_to}`
                : ev.destination || ev.travel_to || ev.travel_from || '—',
            date: ev.travel_date,
            time: ev.departure_time || '',
            hoursLeft,
            ts: outTs,
          })
        }
      }

      if (ev.return_date) {
        const retTs = parseDepartureTimestamp(ev.return_date, ev.return_departure_time)
        if (retTs !== null) {
          const hoursLeft = (retTs - nowMs) / (1000 * 60 * 60)
          if (hoursLeft >= 0 && hoursLeft <= 48) {
            boardingPassAlerts.push({
              key: `${ev.id}-return`,
              ev,
              leg: 'Return',
              passenger_name: ev.passenger_name,
              flight_number: ev.return_flight_number || ev.flight_number,
              pnr: ev.pnr,
              route:
                ev.return_from && ev.return_to
                  ? `${ev.return_from} → ${ev.return_to}`
                  : ev.travel_to && ev.travel_from
                    ? `${ev.travel_to} → ${ev.travel_from}`
                    : '—',
              date: ev.return_date,
              time: ev.return_departure_time || '',
              hoursLeft,
              ts: retTs,
            })
          }
        }
      }
    }
    boardingPassAlerts.sort((a, b) => a.ts - b.ts)

    const visaCounts = {}
    for (const s of VISA_STATUS_LIST) visaCounts[s] = 0
    for (const v of visaRecords || []) {
      const st = v.status || 'Document received'
      visaCounts[st] = (visaCounts[st] || 0) + 1
    }

    return {
      currentMonthName,
      birthdaysThisMonth,
      expiringWithinSixMonths,
      recentRecords,
      upcomingTrips,
      upcomingTripsCount: presentAndFutureTrips.length,
      dueForTimingCheck,
      boardingPassAlerts,
      visaCounts,
    }
  }, [records, travelEvents, visaRecords])

  useEffect(() => {
    if (analytics.upcomingTrips.length === 0) return undefined
    handleCheckLiveFlights(analytics.upcomingTrips)
    const timer = setInterval(() => {
      handleCheckLiveFlights(analytics.upcomingTrips)
    }, 5 * 60 * 1000)
    return () => clearInterval(timer)
  }, [analytics.upcomingTrips, handleCheckLiveFlights])

  return (
    <div className="space-y-3.5">
      {/* Go With Us 3D Travel Banner */}
      <section className="travel-3d-hero relative overflow-hidden rounded-2xl bg-gradient-to-br from-[#004282] via-[#0066B3] to-[#00AEEF] p-4 text-white sm:p-5">
        <div className="pointer-events-none absolute -right-6 -top-6 h-36 w-36 rounded-full bg-white/10 blur-xl" />
        <div className="relative z-10 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <div className="flex items-center gap-2">
              <Plane className="icon-live-plane h-4 w-4 text-[#FACC15]" />
              <span className="text-[11px] font-bold uppercase tracking-widest text-[#FACC15]">
                Travel With Us • Explore With Us
              </span>
            </div>
            <h2 className="mt-1.5 text-base font-extrabold tracking-tight drop-shadow-xs sm:text-lg">
              Go With Us Holidays — Travel Operations Desk
            </h2>
            <p className="mt-0.5 text-[11px] text-sky-100 sm:text-xs">
              Air Tickets • Passport &amp; Visa • Hotel • Holidays • Cruises • Forex • Travel Insurance
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3 sm:gap-4">
            <div className="w-28 shrink-0 sm:w-36 drop-shadow-[0_0_12px_rgba(255,255,255,0.65)]">
              <GoWithUs3DLogo />
            </div>
            <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={() => onNavigate?.('upload')}
              className="travel-3d-btn-gold rounded-xl bg-gradient-to-b from-[#FDE047] to-[#FACC15] px-3.5 py-2 text-xs font-extrabold text-[#003A70]"
            >
              + New Customer
            </button>
            <button
              type="button"
              onClick={() => onViewReport?.()}
              className="travel-3d-btn-glass rounded-xl border border-white/30 bg-white/15 px-3.5 py-2 text-xs font-bold text-white backdrop-blur-xs hover:bg-white/25"
            >
              Flight Report
            </button>
            </div>
          </div>
        </div>
      </section>

      {/* KPI Cards (compact 3D mini cards) */}
      <section className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        <div className="travel-3d-card rounded-xl border border-sky-100 bg-white p-3.5 sm:p-4">
          <div className="flex items-center justify-between gap-2">
            <span className="truncate text-xs font-semibold text-slate-500">
              Birthday Alerts ({analytics.currentMonthName})
            </span>
            <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-indigo-50 text-indigo-600">
              <Cake className="icon-live-cake h-3.5 w-3.5" />
            </div>
          </div>
          <div className="mt-2 flex items-baseline justify-between gap-2">
            <p className="text-xl font-extrabold text-[#004B8D] sm:text-2xl">
              {analytics.birthdaysThisMonth.length}
            </p>
            <button
              type="button"
              onClick={() => onViewBirthdays?.()}
              className="inline-flex items-center gap-1 text-[11px] font-bold text-[#0066B3] hover:text-[#004B8D]"
            >
              <span>View</span>
              <ArrowRight className="h-3 w-3" />
            </button>
          </div>
        </div>

        <div className="travel-3d-card rounded-xl border border-sky-100 bg-white p-3.5 sm:p-4">
          <div className="flex items-center justify-between gap-2">
            <span className="truncate text-xs font-semibold text-slate-500">
              Expiring Within 6 Months
            </span>
            <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-amber-50 text-amber-600">
              <CalendarClock className="icon-live-clock h-3.5 w-3.5" />
            </div>
          </div>
          <div className="mt-2 flex items-baseline justify-between gap-2">
            <p className="text-xl font-extrabold text-[#004B8D] sm:text-2xl">
              {analytics.expiringWithinSixMonths.length}
            </p>
            <button
              type="button"
              onClick={() => onViewExpiring?.('within6m')}
              className="inline-flex items-center gap-1 text-[11px] font-bold text-[#0066B3] hover:text-[#004B8D]"
            >
              <span>View</span>
              <ArrowRight className="h-3 w-3" />
            </button>
          </div>
        </div>

        <div
          className={`travel-3d-card col-span-2 rounded-xl border p-3.5 sm:col-span-1 sm:p-4 ${
            analytics.boardingPassAlerts.length > 0
              ? 'border-amber-300 bg-gradient-to-br from-amber-50 to-white'
              : 'border-sky-100 bg-white'
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="truncate text-xs font-semibold text-slate-500">
              Boarding Pass Alerts (48h)
            </span>
            <div
              className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg ${
                analytics.boardingPassAlerts.length > 0
                  ? 'bg-amber-100 text-amber-700'
                  : 'bg-blue-50 text-blue-600'
              }`}
            >
              <Ticket className="icon-live-ticket h-3.5 w-3.5" />
            </div>
          </div>
          <div className="mt-2 flex items-baseline justify-between gap-2">
            <p className="text-xl font-extrabold text-[#004B8D] sm:text-2xl">
              {analytics.boardingPassAlerts.length}
            </p>
            <button
              type="button"
              onClick={() => onViewBoardingPass?.()}
              className="inline-flex items-center gap-1 text-[11px] font-bold text-[#0066B3] hover:text-[#004B8D]"
            >
              <span>View</span>
              <ArrowRight className="h-3 w-3" />
            </button>
          </div>
        </div>
      </section>

      {/* Visa Status Summary */}
      <section className="travel-3d-card rounded-xl border border-sky-100 bg-white p-3.5 sm:p-4">
        <div className="mb-2.5 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <FileBadge2 className="h-4 w-4 text-indigo-600" />
            <h3 className="text-xs font-bold text-slate-900 sm:text-sm">
              Visa Status ({(visaRecords || []).length})
            </h3>
          </div>
          <button
            type="button"
            onClick={() => onViewVisa?.('ALL')}
            className="inline-flex items-center gap-1 text-[11px] font-semibold text-indigo-600 hover:text-indigo-700 sm:text-xs"
          >
            <span>View All</span>
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>

        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-7">
          {VISA_STATUS_LIST.map((st) => {
            const count = analytics.visaCounts[st] || 0
            const tone =
              st === 'Approved' || st === 'Document ready to collect'
                ? 'border-emerald-200 bg-emerald-50/50 text-emerald-800 hover:bg-emerald-50'
                : st === 'Rejected'
                  ? 'border-red-200 bg-red-50/50 text-red-700 hover:bg-red-50'
                  : st === 'In review' || st === 'In applied' || st === 'In progress'
                    ? 'border-amber-200 bg-amber-50/50 text-amber-800 hover:bg-amber-50'
                    : 'border-blue-200 bg-blue-50/50 text-blue-800 hover:bg-blue-50'
            return (
              <button
                key={st}
                type="button"
                onClick={() => onViewVisa?.(st)}
                className={`flex flex-col items-start rounded-lg border px-2.5 py-2 text-left transition ${tone}`}
              >
                <span className="text-base font-bold leading-none sm:text-lg">{count}</span>
                <span className="mt-1 text-[10px] font-semibold leading-tight sm:text-[11px]">{st}</span>
              </button>
            )
          })}
        </div>
      </section>

      {/* Travel Calendar */}
      <section className="travel-3d-card rounded-xl border border-sky-100 bg-white p-3.5 sm:p-4">
        <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <CalendarDays className="h-4 w-4 text-blue-600" />
            <h3 className="text-xs font-bold text-slate-900 sm:text-sm">
              Travel Calendar ({analytics.upcomingTripsCount})
            </h3>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {analytics.upcomingTrips.length > 0 && (
              <>
                <button
                  type="button"
                  onClick={() => handleCheckLiveFlights(analytics.upcomingTrips)}
                  disabled={isCheckingFlights}
                  className="inline-flex items-center gap-1 rounded-lg border border-blue-200 bg-blue-50 px-2.5 py-1 text-[11px] font-semibold text-blue-700 transition hover:bg-blue-100 disabled:opacity-50"
                >
                  {isCheckingFlights ? (
                    <Loader2 className="h-3 w-3 animate-spin" />
                  ) : (
                    <RefreshCw className="h-3 w-3" />
                  )}
                  <span>{isCheckingFlights ? 'Checking...' : 'Check Live Timing'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => onViewReport?.()}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 transition hover:bg-slate-50"
                >
                  <FileText className="h-3 w-3" />
                  <span>Report</span>
                </button>
              </>
            )}
            <button
              type="button"
              onClick={() => onViewTravelCalendar?.()}
              className="inline-flex items-center gap-1 text-[11px] font-semibold text-blue-600 hover:text-blue-700 sm:text-xs"
            >
              <span>View All</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        {/* Upcoming / Changed Flight Timing Alert */}
        {(analytics.dueForTimingCheck.length > 0 ||
          Object.values(liveFlightMap).some((r) => r.changed)) && (
          <div className="mb-2.5 flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50/70 px-3 py-2 text-[11px] text-amber-900">
            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-600" />
            <div>
              {Object.values(liveFlightMap).some((r) => r.changed) ? (
                <span>
                  <strong>Flight Timing / Date Change Alert:</strong> One or more flights differ from the saved schedule. Check details below.
                </span>
              ) : (
                <span>
                  <strong>Timing Check Reminder:</strong> {analytics.dueForTimingCheck.length} flight(s) departing within 48 hours — click <strong>Check Live Timing</strong> or <strong>Google</strong> to verify.
                </span>
              )}
            </div>
          </div>
        )}

        {analytics.upcomingTrips.length === 0 ? (
          <div className="flex flex-col items-center justify-center rounded-lg border border-dashed border-slate-200 bg-slate-50/60 py-4 text-center">
            <p className="text-xs text-slate-500">
              No travel dates scheduled yet.
            </p>
            <button
              type="button"
              onClick={() => onViewTravelCalendar?.()}
              className="mt-2 inline-flex items-center gap-1 rounded-lg bg-[#1d6ce0] px-3 py-1 text-xs font-semibold text-white hover:bg-blue-700"
            >
              <span>Open Travel Calendar</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {analytics.upcomingTrips.map((ev) => {
              const live = liveFlightMap[ev.id]
              const googleUrl =
                live?.google_url ||
                `https://www.google.com/search?q=${encodeURIComponent(
                  `${ev.flight_number || ev.destination || ev.travel_to || ''} ${ev.travel_date || ''} flight status`.trim()
                )}`
              return (
                <div key={ev.id} className="py-2 text-xs">
                  <div className="flex flex-col gap-1.5 sm:flex-row sm:items-center sm:justify-between">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-semibold text-slate-900">
                          {ev.passenger_name}
                        </span>
                        {ev.flight_number && (
                          <span className="rounded bg-blue-50 px-1.5 py-0.5 font-mono text-[10px] font-bold text-blue-800">
                            {ev.flight_number}
                          </span>
                        )}
                        {(ev.travel_from || ev.travel_to || ev.destination) && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-blue-50 px-2 py-0.5 text-[10px] font-semibold text-blue-700">
                            <MapPin className="h-2.5 w-2.5" />
                            {ev.travel_from && ev.travel_to
                              ? `${ev.travel_from} → ${ev.travel_to}`
                              : ev.destination || ev.travel_to || ev.travel_from}
                          </span>
                        )}
                        {ev.pnr && (
                          <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-slate-700">
                            {ev.pnr}
                          </span>
                        )}
                        {ev.issue_from && (
                          <span className="rounded-full bg-indigo-50 px-2 py-0.5 text-[10px] font-semibold text-indigo-700">
                            {ev.issue_from}
                          </span>
                        )}
                      </div>

                      {/* Saved Ticket vs Live Comparison Signal */}
                      <div className="flex flex-wrap items-center gap-2 text-[11px]">
                        <span className="rounded bg-slate-100 px-1.5 py-0.5 font-medium text-slate-700">
                          Ticket: {ev.travel_date || '—'}
                          {ev.departure_time ? ` • ${ev.departure_time}` : ''}
                          {ev.arrival_time ? `–${ev.arrival_time}` : ''}
                        </span>
                        {live && live.changed ? (
                          <span className="inline-flex items-center gap-1.5 rounded-full border border-red-300 bg-red-100 px-2 py-0.5 font-bold text-red-800">
                            <span className="h-2 w-2 rounded-full bg-red-600" />
                            <span>
                              Date and time has been changed
                              {(live.live_date || live.live_departure_time) &&
                                ` • ${live.exact_date_match === false ? 'Live ref' : 'Live'}: ${
                                  live.live_date || ev.travel_date
                                }${
                                  live.live_departure_time ? ` ${live.live_departure_time}` : ''
                                }${live.live_arrival_time ? `–${live.live_arrival_time}` : ''}`}
                            </span>
                          </span>
                        ) : live && live.configured && live.status !== 'not_found' && live.status !== 'error' ? (
                          <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-300 bg-emerald-100 px-2 py-0.5 font-bold text-emerald-800">
                            <span className="h-2 w-2 rounded-full bg-emerald-600" />
                            <span>
                              Correct
                              {(live.live_date || live.live_departure_time) &&
                                ` • ${live.exact_date_match === false ? 'Live ref' : 'Live'}: ${
                                  live.live_date || ev.travel_date
                                }${
                                  live.live_departure_time ? ` ${live.live_departure_time}` : ''
                                }${live.live_arrival_time ? `–${live.live_arrival_time}` : ''}`}
                            </span>
                          </span>
                        ) : live ? (
                          <span className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-slate-50 px-2 py-0.5 text-[10px] font-semibold text-slate-600">
                            <span className="h-1.5 w-1.5 rounded-full bg-slate-400" />
                            <span>{live.configured ? live.message : 'Auto-sync key not set'}</span>
                          </span>
                        ) : null}
                      </div>

                      {live && live.changed && (
                        <p className="text-[11px] font-semibold text-red-700">
                          {live.message}
                        </p>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-[11px] font-medium text-slate-600">
                        {ev.travel_date}
                        {ev.departure_time ? ` • ${ev.departure_time}` : ''}
                        {ev.return_date ? ` → ${ev.return_date}` : ''}
                      </span>
                      <a
                        href={googleUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 rounded border border-slate-200 bg-white px-2 py-0.5 text-[10px] font-semibold text-slate-700 hover:bg-slate-50"
                        title="Check live flight status on Google"
                      >
                        <span>Google</span>
                        <ExternalLink className="h-2.5 w-2.5" />
                      </a>
                    </div>
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </section>

      {/* Recent Customer Passports */}
      <section className="travel-3d-card rounded-xl border border-sky-100 bg-white p-3.5 sm:p-4">
        <div className="mb-2.5 flex items-center justify-between">
          <h3 className="text-xs font-bold text-slate-900 sm:text-sm">Recent Customer Passports</h3>
          <button
            type="button"
            onClick={() => onNavigate('customers')}
            className="inline-flex items-center gap-1 text-[11px] font-semibold text-blue-600 hover:text-blue-700 sm:text-xs"
          >
            <span>View All</span>
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>

        {analytics.recentRecords.length === 0 ? (
          <p className="py-4 text-center text-xs text-slate-400">
            No stored passports yet. Upload and verify a passport to see it here.
          </p>
        ) : (
          <div className="divide-y divide-slate-100">
            {analytics.recentRecords.map((r) => {
              const fullName = [r.title, r.first_name, r.last_name].filter(Boolean).join(' ')
              return (
                <div
                  key={r.id}
                  className="flex flex-col gap-0.5 py-2 text-xs sm:flex-row sm:items-center sm:justify-between"
                >
                  <div>
                    <p className="font-semibold text-slate-900">
                      {fullName || 'Unnamed Passenger'}
                    </p>
                    <p className="text-[11px] text-slate-500">
                      Passport: {r.passport_number || '—'} • {r.nationality || '—'}
                    </p>
                  </div>
                  <div className="flex items-center gap-3 text-[11px] font-medium text-slate-500">
                    <span>DOB: {r.date_of_birth || '—'}</span>
                    <span>Exp: {r.expiry_date || '—'}</span>
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </section>
    </div>
  )
}

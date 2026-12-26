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
  Ticket,
} from 'lucide-react'
import { apiFetch, scheduleDailyFlightSlotChecks } from '../lib/supabase'
import { isInternationalRoute } from './BoardingPassSection'
import { normalizeVisaStage } from './VisaSection'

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

function hasFlightArrived(ev, live, nowMs = Date.now()) {
  const arrTime = (live?.live_arrival_time || ev?.arrival_time || '').trim()
  const depTime = (live?.live_departure_time || ev?.departure_time || '').trim()
  const checkTime = arrTime || depTime
  if (!checkTime) return false
  const ts = parseDepartureTimestamp(ev?.travel_date, checkTime)
  if (ts === null) return false
  if (arrTime && depTime) {
    const depTs = parseDepartureTimestamp(ev?.travel_date, depTime)
    if (depTs !== null && ts < depTs) {
      return nowMs > ts + 24 * 60 * 60 * 1000
    }
  }
  return nowMs > ts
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
  'Application Received and In Review',
  'Pending',
  'Submitted to Embassy and Under Processing',
  'Approved',
  'Rejected',
]

const DAILY_THOUGHTS = [
  'Small consistent steps every day build lasting excellence.',
  'Great service turns every traveler into a lifelong guest.',
  'Focus on clarity and care—details make the journey unforgettable.',
  'Stay organized, stay calm, and make today count.',
  'Every problem solved smoothly is a memory earned for a client.',
  'Progress comes from showing up with energy and purpose.',
  'Kindness and precision go hand in hand in great hospitality.',
]

const DAILY_HEALTH_ADVICE = [
  'Drink a glass of water every hour and rest your eyes from the screen.',
  'Take a 5-minute stretch break and keep your posture upright.',
  'Step outside for fresh air and sunlight between tasks.',
  'Keep hydrated and enjoy a balanced, nutritious lunch today.',
  'Look 20 feet away for 20 seconds every 20 minutes to protect your eyes.',
  'Take deep breaths to reset your focus and lower stress.',
  'Walk for 10 minutes after meals to boost energy and digestion.',
]

function getTimeGreeting() {
  const hour = new Date().getHours()
  if (hour < 12) return 'Good Morning'
  if (hour < 17) return 'Good Afternoon'
  return 'Good Evening'
}

export default function DashboardSection({
  records,
  travelEvents = [],
  tourEvents = [],
  hotelEvents = [],
  visaRecords = [],
  boardingStages = {},
  companyProfile = { companyName: 'Go With Us Holidays', logoUrl: '/gowithus-logo.png' },
  userName = 'User',
  onNavigate,
  onViewExpiring,
  onViewBirthdays,
  onViewBoardingPass,
  onViewReport,
  onViewTravelCalendar,
  onViewTourCalendar,
  onViewVisa,
  acknowledgedFlightAlerts = [],
}) {
  const [subTab, setSubTab] = useState('dashboard')
  const [isCheckingFlights, setIsCheckingFlights] = useState(false)
  const [liveFlightMap, setLiveFlightMap] = useState({})
  const [lastCheckedAt, setLastCheckedAt] = useState(() => {
    try {
      const saved = localStorage.getItem('gowithus_last_flight_sync_v1')
      if (saved) {
        const d = new Date(saved)
        if (!Number.isNaN(d.getTime())) return d
      }
    } catch {}
    return null
  })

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
        if (data?.synced_at) {
          const syncedDate = new Date(data.synced_at)
          if (!Number.isNaN(syncedDate.getTime())) {
            setLastCheckedAt(syncedDate)
            try {
              localStorage.setItem('gowithus_last_flight_sync_v1', data.synced_at)
            } catch {}
          }
        }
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

    const nowMs = Date.now()
    const sevenDaysOut = new Date(now)
    sevenDaysOut.setDate(sevenDaysOut.getDate() + 7)
    sevenDaysOut.setHours(23, 59, 59, 999)

    const presentAndFutureTrips = []
    for (const ev of travelEvents || []) {
      const dt = parseDdmmyyyy(ev.travel_date)
      const retDt = ev.return_date ? parseDdmmyyyy(ev.return_date) : null
      if (dt && dt >= now && dt <= sevenDaysOut && !hasFlightArrived(ev, null, nowMs)) {
        presentAndFutureTrips.push(ev)
      }
      if (retDt && retDt >= now && retDt <= sevenDaysOut) {
        const retEv = {
          ...ev,
          id: `${ev.id}-return`,
          travel_date: ev.return_date,
          flight_number: ev.return_flight_number || ev.flight_number,
          travel_from: ev.return_from || ev.travel_to,
          travel_to: ev.return_to || ev.travel_from,
          departure_time: ev.return_departure_time || '',
          arrival_time: ev.return_arrival_time || '',
          return_date: '',
        }
        if (!hasFlightArrived(retEv, null, nowMs)) {
          presentAndFutureTrips.push(retEv)
        }
      }
    }

    const upcomingTrips = [...presentAndFutureTrips].sort((a, b) => {
      const da = parseDdmmyyyy(a.travel_date)?.getTime() || 0
      const db = parseDdmmyyyy(b.travel_date)?.getTime() || 0
      return da - db
    })

    const presentAndFutureTours = (tourEvents || [])
      .filter((ev) => {
        const dt = parseDdmmyyyy(ev.travel_date)
        const retDt = ev.return_date ? parseDdmmyyyy(ev.return_date) : null
        return (dt && dt >= now) || (retDt && retDt >= now)
      })
      .sort((a, b) => {
        const da = parseDdmmyyyy(a.travel_date)?.getTime() || 0
        const db = parseDdmmyyyy(b.travel_date)?.getTime() || 0
        return da - db
      })

    const upcomingTours = presentAndFutureTours.slice(0, 5)

    const twoDaysOut = new Date(now)
    twoDaysOut.setDate(twoDaysOut.getDate() + 2)
    const dueForTimingCheck = upcomingTrips.filter((ev) => {
      const dt = parseDdmmyyyy(ev.travel_date)
      return dt && dt >= now && dt <= twoDaysOut
    })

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
            isInternational: isInternationalRoute(ev.travel_from, ev.travel_to || ev.destination),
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
              isInternational: isInternationalRoute(
                ev.return_from || ev.travel_to,
                ev.return_to || ev.travel_from
              ),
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
      const st = normalizeVisaStage(v.status)
      visaCounts[st] = (visaCounts[st] || 0) + 1
    }

    const monthlySeries = []
    for (let i = 0; i < 6; i += 1) {
      const mDate = new Date(now.getFullYear(), now.getMonth() + i, 1)
      const mIdx = mDate.getMonth()
      const yr = mDate.getFullYear()
      const label = mDate.toLocaleString('en-US', { month: 'short' }) + ' ' + String(yr).slice(-2)
      let flights = 0
      for (const ev of travelEvents || []) {
        const dt = parseDdmmyyyy(ev.travel_date)
        if (dt && dt.getMonth() === mIdx && dt.getFullYear() === yr) flights += 1
      }
      let expiries = 0
      for (const r of list) {
        const exp = parseDdmmyyyy(r.expiry_date)
        if (exp && exp.getMonth() === mIdx && exp.getFullYear() === yr) expiries += 1
      }
      monthlySeries.push({ label, flights, expiries })
    }

    const VISA_COLORS = {
      'Application Received and In Review': '#3B82F6',
      Pending: '#F59E0B',
      'Submitted to Embassy and Under Processing': '#06B6D4',
      Approved: '#10B981',
      Rejected: '#EF4444',
    }
    const visaTotal = (visaRecords || []).length
    const visaSegments = VISA_STATUS_LIST.map((st) => ({
      status: st,
      count: visaCounts[st] || 0,
      color: VISA_COLORS[st] || '#64748B',
    }))

    const presentAndFutureHotels = (hotelEvents || []).filter((h) => {
      const ci = parseDdmmyyyy(h.check_in || h.travel_date)
      const co = h.check_out || h.return_date ? parseDdmmyyyy(h.check_out || h.return_date) : null
      if (!ci && !co) return true
      return (ci && ci >= now) || (co && co >= now)
    })

    return {
      currentMonthName,
      birthdaysThisMonth,
      expiringWithinSixMonths,
      recentRecords,
      upcomingTrips,
      upcomingTours,
      upcomingTripsCount: presentAndFutureTrips.length,
      activeToursCount: presentAndFutureTours.length,
      activeHotelsCount: presentAndFutureHotels.length,
      dueForTimingCheck,
      boardingPassAlerts,
      visaCounts,
      visaTotal,
      visaSegments,
      monthlySeries,
    }
  }, [records, travelEvents, tourEvents, hotelEvents, visaRecords])

  useEffect(() => {
    if (analytics.upcomingTrips.length === 0) return undefined
    return scheduleDailyFlightSlotChecks(() => {
      handleCheckLiveFlights(analytics.upcomingTrips)
    })
  }, [analytics.upcomingTrips, handleCheckLiveFlights])

  const maxSeriesVal = Math.max(
    1,
    ...analytics.monthlySeries.map((m) => Math.max(m.flights, m.expiries))
  )

  const donutRadius = 54
  const donutCirc = 2 * Math.PI * donutRadius
  let donutOffset = 0
  const activeVisaSegs = analytics.visaSegments.filter((s) => s.count > 0)

  const dayIndex = Math.floor(Date.now() / (1000 * 60 * 60 * 24))
  const dailyThought = DAILY_THOUGHTS[dayIndex % DAILY_THOUGHTS.length]
  const dailyHealth = DAILY_HEALTH_ADVICE[dayIndex % DAILY_HEALTH_ADVICE.length]
  const greeting = getTimeGreeting()

  return (
    <div className="space-y-4">
      {/* Greeting & Daily Thought / Health Advice Header */}
      <div className="-mx-3 -mt-4 flex flex-col justify-between gap-2 border-b border-slate-200 bg-white px-4 py-3 sm:-mx-5 sm:flex-row sm:items-center sm:px-6">
        <div>
          <h2 className="text-sm font-bold text-slate-900 sm:text-base">
            Hi, {userName || 'User'}
          </h2>
          <p className="text-xs font-medium text-slate-500">{greeting}</p>
        </div>
        <div className="flex flex-col gap-1 text-left sm:items-end sm:text-right">
          <p className="text-[11px] text-slate-700">
            <span className="font-semibold text-[#2474E5]">Thought for the day:</span>{' '}
            {dailyThought}
          </p>
          <p className="text-[11px] text-slate-600">
            <span className="font-semibold text-emerald-700">Health Advice:</span>{' '}
            {dailyHealth}
          </p>
        </div>
      </div>

      {/* Top Row: Boarding Pass Alerts & Passport/Birthday Watchlist */}
      {(subTab === 'dashboard' || subTab === 'passports') && (
        <div className={`grid grid-cols-1 gap-4 ${subTab === 'dashboard' ? 'lg:grid-cols-2' : ''}`}>
          <section className="rounded-lg border border-slate-200 bg-white p-4 shadow-2xs">
            <div className="mb-3 flex items-center justify-between border-b border-slate-100 pb-2.5">
              <div className="flex items-center gap-2">
                <Ticket className="h-4 w-4 text-amber-600" />
                <h3 className="text-sm font-bold text-slate-800">
                  Boarding Pass Alerts
                </h3>
              </div>
              <button
                type="button"
                onClick={() => onViewBoardingPass?.()}
                className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#2474E5] hover:underline"
              >
                <span>View All</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </div>

            {analytics.boardingPassAlerts.length === 0 ? (
              <p className="py-6 text-center text-xs text-slate-400">
                No departures within the next 48 hours.
              </p>
            ) : (
              <div className="max-h-72 space-y-2 overflow-y-auto">
                {analytics.boardingPassAlerts.map((item) => {
                  const totalHrs = Math.floor(item.hoursLeft)
                  const days = Math.floor(totalHrs / 24)
                  const hrs = totalHrs % 24
                  const mins = Math.max(0, Math.round((item.hoursLeft - totalHrs) * 60))
                  const countdownLabel =
                    days > 0 ? `In ${days}d ${hrs}h` : `In ${hrs}h ${mins}m`
                  const stage =
                    boardingStages[item.key] ||
                    item.ev?.boarding_pass_status ||
                    (item.hoursLeft <= 48 && !item.isInternational ? 'Web Check-in Open' : 'Pending')
                  const isIssued =
                    stage === 'Completed & Sent to WhatsApp / Email' ||
                    stage === 'Boarding Pass Issued' ||
                    stage === 'Completed' ||
                    stage === 'Ready'
                  return (
                    <div
                      key={item.key}
                      className="flex items-center justify-between gap-3 rounded-lg border border-slate-200/80 bg-slate-50/40 px-3 py-2.5 text-xs transition"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="truncate text-[13px] font-bold text-slate-900">
                            {item.passenger_name || item.ev?.passenger_name || 'Passenger'}
                          </span>
                          <span
                            className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold ${
                              item.isInternational
                                ? 'bg-indigo-100 text-indigo-700'
                                : 'bg-sky-100 text-sky-700'
                            }`}
                          >
                            {item.isInternational ? 'International' : 'Domestic'}
                          </span>
                          <span className="shrink-0 rounded-full bg-slate-200/70 px-2 py-0.5 text-[10px] font-semibold text-slate-700">
                            {item.leg}
                          </span>
                        </div>
                        <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px] text-slate-500">
                          {item.route && (
                            <span className="inline-flex items-center gap-1 font-medium text-slate-700">
                              <MapPin className="h-3 w-3 text-slate-400" />
                              {item.route}
                            </span>
                          )}
                          <span>•</span>
                          <span>
                            {item.date}
                            {item.time ? ` • ${item.time}` : ''}
                          </span>
                        </div>
                      </div>

                      <div className="flex shrink-0 flex-col items-end gap-1">
                        <span
                          className={`inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-[10px] font-bold ${
                            isIssued
                              ? 'bg-emerald-100 text-emerald-800'
                              : item.hoursLeft <= 48
                                ? 'bg-amber-100 text-amber-800'
                                : 'bg-slate-100 text-slate-700'
                          }`}
                        >
                          <AlertTriangle className="h-2.5 w-2.5" />
                          {countdownLabel}
                        </span>
                        <span
                          className={`whitespace-nowrap rounded-full px-2.5 py-0.5 text-[10px] font-bold ${
                            isIssued
                              ? 'border border-emerald-300 bg-emerald-100 text-emerald-800'
                              : stage === 'Pending'
                                ? 'bg-slate-100 text-slate-700'
                                : 'bg-sky-100 text-sky-800'
                          }`}
                        >
                          {stage}
                        </span>
                      </div>
                    </div>
                  )
                })}
              </div>
            )}
          </section>

          <section className="rounded-lg border border-slate-200 bg-white p-4 shadow-2xs">
            <div className="mb-3 flex items-center justify-between border-b border-slate-100 pb-2.5">
              <h3 className="text-sm font-bold text-slate-800">Passport &amp; Birthday Watchlist</h3>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => onViewBirthdays?.()}
                className="flex items-center justify-between rounded-md border border-slate-200 bg-slate-50/60 px-3 py-2 text-left transition hover:bg-slate-100"
              >
                <div>
                  <p className="text-[11px] font-medium text-slate-500">
                    Birthdays (This Month)
                  </p>
                  <p className="text-base font-extrabold text-indigo-600">
                    {analytics.birthdaysThisMonth.length}
                  </p>
                </div>
                <Cake className="h-4 w-4 text-indigo-500" />
              </button>

              <button
                type="button"
                onClick={() => onViewExpiring?.('within6m')}
                className="flex items-center justify-between rounded-md border border-slate-200 bg-slate-50/60 px-3 py-2 text-left transition hover:bg-slate-100"
              >
                <div>
                  <p className="text-[11px] font-medium text-slate-500">Expiring (6 Months)</p>
                  <p className="text-base font-extrabold text-amber-600">
                    {analytics.expiringWithinSixMonths.length}
                  </p>
                </div>
                <CalendarClock className="h-4 w-4 text-amber-500" />
              </button>
            </div>
          </section>
        </div>
      )}

      {/* Row 2: Single-Line 3-Column Grid (Travel Calendar + Tour Calendar + Visa Status) */}
      {(subTab === 'dashboard' || subTab === 'flights') && (
        <div
          className={`grid grid-cols-1 gap-4 ${
            subTab === 'dashboard' ? 'lg:grid-cols-3' : 'lg:grid-cols-2'
          }`}
        >
          <section className="flex flex-col rounded-lg border border-slate-200 bg-white p-4 shadow-2xs">
            <div className="mb-3 flex items-center justify-between gap-2 border-b border-slate-100 pb-2.5">
              <div className="flex min-w-0 items-center gap-2">
                <CalendarDays className="h-4 w-4 shrink-0 text-[#2474E5]" />
                <h3 className="truncate text-sm font-bold text-slate-800">
                  Air Ticket
                </h3>
                <span className="shrink-0 rounded-full bg-blue-50 px-2 py-0.5 text-[10px] font-semibold text-[#2474E5]">
                  Within 7 Days
                </span>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                {analytics.upcomingTrips.length > 0 && (
                  <>
                    <span className="inline-flex items-center gap-1 rounded border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-medium text-slate-600">
                      {isCheckingFlights ? (
                        <>
                          <Loader2 className="h-3 w-3 animate-spin text-[#2474E5]" />
                          <span>Syncing...</span>
                        </>
                      ) : lastCheckedAt ? (
                        <span>
                          Updated:{' '}
                          {lastCheckedAt.toLocaleDateString('en-GB', {
                            day: '2-digit',
                            month: '2-digit',
                            year: 'numeric',
                          })}{' '}
                          {lastCheckedAt.toLocaleTimeString('en-US', {
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </span>
                      ) : (
                        <span>Auto-sync active</span>
                      )}
                    </span>
                  </>
                )}
                <button
                  type="button"
                  onClick={() => onViewTravelCalendar?.()}
                  className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#2474E5] hover:underline"
                >
                  <span>View All</span>
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>

            {(() => {
              const nowRenderMs = Date.now()
              const tripsWithin7Days = analytics.upcomingTrips.filter(
                (ev) => !hasFlightArrived(ev, liveFlightMap[ev.id], nowRenderMs)
              )
              return tripsWithin7Days.length === 0 ? (
                <div className="py-8 text-center">
                  <p className="text-xs text-slate-400">
                    No flights scheduled within the next 7 days.
                  </p>
                  <button
                    type="button"
                    onClick={() => onViewTravelCalendar?.()}
                    className="mt-2 inline-flex items-center gap-1 text-xs font-semibold text-[#2474E5] hover:underline"
                  >
                    <CalendarDays className="h-3.5 w-3.5" />
                    <span>Open Air Ticket</span>
                  </button>
                </div>
              ) : (
                <div className="max-h-64 space-y-2 overflow-y-auto">
                  {tripsWithin7Days.map((ev) => {
                  const live = liveFlightMap[ev.id]
                  const baseId = String(ev.id).replace(/-return$/, '')
                  const alertKey = live?.changed ? `${baseId}:${live.message || ''}` : ''
                  const ackEntry = alertKey
                    ? acknowledgedFlightAlerts.find((item) =>
                        typeof item === 'string' ? item === alertKey : item?.key === alertKey
                      )
                    : null
                  const isAcknowledged = Boolean(ackEntry)
                  const ackBy = typeof ackEntry === 'object' ? ackEntry?.by : ''
                  const isChangedAlert = Boolean(live?.changed && !isAcknowledged)
                  const isOk = Boolean(
                    (live?.changed && isAcknowledged) ||
                      (live && live.configured && live.status !== 'not_found' && live.status !== 'error' && !live.changed)
                  )
                  const routeText =
                    ev.travel_from && ev.travel_to
                      ? `${ev.travel_from} → ${ev.travel_to}`
                      : ev.destination || ev.travel_to || ev.travel_from || '—'
                  return (
                    <div
                      key={ev.id}
                      className={`rounded-xl border border-l-4 bg-white px-3 py-2.5 shadow-2xs transition hover:shadow-xs ${
                        isChangedAlert
                          ? 'border-red-200 border-l-red-500 bg-red-50/20'
                          : isOk
                            ? 'border-slate-200 border-l-emerald-500'
                            : 'border-slate-200 border-l-blue-500'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex min-w-0 flex-1 items-center gap-1.5">
                          <span className="truncate text-xs font-bold text-slate-900" title={ev.passenger_name || 'Passenger'}>
                            {ev.passenger_name || 'Passenger'}
                          </span>
                          {ev.flight_number && (
                            <span className="shrink-0 rounded-md bg-blue-50 px-1.5 py-0.5 font-mono text-[10px] font-bold text-[#2474E5]">
                              {ev.flight_number}
                            </span>
                          )}
                        </div>

                        <div className="flex shrink-0 items-center gap-1.5">
                          {live && live.changed && isAcknowledged ? (
                            <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-700">
                              <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                              <span>
                                {ackBy ? `Ack (${ackBy})` : 'Acknowledged'}
                                {live.live_departure_time
                                  ? ` • ${live.live_departure_time}${live.live_arrival_time ? `–${live.live_arrival_time}` : ''}`
                                  : ''}
                              </span>
                            </span>
                          ) : live && live.changed ? (
                            <span className="inline-flex items-center gap-1 rounded-full border border-red-200 bg-red-50 px-2 py-0.5 text-[10px] font-bold text-red-700">
                              <span className="h-1.5 w-1.5 rounded-full bg-red-600" />
                              <span>
                                Changed
                                {live.live_departure_time
                                  ? ` • ${live.live_departure_time}${live.live_arrival_time ? `–${live.live_arrival_time}` : ''}`
                                  : ''}
                              </span>
                            </span>
                          ) : live && live.configured && live.status !== 'not_found' && live.status !== 'error' ? (
                            <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-700">
                              <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                              <span>
                                On Time
                                {live.live_departure_time
                                  ? ` • ${live.live_departure_time}${live.live_arrival_time ? `–${live.live_arrival_time}` : ''}`
                                  : ''}
                              </span>
                            </span>
                          ) : live ? (
                            <span className="inline-flex items-center rounded-full border border-slate-200 bg-slate-50 px-2 py-0.5 text-[10px] font-medium text-slate-500">
                              {live.configured ? live.message : 'Auto-sync key not set'}
                            </span>
                          ) : null}

                          {ev.flight_number && (
                            <a
                              href={`https://www.google.com/search?q=${encodeURIComponent(
                                `${ev.flight_number} ${ev.travel_date || ''} flight status`
                              )}`}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 text-[10px] font-semibold text-slate-700 transition hover:border-blue-200 hover:bg-blue-50 hover:text-[#2474E5]"
                            >
                              <span>Google</span>
                              <ExternalLink className="h-2.5 w-2.5" />
                            </a>
                          )}
                        </div>
                      </div>

                      <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="inline-flex items-center gap-1 font-semibold text-[#2474E5]">
                            <MapPin className="h-3 w-3" />
                            <span>{routeText}</span>
                          </span>
                          <span className="text-slate-300">•</span>
                          <span className="font-medium text-slate-700">
                            {ev.travel_date || '—'}
                            {ev.departure_time ? ` • ${ev.departure_time}` : ''}
                            {ev.arrival_time ? `–${ev.arrival_time}` : ''}
                          </span>
                        </div>
                        {live?.changed && live?.message && (
                          <span className="inline-flex items-center rounded-md border border-orange-200 bg-orange-50 px-2 py-0.5 text-[10px] font-semibold text-orange-800">
                            {live.message
                              .replace('Departure changed:', 'Dep:')
                              .replace('Arrival changed:', 'Arr:')
                              .replace('Date changed:', 'Date:')}
                          </span>
                        )}
                      </div>
                    </div>
                  )
                })}
                </div>
              )
            })()}
          </section>

          <section className="flex flex-col rounded-lg border border-slate-200 bg-white p-4 shadow-2xs">
            <div className="mb-3 flex items-center justify-between gap-2 border-b border-slate-100 pb-2.5">
              <div className="flex min-w-0 items-center gap-2">
                <CalendarDays className="h-4 w-4 shrink-0 text-[#2474E5]" />
                <h3 className="truncate text-sm font-bold text-slate-800">
                  Tour Calendar
                </h3>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                <button
                  type="button"
                  onClick={() => onViewTourCalendar?.()}
                  className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#2474E5] hover:underline"
                >
                  <span>View All</span>
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>

            {analytics.upcomingTours.length === 0 ? (
              <div className="py-8 text-center">
                <p className="text-xs text-slate-400">
                  No present or upcoming tours scheduled.
                </p>
                <button
                  type="button"
                  onClick={() => onViewTourCalendar?.()}
                  className="mt-2 inline-flex items-center gap-1 text-xs font-semibold text-[#2474E5] hover:underline"
                >
                  <CalendarDays className="h-3.5 w-3.5" />
                  <span>Open Tour Calendar</span>
                </button>
              </div>
            ) : (
              <div className="space-y-2">
                {analytics.upcomingTours.map((ev) => (
                  <div
                    key={`tour-${ev.id}`}
                    className="rounded-xl border border-l-4 border-slate-200 border-l-[#2474E5] bg-white px-3 py-2.5 shadow-2xs"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex min-w-0 flex-1 items-center gap-1.5">
                        <span className="truncate text-xs font-bold text-slate-900" title={ev.passenger_name || 'Customer / Group'}>
                          {ev.passenger_name || 'Customer / Group'}
                        </span>
                        {ev.pnr && (
                          <span className="shrink-0 rounded-md bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-slate-600">
                            Ref: {ev.pnr}
                          </span>
                        )}
                      </div>
                      <span className="shrink-0 text-[11px] font-semibold text-slate-600">
                        {ev.travel_date}
                        {ev.return_date ? ` → ${ev.return_date}` : ''}
                      </span>
                    </div>
                    <div className="mt-1.5 flex items-center justify-between gap-2 text-[11px] text-slate-600">
                      {ev.destination ? (
                        <span className="inline-flex min-w-0 items-center gap-1 font-semibold text-[#2474E5]">
                          <MapPin className="h-3 w-3 shrink-0" />
                          <span className="truncate">{ev.destination}</span>
                        </span>
                      ) : (
                        <span className="text-[10px] text-slate-400">Tour Scheduled</span>
                      )}
                      {ev.notes && (
                        <span className="truncate text-[10px] text-slate-500" title={ev.notes}>
                          {ev.notes}
                        </span>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>

          {subTab === 'dashboard' && (
            <section className="flex flex-col rounded-lg border border-slate-200 bg-white p-4 shadow-2xs">
              <div className="mb-3 flex items-center justify-between border-b border-slate-100 pb-2.5">
                <div className="flex items-center gap-2">
                  <FileBadge2 className="h-4 w-4 text-emerald-600" />
                  <h3 className="text-sm font-bold text-slate-800">Visa Status</h3>
                </div>
                <button
                  type="button"
                  onClick={() => onViewVisa?.('ALL')}
                  className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#2474E5] hover:underline"
                >
                  <span>View All</span>
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
              </div>

              <div className="flex flex-col items-center gap-4 sm:flex-row">
                <div className="relative flex h-36 w-36 shrink-0 items-center justify-center">
                  <svg viewBox="0 0 140 140" className="gwu-svg h-36 w-36 -rotate-90">
                    <circle
                      cx="70"
                      cy="70"
                      r={donutRadius}
                      fill="none"
                      stroke="#E2E8F0"
                      strokeWidth="16"
                    />
                    {analytics.visaTotal > 0 &&
                      activeVisaSegs.map((seg) => {
                        const dash = (seg.count / analytics.visaTotal) * donutCirc
                        const strokeDashoffset = -donutOffset
                        donutOffset += dash
                        return (
                          <circle
                            key={seg.status}
                            cx="70"
                            cy="70"
                            r={donutRadius}
                            fill="none"
                            stroke={seg.color}
                            strokeWidth="16"
                            strokeDasharray={`${dash} ${donutCirc - dash}`}
                            strokeDashoffset={strokeDashoffset}
                          />
                        )
                      })}
                  </svg>
                  <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
                    <span className="text-[10px] font-medium text-slate-400">All Visas</span>
                    <span className="text-lg font-extrabold text-slate-900">
                      {analytics.visaTotal}
                    </span>
                  </div>
                </div>

                <div className="w-full flex-1 space-y-1.5">
                  {analytics.visaSegments.map((seg) => (
                    <button
                      key={seg.status}
                      type="button"
                      onClick={() => onViewVisa?.(seg.status)}
                      className="flex w-full items-center justify-between rounded px-2 py-1 text-left text-xs transition hover:bg-slate-50"
                    >
                      <span className="inline-flex items-center gap-2 text-slate-700">
                        <span
                          className="h-2.5 w-2.5 shrink-0 rounded-xs"
                          style={{ backgroundColor: seg.color }}
                        />
                        <span className="truncate">{seg.status}</span>
                      </span>
                      <span className="font-bold text-slate-900">{seg.count}</span>
                    </button>
                  ))}
                </div>
              </div>
            </section>
          )}
        </div>
      )}

      {/* Bottom: Travel & Operations Overview */}
      {subTab === 'dashboard' && (
        <section className="rounded-lg border border-slate-200 bg-white p-4 shadow-2xs">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2.5">
            <h3 className="text-sm font-bold text-slate-800">Travel &amp; Operations Overview</h3>
            <span className="rounded border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] font-medium text-slate-600">
              Next 6 Months
            </span>
          </div>

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
            <div className="lg:col-span-8">
              <div className="mb-2 flex items-center gap-4 text-[11px] text-slate-600">
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-xs bg-[#2474E5]" />
                  Scheduled Flights
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-xs bg-amber-400" />
                  Passport Expiries
                </span>
              </div>
              <div className="flex h-36 items-end justify-between gap-3 rounded-lg border border-slate-100 bg-slate-50/50 px-4 pb-3 pt-5">
                {analytics.monthlySeries.map((m) => (
                  <div key={m.label} className="flex flex-1 flex-col items-center gap-1.5">
                    <div className="flex h-22 w-full items-end justify-center gap-1">
                      <div
                        title={`${m.flights} flight(s)`}
                        style={{ height: `${Math.max(8, (m.flights / maxSeriesVal) * 100)}%` }}
                        className="w-3.5 rounded-t bg-[#2474E5] transition-all sm:w-4"
                      />
                      <div
                        title={`${m.expiries} passport expiry(s)`}
                        style={{ height: `${Math.max(8, (m.expiries / maxSeriesVal) * 100)}%` }}
                        className="w-3.5 rounded-t bg-amber-400 transition-all sm:w-4"
                      />
                    </div>
                    <span className="text-[10px] font-medium text-slate-500">{m.label}</span>
                  </div>
                ))}
              </div>
            </div>

            <div className="flex flex-col justify-between divide-y divide-slate-100 border-t border-slate-100 pt-2 lg:col-span-4 lg:border-l lg:border-t-0 lg:pl-5 lg:pt-0">
              <div className="flex items-center justify-between py-2">
                <span className="text-xs text-slate-500">Hotel Bookings</span>
                <button
                  type="button"
                  onClick={() => onNavigate?.('hotel')}
                  className="text-base font-extrabold text-indigo-600 hover:text-[#2474E5]"
                >
                  {analytics.activeHotelsCount}
                </button>
              </div>
              <div className="flex items-center justify-between py-2">
                <span className="text-xs text-slate-500">Upcoming Flights</span>
                <button
                  type="button"
                  onClick={() => onViewTravelCalendar?.()}
                  className="text-base font-extrabold text-[#2474E5]"
                >
                  {analytics.upcomingTripsCount}
                </button>
              </div>
              <div className="flex items-center justify-between py-2">
                <span className="text-xs text-slate-500">Active Visas</span>
                <button
                  type="button"
                  onClick={() => onViewVisa?.('ALL')}
                  className="text-base font-extrabold text-emerald-600"
                >
                  {analytics.visaTotal}
                </button>
              </div>
              <div className="flex items-center justify-between py-2">
                <span className="text-xs text-slate-500">Active Tours</span>
                <button
                  type="button"
                  onClick={() => onViewTourCalendar?.()}
                  className="text-base font-extrabold text-teal-600"
                >
                  {analytics.activeToursCount}
                </button>
              </div>
            </div>
          </div>
        </section>
      )}
    </div>
  )
}

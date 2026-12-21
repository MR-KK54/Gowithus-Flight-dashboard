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
  acknowledgedFlightAlerts = [],
  onAcknowledgeFlightAlert,
  onBack,
}) {
  const [liveMap, setLiveMap] = useState({})
  const [isChecking, setIsChecking] = useState(false)
  const [filterMode, setFilterMode] = useState('ALL')
  const [searchQuery, setSearchQuery] = useState('')

  const expandedFlights = useMemo(() => {
    const rows = []
    for (const ev of travelEvents || []) {
      rows.push(ev)
      if (ev.return_date || ev.return_flight_number) {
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

  const runLiveCheck = useCallback(async (events) => {
    const withFlights = (events || []).filter((t) => (t.flight_number || '').trim())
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
      else if (live.configured && live.status !== 'not_found' && live.status !== 'error') {
        correct += 1
      }
    }
    return { total: expandedFlights.length, correct, changed }
  }, [expandedFlights, liveMap])

  const filteredEvents = useMemo(() => {
    const q = searchQuery.trim().toLowerCase()
    return expandedFlights.filter((ev) => {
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
  }, [expandedFlights, liveMap, filterMode, searchQuery])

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
      <div className="flex flex-wrap items-center justify-between gap-2">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 shadow-2xs transition hover:bg-slate-50"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          <span>Back to Dashboard</span>
        </button>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={isChecking}
            onClick={() => runLiveCheck(expandedFlights)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50 px-3 py-1.5 text-xs font-semibold text-blue-700 transition hover:bg-blue-100 disabled:opacity-50"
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
            className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-slate-800"
          >
            <Printer className="h-3.5 w-3.5" />
            <span>Open in New Window</span>
          </button>
        </div>
      </div>

      <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-2xs sm:p-5">
        <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-blue-50 text-blue-600">
              <FileText className="h-4.5 w-4.5" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-slate-900 sm:text-base">
                Flight Comparison &amp; Difference Report
              </h2>
              <p className="text-xs text-slate-500">
                Detailed live Google comparison of flight numbers, PNRs, routes, dates, and timings
              </p>
            </div>
          </div>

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

        {/* Summary Filter Cards */}
        <div className="mb-4 grid grid-cols-3 gap-2.5">
          <button
            type="button"
            onClick={() => setFilterMode('ALL')}
            className={`rounded-xl border p-3 text-left transition ${
              filterMode === 'ALL'
                ? 'border-slate-900 bg-slate-900 text-white'
                : 'border-slate-200 bg-slate-50 text-slate-800 hover:bg-slate-100'
            }`}
          >
            <div className="text-lg font-bold">{counts.total}</div>
            <div className="text-[11px] font-semibold">All Flights</div>
          </button>
          <button
            type="button"
            onClick={() => setFilterMode(filterMode === 'CORRECT' ? 'ALL' : 'CORRECT')}
            className={`rounded-xl border p-3 text-left transition ${
              filterMode === 'CORRECT'
                ? 'border-emerald-600 bg-emerald-600 text-white'
                : 'border-emerald-200 bg-emerald-50 text-emerald-900 hover:bg-emerald-100'
            }`}
          >
            <div className="text-lg font-bold">{counts.correct}</div>
            <div className="text-[11px] font-semibold">Correct (On Time)</div>
          </button>
          <button
            type="button"
            onClick={() => setFilterMode(filterMode === 'CHANGED' ? 'ALL' : 'CHANGED')}
            className={`rounded-xl border p-3 text-left transition ${
              filterMode === 'CHANGED'
                ? 'border-red-600 bg-red-600 text-white'
                : 'border-red-200 bg-red-50 text-red-900 hover:bg-red-100'
            }`}
          >
            <div className="text-lg font-bold">{counts.changed}</div>
            <div className="text-[11px] font-semibold">Date / Time Changed</div>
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
                  <th className="w-[16%] px-3.5 py-2.5">Live Google Schedule</th>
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
                          return (
                            <span className="text-[11px] text-slate-500">
                              {isChecking ? 'Checking...' : live?.message || 'Pending'}
                            </span>
                          )
                        })()}
                      </td>
                      <td className="px-3.5 py-3 text-right">
                        <a
                          href={googleUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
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
      </section>
    </div>
  )
}

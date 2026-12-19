import { useMemo, useState } from 'react'
import { AlertTriangle, ArrowLeft, ExternalLink, MapPin, Pencil, Search, Ticket, X } from 'lucide-react'

const AIRLINE_CHECKIN_URLS = {
  '6E': { name: 'IndiGo', url: 'https://www.goindigo.in/web-check-in.html' },
  AI: { name: 'Air India', url: 'https://www.airindia.com/in/en/manage/web-check-in.html' },
  IX: { name: 'Air India Express', url: 'https://www.airindiaexpress.com/check-in' },
  UK: { name: 'Vistara / Air India', url: 'https://www.airindia.com/in/en/manage/web-check-in.html' },
  SG: { name: 'SpiceJet', url: 'https://www.spicejet.com/checkin' },
  QP: { name: 'Akasa Air', url: 'https://www.akasaair.com/check-in' },
  EK: { name: 'Emirates', url: 'https://www.emirates.com/english/manage-booking/online-check-in/' },
  EY: { name: 'Etihad Airways', url: 'https://www.etihad.com/en/manage/check-in' },
  QR: { name: 'Qatar Airways', url: 'https://www.qatarairways.com/en/services-checking-in.html' },
  SQ: { name: 'Singapore Airlines', url: 'https://www.singaporeair.com/en_UK/plan-and-book/check-in-online/' },
  TR: { name: 'Scoot', url: 'https://checkin.flyscoot.com/' },
  TG: { name: 'Thai Airways', url: 'https://www.thaiairways.com/en_TH/manage/i_checkin.page' },
  MH: { name: 'Malaysia Airlines', url: 'https://www.malaysiaairlines.com/hq/en/plan-your-trip/check-in.html' },
  AK: { name: 'AirAsia', url: 'https://www.airasia.com/check-in/v2/en/gb' },
  FD: { name: 'Thai AirAsia', url: 'https://www.airasia.com/check-in/v2/en/gb' },
  FZ: { name: 'flydubai', url: 'https://www.flydubai.com/en/flying-with-us/check-in/online-check-in' },
  WY: { name: 'Oman Air', url: 'https://www.omanair.com/en/manage/online-check-in' },
  GF: { name: 'Gulf Air', url: 'https://www.gulfair.com/before-you-travel/check-in' },
  SV: { name: 'Saudia', url: 'https://www.saudia.com/before-you-fly/check-in/online-check-in' },
  LH: { name: 'Lufthansa', url: 'https://www.lufthansa.com/in/en/online-check-in' },
  BA: { name: 'British Airways', url: 'https://www.britishairways.com/travel/olcilandingpage/public/en_gb' },
}

function getAirlineCheckinInfo(flightNumber) {
  const clean = (flightNumber || '').trim().toUpperCase().replace(/\s+/g, '')
  const match = /^([A-Z0-9]{2})/.exec(clean)
  const code = match ? match[1] : ''
  if (code && AIRLINE_CHECKIN_URLS[code]) {
    return AIRLINE_CHECKIN_URLS[code]
  }
  return {
    name: clean || 'Airline',
    url: `https://www.google.com/search?q=${encodeURIComponent(`${clean || 'airline'} web check in`)}`,
  }
}

export const BOARDING_PASS_STAGES = [
  'Web Check-in Open',
  'Initiated',
  'Completed & Sent to WhatsApp / Email',
]

export const BOARDING_STAGE_STYLE = {
  Pending: 'bg-slate-100 text-slate-700 border-slate-200',
  'Web Check-in Open': 'bg-amber-100 text-amber-800 border-amber-200',
  Initiated: 'bg-blue-100 text-blue-800 border-blue-200',
  'Completed & Sent to WhatsApp / Email': 'bg-emerald-100 text-emerald-800 border-emerald-300',
  'Boarding Pass Issued': 'bg-emerald-100 text-emerald-800 border-emerald-300',
  Completed: 'bg-emerald-100 text-emerald-800 border-emerald-200',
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
  if (hours < 0) return 'Departed'
  if (hours < 1) {
    const mins = Math.max(1, Math.round(hours * 60))
    return `In ${mins}m`
  }
  const h = Math.floor(hours)
  const m = Math.round((hours - h) * 60)
  return m > 0 ? `In ${h}h ${m}m` : `In ${h}h`
}

export default function BoardingPassSection({
  travelEvents = [],
  boardingStages = {},
  onChangeStage,
  onBack,
}) {
  const [windowFilter, setWindowFilter] = useState('48h')
  const [stageFilter, setStageFilter] = useState('ALL')
  const [searchQuery, setSearchQuery] = useState('')
  const [editingKey, setEditingKey] = useState(null)

  const allLegs = useMemo(() => {
    const nowMs = Date.now()
    const items = []
    for (const ev of travelEvents || []) {
      const outTs = parseDepartureTimestamp(ev.travel_date, ev.departure_time)
      if (outTs !== null) {
        const hoursLeft = (outTs - nowMs) / (1000 * 60 * 60)
        const key = `${ev.id}-outbound`
        items.push({
          key,
          ev,
          leg: 'Outbound',
          passenger_name: ev.passenger_name || 'Passenger',
          flight_number: ev.flight_number || '',
          pnr: ev.pnr || '',
          issue_from: ev.issue_from || '',
          route:
            ev.travel_from && ev.travel_to
              ? `${ev.travel_from} → ${ev.travel_to}`
              : ev.destination || ev.travel_to || ev.travel_from || '—',
          date: ev.travel_date,
          time: ev.departure_time || '',
          arrival_time: ev.arrival_time || '',
          hoursLeft,
          within48h: hoursLeft >= 0 && hoursLeft <= 48,
          ts: outTs,
          stage: boardingStages[key] || (hoursLeft <= 48 ? 'Web Check-in Open' : 'Pending'),
        })
      }

      if (ev.return_date) {
        const retTs = parseDepartureTimestamp(ev.return_date, ev.return_departure_time)
        if (retTs !== null) {
          const hoursLeft = (retTs - nowMs) / (1000 * 60 * 60)
          const key = `${ev.id}-return`
          items.push({
            key,
            ev,
            leg: 'Return',
            passenger_name: ev.passenger_name || 'Passenger',
            flight_number: ev.return_flight_number || ev.flight_number || '',
            pnr: ev.pnr || '',
            issue_from: ev.issue_from || '',
            route:
              ev.return_from && ev.return_to
                ? `${ev.return_from} → ${ev.return_to}`
                : ev.travel_to && ev.travel_from
                  ? `${ev.travel_to} → ${ev.travel_from}`
                  : '—',
            date: ev.return_date,
            time: ev.return_departure_time || '',
            arrival_time: ev.return_arrival_time || '',
            hoursLeft,
            within48h: hoursLeft >= 0 && hoursLeft <= 48,
            ts: retTs,
            stage: boardingStages[key] || (hoursLeft <= 48 ? 'Web Check-in Open' : 'Pending'),
          })
        }
      }
    }
    return items.filter((item) => item.hoursLeft >= 0).sort((a, b) => a.ts - b.ts)
  }, [travelEvents, boardingStages])

  const within48hCount = useMemo(
    () => allLegs.filter((i) => i.within48h).length,
    [allLegs]
  )

  const stageCounts = useMemo(() => {
    const counts = {}
    for (const s of BOARDING_PASS_STAGES) counts[s] = 0
    const base = windowFilter === '48h' ? allLegs.filter((i) => i.within48h) : allLegs
    for (const item of base) {
      counts[item.stage] = (counts[item.stage] || 0) + 1
    }
    return counts
  }, [allLegs, windowFilter])

  const filteredLegs = useMemo(() => {
    const q = searchQuery.trim().toLowerCase()
    return allLegs.filter((item) => {
      if (windowFilter === '48h' && !item.within48h) return false
      if (stageFilter !== 'ALL' && item.stage !== stageFilter) return false
      if (!q) return true
      return [
        item.passenger_name,
        item.flight_number,
        item.pnr,
        item.route,
        item.date,
        item.stage,
      ]
        .join(' ')
        .toLowerCase()
        .includes(q)
    })
  }, [allLegs, windowFilter, stageFilter, searchQuery])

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

        <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5 text-xs">
          <button
            type="button"
            onClick={() => setWindowFilter('48h')}
            className={`rounded-md px-3 py-1 font-semibold transition ${
              windowFilter === '48h'
                ? 'bg-slate-900 text-white'
                : 'text-slate-600 hover:bg-slate-50'
            }`}
          >
            Within 48 Hours ({within48hCount})
          </button>
          <button
            type="button"
            onClick={() => setWindowFilter('all')}
            className={`rounded-md px-3 py-1 font-semibold transition ${
              windowFilter === 'all'
                ? 'bg-slate-900 text-white'
                : 'text-slate-600 hover:bg-slate-50'
            }`}
          >
            All Flights ({allLegs.length})
          </button>
        </div>
      </div>

      <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-2xs sm:p-5">
        <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-amber-50 text-amber-600">
              <Ticket className="h-4.5 w-4.5" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-slate-900 sm:text-base">
                Boarding Pass Stages
              </h2>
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

        {/* Stage Filter Pills */}
        <div className="mb-4 grid grid-cols-1 gap-2 sm:grid-cols-3">
          {BOARDING_PASS_STAGES.map((stage) => {
            const active = stageFilter === stage
            return (
              <button
                key={stage}
                type="button"
                onClick={() => setStageFilter(active ? 'ALL' : stage)}
                className={`rounded-lg border p-2.5 text-left transition ${
                  active
                    ? 'border-blue-600 ring-2 ring-blue-500/30 ' +
                      (BOARDING_STAGE_STYLE[stage] || 'bg-slate-100 text-slate-700')
                    : (BOARDING_STAGE_STYLE[stage] || 'bg-slate-100 text-slate-700') +
                      ' hover:opacity-90'
                }`}
              >
                <div className="text-base font-bold">{stageCounts[stage] || 0}</div>
                <div className="truncate text-[11px] font-semibold">{stage}</div>
              </button>
            )
          })}
        </div>

        {filteredLegs.length === 0 ? (
          <p className="rounded-xl border border-dashed border-slate-200 bg-slate-50/60 py-8 text-center text-xs text-slate-500">
            No boarding pass records match the current filter.
          </p>
        ) : (
          <div className="divide-y divide-slate-100 rounded-xl border border-slate-200">
            {filteredLegs.map((item) => {
              const stageCls =
                BOARDING_STAGE_STYLE[item.stage] || BOARDING_STAGE_STYLE.Pending
              return (
                <div
                  key={item.key}
                  className="flex flex-col gap-2.5 p-3.5 text-xs sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      {item.within48h && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-900">
                          <AlertTriangle className="h-2.5 w-2.5 text-amber-700" />
                          {formatHoursRemaining(item.hoursLeft)}
                        </span>
                      )}
                      <span className="font-bold text-slate-900">
                        {item.passenger_name}
                      </span>
                      <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-700">
                        {item.leg}
                      </span>
                      {item.flight_number && (
                        <a
                          href={getAirlineCheckinInfo(item.flight_number).url}
                          target="_blank"
                          rel="noreferrer"
                          title={`Open ${getAirlineCheckinInfo(item.flight_number).name} Web Check-in`}
                          className="inline-flex items-center gap-1 rounded bg-blue-50 px-1.5 py-0.5 font-mono text-[10px] font-bold text-blue-800 hover:bg-blue-100"
                        >
                          <span>{item.flight_number}</span>
                          <ExternalLink className="h-2.5 w-2.5" />
                        </a>
                      )}
                      <span className="inline-flex items-center gap-1 rounded-full bg-blue-50 px-2 py-0.5 text-[10px] font-semibold text-blue-700">
                        <MapPin className="h-2.5 w-2.5" />
                        {item.route}
                      </span>
                      {item.pnr && (
                        <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-slate-700">
                          PNR: {item.pnr}
                        </span>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-2 text-[11px] font-medium text-slate-500">
                      <span>
                        Departure: {item.date}
                        {item.time ? ` • ${item.time}` : ''}
                        {item.arrival_time ? `–${item.arrival_time}` : ''}
                        {item.issue_from ? ` • ${item.issue_from}` : ''}
                      </span>
                      {item.flight_number && (
                        <a
                          href={getAirlineCheckinInfo(item.flight_number).url}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 rounded border border-blue-200 bg-blue-50 px-2 py-0.5 text-[10px] font-semibold text-[#2474E5] hover:bg-blue-100"
                        >
                          <span>Web Check-in ({getAirlineCheckinInfo(item.flight_number).name})</span>
                          <ExternalLink className="h-2.5 w-2.5" />
                        </a>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {editingKey === item.key ? (
                      <>
                        <select
                          value={item.stage}
                          onChange={(e) => {
                            onChangeStage?.(item.key, e.target.value)
                            setEditingKey(null)
                          }}
                          aria-label={`Change boarding pass stage for ${item.passenger_name}`}
                          className="rounded-lg border border-blue-400 bg-white px-2.5 py-1 text-xs font-semibold text-slate-800 focus:border-blue-500 focus:outline-none"
                        >
                          {BOARDING_PASS_STAGES.map((st) => (
                            <option key={st} value={st}>
                              {st}
                            </option>
                          ))}
                        </select>
                        <button
                          type="button"
                          onClick={() => setEditingKey(null)}
                          className="rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                          title="Cancel edit"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </>
                    ) : (
                      <>
                        <span
                          className={`rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${stageCls}`}
                        >
                          {item.stage}
                        </span>
                        <button
                          type="button"
                          onClick={() => setEditingKey(item.key)}
                          className="rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-blue-600"
                          title="Edit boarding pass stage"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                      </>
                    )}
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

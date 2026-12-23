import { useMemo, useState } from 'react'
import {
  ArrowLeft,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  MapPin,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react'
import DateField from './DateField'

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

export default function TourCalendarSection({
  tours = [],
  records = [],
  openAddInitially = false,
  onBack,
  onAddTour,
  onDeleteTour,
}) {
  const today = new Date()
  const [viewYear, setViewYear] = useState(today.getFullYear())
  const [viewMonth, setViewMonth] = useState(today.getMonth())
  const [selectedDay, setSelectedDay] = useState(null)
  const [searchQuery, setSearchQuery] = useState('')
  const [showAddForm, setShowAddForm] = useState(openAddInitially)
  const [viewingTour, setViewingTour] = useState(null)

  const [passengerId, setPassengerId] = useState('')
  const [passengerName, setPassengerName] = useState('')
  const [destination, setDestination] = useState('')
  const [travelDate, setTravelDate] = useState('')
  const [returnDate, setReturnDate] = useState('')
  const [pnr, setPnr] = useState('')
  const [notes, setNotes] = useState('')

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

  const toursByDay = useMemo(() => {
    const map = {}
    for (const ev of tours) {
      const dt = parseDdmmyyyy(ev.travel_date)
      if (dt && dt.getFullYear() === viewYear && dt.getMonth() === viewMonth) {
        const d = dt.getDate()
        if (!map[d]) map[d] = []
        map[d].push(ev)
      }
      const retDt = parseDdmmyyyy(ev.return_date)
      if (retDt && retDt.getFullYear() === viewYear && retDt.getMonth() === viewMonth) {
        const rd = retDt.getDate()
        if (!map[rd]) map[rd] = []
        if (!map[rd].some((x) => x.id === ev.id)) {
          map[rd].push(ev)
        }
      }
    }
    return map
  }, [tours, viewYear, viewMonth])

  const selectedDateLabel = useMemo(() => {
    if (!selectedDay) return ''
    const dd = String(selectedDay).padStart(2, '0')
    const mm = String(viewMonth + 1).padStart(2, '0')
    return `${dd}/${mm}/${viewYear}`
  }, [selectedDay, viewMonth, viewYear])

  const filteredTours = useMemo(() => {
    const q = searchQuery.trim().toLowerCase()
    return [...tours]
      .filter((ev) => {
        if (selectedDay) {
          const dt = parseDdmmyyyy(ev.travel_date)
          const retDt = parseDdmmyyyy(ev.return_date)
          const matchStart =
            dt &&
            dt.getFullYear() === viewYear &&
            dt.getMonth() === viewMonth &&
            dt.getDate() === selectedDay
          const matchReturn =
            retDt &&
            retDt.getFullYear() === viewYear &&
            retDt.getMonth() === viewMonth &&
            retDt.getDate() === selectedDay
          if (!matchStart && !matchReturn) return false
        }
        if (!q) return true
        const hay = [
          ev.passenger_name,
          ev.destination,
          ev.travel_from,
          ev.travel_to,
          ev.travel_date,
          ev.return_date,
          ev.pnr,
          ev.notes,
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase()
        return hay.includes(q)
      })
      .sort((a, b) => {
        const da = parseDdmmyyyy(a.travel_date)?.getTime() || 0
        const db = parseDdmmyyyy(b.travel_date)?.getTime() || 0
        return da - db
      })
  }, [tours, selectedDay, viewYear, viewMonth, searchQuery])

  const handlePrevMonth = () => {
    setSelectedDay(null)
    if (viewMonth === 0) {
      setViewYear((y) => y - 1)
      setViewMonth(11)
    } else {
      setViewMonth((m) => m - 1)
    }
  }

  const handleNextMonth = () => {
    setSelectedDay(null)
    if (viewMonth === 11) {
      setViewYear((y) => y + 1)
      setViewMonth(0)
    } else {
      setViewMonth((m) => m + 1)
    }
  }

  const handleToday = () => {
    const now = new Date()
    setViewYear(now.getFullYear())
    setViewMonth(now.getMonth())
    setSelectedDay(null)
  }

  const handleSelectPassenger = (id) => {
    setPassengerId(id)
    const found = records.find((r) => String(r.id) === String(id))
    if (found) {
      const fullName = [found.title, found.first_name, found.last_name]
        .filter(Boolean)
        .join(' ')
      setPassengerName(fullName)
    }
  }

  const handleCreateTour = (e) => {
    e.preventDefault()
    if (!passengerName.trim() || !destination.trim() || !travelDate.trim()) return
    const newTour = {
      id: `tour-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      passenger_name: passengerName.trim(),
      destination: destination.trim(),
      travel_date: travelDate.trim(),
      return_date: returnDate.trim(),
      pnr: pnr.trim(),
      notes: notes.trim(),
      created_at: new Date().toISOString(),
    }
    onAddTour?.(newTour)
    setPassengerId('')
    setPassengerName('')
    setDestination('')
    setTravelDate('')
    setReturnDate('')
    setPnr('')
    setNotes('')
    setShowAddForm(false)
  }

  return (
    <div className="space-y-5">
      {/* Month Calendar Grid */}
      <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <div className="mb-4 flex flex-col justify-between gap-4 border-b border-slate-200 pb-4 sm:flex-row sm:items-center">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-blue-50 text-[#2474E5]">
              <CalendarDays className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-lg font-bold text-slate-900">
                Tour Calendar — {monthLabel}
              </h2>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setShowAddForm((v) => !v)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#1d6ce0] px-3.5 py-2 text-xs font-semibold text-white shadow-sm transition hover:bg-blue-700"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>{showAddForm ? 'Close Form' : 'Add Tour'}</span>
            </button>
          </div>
        </div>

        <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl bg-gradient-to-r from-[#1d63dc] to-[#2b7fff] px-4 py-2.5 text-white shadow-xs">
          <span className="inline-flex items-center gap-2 text-sm font-bold tracking-wide">
            <MapPin className="h-4 w-4" />
            {monthLabel}
          </span>

          <div className="inline-flex items-center overflow-hidden rounded-lg border border-white/25 bg-white/10 divide-x divide-white/20">
            <button
              type="button"
              onClick={handlePrevMonth}
              className="p-1.5 text-white transition hover:bg-white/20"
              aria-label="Previous month"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={handleToday}
              className="px-3 py-1 text-xs font-semibold text-white transition hover:bg-white/20"
            >
              Today
            </button>
            <button
              type="button"
              onClick={handleNextMonth}
              className="p-1.5 text-white transition hover:bg-white/20"
              aria-label="Next month"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="mb-1.5 grid grid-cols-7 gap-2 text-center text-[10.5px] font-bold uppercase tracking-widest text-slate-400">
          {WEEKDAYS.map((w, i) => (
            <div
              key={w}
              className={`py-1 ${i === 0 || i === 6 ? 'text-sky-600/80' : 'text-slate-400'}`}
            >
              {w}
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
            const dayTours = toursByDay[day] || []
            const isToday =
              day === today.getDate() &&
              viewMonth === today.getMonth() &&
              viewYear === today.getFullYear()
            const isSelected = selectedDay === day
            const cellDate = new Date(viewYear, viewMonth, day)
            const todayStart = new Date(today.getFullYear(), today.getMonth(), today.getDate())
            const isPastDay = cellDate < todayStart

            return (
              <button
                key={`day-${day}`}
                type="button"
                onClick={() => setSelectedDay(isSelected ? null : day)}
                className={`flex min-h-[92px] w-full flex-col rounded-xl border p-2 text-left transition focus:outline-none ${
                  isSelected
                    ? 'border-[#1d6ce0] bg-blue-50/90 shadow-sm ring-2 ring-[#1d6ce0]/30'
                    : isToday
                      ? 'border-[#1d6ce0] border-t-[3px] bg-sky-50/50 shadow-xs'
                      : dayTours.length > 0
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
                  {dayTours.slice(0, 2).map((ev) => (
                    <div
                      key={`${ev.id}-${day}`}
                      className={`flex items-center justify-between gap-1 rounded-md border px-1.5 py-0.5 text-[10px] font-semibold ${
                        isPastDay
                          ? 'border-[#DFC5A6] bg-[#F5E6D3] text-[#7C4A21]'
                          : isToday
                            ? 'border-emerald-300 bg-emerald-100 text-emerald-900'
                            : 'border-amber-300 bg-amber-100 text-amber-900'
                      }`}
                      title={`${ev.passenger_name || ev.destination}${ev.destination ? ` • ${ev.destination}` : ''}`}
                    >
                      <span className="truncate">{ev.passenger_name || ev.destination}</span>
                      {ev.destination && (
                        <span className="shrink-0 font-mono text-[8.5px] font-bold opacity-80">
                          {ev.destination.slice(0, 3).toUpperCase()}
                        </span>
                      )}
                    </div>
                  ))}
                  {dayTours.length > 2 && (
                    <div className="px-1 text-[9.5px] font-semibold text-[#1d6ce0]">
                      +{dayTours.length - 2} more
                    </div>
                  )}
                </div>
              </button>
            )
          })}
        </div>
      </section>

      {/* Add Tour Form */}
      {showAddForm && (
        <section className="rounded-2xl border border-blue-200 bg-white p-6 shadow-sm">
          <div className="mb-4 flex items-center justify-between border-b border-slate-100 pb-3">
            <h3 className="text-sm font-bold text-slate-900">Add Tour Schedule</h3>
            <button
              type="button"
              onClick={() => setShowAddForm(false)}
              className="rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
          <form onSubmit={handleCreateTour} className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {records.length > 0 && (
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Select Customer (Optional)
                </label>
                <select
                  value={passengerId}
                  onChange={(e) => handleSelectPassenger(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-800 focus:border-[#2474E5] focus:outline-none"
                >
                  <option value="">-- Choose customer --</option>
                  {records.map((r) => (
                    <option key={r.id} value={r.id}>
                      {[r.title, r.first_name, r.last_name].filter(Boolean).join(' ')}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Customer / Group Name *
              </label>
              <input
                type="text"
                required
                value={passengerName}
                onChange={(e) => setPassengerName(e.target.value)}
                placeholder="e.g. Mr Arungowrishankar K / Family"
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-800 focus:border-[#2474E5] focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Destination / Tour Package *
              </label>
              <input
                type="text"
                required
                value={destination}
                onChange={(e) => setDestination(e.target.value)}
                placeholder="e.g. Dubai 5D/4N Tour"
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-800 focus:border-[#2474E5] focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Tour Start Date *
              </label>
              <DateField
                value={travelDate}
                onChange={setTravelDate}
                placeholder="DD/MM/YYYY"
                required
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Tour End Date
              </label>
              <DateField
                value={returnDate}
                onChange={setReturnDate}
                placeholder="DD/MM/YYYY"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Booking Ref
              </label>
              <input
                type="text"
                value={pnr}
                onChange={(e) => setPnr(e.target.value)}
                placeholder="e.g. TOUR-1024"
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-800 focus:border-[#2474E5] focus:outline-none"
              />
            </div>

            <div className="sm:col-span-2 lg:col-span-3">
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Notes / Itinerary Details
              </label>
              <input
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Hotel, transfers, inclusions..."
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-800 focus:border-[#2474E5] focus:outline-none"
              />
            </div>

            <div className="flex justify-end gap-2 sm:col-span-2 lg:col-span-3">
              <button
                type="button"
                onClick={() => setShowAddForm(false)}
                className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="rounded-lg bg-[#2474E5] px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700"
              >
                Save Tour
              </button>
            </div>
          </form>
        </section>
      )}

      {/* Tour Schedules List */}
      <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-sm font-bold text-slate-900">
              Tour Schedules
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
            <div className="relative w-full sm:w-64">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search passenger, destination, date..."
                className="w-full rounded-lg border border-slate-200 bg-white py-1.5 pl-8 pr-7 text-xs text-slate-800 placeholder-slate-400 focus:border-[#2474E5] focus:outline-none"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          </div>
        </div>

        {filteredTours.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-200 py-10 text-center text-xs text-slate-400">
            No tour schedules found. Click &ldquo;Add Tour&rdquo; to schedule a new tour.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[680px] table-fixed border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-[10px] font-bold uppercase tracking-wider text-slate-500">
                  <th className="w-[20%] px-3 py-2.5">Customer / Group</th>
                  <th className="w-[22%] px-3 py-2.5">Destination / Tour</th>
                  <th className="w-[12%] px-3 py-2.5">Start Date</th>
                  <th className="w-[12%] px-3 py-2.5">End Date</th>
                  <th className="w-[24%] px-3 py-2.5">Notes / Ref</th>
                  <th className="w-[10%] px-3 py-2.5 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredTours.map((ev) => (
                  <tr key={ev.id} className="hover:bg-slate-50/60">
                    <td className="px-3 py-3 font-semibold text-slate-900">
                      {ev.passenger_name || 'Passenger'}
                    </td>
                    <td className="px-3 py-3">
                      <span className="inline-flex items-center gap-1 rounded bg-sky-50 px-2 py-0.5 text-[11px] font-semibold text-[#2474E5]">
                        <MapPin className="h-3 w-3" />
                        {ev.destination ||
                          (ev.travel_from && ev.travel_to
                            ? `${ev.travel_from} → ${ev.travel_to}`
                            : ev.travel_to || ev.travel_from || '—')}
                      </span>
                    </td>
                    <td className="px-3 py-3 font-medium text-slate-700">
                      {ev.travel_date || '—'}
                    </td>
                    <td className="px-3 py-3 font-medium text-slate-700">
                      {ev.return_date || '—'}
                    </td>
                    <td className="px-3 py-3 text-slate-600">
                      <div className="space-y-0.5">
                        {ev.pnr && (
                          <span className="inline-block rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-slate-700">
                            Ref: {ev.pnr}
                          </span>
                        )}
                        {ev.notes && <p className="text-[11px] text-slate-500">{ev.notes}</p>}
                      </div>
                    </td>
                    <td className="px-3 py-3 text-right">
                      <div className="inline-flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setViewingTour(ev)}
                          className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-[#2474E5] hover:bg-blue-50"
                        >
                          View Details
                        </button>
                        {onDeleteTour && (
                          <button
                            type="button"
                            onClick={() => onDeleteTour(ev.id)}
                            className="rounded-lg p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600"
                            title="Delete tour"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {viewingTour && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4">
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-5 shadow-xl">
            <div className="mb-3 flex items-center justify-between border-b border-slate-100 pb-2.5">
              <h3 className="text-sm font-bold text-slate-900">Tour Details</h3>
              <button
                type="button"
                onClick={() => setViewingTour(null)}
                className="rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <dl className="space-y-2 text-xs">
              <div className="flex justify-between gap-4">
                <dt className="text-slate-500">Customer / Group</dt>
                <dd className="font-semibold text-slate-900">{viewingTour.passenger_name || '—'}</dd>
              </div>
              <div className="flex justify-between gap-4">
                <dt className="text-slate-500">Destination / Tour</dt>
                <dd className="font-semibold text-slate-900">
                  {viewingTour.destination || '—'}
                </dd>
              </div>
              <div className="flex justify-between gap-4">
                <dt className="text-slate-500">Start Date</dt>
                <dd className="font-semibold text-slate-900">{viewingTour.travel_date || '—'}</dd>
              </div>
              <div className="flex justify-between gap-4">
                <dt className="text-slate-500">End Date</dt>
                <dd className="font-semibold text-slate-900">{viewingTour.return_date || '—'}</dd>
              </div>
              {viewingTour.pnr && (
                <div className="flex justify-between gap-4">
                  <dt className="text-slate-500">Booking Ref</dt>
                  <dd className="font-mono font-semibold text-slate-900">{viewingTour.pnr}</dd>
                </div>
              )}
              {viewingTour.notes && (
                <div>
                  <dt className="text-slate-500">Notes</dt>
                  <dd className="mt-1 rounded-lg bg-slate-50 p-2 text-slate-700">{viewingTour.notes}</dd>
                </div>
              )}
            </dl>
          </div>
        </div>
      )}
    </div>
  )
}

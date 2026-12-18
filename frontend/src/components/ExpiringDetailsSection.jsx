import { useMemo, useState } from 'react'
import {
  AlertTriangle,
  ArrowLeft,
  CalendarClock,
  CheckCircle2,
  Edit3,
  FileSpreadsheet,
  Search,
  X,
} from 'lucide-react'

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

export default function ExpiringDetailsSection({
  records,
  initialFilter = 'within6m', // 'within6m' | 'thisMonth' | 'alerts'
  isDownloading,
  onBack,
  onDownloadExcel,
  onEditRecord,
}) {
  const [filterMode, setFilterMode] = useState(initialFilter)
  const [searchQuery, setSearchQuery] = useState('')

  const { now, currentMonth, currentYear, currentMonthName, items } = useMemo(() => {
    const today = new Date()
    today.setHours(0, 0, 0, 0)
    const cMonth = today.getMonth()
    const cYear = today.getFullYear()
    const cMonthName = today.toLocaleString('en-US', { month: 'long' })
    const sixMonthsOut = new Date(today)
    sixMonthsOut.setMonth(sixMonthsOut.getMonth() + 6)
    const oneYearOut = new Date(today)
    oneYearOut.setFullYear(oneYearOut.getFullYear() + 1)

    const matched = []
    for (const rec of records || []) {
      const exp = parseDdmmyyyy(rec.expiry_date)
      if (!exp) continue

      const isExpired = exp < today
      const isWithin6m = exp >= today && exp <= sixMonthsOut
      const isWithin1y = exp >= today && exp <= oneYearOut
      const isThisMonth = exp.getMonth() === cMonth && exp.getFullYear() === cYear

      if (filterMode === 'within6m' && !isWithin6m) continue
      if (filterMode === 'within1y' && !isWithin1y) continue
      if (filterMode === 'thisMonth' && !isThisMonth) continue
      if (filterMode === 'alerts' && !isExpired && !isWithin6m) continue

      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase()
        const hay = [
          rec.title,
          rec.first_name,
          rec.last_name,
          rec.passport_number,
          rec.nationality,
          rec.issue_country,
          rec.expiry_date,
          rec.company_name,
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase()
        if (!hay.includes(q)) continue
      }

      matched.push({
        rec,
        timestamp: exp.getTime(),
        status: isExpired
          ? 'Expired'
          : isThisMonth
            ? 'This Month'
            : isWithin6m
              ? 'Within 6 Months'
              : 'Within 1 Year',
      })
    }

    matched.sort((a, b) => a.timestamp - b.timestamp)

    return {
      now: today,
      currentMonth: cMonth,
      currentYear: cYear,
      currentMonthName: cMonthName,
      items: matched,
    }
  }, [records, filterMode, searchQuery])

  const filteredRecords = items.map((i) => i.rec)

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 shadow-2xs transition hover:bg-slate-50"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          <span>Back to Dashboard</span>
        </button>
      </div>

      <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <div className="flex flex-col justify-between gap-4 border-b border-slate-200 pb-4 lg:flex-row lg:items-center">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-amber-50 text-amber-600">
              <CalendarClock className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-lg font-bold text-slate-900">
                Expiring Passport Details ({items.length})
              </h2>
              <p className="text-xs text-slate-500">
                Sorted by earliest expiry date • {currentMonthName} {currentYear}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => onDownloadExcel(filteredRecords)}
            disabled={isDownloading || filteredRecords.length === 0}
            className="inline-flex items-center gap-2 rounded-lg bg-emerald-700 px-4 py-2 text-xs font-semibold text-white shadow-sm transition hover:bg-emerald-800 disabled:opacity-50"
          >
            <FileSpreadsheet className="h-4 w-4" />
            <span>
              {isDownloading
                ? 'Exporting...'
                : `Export Excel (${filteredRecords.length})`}
            </span>
          </button>
        </div>

        {/* Filter Tabs + Search */}
        <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="inline-flex flex-wrap rounded-xl border border-slate-200 bg-slate-50 p-1">
            <button
              type="button"
              onClick={() => setFilterMode('within6m')}
              className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                filterMode === 'within6m'
                  ? 'bg-slate-900 text-white shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Within 6 Months
            </button>
            <button
              type="button"
              onClick={() => setFilterMode('within1y')}
              className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                filterMode === 'within1y'
                  ? 'bg-slate-900 text-white shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Within 1 Year
            </button>
            <button
              type="button"
              onClick={() => setFilterMode('thisMonth')}
              className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                filterMode === 'thisMonth'
                  ? 'bg-slate-900 text-white shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {currentMonthName} {currentYear}
            </button>
            <button
              type="button"
              onClick={() => setFilterMode('alerts')}
              className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                filterMode === 'alerts'
                  ? 'bg-slate-900 text-white shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Expired &amp; ≤ 6 Months
            </button>
          </div>

          <div className="relative w-full sm:w-72">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search name, passport no., country..."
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

        {items.length === 0 ? (
          <div className="mt-5 flex flex-col items-center justify-center rounded-xl border border-dashed border-slate-200 bg-slate-50/60 px-6 py-10 text-center">
            <CheckCircle2 className="mb-2 h-7 w-7 text-emerald-500" />
            <p className="text-sm font-semibold text-slate-700">
              No passports match this expiry filter
            </p>
          </div>
        ) : (
          <div className="mt-5 overflow-x-auto rounded-xl border border-slate-200">
            <table className="w-full border-collapse text-left text-xs">
              <thead className="bg-slate-50 text-[11px] font-bold uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-2.5">Passenger</th>
                  <th className="px-4 py-2.5">Passport No.</th>
                  <th className="px-4 py-2.5">Nationality</th>
                  <th className="px-4 py-2.5">DOB</th>
                  <th className="px-4 py-2.5">Issue Date</th>
                  <th className="px-4 py-2.5">Expiry Date</th>
                  <th className="px-4 py-2.5">Status</th>
                  <th className="px-4 py-2.5 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 bg-white">
                {items.map(({ rec, status }) => {
                  const fullName = [rec.title, rec.first_name, rec.last_name]
                    .filter(Boolean)
                    .join(' ')
                  return (
                    <tr key={rec.id} className="hover:bg-slate-50/70">
                      <td className="px-4 py-2.5 font-semibold text-slate-900">
                        {fullName || 'Unnamed'}
                        {rec.company_name && (
                          <span className="ml-2 rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-medium text-slate-600">
                            {rec.company_name}
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-2.5 font-mono font-semibold text-slate-800">
                        {rec.passport_number || '—'}
                      </td>
                      <td className="px-4 py-2.5 text-slate-600">{rec.nationality || '—'}</td>
                      <td className="px-4 py-2.5 text-slate-600">{rec.date_of_birth || '—'}</td>
                      <td className="px-4 py-2.5 text-slate-600">{rec.issue_date || '—'}</td>
                      <td className="px-4 py-2.5 font-semibold text-slate-900">
                        {rec.expiry_date || '—'}
                      </td>
                      <td className="px-4 py-2.5">
                        <span
                          className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold ${
                            status === 'Expired'
                              ? 'bg-red-100 text-red-700'
                              : 'bg-amber-100 text-amber-800'
                          }`}
                        >
                          {status === 'Expired' && <AlertTriangle className="h-3 w-3" />}
                          {status}
                        </span>
                      </td>
                      <td className="px-4 py-2.5 text-right">
                        <button
                          type="button"
                          onClick={() => onEditRecord(rec)}
                          className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100"
                        >
                          <Edit3 className="h-3 w-3" />
                          <span>Edit</span>
                        </button>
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

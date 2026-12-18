import { useMemo, useState } from 'react'
import {
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  Edit3,
  FileBadge2,
  FileSpreadsheet,
  FileText,
  Filter,
  Plane,
  Search,
  Trash2,
  UploadCloud,
  User,
  Users,
  X,
} from 'lucide-react'

export const MAIN_FIELD_LABELS = [
  ['title', 'Title'],
  ['first_name', 'First Name'],
  ['last_name', 'Last Name'],
  ['date_of_birth', 'Date of Birth'],
  ['nationality', 'Nationality'],
  ['passport_number', 'Passport Number'],
  ['issue_date', 'Issue Date'],
  ['expiry_date', 'Expiry Date'],
  ['issue_country', 'Issue Country'],
]

export function formatMainDetailsAsText(record, index) {
  const header = `Passenger #${index + 1}`
  const lines = MAIN_FIELD_LABELS.map(
    ([key, label]) => `${label}: ${record[key] || '-'}`
  )
  return `${header}\n${'-'.repeat(header.length)}\n${lines.join('\n')}`
}

function matchesSearch(rec, query) {
  if (!query) return true
  const q = query.toLowerCase()
  const haystack = [
    rec.title,
    rec.first_name,
    rec.last_name,
    `${rec.first_name || ''} ${rec.last_name || ''}`,
    rec.passport_number,
    rec.nationality,
    rec.issue_country,
    rec.date_of_birth,
    rec.issue_date,
    rec.expiry_date,
    rec.familyHeadName,
    rec.familyRole,
    rec.company_name,
    rec.phone_number,
    rec.email_address,
    rec.address,
  ]
    .filter(Boolean)
    .join(' ')
    .toLowerCase()
  return haystack.includes(q)
}

function isoToDdmmyyyy(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec((iso || '').trim())
  if (!m) return ''
  return `${m[3]}/${m[2]}/${m[1]}`
}

function parseTravelDateMs(val) {
  const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec((val || '').trim())
  if (!m) return 0
  return new Date(Number(m[3]), Number(m[2]) - 1, Number(m[1])).getTime()
}

function getCustomerTravelHistory(rec, travelEvents = []) {
  const pp = (rec.passport_number || '').trim().toUpperCase()
  const fn = (rec.first_name || '').trim().toLowerCase()
  const ln = (rec.last_name || '').trim().toLowerCase()
  return (travelEvents || []).filter((ev) => {
    const evPp = (ev.passport_number || '').trim().toUpperCase()
    if (pp && evPp && pp === evPp) return true
    const evName = (ev.passenger_name || '').toLowerCase()
    if (fn && ln) return evName.includes(fn) && evName.includes(ln)
    if (fn) return evName.includes(fn)
    return false
  })
}

function getCustomerVisaHistory(rec, visaRecords = []) {
  const pp = (rec.passport_number || '').trim().toUpperCase()
  const fn = (rec.first_name || '').trim().toLowerCase()
  const ln = (rec.last_name || '').trim().toLowerCase()
  return (visaRecords || []).filter((v) => {
    const vPp = (v.passport_number || '').trim().toUpperCase()
    if (pp && vPp && pp === vPp) return true
    const vName = (v.customer_name || '').toLowerCase()
    if (fn && ln) return vName.includes(fn) && vName.includes(ln)
    if (fn) return vName.includes(fn)
    return false
  })
}

function RecordCard({
  rec,
  index,
  isChild = false,
  memberCount = 0,
  isExpanded = true,
  onToggleExpand,
  travelHistory = [],
  visaHistory = [],
  onViewTravel,
  onViewVisa,
  copiedId,
  onCopyOne,
  onEditRecord,
  onDeleteRecord,
}) {
  const [showDetails, setShowDetails] = useState(false)
  const [showHistory, setShowHistory] = useState(false)
  const [showVisaHistory, setShowVisaHistory] = useState(false)
  const [visaSearch, setVisaSearch] = useState('')
  const [historySearch, setHistorySearch] = useState('')
  const [historyDateIso, setHistoryDateIso] = useState('')
  const [historySort, setHistorySort] = useState('date_desc') // 'date_desc' | 'date_asc' | 'route_asc' | 'issue_asc'

  const historyDateStr = isoToDdmmyyyy(historyDateIso)

  const filteredTravelHistory = useMemo(() => {
    const q = historySearch.trim().toLowerCase()
    const list = (travelHistory || []).filter((ev) => {
      if (historyDateStr) {
        if (ev.travel_date !== historyDateStr && ev.return_date !== historyDateStr) {
          return false
        }
      }
      if (!q) return true
      const hay = [
        ev.travel_from,
        ev.travel_to,
        ev.destination,
        ev.flight_number,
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
      if (historySort === 'date_asc') {
        return parseTravelDateMs(a.travel_date) - parseTravelDateMs(b.travel_date)
      }
      if (historySort === 'date_desc') {
        return parseTravelDateMs(b.travel_date) - parseTravelDateMs(a.travel_date)
      }
      if (historySort === 'route_asc') {
        const ra = `${a.travel_from || ''} ${a.travel_to || a.destination || ''}`.trim()
        const rb = `${b.travel_from || ''} ${b.travel_to || b.destination || ''}`.trim()
        return ra.localeCompare(rb)
      }
      if (historySort === 'issue_asc') {
        return (a.issue_from || '').localeCompare(b.issue_from || '')
      }
      return 0
    })
  }, [travelHistory, historySearch, historyDateStr, historySort])

  const filteredVisaHistory = useMemo(() => {
    const q = visaSearch.trim().toLowerCase()
    return (visaHistory || []).filter((v) => {
      if (!q) return true
      const hay = [
        v.country,
        v.visa_type,
        v.visa_number,
        v.status,
        v.issue_date,
        v.expiry_date,
        v.notes,
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase()
      return hay.includes(q)
    })
  }, [visaHistory, visaSearch])
  const fullName = [rec.title, rec.first_name, rec.last_name]
    .filter(Boolean)
    .join(' ')

  return (
    <div
      className={`rounded-xl border px-3.5 py-2.5 transition ${
        isChild
          ? 'border-slate-200 bg-white hover:border-blue-300'
          : rec.familyRole === 'Head' || memberCount > 0
            ? 'border-blue-200 bg-blue-50/40 hover:border-blue-300'
            : 'border-slate-200 bg-slate-50/50 hover:border-slate-300'
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-1">
          <div className="flex items-center gap-2">
            {!isChild && memberCount > 0 && (
              <button
                type="button"
                onClick={onToggleExpand}
                className="flex h-5 w-5 items-center justify-center rounded border border-blue-200 bg-white text-blue-700 hover:bg-blue-50"
                title={isExpanded ? 'Collapse family members' : 'Expand family members'}
              >
                {isExpanded ? (
                  <ChevronDown className="h-3.5 w-3.5" />
                ) : (
                  <ChevronRight className="h-3.5 w-3.5" />
                )}
              </button>
            )}
            {isChild ? (
              <User className="h-3.5 w-3.5 shrink-0 text-emerald-600" />
            ) : (
              <FileText className="h-3.5 w-3.5 shrink-0 text-blue-600" />
            )}
            {rec.passport_photo && (
              <img
                src={rec.passport_photo}
                alt={fullName || 'Passport photo'}
                className="h-7 w-6 shrink-0 rounded border border-slate-200 object-cover"
              />
            )}
            <span className="text-xs font-bold text-slate-900">
              #{index + 1} {fullName || 'Unnamed'}
            </span>
            {(rec.familyRole === 'Head' || (!isChild && memberCount > 0)) && (
              <span className="rounded-full bg-blue-100 px-2 py-0.5 text-[10px] font-bold text-blue-800">
                Head{memberCount > 0 ? ` (${memberCount})` : ''}
              </span>
            )}
            {rec.familyRole === 'Member' && (
              <span
                className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                  rec.familyMatched
                    ? 'bg-emerald-100 text-emerald-800'
                    : 'bg-amber-100 text-amber-800'
                }`}
                title={rec.familyMatchReason || ''}
              >
                Member
              </span>
            )}
            {!rec.familyRole && memberCount === 0 && (
              <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-600">
                Standalone
              </span>
            )}
            {rec.company_name && (
              <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-700">
                {rec.company_name}
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-slate-600">
            <span>
              <strong className="font-semibold text-slate-800">
                {rec.passport_number || '—'}
              </strong>
            </span>
            <span>DOB: {rec.date_of_birth || '—'}</span>
            <span>Exp: {rec.expiry_date || '—'}</span>
            <span>{rec.nationality || '—'}</span>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1">
          <button
            type="button"
            onClick={() => setShowHistory((v) => !v)}
            className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-medium transition ${
              showHistory
                ? 'border-blue-300 bg-blue-50 text-blue-700'
                : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-100'
            }`}
            title="View customer travel history"
          >
            <Plane className="h-3 w-3" />
            <span>Travel ({travelHistory.length})</span>
          </button>
          <button
            type="button"
            onClick={() => setShowVisaHistory((v) => !v)}
            className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-medium transition ${
              showVisaHistory
                ? 'border-indigo-300 bg-indigo-50 text-indigo-700'
                : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-100'
            }`}
            title="View customer visa history"
          >
            <FileBadge2 className="h-3 w-3" />
            <span>Visa ({visaHistory.length})</span>
          </button>
          <button
            type="button"
            onClick={() => setShowDetails((v) => !v)}
            className="rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-600 hover:bg-slate-100"
          >
            {showDetails ? 'Hide' : 'Details'}
          </button>
          <button
            type="button"
            onClick={() => onCopyOne(rec, index)}
            className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100"
            title="Copy Passenger Details"
          >
            {copiedId === rec.id ? (
              <>
                <Check className="h-3 w-3 text-emerald-600" />
                <span className="text-emerald-700">Copied</span>
              </>
            ) : (
              <>
                <Copy className="h-3 w-3" />
                <span>Copy</span>
              </>
            )}
          </button>
          <button
            type="button"
            onClick={() => onEditRecord(rec)}
            className="rounded-md p-1 text-slate-500 hover:bg-white hover:text-blue-600"
            title="Edit record"
          >
            <Edit3 className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => onDeleteRecord(rec.id)}
            className="rounded-md p-1 text-slate-500 hover:bg-white hover:text-red-600"
            title="Remove record"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {showHistory && (
        <div className="mt-2.5 rounded-lg border border-blue-100 bg-blue-50/40 p-2.5 text-[11px]">
          <div className="mb-2 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <p className="font-bold text-blue-900">
              Travel History ({filteredTravelHistory.length}
              {historySearch.trim() || historyDateStr ? ` of ${travelHistory.length}` : ''})
            </p>

            {travelHistory.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5">
                <div className="relative">
                  <Search className="pointer-events-none absolute left-2 top-1/2 h-3 w-3 -translate-y-1/2 text-slate-400" />
                  <input
                    type="text"
                    value={historySearch}
                    onChange={(e) => setHistorySearch(e.target.value)}
                    placeholder="Search route, flight, PNR, date..."
                    className="w-44 rounded-md border border-blue-200 bg-white py-1 pl-6 pr-6 text-[11px] text-slate-800 placeholder-slate-400 focus:border-blue-500 focus:outline-none"
                  />
                  {historySearch && (
                    <button
                      type="button"
                      onClick={() => setHistorySearch('')}
                      className="absolute right-1.5 top-1/2 -translate-y-1/2 rounded p-0.5 text-slate-400 hover:text-slate-600"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  )}
                </div>

                <div className="inline-flex items-center gap-1 rounded-md border border-blue-200 bg-white px-2 py-0.5">
                  <input
                    type="date"
                    value={historyDateIso}
                    onChange={(e) => setHistoryDateIso(e.target.value)}
                    title="Filter by travel or return date"
                    className="bg-transparent text-[11px] font-medium text-slate-700 focus:outline-none"
                  />
                  {historyDateIso && (
                    <button
                      type="button"
                      onClick={() => setHistoryDateIso('')}
                      className="rounded p-0.5 text-slate-400 hover:text-slate-600"
                      title="Clear date filter"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  )}
                </div>

                <select
                  value={historySort}
                  onChange={(e) => setHistorySort(e.target.value)}
                  className="rounded-md border border-blue-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 focus:border-blue-500 focus:outline-none"
                >
                  <option value="date_desc">Sort: Newest First</option>
                  <option value="date_asc">Sort: Oldest First</option>
                  <option value="route_asc">Sort: Route (A–Z)</option>
                  <option value="issue_asc">Sort: Issue From (A–Z)</option>
                </select>
              </div>
            )}
          </div>

          {travelHistory.length === 0 ? (
            <p className="text-slate-500">No travel schedules recorded for this customer.</p>
          ) : filteredTravelHistory.length === 0 ? (
            <p className="text-slate-500">No travel history matches "{historySearch}".</p>
          ) : (
            <div className="space-y-1.5">
              {filteredTravelHistory.map((ev) => {
                const route =
                  ev.travel_from && ev.travel_to
                    ? `${ev.travel_from} → ${ev.travel_to}`
                    : ev.destination || ev.travel_to || ev.travel_from || '—'
                return (
                  <div
                    key={ev.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-blue-100 bg-white px-2.5 py-1.5"
                  >
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold text-slate-900">{route}</span>
                      {ev.flight_number && (
                        <span className="rounded bg-blue-50 px-1.5 py-0.5 font-mono text-[10px] font-bold text-blue-800">
                          {ev.flight_number}
                        </span>
                      )}
                      {ev.pnr && (
                        <span className="font-mono text-[10px] text-slate-600">
                          PNR: {ev.pnr}
                        </span>
                      )}
                      {ev.issue_from && (
                        <span className="rounded-full bg-indigo-50 px-2 py-0.5 text-[10px] font-semibold text-indigo-700">
                          {ev.issue_from}
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-2 font-medium text-slate-700">
                      <span>
                        {ev.travel_date}
                        {ev.departure_time ? ` (${ev.departure_time}${ev.arrival_time ? `–${ev.arrival_time}` : ''})` : ''}
                        {ev.return_date ? ` • Return: ${ev.return_date}` : ''}
                      </span>
                      {onViewTravel && (
                        <button
                          type="button"
                          onClick={() => onViewTravel(ev)}
                          className="rounded border border-blue-200 bg-blue-50 px-2 py-0.5 text-[10px] font-semibold text-blue-700 hover:bg-blue-100"
                        >
                          View →
                        </button>
                      )}
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </div>
      )}

      {showVisaHistory && (
        <div className="mt-2.5 rounded-lg border border-indigo-100 bg-indigo-50/40 p-2.5 text-[11px]">
          <div className="mb-2 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <p className="font-bold text-indigo-900">
              Visa History ({filteredVisaHistory.length}
              {visaSearch.trim() ? ` of ${visaHistory.length}` : ''})
            </p>
            {visaHistory.length > 0 && (
              <div className="relative">
                <Search className="pointer-events-none absolute left-2 top-1/2 h-3 w-3 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  value={visaSearch}
                  onChange={(e) => setVisaSearch(e.target.value)}
                  placeholder="Search country, type, status..."
                  className="w-48 rounded-md border border-indigo-200 bg-white py-1 pl-6 pr-6 text-[11px] text-slate-800 placeholder-slate-400 focus:border-indigo-500 focus:outline-none"
                />
                {visaSearch && (
                  <button
                    type="button"
                    onClick={() => setVisaSearch('')}
                    className="absolute right-1.5 top-1/2 -translate-y-1/2 rounded p-0.5 text-slate-400 hover:text-slate-600"
                  >
                    <X className="h-3 w-3" />
                  </button>
                )}
              </div>
            )}
          </div>

          {visaHistory.length === 0 ? (
            <p className="text-slate-500">No visa records found for this customer.</p>
          ) : filteredVisaHistory.length === 0 ? (
            <p className="text-slate-500">No visa records match &ldquo;{visaSearch}&rdquo;.</p>
          ) : (
            <div className="space-y-1.5">
              {filteredVisaHistory.map((v) => {
                const badgeTone =
                  v.status === 'Approved' || v.status === 'Document ready to collect'
                    ? 'bg-emerald-100 text-emerald-800'
                    : v.status === 'Rejected'
                      ? 'bg-red-100 text-red-700'
                      : v.status === 'In review' || v.status === 'In applied' || v.status === 'In progress'
                        ? 'bg-amber-100 text-amber-800'
                        : 'bg-blue-100 text-blue-800'
                return (
                  <div
                    key={v.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-indigo-100 bg-white px-2.5 py-1.5"
                  >
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold text-slate-900">{v.country || '—'}</span>
                      <span className="text-slate-600">{v.visa_type || '—'}</span>
                      {v.visa_number && (
                        <span className="font-mono text-[10px] text-slate-500">
                          {v.visa_number}
                        </span>
                      )}
                      <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${badgeTone}`}>
                        {v.status}
                      </span>
                    </div>
                    <div className="flex items-center gap-2 text-[11px] font-medium text-slate-600">
                      <span>
                        {v.issue_date ? `Issued: ${v.issue_date}` : ''}
                        {v.issue_date && v.expiry_date ? ' • ' : ''}
                        {v.expiry_date ? `Exp: ${v.expiry_date}` : ''}
                        {!v.issue_date && !v.expiry_date && v.notes ? v.notes : ''}
                      </span>
                      {onViewVisa && (
                        <button
                          type="button"
                          onClick={() => onViewVisa(v)}
                          className="shrink-0 rounded border border-indigo-200 bg-indigo-50 px-2 py-0.5 text-[10px] font-semibold text-indigo-700 hover:bg-indigo-100"
                        >
                          View →
                        </button>
                      )}
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </div>
      )}

      {showDetails && (
        <dl className="mt-2.5 grid grid-cols-2 gap-x-4 gap-y-1.5 border-t border-slate-200/70 pt-2 text-[11px] sm:grid-cols-5">
          {MAIN_FIELD_LABELS.map(([key, label]) => (
            <div key={key}>
              <dt className="text-slate-400">{label}</dt>
              <dd className="truncate font-semibold text-slate-800">
                {rec[key] || '—'}
              </dd>
            </div>
          ))}
          <div>
            <dt className="text-slate-400">Company Name</dt>
            <dd className="truncate font-semibold text-slate-800">
              {rec.company_name || '—'}
            </dd>
          </div>
          <div>
            <dt className="text-slate-400">Phone Number</dt>
            <dd className="truncate font-semibold text-slate-800">
              {rec.phone_number || '—'}
            </dd>
          </div>
          <div>
            <dt className="text-slate-400">Email Address</dt>
            <dd className="truncate font-semibold text-slate-800">
              {rec.email_address || '—'}
            </dd>
          </div>
          <div className="sm:col-span-2">
            <dt className="text-slate-400">Address</dt>
            <dd className="font-semibold text-slate-800">
              {rec.address || '—'}
            </dd>
          </div>
        </dl>
      )}
    </div>
  )
}

export default function ExportSection({
  records,
  travelEvents = [],
  visaRecords = [],
  isDownloading,
  copiedId,
  onCopyOne,
  onCopyAllMain,
  onDownloadExcel,
  onScanNew,
  onEditRecord,
  onDeleteRecord,
  onClearAll,
  onViewTravel,
  onViewVisa,
}) {
  const [searchQuery, setSearchQuery] = useState('')
  const [roleFilter, setRoleFilter] = useState('ALL') // ALL | Head | Member | Standalone
  const [nationalityFilter, setNationalityFilter] = useState('ALL')
  const [collapsedHeads, setCollapsedHeads] = useState({})

  const hasRecords = Array.isArray(records) && records.length > 0

  const nationalities = useMemo(() => {
    const set = new Set()
    for (const r of records || []) {
      if (r.nationality) set.add(r.nationality)
    }
    return Array.from(set).sort()
  }, [records])

  const filteredRecords = useMemo(() => {
    return (records || []).filter((rec) => {
      if (!matchesSearch(rec, searchQuery)) return false
      if (roleFilter === 'Head' && rec.familyRole !== 'Head') return false
      if (roleFilter === 'Member' && rec.familyRole !== 'Member') return false
      if (roleFilter === 'Standalone' && (rec.familyRole === 'Head' || rec.familyRole === 'Member')) {
        return false
      }
      if (nationalityFilter !== 'ALL' && rec.nationality !== nationalityFilter) {
        return false
      }
      return true
    })
  }, [records, searchQuery, roleFilter, nationalityFilter])

  // Build tree structure: Family Head nodes with nested Members, plus standalone nodes
  const treeNodes = useMemo(() => {
    const byId = new Map((records || []).map((r, idx) => [r.id, { rec: r, idx }]))
    const childrenByHead = new Map()
    const matchedIds = new Set(filteredRecords.map((r) => r.id))

    for (const r of records || []) {
      if (r.familyRole === 'Member' && r.familyHeadId && byId.has(r.familyHeadId)) {
        if (!childrenByHead.has(r.familyHeadId)) {
          childrenByHead.set(r.familyHeadId, [])
        }
        childrenByHead.get(r.familyHeadId).push(r)
      }
    }

    const nodes = []
    const visited = new Set()

    for (let idx = 0; idx < (records || []).length; idx++) {
      const rec = records[idx]
      if (visited.has(rec.id)) continue

      const isAttachedMember =
        rec.familyRole === 'Member' && rec.familyHeadId && byId.has(rec.familyHeadId)
      if (isAttachedMember) continue

      const allMembers = childrenByHead.get(rec.id) || []
      const visibleMembers = allMembers.filter((m) => matchedIds.has(m.id))
      const headMatches = matchedIds.has(rec.id)

      if (headMatches || visibleMembers.length > 0) {
        nodes.push({
          head: rec,
          headIndex: idx,
          members: visibleMembers.map((m) => ({
            rec: m,
            idx: byId.get(m.id).idx,
          })),
        })
      }

      visited.add(rec.id)
      for (const m of allMembers) visited.add(m.id)
    }

    return nodes
  }, [records, filteredRecords])

  const stats = useMemo(() => {
    const heads = (records || []).filter((r) => r.familyRole === 'Head').length
    const members = (records || []).filter((r) => r.familyRole === 'Member').length
    return { heads, members }
  }, [records])

  const isFiltered =
    Boolean(searchQuery.trim()) || roleFilter !== 'ALL' || nationalityFilter !== 'ALL'

  const toggleHead = (id) => {
    setCollapsedHeads((prev) => ({ ...prev, [id]: !prev[id] }))
  }

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
      <div className="flex flex-col justify-between gap-4 border-b border-slate-200 pb-4 lg:flex-row lg:items-center">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600">
            <Users className="h-5 w-5" />
          </div>
          <div>
            <h2 className="text-lg font-bold text-slate-900">
              Customer Data ({records.length})
            </h2>
            <p className="text-xs text-slate-500">
              Family tree view • {stats.heads} Family Head(s) • {stats.members} Member(s) • Excel (.xlsx) export
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {onScanNew && (
            <button
              type="button"
              onClick={onScanNew}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#1d6ce0] px-3.5 py-2 text-xs font-semibold text-white shadow-sm transition hover:bg-blue-700"
            >
              <UploadCloud className="h-3.5 w-3.5" />
              <span>New Customer</span>
            </button>
          )}
          {hasRecords && (
            <button
              type="button"
              onClick={() => onDownloadExcel(filteredRecords)}
              disabled={isDownloading || filteredRecords.length === 0}
              className="inline-flex items-center gap-2 rounded-lg bg-emerald-700 px-4 py-2 text-xs font-semibold text-white shadow-sm transition hover:bg-emerald-800 disabled:opacity-50"
            >
              <FileSpreadsheet className="h-4 w-4" />
              <span>
                {isDownloading
                  ? 'Exporting Excel...'
                  : isFiltered
                    ? `Export Excel (${filteredRecords.length})`
                    : 'Export Excel (.xlsx)'}
              </span>
            </button>
          )}
        </div>
      </div>

      {/* Search & Filter Bar */}
      {hasRecords && (
        <div className="mt-4 flex flex-col gap-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3 sm:flex-row sm:items-center">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search by name, passport number, nationality, country, DOB..."
              className="w-full rounded-lg border border-slate-300 bg-white py-2 pl-9 pr-8 text-xs text-slate-900 placeholder-slate-400 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-100"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-0.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
                title="Clear search"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600">
              <Filter className="h-3.5 w-3.5 text-slate-400" />
              <select
                value={roleFilter}
                onChange={(e) => setRoleFilter(e.target.value)}
                className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 focus:border-blue-500 focus:outline-none"
              >
                <option value="ALL">All Roles</option>
                <option value="Head">Family Heads</option>
                <option value="Member">Family Members</option>
                <option value="Standalone">Standalone</option>
              </select>
            </div>

            <select
              value={nationalityFilter}
              onChange={(e) => setNationalityFilter(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 focus:border-blue-500 focus:outline-none"
            >
              <option value="ALL">All Nationalities</option>
              {nationalities.map((nat) => (
                <option key={nat} value={nat}>
                  {nat}
                </option>
              ))}
            </select>

            {isFiltered && (
              <button
                type="button"
                onClick={() => {
                  setSearchQuery('')
                  setRoleFilter('ALL')
                  setNationalityFilter('ALL')
                }}
                className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-100"
              >
                Reset Filters
              </button>
            )}
          </div>
        </div>
      )}

      {!hasRecords ? (
        <div className="mt-5 flex flex-col items-center justify-center rounded-xl border border-dashed border-slate-200 bg-slate-50/60 px-6 py-10 text-center">
          <FileText className="mb-2.5 h-8 w-8 text-slate-300" />
          <p className="text-sm font-semibold text-slate-700">
            No customer data yet
          </p>
          <p className="mt-1 text-xs text-slate-500">
            Upload a passport above, click{' '}
            <span className="font-semibold text-slate-700">Verify</span>, and then{' '}
            <span className="font-semibold text-slate-700">Confirm &amp; Continue</span>{' '}
            to save customer details here.
          </p>
        </div>
      ) : treeNodes.length === 0 ? (
        <div className="mt-5 flex flex-col items-center justify-center rounded-xl border border-dashed border-slate-200 bg-slate-50/60 px-6 py-10 text-center">
          <Search className="mb-2.5 h-7 w-7 text-slate-300" />
          <p className="text-sm font-semibold text-slate-700">
            No matching passenger records
          </p>
          <p className="mt-1 text-xs text-slate-500">
            Try adjusting your search text or role/nationality filters.
          </p>
        </div>
      ) : (
        <div className="mt-5 space-y-4">
          {treeNodes.map(({ head, headIndex, members }) => {
            const isExpanded = !collapsedHeads[head.id]
            return (
              <div key={head.id} className="space-y-2.5">
                <RecordCard
                  rec={head}
                  index={headIndex}
                  memberCount={members.length}
                  isExpanded={isExpanded}
                  onToggleExpand={() => toggleHead(head.id)}
                  travelHistory={getCustomerTravelHistory(head, travelEvents)}
                  visaHistory={getCustomerVisaHistory(head, visaRecords)}
                  onViewTravel={onViewTravel}
                  onViewVisa={onViewVisa}
                  copiedId={copiedId}
                  onCopyOne={onCopyOne}
                  onEditRecord={onEditRecord}
                  onDeleteRecord={onDeleteRecord}
                />

                {members.length > 0 && isExpanded && (
                  <div className="ml-4 space-y-2.5 border-l-2 border-blue-200 pl-4 sm:ml-6 sm:pl-6">
                    {members.map(({ rec: memberRec, idx: memberIdx }) => (
                      <div key={memberRec.id} className="relative">
                        <span
                          aria-hidden="true"
                          className="absolute -left-4 top-6 h-0.5 w-4 bg-blue-200 sm:-left-6 sm:w-6"
                        />
                        <RecordCard
                          rec={memberRec}
                          index={memberIdx}
                          isChild
                          travelHistory={getCustomerTravelHistory(memberRec, travelEvents)}
                          visaHistory={getCustomerVisaHistory(memberRec, visaRecords)}
                          onViewTravel={onViewTravel}
                          onViewVisa={onViewVisa}
                          copiedId={copiedId}
                          onCopyOne={onCopyOne}
                          onEditRecord={onEditRecord}
                          onDeleteRecord={onDeleteRecord}
                        />
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )
          })}
        </div>
      )}
    </section>
  )
}

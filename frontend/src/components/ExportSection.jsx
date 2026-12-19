import { Fragment, useMemo, useState } from 'react'
import {
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  Download,
  Edit3,
  FileBadge2,
  FileSpreadsheet,
  FileText,
  Filter,
  Plane,
  Plus,
  Search,
  Trash2,
  UploadCloud,
  User,
  Users,
  X,
} from 'lucide-react'

const HEAD_ROLES = new Set(['Head', 'Grandfather', 'Grandmother', 'Father', 'Mother'])
const MEMBER_ROLES = new Set(['Member', 'Son', 'Daughter', 'Spouse', 'Husband', 'Daughter / Spouse'])

function parseDobMs(dob) {
  const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec((dob || '').trim())
  if (!m) return null
  const d = new Date(Number(m[3]), Number(m[2]) - 1, Number(m[1]))
  return Number.isNaN(d.getTime()) ? null : d.getTime()
}

function getMemberRelationLabel(rec, allRecords = []) {
  const rawRole = (rec?.familyRole || '').trim()
  if (rawRole && !['Member', 'Head', 'Daughter / Spouse'].includes(rawRole)) {
    return rawRole
  }
  const female = ['MS', 'MRS', 'MISS'].includes((rec?.title || '').trim().toUpperCase())
  const parent = allRecords.find((r) => r.id === rec?.familyHeadId)
  const mDob = parseDobMs(rec?.date_of_birth)
  const pDob = parseDobMs(parent?.date_of_birth)
  if (mDob !== null && pDob !== null) {
    const ageDiffYears = (mDob - pDob) / (1000 * 60 * 60 * 24 * 365.25) // positive => member is younger
    if (ageDiffYears >= 15) return female ? 'Daughter' : 'Son'
    if (ageDiffYears <= -15) return female ? 'Mother' : 'Father'
    return female ? 'Spouse' : 'Husband'
  }
  if (rawRole === 'Daughter / Spouse') return 'Daughter'
  return female ? 'Daughter / Spouse' : 'Son'
}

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

function isRenderableImage(url) {
  if (!url || typeof url !== 'string') return false
  if (isPdfMedia(url)) return false
  return /^data:image\/|^https?:\/\/|^blob:|\.(png|jpe?g|webp|gif|bmp)(\?|$)/i.test(url)
}

function isPdfMedia(url) {
  if (!url || typeof url !== 'string') return false
  return url.startsWith('data:application/pdf') || /\.pdf(\?|$)/i.test(url)
}

function triggerFileDownload(url, filename) {
  if (!url) return
  const a = document.createElement('a')
  a.href = url
  a.download = filename || 'download'
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
}

function readUploadedMedia(file, compressImage = false) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onerror = () => reject(new Error('Failed to read file'))
    reader.onload = () => {
      const dataUrl = typeof reader.result === 'string' ? reader.result : ''
      if (!compressImage || !file.type?.startsWith('image/') || !dataUrl.startsWith('data:image/')) {
        resolve(dataUrl)
        return
      }
      const img = new Image()
      img.onload = () => {
        const maxSide = 900
        const scale = Math.min(1, maxSide / Math.max(img.width || 1, img.height || 1))
        const w = Math.max(1, Math.round(img.width * scale))
        const h = Math.max(1, Math.round(img.height * scale))
        const canvas = document.createElement('canvas')
        canvas.width = w
        canvas.height = h
        const ctx = canvas.getContext('2d')
        if (!ctx) {
          resolve(dataUrl)
          return
        }
        ctx.drawImage(img, 0, 0, w, h)
        resolve(canvas.toDataURL('image/jpeg', 0.84))
      }
      img.onerror = () => resolve(dataUrl)
      img.src = dataUrl
    }
    reader.readAsDataURL(file)
  })
}

function RecordCard({
  rec,
  index,
  isChild = false,
  defaultShowDetails = false,
  memberCount = 0,
  familyRecords = [],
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
  onAttachPassportMedia,
  onLoadRecordMedia,
}) {
  const [showDetails, setShowDetails] = useState(Boolean(defaultShowDetails))
  const [showHistory, setShowHistory] = useState(false)
  const [showVisaHistory, setShowVisaHistory] = useState(false)
  const [visaSearch, setVisaSearch] = useState('')
  const [loadingMedia, setLoadingMedia] = useState(false)
  const [savingKind, setSavingKind] = useState(null) // null | 'photo' | 'passport'
  const savingMedia = savingKind !== null
  const [historySearch, setHistorySearch] = useState('')
  const [historyDateIso, setHistoryDateIso] = useState('')
  const [historySort, setHistorySort] = useState('date_desc') // 'date_desc' | 'date_asc' | 'route_asc' | 'issue_asc'
  const [previewModal, setPreviewModal] = useState(null)
  const [uploadChoiceOpen, setUploadChoiceOpen] = useState(false)

  const personPhotoUrl = rec.passport_photo || rec.photo_url || ''
  const passportPreviewUrl = rec.passport_preview || ''
  const passportFileName =
    rec.passport_doc_name ||
    (passportPreviewUrl.startsWith('data:application/pdf')
      ? `${rec.first_name || 'customer'}-passport.pdf`
      : `${rec.first_name || 'customer'}-passport.jpg`)
  const familyPassportFiles = (familyRecords || [])
    .map((m) => ({
      name:
        m.passport_doc_name ||
        `${[m.first_name, m.last_name].filter(Boolean).join('_') || 'member'}-passport.${
          (m.passport_preview || '').startsWith('data:application/pdf') ? 'pdf' : 'jpg'
        }`,
      url: m.passport_preview || '',
    }))
    .filter((f) => Boolean(f.url))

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
            <span className="text-xs font-bold text-slate-900">
              #{index + 1} {fullName || 'Unnamed'}
            </span>
            {rec.familyRole && !isChild && (
              <span className="rounded-full bg-blue-100 px-2 py-0.5 text-[10px] font-bold text-blue-800">
                Family Head{memberCount > 0 ? ` (${memberCount})` : ''}
              </span>
            )}
            {rec.familyRole && isChild && (
              <span
                className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-800"
                title={rec.familyMatchReason || ''}
              >
                Member
              </span>
            )}
            {rec.company_name && (
              <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-700">
                {rec.company_name}
              </span>
            )}
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1">
          <button
            type="button"
            onClick={() => {
              setShowDetails((v) => {
                if (v) {
                  setShowHistory(false)
                  setShowVisaHistory(false)
                }
                return !v
              })
            }}
            className="rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-600 hover:bg-slate-100"
          >
            {showDetails ? 'Hide' : 'View'}
          </button>
          <button
            type="button"
            onClick={() => onEditRecord(rec)}
            className="rounded-md p-1 text-slate-500 hover:bg-white hover:text-blue-600"
            title="Edit record"
          >
            <Edit3 className="h-3.5 w-3.5" />
          </button>
          {onDeleteRecord && (
            <button
              type="button"
              onClick={() => onDeleteRecord(rec.id)}
              className="rounded-md p-1 text-slate-500 hover:bg-white hover:text-red-600"
              title="Remove record"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>

      {showDetails && (
        <div className="mt-2.5 flex flex-wrap items-center gap-2 border-t border-slate-200/70 pt-2.5">
          <button
            type="button"
            onClick={() => {
              setShowHistory((v) => !v)
              setShowVisaHistory(false)
            }}
            className={`inline-flex items-center gap-1 rounded-md border px-2.5 py-1 text-[11px] font-medium transition ${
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
            onClick={() => {
              setShowVisaHistory((v) => !v)
              setShowHistory(false)
            }}
            className={`inline-flex items-center gap-1 rounded-md border px-2.5 py-1 text-[11px] font-medium transition ${
              showVisaHistory
                ? 'border-indigo-300 bg-indigo-50 text-indigo-700'
                : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-100'
            }`}
            title="View customer visa history"
          >
            <FileBadge2 className="h-3 w-3" />
            <span>Visa ({visaHistory.length})</span>
          </button>
        </div>
      )}

      {showDetails && showHistory && (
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

      {showDetails && showVisaHistory && (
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
                  v.status === 'Approved' || v.status === 'Ready for Collection' || v.status === 'Document ready to collect'
                    ? 'bg-emerald-100 text-emerald-800'
                    : v.status === 'Rejected'
                      ? 'bg-red-100 text-red-700'
                      : v.status === 'In Review' || v.status === 'Submitted' || v.status === 'Processing in Embassy' || v.status === 'In review' || v.status === 'In applied' || v.status === 'In progress'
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

      {showDetails && !showHistory && !showVisaHistory && (
        <dl className="mt-2.5 grid grid-cols-2 gap-x-4 gap-y-1.5 pt-1 text-[11px] sm:grid-cols-5">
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

      {showDetails && (
        <div className="mt-3 flex flex-wrap items-center justify-end gap-2 border-t border-slate-100 pt-2.5">
          {onAttachPassportMedia && (
            <button
              type="button"
              onClick={() => setUploadChoiceOpen(true)}
              className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100"
              title="Upload Person Photo or Passport"
            >
              <UploadCloud className="h-3 w-3" />
              <span>Upload</span>
            </button>
          )}
          <button
            type="button"
            onClick={async () => {
              const fname = rec.photo_name || `${rec.first_name || 'customer'}-photo.png`
              setPreviewModal({
                kind: 'photo',
                url: personPhotoUrl,
                title: `${fullName || 'Customer'} — Person Photo`,
                filename: fname,
              })
              if (!personPhotoUrl && onLoadRecordMedia) {
                setLoadingMedia(true)
                try {
                  const media = await onLoadRecordMedia(rec.id)
                  if (media?.passport_photo) {
                    setPreviewModal((m) => (m ? { ...m, url: media.passport_photo } : m))
                  }
                } finally {
                  setLoadingMedia(false)
                }
              }
            }}
            className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-medium text-[#2474E5] hover:bg-blue-50"
            title="Preview & Download Photo"
          >
            <Download className="h-3 w-3" />
            <span>Photo</span>
          </button>
          <button
            type="button"
            onClick={async () => {
              setPreviewModal({
                kind: 'passport',
                url: passportPreviewUrl,
                title: `${fullName || 'Customer'} — Passport`,
                filename: passportFileName,
              })
              if (!passportPreviewUrl && onLoadRecordMedia) {
                setLoadingMedia(true)
                try {
                  const media = await onLoadRecordMedia(rec.id)
                  if (media?.passport_preview) {
                    const resolvedName =
                      rec.passport_doc_name ||
                      (media.passport_preview.startsWith('data:application/pdf')
                        ? `${rec.first_name || 'customer'}-passport.pdf`
                        : `${rec.first_name || 'customer'}-passport.jpg`)
                    setPreviewModal((m) =>
                      m ? { ...m, url: media.passport_preview, filename: resolvedName } : m
                    )
                  }
                } finally {
                  setLoadingMedia(false)
                }
              }
            }}
            className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-medium text-[#2474E5] hover:bg-blue-50"
            title="Preview & Download Passport"
          >
            <Download className="h-3 w-3" />
            <span>Passport</span>
          </button>
          <button
            type="button"
            onClick={() => onCopyOne(rec, index)}
            className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100"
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
        </div>
      )}

      {uploadChoiceOpen && onAttachPassportMedia && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
          onClick={() => !savingMedia && setUploadChoiceOpen(false)}
        >
          <div
            className="w-full max-w-sm rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-3 flex items-center justify-between border-b border-slate-100 pb-2.5">
              <h4 className="text-sm font-bold text-slate-900">
                Upload for {fullName || 'Customer'}
              </h4>
              <button
                type="button"
                disabled={savingMedia}
                onClick={() => setUploadChoiceOpen(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="mb-3 text-xs text-slate-500">
              Choose whether to upload a Person Photo or a Passport document:
            </p>
            <div className="grid grid-cols-2 gap-2.5">
              <label className="flex cursor-pointer flex-col items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50/70 p-3 text-center transition hover:border-blue-300 hover:bg-blue-50/60">
                <User className="h-5 w-5 text-[#2474E5]" />
                <span className="text-xs font-semibold text-slate-800">
                  {savingKind === 'photo' ? 'Saving...' : personPhotoUrl ? 'Person Photo ✓' : 'Person Photo'}
                </span>
                <input
                  type="file"
                  accept="*/*"
                  disabled={savingMedia}
                  className="hidden"
                  onChange={async (e) => {
                    const file = e.target.files?.[0]
                    if (!file) return
                    setSavingKind('photo')
                    try {
                      const dataUrl = await readUploadedMedia(file, true)
                      if (dataUrl) {
                        await onAttachPassportMedia(rec.id, dataUrl, 'photo', file.name || '')
                      }
                    } finally {
                      setSavingKind(null)
                      e.target.value = ''
                    }
                  }}
                />
              </label>

              <label className="flex cursor-pointer flex-col items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50/70 p-3 text-center transition hover:border-blue-300 hover:bg-blue-50/60">
                <FileText className="h-5 w-5 text-[#2474E5]" />
                <span className="text-xs font-semibold text-slate-800">
                  {savingKind === 'passport' ? 'Saving...' : passportPreviewUrl ? 'Passport ✓' : 'Passport'}
                </span>
                <input
                  type="file"
                  accept="*/*"
                  disabled={savingMedia}
                  className="hidden"
                  onChange={async (e) => {
                    const file = e.target.files?.[0]
                    if (!file) return
                    setSavingKind('passport')
                    try {
                      const dataUrl = await readUploadedMedia(file, false)
                      if (dataUrl) {
                        await onAttachPassportMedia(rec.id, dataUrl, 'passport', file.name || '')
                        setUploadChoiceOpen(false)
                      }
                    } finally {
                      setSavingKind(null)
                      e.target.value = ''
                    }
                  }}
                />
              </label>
            </div>
          </div>
        </div>
      )}

      {previewModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4"
          onClick={() => setPreviewModal(null)}
        >
          <div
            className="w-full max-w-2xl rounded-2xl border border-slate-200 bg-white p-4 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-3 flex items-center justify-between border-b border-slate-100 pb-2.5">
              <h4 className="text-sm font-bold text-slate-900">{previewModal.title}</h4>
              <div className="flex items-center gap-2">
                {onAttachPassportMedia && (
                  <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50">
                    <UploadCloud className="h-3.5 w-3.5" />
                    <span>
                      {savingMedia
                        ? 'Saving...'
                        : previewModal.url
                          ? 'Change'
                          : previewModal.kind === 'photo'
                            ? 'Upload Photo'
                            : 'Upload Passport'}
                    </span>
                    <input
                      type="file"
                      accept="*/*"
                      disabled={savingMedia}
                      className="hidden"
                      onChange={async (e) => {
                        const file = e.target.files?.[0]
                        if (!file) return
                        setSavingMedia(true)
                        try {
                          const dataUrl = await readUploadedMedia(
                            file,
                            previewModal.kind === 'photo'
                          )
                          if (dataUrl) {
                            await onAttachPassportMedia(
                              rec.id,
                              dataUrl,
                              previewModal.kind || 'passport',
                              file.name || ''
                            )
                            setPreviewModal((m) =>
                              m
                                ? {
                                    ...m,
                                    url: dataUrl,
                                    filename: file.name || m.filename,
                                  }
                                : m
                            )
                          }
                        } finally {
                          setSavingMedia(false)
                          e.target.value = ''
                        }
                      }}
                    />
                  </label>
                )}
                {previewModal.url && (
                  <a
                    href={previewModal.url}
                    download={previewModal.filename}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#2474E5] px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-700"
                  >
                    <Download className="h-3.5 w-3.5" />
                    <span>Download</span>
                  </a>
                )}
                <button
                  type="button"
                  onClick={() => setPreviewModal(null)}
                  className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>
            <div className="flex max-h-[70vh] items-center justify-center overflow-auto rounded-xl bg-slate-50 p-3">
              {loadingMedia ? (
                <div className="py-12 text-center text-xs text-slate-500">
                  Loading preview...
                </div>
              ) : !previewModal.url ? (
                <div className="py-10 text-center text-xs text-slate-500">
                  <FileText className="mx-auto mb-2 h-10 w-10 text-slate-400" />
                  <p className="font-semibold text-slate-700">
                    {previewModal.kind === 'passport'
                      ? 'No passport document attached yet'
                      : 'No person photo attached yet'}
                  </p>
                  <p className="mt-1 text-slate-400">
                    {previewModal.kind === 'photo'
                      ? 'Click “Upload Photo” above to attach and preview it here.'
                      : 'Click “Upload Passport” above to attach and preview it here.'}
                  </p>
                </div>
              ) : isRenderableImage(previewModal.url) ? (
                <img
                  src={previewModal.url}
                  alt={previewModal.title}
                  className="max-h-[65vh] rounded-lg object-contain shadow-sm"
                />
              ) : isPdfMedia(previewModal.url) ? (
                <iframe
                  src={previewModal.url}
                  title={previewModal.title}
                  className="h-[65vh] w-full rounded-lg border border-slate-200 bg-white"
                />
              ) : (
                <div className="py-10 text-center text-xs text-slate-600">
                  <FileText className="mx-auto mb-2 h-10 w-10 text-[#2474E5]" />
                  <p className="font-semibold">{previewModal.filename}</p>
                  <p className="mt-1 text-slate-400">
                    Click Download above to save this document.
                  </p>
                </div>
              )}
            </div>
          </div>
        </div>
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
  onAttachPassportMedia,
  onLoadRecordMedia,
  onAddFamilyMember,
}) {
  const [searchQuery, setSearchQuery] = useState('')
  const [roleFilter, setRoleFilter] = useState('ALL') // ALL | Head | Member | Standalone
  const [nationalityFilter, setNationalityFilter] = useState('ALL')
  const [expandedFamilyHeadId, setExpandedFamilyHeadId] = useState(null)
  const [expandedCustomerId, setExpandedCustomerId] = useState(null)
  const [nameSortDir, setNameSortDir] = useState(null) // null | 'asc' | 'desc'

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
      const isAttached = Boolean(rec.familyHeadId && rec.familyHeadId !== rec.id)
      if (roleFilter === 'Head' && (isAttached || !HEAD_ROLES.has(rec.familyRole))) return false
      if (roleFilter === 'Member' && !isAttached && !MEMBER_ROLES.has(rec.familyRole)) return false
      if (roleFilter === 'Standalone' && (isAttached || rec.familyRole)) {
        return false
      }
      if (nationalityFilter !== 'ALL' && rec.nationality !== nationalityFilter) {
        return false
      }
      return true
    })
  }, [records, searchQuery, roleFilter, nationalityFilter])

  // Build multi-level parental tree: Grandfather -> Father -> Son / Daughter / Spouse
  const treeNodes = useMemo(() => {
    const byId = new Map((records || []).map((r, idx) => [r.id, { rec: r, idx }]))
    const childrenByParent = new Map()
    const matchedIds = new Set(filteredRecords.map((r) => r.id))

    for (const r of records || []) {
      const parentId = r.familyHeadId
      if (parentId && parentId !== r.id && byId.has(parentId)) {
        if (!childrenByParent.has(parentId)) {
          childrenByParent.set(parentId, [])
        }
        childrenByParent.get(parentId).push(r)
      }
    }

    const collectVisibleBranch = (nodeRec, depth, visited) => {
      if (visited.has(nodeRec.id)) return []
      visited.add(nodeRec.id)
      const kids = childrenByParent.get(nodeRec.id) || []
      const childRows = []
      for (const k of kids) {
        childRows.push(...collectVisibleBranch(k, depth + 1, visited))
      }
      if (!matchedIds.has(nodeRec.id) && childRows.length === 0) {
        return []
      }
      return [
        { rec: nodeRec, idx: byId.get(nodeRec.id).idx, depth },
        ...childRows,
      ]
    }

    const nodes = []
    const visited = new Set()

    for (let idx = 0; idx < (records || []).length; idx++) {
      const rec = records[idx]
      if (visited.has(rec.id)) continue

      const isAttachedChild =
        rec.familyHeadId && rec.familyHeadId !== rec.id && byId.has(rec.familyHeadId)
      if (isAttachedChild) continue

      const branchRows = collectVisibleBranch(rec, 0, visited)
      if (branchRows.length > 0) {
        nodes.push({
          head: rec,
          headIndex: idx,
          branchRows,
        })
      }
    }

    return nodes
  }, [records, filteredRecords])

  const stats = useMemo(() => {
    const heads = (records || []).filter((r) => HEAD_ROLES.has(r.familyRole)).length
    const members = (records || []).filter(
      (r) => MEMBER_ROLES.has(r.familyRole) || (r.familyHeadId && r.familyHeadId !== r.id)
    ).length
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
              Customers
            </h2>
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
      )}

      {!hasRecords ? (
        <div className="mt-5 flex flex-col items-center justify-center rounded-xl border border-dashed border-slate-200 bg-slate-50/60 px-6 py-10 text-center">
          <FileText className="mb-2.5 h-8 w-8 text-slate-300" />
          <p className="text-sm font-semibold text-slate-700">
            No customers yet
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
        <div className="mt-4 overflow-x-auto rounded-lg border border-slate-200 bg-white">
          <table className="w-full min-w-[640px] border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-[#F7F8FA] text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                <th className="px-4 py-2.5">
                  <button
                    type="button"
                    onClick={() =>
                      setNameSortDir((prev) =>
                        prev === null ? 'asc' : prev === 'asc' ? 'desc' : null
                      )
                    }
                    className="inline-flex items-center gap-1 font-semibold uppercase text-slate-500 hover:text-slate-800"
                  >
                    <span>NAME</span>
                    <span className="text-[10px]">
                      {nameSortDir === 'asc' ? '▲' : nameSortDir === 'desc' ? '▼' : '↕'}
                    </span>
                  </button>
                </th>
                <th className="border-l border-slate-200 px-4 py-2.5">COMPANY NAME</th>
                <th className="px-4 py-2.5">EMAIL</th>
                <th className="px-4 py-2.5">PHONE</th>
                <th className="px-4 py-2.5 text-right">ACTIONS</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {(() => {
                const flatRows = isFiltered
                  ? filteredRecords.map((rec) => ({
                      rec,
                      idx: (records || []).findIndex((r) => r.id === rec.id),
                      isMember: Boolean(rec.familyHeadId && rec.familyHeadId !== rec.id),
                      depth: 0,
                    }))
                  : treeNodes.flatMap(({ head, branchRows }) =>
                      branchRows
                        .filter((row) => row.depth === 0 || expandedFamilyHeadId === head.id)
                        .map((row) => ({
                          rec: row.rec,
                          idx: row.idx,
                          isMember: row.depth > 0,
                          depth: row.depth,
                        }))
                    )
                const sortedRows =
                  nameSortDir === null
                    ? flatRows
                    : [...flatRows].sort((a, b) => {
                        const na = [a.rec.title, a.rec.first_name, a.rec.last_name]
                          .filter(Boolean)
                          .join(' ')
                          .toLowerCase()
                        const nb = [b.rec.title, b.rec.first_name, b.rec.last_name]
                          .filter(Boolean)
                          .join(' ')
                          .toLowerCase()
                        return nameSortDir === 'asc'
                          ? na.localeCompare(nb)
                          : nb.localeCompare(na)
                      })

                return sortedRows.map(({ rec, isMember, depth = 0 }, rowIdx) => {
                  const fullName =
                    [rec.title, rec.first_name, rec.last_name].filter(Boolean).join(' ') ||
                    'Unnamed Passenger'
                  const isRowOpen = expandedCustomerId === rec.id
                  const isHeadExpanded = depth === 0 && expandedFamilyHeadId === rec.id
                  const handleToggleRow = () => {
                    if (depth === 0) {
                      if (isHeadExpanded || isRowOpen) {
                        setExpandedFamilyHeadId(null)
                        setExpandedCustomerId((curr) => (curr === rec.id ? null : curr))
                      } else {
                        setExpandedFamilyHeadId(rec.id)
                        setExpandedCustomerId(rec.id)
                      }
                    } else {
                      setExpandedCustomerId((curr) => (curr === rec.id ? null : rec.id))
                    }
                  }
                  return (
                    <Fragment key={rec.id}>
                      <tr className="transition hover:bg-slate-50/80">
                        <td className="px-4 py-3">
                          <div
                            className="flex flex-wrap items-center gap-2"
                            style={{ paddingLeft: `${depth * 20}px` }}
                          >
                            {depth > 0 && (
                              <span className="font-mono text-xs text-slate-400">└─</span>
                            )}
                            <button
                              type="button"
                              onClick={handleToggleRow}
                              className="text-left font-medium text-[#2474E5] hover:underline"
                            >
                              {fullName}
                            </button>
                            {rec.familyRole && (
                              <span
                                className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                                  depth === 0
                                    ? 'bg-blue-100 text-blue-800'
                                    : 'bg-emerald-100 text-emerald-800'
                                }`}
                              >
                                {depth === 0
                                  ? 'Family Head'
                                  : `Member • ${getMemberRelationLabel(rec, records)}`}
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="px-4 py-3 text-slate-700">
                          {rec.company_name || '—'}
                        </td>
                        <td className="px-4 py-3 text-slate-700">
                          {rec.email_address || '—'}
                        </td>
                        <td className="px-4 py-3 text-slate-700">
                          {rec.phone_number || '—'}
                        </td>
                        <td className="px-4 py-3">
                          <div className="flex items-center justify-end gap-1.5">
                            {onAddFamilyMember && (depth === 0 || HEAD_ROLES.has(rec.familyRole)) && (
                              <button
                                type="button"
                                onClick={() => onAddFamilyMember(rec)}
                                className="inline-flex items-center gap-1 rounded-md border border-blue-200 bg-blue-50 px-2 py-1 text-[11px] font-semibold text-[#2474E5] hover:bg-blue-100"
                                title="Add Family Member under this Family Head"
                              >
                                <Plus className="h-3 w-3" />
                                <span>Add</span>
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={handleToggleRow}
                              className="rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-600 hover:bg-slate-100"
                            >
                              {isRowOpen || isHeadExpanded ? 'Hide' : 'View'}
                            </button>
                            <button
                              type="button"
                              onClick={() => onEditRecord(rec)}
                              className="rounded-md p-1 text-slate-500 hover:bg-slate-100 hover:text-blue-600"
                              title="Edit record"
                            >
                              <Edit3 className="h-3.5 w-3.5" />
                            </button>
                            {onDeleteRecord && (
                              <button
                                type="button"
                                onClick={() => onDeleteRecord(rec.id)}
                                className="rounded-md p-1 text-slate-500 hover:bg-slate-100 hover:text-red-600"
                                title="Remove record"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                      {isRowOpen && (
                        <tr>
                          <td colSpan={5} className="bg-slate-50/70 px-4 py-3">
                            <RecordCard
                              rec={rec}
                              index={rowIdx}
                              isChild={isMember}
                              familyRecords={(() => {
                                if (isMember) return []
                                const branchIds = new Set([rec.id])
                                let added = true
                                while (added) {
                                  added = false
                                  for (const r of records || []) {
                                    if (!branchIds.has(r.id) && r.familyHeadId && branchIds.has(r.familyHeadId)) {
                                      branchIds.add(r.id)
                                      added = true
                                    }
                                  }
                                }
                                return (records || []).filter((r) => branchIds.has(r.id))
                              })()}
                              defaultShowDetails
                              isExpanded
                              travelHistory={getCustomerTravelHistory(rec, travelEvents)}
                              visaHistory={getCustomerVisaHistory(rec, visaRecords)}
                              onViewTravel={onViewTravel}
                              onViewVisa={onViewVisa}
                              copiedId={copiedId}
                              onCopyOne={onCopyOne}
                              onEditRecord={onEditRecord}
                              onDeleteRecord={onDeleteRecord}
                              onAttachPassportMedia={onAttachPassportMedia}
                              onLoadRecordMedia={onLoadRecordMedia}
                            />
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  )
                })
              })()}
            </tbody>
          </table>
        </div>
      )}
    </section>
  )
}

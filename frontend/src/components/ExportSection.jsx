import { Fragment, useEffect, useMemo, useState } from 'react'
import {
  ArrowLeft,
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
  Hotel,
  MoreVertical,
  Plane,
  Plus,
  Search,
  Trash2,
  UploadCloud,
  User,
  Users,
  X,
} from 'lucide-react'
import DocumentViewer from './DocumentViewer'
import { apiFetch } from '../lib/supabase'

const HEAD_ROLES = new Set(['Head', 'Grandfather', 'Grandmother', 'Father', 'Mother'])
const MEMBER_ROLES = new Set(['Member', 'Son', 'Daughter', 'Spouse', 'Husband', 'Daughter / Spouse'])

function maskEmail(email) {
  const s = (email || '').trim()
  if (!s) return '—'
  const [local, domain] = s.split('@')
  if (!domain) return `${s.slice(0, 2)}***`
  return `${local.slice(0, 2)}***@${domain}`
}

function maskPhone(phone) {
  const s = (phone || '').trim()
  if (!s) return '—'
  if (s.length <= 4) return '••••'
  return `${'•'.repeat(Math.max(4, s.length - 4))}${s.slice(-4)}`
}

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

function _matchesCustomerInEvent(member, ev) {
  if (!member || !ev) return false
  if (member.id && ev.client_id && member.id === ev.client_id) return true
  const pp = (member.passport_number || '').trim().toUpperCase()
  const evPp = (ev.passport_number || '').trim().toUpperCase()
  if (pp && evPp && pp === evPp) return true
  const fn = (member.first_name || '').trim().toLowerCase()
  const ln = (member.last_name || '').trim().toLowerCase()
  if (!fn) return false
  const namesToCheck = [
    ev.passenger_name || '',
    ev.client_name || '',
    ...(Array.isArray(ev.passengers) ? ev.passengers : []),
  ]
  return namesToCheck.some((raw) => {
    const lower = String(raw || '').toLowerCase()
    return ln ? lower.includes(fn) && lower.includes(ln) : lower.includes(fn)
  })
}

function getCustomerTravelHistory(rec, travelEvents = [], allRecords = []) {
  const familyMembers = [rec]
  if (rec?.id && Array.isArray(allRecords)) {
    for (const m of allRecords) {
      if (m.id !== rec.id && m.familyHeadId === rec.id) {
        familyMembers.push(m)
      }
    }
  }
  return (travelEvents || []).filter((ev) =>
    familyMembers.some((member) => _matchesCustomerInEvent(member, ev))
  )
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

function getCustomerHotelHistory(rec, hotelEvents = []) {
  const fn = (rec.first_name || '').trim().toLowerCase()
  const ln = (rec.last_name || '').trim().toLowerCase()
  return (hotelEvents || []).filter((h) => {
    const hName = (h.passenger_name || '').toLowerCase()
    if (fn && ln) return hName.includes(fn) && hName.includes(ln)
    if (fn) return hName.includes(fn)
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

async function autoAlignPassportFile(file) {
  try {
    const formData = new FormData()
    formData.append('file', file)
    formData.append('page_index', '0')
    formData.append('rotation', '0')
    formData.append('auto_orient', 'true')
    formData.append('enhance', 'true')
    formData.append('scan_all_pages', 'false')
    const resp = await apiFetch('/api/scan', {
      method: 'POST',
      body: formData,
    })
    if (resp.ok) {
      const data = await resp.json()
      const aligned = data?.results?.[0]?.preview_url
      if (aligned && !aligned.startsWith('blob:')) {
        return aligned
      }
    }
  } catch {
    // Fall back to raw file read if scan alignment is unavailable
  }
  return readUploadedMedia(file, false)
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
  hotelHistory = [],
  onViewTravel,
  onViewVisa,
  onViewHotel,
  copiedId,
  onCopyOne,
  onEditRecord,
  onDeleteRecord,
  onAttachPassportMedia,
  onLoadRecordMedia,
  onAddFamilyMember,
  isSuperAdmin = true,
}) {
  const [showDetails, setShowDetails] = useState(Boolean(defaultShowDetails))
  const [showHistory, setShowHistory] = useState(false)
  const [showVisaHistory, setShowVisaHistory] = useState(false)
  const [showHotelHistory, setShowHotelHistory] = useState(false)
  const [visaSearch, setVisaSearch] = useState('')
  const [loadingMedia, setLoadingMedia] = useState(false)
  const [savingKind, setSavingKind] = useState(null) // null | 'photo' | 'passport'
  const savingMedia = savingKind !== null
  const [historySearch, setHistorySearch] = useState('')
  const [historyDateIso, setHistoryDateIso] = useState('')
  const [historySort, setHistorySort] = useState('date_desc') // 'date_desc' | 'date_asc' | 'route_asc' | 'issue_asc'
  const [previewModal, setPreviewModal] = useState(null)
  const [uploadChoiceOpen, setUploadChoiceOpen] = useState(false)
  const [cardMenuOpen, setCardMenuOpen] = useState(false)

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
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 flex-1 items-center gap-2">
          <div className="flex min-w-0 items-center gap-2">
            {!isChild && memberCount > 0 && (
              <button
                type="button"
                onClick={onToggleExpand}
                className="flex h-5 w-5 shrink-0 items-center justify-center rounded border border-blue-200 bg-white text-blue-700 hover:bg-blue-50"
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
            <span className="truncate text-xs font-bold text-slate-900" title={`#${index + 1} ${fullName || 'Unnamed'}`}>
              #{index + 1} {fullName || 'Unnamed'}
            </span>
            {rec.company_name && (
              <span className="shrink-0 rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-700">
                {rec.company_name}
              </span>
            )}
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          <div className="relative">
            <button
              type="button"
              onClick={() => setCardMenuOpen((o) => !o)}
              className="rounded-md border border-slate-200 bg-white p-1 text-slate-600 hover:bg-slate-100"
              title="Actions"
              aria-label="Actions"
            >
              <MoreVertical className="h-4 w-4" />
            </button>
            {cardMenuOpen && (
              <div className="absolute right-0 top-full z-30 mt-1 w-44 rounded-lg border border-slate-200 bg-white py-1 shadow-lg">
                <button
                  type="button"
                  onClick={() => {
                    setCardMenuOpen(false)
                    setShowHistory((v) => !v)
                    setShowVisaHistory(false)
                    setShowHotelHistory(false)
                  }}
                  className={`flex w-full items-center gap-2 px-3 py-1.5 text-left text-xs font-medium hover:bg-slate-50 ${
                    showHistory ? 'bg-blue-50 text-blue-700' : 'text-slate-700'
                  }`}
                >
                  <Plane className="h-3.5 w-3.5 text-[#2474E5]" />
                  <span>Travel</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setCardMenuOpen(false)
                    setShowVisaHistory((v) => !v)
                    setShowHistory(false)
                    setShowHotelHistory(false)
                  }}
                  className={`flex w-full items-center gap-2 px-3 py-1.5 text-left text-xs font-medium hover:bg-slate-50 ${
                    showVisaHistory ? 'bg-indigo-50 text-indigo-700' : 'text-slate-700'
                  }`}
                >
                  <FileBadge2 className="h-3.5 w-3.5 text-indigo-600" />
                  <span>Visa</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setCardMenuOpen(false)
                    setShowHotelHistory((v) => !v)
                    setShowHistory(false)
                    setShowVisaHistory(false)
                  }}
                  className={`flex w-full items-center gap-2 px-3 py-1.5 text-left text-xs font-medium hover:bg-slate-50 ${
                    showHotelHistory ? 'bg-sky-50 text-sky-700' : 'text-slate-700'
                  }`}
                >
                  <Hotel className="h-3.5 w-3.5 text-sky-600" />
                  <span>Hotel</span>
                </button>
                <div className="my-1 border-t border-slate-100" />
                <button
                  type="button"
                  onClick={() => {
                    setCardMenuOpen(false)
                    onEditRecord(rec)
                  }}
                  className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  <Edit3 className="h-3.5 w-3.5 text-slate-500" />
                  <span>Edit</span>
                </button>
                {onDeleteRecord && (
                  <button
                    type="button"
                    onClick={() => {
                      setCardMenuOpen(false)
                      onDeleteRecord(rec.id)
                    }}
                    className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-xs font-medium text-red-600 hover:bg-red-50"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    <span>Delete</span>
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      </div>

      {showDetails && showHistory && (
        <div className="mt-2.5 rounded-lg border border-blue-100 bg-blue-50/40 p-2.5 text-[11px]">
          <div className="mb-2 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <p className="font-bold text-blue-900">
              Travel History ({filteredTravelHistory.length}
              {historySearch.trim() || historyDateStr ? ` of ${travelHistory.length}` : ''}
              {filteredTravelHistory.length > 0
                ? ` • ${filteredTravelHistory.reduce(
                    (sum, ev) =>
                      sum +
                      Math.max(
                        1,
                        Number(ev.passenger_count) ||
                          (Array.isArray(ev.passengers) && ev.passengers.length > 0
                            ? ev.passengers.length
                            : 1)
                      ),
                    0
                  )} Total Travelers`
                : ''}
              )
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
                const onwardSector =
                  ev.travel_from && ev.travel_to
                    ? `${ev.travel_from} → ${ev.travel_to}`
                    : ev.destination || ev.travel_to || ev.travel_from || '—'
                const onwardTimes = ev.departure_time
                  ? `${ev.departure_time}${ev.arrival_time ? `–${ev.arrival_time}` : ''}`
                  : ''
                const onwardTimingText = [ev.travel_date, onwardTimes].filter(Boolean).join(' • ')

                const hasReturn = Boolean(
                  ev.return_date ||
                    ev.return_from ||
                    ev.return_to ||
                    ev.return_departure_time ||
                    ev.return_arrival_time ||
                    ev.return_flight_number
                )
                const returnSector =
                  ev.return_from && ev.return_to
                    ? `${ev.return_from} → ${ev.return_to}`
                    : ev.travel_to && ev.travel_from
                      ? `${ev.travel_to} → ${ev.travel_from}`
                      : ev.return_to || ev.return_from || '—'
                const returnTimes = ev.return_departure_time
                  ? `${ev.return_departure_time}${ev.return_arrival_time ? `–${ev.return_arrival_time}` : ''}`
                  : ''
                const returnTimingText = [ev.return_date, returnTimes].filter(Boolean).join(' • ')

                return (
                  <div
                    key={ev.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-blue-100 bg-white px-3 py-1.5"
                  >
                    <div className="flex flex-wrap items-center gap-2 text-[11px] leading-snug">
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                          ev.trip_type === 'return_only'
                            ? 'bg-purple-50 text-purple-700'
                            : hasReturn
                              ? 'bg-blue-50 text-blue-700'
                              : 'bg-slate-100 text-slate-700'
                        }`}
                      >
                        {ev.trip_type === 'return_only'
                          ? 'Return'
                          : hasReturn
                            ? 'Round Trip'
                            : 'Onward'}
                      </span>
                      {ev.issue_from && (
                        <span className="rounded-full bg-indigo-50 px-2 py-0.5 text-[10px] font-semibold text-indigo-700">
                          {ev.issue_from}
                        </span>
                      )}
                      {ev.flight_number && (
                        <span className="rounded bg-blue-50 px-1.5 py-0.5 font-mono text-[10px] font-bold text-blue-800">
                          {ev.flight_number}
                          {ev.return_flight_number && ev.return_flight_number !== ev.flight_number
                            ? ` / ${ev.return_flight_number}`
                            : ''}
                        </span>
                      )}
                      {ev.pnr && (
                        <span className="font-mono text-[11px] font-semibold text-slate-800">
                          {ev.pnr}
                          {ev.return_pnr && ev.return_pnr !== ev.pnr ? ` / ${ev.return_pnr}` : ''}
                        </span>
                      )}
                      <span className="font-semibold text-slate-900">
                        {onwardSector}
                        {onwardTimingText ? (
                          <span className="ml-1 font-normal text-slate-600">({onwardTimingText})</span>
                        ) : null}
                      </span>
                      {hasReturn && (
                        <span className="font-semibold text-slate-900">
                          <span className="mr-1.5 text-slate-400">•</span>
                          {returnSector}
                          {returnTimingText ? (
                            <span className="ml-1 font-normal text-slate-600">({returnTimingText})</span>
                          ) : null}
                        </span>
                      )}
                      {(() => {
                        const paxList = Array.isArray(ev.passengers) && ev.passengers.length > 0
                          ? ev.passengers
                          : ev.passenger_name
                            ? [ev.passenger_name]
                            : []
                        const paxTotal = Math.max(1, Number(ev.passenger_count) || paxList.length || 1)
                        return (
                          <span className="inline-flex flex-wrap items-center gap-1 rounded bg-emerald-50 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-800">
                            <span>Pax: {paxTotal}</span>
                            {paxList.length > 0 && (
                              <span className="font-normal text-emerald-700">
                                ({paxList.join(', ')})
                              </span>
                            )}
                          </span>
                        )
                      })()}
                    </div>
                    {onViewTravel && (
                      <button
                        type="button"
                        onClick={() => onViewTravel(ev)}
                        className="shrink-0 rounded border border-blue-200 bg-blue-50 px-2.5 py-1 text-[10px] font-semibold text-blue-700 hover:bg-blue-100"
                      >
                        View →
                      </button>
                    )}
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
                      : v.status === 'Pending' || v.status === 'Submitted to Embassy and Under Processing' || v.status === 'In Review' || v.status === 'Submitted' || v.status === 'Processing in Embassy' || v.status === 'In review' || v.status === 'In applied' || v.status === 'In progress'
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

      {showHotelHistory && (
        <div className="mt-2.5 space-y-2 rounded-lg border border-sky-100 bg-sky-50/40 p-2.5 text-xs">
          <div className="flex items-center justify-between gap-2">
            <span className="font-bold text-sky-900">
              Hotel Records ({hotelHistory.length})
            </span>
            {onViewHotel && (
              <button
                type="button"
                onClick={() => onViewHotel()}
                className="rounded border border-sky-200 bg-white px-2 py-0.5 text-[10px] font-semibold text-sky-700 hover:bg-sky-50"
              >
                Open Hotel →
              </button>
            )}
          </div>
          {hotelHistory.length === 0 ? (
            <p className="text-slate-500">No hotel records found for this customer.</p>
          ) : (
            <div className="space-y-1.5">
              {hotelHistory.map((h) => (
                <div
                  key={h.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-sky-100 bg-white px-2.5 py-1.5"
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold text-slate-900">{h.hotel_name || '—'}</span>
                    {(h.confirmation_no || h.booking_ref) && (
                      <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-slate-700">
                        {h.confirmation_no || h.booking_ref}
                      </span>
                    )}
                    {h.room_type && (
                      <span className="text-[11px] text-slate-600">{h.room_type}</span>
                    )}
                  </div>
                  <div className="flex items-center gap-2 text-[11px] font-medium text-slate-600">
                    <span>
                      {h.check_in_date || '—'}
                      {h.check_out_date ? ` → ${h.check_out_date}` : ''}
                    </span>
                    {onViewHotel && (
                      <button
                        type="button"
                        onClick={() => onViewHotel(h)}
                        className="shrink-0 rounded border border-sky-200 bg-sky-50 px-2 py-0.5 text-[10px] font-semibold text-sky-700 hover:bg-sky-100"
                      >
                        View →
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {showDetails && !showHistory && !showVisaHistory && !showHotelHistory && (
        <dl className="mt-2.5 grid grid-cols-2 gap-x-4 gap-y-1.5 pt-1 text-[11px] sm:grid-cols-5">
          {MAIN_FIELD_LABELS.map(([key, label]) => (
            <div key={key}>
              <dt className="text-slate-400">{label}</dt>
              <dd className="truncate font-semibold text-slate-800">
                {rec[key] || '—'}
              </dd>
            </div>
          ))}
        </dl>
      )}

      {showDetails && (
        <div className="mt-3 flex flex-wrap items-center justify-end gap-2 border-t border-slate-100 pt-2.5">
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
                pages: Array.isArray(rec.passport_pages) ? rec.passport_pages : [],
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
          {isSuperAdmin && (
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
          )}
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
                      const dataUrl = await autoAlignPassportFile(file)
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
                          const dataUrl =
                            previewModal.kind === 'photo'
                              ? await readUploadedMedia(file, true)
                              : await autoAlignPassportFile(file)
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
            <div className="rounded-xl bg-slate-50 p-2">
              {loadingMedia ? (
                <div className="py-12 text-center text-xs text-slate-500">
                  Loading preview...
                </div>
              ) : !previewModal.url && !(previewModal.pages && previewModal.pages.length > 0) ? (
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
              ) : (
                <DocumentViewer
                  url={previewModal.url}
                  pages={previewModal.pages || []}
                  title={previewModal.title}
                  filename={previewModal.filename}
                  heightClass="h-[62vh]"
                />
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
  hotelEvents = [],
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
  onViewHotel,
  onAttachPassportMedia,
  onLoadRecordMedia,
  onAddFamilyMember,
  onMoveToFamily,
  isSuperAdmin = true,
  initialSearchQuery = '',
  initialExpandedCustomerId = null,
  searchTriggerKey = 0,
}) {
  const [searchQuery, setSearchQuery] = useState('')
  const [roleFilter, setRoleFilter] = useState('ALL') // ALL | Head | Member | Standalone
  const [nationalityFilter, setNationalityFilter] = useState('ALL')
  const [expandedFamilyHeadId, setExpandedFamilyHeadId] = useState(null)
  const [expandedCustomerId, setExpandedCustomerId] = useState(null)
  const [viewingCustomerId, setViewingCustomerId] = useState(null)
  const [openActionMenu, setOpenActionMenu] = useState(null) // { rec, top, right }
  const [moveTargetRec, setMoveTargetRec] = useState(null)
  const [moveHeadId, setMoveHeadId] = useState('')
  const [moveSearchQuery, setMoveSearchQuery] = useState('')
  const [moveConfirmStep, setMoveConfirmStep] = useState(false)
  const [nameSortDir, setNameSortDir] = useState(null) // null | 'asc' | 'desc'

  const findRootHeadId = (recId) => {
    const byId = new Map((records || []).map((r) => [r.id, r]))
    let curr = byId.get(recId)
    const seen = new Set()
    while (
      curr &&
      curr.familyHeadId &&
      curr.familyHeadId !== curr.id &&
      byId.has(curr.familyHeadId) &&
      !seen.has(curr.id)
    ) {
      seen.add(curr.id)
      curr = byId.get(curr.familyHeadId)
    }
    return curr ? curr.id : recId
  }

  useEffect(() => {
    if (!searchTriggerKey) return
    if (initialSearchQuery) {
      setSearchQuery(initialSearchQuery)
    }
    if (initialExpandedCustomerId) {
      const targetRec = (records || []).find((r) => r.id === initialExpandedCustomerId)
      if (targetRec?.familyHeadId) {
        setExpandedFamilyHeadId(findRootHeadId(targetRec.id))
      } else {
        setExpandedFamilyHeadId(initialExpandedCustomerId)
      }
      setExpandedCustomerId(initialExpandedCustomerId)
      setViewingCustomerId(initialExpandedCustomerId)
    } else {
      setViewingCustomerId(null)
    }
  }, [searchTriggerKey, initialSearchQuery, initialExpandedCustomerId, records])

  const hasRecords = Array.isArray(records) && records.length > 0

  const nationalities = useMemo(() => {
    const set = new Set()
    for (const r of records || []) {
      if (r.nationality) set.add(r.nationality)
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b))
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
        childRows.push(...collectVisibleBranch(k, 1, visited))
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

  useEffect(() => {
    if (searchQuery.trim() && filteredRecords.length >= 1) {
      const alreadyVisible = filteredRecords.some((r) => r.id === expandedCustomerId)
      const target = alreadyVisible
        ? filteredRecords.find((r) => r.id === expandedCustomerId)
        : filteredRecords[0]
      if (target) {
        if (target.familyHeadId) {
          setExpandedFamilyHeadId(findRootHeadId(target.id))
        }
        if (!alreadyVisible) {
          setExpandedCustomerId(target.id)
        }
      }
      if (filteredRecords.length === 1) {
        setViewingCustomerId(filteredRecords[0].id)
      }
    }
  }, [searchQuery, filteredRecords, expandedCustomerId])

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
          {hasRecords && isSuperAdmin && (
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
              onChange={(e) => {
                setSearchQuery(e.target.value)
                if (viewingCustomerId) setViewingCustomerId(null)
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && filteredRecords.length >= 1) {
                  e.preventDefault()
                  setViewingCustomerId(filteredRecords[0].id)
                }
              }}
              placeholder="Search by name, passport number, nationality, country, DOB..."
              className="w-full rounded-lg border border-slate-300 bg-white py-2 pl-9 pr-8 text-xs text-slate-900 placeholder-slate-400 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-100"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => {
                  setSearchQuery('')
                  setViewingCustomerId(null)
                }}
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

      {(() => {
        const viewingRec = viewingCustomerId
          ? (records || []).find((r) => r.id === viewingCustomerId)
          : null
        if (!viewingRec) return null
        const viewingIdx = (records || []).findIndex((r) => r.id === viewingRec.id)
        const viewingIsMember = Boolean(
          viewingRec.familyHeadId && viewingRec.familyHeadId !== viewingRec.id
        )
        const viewingFamilyRecords = (() => {
          if (viewingIsMember) return []
          const branchIds = new Set([viewingRec.id])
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
        })()
        return (
          <div className="mt-5 max-h-[calc(100vh-290px)] space-y-3 overflow-y-auto pr-1">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => {
                  setViewingCustomerId(null)
                  setSearchQuery('')
                }}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 shadow-2xs transition hover:bg-slate-50"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                <span>Back to All Customers</span>
              </button>
              <span className="text-xs font-medium text-slate-500">
                Showing full details for{' '}
                <strong className="text-slate-800">
                  {[viewingRec.title, viewingRec.first_name, viewingRec.last_name]
                    .filter(Boolean)
                    .join(' ') || 'Customer'}
                </strong>
              </span>
            </div>
            <RecordCard
              rec={viewingRec}
              index={viewingIdx >= 0 ? viewingIdx : 0}
              isChild={viewingIsMember}
              familyRecords={viewingFamilyRecords}
              defaultShowDetails
              isExpanded
              travelHistory={getCustomerTravelHistory(viewingRec, travelEvents, records)}
              visaHistory={getCustomerVisaHistory(viewingRec, visaRecords)}
              hotelHistory={getCustomerHotelHistory(viewingRec, hotelEvents)}
              onViewTravel={onViewTravel}
              onViewVisa={onViewVisa}
              onViewHotel={onViewHotel}
              copiedId={copiedId}
              onCopyOne={onCopyOne}
              onEditRecord={onEditRecord}
              onDeleteRecord={(id) => {
                setViewingCustomerId(null)
                onDeleteRecord(id)
              }}
              onAttachPassportMedia={onAttachPassportMedia}
              onLoadRecordMedia={onLoadRecordMedia}
              onAddFamilyMember={onAddFamilyMember}
              isSuperAdmin={isSuperAdmin}
            />
          </div>
        )
      })()}

      {viewingCustomerId ? null : !hasRecords ? (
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
        <div className="mt-4 max-h-[calc(100vh-290px)] overflow-auto rounded-lg border border-slate-200 bg-white">
          <table className="w-full min-w-[640px] table-fixed border-collapse text-left text-xs">
            <thead className="sticky top-0 z-10 bg-[#F7F8FA]">
              <tr className="border-b border-slate-200 bg-[#F7F8FA] text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                <th className="w-[32%] px-4 py-2.5">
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
                <th className="w-[20%] border-l border-slate-200 px-4 py-2.5">COMPANY NAME</th>
                <th className="w-[22%] border-l border-slate-200 px-4 py-2.5">EMAIL</th>
                <th className="w-[16%] border-l border-slate-200 px-4 py-2.5">PHONE</th>
                <th className="w-[10%] border-l border-slate-200 px-4 py-2.5 text-right">ACTIONS</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {(() => {
                const flatRows = isFiltered
                  ? filteredRecords.map((rec) => ({
                      rec,
                      idx: (records || []).findIndex((r) => r.id === rec.id),
                      isMember: Boolean(rec.familyHeadId && rec.familyHeadId !== rec.id),
                      depth: 0,
                    }))
                  : (() => {
                      const matchedIds = new Set(filteredRecords.map((r) => r.id))
                      return treeNodes.flatMap(({ head, branchRows }) =>
                        branchRows
                          .filter(
                            (row) =>
                              row.depth === 0 ||
                              expandedFamilyHeadId === head.id ||
                              (Boolean(searchQuery.trim()) && matchedIds.has(row.rec.id))
                          )
                          .map((row) => ({
                            rec: row.rec,
                            idx: row.idx,
                            isMember: row.depth > 0,
                            depth: row.depth,
                          }))
                      )
                    })()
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
                  const rowTheme =
                    depth === 0
                      ? isHeadExpanded
                        ? 'border-l-4 border-l-[#2474E5] bg-blue-50/40 hover:bg-blue-50/70'
                        : 'bg-white hover:bg-slate-50/80'
                      : depth === 1
                        ? 'border-l-4 border-l-emerald-400 bg-emerald-50/35 hover:bg-emerald-50/70'
                        : 'border-l-4 border-l-violet-400 bg-violet-50/35 hover:bg-violet-50/70'
                  const nameTheme =
                    depth === 0
                      ? 'font-bold text-[#1D4ED8]'
                      : depth === 1
                        ? 'font-semibold text-emerald-700'
                        : 'font-semibold text-violet-700'
                  const branchColor =
                    depth === 1 ? 'text-emerald-500' : 'text-violet-500'
                  return (
                    <Fragment key={rec.id}>
                      <tr
                        onClick={handleToggleRow}
                        className={`cursor-pointer transition ${rowTheme}`}
                      >
                        <td className="px-4 py-3">
                          <div
                            className="flex flex-wrap items-center gap-2"
                            style={{ paddingLeft: `${depth * 24}px` }}
                          >
                            {depth > 0 && (
                              <span className={`font-mono text-xs font-bold ${branchColor}`}>
                                └─
                              </span>
                            )}
                            <span className={`text-left hover:underline ${nameTheme}`}>
                              {fullName}
                            </span>
                          </div>
                        </td>
                        <td className="border-l border-slate-200 px-4 py-3 text-slate-700">
                          <span className="block truncate">{rec.company_name || '—'}</span>
                        </td>
                        <td className="border-l border-slate-200 px-4 py-3 text-slate-700">
                          <span className="block truncate">
                            {isSuperAdmin ? rec.email_address || '—' : maskEmail(rec.email_address)}
                          </span>
                        </td>
                        <td className="border-l border-slate-200 px-4 py-3 text-slate-700">
                          <span className="block truncate">
                            {isSuperAdmin ? rec.phone_number || '—' : maskPhone(rec.phone_number)}
                          </span>
                        </td>
                        <td className="border-l border-slate-200 px-4 py-3" onClick={(e) => e.stopPropagation()}>
                          <div className="flex items-center justify-end">
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation()
                                const rect = e.currentTarget.getBoundingClientRect()
                                setOpenActionMenu((curr) =>
                                  curr?.rec?.id === rec.id
                                    ? null
                                    : {
                                        rec,
                                        top:
                                          rect.bottom + 170 > window.innerHeight
                                            ? Math.max(8, rect.top - 165)
                                            : rect.bottom + 6,
                                        right: Math.max(8, window.innerWidth - rect.right),
                                      }
                                )
                              }}
                              className={`inline-flex h-8 w-8 items-center justify-center rounded-full border transition ${
                                openActionMenu?.rec?.id === rec.id
                                  ? 'border-blue-200 bg-blue-50 text-[#1d4ed8] shadow-2xs'
                                  : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-100'
                              }`}
                              title="Actions"
                              aria-label="Actions"
                            >
                              <MoreVertical className="h-4 w-4" />
                            </button>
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
                              travelHistory={getCustomerTravelHistory(rec, travelEvents, records)}
                              visaHistory={getCustomerVisaHistory(rec, visaRecords)}
                              hotelHistory={getCustomerHotelHistory(rec, hotelEvents)}
                              onViewTravel={onViewTravel}
                              onViewVisa={onViewVisa}
                              onViewHotel={onViewHotel}
                              copiedId={copiedId}
                              onCopyOne={onCopyOne}
                              onEditRecord={onEditRecord}
                              onDeleteRecord={onDeleteRecord}
                              onAttachPassportMedia={onAttachPassportMedia}
                              onLoadRecordMedia={onLoadRecordMedia}
                              onAddFamilyMember={onAddFamilyMember}
                              isSuperAdmin={isSuperAdmin}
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

      {moveTargetRec && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 p-4"
          onClick={() => setMoveTargetRec(null)}
        >
          <div
            className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-5 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <h4 className="text-sm font-bold text-slate-900">
              Move Under Family Head
            </h4>
            <p className="mt-1 text-xs text-slate-600">
              Search and select the Family Head to move{' '}
              <strong>
                {[moveTargetRec.title, moveTargetRec.first_name, moveTargetRec.last_name]
                  .filter(Boolean)
                  .join(' ')}
              </strong>{' '}
              under:
            </p>

            {!moveConfirmStep ? (
              <>
                <div className="relative mt-3">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                  <input
                    type="text"
                    value={moveSearchQuery}
                    onChange={(e) => setMoveSearchQuery(e.target.value)}
                    placeholder="Search family head by name or passport no..."
                    autoFocus
                    className="w-full rounded-lg border border-slate-300 bg-white py-2 pl-8 pr-3 text-xs text-slate-800 focus:border-[#2474E5] focus:outline-none"
                  />
                </div>

                {moveSearchQuery.trim() ? (
                  <div className="mt-2 max-h-44 overflow-y-auto rounded-lg border border-slate-200 divide-y divide-slate-100">
                    {(() => {
                      const q = moveSearchQuery.trim().toLowerCase()
                      const matches = (records || []).filter((r) => {
                        if (r.id === moveTargetRec.id) return false
                        const isHead =
                          !r.familyHeadId || r.familyHeadId === r.id || r.familyRole === 'Head'
                        if (!isHead) return false
                        const text = [r.title, r.first_name, r.last_name, r.passport_number]
                          .filter(Boolean)
                          .join(' ')
                          .toLowerCase()
                        return text.includes(q)
                      })
                      if (matches.length === 0) {
                        return (
                          <p className="px-3 py-3 text-center text-xs text-slate-400">
                            No matching Family Head found.
                          </p>
                        )
                      }
                      return matches.map((r) => {
                        const label = [r.title, r.first_name, r.last_name]
                          .filter(Boolean)
                          .join(' ')
                        const isSelected = moveHeadId === r.id
                        return (
                          <button
                            key={r.id}
                            type="button"
                            onClick={() => {
                              setMoveHeadId(r.id)
                              setMoveConfirmStep(true)
                            }}
                            className={`flex w-full items-center justify-between px-3 py-2 text-left text-xs transition hover:bg-blue-50 ${
                              isSelected ? 'bg-blue-50 font-semibold text-[#2474E5]' : 'text-slate-700'
                            }`}
                          >
                            <span>{label}</span>
                            {r.passport_number && (
                              <span className="font-mono text-[11px] text-slate-500">
                                {r.passport_number}
                              </span>
                            )}
                          </button>
                        )
                      })
                    })()}
                  </div>
                ) : (
                  <p className="mt-2 text-[11px] text-slate-400">
                    Type a name or passport number above to find a Family Head.
                  </p>
                )}

                <div className="mt-4 flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setMoveHeadId('')
                      setMoveConfirmStep(true)
                    }}
                    className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                  >
                    Make Standalone
                  </button>
                  <button
                    type="button"
                    onClick={() => setMoveTargetRec(null)}
                    className="rounded-lg border border-slate-200 bg-white px-3.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    Cancel
                  </button>
                </div>
              </>
            ) : (
              <>
                <div className="mt-3 rounded-lg border border-blue-200 bg-blue-50/70 p-3 text-xs text-slate-800">
                  {moveHeadId ? (
                    (() => {
                      const targetHead = (records || []).find((r) => r.id === moveHeadId)
                      const headName = targetHead
                        ? [targetHead.title, targetHead.first_name, targetHead.last_name]
                            .filter(Boolean)
                            .join(' ')
                        : 'Selected Family Head'
                      return (
                        <span>
                          Verify move: Place{' '}
                          <strong>
                            {[moveTargetRec.title, moveTargetRec.first_name, moveTargetRec.last_name]
                              .filter(Boolean)
                              .join(' ')}
                          </strong>{' '}
                          under <strong>{headName}</strong>?
                        </span>
                      )
                    })()
                  ) : (
                    <span>
                      Verify move: Make{' '}
                      <strong>
                        {[moveTargetRec.title, moveTargetRec.first_name, moveTargetRec.last_name]
                          .filter(Boolean)
                          .join(' ')}
                      </strong>{' '}
                      a standalone Family Head?
                    </span>
                  )}
                </div>
                <div className="mt-4 flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setMoveConfirmStep(false)}
                    className="rounded-lg border border-slate-200 bg-white px-3.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    Back
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      onMoveToFamily?.(moveTargetRec, moveHeadId)
                      setMoveTargetRec(null)
                      setMoveConfirmStep(false)
                    }}
                    className="inline-flex items-center gap-1 rounded-lg bg-[#2474E5] px-4 py-1.5 text-xs font-semibold text-white hover:bg-blue-700"
                  >
                    <Check className="h-3.5 w-3.5" />
                    <span>Confirm Move</span>
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      )}
      {openActionMenu && (
        <>
          <div
            className="fixed inset-0 z-40"
            onClick={() => setOpenActionMenu(null)}
          />
          <div
            style={{ top: openActionMenu.top, right: openActionMenu.right }}
            className="animate-three-dots-menu fixed z-50 w-48 overflow-hidden rounded-xl border border-slate-200 bg-white py-1 text-xs text-slate-700 shadow-xl"
          >
            {onAddFamilyMember && (
              <button
                type="button"
                onClick={() => {
                  const target = openActionMenu.rec
                  setOpenActionMenu(null)
                  onAddFamilyMember(target)
                }}
                className="flex w-full items-center gap-2.5 px-3.5 py-2 text-left font-medium text-slate-700 transition hover:bg-slate-50"
              >
                <Plus className="h-3.5 w-3.5 text-emerald-600" />
                <span>Add Family Member</span>
              </button>
            )}
            {onMoveToFamily && (
              <button
                type="button"
                onClick={() => {
                  const target = openActionMenu.rec
                  setOpenActionMenu(null)
                  setMoveTargetRec(target)
                  setMoveSearchQuery('')
                  setMoveConfirmStep(false)
                  setMoveHeadId(
                    target.familyHeadId && target.familyHeadId !== target.id
                      ? target.familyHeadId
                      : ''
                  )
                }}
                className="flex w-full items-center gap-2.5 px-3.5 py-2 text-left font-medium text-slate-700 transition hover:bg-slate-50"
              >
                <Users className="h-3.5 w-3.5 text-blue-600" />
                <span>Move Under Family</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                const target = openActionMenu.rec
                setOpenActionMenu(null)
                onEditRecord(target)
              }}
              className="flex w-full items-center gap-2.5 px-3.5 py-2 text-left font-medium text-slate-700 transition hover:bg-slate-50"
            >
              <Edit3 className="h-3.5 w-3.5 text-slate-500" />
              <span>Edit</span>
            </button>
            {onDeleteRecord && (
              <>
                <div className="my-1 border-t border-slate-100" />
                <button
                  type="button"
                  onClick={() => {
                    const target = openActionMenu.rec
                    setOpenActionMenu(null)
                    onDeleteRecord(target.id)
                  }}
                  className="flex w-full items-center gap-2.5 px-3.5 py-2 text-left font-medium text-red-600 transition hover:bg-red-50"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  <span>Delete</span>
                </button>
              </>
            )}
          </div>
        </>
      )}
    </section>
  )
}

import { useMemo, useState } from 'react'
import {
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  Copy,
  Edit3,
  FileBadge2,
  Mail,
  Plus,
  Search,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react'
import DateField from './DateField'
import SearchableSelect from './SearchableSelect'

const VISA_TYPES = ['Tourist', 'Business', 'Work', 'Student', 'Transit', 'Visit', 'Other']
const B2C_STAGES = [
  'Document received',
  'In review',
  'In applied',
  'In progress',
  'Approved',
  'Document ready to collect',
]
const VISA_STATUSES = [...B2C_STAGES, 'Rejected']

const STAGE_PRESET_COMMENTS = {
  'Document received': 'We have received your documents and started checking your visa requirements.',
  'In review': 'Your visa documents are currently under review by our team.',
  'In applied': 'Your visa application has been submitted / applied at the embassy or visa center.',
  'In progress': 'Your visa application is in progress and being processed by the embassy.',
  Approved: 'Great news! Your visa has been approved.',
  'Document ready to collect': 'Your passport and visa documents are ready for collection at Gowithus.',
  Rejected: 'Your visa application was not approved at this time. Please contact Gowithus for next steps.',
}

export default function VisaSection({
  visas = [],
  records = [],
  countries = [],
  initialStatusFilter = 'ALL',
  initialViewingVisa = null,
  onSaveVisa,
  onDeleteVisa,
}) {
  const [showAddForm, setShowAddForm] = useState(false)
  const [editingVisaId, setEditingVisaId] = useState(null)
  const [viewingVisa, setViewingVisa] = useState(initialViewingVisa)
  const [originalStatus, setOriginalStatus] = useState('')
  const [searchQuery, setSearchQuery] = useState('')
  const [statusFilter, setStatusFilter] = useState(initialStatusFilter)

  const [selectedCustomerId, setSelectedCustomerId] = useState('')
  const [customerName, setCustomerName] = useState('')
  const [customerEmail, setCustomerEmail] = useState('')
  const [passportNumber, setPassportNumber] = useState('')
  const [country, setCountry] = useState('')
  const [visaType, setVisaType] = useState('Tourist')
  const [visaNumber, setVisaNumber] = useState('')
  const [issueDate, setIssueDate] = useState('')
  const [expiryDate, setExpiryDate] = useState('')
  const [status, setStatus] = useState('Document received')
  const [notes, setNotes] = useState(STAGE_PRESET_COMMENTS['Document received'])
  const [isVerified, setIsVerified] = useState(false)
  const [copiedUpdate, setCopiedUpdate] = useState(false)

  const filteredVisas = useMemo(() => {
    const q = searchQuery.trim().toLowerCase()
    return (visas || []).filter((v) => {
      if (statusFilter !== 'ALL' && v.status !== statusFilter) return false
      if (!q) return true
      const hay = [
        v.customer_name,
        v.passport_number,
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
  }, [visas, searchQuery, statusFilter])

  const handleCustomerPick = (id) => {
    setSelectedCustomerId(id)
    setIsVerified(false)
    const rec = (records || []).find((r) => r.id === id)
    if (rec) {
      setCustomerName([rec.title, rec.first_name, rec.last_name].filter(Boolean).join(' '))
      setCustomerEmail(rec.email_address || '')
      setPassportNumber(rec.passport_number || '')
    }
  }

  const resetForm = () => {
    setEditingVisaId(null)
    setOriginalStatus('')
    setSelectedCustomerId('')
    setCustomerName('')
    setCustomerEmail('')
    setPassportNumber('')
    setCountry('')
    setVisaType('Tourist')
    setVisaNumber('')
    setIssueDate('')
    setExpiryDate('')
    setStatus('Document received')
    setNotes(STAGE_PRESET_COMMENTS['Document received'])
    setIsVerified(false)
  }

  const startEdit = (v) => {
    setEditingVisaId(v.id)
    setOriginalStatus(v.status || '')
    setSelectedCustomerId('')
    setCustomerName(v.customer_name || '')
    setCustomerEmail(v.customer_email || '')
    setPassportNumber(v.passport_number || '')
    setCountry(v.country || '')
    setVisaType(v.visa_type || 'Tourist')
    setVisaNumber(v.visa_number || '')
    setIssueDate(v.issue_date || '')
    setExpiryDate(v.expiry_date || '')
    setStatus(v.status || 'Document received')
    setNotes(v.notes || '')
    setIsVerified(false)
    setShowAddForm(true)
  }

  const appendStageEntry = (existingHistory, nextStage, noteText = '') => {
    const hist = Array.isArray(existingHistory) ? [...existingHistory] : []
    const last = hist[hist.length - 1]
    const comment = (noteText || '').trim() || STAGE_PRESET_COMMENTS[nextStage] || ''
    if (!last || last.stage !== nextStage) {
      hist.push({
        stage: nextStage,
        timestamp: new Date().toLocaleString(),
        note: comment,
      })
    }
    return hist
  }

  const handleSubmit = (e) => {
    e.preventDefault()
    if (!isVerified || !customerName.trim() || !country.trim()) return
    const existing = editingVisaId
      ? (visas || []).find((item) => item.id === editingVisaId)
      : null
    const nextHistory = appendStageEntry(existing?.stage_history, status, notes.trim())

    const nextRecord = {
      id: editingVisaId || `visa-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      customer_name: customerName.trim(),
      customer_email: customerEmail.trim(),
      passport_number: passportNumber.trim().toUpperCase(),
      country: country.trim(),
      visa_type: visaType,
      visa_number: visaNumber.trim().toUpperCase(),
      issue_date: issueDate.trim(),
      expiry_date: expiryDate.trim(),
      status,
      stage_history: nextHistory,
      notes: notes.trim(),
    }
    const prevStatus = editingVisaId ? originalStatus : ''
    const forceSendEmail = Boolean(editingVisaId)
    onSaveVisa(nextRecord, prevStatus, forceSendEmail)
    resetForm()
    setShowAddForm(false)
  }

  const statusBadgeClass = (s) => {
    if (s === 'Approved' || s === 'Document ready to collect') {
      return 'bg-emerald-100 text-emerald-800'
    }
    if (s === 'Rejected') return 'bg-red-100 text-red-700'
    if (s === 'In review' || s === 'In applied' || s === 'In progress') {
      return 'bg-amber-100 text-amber-800'
    }
    return 'bg-blue-100 text-blue-800'
  }

  if (viewingVisa) {
    const liveVisa = (visas || []).find((item) => item.id === viewingVisa.id) || viewingVisa
    const stageIdx = B2C_STAGES.indexOf(liveVisa.status)
    const nextStage =
      stageIdx >= 0 && stageIdx < B2C_STAGES.length - 1 ? B2C_STAGES[stageIdx + 1] : null
    const historyList =
      Array.isArray(liveVisa.stage_history) && liveVisa.stage_history.length > 0
        ? liveVisa.stage_history
        : [{ stage: liveVisa.status || 'Applied', timestamp: 'Current Stage', note: '' }]

    const handleCopyCustomerMessage = async () => {
      const stageComment =
        (liveVisa.notes || '').trim() || STAGE_PRESET_COMMENTS[liveVisa.status] || ''
      const msg = [
        `Hello ${liveVisa.customer_name},`,
        `Your ${liveVisa.country} (${liveVisa.visa_type}) visa status is now: ${liveVisa.status}.`,
        stageComment,
        `Passport: ${liveVisa.passport_number || '—'}`,
        liveVisa.visa_number ? `Visa No: ${liveVisa.visa_number}` : '',
        liveVisa.expiry_date ? `Expiry: ${liveVisa.expiry_date}` : '',
        `Track Progress: ${B2C_STAGES.map((s, i) => (i <= stageIdx ? `[✓] ${s}` : `[ ] ${s}`)).join(' → ')}`,
      ]
        .filter(Boolean)
        .join('\n')
      try {
        await navigator.clipboard.writeText(msg)
        setCopiedUpdate(true)
        setTimeout(() => setCopiedUpdate(false), 2000)
      } catch {
        // Ignore clipboard errors
      }
    }

    return (
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => setViewingVisa(null)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 shadow-2xs transition hover:bg-slate-50"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>Back to Visa Records</span>
          </button>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleCopyCustomerMessage}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-50"
            >
              {copiedUpdate ? (
                <>
                  <Check className="h-3.5 w-3.5 text-emerald-600" />
                  <span className="text-emerald-700">Copied Customer Update!</span>
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5" />
                  <span>Copy Customer Update</span>
                </>
              )}
            </button>
            <button
              type="button"
              onClick={() => {
                setViewingVisa(null)
                startEdit(liveVisa)
              }}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-50"
            >
              <Edit3 className="h-3.5 w-3.5" />
              <span>Edit</span>
            </button>
            <button
              type="button"
              onClick={() => {
                onDeleteVisa(liveVisa.id)
                setViewingVisa(null)
              }}
              className="inline-flex items-center gap-1.5 rounded-lg border border-red-200 bg-white px-3 py-1.5 text-xs font-semibold text-red-600 transition hover:bg-red-50"
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>Delete</span>
            </button>
          </div>
        </div>

        <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
          <div className="mb-5 flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-4">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600">
                <FileBadge2 className="h-5 w-5" />
              </div>
              <div>
                <h2 className="text-lg font-bold text-slate-900">
                  {liveVisa.customer_name}
                </h2>
                <p className="text-xs text-slate-500">
                  Business-to-Customer Visa Tracking • Passport: {liveVisa.passport_number || '—'}
                  {liveVisa.customer_email ? ` • ${liveVisa.customer_email}` : ''}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <span
                className={`rounded-full px-3 py-1 text-xs font-bold ${statusBadgeClass(
                  liveVisa.status
                )}`}
              >
                {liveVisa.status}
              </span>
            </div>
          </div>

          {/* Business-to-Customer 6-Stage Progress Tracker */}
          <div className="mb-6 rounded-xl border border-indigo-100 bg-indigo-50/30 p-4">
            <p className="mb-3 text-xs font-bold uppercase tracking-wider text-indigo-900">
              Visa Stage Progress (Reviewer → Customer)
            </p>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3 lg:grid-cols-6">
              {B2C_STAGES.map((stage, idx) => {
                const isCompleted =
                  stageIdx > idx || (stageIdx === idx && stage === 'Document ready to collect')
                const isCurrent = stageIdx === idx && stage !== 'Document ready to collect'
                return (
                  <div
                    key={stage}
                    className={`flex items-center gap-2 rounded-lg border px-3 py-2 text-xs font-semibold ${
                      isCompleted
                        ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                        : isCurrent
                          ? 'border-blue-400 bg-blue-50 text-blue-800 ring-1 ring-blue-300'
                          : 'border-slate-200 bg-white text-slate-400'
                    }`}
                  >
                    <CheckCircle2
                      className={`h-4 w-4 shrink-0 ${
                        isCompleted
                          ? 'text-emerald-600'
                          : isCurrent
                            ? 'text-blue-600'
                            : 'text-slate-300'
                      }`}
                    />
                    <span className="truncate">{stage}</span>
                  </div>
                )
              })}
            </div>
          </div>

          <dl className="grid grid-cols-1 gap-4 rounded-xl border border-slate-200 bg-slate-50/50 p-5 text-xs sm:grid-cols-3">
            <div>
              <dt className="text-slate-500">Customer Name</dt>
              <dd className="mt-1 font-semibold text-slate-900">
                {liveVisa.customer_name || '—'}
              </dd>
            </div>
            <div>
              <dt className="text-slate-500">Customer Email</dt>
              <dd className="mt-1 font-semibold text-slate-900">
                {liveVisa.customer_email || '—'}
              </dd>
            </div>
            <div>
              <dt className="text-slate-500">Passport Number</dt>
              <dd className="mt-1 font-mono font-semibold text-slate-900">
                {liveVisa.passport_number || '—'}
              </dd>
            </div>
            <div>
              <dt className="text-slate-500">Visa Country</dt>
              <dd className="mt-1 font-semibold text-slate-900">
                {liveVisa.country || '—'}
              </dd>
            </div>
            <div>
              <dt className="text-slate-500">Visa Type</dt>
              <dd className="mt-1 font-semibold text-slate-900">
                {liveVisa.visa_type || '—'}
              </dd>
            </div>
            <div>
              <dt className="text-slate-500">Visa Number</dt>
              <dd className="mt-1 font-mono font-semibold text-slate-900">
                {liveVisa.visa_number || '—'}
              </dd>
            </div>
            <div>
              <dt className="text-slate-500">Issue Date</dt>
              <dd className="mt-1 font-semibold text-slate-900">
                {liveVisa.issue_date || '—'}
              </dd>
            </div>
            <div>
              <dt className="text-slate-500">Expiry Date</dt>
              <dd className="mt-1 font-semibold text-slate-900">
                {liveVisa.expiry_date || '—'}
              </dd>
            </div>
            <div>
              <dt className="text-slate-500">Customer Notification</dt>
              <dd className="mt-1 font-semibold text-indigo-700">
                {liveVisa.customer_email || '—'}
              </dd>
            </div>
            <div className="sm:col-span-3">
              <dt className="text-slate-500">Notes</dt>
              <dd className="mt-1 font-medium text-slate-800">
                {liveVisa.notes || '—'}
              </dd>
            </div>
          </dl>

          {/* Stage History Timeline */}
          <div className="mt-5 rounded-xl border border-slate-200 bg-white p-4">
            <p className="mb-3 text-xs font-bold uppercase tracking-wider text-slate-600">
              Stage History Log ({historyList.length})
            </p>
            <div className="space-y-2">
              {historyList.map((entry, i) => (
                <div
                  key={`${entry.stage}-${i}`}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-100 bg-slate-50/70 px-3 py-2 text-xs"
                >
                  <div className="flex items-center gap-2">
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold ${statusBadgeClass(
                        entry.stage
                      )}`}
                    >
                      {entry.stage}
                    </span>
                    {entry.note && <span className="text-slate-600">{entry.note}</span>}
                  </div>
                  <span className="text-[11px] font-medium text-slate-500">
                    {entry.timestamp}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </section>
      </div>
    )
  }

  return (
    <div className="space-y-4">
      <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <div className="flex flex-col justify-between gap-4 border-b border-slate-200 pb-4 sm:flex-row sm:items-center">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600">
              <FileBadge2 className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-lg font-bold text-slate-900">
                Visa Records ({visas.length})
              </h2>
              <p className="text-xs text-slate-500">
                Track customer visa applications, approvals, and expiry dates
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                if (showAddForm) {
                  resetForm()
                  setShowAddForm(false)
                } else {
                  resetForm()
                  setShowAddForm(true)
                }
              }}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#1d6ce0] px-3.5 py-2 text-xs font-semibold text-white shadow-sm transition hover:bg-blue-700"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>{showAddForm ? 'Close Form' : 'Add Visa'}</span>
            </button>
          </div>
        </div>

        {showAddForm && (
          <form
            onSubmit={handleSubmit}
            className="mt-4 rounded-xl border border-indigo-200 bg-indigo-50/30 p-5"
          >
            <h3 className="mb-3 text-sm font-bold text-slate-900">
              {editingVisaId ? 'Edit Customer Visa' : 'Add Customer Visa'}
            </h3>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-12">
              <div className="sm:col-span-3">
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Customer Name *
                </label>
                <input
                  type="text"
                  required
                  value={customerName}
                  onChange={(e) => {
                    setCustomerName(e.target.value)
                    setIsVerified(false)
                  }}
                  placeholder="Full name"
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-500 focus:outline-none"
                />
              </div>

              <div className="sm:col-span-3">
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Customer Email
                </label>
                <input
                  type="email"
                  value={customerEmail}
                  onChange={(e) => {
                    setCustomerEmail(e.target.value)
                    setIsVerified(false)
                  }}
                  placeholder="customer@example.com"
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-500 focus:outline-none"
                />
              </div>

              <div className="sm:col-span-3">
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Passport Number
                </label>
                <input
                  type="text"
                  value={passportNumber}
                  onChange={(e) => {
                    setPassportNumber(e.target.value.toUpperCase())
                    setIsVerified(false)
                  }}
                  placeholder="e.g. AM292215"
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-mono text-slate-900 focus:border-blue-500 focus:outline-none"
                />
              </div>

              <div className="sm:col-span-3">
                <SearchableSelect
                  label="Visa Country *"
                  value={country}
                  onChange={(val) => {
                    setCountry(val)
                    setIsVerified(false)
                  }}
                  options={countries}
                  placeholder="Select country"
                />
              </div>

              <div className="sm:col-span-3">
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Visa Type
                </label>
                <select
                  value={visaType}
                  onChange={(e) => {
                    setVisaType(e.target.value)
                    setIsVerified(false)
                  }}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-500 focus:outline-none"
                >
                  {VISA_TYPES.map((t) => (
                    <option key={t} value={t}>
                      {t}
                    </option>
                  ))}
                </select>
              </div>

              <div className="sm:col-span-3">
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Visa Number
                </label>
                <input
                  type="text"
                  value={visaNumber}
                  onChange={(e) => {
                    setVisaNumber(e.target.value.toUpperCase())
                    setIsVerified(false)
                  }}
                  placeholder="Optional"
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-mono text-slate-900 focus:border-blue-500 focus:outline-none"
                />
              </div>

              <div className="sm:col-span-3">
                <DateField
                  label="Issue Date"
                  value={issueDate}
                  onChange={(v) => {
                    setIssueDate(v)
                    setIsVerified(false)
                  }}
                />
              </div>

              <div className="sm:col-span-3">
                <DateField
                  label="Expiry Date"
                  value={expiryDate}
                  onChange={(v) => {
                    setExpiryDate(v)
                    setIsVerified(false)
                  }}
                />
              </div>

              <div className="sm:col-span-3">
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Status
                </label>
                <select
                  value={status}
                  onChange={(e) => {
                    const nextSt = e.target.value
                    setStatus(nextSt)
                    setNotes(STAGE_PRESET_COMMENTS[nextSt] || '')
                    setIsVerified(false)
                  }}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-500 focus:outline-none"
                >
                  {VISA_STATUSES.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
              </div>

              <div className="sm:col-span-5">
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Stage Comment / Email Message
                </label>
                <input
                  type="text"
                  value={notes}
                  onChange={(e) => {
                    setNotes(e.target.value)
                    setIsVerified(false)
                  }}
                  placeholder="Embassy, remarks..."
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-500 focus:outline-none"
                />
              </div>

              <div className="sm:col-span-4">
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Client Ref (From Passport)
                </label>
                <select
                  value={selectedCustomerId}
                  onChange={(e) => handleCustomerPick(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-500 focus:outline-none"
                >
                  <option value="">— Select Client Ref from Passport —</option>
                  {(records || []).map((r) => (
                    <option key={r.id} value={r.id}>
                      {[r.first_name, r.last_name].filter(Boolean).join(' ')} ({r.passport_number || 'No PP'})
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="mt-4 flex flex-wrap items-center justify-end gap-2.5">
              {!isVerified && (
                <span className="mr-auto text-xs font-medium text-amber-700">
                  Ensure the details for verify to save visa record.
                </span>
              )}
              <button
                type="button"
                onClick={() => {
                  resetForm()
                  setShowAddForm(false)
                }}
                className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => setIsVerified((v) => !v)}
                className={`inline-flex items-center gap-1.5 rounded-lg border px-4 py-2 text-xs font-semibold transition ${
                  isVerified
                    ? 'border-emerald-300 bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
                    : 'border-emerald-500 bg-white text-emerald-700 hover:bg-emerald-50'
                }`}
              >
                <ShieldCheck className="h-3.5 w-3.5" />
                <span>{isVerified ? 'Verified' : 'Verify'}</span>
              </button>
              <button
                type="submit"
                disabled={!isVerified}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#1d6ce0] px-4 py-2 text-xs font-semibold text-white transition hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-40"
              >
                {editingVisaId ? (
                  <>
                    <Mail className="h-3.5 w-3.5" />
                    <span>Update Visa &amp; Send Email</span>
                  </>
                ) : (
                  <span>Save Visa</span>
                )}
              </button>
            </div>
          </form>
        )}

        {/* Search & Status Filter */}
        <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="relative flex-1 sm:max-w-sm">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search customer, passport, country, visa no..."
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

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 focus:border-blue-500 focus:outline-none"
          >
            <option value="ALL">All Statuses</option>
            {VISA_STATUSES.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
        </div>

        {filteredVisas.length === 0 ? (
          <div className="mt-5 flex flex-col items-center justify-center rounded-xl border border-dashed border-slate-200 bg-slate-50/60 px-6 py-10 text-center">
            <FileBadge2 className="mb-2 h-7 w-7 text-slate-300" />
            <p className="text-sm font-semibold text-slate-700">
              No visa records found
            </p>
            <p className="mt-1 text-xs text-slate-500">
              Click <strong>Add Visa</strong> above to record a customer visa.
            </p>
          </div>
        ) : (
          <div className="mt-5 overflow-x-auto rounded-xl border border-slate-200">
            <table className="w-full border-collapse text-left text-xs">
              <thead className="bg-slate-50 text-[11px] font-bold uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-2.5">Customer</th>
                  <th className="px-4 py-2.5">Passport No.</th>
                  <th className="px-4 py-2.5">Country</th>
                  <th className="px-4 py-2.5">Type</th>
                  <th className="px-4 py-2.5">Status</th>
                  <th className="px-4 py-2.5 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 bg-white">
                {filteredVisas.map((v) => (
                  <tr key={v.id} className="hover:bg-slate-50/70">
                    <td className="px-4 py-2.5 font-bold text-slate-900">
                      <div>{v.customer_name}</div>
                      {v.notes && (
                        <div className="text-[11px] font-normal text-slate-500">
                          {v.notes}
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-2.5 font-mono font-semibold text-slate-700">
                      {v.passport_number || '—'}
                    </td>
                    <td className="px-4 py-2.5 font-semibold text-slate-800">
                      {v.country || '—'}
                    </td>
                    <td className="px-4 py-2.5 font-semibold text-slate-800">
                      {v.visa_type || '—'}
                    </td>
                    <td className="px-4 py-2.5">
                      <span
                        className={`inline-block rounded-full px-2.5 py-0.5 text-[10px] font-bold ${statusBadgeClass(
                          v.status
                        )}`}
                      >
                        {v.status}
                      </span>
                    </td>
                    <td className="px-4 py-2.5 text-right">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => setViewingVisa(v)}
                          className="rounded-md border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-blue-700 transition hover:border-blue-300 hover:bg-blue-50"
                        >
                          View Details
                        </button>
                        <button
                          type="button"
                          onClick={() => startEdit(v)}
                          className="rounded-md p-1 text-slate-500 hover:bg-slate-100 hover:text-blue-600"
                          title="Edit visa record"
                        >
                          <Edit3 className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onDeleteVisa(v.id)}
                          className="rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-red-600"
                          title="Delete visa record"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  )
}

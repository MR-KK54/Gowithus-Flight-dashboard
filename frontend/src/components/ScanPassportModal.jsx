import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import {
  AlertTriangle,
  ArrowRight,
  Camera,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Contact2,
  FileText,
  Loader2,
  Move,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Trash2,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react'
import DateField from './DateField'
import SearchableSelect, { ConfidenceBadge } from './SearchableSelect'

const TITLE_OPTIONS = ['Mr', 'Mrs', 'Ms', 'Master', 'Other']

export const EMPTY_FIELDS = {
  title: '',
  first_name: '',
  last_name: '',
  date_of_birth: '',
  nationality: '',
  passport_number: '',
  issue_date: '',
  expiry_date: '',
  issue_country: '',
  company_name: '',
  phone_number: '',
  email_address: '',
  address: '',
  passport_photo: '',
}

function resizePassportPhoto(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => {
      const img = new Image()
      img.onload = () => {
        const maxW = 360
        const maxH = 450
        const scale = Math.min(1, maxW / img.width, maxH / img.height)
        const w = Math.max(1, Math.round(img.width * scale))
        const h = Math.max(1, Math.round(img.height * scale))
        const canvas = document.createElement('canvas')
        canvas.width = w
        canvas.height = h
        const ctx = canvas.getContext('2d')
        ctx.drawImage(img, 0, 0, w, h)
        resolve(canvas.toDataURL('image/jpeg', 0.85))
      }
      img.onerror = () => reject(new Error('Invalid image file'))
      img.src = reader.result
    }
    reader.onerror = () => reject(new Error('Failed to read file'))
    reader.readAsDataURL(file)
  })
}

export const EMPTY_ADDITIONAL_FIELDS = {
  gender: '',
  place_of_birth: '',
  place_of_issue: '',
  father_name: '',
  mother_name: '',
  spouse_name: '',
  address: '',
  old_passport_number: '',
  old_passport_issue_date: '',
  old_passport_issue_place: '',
  file_number: '',
}

const GENDER_OPTIONS = ['Male', 'Female', 'Other']
const FAMILY_ROLE_OPTIONS = [
  { value: '', label: 'Standalone (No Family)' },
  { value: 'Head', label: 'Family Head' },
  { value: 'Grandfather', label: 'Grandfather' },
  { value: 'Grandmother', label: 'Grandmother' },
  { value: 'Father', label: 'Father' },
  { value: 'Mother', label: 'Mother' },
  { value: 'Husband', label: 'Husband' },
  { value: 'Spouse', label: 'Spouse' },
  { value: 'Son', label: 'Son' },
  { value: 'Daughter', label: 'Daughter' },
  { value: 'Member', label: 'Member' },
]

export default function ScanPassportModal({
  activeItem,
  countries,
  allRecords = [],
  isProcessing,
  familyHead = null,
  familyMatch = null,
  onFieldChange,
  onToggleVerify,
  onVerifyAll,
  onReset,
  onConfirm,
  onClose,
  onToggleEnhance,
  onSelectPage,
  onRescan,
}) {
  const [zoom, setZoom] = useState(1)
  const [moveTool, setMoveTool] = useState(false)
  const [isPanning, setIsPanning] = useState(false)
  const viewportRef = useRef(null)
  const panStartRef = useRef(null)
  const zoomAnchorRef = useRef(null)
  const photoInputRef = useRef(null)

  useEffect(() => {
    setZoom(1)
    setMoveTool(false)
  }, [activeItem?.id, activeItem?.pageIndex])

  useLayoutEffect(() => {
    const vp = viewportRef.current
    const anchor = zoomAnchorRef.current
    if (!vp || !anchor) return
    vp.scrollLeft = anchor.relX * vp.scrollWidth - anchor.offsetX
    vp.scrollTop = anchor.relY * vp.scrollHeight - anchor.offsetY
    zoomAnchorRef.current = null
  }, [zoom])

  useEffect(() => {
    const vp = viewportRef.current
    if (!vp || !activeItem?.previewUrl) return

    const handleWheel = (e) => {
      e.preventDefault()
      const rect = vp.getBoundingClientRect()
      const offsetX = e.clientX - rect.left
      const offsetY = e.clientY - rect.top
      const relX = vp.scrollWidth > 0 ? (vp.scrollLeft + offsetX) / vp.scrollWidth : 0.5
      const relY = vp.scrollHeight > 0 ? (vp.scrollTop + offsetY) / vp.scrollHeight : 0.5

      const step = e.deltaY < 0 ? 0.25 : -0.25
      setZoom((prev) => {
        const next = Math.max(0.5, Math.min(2.25, Number((prev + step).toFixed(2))))
        if (next !== prev) {
          zoomAnchorRef.current = { relX, relY, offsetX, offsetY }
        }
        return next
      })
    }

    vp.addEventListener('wheel', handleWheel, { passive: false })
    return () => vp.removeEventListener('wheel', handleWheel)
  }, [activeItem?.previewUrl, activeItem?.id])

  if (!activeItem) return null

  const {
    filename,
    previewUrl,
    fields,
    fieldStatus = {},
    verifiedFields = {},
    warnings = [],
    mrzFound,
    overallConfidence,
    pageIndex = 0,
    pageCount = 1,
    enhance = true,
  } = activeItem

  const updateField = (key, val) => {
    onFieldChange(key, val)
  }

  const allFieldKeys = Object.keys(EMPTY_FIELDS)
  const isAllVerified = allFieldKeys.every((k) => Boolean(verifiedFields[k]))

  const handleZoomOut = () => setZoom((z) => Math.max(0.5, Number((z - 0.25).toFixed(2))))
  const handleZoomIn = () => setZoom((z) => Math.min(2.25, Number((z + 0.25).toFixed(2))))
  const handleZoomReset = () => {
    setZoom(1)
    setMoveTool(false)
    if (viewportRef.current) {
      viewportRef.current.scrollLeft = 0
      viewportRef.current.scrollTop = 0
    }
  }

  const canMove = zoom > 1 || moveTool

  const handlePanStart = (e) => {
    if (!canMove || !viewportRef.current) return
    e.preventDefault()
    setIsPanning(true)
    panStartRef.current = {
      x: e.clientX,
      y: e.clientY,
      scrollLeft: viewportRef.current.scrollLeft,
      scrollTop: viewportRef.current.scrollTop,
    }
  }

  const handlePanMove = (e) => {
    if (!isPanning || !panStartRef.current || !viewportRef.current) return
    const dx = e.clientX - panStartRef.current.x
    const dy = e.clientY - panStartRef.current.y
    viewportRef.current.scrollLeft = panStartRef.current.scrollLeft - dx
    viewportRef.current.scrollTop = panStartRef.current.scrollTop - dy
  }

  const handlePanEnd = () => {
    setIsPanning(false)
    panStartRef.current = null
  }

  return (
    <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
      {/* Header matching reference screenshot */}
      <div className="mb-6 flex items-start justify-between gap-4">
        <div className="flex items-center gap-3.5">
          <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600">
            <Contact2 className="h-5 w-5" />
          </div>
          <div>
            <h2 className="text-lg font-bold leading-tight text-slate-900">
              Scan Passport
            </h2>
            <p className="mt-0.5 text-sm text-slate-500">
              Upload to auto-fill passenger details
              {filename ? ` • ${filename}` : ''}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-3">
          {!isProcessing && typeof overallConfidence === 'number' && (
            <div className="hidden items-center gap-1.5 rounded-full border border-slate-200 bg-slate-50 px-3 py-1 text-xs font-medium text-slate-700 sm:flex">
              {mrzFound ? (
                <>
                  <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                  <span>MRZ Verified • {Math.round(overallConfidence * 100)}%</span>
                </>
              ) : (
                <>
                  <AlertTriangle className="h-3.5 w-3.5 text-amber-500" />
                  <span>Visual OCR • {Math.round(overallConfidence * 100)}%</span>
                </>
              )}
            </div>
          )}

          <button
            type="button"
            onClick={onClose}
            className="flex h-9 w-9 items-center justify-center rounded-xl bg-slate-100 text-slate-600 transition hover:bg-slate-200 hover:text-slate-900"
            title="Close scanner"
            aria-label="Close"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Main Split Content */}
      <div className="grid grid-cols-1 gap-7 lg:grid-cols-12">
        {/* Left Section: Soft ice-blue card with zoomable passport preview */}
        <div className="flex flex-col self-start lg:col-span-5">
          <div className="relative flex flex-col items-center justify-between rounded-2xl bg-[#f4f8fc] p-4">
            {previewUrl ? (
              <div
                ref={viewportRef}
                onMouseDown={handlePanStart}
                onMouseMove={handlePanMove}
                onMouseUp={handlePanEnd}
                onMouseLeave={handlePanEnd}
                title={canMove ? 'Drag to move image • Scroll to zoom' : 'Scroll mouse wheel to zoom at cursor'}
                className={`flex h-[560px] w-full select-none rounded-xl bg-slate-100/60 p-2 ${
                  zoom <= 1 ? 'items-center justify-center overflow-hidden' : 'overflow-auto'
                } ${
                  canMove ? (isPanning ? 'cursor-grabbing' : 'cursor-move') : 'cursor-zoom-in'
                }`}
              >
                <img
                  src={previewUrl}
                  alt="Uploaded passport preview"
                  draggable={false}
                  style={{
                    width: zoom > 1 ? `${zoom * 100}%` : 'auto',
                    maxWidth: zoom > 1 ? 'none' : `${Math.round(zoom * 100)}%`,
                    maxHeight: zoom > 1 ? 'none' : `${Math.round(zoom * 100)}%`,
                  }}
                  className="m-auto rounded-xl object-contain shadow-md"
                />
              </div>
            ) : (
              <div className="flex h-[560px] w-full items-center justify-center text-xs text-slate-400">
                No preview available
              </div>
            )}

            {isProcessing && (
              <div className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-3 rounded-2xl bg-white/85 backdrop-blur-xs">
                <Loader2 className="h-8 w-8 animate-spin text-blue-600" />
                <div className="text-center">
                  <p className="text-sm font-semibold text-slate-800">
                    Analyzing Passport Document...
                  </p>
                  <p className="text-xs text-slate-500">
                    Running OCR, MRZ parsing &amp; ICAO 9303 validation
                  </p>
                </div>
              </div>
            )}

            {/* Zoom & Scan Controls (Zoom Only, No Rotation/Crop) */}
            <div className="mt-4 flex flex-wrap items-center justify-center gap-1.5">
              <button
                type="button"
                onClick={handleZoomOut}
                disabled={isProcessing || zoom <= 0.5}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 shadow-2xs hover:bg-slate-50 disabled:opacity-40"
                title="Zoom Out"
              >
                <ZoomOut className="h-3.5 w-3.5" />
                <span>Zoom Out</span>
              </button>
              <button
                type="button"
                onClick={handleZoomReset}
                disabled={isProcessing || zoom === 1}
                className="inline-flex items-center rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 shadow-2xs hover:bg-slate-50 disabled:opacity-60"
                title="Reset Zoom to 100%"
              >
                {Math.round(zoom * 100)}%
              </button>
              <button
                type="button"
                onClick={handleZoomIn}
                disabled={isProcessing || zoom >= 2.25}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 shadow-2xs hover:bg-slate-50 disabled:opacity-40"
                title="Zoom In"
              >
                <ZoomIn className="h-3.5 w-3.5" />
                <span>Zoom In</span>
              </button>
              <button
                type="button"
                onClick={() => setMoveTool((m) => !m)}
                disabled={isProcessing}
                className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-medium shadow-2xs transition disabled:opacity-40 ${
                  canMove
                    ? 'border-blue-300 bg-blue-50 text-blue-700'
                    : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                }`}
                title="Move / Pan Image"
              >
                <Move className="h-3.5 w-3.5" />
                <span>Move</span>
              </button>
              <button
                type="button"
                onClick={onToggleEnhance}
                disabled={isProcessing}
                className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-medium shadow-2xs transition disabled:opacity-50 ${
                  enhance
                    ? 'border-indigo-300 bg-indigo-50 text-indigo-700'
                    : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                }`}
                title="Toggle Scan Enhancement"
              >
                <Sparkles className="h-3.5 w-3.5" />
                <span>Enhance</span>
              </button>
              <button
                type="button"
                onClick={onRescan}
                disabled={isProcessing}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 shadow-2xs hover:bg-slate-50 disabled:opacity-50"
                title="Re-run OCR"
              >
                <RefreshCw className="h-3.5 w-3.5" />
              </button>
              {pageCount > 1 && (
                <div className="ml-1 inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-1.5 py-0.5 text-xs shadow-2xs">
                  <button
                    type="button"
                    disabled={isProcessing || pageIndex <= 0}
                    onClick={() => onSelectPage(pageIndex - 1)}
                    className="rounded p-1 text-slate-600 hover:bg-slate-100 disabled:opacity-40"
                    title="Previous page"
                  >
                    <ChevronLeft className="h-3.5 w-3.5" />
                  </button>
                  <span className="px-1 text-[11px] font-semibold text-slate-700">
                    Page {pageIndex + 1}/{pageCount}
                  </span>
                  <button
                    type="button"
                    disabled={isProcessing || pageIndex >= pageCount - 1}
                    onClick={() => onSelectPage(pageIndex + 1)}
                    className="rounded p-1 text-slate-600 hover:bg-slate-100 disabled:opacity-40"
                    title="Next page"
                  >
                    <ChevronRight className="h-3.5 w-3.5" />
                  </button>
                </div>
              )}
            </div>
          </div>

          {/* Warnings */}
          {warnings.length > 0 && !isProcessing && (
            <div className="mt-3 space-y-1.5 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800">
              {warnings.map((w, idx) => (
                <div key={idx} className="flex items-start gap-2">
                  <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-600" />
                  <span>{w}</span>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Right Section: Exact 9-Field Layout from Reference Screenshot */}
        <div className="flex flex-col justify-between lg:col-span-7">
          <div>
            {familyHead && (
              <div
                className={`mb-4 flex items-center gap-2.5 rounded-xl border px-3.5 py-2.5 text-xs font-medium ${
                  familyMatch?.matched
                    ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                    : 'border-amber-200 bg-amber-50 text-amber-800'
                }`}
              >
                {familyMatch?.matched ? (
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
                ) : (
                  <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600" />
                )}
                <span>
                  <strong>Family Head:</strong> {familyHead.first_name}{' '}
                  {familyHead.last_name} • {familyMatch?.reason}
                </span>
              </div>
            )}
            <div className="grid grid-cols-1 gap-x-4 gap-y-4 sm:grid-cols-12">
            {/* Row 1: Title (2 cols) | First Name (5 cols) | Last Name (5 cols) */}
            <div className="sm:col-span-2">
              <div className="mb-1 flex items-center justify-between gap-1">
                <label className="block text-xs font-semibold text-slate-700">
                  Title
                </label>
                <ConfidenceBadge
                  confidence={fieldStatus.title?.confidence}
                  needsReview={fieldStatus.title?.needs_review}
                  verified={Boolean(verifiedFields.title)}
                  onToggleVerify={() => onToggleVerify('title')}
                />
              </div>
              <select
                value={fields.title}
                onChange={(e) => updateField('title', e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-sm text-slate-900 transition focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-100"
              >
                <option value="">Select</option>
                {TITLE_OPTIONS.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
            </div>

            <div className="sm:col-span-5">
              <div className="mb-1 flex items-center justify-between gap-2">
                <label className="block text-xs font-semibold text-slate-700">
                  First Name
                </label>
                <ConfidenceBadge
                  confidence={fieldStatus.first_name?.confidence}
                  needsReview={fieldStatus.first_name?.needs_review}
                  verified={Boolean(verifiedFields.first_name)}
                  onToggleVerify={() => onToggleVerify('first_name')}
                />
              </div>
              <input
                type="text"
                value={fields.first_name}
                onChange={(e) => updateField('first_name', e.target.value)}
                placeholder="Given name"
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder-slate-400 transition focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-100"
              />
            </div>

            <div className="sm:col-span-5">
              <div className="mb-1 flex items-center justify-between gap-2">
                <label className="block text-xs font-semibold text-slate-700">
                  Last Name
                </label>
                <ConfidenceBadge
                  confidence={fieldStatus.last_name?.confidence}
                  needsReview={fieldStatus.last_name?.needs_review}
                  verified={Boolean(verifiedFields.last_name)}
                  onToggleVerify={() => onToggleVerify('last_name')}
                />
              </div>
              <input
                type="text"
                value={fields.last_name}
                onChange={(e) => updateField('last_name', e.target.value)}
                placeholder="Surname"
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder-slate-400 transition focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-100"
              />
            </div>

            {/* Row 2: Date of Birth (6 cols) | Nationality (6 cols) */}
            <div className="sm:col-span-6">
              <DateField
                label="Date of Birth"
                value={fields.date_of_birth}
                onChange={(val) => updateField('date_of_birth', val)}
                confidence={fieldStatus.date_of_birth?.confidence}
                needsReview={fieldStatus.date_of_birth?.needs_review}
                verified={Boolean(verifiedFields.date_of_birth)}
                onToggleVerify={() => onToggleVerify('date_of_birth')}
              />
            </div>

            <div className="sm:col-span-6">
              <SearchableSelect
                label="Nationality"
                value={fields.nationality}
                onChange={(val) => updateField('nationality', val)}
                options={countries}
                placeholder="Select nationality"
                confidence={fieldStatus.nationality?.confidence}
                needsReview={fieldStatus.nationality?.needs_review}
                verified={Boolean(verifiedFields.nationality)}
                onToggleVerify={() => onToggleVerify('nationality')}
              />
            </div>

            {/* Row 3: Passport Number (Full 12 cols) */}
            <div className="sm:col-span-12">
              <div className="mb-1 flex items-center justify-between gap-2">
                <label className="block text-xs font-semibold text-slate-700">
                  Passport Number
                </label>
                <ConfidenceBadge
                  confidence={fieldStatus.passport_number?.confidence}
                  needsReview={fieldStatus.passport_number?.needs_review}
                  verified={Boolean(verifiedFields.passport_number)}
                  onToggleVerify={() => onToggleVerify('passport_number')}
                />
              </div>
              <input
                type="text"
                value={fields.passport_number}
                onChange={(e) =>
                  updateField('passport_number', e.target.value.toUpperCase())
                }
                placeholder="e.g. Z6671489"
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder-slate-400 transition focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-100"
              />
            </div>

            {/* Row 4: Issue Date (4 cols) | Expiry Date (4 cols) | Issue Country (4 cols) */}
            <div className="sm:col-span-4">
              <DateField
                label="Issue Date"
                value={fields.issue_date}
                onChange={(val) => updateField('issue_date', val)}
                confidence={fieldStatus.issue_date?.confidence}
                needsReview={fieldStatus.issue_date?.needs_review}
                verified={Boolean(verifiedFields.issue_date)}
                onToggleVerify={() => onToggleVerify('issue_date')}
              />
            </div>

            <div className="sm:col-span-4">
              <DateField
                label="Expiry Date"
                value={fields.expiry_date}
                onChange={(val) => updateField('expiry_date', val)}
                confidence={fieldStatus.expiry_date?.confidence}
                needsReview={fieldStatus.expiry_date?.needs_review}
                verified={Boolean(verifiedFields.expiry_date)}
                onToggleVerify={() => onToggleVerify('expiry_date')}
              />
            </div>

            <div className="sm:col-span-4">
              <SearchableSelect
                label="Issue Country"
                value={fields.issue_country}
                onChange={(val) => updateField('issue_country', val)}
                options={countries}
                placeholder="Select country"
                confidence={fieldStatus.issue_country?.confidence}
                needsReview={fieldStatus.issue_country?.needs_review}
                verified={Boolean(verifiedFields.issue_country)}
                onToggleVerify={() => onToggleVerify('issue_country')}
              />
            </div>

            {/* Row 5: Company Name (Optional) */}
            <div className="sm:col-span-12">
              <div className="mb-1 flex items-center justify-between gap-2">
                <label className="block text-xs font-semibold text-slate-700">
                  Company Name <span className="font-normal text-slate-400">(Optional)</span>
                </label>
              </div>
              <input
                type="text"
                value={fields.company_name || ''}
                onChange={(e) => updateField('company_name', e.target.value)}
                placeholder="Enter company name (optional)"
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder-slate-400 transition focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-100"
              />
            </div>

            {/* Row 6: Other Details */}
            <div className="mt-2 border-t border-slate-200 pt-3 sm:col-span-12">
              <p className="text-xs font-bold uppercase tracking-wider text-slate-500">
                Other Details
              </p>
            </div>

            <div className="sm:col-span-6">
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Phone Number <span className="font-normal text-slate-400">(Optional)</span>
              </label>
              <input
                type="tel"
                value={fields.phone_number || ''}
                onChange={(e) => updateField('phone_number', e.target.value)}
                placeholder="e.g. +91 98765 43210"
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder-slate-400 transition focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-100"
              />
            </div>

            <div className="sm:col-span-6">
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Email Address <span className="font-normal text-slate-400">(Optional)</span>
              </label>
              <input
                type="email"
                value={fields.email_address || ''}
                onChange={(e) => updateField('email_address', e.target.value)}
                placeholder="e.g. name@example.com"
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder-slate-400 transition focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-100"
              />
            </div>

              <div className="sm:col-span-6">
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Family Role <span className="font-normal text-slate-400">(Stage)</span>
                </label>
                <select
                  value={fields.familyRole || ''}
                  onChange={(e) => {
                    const nextRole = e.target.value
                    updateField('familyRole', nextRole)
                    if (nextRole === 'Head' || nextRole === '') {
                      updateField('familyHeadId', activeItem.editingRecordId || '')
                      updateField(
                        'familyHeadName',
                        nextRole === 'Head'
                          ? [fields.first_name, fields.last_name].filter(Boolean).join(' ').trim()
                          : ''
                      )
                    }
                  }}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-100"
                >
                  {FAMILY_ROLE_OPTIONS.map((opt) => {
                    const parentName = fields.familyHeadName || ''
                    const showWithParent =
                      parentName &&
                      opt.value &&
                      !['Head', 'Grandfather', 'Grandmother'].includes(opt.value)
                    return (
                      <option key={opt.value || 'none'} value={opt.value}>
                        {showWithParent ? `${opt.label} of ${parentName}` : opt.label}
                      </option>
                    )
                  })}
                </select>
              </div>

              <div className="sm:col-span-6">
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Family Member / Under Whom
                </label>
                <select
                  value={fields.familyHeadId || ''}
                  disabled={fields.familyRole === 'Head' || fields.familyRole === ''}
                  onChange={(e) => {
                    const nextId = e.target.value
                    const chosen = (allRecords || []).find((r) => r.id === nextId)
                    updateField('familyHeadId', nextId)
                    updateField(
                      'familyHeadName',
                      chosen
                        ? [chosen.first_name, chosen.last_name].filter(Boolean).join(' ').trim()
                        : ''
                    )
                    if (nextId && !fields.familyRole) {
                      updateField('familyRole', 'Member')
                    }
                  }}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-100 disabled:bg-slate-50 disabled:text-slate-400"
                >
                  <option value="">— Select Family Member —</option>
                  {(allRecords || [])
                    .filter((r) => r.id !== activeItem.editingRecordId)
                    .map((r) => {
                      const roleLabel = r.familyRole === 'Head' ? 'Family Head' : r.familyRole
                      const fullName = [r.title, r.first_name, r.last_name]
                        .filter(Boolean)
                        .join(' ')
                      return (
                        <option key={r.id} value={r.id}>
                          {roleLabel ? `${roleLabel} — ` : ''}
                          {fullName} {r.passport_number ? `(${r.passport_number})` : ''}
                        </option>
                      )
                    })}
                </select>
              </div>

            <div className="sm:col-span-12">
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Person Photo <span className="font-normal text-slate-400">(Optional)</span>
              </label>
              <input
                ref={photoInputRef}
                type="file"
                accept="*/*"
                onChange={async (e) => {
                  const file = e.target.files?.[0]
                  if (!file) return
                  try {
                    if (file.type && file.type.startsWith('image/')) {
                      try {
                        const dataUrl = await resizePassportPhoto(file)
                        updateField('passport_photo', dataUrl)
                        return
                      } catch {
                        // Fall through to FileReader for non-canvas image formats (e.g. HEIC/TIFF)
                      }
                    }
                    const dataUrl = await new Promise((resolve, reject) => {
                      const reader = new FileReader()
                      reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : '')
                      reader.onerror = () => reject(new Error('Failed to read file'))
                      reader.readAsDataURL(file)
                    })
                    if (dataUrl) {
                      updateField('passport_photo', dataUrl)
                      updateField('photo_name', file.name || 'person-document')
                    }
                  } catch {
                    // Ignore unreadable file
                  } finally {
                    e.target.value = ''
                  }
                }}
                className="hidden"
              />
              <div className="flex items-center gap-3 rounded-lg border border-slate-300 bg-white px-3 py-1.5">
                {fields.passport_photo ? (
                  fields.passport_photo.startsWith('data:image/') ||
                  /\.(png|jpe?g|webp|gif|bmp)(\?|$)/i.test(fields.passport_photo) ? (
                    <img
                      src={fields.passport_photo}
                      alt="Person photo"
                      className="h-10 w-8 shrink-0 rounded border border-slate-200 object-cover"
                    />
                  ) : (
                    <div
                      title={fields.photo_name || 'Uploaded document'}
                      className="flex h-10 w-8 shrink-0 items-center justify-center rounded border border-blue-200 bg-blue-50 text-[#2474E5]"
                    >
                      <FileText className="h-4 w-4" />
                    </div>
                  )
                ) : (
                  <div className="flex h-10 w-8 shrink-0 items-center justify-center rounded border border-dashed border-slate-300 bg-slate-50 text-slate-400">
                    <Camera className="h-4 w-4" />
                  </div>
                )}
                <div className="flex flex-1 flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => photoInputRef.current?.click()}
                    className="rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                  >
                    {fields.passport_photo ? 'Change Photo' : 'Upload Photo'}
                  </button>
                  {fields.passport_photo && (
                    <button
                      type="button"
                      onClick={() => updateField('passport_photo', '')}
                      className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-red-600 hover:bg-red-50"
                    >
                      <Trash2 className="h-3 w-3" />
                      <span>Remove</span>
                    </button>
                  )}
                </div>
              </div>
            </div>

            {/* Row 7: Address */}
            <div className="sm:col-span-12">
              <div className="mb-1 flex items-center justify-between gap-2">
                <label className="block text-xs font-semibold text-slate-700">
                  Address <span className="font-normal text-slate-400">(Optional)</span>
                </label>
                <ConfidenceBadge
                  confidence={fieldStatus.address?.confidence}
                  needsReview={fieldStatus.address?.needs_review}
                  verified={Boolean(verifiedFields.address)}
                  onToggleVerify={() => onToggleVerify('address')}
                />
              </div>
              <textarea
                rows={2}
                value={fields.address || ''}
                onChange={(e) => updateField('address', e.target.value)}
                placeholder="Enter residential address (optional)"
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder-slate-400 transition focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-100"
              />
            </div>
            </div>
          </div>

          {/* Bottom Section: Reset + Verify + Confirm & Continue -> */}
          <div className="mt-5">
            <div className="flex flex-wrap items-center justify-end gap-3">
              {!isAllVerified && (
                <span className="mr-auto text-xs font-medium text-amber-700">
                  Ensure the details for verify to confirmation.
                </span>
              )}
              <button
                type="button"
                onClick={onReset}
                disabled={isProcessing}
                className="rounded-lg border border-slate-200 bg-white px-5 py-2.5 text-sm font-medium text-slate-700 transition hover:bg-slate-50 disabled:opacity-50"
              >
                Reset
              </button>
              <button
                type="button"
                onClick={onVerifyAll}
                disabled={isProcessing}
                className={`inline-flex items-center gap-2 rounded-lg border px-5 py-2.5 text-sm font-semibold transition disabled:opacity-50 ${
                  isAllVerified
                    ? 'border-emerald-300 bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
                    : 'border-emerald-500 bg-white text-emerald-700 hover:bg-emerald-50'
                }`}
              >
                <ShieldCheck className="h-4 w-4" />
                <span>{isAllVerified ? 'Verified' : 'Verify'}</span>
              </button>
              <button
                type="button"
                onClick={onConfirm}
                disabled={isProcessing || !isAllVerified}
                title={
                  !isAllVerified
                    ? 'Click Verify first to confirm all fields'
                    : 'Confirm & Continue'
                }
                className="inline-flex items-center gap-2 rounded-lg bg-[#1d6ce0] px-5 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-40"
              >
                <span>Confirm &amp; Continue</span>
                <ArrowRight className="h-4 w-4" />
              </button>
            </div>
          </div>
        </div>
      </div>
    </section>
  )
}

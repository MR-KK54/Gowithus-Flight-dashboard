import { useRef } from 'react'
import { Calendar } from 'lucide-react'
import { ConfidenceBadge } from './SearchableSelect'

function ddmmyyyyToIso(val) {
  const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec((val || '').trim())
  if (!m) return ''
  return `${m[3]}-${m[2]}-${m[1]}`
}

function isoToDdmmyyyy(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec((iso || '').trim())
  if (!m) return ''
  return `${m[3]}/${m[2]}/${m[1]}`
}

export default function DateField({
  label,
  value,
  onChange,
  needsReview = false,
  confidence,
  verified = false,
  onToggleVerify,
}) {
  const pickerRef = useRef(null)
  const isoVal = ddmmyyyyToIso(value)

  return (
    <div>
      <div className="mb-1 flex items-center justify-between gap-2">
        <label className="block text-xs font-semibold text-slate-700">{label}</label>
        <ConfidenceBadge
          confidence={confidence}
          needsReview={needsReview}
          verified={verified}
          onToggleVerify={onToggleVerify}
        />
      </div>

      <div className="relative flex items-center">
        <input
          type="text"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder="DD/MM/YYYY"
          maxLength={10}
          className={`w-full rounded-lg border py-2 pl-3 pr-9 text-sm text-slate-900 placeholder-slate-400 transition focus:outline-none focus:ring-2 ${
            !verified && needsReview
              ? 'border-amber-300 bg-amber-50/40 focus:border-amber-500 focus:ring-amber-200'
              : 'border-slate-300 bg-white focus:border-blue-500 focus:ring-blue-100'
          }`}
        />
        <button
          type="button"
          onClick={() => {
            if (pickerRef.current?.showPicker) {
              pickerRef.current.showPicker()
            } else {
              pickerRef.current?.click()
            }
          }}
          className="absolute right-2 rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
          title="Pick date"
        >
          <Calendar className="h-4 w-4" />
        </button>
        <input
          ref={pickerRef}
          type="date"
          value={isoVal}
          onChange={(e) => {
            const formatted = isoToDdmmyyyy(e.target.value)
            if (formatted) onChange(formatted)
          }}
          tabIndex={-1}
          className="sr-only"
          aria-hidden="true"
        />
      </div>
    </div>
  )
}

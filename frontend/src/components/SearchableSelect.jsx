import { useEffect, useRef, useState } from 'react'
import { ChevronDown, Search, X } from 'lucide-react'

export default function SearchableSelect({
  label,
  value,
  onChange,
  options,
  placeholder = 'Select country...',
  needsReview = false,
  confidence,
  verified = false,
  onToggleVerify,
}) {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const containerRef = useRef(null)
  const inputRef = useRef(null)

  useEffect(() => {
    function handleClickOutside(e) {
      if (containerRef.current && !containerRef.current.contains(e.target)) {
        setOpen(false)
      }
    }
    document.addEventListener('mousedown', handleClickOutside)
    return () => document.removeEventListener('mousedown', handleClickOutside)
  }, [])

  useEffect(() => {
    if (open && inputRef.current) {
      inputRef.current.focus()
    }
  }, [open])

  const filtered = options.filter((opt) =>
    opt.toLowerCase().includes(query.trim().toLowerCase())
  )

  return (
    <div ref={containerRef} className="relative">
      <div className="mb-1 flex items-center justify-between gap-2">
        <label className="block text-xs font-semibold text-slate-700">{label}</label>
        <ConfidenceBadge
          confidence={confidence}
          needsReview={needsReview}
          verified={verified}
          onToggleVerify={onToggleVerify}
        />
      </div>

      <button
        type="button"
        onClick={() => {
          setOpen((prev) => !prev)
          setQuery('')
        }}
        className={`flex w-full items-center justify-between rounded-lg border px-3 py-2 text-left text-sm transition focus:outline-none focus:ring-2 ${
          !verified && needsReview
            ? 'border-amber-300 bg-amber-50/40 focus:border-amber-500 focus:ring-amber-200'
            : 'border-slate-300 bg-white focus:border-blue-500 focus:ring-blue-100'
        }`}
      >
        <span className={value ? 'truncate text-slate-900' : 'truncate text-slate-400'}>
          {value || placeholder}
        </span>
        <span className="ml-2 flex items-center gap-1 text-slate-400">
          {value && (
            <span
              role="button"
              tabIndex={-1}
              onClick={(e) => {
                e.stopPropagation()
                onChange('')
              }}
              className="rounded p-0.5 hover:bg-slate-100 hover:text-slate-600"
              title="Clear"
            >
              <X className="h-3.5 w-3.5" />
            </span>
          )}
          <ChevronDown className="h-4 w-4" />
        </span>
      </button>

      {open && (
        <div className="absolute z-30 mt-1 w-full rounded-lg border border-slate-200 bg-white shadow-lg">
          <div className="flex items-center border-b border-slate-100 px-2.5 py-2">
            <Search className="mr-2 h-4 w-4 text-slate-400" />
            <input
              ref={inputRef}
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search country..."
              className="w-full text-sm text-slate-800 placeholder-slate-400 focus:outline-none"
            />
          </div>
          <ul className="max-h-52 overflow-y-auto py-1">
            {filtered.length === 0 ? (
              <li className="px-3 py-2 text-xs text-slate-400">No matching country</li>
            ) : (
              filtered.map((opt) => (
                <li key={opt}>
                  <button
                    type="button"
                    onClick={() => {
                      onChange(opt)
                      setOpen(false)
                      setQuery('')
                    }}
                    className={`w-full px-3 py-1.5 text-left text-sm transition hover:bg-blue-50 ${
                      opt === value
                        ? 'bg-blue-50 font-medium text-blue-700'
                        : 'text-slate-700'
                    }`}
                  >
                    {opt}
                  </button>
                </li>
              ))
            )}
          </ul>
        </div>
      )}
    </div>
  )
}

export function ConfidenceBadge({ confidence, needsReview, verified, onToggleVerify }) {
  if (verified) {
    return (
      <button
        type="button"
        onClick={onToggleVerify}
        title="Click to unverify"
        className="inline-flex cursor-pointer items-center gap-1 rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-semibold text-emerald-800 transition hover:bg-emerald-200"
      >
        <span>100% Verified</span>
      </button>
    )
  }

  const hasScore = typeof confidence === 'number' && confidence > 0
  const pct = hasScore ? Math.round(confidence * 100) : 0
  const isUncertain = !hasScore || needsReview

  return (
    <button
      type="button"
      onClick={onToggleVerify}
      title="Click to mark as 100% verified"
      className={`inline-flex cursor-pointer items-center rounded-full px-2 py-0.5 text-[10px] font-semibold transition ${
        isUncertain
          ? 'bg-amber-100 text-amber-800 hover:bg-amber-200'
          : 'bg-slate-100 text-slate-700 hover:bg-emerald-100 hover:text-emerald-800'
      }`}
    >
      {hasScore ? `${pct}% • Verify` : 'Verify'}
    </button>
  )
}

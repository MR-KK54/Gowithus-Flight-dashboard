import { useMemo, useState } from 'react'
import {
  ArrowLeft,
  FileBadge2,
  Search,
  X,
} from 'lucide-react'

import { normalizeVisaStage } from './VisaSection'

const VISA_STAGE_LIST = [
  'Application Received and In Review',
  'Pending',
  'Submitted to Embassy and Under Processing',
  'Approved',
  'Rejected',
]

export default function VisaStageDetailsSection({
  visas = [],
  initialStage = 'Application Received and In Review',
  onBack,
  onOpenVisaRecord,
}) {
  const [selectedStage, setSelectedStage] = useState(normalizeVisaStage(initialStage))
  const [searchQuery, setSearchQuery] = useState('')

  const items = useMemo(() => {
    const q = searchQuery.trim().toLowerCase()
    return (visas || []).filter((v) => {
      if (normalizeVisaStage(v.status) !== selectedStage) return false
      if (!q) return true
      const hay = [
        v.customer_name,
        v.customer_email,
        v.passport_number,
        v.country,
        v.visa_type,
        v.visa_number,
        v.notes,
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase()
      return hay.includes(q)
    })
  }, [visas, selectedStage, searchQuery])

  const badgeTone = (raw) => {
    const s = normalizeVisaStage(raw)
    if (s === 'Approved') {
      return 'bg-emerald-100 text-emerald-800'
    }
    if (s === 'Rejected') return 'bg-red-100 text-red-700'
    if (s === 'Pending' || s === 'Submitted to Embassy and Under Processing') {
      return 'bg-amber-100 text-amber-800'
    }
    return 'bg-blue-100 text-blue-800'
  }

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
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600">
              <FileBadge2 className="h-5 w-5" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-lg font-bold text-slate-900">
                  Visa Stage: {selectedStage} ({items.length})
                </h2>
                <span className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold ${badgeTone(selectedStage)}`}>
                  {selectedStage}
                </span>
              </div>
              <p className="text-xs text-slate-500">
                Customers currently in &ldquo;{selectedStage}&rdquo; stage
              </p>
            </div>
          </div>

          <div className="relative w-full lg:w-72">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search customer, passport, country..."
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

        {/* Stage Switcher Pills */}
        <div className="mt-4 flex flex-wrap gap-1.5">
          {VISA_STAGE_LIST.map((st) => {
            const count = (visas || []).filter((v) => v.status === st).length
            const active = selectedStage === st
            return (
              <button
                key={st}
                type="button"
                onClick={() => setSelectedStage(st)}
                className={`rounded-lg border px-2.5 py-1 text-xs font-semibold transition ${
                  active
                    ? 'border-slate-900 bg-slate-900 text-white'
                    : 'border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100'
                }`}
              >
                {st} ({count})
              </button>
            )
          })}
        </div>

        {items.length === 0 ? (
          <div className="mt-5 flex flex-col items-center justify-center rounded-xl border border-dashed border-slate-200 bg-slate-50/60 px-6 py-10 text-center">
            <FileBadge2 className="mb-2 h-7 w-7 text-slate-300" />
            <p className="text-sm font-semibold text-slate-700">
              No customers in &ldquo;{selectedStage}&rdquo;
            </p>
          </div>
        ) : (
          <div className="mt-5 overflow-x-auto rounded-xl border border-slate-200">
            <table className="w-full min-w-[740px] table-fixed border-collapse text-left text-xs">
              <thead className="bg-slate-50 text-[11px] font-bold uppercase text-slate-500">
                <tr>
                  <th className="w-[18%] px-4 py-2.5">Customer</th>
                  <th className="w-[18%] px-4 py-2.5">Email</th>
                  <th className="w-[12%] px-4 py-2.5">Passport No.</th>
                  <th className="w-[14%] px-4 py-2.5">Country</th>
                  <th className="w-[10%] px-4 py-2.5">Type</th>
                  <th className="w-[18%] px-4 py-2.5">Stage Comment</th>
                  <th className="w-[10%] px-4 py-2.5 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 bg-white">
                {items.map((v) => (
                  <tr key={v.id} className="hover:bg-slate-50/70">
                    <td className="px-4 py-2.5 font-bold text-slate-900">
                      {v.customer_name}
                    </td>
                    <td className="px-4 py-2.5 text-slate-600">
                      {v.customer_email || '—'}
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
                    <td className="max-w-xs px-4 py-2.5 text-[11px] text-slate-600">
                      {v.notes || '—'}
                    </td>
                    <td className="px-4 py-2.5 text-right">
                      <button
                        type="button"
                        onClick={() => onOpenVisaRecord?.(v)}
                        className="rounded-md border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-blue-700 transition hover:border-blue-300 hover:bg-blue-50"
                      >
                        View Details
                      </button>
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

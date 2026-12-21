import { Fragment, useEffect, useMemo, useState } from 'react'
import {
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  Copy,
  Edit3,
  FileBadge2,
  Mail,
  MoreVertical,
  Plus,
  RotateCcw,
  Search,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react'
import DateField from './DateField'
import SearchableSelect from './SearchableSelect'

const VISA_TYPES = ['Tourist', 'Business', 'Work', 'Student', 'Transit', 'Visit', 'Other']
const B2C_STAGES = [
  'Application Received and In Review',
  'Pending',
  'Submitted to Embassy and Under Processing',
  'Approved',
]
const VISA_STATUSES = [...B2C_STAGES, 'Rejected']

const LEGACY_STAGE_MAP = {
  'Document received': 'Application Received and In Review',
  'Document Received': 'Application Received and In Review',
  'In review': 'Application Received and In Review',
  'In Review': 'Application Received and In Review',
  'In applied': 'Submitted to Embassy and Under Processing',
  Submitted: 'Submitted to Embassy and Under Processing',
  'In progress': 'Submitted to Embassy and Under Processing',
  'Processing in Embassy': 'Submitted to Embassy and Under Processing',
  'Process in the Embassy': 'Submitted to Embassy and Under Processing',
  'Document ready to collect': 'Approved',
  'Ready for Collection': 'Approved',
}

function formatDateDDMMYYYY(d) {
  if (!d || Number.isNaN(d.getTime())) return '—'
  const dd = String(d.getDate()).padStart(2, '0')
  const mm = String(d.getMonth() + 1).padStart(2, '0')
  const yyyy = d.getFullYear()
  return `${dd}/${mm}/${yyyy}`
}

function getVisaSubmissionDate(v) {
  if ((v?.submission_date || '').trim()) return v.submission_date.trim()
  const hist = Array.isArray(v?.stage_history) ? v.stage_history : []
  const subEntry = hist.find((h) => {
    const s = String(h?.stage || '').toLowerCase()
    return s.includes('submitted') || s.includes('embassy')
  })
  const rawTs = subEntry?.timestamp || hist[0]?.timestamp || v?.created_at || ''
  if (rawTs) {
    const parsed = Date.parse(rawTs)
    if (!Number.isNaN(parsed)) return formatDateDDMMYYYY(new Date(parsed))
  }
  const idMatch = /^visa-(\d+)-/.exec(String(v?.id || ''))
  if (idMatch) {
    const ms = Number(idMatch[1])
    if (Number.isFinite(ms) && ms > 0) return formatDateDDMMYYYY(new Date(ms))
  }
  return '—'
}

export function normalizeVisaStage(stage) {
  return LEGACY_STAGE_MAP[stage] || stage || 'Application Received and In Review'
}

function formatGwuAppNumber(raw) {
  const str = String(raw || '').trim().toUpperCase()
  if (!str) return ''
  const legacyMatch = str.match(/^GWU-[A-Z0-9]+-(\d+)$/)
  if (legacyMatch) return `GWU${legacyMatch[1].padStart(3, '0')}`
  return str
}

function generateGwuAppNumber(_baseName, visasList = []) {
  const existingNums = new Set(
    (visasList || [])
      .map((item) => formatGwuAppNumber(item?.application_number))
      .filter(Boolean)
  )
  let seq = (visasList || []).length + 1
  let candidate = `GWU${String(seq).padStart(3, '0')}`
  while (existingNums.has(candidate)) {
    seq += 1
    candidate = `GWU${String(seq).padStart(3, '0')}`
  }
  return candidate
}

const STAGE_PRESET_COMMENTS = {}

const VISA_DRAFT_KEY = 'gowithus_new_visa_draft_v1'

function readVisaDraft() {
  try {
    const raw = localStorage.getItem(VISA_DRAFT_KEY)
    return raw ? JSON.parse(raw) : {}
  } catch {
    return {}
  }
}

export default function VisaSection({
  visas = [],
  records = [],
  countries = [],
  initialStatusFilter = 'ALL',
  initialViewingVisa = null,
  initialOpenAdd = false,
  onSaveVisa,
  onDeleteVisa,
  onDraftChange,
  resetTriggerKey = 0,
}) {
  const [showAddForm, setShowAddForm] = useState(Boolean(initialOpenAdd))

  useEffect(() => {
    if (initialOpenAdd) {
      setShowAddForm(true)
    }
  }, [initialOpenAdd])

  useEffect(() => {
    if (!resetTriggerKey) return
    setViewingVisa(null)
    setShowAddForm(false)
    setOpenActionMenu(null)
  }, [resetTriggerKey])
  const [editingVisaId, setEditingVisaId] = useState(null)
  const [viewingVisa, setViewingVisa] = useState(initialViewingVisa)
  const [originalStatus, setOriginalStatus] = useState('')
  const [searchQuery, setSearchQuery] = useState('')
  const [statusFilter, setStatusFilter] = useState(initialStatusFilter)
  const [groupFilter, setGroupFilter] = useState('ALL')
  const [sortField, setSortField] = useState('newest')
  const [sortDir, setSortDir] = useState('asc')

  const visaDraft = useMemo(() => readVisaDraft(), [])
  const [selectedCustomerId, setSelectedCustomerId] = useState(visaDraft.selectedCustomerId || '')
  const [customerName, setCustomerName] = useState(visaDraft.customerName || '')
  const [customerEmail, setCustomerEmail] = useState(visaDraft.customerEmail || '')
  const [passportNumber, setPassportNumber] = useState(visaDraft.passportNumber || '')
  const [country, setCountry] = useState(visaDraft.country || '')
  const [visaType, setVisaType] = useState(visaDraft.visaType || 'Tourist')
  const [visaNumber, setVisaNumber] = useState(visaDraft.visaNumber || '')
  const [issueDate, setIssueDate] = useState(visaDraft.issueDate || '')
  const [expiryDate, setExpiryDate] = useState(visaDraft.expiryDate || '')
  const [status, setStatus] = useState(
    normalizeVisaStage(visaDraft.status) || 'Application Received and In Review'
  )
  const [clientSearchQuery, setClientSearchQuery] = useState('')
  const [selectedFamilyIds, setSelectedFamilyIds] = useState(
    Array.isArray(visaDraft.selectedFamilyIds) ? visaDraft.selectedFamilyIds : []
  )
  const [groupName, setGroupName] = useState(visaDraft.groupName || '')
  const [memberStatuses, setMemberStatuses] = useState(
    visaDraft.memberStatuses && typeof visaDraft.memberStatuses === 'object'
      ? visaDraft.memberStatuses
      : {}
  )
  const [notes, setNotes] = useState(visaDraft.notes || '')
  const [remarks, setRemarks] = useState(visaDraft.remarks || '')
  const [isVerified, setIsVerified] = useState(false)
  const [copiedUpdate, setCopiedUpdate] = useState(false)
  const [emailPreviewData, setEmailPreviewData] = useState(null)
  const [previewViewport, setPreviewViewport] = useState('desktop')
  const [editingAppNumber, setEditingAppNumber] = useState('')
  const [openActionMenu, setOpenActionMenu] = useState(null) // { visa, top, right }

  useEffect(() => {
    if (editingVisaId) return
    const hasDraft = Boolean(
      selectedCustomerId ||
        customerName.trim() ||
        customerEmail.trim() ||
        passportNumber.trim() ||
        country.trim() ||
        visaNumber.trim() ||
        issueDate.trim() ||
        expiryDate.trim() ||
        remarks.trim()
    )
    if (!hasDraft) {
      try {
        localStorage.removeItem(VISA_DRAFT_KEY)
      } catch {
        // ignore
      }
      onDraftChange?.(false)
      return
    }
    try {
      localStorage.setItem(
        VISA_DRAFT_KEY,
        JSON.stringify({
          selectedCustomerId,
          selectedFamilyIds,
          customerName,
          customerEmail,
          passportNumber,
          country,
          visaType,
          visaNumber,
          issueDate,
          expiryDate,
          status,
          notes,
          remarks,
        })
      )
    } catch {
      // ignore quota errors
    }
    onDraftChange?.(true)
  }, [
    editingVisaId,
    selectedCustomerId,
    selectedFamilyIds,
    customerName,
    customerEmail,
    passportNumber,
    country,
    visaType,
    visaNumber,
    issueDate,
    expiryDate,
    status,
    notes,
    remarks,
    onDraftChange,
  ])

  const groupOptions = useMemo(() => {
    const set = new Set()
    for (const v of visas || []) {
      const g = (v.group_name || '').trim()
      if (g) set.add(g)
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b))
  }, [visas])

  const filteredVisas = useMemo(() => {
    const q = searchQuery.trim().toLowerCase()
    const baseList = (visas || []).map((v, origIdx) => {
      const appNo =
        formatGwuAppNumber(v.application_number) ||
        generateGwuAppNumber(v.group_name || v.customer_name, (visas || []).slice(0, origIdx))
      return { ...v, _displayAppNo: appNo, _normStatus: normalizeVisaStage(v.status) }
    })
    const matched = baseList.filter((v) => {
      if (statusFilter !== 'ALL' && v._normStatus !== statusFilter) return false
      if (groupFilter !== 'ALL' && (v.group_name || '').trim() !== groupFilter) return false
      if (!q) return true
      const hay = [
        v._displayAppNo,
        v.application_number,
        v.customer_name,
        v.group_name,
        ...(Array.isArray(v.group_members)
          ? v.group_members.flatMap((m) => [m?.name, m?.passport_number])
          : []),
        v.passport_number,
        v.country,
        v.visa_type,
        v.visa_number,
        v._normStatus,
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
    const getVisaModifiedDate = (v) => {
      const hist = Array.isArray(v?.stage_history) ? v.stage_history : []
      const lastTs = hist.length > 0 ? hist[hist.length - 1]?.timestamp : ''
      if (lastTs) {
        const parsed = Date.parse(lastTs)
        if (!Number.isNaN(parsed)) return new Date(parsed)
      }
      const rawUpdated = v?.updated_at || v?.created_at
      if (rawUpdated) {
        const parsed = Date.parse(rawUpdated)
        if (!Number.isNaN(parsed)) return new Date(parsed)
      }
      const idMatch = /^visa-(\d+)-/.exec(String(v?.id || ''))
      if (idMatch) {
        const ms = Number(idMatch[1])
        if (Number.isFinite(ms) && ms > 0) return new Date(ms)
      }
      return new Date(0)
    }

    const sorted = [...matched]
    sorted.sort((a, b) => {
      if (sortField === 'newest') {
        return getVisaModifiedDate(b).getTime() - getVisaModifiedDate(a).getTime()
      }
      if (sortField === 'oldest') {
        return getVisaModifiedDate(a).getTime() - getVisaModifiedDate(b).getTime()
      }
      let cmp = 0
      if (sortField === 'date') {
        cmp = getVisaModifiedDate(b).getTime() - getVisaModifiedDate(a).getTime()
        return cmp
      } else if (sortField === 'month') {
        const da = getVisaModifiedDate(a)
        const db = getVisaModifiedDate(b)
        cmp = da.getMonth() - db.getMonth() || da.getDate() - db.getDate()
      } else if (sortField === 'year') {
        const da = getVisaModifiedDate(a)
        const db = getVisaModifiedDate(b)
        cmp = da.getFullYear() - db.getFullYear() || da.getMonth() - db.getMonth()
      } else if (sortField === 'app_no') {
        cmp = a._displayAppNo.localeCompare(b._displayAppNo, undefined, { numeric: true })
      } else if (sortField === 'name') {
        cmp = String(a.group_name || a.customer_name || '').localeCompare(
          String(b.group_name || b.customer_name || '')
        )
      } else if (sortField === 'stage') {
        cmp = VISA_STATUSES.indexOf(a._normStatus) - VISA_STATUSES.indexOf(b._normStatus)
      }
      return sortDir === 'desc' ? -cmp : cmp
    })
    return sorted
  }, [visas, searchQuery, statusFilter, groupFilter, sortField, sortDir])

  const getFamilyTreeForCustomer = (customerId) => {
    if (!customerId) return []
    const all = records || []
    const byId = new Map(all.map((r) => [r.id, r]))
    const chosen = byId.get(customerId)
    if (!chosen) return []

    // Walk up to the root head of the family tree
    let root = chosen
    const upVisited = new Set([root.id])
    while (
      root.familyHeadId &&
      root.familyHeadId !== root.id &&
      byId.has(root.familyHeadId) &&
      !upVisited.has(root.familyHeadId)
    ) {
      upVisited.add(root.familyHeadId)
      root = byId.get(root.familyHeadId)
    }

    // Build parent -> children map
    const childrenByParent = new Map()
    for (const r of all) {
      const pid = r.familyHeadId
      if (pid && pid !== r.id && byId.has(pid)) {
        if (!childrenByParent.has(pid)) childrenByParent.set(pid, [])
        childrenByParent.get(pid).push(r)
      }
    }

    // Collect entire family tree top-down (BFS/DFS)
    const result = []
    const seen = new Set()
    const collect = (node) => {
      if (!node || seen.has(node.id)) return
      seen.add(node.id)
      result.push(node)
      const kids = childrenByParent.get(node.id) || []
      for (const k of kids) collect(k)
    }
    collect(root)

    // Also include any members linked by root's name if familyHeadId didn't match
    const rootFullName = [root.first_name, root.last_name].filter(Boolean).join(' ').trim().toUpperCase()
    if (rootFullName) {
      for (const r of all) {
        if (seen.has(r.id)) continue
        const hName = (r.familyHeadName || '').trim().toUpperCase()
        if (hName && hName === rootFullName) {
          collect(r)
        }
      }
    }

    return result
  }

  const getResolvedGroupMembers = (v) => {
    if (!v) return []
    if (Array.isArray(v.group_members) && v.group_members.length > 1) {
      return v.group_members
    }
    const gName = (v.group_name || '').trim()
    const cName = (v.customer_name || '').trim()
    if (!gName && !/\bfamily$/i.test(cName)) return []

    const all = records || []
    const pp = (v.passport_number || '').trim().toUpperCase()
    const cleanGroupBase = (gName || cName).replace(/\s+family$/i, '').trim().toUpperCase()
    const matched =
      (pp && all.find((r) => (r.passport_number || '').trim().toUpperCase() === pp)) ||
      all.find((r) => {
        const full = [r.title, r.first_name, r.last_name].filter(Boolean).join(' ').trim().toUpperCase()
        const plain = [r.first_name, r.last_name].filter(Boolean).join(' ').trim().toUpperCase()
        return (
          (cleanGroupBase && (plain === cleanGroupBase || full === cleanGroupBase)) ||
          (cName && full === cName.toUpperCase())
        )
      })
    if (!matched) return []
    const tree = getFamilyTreeForCustomer(matched.id)
    if (tree.length <= 1) return []
    return tree.map((rec) => ({
      id: rec.id,
      name: [rec.title, rec.first_name, rec.last_name].filter(Boolean).join(' '),
      passport_number: (rec.passport_number || '').trim().toUpperCase(),
      email: (rec.email_address || '').trim(),
      role: rec.familyRole === 'Head' ? 'Head' : 'Member',
    }))
  }

  const familyMembers = useMemo(
    () => getFamilyTreeForCustomer(selectedCustomerId),
    [selectedCustomerId, records]
  )

  const handleCustomerPick = (id) => {
    setSelectedCustomerId(id)
    setSelectedFamilyIds(id ? [id] : [])
    setIsVerified(false)
    const rec = (records || []).find((r) => r.id === id)
    if (rec) {
      const fullName = [rec.title, rec.first_name, rec.last_name].filter(Boolean).join(' ')
      setCustomerName(fullName)
      setCustomerEmail(rec.email_address || '')
      setPassportNumber(rec.passport_number || '')
      const rootHead = (rec.familyHeadName || [rec.first_name, rec.last_name].filter(Boolean).join(' '))
        .replace(/(?:\s+Family)+$/i, '')
        .trim()
      setGroupName(rootHead || '')
    }
  }

  const resetForm = () => {
    setEditingVisaId(null)
    setEditingAppNumber('')
    setOriginalStatus('')
    setSelectedCustomerId('')
    setSelectedFamilyIds([])
    setGroupName('')
    setMemberStatuses({})
    setClientSearchQuery('')
    setCustomerName('')
    setCustomerEmail('')
    setPassportNumber('')
    setCountry('')
    setVisaType('Tourist')
    setVisaNumber('')
    setIssueDate('')
    setExpiryDate('')
    setStatus('Application Received and In Review')
    setNotes('')
    setRemarks('')
    setIsVerified(false)
    try {
      localStorage.removeItem(VISA_DRAFT_KEY)
    } catch {
      // ignore
    }
    onDraftChange?.(false)
  }

  const startEdit = (v) => {
    setEditingVisaId(v.id)
    setOriginalStatus(v.status || '')
    const vIdx = (visas || []).findIndex((item) => item.id === v.id)
    const resolvedExistingAppNo =
      formatGwuAppNumber(v.application_number) ||
      generateGwuAppNumber(v.group_name || v.customer_name, (visas || []).slice(0, vIdx >= 0 ? vIdx : 0))
    setEditingAppNumber(resolvedExistingAppNo)

    const resolvedMembers = getResolvedGroupMembers(v)
    const memberIds = resolvedMembers.map((m) => m?.id).filter(Boolean)
    const matchedRec =
      (memberIds.length > 0 && (records || []).find((r) => memberIds.includes(r.id))) ||
      (v.passport_number &&
        (records || []).find(
          (r) => (r.passport_number || '').trim().toUpperCase() === v.passport_number.trim().toUpperCase()
        )) ||
      (records || []).find((r) => {
        const full = [r.title, r.first_name, r.last_name].filter(Boolean).join(' ').trim().toUpperCase()
        return full && full === (v.customer_name || '').trim().toUpperCase()
      })

    setSelectedCustomerId(matchedRec?.id || '')
    setSelectedFamilyIds(
      memberIds.length > 0 ? memberIds : matchedRec?.id ? [matchedRec.id] : []
    )
    setGroupName(v.vendor_name || v.group_name || '')
    const initialMemberStatuses = {}
    for (const m of resolvedMembers) {
      if (m?.id && m?.status) {
        initialMemberStatuses[m.id] = normalizeVisaStage(m.status)
      }
    }
    setMemberStatuses(initialMemberStatuses)
    setClientSearchQuery('')
    setCustomerName(v.customer_name || '')
    setCustomerEmail(v.customer_email || '')
    setPassportNumber(v.passport_number || '')
    setCountry(v.country || '')
    setVisaType(v.visa_type || 'Tourist')
    setVisaNumber(v.visa_number || '')
    setIssueDate(v.issue_date || '')
    setExpiryDate(v.expiry_date || '')
    const normStatus = normalizeVisaStage(v.status)
    setStatus(normStatus)
    setNotes(v.notes || '')
    setRemarks(v.remarks || '')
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

  const handleSubmit = (e, sendEmailMode = true) => {
    if (e && typeof e.preventDefault === 'function') e.preventDefault()
    const effectiveName = (customerName || groupName).trim()
    const pendingMissingRemarks =
      normalizeVisaStage(status) === 'Pending' && !remarks.trim()
    if (!isVerified || !effectiveName || !country.trim() || pendingMissingRemarks) return
    const existing = editingVisaId
      ? (visas || []).find((item) => item.id === editingVisaId)
      : null
    const effectiveStageNote =
      normalizeVisaStage(status) === 'Pending'
        ? remarks.trim()
        : (notes || '').trim() || STAGE_PRESET_COMMENTS[status] || ''
    const nextHistory = appendStageEntry(existing?.stage_history, status, effectiveStageNote)
    const todayFormatted = formatDateDDMMYYYY(new Date())
    const resolvedSubmissionDate =
      (existing?.submission_date || '').trim() ||
      (normalizeVisaStage(status) === 'Submitted to Embassy and Under Processing'
        ? todayFormatted
        : getVisaSubmissionDate(existing) !== '—'
          ? getVisaSubmissionDate(existing)
          : todayFormatted)

    const targets =
      selectedFamilyIds.length > 1
        ? selectedFamilyIds
            .map((fid) => (records || []).find((r) => r.id === fid))
            .filter(Boolean)
        : null

    if (targets && targets.length > 1) {
      const groupMembersPayload = targets.map((rec) => ({
        id: rec.id,
        name: [rec.title, rec.first_name, rec.last_name].filter(Boolean).join(' '),
        passport_number: (rec.passport_number || '').trim().toUpperCase(),
        email: (rec.email_address || '').trim(),
        role: rec.familyRole === 'Head' ? 'Head' : 'Member',
        status,
      }))
      const headRec =
        groupMembersPayload.find((m) => m.role === 'Head') || groupMembersPayload[0]
      const resolvedCustomerTitle =
        customerName.trim() || headRec?.name || 'Group Client'
      const primaryEmail =
        customerEmail.trim() ||
        groupMembersPayload.find((m) => m.email)?.email ||
        ''
      const primaryPassport =
        headRec?.passport_number ||
        passportNumber.trim().toUpperCase() ||
        groupMembersPayload.find((m) => m.passport_number)?.passport_number ||
        ''
      const existingIdx = editingVisaId
        ? (visas || []).findIndex((item) => item.id === editingVisaId)
        : -1
      const appNumber = editingVisaId
        ? editingAppNumber ||
          formatGwuAppNumber(existing?.application_number) ||
          generateGwuAppNumber(
            resolvedCustomerTitle,
            (visas || []).slice(0, existingIdx >= 0 ? existingIdx : 0)
          )
        : generateGwuAppNumber(resolvedCustomerTitle, visas)
      const groupRecord = {
        ...(existing || {}),
        id: editingVisaId || `visa-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        application_number: appNumber,
        submission_date: resolvedSubmissionDate,
        customer_name: resolvedCustomerTitle,
        vendor_name: groupName.trim(),
        group_name: existing?.group_name || '',
        group_members: groupMembersPayload,
        customer_email: primaryEmail,
        passport_number: primaryPassport,
        country: country.trim(),
        visa_type: visaType,
        visa_number: visaNumber.trim().toUpperCase(),
        issue_date: issueDate.trim(),
        expiry_date: expiryDate.trim(),
        status,
        stage_history: nextHistory,
        notes: effectiveStageNote,
        remarks: remarks.trim(),
      }
      const prevStatus = editingVisaId ? originalStatus : ''
      onSaveVisa(groupRecord, prevStatus, sendEmailMode)
    } else {
      const existingIdx = editingVisaId
        ? (visas || []).findIndex((item) => item.id === editingVisaId)
        : -1
      const appNumber = editingVisaId
        ? editingAppNumber ||
          formatGwuAppNumber(existing?.application_number) ||
          generateGwuAppNumber(
            effectiveName,
            (visas || []).slice(0, existingIdx >= 0 ? existingIdx : 0)
          )
        : generateGwuAppNumber(effectiveName, visas)
      const nextRecord = {
        ...(existing || {}),
        id: editingVisaId || `visa-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        application_number: appNumber,
        submission_date: resolvedSubmissionDate,
        customer_name: effectiveName,
        vendor_name: groupName.trim(),
        group_name: existing?.group_name || '',
        group_members: [],
        customer_email: customerEmail.trim(),
        passport_number: passportNumber.trim().toUpperCase(),
        country: country.trim(),
        visa_type: visaType,
        visa_number: visaNumber.trim().toUpperCase(),
        issue_date: issueDate.trim(),
        expiry_date: expiryDate.trim(),
        status,
        stage_history: nextHistory,
        notes: effectiveStageNote,
        remarks: remarks.trim(),
      }
      const prevStatus = editingVisaId ? originalStatus : ''
      const effectiveSendMode = sendEmailMode === false ? false : Boolean(editingVisaId) || 'auto'
      onSaveVisa(nextRecord, prevStatus, effectiveSendMode)
    }
    resetForm()
    setShowAddForm(false)
  }

  const statusBadgeClass = (raw) => {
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

  const emailPreviewModal = emailPreviewData ? (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-2 sm:p-4"
      onClick={() => setEmailPreviewData(null)}
    >
      <div
        className="w-full max-w-2xl overflow-hidden rounded-2xl border border-slate-200 bg-slate-100 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-white px-3 py-2.5 sm:px-4 sm:py-3">
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <Mail className="h-4 w-4 shrink-0 text-[#2474E5]" />
            <h4 className="text-sm font-bold text-slate-900">Email Preview</h4>
            {emailPreviewData.email && (
              <span className="break-all rounded bg-slate-100 px-2 py-0.5 text-[10px] font-medium text-slate-600 sm:text-[11px]">
                To: {emailPreviewData.email} • CC: info@gowithus.in
              </span>
            )}
          </div>
          <div className="flex items-center gap-1.5">
            <div className="hidden rounded-lg border border-slate-200 bg-slate-50 p-0.5 sm:inline-flex">
              <button
                type="button"
                onClick={() => setPreviewViewport('desktop')}
                className={`rounded-md px-2 py-0.5 text-[11px] font-semibold transition ${
                  previewViewport === 'desktop'
                    ? 'bg-white text-slate-900 shadow-2xs'
                    : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                Desktop
              </button>
              <button
                type="button"
                onClick={() => setPreviewViewport('mobile')}
                className={`rounded-md px-2 py-0.5 text-[11px] font-semibold transition ${
                  previewViewport === 'mobile'
                    ? 'bg-white text-slate-900 shadow-2xs'
                    : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                Mobile
              </button>
            </div>
            <button
              type="button"
              onClick={() => setEmailPreviewData(null)}
              className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="max-h-[82vh] overflow-y-auto p-2.5 sm:max-h-[78vh] sm:p-5">
          <div
            className={`mx-auto w-full overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-md transition-all ${
              previewViewport === 'mobile' ? 'max-w-[360px]' : 'max-w-xl'
            }`}
          >
            {/* Top Gradient Accent Bar */}
            <div className="h-1.5 w-full bg-gradient-to-r from-[#1d4ed8] via-[#2563eb] to-[#38bdf8]" />

            <div className="p-4 sm:p-6">
              {/* Minimalist Centered Logo Header */}
              <div className="flex items-center justify-center border-b border-slate-100 pb-3.5">
                <img
                  src="/gowithus-logo.png"
                  alt="GoWithUs"
                  className="h-10 w-auto object-contain"
                />
              </div>

              <div className="mt-4 space-y-3.5 text-xs leading-relaxed text-slate-700">
                <div className="inline-flex items-center rounded-lg border border-blue-200 bg-blue-50/80 px-3 py-1.5 text-xs font-semibold text-slate-700">
                  <span>Application Reference No:&nbsp;</span>
                  <span className="font-mono font-bold text-[#1d4ed8]">
                    {formatGwuAppNumber(emailPreviewData.applicationNumber) || 'GWU001'}
                  </span>
                </div>

                <p className="text-sm text-slate-800">
                  Dear{' '}
                  <strong className="font-bold text-slate-900">
                    {(emailPreviewData.vendorName || '').trim() ||
                      String(emailPreviewData.titleName || 'Valued Customer')
                        .replace(/(?:\s+Family)+/gi, '')
                        .trim() ||
                      'Valued Customer'}
                  </strong>
                  ,
                </p>

                {/* Auto-Color Hero Status Card + 4-Step Progress Bar */}
                {(() => {
                  const st = normalizeVisaStage(emailPreviewData.status)
                  const isApproved = st === 'Approved'
                  const isRejected = st === 'Rejected'
                  const isPending = st === 'Pending'
                  const isEmbassy = st === 'Submitted to Embassy and Under Processing'
                  const stepLevel = isApproved ? 4 : isEmbassy ? 3 : isPending ? 2 : 1
                  const cardTone = isApproved
                    ? 'border-emerald-200 bg-emerald-50/70'
                    : isRejected
                      ? 'border-red-200 bg-red-50/70'
                      : isPending
                        ? 'border-amber-200 bg-amber-50/70'
                        : 'border-blue-200 bg-blue-50/60'
                  const pillTone = isApproved
                    ? 'bg-emerald-600 text-white'
                    : isRejected
                      ? 'bg-red-600 text-white'
                      : isPending
                        ? 'bg-amber-600 text-white'
                        : isEmbassy
                          ? 'bg-sky-600 text-white'
                          : 'bg-[#1d4ed8] text-white'
                  const barTone = isApproved
                    ? 'bg-emerald-500'
                    : isRejected
                      ? 'bg-red-500'
                      : isPending
                        ? 'bg-amber-500'
                        : 'bg-[#2563eb]'

                  return (
                    <div className={`rounded-xl border p-3.5 ${cardTone}`}>
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                          Current Status
                        </span>
                        <span className={`rounded-full px-3 py-1 text-[11px] font-bold ${pillTone}`}>
                          {emailPreviewData.status || 'Updated'}
                        </span>
                      </div>
                      {(emailPreviewData.remarks || '').trim() && (
                        <div className="mt-2 border-t border-slate-200/70 pt-2 text-xs text-slate-700">
                          <span className="font-bold text-slate-900">Remarks:</span>{' '}
                          {emailPreviewData.remarks}
                        </div>
                      )}
                    </div>
                  )
                })()}

                {/* Minimalist Dual Meta Cards */}
                <div className="grid grid-cols-2 gap-2.5">
                  <div className="rounded-xl border border-slate-200/80 bg-slate-50/60 px-3.5 py-2.5">
                    <div className="text-[10px] font-semibold uppercase tracking-wider text-blue-600">
                      Destination Country
                    </div>
                    <div className="mt-0.5 text-xs font-bold text-slate-900">
                      {emailPreviewData.country || '—'}
                    </div>
                  </div>
                  <div className="rounded-xl border border-slate-200/80 bg-slate-50/60 px-3.5 py-2.5">
                    <div className="text-[10px] font-semibold uppercase tracking-wider text-blue-600">
                      Visa Category
                    </div>
                    <div className="mt-0.5 text-xs font-bold text-slate-900">
                      {emailPreviewData.visaType || '—'}
                    </div>
                  </div>
                </div>

                {/* Clean Borderless Trending Applicants List */}
                {Array.isArray(emailPreviewData.members) && emailPreviewData.members.length > 1 && (
                  <div className="overflow-hidden rounded-xl border border-slate-200/90 bg-white">
                    <table className="no-col-borders w-full border-collapse text-left text-[11px] sm:text-xs">
                      <thead>
                        <tr className="border-b border-blue-100 bg-blue-50/80 text-[10px] font-bold uppercase tracking-wider text-blue-800">
                          <th className="w-9 px-2.5 py-2.5 text-center">#</th>
                          <th className="px-2.5 py-2.5">Applicant &amp; Passport</th>
                          <th className="w-[34%] px-2.5 py-2.5 text-right">Stage</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 bg-white">
                        {emailPreviewData.members.map((m, idx) => (
                          <tr key={m.id || idx} className="hover:bg-slate-50/60">
                            <td className="px-2.5 py-2.5 text-center">
                              <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-blue-50 text-[10px] font-bold text-[#1d4ed8]">
                                {idx + 1}
                              </span>
                            </td>
                            <td className="px-2.5 py-2.5">
                              <div className="font-semibold text-slate-900">{m.name}</div>
                              <span className="mt-0.5 inline-block rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] text-slate-500">
                                {m.passport_number || '—'}
                              </span>
                            </td>
                            <td className="px-2.5 py-2.5 text-right">
                              <span
                                className={`inline-block rounded-full px-2 py-0.5 text-[10px] font-bold ${statusBadgeClass(
                                  m.status || emailPreviewData.status
                                )}`}
                              >
                                {m.status || emailPreviewData.status || 'Updated'}
                              </span>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  ) : null

  if (viewingVisa) {
    const liveVisa = (visas || []).find((item) => item.id === viewingVisa.id) || viewingVisa
    const normLiveStatus = normalizeVisaStage(liveVisa.status)
    const stageIdx = B2C_STAGES.indexOf(normLiveStatus)
    const nextStage =
      stageIdx >= 0 && stageIdx < B2C_STAGES.length - 1 ? B2C_STAGES[stageIdx + 1] : null
    const historyList =
      Array.isArray(liveVisa.stage_history) && liveVisa.stage_history.length > 0
        ? liveVisa.stage_history
        : [{ stage: liveVisa.status || 'Applied', timestamp: 'Current Stage', note: '' }]

    const resolvedViewingMembers = getResolvedGroupMembers(liveVisa)

    const handleCopyCustomerMessage = async () => {
      const stageComment =
        (liveVisa.notes || '').trim() || STAGE_PRESET_COMMENTS[liveVisa.status] || ''
      const memberLines =
        resolvedViewingMembers.length > 1
          ? resolvedViewingMembers.map(
              (m, i) => `  ${i + 1}. ${m.name} (Passport: ${m.passport_number || '—'})`
            )
          : []
      const msg = [
        `Hello ${liveVisa.group_name || liveVisa.customer_name},`,
        `Your ${liveVisa.country} (${liveVisa.visa_type}) visa status is now: ${liveVisa.status}.`,
        stageComment,
        resolvedViewingMembers.length > 1 ? `Members (${resolvedViewingMembers.length}):` : `Passport: ${liveVisa.passport_number || '—'}`,
        ...memberLines,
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
              onClick={() => {
                const liveIdx = (visas || []).findIndex((item) => item.id === liveVisa.id)
                const liveAppNo =
                  formatGwuAppNumber(liveVisa.application_number) ||
                  generateGwuAppNumber(
                    liveVisa.group_name || liveVisa.customer_name,
                    (visas || []).slice(0, liveIdx >= 0 ? liveIdx : 0)
                  )
                setEmailPreviewData({
                  applicationNumber: liveAppNo,
                  vendorName: liveVisa.vendor_name || liveVisa.group_name || '',
                  titleName: liveVisa.group_name || liveVisa.customer_name,
                  email: liveVisa.customer_email,
                  country: liveVisa.country,
                  visaType: liveVisa.visa_type,
                  passportNumber: liveVisa.passport_number,
                  status: liveVisa.status,
                  remarks: liveVisa.remarks || '',
                  issueDate: liveVisa.issue_date,
                  expiryDate: liveVisa.expiry_date,
                  stageComment:
                    (liveVisa.notes || '').trim() ||
                    STAGE_PRESET_COMMENTS[liveVisa.status] ||
                    '',
                  members: resolvedViewingMembers,
                })
              }}
              className="inline-flex items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50 px-3 py-1.5 text-xs font-semibold text-blue-700 transition hover:bg-blue-100"
            >
              <Mail className="h-3.5 w-3.5" />
              <span>Preview Email</span>
            </button>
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
            {onDeleteVisa && (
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
            )}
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
                  {liveVisa.application_number ? `App No: ${liveVisa.application_number} • ` : ''}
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

          {/* Family / Group Members Details */}
          {resolvedViewingMembers.length > 1 && (
            <div className="mb-6 rounded-xl border border-indigo-200 bg-indigo-50/20 p-4">
              <p className="mb-2.5 text-xs font-bold uppercase tracking-wider text-indigo-900">
                Group Members ({resolvedViewingMembers.length})
              </p>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
                {resolvedViewingMembers.map((m, i) => (
                  <div
                    key={m.id || i}
                    className="flex items-center justify-between gap-2 rounded-lg border border-indigo-100 bg-white px-3 py-2 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="truncate font-semibold text-slate-900">
                        {i + 1}. {m.name}
                      </div>
                      <div className="mt-0.5 flex items-center gap-1.5">
                        <span className="font-mono text-[10px] font-semibold text-slate-500">
                          {m.passport_number || '—'}
                        </span>
                        <span
                          className={`rounded-full px-1.5 py-0.5 text-[9px] font-bold ${statusBadgeClass(
                            m.status || liveVisa.status
                          )}`}
                        >
                          {m.status || liveVisa.status}
                        </span>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Business-to-Customer 6-Stage Progress Tracker */}
          <div className="mb-6 rounded-xl border border-indigo-100 bg-indigo-50/30 p-4">
            <p className="mb-3 text-xs font-bold uppercase tracking-wider text-indigo-900">
              Visa Stage Progress (Reviewer → Customer)
            </p>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3 lg:grid-cols-6">
              {B2C_STAGES.map((stage, idx) => {
                const isCompleted =
                  stageIdx > idx || (stageIdx === idx && normLiveStatus === 'Ready for Collection')
                const isCurrent = stageIdx === idx && normLiveStatus !== 'Ready for Collection'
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
              <dt className="text-slate-500">Submission Date</dt>
              <dd className="mt-1 font-semibold text-slate-900">
                {getVisaSubmissionDate(liveVisa)}
              </dd>
            </div>
            <div>
              <dt className="text-slate-500">Vendor Name</dt>
              <dd className="mt-1 font-semibold text-slate-900">
                {liveVisa.vendor_name || liveVisa.group_name || '—'}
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
        {emailPreviewModal}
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
                Visa Records
              </h2>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                if (showAddForm) {
                  setShowAddForm(false)
                } else {
                  setEditingVisaId(null)
                  setShowAddForm(true)
                  window.scrollTo({ top: 0, behavior: 'smooth' })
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
              <div className="relative sm:col-span-3">
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Select Client
                </label>
                {selectedCustomerId ? (
                  (() => {
                    const chosen = (records || []).find((r) => r.id === selectedCustomerId)
                    const label = chosen
                      ? `${[chosen.first_name, chosen.last_name].filter(Boolean).join(' ')} (${
                          chosen.passport_number || 'No PP'
                        })`
                      : 'Selected Client'
                    return (
                      <div className="flex items-center justify-between rounded-lg border border-blue-200 bg-blue-50/70 px-2.5 py-2 text-xs font-semibold text-slate-800">
                        <span className="truncate">{label}</span>
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedCustomerId('')
                            setSelectedFamilyIds([])
                            setClientSearchQuery('')
                            setIsVerified(false)
                          }}
                          className="ml-1.5 rounded p-0.5 text-slate-500 hover:bg-blue-100 hover:text-slate-800"
                          title="Clear selected client"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    )
                  })()
                ) : (
                  <>
                    <div className="relative">
                      <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                      <input
                        type="text"
                        value={clientSearchQuery}
                        onChange={(e) => setClientSearchQuery(e.target.value)}
                        placeholder="Search client..."
                        className="w-full rounded-lg border border-slate-300 bg-white py-2 pl-8 pr-3 text-sm text-slate-900 focus:border-blue-500 focus:outline-none"
                      />
                    </div>
                    {clientSearchQuery.trim() && (
                      <div className="absolute left-0 right-0 top-full z-20 mt-1 max-h-44 overflow-y-auto divide-y divide-slate-100 rounded-lg border border-slate-200 bg-white shadow-lg">
                        {(() => {
                          const q = clientSearchQuery.trim().toLowerCase()
                          const matches = (records || []).filter((r) =>
                            [r.title, r.first_name, r.last_name, r.passport_number]
                              .filter(Boolean)
                              .join(' ')
                              .toLowerCase()
                              .includes(q)
                          )
                          if (matches.length === 0) {
                            return (
                              <div className="px-3 py-2 text-xs text-slate-400">
                                No matching clients found.
                              </div>
                            )
                          }
                          return matches.slice(0, 15).map((r) => (
                            <button
                              key={r.id}
                              type="button"
                              onClick={() => {
                                handleCustomerPick(r.id)
                                setClientSearchQuery('')
                              }}
                              className="flex w-full items-center justify-between px-3 py-2 text-left text-xs font-medium text-slate-800 hover:bg-blue-50"
                            >
                              <span>
                                {[r.first_name, r.last_name].filter(Boolean).join(' ')}
                              </span>
                              <span className="font-mono text-[11px] text-slate-500">
                                {r.passport_number || 'No PP'}
                              </span>
                            </button>
                          ))
                        })()}
                      </div>
                    )}
                  </>
                )}
              </div>

              {familyMembers.length > 1 && (
                <div className="rounded-xl border border-indigo-200 bg-white p-3 sm:col-span-12">
                  <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs font-bold text-indigo-900">
                        Family Selection ({selectedFamilyIds.length}/{familyMembers.length} selected)
                      </span>
                      <span className="rounded-full bg-indigo-50 px-2 py-0.5 text-[10px] font-semibold text-indigo-700">
                        {selectedFamilyIds.length > 1 ? 'Group Visa' : 'Individual'}
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedFamilyIds(familyMembers.map((m) => m.id))
                          setIsVerified(false)
                        }}
                        className="rounded-md border border-indigo-200 bg-indigo-50 px-2.5 py-1 text-[11px] font-semibold text-indigo-700 hover:bg-indigo-100"
                      >
                        Select All Family
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedFamilyIds(selectedCustomerId ? [selectedCustomerId] : [])
                          setIsVerified(false)
                        }}
                        className="rounded-md border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-600 hover:bg-slate-50"
                      >
                        Only Selected Client
                      </button>
                    </div>
                  </div>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
                    {familyMembers.map((m) => {
                      const checked = selectedFamilyIds.includes(m.id)
                      const mName = [m.title, m.first_name, m.last_name].filter(Boolean).join(' ')
                      return (
                        <div
                          key={m.id}
                          className={`flex flex-col gap-1.5 rounded-lg border px-3 py-2 text-xs transition ${
                            checked
                              ? 'border-indigo-400 bg-indigo-50/60 text-slate-900'
                              : 'border-slate-200 bg-slate-50/40 text-slate-600 hover:bg-slate-50'
                          }`}
                        >
                          <label className="flex cursor-pointer items-center justify-between gap-2">
                            <span className="flex items-center gap-2 truncate">
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={() => {
                                  setIsVerified(false)
                                  setSelectedFamilyIds((prev) => {
                                    if (prev.includes(m.id)) {
                                      const next = prev.filter((id) => id !== m.id)
                                      return next.length > 0 ? next : [m.id]
                                    }
                                    return [...prev, m.id]
                                  })
                                }}
                                className="h-3.5 w-3.5 rounded border-slate-300 text-indigo-600"
                              />
                              <span className="truncate font-semibold">{mName}</span>
                            </span>
                            <span className="flex shrink-0 items-center gap-1.5">
                              {m.passport_number && (
                                <span className="font-mono text-[10px] text-slate-500">
                                  {m.passport_number}
                                </span>
                              )}
                            </span>
                          </label>
                        </div>
                      )
                    })}
                  </div>
                </div>
              )}

              <div className="sm:col-span-2">
                <SearchableSelect
                  label="Country *"
                  value={country}
                  onChange={(val) => {
                    setCountry(val)
                    setIsVerified(false)
                  }}
                  options={countries}
                  placeholder="Select country"
                />
              </div>

              <div className="sm:col-span-2">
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
                  Remarks {normalizeVisaStage(status) === 'Pending' ? <span className="text-red-500">*</span> : <span className="font-normal text-slate-400">(Optional)</span>}
                </label>
                <input
                  type="text"
                  required={normalizeVisaStage(status) === 'Pending'}
                  value={remarks}
                  onChange={(e) => {
                    setRemarks(e.target.value)
                    setIsVerified(false)
                  }}
                  placeholder={
                    normalizeVisaStage(status) === 'Pending'
                      ? 'Enter pending reason (required)...'
                      : 'Remarks (optional)...'
                  }
                  className={`w-full rounded-lg border bg-white px-3 py-2 text-sm text-slate-900 focus:outline-none ${
                    normalizeVisaStage(status) === 'Pending' && !remarks.trim()
                      ? 'border-amber-400 focus:border-red-500'
                      : 'border-slate-300 focus:border-blue-500'
                  }`}
                />
              </div>

              <div className="sm:col-span-2">
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Status
                </label>
                <select
                  value={status}
                  onChange={(e) => {
                    const nextSt = e.target.value
                    setStatus(nextSt)
                    setNotes('')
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

              <div className="sm:col-span-3">
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Vendor Name
                </label>
                <input
                  type="text"
                  value={groupName}
                  onChange={(e) => {
                    setGroupName(e.target.value)
                    setIsVerified(false)
                  }}
                  placeholder="Enter vendor name (optional)..."
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-500 focus:outline-none"
                />
              </div>
            </div>

            <div className="mt-4 flex flex-wrap items-center justify-end gap-2.5">
              {normalizeVisaStage(status) === 'Pending' && !remarks.trim() ? (
                <span className="mr-auto text-xs font-semibold text-red-600">
                  Remarks is mandatory when status is Pending.
                </span>
              ) : (
                !isVerified && (
                  <span className="mr-auto text-xs font-medium text-amber-700">
                    Ensure the details for verify to save visa record.
                  </span>
                )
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
                onClick={resetForm}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span>Reset</span>
              </button>
              <button
                type="button"
                disabled={normalizeVisaStage(status) === 'Pending' && !remarks.trim()}
                onClick={() => setIsVerified((v) => !v)}
                className={`inline-flex items-center gap-1.5 rounded-lg border px-4 py-2 text-xs font-semibold transition disabled:cursor-not-allowed disabled:opacity-40 ${
                  isVerified
                    ? 'border-emerald-300 bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
                    : 'border-emerald-500 bg-white text-emerald-700 hover:bg-emerald-50'
                }`}
              >
                <ShieldCheck className="h-3.5 w-3.5" />
                <span>{isVerified ? 'Verified' : 'Verify'}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  const previewMembers =
                    selectedFamilyIds.length > 1
                      ? selectedFamilyIds
                          .map((fid) => (records || []).find((r) => r.id === fid))
                          .filter(Boolean)
                          .map((rec) => ({
                            id: rec.id,
                            name: [rec.title, rec.first_name, rec.last_name].filter(Boolean).join(' '),
                            passport_number: (rec.passport_number || '').trim().toUpperCase(),
                            status,
                    remarks: remarks.trim(),
                          }))
                      : []
                  const existingRec = editingVisaId
                    ? (visas || []).find((item) => item.id === editingVisaId)
                    : null
                  const existingIdx = editingVisaId
                    ? (visas || []).findIndex((item) => item.id === editingVisaId)
                    : -1
                  const appNumPreview = editingVisaId
                    ? editingAppNumber ||
                      formatGwuAppNumber(existingRec?.application_number) ||
                      generateGwuAppNumber(
                        groupName.trim() || customerName.trim(),
                        (visas || []).slice(0, existingIdx >= 0 ? existingIdx : 0)
                      )
                    : generateGwuAppNumber(groupName.trim() || customerName.trim(), visas)
                  setEmailPreviewData({
                    applicationNumber: appNumPreview,
                    vendorName: groupName.trim(),
                    titleName:
                      customerName.trim() || previewMembers[0]?.name || 'Valued Customer',
                    email: customerEmail.trim(),
                    country: country.trim(),
                    visaType,
                    passportNumber: passportNumber.trim().toUpperCase(),
                    status,
                    remarks: remarks.trim(),
                    issueDate: issueDate.trim(),
                    expiryDate: expiryDate.trim(),
                    stageComment:
                      normalizeVisaStage(status) === 'Pending'
                        ? remarks.trim() || STAGE_PRESET_COMMENTS[status] || ''
                        : notes.trim() || STAGE_PRESET_COMMENTS[status] || '',
                    members: previewMembers,
                  })
                }}
                className="inline-flex items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50 px-4 py-2 text-xs font-semibold text-blue-700 hover:bg-blue-100"
              >
                <Mail className="h-3.5 w-3.5" />
                <span>Preview Email</span>
              </button>
              <button
                type="submit"
                disabled={!isVerified || (normalizeVisaStage(status) === 'Pending' && !remarks.trim())}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#1d6ce0] px-4 py-2 text-xs font-semibold text-white transition hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-40"
              >
                {editingVisaId ? (
                  <>
                    <Mail className="h-3.5 w-3.5" />
                    <span>Update Visa &amp; Send Email</span>
                  </>
                ) : (
                  <span>
                    {selectedFamilyIds.length > 1
                      ? `Save Group Visa (${selectedFamilyIds.length}) & Send Email`
                      : 'Save Visa'}
                  </span>
                )}
              </button>
            </div>
          </form>
        )}

        {!showAddForm && (
          <>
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

          <div className="flex flex-wrap items-center gap-2">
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
            <select
              value={sortField}
              onChange={(e) => {
                setSortField(e.target.value)
                setSortDir('asc')
              }}
              className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 focus:border-blue-500 focus:outline-none"
              aria-label="Sort visa records"
            >
              <option value="newest">Newest</option>
              <option value="oldest">Oldest</option>
              <option value="date">Date</option>
              <option value="month">Month</option>
              <option value="year">Year</option>
              <option value="app_no">Application Number</option>
            </select>
          </div>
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
          <>
            {/* Mobile Compact Card View */}
            <div className="mt-4 space-y-3 md:hidden">
              {filteredVisas.map((v, idx) => {
                const rowMembers = getResolvedGroupMembers(v)
                const isGroupRow = rowMembers.length > 1
                const displayAppNo = v._displayAppNo || formatGwuAppNumber(v.application_number)
                const displayStatus = v._normStatus || normalizeVisaStage(v.status)
                return (
                  <div
                    key={`mob-${v.id}`}
                    className="space-y-2 rounded-xl border border-slate-200 bg-slate-50/40 p-3 text-xs"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <div className="flex flex-wrap items-center gap-1.5 font-semibold text-slate-900">
                          <span className="text-slate-400">#{idx + 1}</span>
                          <span className="inline-flex items-center rounded-md border border-blue-200 bg-blue-50 px-2 py-0.5 font-mono text-xs font-extrabold tracking-wide text-[#1d4ed8]">
                            {displayAppNo}
                          </span>
                          <span className="font-bold">
                            {v.customer_name}
                          </span>
                          {isGroupRow && (
                            <span className="rounded-full bg-indigo-100 px-2 py-0.5 text-[10px] font-bold text-indigo-800">
                              Group ({rowMembers.length})
                            </span>
                          )}
                        </div>
                        <div className="mt-0.5 text-[11px] font-semibold text-slate-700">
                          {getVisaSubmissionDate(v)} &bull; {v.country || '—'} &bull; {v.visa_type || '—'}
                        </div>
                      </div>
                      <span
                        className={`inline-block rounded-full px-2.5 py-0.5 text-[10px] font-bold ${statusBadgeClass(
                          displayStatus
                        )}`}
                      >
                        {displayStatus}
                      </span>
                    </div>

                    <div className="flex items-center justify-end gap-1.5 pt-1">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation()
                          const rect = e.currentTarget.getBoundingClientRect()
                          setOpenActionMenu((curr) =>
                            curr?.visa?.id === v.id
                              ? null
                              : {
                                  visa: v,
                                  top:
                                    rect.bottom + 140 > window.innerHeight
                                      ? Math.max(8, rect.top - 135)
                                      : rect.bottom + 6,
                                  right: Math.max(8, window.innerWidth - rect.right),
                                }
                          )
                        }}
                        className={`inline-flex h-7 w-7 items-center justify-center rounded-full border transition ${
                          openActionMenu?.visa?.id === v.id
                            ? 'border-blue-200 bg-blue-50 text-[#1d4ed8] shadow-2xs'
                            : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-100'
                        }`}
                        title="Actions"
                      >
                        <MoreVertical className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                )
              })}
            </div>

            {/* Desktop Table View */}
            <div className="mt-5 hidden overflow-x-auto rounded-xl border border-slate-200 md:block">
            <table className="w-full table-fixed border-collapse text-left text-xs">
              <thead className="bg-slate-50 text-[11px] font-bold uppercase text-slate-500">
                <tr>
                  <th className="w-14 px-4 py-2.5">S.No</th>
                  <th
                    className="w-32 cursor-pointer select-none px-4 py-2.5 hover:text-slate-800"
                    onClick={() => {
                      if (sortField === 'app_no') {
                        setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'))
                      } else {
                        setSortField('app_no')
                        setSortDir('asc')
                      }
                    }}
                  >
                    Application No. {sortField === 'app_no' ? (sortDir === 'asc' ? '↑' : '↓') : ''}
                  </th>
                  <th className="w-32 px-4 py-2.5">Submission Date</th>
                  <th
                    className="cursor-pointer select-none px-4 py-2.5 hover:text-slate-800"
                    onClick={() => {
                      if (sortField === 'name') {
                        setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'))
                      } else {
                        setSortField('name')
                        setSortDir('asc')
                      }
                    }}
                  >
                    Customer {sortField === 'name' ? (sortDir === 'asc' ? '↑' : '↓') : ''}
                  </th>
                  <th className="w-36 px-4 py-2.5">Country</th>
                  <th className="w-24 px-4 py-2.5">Type</th>
                  <th
                    className="w-56 cursor-pointer select-none px-4 py-2.5 hover:text-slate-800"
                    onClick={() => {
                      if (sortField === 'stage') {
                        setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'))
                      } else {
                        setSortField('stage')
                        setSortDir('asc')
                      }
                    }}
                  >
                    Status {sortField === 'stage' ? (sortDir === 'asc' ? '↑' : '↓') : ''}
                  </th>
                  <th className="w-20 px-4 py-2.5 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 bg-white">
                {filteredVisas.map((v, idx) => {
                  const rowMembers = getResolvedGroupMembers(v)
                  const isGroupRow = rowMembers.length > 1
                  const displayAppNo = v._displayAppNo || formatGwuAppNumber(v.application_number)
                  const displayStatus = v._normStatus || normalizeVisaStage(v.status)
                  return (
                  <Fragment key={v.id}>
                  <tr className="hover:bg-slate-50/70">
                    <td className="px-4 py-2.5 font-semibold text-slate-500">{idx + 1}</td>
                    <td className="px-4 py-2.5">
                      <span className="inline-flex items-center rounded-md border border-blue-200 bg-blue-50 px-2.5 py-1 font-mono text-sm font-extrabold tracking-wide text-[#1d4ed8]">
                        {displayAppNo}
                      </span>
                    </td>
                    <td className="px-4 py-2.5 font-mono text-xs font-semibold text-slate-600">
                      {getVisaSubmissionDate(v)}
                    </td>
                    <td className="px-4 py-2.5 font-semibold text-slate-800">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span>{v.customer_name}</span>
                        {isGroupRow && (
                          <span className="rounded-full bg-indigo-100 px-2 py-0.5 text-[10px] font-bold text-indigo-800">
                            Group ({rowMembers.length})
                          </span>
                        )}
                      </div>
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
                          displayStatus
                        )}`}
                      >
                        {displayStatus}
                      </span>
                    </td>
                    <td className="px-4 py-2.5 text-right">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation()
                          const rect = e.currentTarget.getBoundingClientRect()
                          setOpenActionMenu((curr) =>
                            curr?.visa?.id === v.id
                              ? null
                              : {
                                  visa: v,
                                  top:
                                    rect.bottom + 140 > window.innerHeight
                                      ? Math.max(8, rect.top - 135)
                                      : rect.bottom + 6,
                                  right: Math.max(8, window.innerWidth - rect.right),
                                }
                          )
                        }}
                        className={`inline-flex h-8 w-8 items-center justify-center rounded-full border transition ${
                          openActionMenu?.visa?.id === v.id
                            ? 'border-blue-200 bg-blue-50 text-[#1d4ed8] shadow-2xs'
                            : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-100'
                        }`}
                        title="Actions"
                        aria-label="Actions"
                      >
                        <MoreVertical className="h-4 w-4" />
                      </button>
                    </td>
                  </tr>
                  </Fragment>
                  )
                })}
              </tbody>
            </table>
          </div>
          </>
        )}
          </>
        )}
      </section>
      {emailPreviewModal}
      {openActionMenu && (
        <>
          <div
            className="fixed inset-0 z-40"
            onClick={() => setOpenActionMenu(null)}
          />
          <div
            style={{ top: openActionMenu.top, right: openActionMenu.right }}
            className="animate-three-dots-menu fixed z-50 w-44 overflow-hidden rounded-xl border border-slate-200 bg-white py-1 text-xs text-slate-700 shadow-xl"
          >
            <button
              type="button"
              onClick={() => {
                const target = openActionMenu.visa
                setOpenActionMenu(null)
                setViewingVisa(target)
              }}
              className="flex w-full items-center gap-2.5 px-3.5 py-2 text-left font-medium text-slate-700 transition hover:bg-slate-50"
            >
              <FileBadge2 className="h-3.5 w-3.5 text-blue-600" />
              <span>View Details</span>
            </button>
            <button
              type="button"
              onClick={() => {
                const target = openActionMenu.visa
                setOpenActionMenu(null)
                startEdit(target)
              }}
              className="flex w-full items-center gap-2.5 px-3.5 py-2 text-left font-medium text-slate-700 transition hover:bg-slate-50"
            >
              <Edit3 className="h-3.5 w-3.5 text-slate-500" />
              <span>Edit</span>
            </button>
            {onDeleteVisa && (
              <>
                <div className="my-1 border-t border-slate-100" />
                <button
                  type="button"
                  onClick={() => {
                    const target = openActionMenu.visa
                    setOpenActionMenu(null)
                    onDeleteVisa(target.id)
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
    </div>
  )
}
